"use client";

import { useEffect, useRef, useState } from "react";
import { SUIT_SYMBOLS, type Card, type Suit } from "@/engine/cards.ts";
import { MAX_BID, totals, winners, type CallbreakView } from "@/engine/callbreak.ts";
import { QUICK_TIMING, TIMING, type CreateOptions, type RoomView } from "@/engine/protocol.ts";
import { useRoom } from "@/lib/useRoom";
import { sfx, type Theme } from "@/lib/audio";
import { vibrate } from "@/lib/haptics";
import { PUBLIC_URL, isNativeApp, shareText } from "@/lib/native";
import { Avatar, BackButton, CardImg, Ring, cardName, formatPoints, useCountdown } from "./ui/bits";
import { ModeChoice } from "./screens";
import type { Player } from "./Taash";
import type { RulesGame } from "./Rules";

const SUIT_NAMES: Record<Suit, string> = { S: "Spades", H: "Hearts", D: "Diamonds", C: "Clubs" };
const RED = (s: Suit) => s === "H" || s === "D";
const POS = ["me", "left", "top", "right"] as const;

interface Props {
  code: string;
  create?: CreateOptions;
  player: Player;
  onMusic: (t: Theme | null) => void;
  onRules: (g: RulesGame) => void;
  onHome: (message?: string) => void;
  onRetryCreate: () => void;
}

export default function RoomScreen({ code, create, player, onMusic, onRules, onHome, onRetryCreate }: Props) {
  const { room, conn, notice, skew, ended, send, leave } = useRoom(code, player.getToken, create);

  useEffect(() => {
    onMusic(room?.status === "playing" ? "table" : "lobby");
  }, [room?.status, onMusic]);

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

  useEffect(() => {
    const back = () => {
      if (room?.status === "playing") window.dispatchEvent(new Event("taash:confirm-leave"));
      else {
        leave();
        onHome();
      }
    };
    window.addEventListener("taash:back", back);
    return () => window.removeEventListener("taash:back", back);
  }, [room?.status, leave, onHome]);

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

  return room.status === "lobby" ? (
    <Lobby room={room} send={send} onLeave={quitToHome} onRules={() => onRules("callbreak")} conn={conn} />
  ) : (
    <Table room={room} skew={skew} send={send} notice={notice} conn={conn} onLeave={quitToHome} onRules={() => onRules("callbreak")} />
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
function Lobby({ room, send, onLeave, onRules, conn }: { room: RoomView; send: (m: import("@/engine/protocol.ts").ClientMessage) => void; onLeave: () => void; onRules: () => void; conn: string }) {
  const host = room.hostUid === room.you;
  const seated = room.players.filter(Boolean).length;
  const ready = room.players.every((p) => p?.connected);
  const [copied, setCopied] = useState(false);
  const hostName = room.players.find((p) => p?.uid === room.hostUid)?.name ?? "your friend";
  const link = isNativeApp() ? `${PUBLIC_URL}?join=${room.code}` : `${location.origin}${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/?join=${room.code}`;
  const invite = `Join my Callbreak table on Taash. Code ${room.code}: ${link}`;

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
        <button className="icon-btn" aria-label="Callbreak rules" onClick={onRules}>?</button>
      </div>
      <p className="code-label">Share this code with three friends</p>
      <div className="code" aria-label={`Table code ${room.code.split("").join(" ")}`}>
        {room.code.split("").map((d, i) => <span key={i} aria-hidden>{d}</span>)}
      </div>
      <div className="share">
        <button className="btn btn-quiet" onClick={share}>Share invite</button>
        <button className="btn btn-quiet" onClick={copy} aria-live="polite">{copied ? "Copied" : "Copy invite"}</button>
      </div>
      <div className="seats">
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
              <span>Waiting…</span>
            </div>
          ),
        )}
      </div>
      <ModeChoice mode={room.mode} onChange={(mode) => send({ t: "mode", mode })} disabled={!host} />
      <div className="bottom">
        {host ? (
          <button className="btn btn-primary" disabled={seated < 4 || !ready} onClick={() => send({ t: "start" })}>
            {seated < 4 ? `Waiting for ${4 - seated} more ${4 - seated === 1 ? "player" : "players"}` : ready ? "Start the game" : "Waiting for everyone to reconnect"}
          </button>
        ) : (
          <p className="fine" role="status">{seated < 4 ? `Waiting for ${4 - seated} more ${4 - seated === 1 ? "player" : "players"}…` : `Waiting for ${hostName} to start…`}</p>
        )}
        {room.quick && <p className="fine">Quick test: 1 round, short timers</p>}
      </div>
    </main>
  );
}

// ---------- the table ----------
type Send = (m: import("@/engine/protocol.ts").ClientMessage) => void;

function Table({ room, skew, send, notice, conn, onLeave, onRules }: { room: RoomView; skew: number; send: Send; notice: { id: number; text: string } | null; conn: string; onLeave: () => void; onRules: () => void }) {
  const s = room.state as CallbreakView;
  const me = Math.max(0, room.seat);
  const timing = room.quick ? QUICK_TIMING : TIMING;
  const secs = useCountdown(room.deadline, skew);
  const seatAt = (rel: number) => (me + rel) % 4;
  const myTurn = room.status === "playing" && s.turn === me && (s.phase === "playing" || s.phase === "bidding");
  // Each round (and each rematch) gets a key; the trump reveal shows until it's dismissed for that key.
  const roundKey = `${s.results.length}-${s.round}-${s.trump}-${s.redeals}`;
  const lastKey = s.lastTrick ? s.lastTrick.cards.map((c) => c.card).join() : "";
  const [revealDone, setRevealDone] = useState<string | null>(null);
  const [lastSeen, setLastSeen] = useState(lastKey);
  const reveal = revealDone !== roundKey && s.phase !== "gameOver";
  const showLast = lastKey !== "" && lastSeen !== lastKey;
  // Your turn: a key that changes each time a new decision is needed from you.
  const turnKey = myTurn ? `${s.round}-${s.phase}-${s.won.join()}-${s.trick.length}` : "";
  const [pick, setPick] = useState<{ card: Card; turn: string } | null>(null);
  const picked = pick && pick.turn === turnKey ? pick.card : null;
  const setPicked = (card: Card | null) => setPick(card ? { card, turn: turnKey } : null);
  const [bid, setBid] = useState<number | null>(null);
  const [help, setHelp] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [hiddenNotice, setHiddenNotice] = useState(0);
  const prev = useRef<CallbreakView | null>(null);

  // The Android back button at the table: close an open sheet, or ask before leaving.
  useEffect(() => {
    const ask = () => {
      if (help) setHelp(false);
      else setConfirmLeave((open) => !open);
    };
    window.addEventListener("taash:confirm-leave", ask);
    return () => window.removeEventListener("taash:confirm-leave", ask);
  }, [help]);

  // A new round: shuffle, then the trump reveal for about two seconds.
  useEffect(() => {
    if (s.phase === "gameOver") return;
    sfx("shuffle");
    const a = setTimeout(() => sfx("reveal"), 300);
    const b = setTimeout(() => setRevealDone(roundKey), 2400);
    return () => {
      clearTimeout(a);
      clearTimeout(b);
    };
    // Only when the round changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roundKey]);

  // A finished trick stays in the middle for a moment so everyone sees who won it.
  useEffect(() => {
    if (!lastKey || lastKey === lastSeen) return;
    sfx("play");
    const a = setTimeout(() => sfx("trick"), 250);
    const b = setTimeout(() => setLastSeen(lastKey), 1300);
    return () => {
      clearTimeout(a);
      clearTimeout(b);
    };
  }, [lastKey, lastSeen]);

  // Other cards landing, winning a trick and winning the game.
  useEffect(() => {
    const p = prev.current;
    prev.current = s;
    if (!p) return;
    if (s.trick.length > p.trick.length) sfx("play");
    if (s.lastTrick && s.lastTrick.winner === me && lastKey !== (p.lastTrick ? p.lastTrick.cards.map((c) => c.card).join() : "")) vibrate("win");
    if (s.phase === "gameOver" && p.phase !== "gameOver" && winners(s).includes(me)) {
      sfx("win");
      vibrate("celebrate");
    }
  }, [s, me, lastKey]);

  // Your turn: a chime and two pulses. Ten seconds left: three quick ticks.
  useEffect(() => {
    if (!turnKey) return;
    sfx("turn");
    vibrate("yourTurn");
  }, [turnKey]);
  const hurry = myTurn && secs !== null && secs <= 10 && secs > 0;
  useEffect(() => {
    if (hurry) {
      sfx("warn");
      vibrate("hurry");
    }
  }, [hurry]);

  // A move the server refused: show why for a couple of seconds.
  useEffect(() => {
    if (!notice) return;
    sfx("error");
    vibrate("error");
    const t = setTimeout(() => setHiddenNotice(notice.id), 2200);
    return () => clearTimeout(t);
  }, [notice]);
  const shownToast = toast ?? (notice && notice.id !== hiddenNotice ? notice.text : null);

  const tapCard = (card: Card) => {
    if (!myTurn || s.phase !== "playing") {
      sfx("select");
      return;
    }
    if (!s.legal.includes(card)) {
      setToast(s.trick.length && s.hand.some((c) => c.endsWith(s.trick[0].card.slice(-1))) ? "You must follow the suit that was led." : "You must play a trump.");
      sfx("error");
      vibrate("error");
      setTimeout(() => setToast(null), 2200);
      return;
    }
    if (picked === card) {
      send({ t: "move", action: { type: "play", card } });
      vibrate("tap");
      setPicked(null);
    } else {
      setPicked(card);
      sfx("select");
      vibrate("tick");
    }
  };

  const players = room.players;
  const name = (seat: number) => (seat === me ? "You" : players[seat]?.name ?? "Player");
  const waitingSeat = s.phase === "playing" || s.phase === "bidding" ? s.turn : null;
  const awayWaiting = waitingSeat !== null && waitingSeat !== me && players[waitingSeat] && !players[waitingSeat]!.connected ? players[waitingSeat]! : null;
  const tally = (seat: number) => (s.mode === "bid" && s.bids[seat] !== null ? `${s.won[seat]}/${s.bids[seat]}` : `${s.won[seat]}`);
  const trick = s.trick.length === 0 && showLast && s.lastTrick ? s.lastTrick.cards : s.trick;
  const gameOver = room.status === "ended";

  return (
    <main className="app table">
      {conn === "reconnecting" && <div className="banner" role="status">Reconnecting…</div>}
      <div className="tbar">
        <span className="round">Round <b>{s.round}</b> of {s.rounds}</span>
        <span className="tbar-right">
          <span className="trump-chip" aria-label={`Trump suit: ${SUIT_NAMES[s.trump]}`}>
            <i className={RED(s.trump) ? "red" : ""} aria-hidden>{SUIT_SYMBOLS[s.trump]}</i>Trump
          </span>
          <button className="icon-btn" aria-label="How to play" onClick={() => setHelp(true)}>?</button>
          <button className="icon-btn" aria-label="Leave the game" onClick={() => setConfirmLeave(true)}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </span>
      </div>

      <div className="felt">
        {[1, 2, 3].map((rel) => {
          const seat = seatAt(rel);
          const p = players[seat];
          const turn = waitingSeat === seat && !gameOver;
          return (
            <div key={rel} className={`opp ${POS[rel]}`}>
              <Ring secs={turn ? secs : null} total={timing.turn / 1000}>
                <Avatar name={p?.name ?? "?"} photo={p?.photo} seat={seat} away={!p?.connected} />
              </Ring>
              <span className="name">{p?.name}</span>
              {s.phase === "bidding" && s.bids[seat] === null ? (
                <span className={`bubble ${turn ? "gold" : ""}`}>{turn ? "Calling…" : "Waiting"}</span>
              ) : (
                <span className="tally" aria-label={s.mode === "bid" ? `${s.won[seat]} tricks won of ${s.bids[seat]} called` : `${s.won[seat]} tricks won`}><b>{tally(seat)}</b> {s.mode === "bid" ? "won/call" : "tricks"}</span>
              )}
            </div>
          );
        })}

        <div className="trick" aria-live="polite">
          {trick.map((t) => {
            const rel = (t.seat - me + 4) % 4;
            return <CardImg key={t.card} card={t.card} className={`tc p-${POS[rel]} fresh`} />;
          })}
          {myTurn && s.phase === "playing" && trick === s.trick && <div className="slot" aria-hidden>{picked ? "Tap again" : "Your card"}</div>}
          {trick === s.lastTrick?.cards && s.lastTrick && (
            <p className="trick-note"><b>{name(s.lastTrick.winner)}</b> {s.lastTrick.winner === me ? "win" : "wins"} the trick</p>
          )}
        </div>
      </div>

      <div className="me">
        <span className="who">
          <Avatar name={player(room).name} photo={player(room).photo} seat={me} />
          <span>
            You
            <span className="tally" style={{ display: "block", fontSize: 13, color: "var(--text-soft)", fontWeight: 400 }}>
              {s.phase === "bidding" && s.bids[me] === null ? "Not called yet" : `${tally(me)} ${s.mode === "bid" ? "won/call" : "tricks"}`}
            </span>
          </span>
        </span>
        {myTurn ? (
          <span className="turn-banner" role="status">
            {s.phase === "bidding" ? "Your call" : "Your turn"}
            {secs !== null && <small>{secs}s left</small>}
          </span>
        ) : waitingSeat !== null && !gameOver && s.phase !== "roundOver" ? (
          <span className="turn-banner quiet">{name(waitingSeat)}&apos;s {s.phase === "bidding" ? "call" : "turn"}</span>
        ) : null}
      </div>

      <div className={`hand ${myTurn && s.phase === "playing" ? "my-turn" : ""}`} style={{ "--n": s.hand.length } as React.CSSProperties} role="group" aria-label="Your cards">
        {s.hand.map((card, i) => {
          const ok = s.legal.includes(card);
          return (
            <button key={card} style={{ "--i": i } as React.CSSProperties} className={`${ok ? "ok" : "dim"} ${picked === card ? "picked" : ""}`} onClick={() => tapCard(card)} aria-label={`${cardName(card)}${myTurn && s.phase === "playing" ? (ok ? "" : ", can't play now") : ""}`} aria-pressed={picked === card}>
              <CardImg card={card} />
            </button>
          );
        })}
      </div>
      <p className="hand-hint">{myTurn && s.phase === "playing" ? (picked ? `Tap the ${cardName(picked)} again to play it` : "Tap a lifted card, then tap again to play") : " "}</p>

      {shownToast && <div className="toast" role="alert">{shownToast}</div>}

      {/* Bidding */}
      {myTurn && s.phase === "bidding" && !reveal && (
        <>
          <div className="sheet bid-panel" role="dialog" aria-labelledby="bid-title">
            <h3 id="bid-title">How many tricks will you win?</h3>
            <p>Trump is {SUIT_NAMES[s.trump]}. {s.bids.some((b) => b !== null) ? `Calls so far: ${s.bids.map((b, i) => (b === null ? null : `${name(i)} ${b}`)).filter(Boolean).join(", ")}.` : "You call first."}</p>
            <div className="bids">
              {Array.from({ length: MAX_BID }, (_, i) => i + 1).map((n) => (
                <button key={n} aria-pressed={bid === n} onClick={() => { setBid(n); sfx("select"); vibrate("tick"); }}>{n}</button>
              ))}
            </div>
            <button className="btn btn-primary" disabled={bid === null} onClick={() => { send({ t: "move", action: { type: "bid", tricks: bid! } }); vibrate("tap"); setBid(null); }}>
              {bid === null ? "Pick a number" : `Call ${bid}`}
            </button>
            {secs !== null && <p style={{ textAlign: "center", marginTop: 10, fontSize: 14 }}>{secs}s left. If time runs out you call 1.</p>}
          </div>
        </>
      )}

      {/* Trump reveal at the start of each round */}
      {reveal && (
        <div className="reveal" role="status" onClick={() => setRevealDone(roundKey)}>
          <div className="medallion">
            <svg viewBox="0 0 230 230" aria-hidden>
              <circle cx="115" cy="115" r="110" fill="var(--strong)" stroke="var(--accent)" strokeWidth="5" />
              <circle cx="115" cy="115" r="96" fill="none" stroke="var(--accent)" strokeWidth="1.5" strokeDasharray="3 7" />
            </svg>
            <span className={`suit ${RED(s.trump) ? "red" : ""}`} aria-hidden>{SUIT_SYMBOLS[s.trump]}</span>
          </div>
          <h2>{SUIT_NAMES[s.trump]} are trumps</h2>
          <p>Round {s.round} of {s.rounds}{s.redeals ? `. Dealt again ${s.redeals === 1 ? "once" : `${s.redeals} times`} so everyone has a trump.` : ""}</p>
        </div>
      )}

      {/* Round scores */}
      {s.phase === "roundOver" && !showLast && (
        <>
          <div className="veil" />
          <div className="sheet" role="dialog" aria-labelledby="round-title">
            <h3 id="round-title">Round {s.round} scores</h3>
            <ScoreTable s={s} me={me} players={players} />
            <button className="btn btn-primary" disabled={s.ready[me]} onClick={() => send({ t: "move", action: { type: "ready" } })}>
              {s.ready[me] ? `Waiting for others${secs !== null ? ` (${secs}s)` : ""}` : "Next round"}
            </button>
          </div>
        </>
      )}

      {/* Game over */}
      {gameOver && (room.endReason ? <EndedEarly reason={room.endReason} onHome={onLeave} /> : <GameOver room={room} s={s} me={me} send={send} onHome={onLeave} />)}

      {/* Someone dropped out on their turn */}
      {awayWaiting && !gameOver && <AwayAlert p={awayWaiting} skew={skew} onLeave={() => setConfirmLeave(true)} />}

      {help && (
        <>
          <div className="veil" onClick={() => setHelp(false)} />
          <div className="sheet" role="dialog" aria-labelledby="help-title">
            <h3 id="help-title">Callbreak in short</h3>
            <div className="explain" style={{ display: "grid", gap: 8 }}>
              <span><b>Follow the suit</b> that was led if you can. If you can&apos;t, you <b>must play a trump</b> ({SUIT_NAMES[s.trump]} this round). With neither, play anything.</span>
              <span>The highest trump wins the trick; otherwise the highest card of the suit that was led. The winner leads next.</span>
              {s.mode === "bid" ? (
                <span>Make your call and you score it, plus 0.1 for each extra trick. Fall short and you lose your call.</span>
              ) : (
                <span>Every trick you win is one point.</span>
              )}
              <span>You have {timing.turn / 1000} seconds a turn. If time runs out, your lowest allowed card is played for you.</span>
            </div>
            <button className="btn btn-primary" onClick={() => setHelp(false)}>Back to the game</button>
            <button className="btn btn-quiet" onClick={onRules}>All the rules</button>
          </div>
        </>
      )}

      {confirmLeave && (
        <>
          <div className="veil" onClick={() => setConfirmLeave(false)} />
          <div className="alert" role="alertdialog" aria-labelledby="leave-title">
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

function player(room: RoomView) {
  return room.players[Math.max(0, room.seat)] ?? { name: "You", photo: null };
}

function ScoreTable({ s, me, players }: { s: CallbreakView; me: number; players: RoomView["players"] }) {
  const last = s.results[s.results.length - 1];
  const tot = totals(s);
  const best = Math.max(...tot);
  const name = (i: number) => (i === me ? "You" : players[i]?.name ?? "");
  const mine = last && s.mode === "bid" ? (last.won[me] >= (last.bids[me] ?? 0) ? `You called ${last.bids[me]} and won ${last.won[me]}, so you score ${formatPoints(last.points[me])}.` : `You called ${last.bids[me]} but won ${last.won[me]}, so you lose ${last.bids[me]}.`) : last ? `You won ${last.won[me]} ${last.won[me] === 1 ? "trick" : "tricks"} this round.` : "";
  return (
    <>
      <table className="scores">
        <thead>
          <tr>
            <th>Player</th>
            {s.mode === "bid" && <th>Call</th>}
            <th>Won</th>
            <th>Round</th>
            <th>Total</th>
          </tr>
        </thead>
        <tbody>
          {[0, 1, 2, 3].map((i) => (
            <tr key={i} className={tot[i] === best ? "lead" : ""}>
              <td><span className="pname"><Avatar name={players[i]?.name ?? "?"} photo={players[i]?.photo} seat={i} />{name(i)}</span></td>
              {s.mode === "bid" && <td>{last?.bids[i]}</td>}
              <td>{last?.won[i]}</td>
              <td className={last && last.points[i] < 0 ? "neg" : ""}>{last ? formatPoints(last.points[i]) : ""}</td>
              <td className="total">{formatPoints(tot[i])}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="explain">{mine}</p>
    </>
  );
}

function GameOver({ room, s, me, send, onHome }: { room: RoomView; s: CallbreakView; me: number; send: Send; onHome: () => void }) {
  const tot = totals(s);
  const win = winners(s);
  const order = [0, 1, 2, 3].sort((a, b) => tot[b] - tot[a]);
  const name = (i: number) => (i === me ? "You" : room.players[i]?.name ?? "");
  const asked = room.rematch.includes(room.you);
  const waitingFor = room.players.filter((p) => p && !room.rematch.includes(p.uid)).map((p) => (p!.uid === room.you ? "you" : p!.name));
  const title = win.includes(me) ? (win.length > 1 ? "You share the win!" : "You won!") : `${win.map(name).join(" and ")} ${win.length > 1 ? "share the win" : "won"}`;
  return (
    <>
      <div className="veil" />
      <div className="sheet" role="dialog" aria-labelledby="over-title">
        <h3 id="over-title">{title}</h3>
        <p>Final scores after {s.rounds} {s.rounds === 1 ? "round" : "rounds"}.</p>
        <ol className="standings">
          {order.map((i) => (
            <li key={i} className={win.includes(i) ? "first" : ""}>
              <Avatar name={room.players[i]?.name ?? "?"} photo={room.players[i]?.photo} seat={i} />
              <b>{name(i)}</b>
              <span>{formatPoints(tot[i])}</span>
            </li>
          ))}
        </ol>
        <button className="btn btn-primary" disabled={asked} onClick={() => send({ t: "rematch" })}>
          {asked ? `Waiting for ${waitingFor.join(", ")}` : room.rematch.length ? `Play again (${room.rematch.length} of 4 ready)` : "Play again"}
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
