"use client";

import { useState } from "react";
import { GAMES, GAME_IDS, type GameId, type ModeInfo } from "@/engine/games.ts";
import { THEMES, type Settings } from "@/lib/settings";
import { sfx } from "@/lib/audio";
import { vibrate } from "@/lib/haptics";
import { BackButton, CardImg } from "./ui/bits";
import CodeInput from "./ui/CodeInput";
import type { Player } from "./Taash";
import { SERVER_URL } from "@/lib/useRoom";

export function SignIn({ onSignIn, error }: { onSignIn: () => void; error: string | null }) {
  return (
    <main className="app">
      <div className="signin">
        <div className="fan" aria-hidden>
          {["JD", "QS", "KH", "AS"].map((c) => <CardImg key={c} card={c} />)}
        </div>
        <h1 className="brand big display">Taash</h1>
        <p className="lede">Callbreak, Hearts, Teen Patti and Rummy with your friends, wherever they are.</p>
        <div className="bottom">
          {error && <p className="error-text" role="alert">{error}</p>}
          <button className="btn btn-google" onClick={onSignIn}>
            <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden>
              <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.2l7.9 6.2C12.4 13.6 17.7 9.5 24 9.5z" />
              <path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.8c4.3-4 6.9-9.9 6.9-17.2z" />
              <path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.2C1 16.4 0 20.1 0 24s1 7.6 2.6 10.8l7.9-6.2z" />
              <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.8c-2.1 1.4-4.8 2.3-8.5 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.2C6.6 42.6 14.6 48 24 48z" />
            </svg>
            Continue with Google
          </button>
          <span className="fine">Play chips only. Never real money.</span>
        </div>
      </div>
    </main>
  );
}

const GearIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
  </svg>
);

const GLYPHS: Record<GameId, React.ReactNode> = {
  callbreak: "♣",
  hearts: <span style={{ color: "var(--heart)" }}>♥</span>,
  teenpatti: <span className="glyph-cards"><i /><i /><i /></span>,
  rummy: <span style={{ fontSize: 26 }}>7<span style={{ color: "var(--heart)" }}>♦</span></span>,
};

export function Home({ player, onCreate, onJoin, onSettings }: { player: Player; onCreate: (g: GameId) => void; onJoin: () => void; onSettings: () => void }) {
  return (
    <main className="app">
      <div className="home-top">
        <div>
          <h1 className="brand display">Taash</h1>
          <p className="greet">Namaste, {player.name}. Pick a game.</p>
        </div>
        <button className="icon-btn" aria-label="Settings" onClick={onSettings}><GearIcon /></button>
      </div>
      {!SERVER_URL && <p className="note" role="status">Taash is almost ready. Games open as soon as the game server is switched on.</p>}
      <div className="games">
        {GAME_IDS.map((id) => (
          <button key={id} className="game" onClick={() => onCreate(id)} disabled={!SERVER_URL}>
            <span className="glyph" aria-hidden>{GLYPHS[id]}</span>
            <span>
              <h3>{GAMES[id].name}</h3>
              <p>{GAMES[id].text}</p>
            </span>
          </button>
        ))}
      </div>
      <div className="bottom">
        <button className="btn btn-quiet" onClick={onJoin} disabled={!SERVER_URL}>Join a game with a code</button>
      </div>
    </main>
  );
}

/** The host's choices for a game. A game with only one way to play shows nothing. */
export function ModeChoice({ modes, mode, onChange, disabled }: { modes: ModeInfo[]; mode: string; onChange: (m: string) => void; disabled?: boolean }) {
  if (modes.length < 2) return null;
  return (
    <div className="modes" role="radiogroup" aria-label="Kind of game">
      {modes.map((o) => (
        <button key={o.id} className="mode" role="radio" aria-checked={mode === o.id} disabled={disabled} onClick={() => onChange(o.id)}>
          <b>{o.title}</b>
          <p>{o.text}</p>
        </button>
      ))}
    </div>
  );
}

export function CreateRoom({ game, onBack, onCreate, onRules }: { game: GameId; onBack: () => void; onCreate: (mode: string) => void; onRules: () => void }) {
  const { name, min, max, modes, text } = GAMES[game];
  const [mode, setMode] = useState(modes[0].id);
  return (
    <main className="app">
      <div className="topline">
        <BackButton onClick={onBack} />
        <h1>New {name} game</h1>
        <button className="icon-btn" aria-label={`${name} rules`} onClick={onRules}>?</button>
      </div>
      {modes.length < 2 && <p className="lede" style={{ marginTop: 18 }}>{text} {modes[0].text}</p>}
      <ModeChoice modes={modes} mode={mode} onChange={setMode} />
      <p className="muted" style={{ marginTop: 16, fontSize: 15 }}>
        {min === max
          ? `You'll get a 6-digit code to send to ${max - 1} friends. The game starts when all ${max} of you are at the table.`
          : `You'll get a 6-digit code to send to your friends. Start when ${min} to ${max} of you are at the table.`}
      </p>
      <div className="bottom">
        <button className="btn btn-primary" onClick={() => onCreate(mode)}>Create the table</button>
      </div>
    </main>
  );
}

export function JoinRoom({ initial, onBack, onJoin }: { initial?: string; onBack: () => void; onJoin: (code: string) => void }) {
  const [code, setCode] = useState(initial ?? "");
  const valid = /^[1-9]\d{5}$/.test(code);
  return (
    <main className="app">
      <div className="topline">
        <BackButton onClick={onBack} />
        <h1>Join a game</h1>
      </div>
      <p className="muted" style={{ marginTop: 14, fontSize: 16 }}>Type the 6-digit code your friend sent you.</p>
      <div style={{ marginTop: 16 }}>
        <CodeInput value={code} onChange={setCode} onComplete={(c) => /^[1-9]\d{5}$/.test(c) && onJoin(c)} />
      </div>
      {code.length === 6 && !valid && <p className="error-text" style={{ marginTop: 12 }}>Game codes don&apos;t start with 0. Check the number and try again.</p>}
      <div className="bottom">
        <button className="btn btn-primary" disabled={!valid} onClick={() => onJoin(code)}>Join the table</button>
      </div>
    </main>
  );
}

export function SettingsScreen({ player, settings, onChange, onBack, onSignOut }: { player: Player; settings: Settings; onChange: (s: Settings) => void; onBack: () => void; onSignOut?: () => void }) {
  const set = (patch: Partial<Settings>) => onChange({ ...settings, ...patch });
  return (
    <main className="app">
      <div className="topline">
        <BackButton onClick={onBack} />
        <h1>Settings</h1>
      </div>
      <section className="set-group">
        <h3 id="theme-label">Table colour</h3>
        <div className="themes" role="radiogroup" aria-labelledby="theme-label">
          {THEMES.map((t) => (
            <button key={t.id} className="theme-pick" role="radio" aria-checked={settings.theme === t.id} data-theme={t.id} onClick={() => set({ theme: t.id })}>
              <span className="swatch" aria-hidden>
                <CardImg card="KH" />
                <CardImg card="AS" />
                <span className="pill" />
              </span>
              <span>{settings.theme === t.id ? "✓ " : ""}{t.name}</span>
            </button>
          ))}
        </div>
      </section>
      <section className="set-group">
        <h3>Sound and touch</h3>
        <div className="rows">
          <label className="row">
            <span className="what">Music<small>Soft background music</small></span>
            <input type="range" min={0} max={1} step={0.05} value={settings.music} onChange={(e) => set({ music: +e.target.value })} />
          </label>
          <label className="row">
            <span className="what">Sound effects<small>Cards, tricks and turns</small></span>
            <input type="range" min={0} max={1} step={0.05} value={settings.effects} onChange={(e) => set({ effects: +e.target.value })} onPointerUp={() => sfx("play")} />
          </label>
          <div className="row">
            <span className="what" id="vib">Vibration<small>A tap when it&apos;s your turn (Android phones)</small></span>
            <button className="switch" role="switch" aria-checked={settings.vibration} aria-labelledby="vib" onClick={() => { set({ vibration: !settings.vibration }); vibrate("tap"); }} />
          </div>
        </div>
      </section>
      <div className="bottom">
        <p className="fine">Signed in{onSignOut ? " with Google" : " for local testing"} as {player.name}</p>
        {onSignOut && <button className="btn btn-quiet" onClick={onSignOut}>Sign out</button>}
        <p className="fine" style={{ fontSize: 12.5 }}>Card designs by Byron Knoll, public domain.</p>
      </div>
    </main>
  );
}
