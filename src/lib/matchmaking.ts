import {
  DataSnapshot,
  onDisconnect,
  onValue,
  push,
  ref,
  remove,
  runTransaction,
  serverTimestamp,
  set,
  Unsubscribe,
  update,
} from "firebase/database";
import { addDoc, collection, serverTimestamp as fsServerTimestamp } from "firebase/firestore";
import { getFirebaseClients } from "./firebase";
import { cleanupRoomMedia } from "./mediaHandler";
import { UploadedMedia } from "./mediaHandler";
import {
  ChatMessage,
  PreferredGender,
  QueueEntry,
  RoomData,
  UserGender,
} from "@/types/chat";

const ANON_ADJECTIVES = [
  "Midnight",
  "Neon",
  "Cosmic",
  "Silent",
  "Pixel",
  "Velvet",
  "Shadow",
  "Mystic",
  "Lunar",
  "Solar",
  "Crimson",
  "Emerald",
  "Electric",
  "Phantom",
  "Frost",
  "Golden",
  "Arctic",
  "Turbo",
  "Astral",
  "Hyper",
  "Cobalt",
  "Cyber",
  "Wild",
  "Hidden",
];

const ANON_NOUNS = [
  "Fox",
  "Panda",
  "Owl",
  "Wolf",
  "Tiger",
  "Storm",
  "Hawk",
  "Bear",
  "Lynx",
  "Raven",
  "Phoenix",
  "Viper",
  "Falcon",
  "Jaguar",
  "Puma",
  "Dragon",
  "Cobra",
  "Otter",
  "Kitsune",
  "Badger",
  "Panther",
  "Coyote",
  "Stag",
  "Shark",
];

/**
 * Generates a random anonymous nickname combining an adjective and a noun
 * (e.g., MidnightFox, NeonPanda, CosmicOwl).
 */
export function generateAnonymousName(excludeName?: string): string {
  for (let i = 0; i < 8; i++) {
    const adj =
      ANON_ADJECTIVES[Math.floor(Math.random() * ANON_ADJECTIVES.length)];
    const noun = ANON_NOUNS[Math.floor(Math.random() * ANON_NOUNS.length)];
    const candidate = `${adj}${noun}`;
    if (!excludeName || candidate !== excludeName) {
      return candidate;
    }
  }
  return `NeonFox${Math.floor(10 + Math.random() * 89)}`;
}

export function isGenderCompatible(
  myGender: UserGender,
  myPreferred: PreferredGender,
  theirGender?: UserGender,
  theirPreferred?: PreferredGender
): boolean {
  if (!theirGender || !theirPreferred) {
    return false;
  }

  const aAcceptsB =
    myPreferred === "anyone" ||
    (myPreferred === "boys" && theirGender === "male") ||
    (myPreferred === "girls" && theirGender === "female");

  const bAcceptsA =
    theirPreferred === "anyone" ||
    (theirPreferred === "boys" && myGender === "male") ||
    (theirPreferred === "girls" && myGender === "female");

  return aAcceptsB && bAcceptsA;
}

export function normalizeInterests(rawTags: string[]): string[] {
  const seen = new Set<string>();
  for (const tag of rawTags) {
    const cleaned = tag.trim().toLowerCase();
    if (cleaned && cleaned.length <= 24) {
      seen.add(cleaned);
    }
  }
  return Array.from(seen).slice(0, 10);
}

function getSharedInterests(a: string[] = [], b: string[] = []): string[] {
  const setB = new Set(b.map((t) => t.toLowerCase()));
  return a.filter((tag) => setB.has(tag.toLowerCase()));
}

function generateRoomId(uidA: string, uidB: string): string {
  const pair = [uidA, uidB].sort().join("_");
  const rand = Math.random().toString(36).slice(2, 8);
  return `room_${pair.slice(0, 20)}_${Date.now()}_${rand}`;
}

export interface MatchmakingProfile {
  interests: string[];
  gender: UserGender;
  preferredGender: PreferredGender;
  nickname: string;
}

export interface MatchmakerCallbacks {
  onMatched: (room: RoomData, partnerUid: string) => void;
  onError: (err: Error) => void;
}

/**
 * Joins `matchmaking_queue/{uid}`, attaches `onDisconnect().remove()`,
 * enforces mutual gender compatibility, prioritizes interest-tag overlap for
 * the first 3 seconds, then falls back to any compatible waiting user via RTDB transactions.
 */
export function startMatchmaking(
  uid: string,
  profile: MatchmakingProfile,
  blockedUids: Set<string>,
  callbacks: MatchmakerCallbacks
): () => void {
  const { rtdb } = getFirebaseClients();
  const normalized = normalizeInterests(profile.interests);
  const myGender = profile.gender;
  const myPreferredGender = profile.preferredGender;
  const myNickname = profile.nickname || generateAnonymousName();
  const queueRootRef = ref(rtdb, "matchmaking_queue");
  const myQueueRef = ref(rtdb, `matchmaking_queue/${uid}`);

  let stopped = false;
  let isAttemptingMatch = false;
  let matchedHandled = false;
  let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
  let latestQueueSnap: DataSnapshot | null = null;
  let unsubQueue: Unsubscribe | null = null;
  let unsubMyQueue: Unsubscribe | null = null;

  const searchStartedAt = Date.now();

  const cleanupListeners = () => {
    stopped = true;
    if (fallbackTimer) {
      clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
    if (unsubQueue) {
      unsubQueue();
      unsubQueue = null;
    }
    if (unsubMyQueue) {
      unsubMyQueue();
      unsubMyQueue = null;
    }
  };

  const handleRoomJoined = async (roomId: string, partnerUid: string) => {
    if (matchedHandled || stopped) return;
    matchedHandled = true;
    cleanupListeners();

    try {
      // Remove own queue entry cleanly once room is established
      await remove(myQueueRef).catch(() => {});
      const roomRef = ref(rtdb, `active_rooms/${roomId}`);
      onValue(
        roomRef,
        (snap) => {
          if (snap.exists()) {
            const data = snap.val() as RoomData;
            callbacks.onMatched({ ...data, roomId }, partnerUid);
          }
        },
        { onlyOnce: true }
      );
    } catch (err) {
      callbacks.onError(
        err instanceof Error ? err : new Error("Failed to join matched room.")
      );
    }
  };

  const tryMatchFromSnapshot = async (snap: DataSnapshot) => {
    if (stopped || isAttemptingMatch || matchedHandled || !snap.exists()) {
      return;
    }

    const candidates: Array<{
      entry: QueueEntry;
      shared: string[];
      joinedAt: number;
    }> = [];

    snap.forEach((child) => {
      const val = child.val() as QueueEntry | null;
      if (!val || !val.uid) return;
      if (val.uid === uid) return;
      if (val.status !== "waiting") return;
      if (blockedUids.has(val.uid)) return;
      if (
        !isGenderCompatible(
          myGender,
          myPreferredGender,
          val.gender,
          val.preferredGender
        )
      ) {
        return;
      }

      const theirInterests = Array.isArray(val.interests) ? val.interests : [];
      const shared = getSharedInterests(normalized, theirInterests);
      const joinedAt = typeof val.joinedAt === "number" ? val.joinedAt : 0;

      candidates.push({ entry: val, shared, joinedAt });
    });

    if (candidates.length === 0) return;

    const elapsed = Date.now() - searchStartedAt;
    const interestMatches = candidates
      .filter((c) => c.shared.length > 0)
      .sort((a, b) => b.shared.length - a.shared.length || a.joinedAt - b.joinedAt);

    let chosen = interestMatches[0] ?? null;

    // After 3 seconds without an interest match, fall back to any waiting user
    if (!chosen && elapsed >= 3000) {
      candidates.sort((a, b) => a.joinedAt - b.joinedAt);
      chosen = candidates[0] ?? null;
    }

    if (!chosen) return;

    // Tie-breaker: if both users see each other simultaneously during the first
    // 350ms, prefer the lexicographically smaller UID to initiate first to reduce contention.
    if (uid > chosen.entry.uid && elapsed < 350) {
      return;
    }

    isAttemptingMatch = true;
    const targetUid = chosen.entry.uid;
    const targetQueueRef = ref(rtdb, `matchmaking_queue/${targetUid}`);
    const roomId = generateRoomId(uid, targetUid);

    try {
      // Step 1: Atomically lock our own queue entry so nobody else claims us mid-flight
      const myLock = await runTransaction(myQueueRef, (current: QueueEntry | null) => {
        if (!current || current.status !== "waiting") {
          return; // Abort
        }
        return {
          ...current,
          status: "matching" as const,
        };
      });

      if (!myLock.committed) {
        isAttemptingMatch = false;
        return;
      }

      // Step 2: Atomically claim target user's waiting entry
      const targetLock = await runTransaction(
        targetQueueRef,
        (current: QueueEntry | null) => {
          if (!current || current.status !== "waiting") {
            return; // Abort - target was already matched or left
          }
          return {
            ...current,
            status: "matched" as const,
            matchedWith: uid,
            roomId,
          };
        }
      );

      if (!targetLock.committed) {
        // Release our own lock back to waiting
        await runTransaction(myQueueRef, (current: QueueEntry | null) => {
          if (current && current.status === "matching") {
            return { ...current, status: "waiting" as const };
          }
          return current;
        });
        isAttemptingMatch = false;
        return;
      }

      // Step 3: Atomically create active_rooms/{roomId} and remove our queue entry
      const targetInterests = Array.isArray(chosen.entry.interests)
        ? chosen.entry.interests
        : [];
      const targetNickname =
        chosen.entry.nickname || generateAnonymousName(myNickname);
      const targetGender = chosen.entry.gender;
      const roomPayload: RoomData = {
        roomId,
        createdAt: Date.now(),
        participants: {
          [uid]: true,
          [targetUid]: true,
        },
        participantNicknames: {
          [uid]: myNickname,
          [targetUid]: targetNickname,
        },
        participantGenders: {
          [uid]: myGender,
          [targetUid]: targetGender,
        },
        participantInterests: {
          [uid]: normalized,
          [targetUid]: targetInterests,
        },
        sharedInterests: chosen.shared,
      };

      await update(ref(rtdb), {
        [`active_rooms/${roomId}`]: roomPayload,
        [`matchmaking_queue/${uid}`]: null,
      });

      // Allow partner listener brief window to read roomId before ensuring queue cleanup
      setTimeout(() => {
        remove(targetQueueRef).catch(() => {});
      }, 1200);

      matchedHandled = true;
      cleanupListeners();
      callbacks.onMatched(roomPayload, targetUid);
    } catch (err) {
      // Restore waiting status if still locked
      await runTransaction(myQueueRef, (current: QueueEntry | null) => {
        if (current && current.status === "matching") {
          return { ...current, status: "waiting" as const };
        }
        return current;
      }).catch(() => {});
      isAttemptingMatch = false;
      if (!stopped) {
        console.warn("Match attempt error, retrying:", err);
      }
    }
  };

  // Initialize queue entry and listeners
  (async () => {
    try {
      const disconnectRef = onDisconnect(myQueueRef);
      await disconnectRef.remove();

      if (stopped) return;

      await set(myQueueRef, {
        uid,
        nickname: myNickname,
        gender: myGender,
        preferredGender: myPreferredGender,
        interests: normalized,
        joinedAt: serverTimestamp(),
        status: "waiting",
      });

      if (stopped) {
        await remove(myQueueRef).catch(() => {});
        return;
      }

      // Listen for being matched by another user
      unsubMyQueue = onValue(myQueueRef, (snap) => {
        const val = snap.val() as QueueEntry | null;
        if (val && val.status === "matched" && val.roomId && val.matchedWith) {
          handleRoomJoined(val.roomId, val.matchedWith);
        }
      });

      // Listen to queue updates for matching candidates
      unsubQueue = onValue(
        queueRootRef,
        (snap) => {
          latestQueueSnap = snap;
          tryMatchFromSnapshot(snap);
        },
        (err) => {
          if (!stopped) callbacks.onError(err);
        }
      );

      // Trigger fallback check after 3 seconds if no interest match was found
      fallbackTimer = setTimeout(() => {
        if (!stopped && !matchedHandled && latestQueueSnap) {
          tryMatchFromSnapshot(latestQueueSnap);
        }
      }, 3050);
    } catch (err) {
      if (!stopped) {
        callbacks.onError(
          err instanceof Error ? err : new Error("Failed to join matchmaking queue.")
        );
      }
    }
  })();

  // Return cancel function
  return () => {
    cleanupListeners();
    remove(myQueueRef).catch(() => {});
  };
}

export interface RoomSubscriptionCallbacks {
  onMessagesChange: (messages: ChatMessage[]) => void;
  onReactionsChange?: (reactions: Record<string, Record<string, string>>) => void;
  onStrangerTyping: (isTyping: boolean) => void;
  onRoomEnded: () => void;
}

/**
 * Subscribes to active_rooms/{roomId}, registers onDisconnect().remove() on
 * both messages and room nodes so anonymous/ephemeral chats vanish on tab close.
 */
export function subscribeToRoom(
  roomId: string,
  myUid: string,
  partnerUid: string,
  callbacks: RoomSubscriptionCallbacks
): () => void {
  const { rtdb } = getFirebaseClients();
  const roomRef = ref(rtdb, `active_rooms/${roomId}`);
  const messagesRef = ref(rtdb, `active_rooms/${roomId}/messages`);
  const myTypingRef = ref(rtdb, `active_rooms/${roomId}/typing/${myUid}`);
  const partnerTypingRef = ref(rtdb, `active_rooms/${roomId}/typing/${partnerUid}`);

  let ended = false;

  // Register server-side cleanup on unexpected disconnect/tab close
  const roomDisconnect = onDisconnect(roomRef);
  const messagesDisconnect = onDisconnect(messagesRef);
  const typingDisconnect = onDisconnect(myTypingRef);

  roomDisconnect.remove().catch(() => {});
  messagesDisconnect.remove().catch(() => {});
  typingDisconnect.remove().catch(() => {});

  const unsubRoom = onValue(roomRef, (snap) => {
    if (!snap.exists()) {
      if (!ended) {
        ended = true;
        cleanupRoomMedia(roomId);
        callbacks.onRoomEnded();
      }
      return;
    }

    const val = snap.val() as RoomData;
    const rawMsgs = val.messages || {};
    const list: ChatMessage[] = Object.entries(rawMsgs)
      .map(([id, msg]) => ({
        ...msg,
        id,
      }))
      .sort((a, b) => a.createdAt - b.createdAt);

    callbacks.onMessagesChange(list);
    callbacks.onReactionsChange?.(val.reactions || {});
  });

  const unsubTyping = onValue(partnerTypingRef, (snap) => {
    callbacks.onStrangerTyping(Boolean(snap.val()));
  });

  return () => {
    ended = true;
    unsubRoom();
    unsubTyping();
    roomDisconnect.cancel().catch(() => {});
    messagesDisconnect.cancel().catch(() => {});
    typingDisconnect.cancel().catch(() => {});
  };
}

export type RoomRootNode = "active_rooms" | "privateRooms";

export interface MessageSenderMeta {
  senderSessionId?: string;
  senderAlias?: string;
}

export async function sendTextMessage(
  roomId: string,
  senderUid: string,
  text: string,
  rootNode: RoomRootNode = "active_rooms",
  meta?: MessageSenderMeta
): Promise<string> {
  const trimmed = text.trim();
  if (!trimmed) return "";

  const { rtdb } = getFirebaseClients();
  const messagesRef = ref(rtdb, `${rootNode}/${roomId}/messages`);
  const newMsgRef = push(messagesRef);
  const id = newMsgRef.key || `${Date.now()}`;

  await set(newMsgRef, {
    id,
    senderUid,
    ...(meta?.senderSessionId ? { senderSessionId: meta.senderSessionId } : {}),
    ...(meta?.senderAlias ? { senderAlias: meta.senderAlias } : {}),
    type: "text",
    text: trimmed,
    createdAt: Date.now(),
  });

  return id;
}

export async function sendMediaMessage(
  roomId: string,
  senderUid: string,
  media: UploadedMedia,
  rootNode: RoomRootNode = "active_rooms",
  meta?: MessageSenderMeta
): Promise<string> {
  const { rtdb } = getFirebaseClients();
  const messagesRef = ref(rtdb, `${rootNode}/${roomId}/messages`);
  const newMsgRef = push(messagesRef);
  const id = newMsgRef.key || `${Date.now()}`;

  await set(newMsgRef, {
    id,
    senderUid,
    ...(meta?.senderSessionId ? { senderSessionId: meta.senderSessionId } : {}),
    ...(meta?.senderAlias ? { senderAlias: meta.senderAlias } : {}),
    type: media.kind,
    mediaUrl: media.mediaUrl,
    mediaPath: media.mediaPath,
    mimeType: media.mimeType,
    fileName: media.fileName,
    createdAt: Date.now(),
  });

  return id;
}

export async function setTypingStatus(
  roomId: string,
  actorId: string,
  isTyping: boolean,
  rootNode: RoomRootNode = "active_rooms"
): Promise<void> {
  try {
    const { rtdb } = getFirebaseClients();
    const typingRef = ref(rtdb, `${rootNode}/${roomId}/typing/${actorId}`);
    if (isTyping) {
      await set(typingRef, true);
    } else {
      await remove(typingRef);
    }
  } catch {
    // Ignore typing errors if room already closed
  }
}

export async function toggleMessageReaction(
  roomId: string,
  msgId: string,
  actorId: string,
  emoji: string,
  currentEmoji: string | undefined,
  rootNode: RoomRootNode = "active_rooms"
): Promise<void> {
  const { rtdb } = getFirebaseClients();
  const reactionRef = ref(
    rtdb,
    `${rootNode}/${roomId}/reactions/${msgId}/${actorId}`
  );
  if (currentEmoji === emoji) {
    await remove(reactionRef);
  } else {
    await set(reactionRef, emoji);
  }
}

/**
 * Immediately deletes active_rooms/{roomId}/messages, active_rooms/{roomId},
 * and all temporary Storage files under temp_media/{roomId}/.
 */
export async function disconnectAndCleanupRoom(roomId: string): Promise<void> {
  if (!roomId) return;
  const { rtdb } = getFirebaseClients();
  const messagesRef = ref(rtdb, `active_rooms/${roomId}/messages`);
  const roomRef = ref(rtdb, `active_rooms/${roomId}`);

  await Promise.allSettled([
    remove(messagesRef),
    remove(roomRef),
    cleanupRoomMedia(roomId),
  ]);
}

/**
 * Logs a report against `reportedUid` into Firestore `reports/{autoId}`.
 */
export async function reportUser(
  reporterUid: string,
  reportedUid: string,
  roomId: string,
  reason = "Inappropriate behavior"
): Promise<void> {
  const { db } = getFirebaseClients();
  await addDoc(collection(db, "reports"), {
    reporterUid,
    reportedUid,
    roomId,
    reason,
    createdAt: fsServerTimestamp(),
  });
}
