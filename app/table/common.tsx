"use client";

// The parts every game's table shares: the top bar, timers and alerts, leaving, dropped players and
// the final standings.

import { useCallback, useEffect, useRef, useState } from "react";
import { GAMES } from "@/engine/games.ts";
import { QUICK_TIMING, TIMING, type ClientMessage, type RoomView } from "@/engine/protocol.ts";
import type { GameAction } from "@/engine/registry.ts";
import { sfx } from "@/lib/audio";
import { vibrate } from "@/lib/haptics";
import { Avatar, Ring, useCountdown } from "../ui/bits";

export type Send = (m: ClientMessage) => void;

export interface TableProps {
  room: RoomView;
  skew: number;
  send: Send;
  notice: { id: number; text: string } | null;
  conn: string;
  onLeave: () => void;
  onRules: () => void;
}

/** What every table needs to know about the players and the clock. */
export function useSeats({ room, skew, send }: Pick<TableProps, "room" | "skew" | "send">) {
  const me = Math.max(0, room.seat);
  const n = room.players.length;
  const turnSecs = (room.quick ? QUICK_TIMING : TIMING).turn / 1000;
  const left = useCountdown(room.deadline, skew);
  // Clocks differ by a fraction of a second, so never show more than a full turn.
  const secs = left === null ? null : Math.min(left, turnSecs);
  return {
    me,
    n,
    secs,
    /** Seconds in a full turn, for the countdown ring. */
    turnSecs,
    seatAt: (rel: number) => (me + rel) % n,
    name: (seat: number) => (seat === me ? "You" : (room.players[seat]?.name ?? "Player")),
    move: (action: GameAction) => send({ t: "move", action }),
  };
}

/** A short message over the table: a move the server refused, or one the app can explain itself. */
export function useToast(notice: TableProps["notice"]) {
  const [own, setOwn] = useState<string | null>(null);
  // A message from before this screen opened has already been shown.
  const [seen] = useState(notice?.id ?? 0);
  const [hidden, setHidden] = useState(seen);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    if (!notice || notice.id === seen) return;
    sfx("error");
    vibrate("error");
    const t = setTimeout(() => setHidden(notice.id), 2200);
    return () => clearTimeout(t);
  }, [notice, seen]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const show = useCallback((text: string) => {
    setOwn(text);
    sfx("error");
    vibrate("error");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOwn(null), 2200);
  }, []);
  return { text: own ?? (notice && notice.id !== hidden ? notice.text : null), show };
}

/** A chime and two pulses when a new decision is yours, and three ticks with ten seconds left. */
export function useTurnAlert(turnKey: string, secs: number | null) {
  useEffect(() => {
    if (!turnKey) return;
    sfx("turn");
    vibrate("yourTurn");
  }, [turnKey]);
  const hurry = turnKey !== "" && secs !== null && secs <= 10 && secs > 0;
  useEffect(() => {
    if (hurry) {
      sfx("warn");
      vibrate("hurry");
    }
  }, [hurry]);
}

export interface Standings {
  winners: number[];
  /** Under the title, e.g. "Final scores after 5 rounds." */
  text: string;
  /** Seats from first to last, with what to show beside each. */
  rows: { seat: number; value: string }[];
}

interface FrameProps {
  p: TableProps;
  className?: string;
  /** Left and right of the top bar. */
  title: React.ReactNode;
  chip: React.ReactNode;
  toast: string | null;
  /** Seats being waited on, to show when they've lost connection. */
  waiting: number[];
  helpTitle: string;
  help: React.ReactNode;
  /** The final standings, once the last hand has been seen. */
  standings: Standings | null;
  children: React.ReactNode;
}

export function TableFrame({ p, className = "", title, chip, toast, waiting, helpTitle, help, standings, children }: FrameProps) {
  const { room, skew, send, conn, onLeave, onRules } = p;
  const [showHelp, setShowHelp] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const over = room.status === "ended";

  // The Android back button at the table: close an open sheet, or ask before leaving.
  useEffect(() => {
    const ask = () => {
      if (showHelp) setShowHelp(false);
      else setConfirmLeave((open) => !open);
    };
    window.addEventListener("taash:confirm-leave", ask);
    return () => window.removeEventListener("taash:confirm-leave", ask);
  }, [showHelp]);

  // Only step in when nobody who's here can move the game on.
  const stuck = !over && waiting.length > 0 && waiting.every((s) => room.players[s] && !room.players[s]!.connected);
  const away = stuck ? room.players[waiting[0]] : null;

  return (
    <main className={`app table ${className}`}>
      {conn === "reconnecting" && <div className="banner" role="status">Reconnecting…</div>}
      <div className="tbar">
        <span className="round">{title}</span>
        <span className="tbar-right">
          {chip}
          <button className="icon-btn" aria-label="How to play" onClick={() => setShowHelp(true)}>?</button>
          <button className="icon-btn" aria-label="Leave the game" onClick={() => (over ? onLeave() : setConfirmLeave(true))}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </span>
      </div>

      {children}

      {toast && <div className="toast" role="alert">{toast}</div>}

      {over && room.endReason && <EndedEarly reason={room.endReason} onHome={onLeave} />}
      {over && !room.endReason && standings && <GameOver room={room} standings={standings} send={send} onHome={onLeave} />}
      {away && <AwayAlert p={away} skew={skew} onLeave={() => setConfirmLeave(true)} />}

      {showHelp && (
        <>
          <div className="veil top" onClick={() => setShowHelp(false)} />
          <div className="sheet top" role="dialog" aria-labelledby="help-title">
            <h3 id="help-title">{helpTitle}</h3>
            <div className="explain stack">{help}</div>
            <button className="btn btn-primary" onClick={() => setShowHelp(false)}>Back to the game</button>
            <button className="btn btn-quiet" onClick={onRules}>All the rules</button>
          </div>
        </>
      )}

      {confirmLeave && !over && (
        <>
          <div className="veil top" onClick={() => setConfirmLeave(false)} />
          <div className="alert top" role="alertdialog" aria-labelledby="leave-title">
            <h3 id="leave-title">Leave this game?</h3>
            <p>The game ends for everyone at the table.</p>
            <button className="btn btn-primary" onClick={() => setConfirmLeave(false)}>Keep playing</button>
            <button className="btn btn-quiet" onClick={onLeave}>Leave the game</button>
          </div>
        </>
      )}
    </main>
  );
}

/** Another player: their picture (with the countdown on their turn), name and a line of detail. */
export function Opponent({ room, seat, className, secs, total, children }: { room: RoomView; seat: number; className: string; secs: number | null; total: number; children: React.ReactNode }) {
  const p = room.players[seat];
  return (
    <div className={`opp ${className}`}>
      <Ring secs={secs} total={total}>
        <Avatar name={p?.name ?? "?"} photo={p?.photo} seat={seat} away={!p?.connected} />
      </Ring>
      <span className="name">{p?.name}</span>
      {children}
    </div>
  );
}

/** The strip above your cards: you on the left, whose turn it is on the right. */
export function MeBar({ room, me, detail, children }: { room: RoomView; me: number; detail: React.ReactNode; children?: React.ReactNode }) {
  const p = room.players[me];
  return (
    <div className="me">
      <span className="who">
        <Avatar name={p?.name ?? "You"} photo={p?.photo} seat={me} />
        <span>
          You
          <span className="detail">{detail}</span>
        </span>
      </span>
      {children}
    </div>
  );
}

export function TurnBanner({ mine, text, secs }: { mine: boolean; text: string; secs: number | null }) {
  return (
    <span className={`turn-banner ${mine ? "" : "quiet"}`} role={mine ? "status" : undefined}>
      {text}
      {mine && secs !== null && <small>{secs}s left</small>}
    </span>
  );
}

/** "Next hand", then who's still to tap it. */
export function NextButton({ ready, secs, label, onNext }: { ready: boolean; secs: number | null; label: string; onNext: () => void }) {
  return (
    <button className="btn btn-primary" disabled={ready} onClick={onNext}>
      {ready ? `Waiting for others${secs !== null ? ` (${secs}s)` : ""}` : label}
    </button>
  );
}

function GameOver({ room, standings, send, onHome }: { room: RoomView; standings: Standings; send: Send; onHome: () => void }) {
  const { winners, rows, text } = standings;
  const me = Math.max(0, room.seat);
  const won = winners.includes(me);
  useEffect(() => {
    if (!won) return;
    sfx("win");
    vibrate("celebrate");
  }, [won]);
  const name = (i: number) => (i === me ? "You" : (room.players[i]?.name ?? ""));
  const asked = room.rematch.includes(room.you);
  const waitingFor = room.players.filter((p) => p && !room.rematch.includes(p.uid)).map((p) => (p!.uid === room.you ? "you" : p!.name));
  const title = won ? (winners.length > 1 ? "You share the win!" : "You won!") : `${winners.map(name).join(" and ")} ${winners.length > 1 ? "share the win" : "won"}`;
  return (
    <>
      <div className="veil" />
      <div className="sheet" role="dialog" aria-labelledby="over-title">
        <h3 id="over-title">{title}</h3>
        <p>{text}</p>
        <ol className="standings">
          {rows.map(({ seat, value }) => (
            <li key={seat} className={winners.includes(seat) ? "first" : ""}>
              <Avatar name={room.players[seat]?.name ?? "?"} photo={room.players[seat]?.photo} seat={seat} />
              <b>{name(seat)}</b>
              <span>{value}</span>
            </li>
          ))}
        </ol>
        <button className="btn btn-primary" disabled={asked} onClick={() => send({ t: "rematch" })}>
          {asked ? `Waiting for ${waitingFor.join(", ")}` : room.rematch.length ? `Play again (${room.rematch.length} of ${room.players.length} ready)` : "Play again"}
        </button>
        <button className="btn btn-quiet" onClick={onHome}>Back to games</button>
      </div>
    </>
  );
}

function EndedEarly({ reason, onHome }: { reason: string; onHome: () => void }) {
  useEffect(() => {
    vibrate("heavy");
  }, []);
  return (
    <>
      <div className="veil" />
      <div className="alert" role="alertdialog" aria-labelledby="early-title">
        <h3 id="early-title">Game over</h3>
        <p><b>{reason}.</b> The game can&apos;t go on without them.</p>
        <button className="btn btn-primary" onClick={onHome}>Back to games</button>
      </div>
    </>
  );
}

function AwayAlert({ p, skew, onLeave }: { p: NonNullable<RoomView["players"][number]>; skew: number; onLeave: () => void }) {
  const secs = useCountdown(p.holdUntil, skew);
  const m = secs === null ? null : `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
  return (
    <>
      <div className="veil" />
      <div className="alert" role="alertdialog" aria-labelledby="away-title">
        <Avatar name={p.name} photo={p.photo} seat={0} away />
        <h3 id="away-title">{p.name} lost connection</h3>
        <p>Their seat is kept for <b>{m}</b>. If they&apos;re not back by then, the game ends.</p>
        <button className="btn btn-quiet" onClick={onLeave}>Leave the game</button>
      </div>
    </>
  );
}

export const gameName = (room: RoomView) => GAMES[room.game].name;
