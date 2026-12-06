import {
  User,
  GoogleAuthProvider,
  linkWithPopup,
  signInAnonymously,
  signInWithCredential,
  signInWithPopup,
  signOut,
} from "firebase/auth";
import { addDoc, collection, serverTimestamp } from "firebase/firestore";
import { getFirebaseClients } from "./firebase";
import { DeviceType, LoginType } from "@/types/chat";

function detectDeviceType(): DeviceType {
  if (typeof window === "undefined") return "desktop";
  const ua = navigator.userAgent || "";
  const isMobileUa =
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
  if (isMobileUa || window.innerWidth < 768) {
    return "mobile";
  }
  return "desktop";
}

export async function logLoginEvent(
  uid: string,
  loginType: LoginType
): Promise<void> {
  try {
    const { db } = getFirebaseClients();
    await addDoc(collection(db, "login_logs"), {
      uid,
      loginType,
      timestamp: serverTimestamp(),
      deviceType: detectDeviceType(),
      userAgent:
        typeof navigator !== "undefined" ? navigator.userAgent : "unknown",
    });
  } catch (error) {
    // Non-blocking analytics log: do not interrupt chat entry if blocked by adblock/network
    console.warn("Failed to record login log:", error);
  }
}

export async function ensureAnonymousLogin(): Promise<User> {
  const { auth } = getFirebaseClients();
  if (auth.currentUser) {
    return auth.currentUser;
  }
  const credential = await signInAnonymously(auth);
  await logLoginEvent(credential.user.uid, "anonymous");
  return credential.user;
}

export interface GoogleAuthResult {
  user: User;
  upgradedFromAnon: boolean;
  switchedToExistingAccount: boolean;
}

export async function signInOrLinkGoogle(): Promise<GoogleAuthResult> {
  const { auth, googleProvider } = getFirebaseClients();
  const current = auth.currentUser;

  if (current && !current.isAnonymous) {
    return {
      user: current,
      upgradedFromAnon: false,
      switchedToExistingAccount: false,
    };
  }

  if (current && current.isAnonymous) {
    try {
      const result = await linkWithPopup(current, googleProvider);
      await logLoginEvent(result.user.uid, "google");
      return {
        user: result.user,
        upgradedFromAnon: true,
        switchedToExistingAccount: false,
      };
    } catch (err: unknown) {
      const firebaseErr = err as { code?: string };
      if (firebaseErr?.code === "auth/credential-already-in-use") {
        const credential = GoogleAuthProvider.credentialFromError(
          err as Parameters<typeof GoogleAuthProvider.credentialFromError>[0]
        );
        if (credential) {
          const signInRes = await signInWithCredential(auth, credential);
          await logLoginEvent(signInRes.user.uid, "google");
          return {
            user: signInRes.user,
            upgradedFromAnon: false,
            switchedToExistingAccount: true,
          };
        }
        const popupRes = await signInWithPopup(auth, googleProvider);
        await logLoginEvent(popupRes.user.uid, "google");
        return {
          user: popupRes.user,
          upgradedFromAnon: false,
          switchedToExistingAccount: true,
        };
      }
      throw err;
    }
  }

  const popupRes = await signInWithPopup(auth, googleProvider);
  await logLoginEvent(popupRes.user.uid, "google");
  return {
    user: popupRes.user,
    upgradedFromAnon: false,
    switchedToExistingAccount: false,
  };
}

export async function signOutUser(): Promise<void> {
  const { auth } = getFirebaseClients();
  await signOut(auth);
}
