import { User } from "firebase/auth";
import {
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  Unsubscribe,
} from "firebase/firestore";
import { getFirebaseClients } from "./firebase";
import { SavedChat, SavedChatMessage } from "@/types/chat";

export interface SavedChatMetadata {
  chatId: string;
  roomId: string;
  strangerNickname: string;
  strangerTags: string[];
  sharedInterests: string[];
  startedAt: number;
}

/**
 * Persists a single text chat message under users/{uid}/saved_chats/{chatId}
 * ONLY when the user is signed in with Google (isAnonymous === false).
 */
export async function persistSavedChatMessage(
  user: User | null,
  meta: SavedChatMetadata,
  message: SavedChatMessage
): Promise<void> {
  // CRITICAL PRIVACY RULE: Zero persistence for anonymous users.
  if (!user || user.isAnonymous) {
    return;
  }

  const { db } = getFirebaseClients();
  const chatDocRef = doc(db, "users", user.uid, "saved_chats", meta.chatId);

  await setDoc(
    chatDocRef,
    {
      roomId: meta.roomId,
      strangerNickname: meta.strangerNickname,
      strangerTags: meta.strangerTags,
      sharedInterests: meta.sharedInterests,
      startedAt: meta.startedAt,
      messages: arrayUnion(message),
    },
    { merge: true }
  );
}

/**
 * Updates endedAt timestamp on a saved chat when the session concludes.
 * Strictly no-op for anonymous users or chats with no saved messages.
 */
export async function finalizeSavedChat(
  user: User | null,
  chatId: string,
  hasTextMessages: boolean
): Promise<void> {
  if (!user || user.isAnonymous || !hasTextMessages) {
    return;
  }

  const { db } = getFirebaseClients();
  const chatDocRef = doc(db, "users", user.uid, "saved_chats", chatId);
  await setDoc(chatDocRef, { endedAt: Date.now() }, { merge: true });
}

export function subscribeToSavedChats(
  user: User | null,
  onUpdate: (chats: SavedChat[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!user || user.isAnonymous) {
    onUpdate([]);
    return () => {};
  }

  const { db } = getFirebaseClients();
  const q = query(
    collection(db, "users", user.uid, "saved_chats"),
    orderBy("startedAt", "desc")
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const items: SavedChat[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          roomId: data.roomId || d.id,
          strangerNickname: data.strangerNickname || "Stranger",
          strangerTags: Array.isArray(data.strangerTags)
            ? data.strangerTags
            : [],
          sharedInterests: Array.isArray(data.sharedInterests)
            ? data.sharedInterests
            : [],
          startedAt: typeof data.startedAt === "number" ? data.startedAt : 0,
          endedAt: typeof data.endedAt === "number" ? data.endedAt : undefined,
          messages: Array.isArray(data.messages) ? data.messages : [],
        };
      });
      onUpdate(items);
    },
    (error) => {
      if (onError) onError(error);
    }
  );
}

export async function deleteSavedChat(
  user: User | null,
  chatId: string
): Promise<void> {
  if (!user || user.isAnonymous) return;
  const { db } = getFirebaseClients();
  await deleteDoc(doc(db, "users", user.uid, "saved_chats", chatId));
}
