"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import type { GameId } from "@/engine/games.ts";
import type { CreateOptions } from "@/engine/protocol.ts";
import { firebaseAuth, signInWithGoogle, signOutUser } from "@/lib/firebase";
import { loadSettings, saveSettings, type Settings } from "@/lib/settings";
import { playMusic, setVolumes, suspendAudio, unlockAudio, type Theme } from "@/lib/audio";
import { setHaptics } from "@/lib/haptics";
import { isNativeApp, onAppHidden, onBackButton } from "@/lib/native";
import { CreateRoom, Home, JoinRoom, SettingsScreen, SignIn } from "./screens";
import { Rules } from "./Rules";
import RoomScreen from "./Room";

/**
 * Local quick-test sign-in: only compiled in when NEXT_PUBLIC_DEV_AUTH=1 (set in .env.local on the
 * developer's computer). Open the page with ?as=Priya to play as Priya without Google, and add
 * &quick=1 for a 1-round game with short timers. The live server rejects these test sign-ins.
 */
const DEV_AUTH = process.env.NEXT_PUBLIC_DEV_AUTH === "1";

export interface Player {
  uid: string;
  name: string;
  photo: string | null;
  getToken: () => Promise<string>;
}

export type Screen =
  | { name: "home" }
  | { name: "settings" }
  | { name: "rules"; game: GameId; back: Screen }
  | { name: "create"; game: GameId }
  | { name: "join"; code?: string }
  | { name: "room"; code: string; create?: CreateOptions };

const LAST_ROOM = "taash:lastRoom";
/** Reopening the site within this long takes a player straight back to their table. */
const REJOIN_WINDOW_MS = 15 * 60_000;

function firstScreen(): Screen {
  const q = new URLSearchParams(location.search);
  const code = q.get("room") ?? q.get("join");
  if (code && /^[1-9]\d{5}$/.test(code)) return { name: "room", code };
  try {
    const last = JSON.parse(localStorage.getItem(LAST_ROOM) ?? "null") as { code: string; at: number } | null;
    if (last && Date.now() - last.at < REJOIN_WINDOW_MS) return { name: "room", code: last.code };
  } catch {
    // Ignore unreadable storage.
  }
  return { name: "home" };
}

export default function Taash() {
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [screen, setScreen] = useState<Screen>(firstScreen);
  const [signInError, setSignInError] = useState<string | null>(null);
  const [roomMusic, setRoomMusic] = useState<Theme | null>("lobby");

  // In a test build of the app there's no address bar, so the phone plays as "Phone".
  const devName = DEV_AUTH ? (new URLSearchParams(location.search).get("as") ?? (isNativeApp() ? "Phone" : null)) : null;
  const quick = DEV_AUTH && new URLSearchParams(location.search).get("quick") === "1";

  useEffect(() => {
    if (devName) return;
    return onAuthStateChanged(firebaseAuth(), setUser);
  }, [devName]);

  const music: Theme | null = screen.name === "room" ? roomMusic : "lobby";

  const player: Player | null = useMemo(() => {
    if (devName) return { uid: `dev-${devName.toLowerCase()}`, name: devName, photo: null, getToken: async () => `dev:${devName}` };
    if (!user) return null;
    return {
      uid: user.uid,
      name: (user.displayName ?? "Player").split(/\s+/)[0],
      photo: user.photoURL,
      getToken: () => user.getIdToken(),
    };
  }, [devName, user]);

  // Settings: theme colours, sound levels and vibration, saved on this device.
  useEffect(() => {
    saveSettings(settings);
    document.documentElement.dataset.theme = settings.theme;
    const cloth = getComputedStyle(document.documentElement).getPropertyValue("--cloth-deep").trim();
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", cloth);
    setVolumes(settings.music, settings.effects);
    setHaptics(settings.vibration);
  }, [settings]);

  // Music follows the screen; it only starts after the first tap (a browser rule).
  useEffect(() => {
    playMusic(settings.music > 0 ? music : null);
  }, [music, settings.music]);
  useEffect(() => {
    const tap = () => {
      unlockAudio();
      playMusic(settings.music > 0 ? music : null);
    };
    window.addEventListener("pointerdown", tap);
    const vis = () => suspendAudio(document.hidden);
    document.addEventListener("visibilitychange", vis);
    return () => {
      window.removeEventListener("pointerdown", tap);
      document.removeEventListener("visibilitychange", vis);
    };
  }, [music, settings.music]);

  // Keep the room code in the address bar and remember it, so a refresh or a reopened tab
  // returns the player to their seat.
  useEffect(() => {
    const url = new URL(location.href);
    url.searchParams.delete("join");
    if (screen.name === "room") {
      url.searchParams.set("room", screen.code);
      localStorage.setItem(LAST_ROOM, JSON.stringify({ code: screen.code, at: Date.now() }));
    } else {
      url.searchParams.delete("room");
      localStorage.removeItem(LAST_ROOM);
    }
    history.replaceState(null, "", url);
  }, [screen]);

  const go = useCallback((s: Screen) => {
    setScreen(s);
    window.scrollTo(0, 0);
  }, []);

  // In the app: the Android back button goes back a screen; at a table the table decides.
  useEffect(
    () =>
      onBackButton(() => {
        if (screen.name === "home") return false;
        if (screen.name === "room") window.dispatchEvent(new Event("taash:back"));
        else if (screen.name === "rules") go(screen.back);
        else go({ name: "home" });
        return true;
      }),
    [screen, go],
  );
  // In the app: silence the music while it's in the background.
  useEffect(() => onAppHidden(suspendAudio), []);

  const signIn = async () => {
    setSignInError(null);
    try {
      await signInWithGoogle();
    } catch (e) {
      const code = (e as { code?: string }).code ?? "";
      if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") return;
      setSignInError(
        code === "auth/popup-blocked"
          ? "Your browser blocked the sign-in window. Allow pop-ups for this site, then try again."
          : code === "app/no-google-account"
            ? "There's no Google account on this phone. Add one in your phone's Settings, then try again."
            : "Sign-in didn't work. Check your connection and try again.",
      );
    }
  };

  if (!devName && user === undefined) return <main className="app" aria-busy="true" />;
  if (!player) return <SignIn onSignIn={signIn} error={signInError} />;

  const openRules = (game: GameId) => go({ name: "rules", game, back: screen });

  switch (screen.name) {
    case "settings":
      return (
        <SettingsScreen
          player={player}
          settings={settings}
          onChange={setSettings}
          onBack={() => go({ name: "home" })}
          onSignOut={devName ? undefined : () => signOutUser().then(() => go({ name: "home" }))}
        />
      );
    case "rules":
      return <Rules game={screen.game} onBack={() => go(screen.back)} />;
    case "create":
      return (
        <CreateRoom
          game={screen.game}
          onBack={() => go({ name: "home" })}
          onRules={() => openRules(screen.game)}
          onCreate={(mode) => go({ name: "room", code: newCode(), create: { game: screen.game, mode, quick } })}
        />
      );
    case "join":
      return <JoinRoom initial={screen.code} onBack={() => go({ name: "home" })} onJoin={(code) => go({ name: "room", code })} />;
    case "room":
      return (
        <RoomScreen
          key={screen.code}
          code={screen.code}
          create={screen.create}
          player={player}
          onMusic={setRoomMusic}
          onHome={(message) => go(message ? { name: "join", code: undefined } : { name: "home" })}
          onRetryCreate={() => screen.create && go({ name: "room", code: newCode(), create: screen.create })}
        />
      );
    default:
      return <Home player={player} onCreate={(game) => go({ name: "create", game })} onJoin={() => go({ name: "join" })} onSettings={() => go({ name: "settings" })} />;
  }
}

function newCode() {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return String(100000 + (buf[0] % 900000));
}
