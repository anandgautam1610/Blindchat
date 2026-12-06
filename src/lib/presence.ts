import {
  onDisconnect,
  onValue,
  push,
  ref,
  remove,
  serverTimestamp,
  set,
  Unsubscribe,
} from "firebase/database";
import { getFirebaseClients } from "./firebase";

export interface PresenceSubscriptionCallbacks {
  onCountChange: (count: number) => void;
  onError?: (error: Error) => void;
}

function createPresenceSessionId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `sess_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Registers an ephemeral node under `presence/{sessionId}` using RTDB's
 * `.info/connected` and `onDisconnect().remove()` for automatic cleanup, and
 * subscribes to live active node counts across `presence`.
 */
export function subscribeToOnlinePresence(
  callbacks: PresenceSubscriptionCallbacks
): () => void {
  const { rtdb } = getFirebaseClients();
  const presenceRootRef = ref(rtdb, "presence");
  const sessionId = push(presenceRootRef).key || createPresenceSessionId();
  const myPresenceRef = ref(rtdb, `presence/${sessionId}`);
  const connectedRef = ref(rtdb, ".info/connected");

  let stopped = false;
  let disconnectRef: ReturnType<typeof onDisconnect> | null = null;
  let unsubConnected: Unsubscribe | null = null;
  let unsubPresence: Unsubscribe | null = null;

  unsubConnected = onValue(
    connectedRef,
    async (snap) => {
      if (stopped || snap.val() !== true) {
        return;
      }

      try {
        const pendingDisconnect = onDisconnect(myPresenceRef);
        disconnectRef = pendingDisconnect;
        await pendingDisconnect.remove();

        if (stopped) {
          await pendingDisconnect.cancel().catch(() => {});
          return;
        }

        await set(myPresenceRef, {
          online: true,
          connectedAt: serverTimestamp(),
        });

        if (stopped) {
          await remove(myPresenceRef).catch(() => {});
        }
      } catch (err) {
        if (!stopped) {
          callbacks.onError?.(
            err instanceof Error
              ? err
              : new Error("Failed to register online presence.")
          );
        }
      }
    },
    (err) => {
      if (!stopped) {
        callbacks.onError?.(err);
      }
    }
  );

  unsubPresence = onValue(
    presenceRootRef,
    (snap) => {
      if (stopped) return;
      if (!snap.exists()) {
        callbacks.onCountChange(0);
        return;
      }

      let activeCount = 0;
      snap.forEach((child) => {
        const val = child.val() as { online?: boolean } | null;
        if (val && val.online !== false) {
          activeCount += 1;
        }
      });
      callbacks.onCountChange(activeCount);
    },
    (err) => {
      if (!stopped) {
        callbacks.onError?.(err);
      }
    }
  );

  return () => {
    stopped = true;
    if (unsubConnected) {
      unsubConnected();
      unsubConnected = null;
    }
    if (unsubPresence) {
      unsubPresence();
      unsubPresence = null;
    }
    const pending = disconnectRef;
    disconnectRef = null;
    remove(myPresenceRef)
      .then(() => pending?.cancel().catch(() => {}))
      .catch(() => {});
  };
}
