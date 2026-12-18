// Google sign-in through Firebase Authentication (the same Firebase project as Snakes & Ladders).
// Only sign-in is used here: the game itself runs on the Cloudflare server.

import { getApps, initializeApp, type FirebaseApp } from "firebase/app";
import {
  GoogleAuthProvider,
  getAuth,
  indexedDBLocalPersistence,
  initializeAuth,
  signInWithCredential,
  signInWithPopup,
  signOut,
  type Auth,
} from "firebase/auth";
import { FirebaseAuthentication } from "@capacitor-firebase/authentication";
import { firebaseConfig } from "./firebaseConfig";
import { isNativeApp } from "./native";

let app: FirebaseApp;
let auth: Auth;

export function firebaseAuth() {
  if (!auth) {
    app = getApps()[0] ?? initializeApp(firebaseConfig);
    // Inside the app, the default persistence can hang in the web view, so use IndexedDB.
    auth = isNativeApp() ? initializeAuth(app, { persistence: indexedDBLocalPersistence }) : getAuth(app);
  }
  return auth;
}

export async function signInWithGoogle() {
  if (isNativeApp()) {
    // Pop-ups don't work inside an app: use the phone's own Google account picker instead.
    const result = await FirebaseAuthentication.signInWithGoogle({ skipNativeAuth: true }).catch((e: unknown) => {
      const { message = "", code = "" } = (e ?? {}) as { message?: string; code?: string };
      if (/cancel/i.test(`${code} ${message}`)) throw Object.assign(new Error("Cancelled"), { code: "auth/popup-closed-by-user" });
      if (code === "CREDENTIAL_NOT_AVAILABLE") throw Object.assign(new Error(message), { code: "app/no-google-account" });
      throw e;
    });
    const idToken = result.credential?.idToken;
    if (!idToken) throw Object.assign(new Error("No Google token"), { code: "auth/popup-closed-by-user" });
    return signInWithCredential(firebaseAuth(), GoogleAuthProvider.credential(idToken));
  }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  return signInWithPopup(firebaseAuth(), provider);
}

export async function signOutUser() {
  // Also forget the Google account on the phone, so the next sign-in shows the account picker again.
  if (isNativeApp()) await FirebaseAuthentication.signOut().catch(() => {});
  return signOut(firebaseAuth());
}
