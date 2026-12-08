import {
  get,
  onDisconnect,
  onValue,
  ref,
  remove,
  set,
  update,
} from "firebase/database";
import { getFirebaseClients } from "./firebase";
import { generateAnonymousName } from "./matchmaking";
import { cleanupRoomMedia } from "./mediaHandler";
import {
  ChatMessage,
  PrivateRoomData,
  PrivateRoomMember,
  RoomData,
  UserGender,
} from "@/types/chat";

const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const ROOM_CODE_LENGTH = 6;
const PRIVATE_SESSION_STORAGE_KEY = "blindchat_private_session_id";

function generateUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `sess_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;
}

/**
 * Returns a per-tab unique sessionId stored in `sessionStorage` (never
 * `localStorage`) so multiple tabs in the same browser never collide.
 */
export function getPrivateRoomSessionId(): string {
  if (typeof window === "undefined") {
    return generateUuid();
  }
  try {
    const existing = window.sessionStorage.getItem(PRIVATE_SESSION_STORAGE_KEY);
    if (existing && existing.trim().length > 0) {
      return existing;
    }
    const created = generateUuid();
    window.sessionStorage.setItem(PRIVATE_SESSION_STORAGE_KEY, created);
    return created;
  } catch {
    return generateUuid();
  }
}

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
 * `privateRooms/{roomCode}` with `status: 'waiting'` and the creator registered
 * under `members/{sessionId}`.
 */
export async function createPrivateRoom(
  uid: string,
  hostAlias: string,
  gender?: UserGender | null
): Promise<{ roomCode: string; sessionId: string; room: RoomData }> {
  const { rtdb } = getFirebaseClients();
  const alias = hostAlias || generateAnonymousName();
  const sessionId = getPrivateRoomSessionId();

  for (let attempt = 0; attempt < 6; attempt++) {
    const roomCode = generatePrivateRoomCode();
    const roomRef = ref(rtdb, `privateRooms/${roomCode}`);

    const existingSnap = await get(roomRef).catch(() => null);
    if (
      existingSnap &&
      existingSnap.exists() &&
      existingSnap.val()?.status !== "closed"
    ) {
      continue;
    }

    const now = Date.now();
    const memberEntry: PrivateRoomMember = {
      sessionId,
      uid,
      alias,
      joinedAt: now,
      ...(gender ? { gender } : {}),
    };

    const payload: PrivateRoomData = {
      roomCode,
      createdAt: now,
      hostUid: uid,
      hostSessionId: sessionId,
      hostAlias: alias,
      status: "waiting",
      members: {
        [sessionId]: memberEntry,
      },
      participants: {
        [uid]: true,
      },
      participantNicknames: {
        [uid]: alias,
      },
      ...(gender ? { participantGenders: { [uid]: gender } } : {}),
    };

    await set(roomRef, payload);
    return {
      roomCode,
      sessionId,
      room: toRoomData(payload),
    };
  }

  throw new Error("Could not allocate a unique room code. Please try again.");
}

/**
 * Joins `privateRooms/{roomCode}` for any existing room where `status !== 'closed'`.
 * There is NO participant limit: unlimited users/tabs can join the same room code.
 */
export async function joinPrivateRoom(
  rawCode: string,
  uid: string,
  guestAlias: string,
  gender?: UserGender | null
): Promise<{
  roomCode: string;
  sessionId: string;
  room: RoomData;
  members: PrivateRoomMember[];
}> {
  const roomCode = rawCode.trim().toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(roomCode)) {
    throw new Error("Please enter a valid 6-character alphanumeric room code.");
  }

  const { rtdb } = getFirebaseClients();
  const roomRef = ref(rtdb, `privateRooms/${roomCode}`);
  const sessionId = getPrivateRoomSessionId();
  const alias = guestAlias || generateAnonymousName();

  const snap = await get(roomRef);
  if (!snap.exists()) {
    throw new Error("Private room not found. Check the code and try again.");
  }

  const existing = snap.val() as PrivateRoomData;
  if (existing.status === "closed") {
    throw new Error("This private room has already ended.");
  }

  const now = Date.now();
  const memberEntry: PrivateRoomMember = {
    sessionId,
    uid,
    alias,
    joinedAt: now,
    ...(gender ? { gender } : {}),
  };

  await update(roomRef, {
    status: "active",
    [`members/${sessionId}`]: memberEntry,
    [`participants/${uid}`]: true,
    [`participantNicknames/${uid}`]: alias,
    ...(gender ? { [`participantGenders/${uid}`]: gender } : {}),
  });

  const updatedSnap = await get(roomRef);
  const updated = (
    updatedSnap.exists() ? updatedSnap.val() : existing
  ) as PrivateRoomData;
  const members = normalizeMembers(updated.members);

  return {
    roomCode,
    sessionId,
    room: toRoomData(updated),
    members,
  };
}

function normalizeMembers(
  rawMembers?: Record<string, PrivateRoomMember>
): PrivateRoomMember[] {
  if (!rawMembers) return [];
  return Object.entries(rawMembers)
    .filter(([, m]) => Boolean(m && m.alias))
    .map(([sessionId, m]) => ({
      ...m,
      sessionId,
    }))
    .sort((a, b) => a.joinedAt - b.joinedAt);
}

export interface PrivateRoomSubscriptionCallbacks {
  onRoomUpdate: (
    room: RoomData,
    status: PrivateRoomData["status"],
    members: PrivateRoomMember[],
    typingAliases: string[]
  ) => void;
  onMessagesChange: (messages: ChatMessage[]) => void;
  onReactionsChange: (reactions: Record<string, Record<string, string>>) => void;
  onRoomEnded: () => void;
}

/**
 * Subscribes to `privateRooms/{roomCode}` and attaches `onDisconnect().remove()`
 * on `members/{sessionId}` and `typing/{sessionId}` so closing a tab only removes
 * that member while keeping the room alive for remaining participants.
 */
export function subscribeToPrivateRoom(
  roomCode: string,
  mySessionId: string,
  callbacks: PrivateRoomSubscriptionCallbacks
): () => void {
  const { rtdb } = getFirebaseClients();
  const roomRef = ref(rtdb, `privateRooms/${roomCode}`);
  const myMemberRef = ref(rtdb, `privateRooms/${roomCode}/members/${mySessionId}`);
  const myTypingRef = ref(rtdb, `privateRooms/${roomCode}/typing/${mySessionId}`);

  const memberDisconnect = onDisconnect(myMemberRef);
  const typingDisconnect = onDisconnect(myTypingRef);

  let ended = false;
  memberDisconnect.remove().catch(() => {});
  typingDisconnect.remove().catch(() => {});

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

      const members = normalizeMembers(val.members);
      const memberBySession = new Map(
        members.map((m) => [m.sessionId || "", m])
      );
      const typingAliases = Object.entries(val.typing || {})
        .filter(([sid, isTyping]) => Boolean(isTyping) && sid !== mySessionId)
        .map(([sid]) => memberBySession.get(sid)?.alias || "Someone");

      const effectiveStatus: PrivateRoomData["status"] =
        val.status === "active" || members.length >= 2 ? "active" : "waiting";

      callbacks.onRoomUpdate(
        toRoomData(val),
        effectiveStatus,
        members,
        typingAliases
      );

      const rawMsgs = val.messages || {};
      const list: ChatMessage[] = Object.entries(rawMsgs)
        .map(([id, msg]) => ({
          ...msg,
          id,
        }))
        .sort((a, b) => a.createdAt - b.createdAt);

      callbacks.onMessagesChange(list);
      callbacks.onReactionsChange(val.reactions || {});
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
    memberDisconnect.cancel().catch(() => {});
    typingDisconnect.cancel().catch(() => {});
  };
}

/**
 * Removes this tab's `members/{sessionId}` and `typing/{sessionId}` nodes.
 * Marks the room as closed and deletes `privateRooms/{roomCode}` ONLY when
 * 0 members remain.
 */
export async function leavePrivateRoom(
  roomCode: string,
  sessionId: string
): Promise<void> {
  if (!roomCode) return;
  const { rtdb } = getFirebaseClients();
  const roomRef = ref(rtdb, `privateRooms/${roomCode}`);
  const membersRef = ref(rtdb, `privateRooms/${roomCode}/members`);

  if (sessionId) {
    await Promise.allSettled([
      remove(ref(rtdb, `privateRooms/${roomCode}/members/${sessionId}`)),
      remove(ref(rtdb, `privateRooms/${roomCode}/typing/${sessionId}`)),
    ]);
  }

  try {
    const remainingSnap = await get(membersRef);
    const remainingMembers = remainingSnap.exists()
      ? normalizeMembers(
          remainingSnap.val() as Record<string, PrivateRoomMember>
        )
      : [];

    if (remainingMembers.length === 0) {
      await update(roomRef, { status: "closed" }).catch(() => {});
      await Promise.allSettled([remove(roomRef), cleanupRoomMedia(roomCode)]);
    }
  } catch {
    // Ignore cleanup errors if room already removed
  }
}
