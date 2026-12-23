"use client";

import { useEffect, useState } from "react";
import { GAMES, type GameId } from "@/engine/games.ts";
import type { CreateOptions } from "@/engine/protocol.ts";
import { useRoom } from "@/lib/useRoom";
import type { Theme } from "@/lib/audio";
import { PUBLIC_URL, isNativeApp, shareText } from "@/lib/native";
import { Avatar, BackButton } from "./ui/bits";
import { Rules } from "./Rules";
import { ModeChoice } from "./screens";
import type { Player } from "./Taash";
import { useToast, type TableProps } from "./table/common";
import CallbreakTable from "./table/Callbreak";
import HeartsTable from "./table/Hearts";
import TeenPattiTable from "./table/TeenPatti";
import RummyTable from "./table/Rummy";

const TABLES: Record<GameId, React.ComponentType<TableProps>> = {
  callbreak: CallbreakTable,
  hearts: HeartsTable,
  teenpatti: TeenPattiTable,
  rummy: RummyTable,
};

interface Props {
  code: string;
  create?: CreateOptions;
  player: Player;
  onMusic: (t: Theme | null) => void;
  onHome: (message?: string) => void;
  onRetryCreate: () => void;
}

export default function RoomScreen({ code, create, player, onMusic, onHome, onRetryCreate }: Props) {
  const { room, conn, notice, skew, ended, send, leave } = useRoom(code, player.getToken, create);

  useEffect(() => {
    onMusic(room?.status === "playing" ? room.game : "lobby");
  }, [room?.status, room?.game, onMusic]);

  // A random new code was already in use: pick another one.
  useEffect(() => {
    if (ended?.code === "taken") onRetryCreate();
  }, [ended, onRetryCreate]);

  // Warn before closing the tab mid-game (browsers show their own wording).
  useEffect(() => {
    if (room?.status !== "playing") return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [room?.status]);

  // The rules open on top of the table, which stays connected underneath.
  const [showRules, setShowRules] = useState(false);
  useEffect(() => {
    const back = () => {
      if (showRules) setShowRules(false);
      else if (room?.status === "playing") window.dispatchEvent(new Event("taash:confirm-leave"));
      else {
        leave();
        onHome();
      }
    };
    window.addEventListener("taash:back", back);
    return () => window.removeEventListener("taash:back", back);
  }, [room?.status, showRules, leave, onHome]);

  if (ended && ended.code !== "taken") return <Gone ended={ended} onHome={() => onHome()} />;
  if (!room) {
    return (
      <main className="app">
        <div className="topline">
          <BackButton onClick={() => onHome()} />
          <h1>Table {code}</h1>
        </div>
        <p className="muted" style={{ marginTop: 24 }} role="status">{conn === "reconnecting" ? "Can't reach the game server. Trying again…" : "Joining the table…"}</p>
      </main>
    );
  }

  const quitToHome = () => {
    leave();
    onHome();
  };

  const rules = () => setShowRules(true);
  const Table = TABLES[room.game];
  return (
    <>
      {room.status === "lobby" ? (
        <Lobby room={room} send={send} onLeave={quitToHome} onRules={rules} conn={conn} notice={notice} />
      ) : (
        <Table room={room} skew={skew} send={send} notice={notice} conn={conn} onLeave={quitToHome} onRules={rules} />
      )}
      {showRules && <div className="over-table"><Rules game={room.game} onBack={() => setShowRules(false)} /></div>}
    </>
  );
}

function Gone({ ended, onHome }: { ended: { code: string; message: string }; onHome: () => void }) {
  const titles: Record<string, string> = { "not-found": "No table with that code", full: "This table is full", started: "This game has already started", closed: "This table has closed" };
  return (
    <main className="app">
      <div className="signin">
        <h1 className="brand display" style={{ marginTop: "18vh", fontSize: 34 }}>{titles[ended.code] ?? "Can't join this table"}</h1>
        <p className="lede">{ended.message}</p>
        <div className="bottom">
          <button className="btn btn-primary" onClick={onHome}>Back to games</button>
        </div>
      </div>
    </main>
  );
}

// ---------- the waiting room ----------
function Lobby({ room, send, onLeave, onRules, conn, notice }: Pick<TableProps, "room" | "send" | "onLeave" | "onRules" | "conn" | "notice">) {
  const toast = useToast(notice);
  const host = room.hostUid === room.you;
  const seated = room.players.filter(Boolean).length;
  const { name: game, min, max, modes } = GAMES[room.game];
  const missing = Math.max(0, min - seated);
  const ready = room.players.every((p) => !p || p.connected);
  const need = `Waiting for ${missing} more ${missing === 1 ? "player" : "players"}`;
  const [copied, setCopied] = useState(false);
  const hostName = room.players.find((p) => p?.uid === room.hostUid)?.name ?? "your friend";
  const link = isNativeApp() ? `${PUBLIC_URL}?join=${room.code}` : `${location.origin}${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/?join=${room.code}`;
  const invite = `Join my ${game} table on Taash. Code ${room.code}: ${link}`;

  const share = async () => {
    if (!(await shareText(invite))) void copy();
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(invite);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard refused; the code is on screen to read out.
    }
  };

  return (
    <main className="app">
      {conn === "reconnecting" && <div className="banner" role="status">Reconnecting…</div>}
      <div className="topline">
        <BackButton onClick={onLeave} label="Leave the table" />
        <h1>{host ? "Your table" : `${hostName}'s table`}</h1>
        <button className="icon-btn" aria-label={`${game} rules`} onClick={onRules}>?</button>
      </div>
      <p className="code-label">{min === max ? `${game} for ${max}. Share this code with ${max - 1} friends` : `${game} for ${min} to ${max}. Share this code with your friends`}</p>
      <div className="code" aria-label={`Table code ${room.code.split("").join(" ")}`}>
        {room.code.split("").map((d, i) => <span key={i} aria-hidden>{d}</span>)}
      </div>
      <div className="share">
        <button className="btn btn-quiet" onClick={share}>Share invite</button>
        <button className="btn btn-quiet" onClick={copy} aria-live="polite">{copied ? "Copied" : "Copy invite"}</button>
      </div>
      <div className={`seats ${max > 4 ? "many" : ""}`}>
        {room.players.map((p, i) =>
          p ? (
            <div key={i} className="seat">
              <Avatar name={p.name} photo={p.photo} seat={i} away={!p.connected} />
              <span>
                {p.uid === room.you ? "You" : p.name}
                <small>{!p.connected ? "Reconnecting…" : p.uid === room.hostUid ? "Host" : "Ready"}</small>
              </span>
            </div>
          ) : (
            <div key={i} className="seat empty">
              <span className="avatar" />
              <span>Empty</span>
            </div>
          ),
        )}
      </div>
      <ModeChoice modes={modes} mode={room.mode} onChange={(mode) => send({ t: "mode", mode })} disabled={!host} />
      <div className="bottom">
        {host ? (
          <button className="btn btn-primary" disabled={missing > 0 || !ready} onClick={() => send({ t: "start" })}>
            {missing ? need : !ready ? "Waiting for everyone to reconnect" : seated < max ? `Start with ${seated} players` : "Start the game"}
          </button>
        ) : (
          <p className="fine" role="status">{missing ? `${need}…` : `Waiting for ${hostName} to start…`}</p>
        )}
        {room.quick && <p className="fine">Quick test: shortest game, short timers</p>}
      </div>
      {toast.text && <div className="toast" role="alert">{toast.text}</div>}
    </main>
  );
}
