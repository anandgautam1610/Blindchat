import {
  get,
  onDisconnect,
  onValue,
  ref,
  remove,
  runTransaction,
  update,
} from "firebase/database";
import { getFirebaseClients } from "./firebase";
import { generateAnonymousName } from "./matchmaking";
import { cleanupRoomMedia } from "./mediaHandler";
import {
  ChatMessage,
  PrivateRoomData,
  RoomData,
  UserGender,
} from "@/types/chat";

const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const ROOM_CODE_LENGTH = 6;

export function normalizePrivateRoomCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function generatePrivateRoomCode(): string {
  let code = "";
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
    const idx = Math.floor(Math.random() * ROOM_CODE_ALPHABET.length);
    code += ROOM_CODE_ALPHABET[idx];
  }
  return code;
}

function toRoomData(data: PrivateRoomData): RoomData {
  return {
    roomId: data.roomCode,
    createdAt: data.createdAt,
    participants: data.participants || {},
    participantNicknames: data.participantNicknames || {},
    participantGenders: data.participantGenders,
    typing: data.typing,
    messages: data.messages,
    reactions: data.reactions,
  };
}

/**
 * Generates a unique 6-character alphanumeric uppercase room code and creates
 * `privateRooms/{roomCode}` with `status: 'waiting'`.
 */
export async function createPrivateRoom(
  uid: string,
  hostAlias: string,
  gender?: UserGender | null
): Promise<{ roomCode: string; room: RoomData }> {
  const { rtdb } = getFirebaseClients();
  const alias = hostAlias || generateAnonymousName();

  for (let attempt = 0; attempt < 6; attempt++) {
    const roomCode = generatePrivateRoomCode();
    const roomRef = ref(rtdb, `privateRooms/${roomCode}`);

    const existingSnap = await get(roomRef).catch(() => null);
    if (existingSnap && existingSnap.exists()) {
      continue;
    }

    const payload: PrivateRoomData = {
      roomCode,
      createdAt: Date.now(),
      hostUid: uid,
      hostAlias: alias,
      status: "waiting",
      participants: {
        [uid]: true,
      },
      participantNicknames: {
        [uid]: alias,
      },
      ...(gender ? { participantGenders: { [uid]: gender } } : {}),
    };

    const unsubCache = onValue(roomRef, () => {});
    try {
      const tx = await runTransaction(
        roomRef,
        (current: PrivateRoomData | null) => {
          if (current !== null) {
            return; // Abort on collision
          }
          return payload;
        }
      );

      if (tx.committed) {
        return {
          roomCode,
          room: toRoomData(payload),
        };
      }
    } finally {
      unsubCache();
    }
  }

  throw new Error("Could not allocate a unique room code. Please try again.");
}

/**
 * Validates that `privateRooms/{roomCode}` exists and has fewer than 2 participants,
 * atomically marks `status: 'active'`, and adds the joining user.
 */
export async function joinPrivateRoom(
  rawCode: string,
  uid: string,
  guestAlias: string,
  gender?: UserGender | null
): Promise<{ roomCode: string; room: RoomData; partnerUid: string }> {
  const roomCode = normalizePrivateRoomCode(rawCode);
  if (!/^[A-Z0-9]{6}$/.test(roomCode)) {
    throw new Error("Please enter a valid 6-character alphanumeric room code.");
  }

  const { rtdb } = getFirebaseClients();
  const roomRef = ref(rtdb, `privateRooms/${roomCode}`);
  const alias = guestAlias || generateAnonymousName();

  let snap;
  try {
    snap = await get(roomRef);
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code || "";
    const msg = (err as { message?: string })?.message || "";
    if (
      code.includes("PERMISSION_DENIED") ||
      msg.toLowerCase().includes("permission_denied")
    ) {
      throw new Error(
        "This private room is already full (2/2 participants) or closed."
      );
    }
    throw err;
  }

  if (!snap.exists()) {
    throw new Error("Private room not found. Check the code and try again.");
  }

  const initial = snap.val() as PrivateRoomData;
  if (initial.status === "closed") {
    throw new Error("This private room has already ended.");
  }

  const activeCount = Object.values(initial.participants || {}).filter(
    Boolean
  ).length;

  if (initial.hostUid === uid || initial.participants?.[uid]) {
    throw new Error(
      "You are already in this room. Share the code with your partner to join."
    );
  }

  if (initial.status !== "waiting" || activeCount >= 2) {
    throw new Error("This private room is already full (2/2 participants).");
  }

  const unsubCache = onValue(roomRef, () => {});
  try {
    const tx = await runTransaction(
      roomRef,
      (current: PrivateRoomData | null) => {
        if (!current || current.status !== "waiting") {
          return; // Abort
        }
        const currentCount = Object.values(current.participants || {}).filter(
          Boolean
        ).length;
        if (currentCount >= 2) {
          return; // Abort
        }

        return {
          ...current,
          status: "active" as const,
          guestUid: uid,
          guestAlias: alias,
          participants: {
            ...(current.participants || {}),
            [uid]: true,
          },
          participantNicknames: {
            ...(current.participantNicknames || {}),
            [uid]: alias,
          },
          ...(gender
            ? {
                participantGenders: {
                  ...(current.participantGenders || {}),
                  [uid]: gender,
                },
              }
            : {}),
        };
      }
    );

    if (!tx.committed || !tx.snapshot.exists()) {
      throw new Error(
        "This private room is already full or no longer available."
      );
    }

    const updated = tx.snapshot.val() as PrivateRoomData;
    return {
      roomCode,
      room: toRoomData(updated),
      partnerUid: updated.hostUid,
    };
  } finally {
    unsubCache();
  }
}

export interface PrivateRoomSubscriptionCallbacks {
  onStatusChange: (
    room: RoomData,
    status: PrivateRoomData["status"],
    partnerUid: string | null
  ) => void;
  onMessagesChange: (messages: ChatMessage[]) => void;
  onReactionsChange: (reactions: Record<string, Record<string, string>>) => void;
  onPartnerTyping: (isTyping: boolean) => void;
  onRoomEnded: () => void;
}

/**
 * Subscribes to `privateRooms/{roomCode}`, attaches `onDisconnect().remove()`
 * so unexpected disconnects leave no orphan rooms, and streams room status,
 * messages, reactions, and typing state.
 */
export function subscribeToPrivateRoom(
  roomCode: string,
  myUid: string,
  callbacks: PrivateRoomSubscriptionCallbacks
): () => void {
  const { rtdb } = getFirebaseClients();
  const roomRef = ref(rtdb, `privateRooms/${roomCode}`);
  const roomDisconnect = onDisconnect(roomRef);

  let ended = false;
  roomDisconnect.remove().catch(() => {});

  const unsub = onValue(
    roomRef,
    (snap) => {
      if (!snap.exists()) {
        if (!ended) {
          ended = true;
          cleanupRoomMedia(roomCode);
          callbacks.onRoomEnded();
        }
        return;
      }

      const val = snap.val() as PrivateRoomData;
      if (val.status === "closed") {
        if (!ended) {
          ended = true;
          cleanupRoomMedia(roomCode);
          callbacks.onRoomEnded();
        }
        return;
      }

      const participants = val.participants || {};
      const partnerUid =
        Object.keys(participants).find(
          (id) => id !== myUid && participants[id] === true
        ) ?? null;

      callbacks.onStatusChange(toRoomData(val), val.status, partnerUid);

      const rawMsgs = val.messages || {};
      const list: ChatMessage[] = Object.entries(rawMsgs)
        .map(([id, msg]) => ({
          ...msg,
          id,
        }))
        .sort((a, b) => a.createdAt - b.createdAt);

      callbacks.onMessagesChange(list);
      callbacks.onReactionsChange(val.reactions || {});
      callbacks.onPartnerTyping(
        Boolean(partnerUid && val.typing?.[partnerUid])
      );
    },
    () => {
      if (!ended) {
        ended = true;
        cleanupRoomMedia(roomCode);
        callbacks.onRoomEnded();
      }
    }
  );

  return () => {
    ended = true;
    unsub();
    roomDisconnect.cancel().catch(() => {});
  };
}

/**
 * Marks the private room closed and removes `privateRooms/{roomCode}` so no
 * orphan rooms remain in Firebase Realtime Database.
 */
export async function leaveAndCleanupPrivateRoom(
  roomCode: string
): Promise<void> {
  if (!roomCode) return;
  const { rtdb } = getFirebaseClients();
  const roomRef = ref(rtdb, `privateRooms/${roomCode}`);

  await update(roomRef, { status: "closed" }).catch(() => {});
  await Promise.allSettled([remove(roomRef), cleanupRoomMedia(roomCode)]);
}
