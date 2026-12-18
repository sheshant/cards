// Google sign-in through Firebase Authentication (the same Firebase project as Snakes & Ladders).
// Only sign-in is used here: the game itself runs on the Cloudflare server.

import { getApps, initializeApp, type FirebaseApp } from "firebase/app";
import { GoogleAuthProvider, getAuth, signInWithPopup, signOut, type Auth } from "firebase/auth";
import { firebaseConfig } from "./firebaseConfig";

let app: FirebaseApp;
let auth: Auth;

export function firebaseAuth() {
  if (!auth) {
    app = getApps()[0] ?? initializeApp(firebaseConfig);
    auth = getAuth(app);
  }
  return auth;
}

export async function signInWithGoogle() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  return signInWithPopup(firebaseAuth(), provider);
}

export function signOutUser() {
  return signOut(firebaseAuth());
}
