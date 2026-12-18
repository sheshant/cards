// Things that work differently inside the Android/iOS app than on the website.

import { Capacitor } from "@capacitor/core";
import { App } from "@capacitor/app";
import { Share } from "@capacitor/share";

/** True inside the Android or iOS app, false on the website. */
export const isNativeApp = () => Capacitor.isNativePlatform();

/** Invites always point at the website, which anyone can open (the app's own pages are local). */
export const PUBLIC_URL = "https://sheshant.github.io/cards/";

/** Opens the share sheet. Returns false if sharing isn't possible here, so the caller can copy instead. */
export async function shareText(text: string): Promise<boolean> {
  if (isNativeApp()) {
    await Share.share({ title: "Taash", text }).catch(() => {});
    return true;
  }
  if (navigator.share) {
    await navigator.share({ title: "Taash", text }).catch(() => {});
    return true;
  }
  return false;
}

/**
 * The Android back button: `handler` returns true if it went back a step itself; otherwise the app
 * closes as usual. Returns a function that removes the listener.
 */
export function onBackButton(handler: () => boolean): () => void {
  if (!isNativeApp()) return () => {};
  const sub = App.addListener("backButton", () => {
    if (!handler()) void App.exitApp();
  });
  return () => void sub.then((s) => s.remove());
}

/** Called with true when the app goes to the background and false when it comes back. */
export function onAppHidden(handler: (hidden: boolean) => void): () => void {
  if (!isNativeApp()) return () => {};
  const sub = App.addListener("appStateChange", ({ isActive }) => handler(!isActive));
  return () => void sub.then((s) => s.remove());
}
