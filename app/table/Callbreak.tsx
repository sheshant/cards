"use client";

import { useEffect, useState } from "react";
import { SUIT_NAMES, SUIT_SYMBOLS, type Card, type Suit } from "@/engine/cards.ts";
import { MAX_BID, totals, winners, type CallbreakView } from "@/engine/callbreak.ts";
import type { RoomView } from "@/engine/protocol.ts";
import { sfx } from "@/lib/audio";
import { vibrate } from "@/lib/haptics";
import { Avatar, CardImg, cardName, formatPoints } from "../ui/bits";
import { MeBar, NextButton, Opponent, TableFrame, TurnBanner, useSeats, useToast, useTurnAlert, type TableProps } from "./common";
import { Hand, POS, Trick, usePick, useTrick } from "./trick";

const RED = (s: Suit) => s === "H" || s === "D";

export default function CallbreakTable(p: TableProps) {
  const { room, notice } = p;
  const s = room.state as CallbreakView;
  const { me, secs, turnSecs, seatAt, name, move } = useSeats(p);
  const over = room.status === "ended";
  const toast = useToast(notice);
  const waitingSeat = !over && (s.phase === "playing" || s.phase === "bidding") ? s.turn : null;
  const myTurn = waitingSeat === me;
  const playing = myTurn && s.phase === "playing";
  // Changes each time a new decision is needed from you.
  const turnKey = myTurn ? `${s.round}-${s.phase}-${s.won.join()}-${s.trick.length}` : "";
  useTurnAlert(turnKey, secs);
  const { picked, tap } = usePick(turnKey);
  const { showLast, cards: trick } = useTrick(s.trick, s.lastTrick, me);
  const [bid, setBid] = useState<number | null>(null);

  // Each round (and each rematch) gets a key; the trump reveal shows until it's dismissed for that key.
  const roundKey = `${s.round}-${s.trump}-${s.redeals}`;
  const [revealDone, setRevealDone] = useState<string | null>(null);
  const reveal = revealDone !== roundKey && (s.phase === "looking" || s.phase === "bidding" || s.phase === "playing");
  const looking = s.phase === "looking" && !over;
  const unready = looking ? s.ready.flatMap((r, i) => (r ? [] : [i])) : [];
  useEffect(() => {
    if (s.phase === "gameOver" || s.phase === "roundOver") return;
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

  const tapCard = (card: Card) => {
    if (!playing) return sfx("select");
    if (!s.legal.includes(card)) return toast.show(s.trick.length && s.hand.some((c) => c.endsWith(s.trick[0].card.slice(-1))) ? "You must follow the suit that was led." : "You must play a trump.");
    tap(card, () => move({ type: "play", card }));
  };

  const tally = (seat: number) => (s.mode === "bid" && s.bids[seat] !== null ? `${s.won[seat]}/${s.bids[seat]}` : `${s.won[seat]}`);
  const tot = totals(s);

  return (
    <TableFrame
      p={p}
      title={<>Round <b>{s.round}</b> of {s.rounds}</>}
      chip={
        <span className="trump-chip" aria-label={`Trump suit: ${SUIT_NAMES[s.trump]}`}>
          <i className={RED(s.trump) ? "red" : ""} aria-hidden>{SUIT_SYMBOLS[s.trump]}</i>Trump
        </span>
      }
      toast={toast.text}
      waiting={looking ? unready : waitingSeat === null ? [] : [waitingSeat]}
      standings={
        s.phase === "gameOver" && !showLast
          ? {
              winners: winners(s),
              text: `Final scores after ${s.rounds} ${s.rounds === 1 ? "round" : "rounds"}.`,
              rows: [0, 1, 2, 3].sort((a, b) => tot[b] - tot[a]).map((seat) => ({ seat, value: formatPoints(tot[seat]) })),
            }
          : null
      }
      helpTitle="Callbreak in short"
      help={
        <>
          <span><b>Follow the suit</b> that was led if you can. If you can&apos;t, you <b>must play a trump</b> ({SUIT_NAMES[s.trump]} this round). With neither, play anything.</span>
          <span>The highest trump wins the trick; otherwise the highest card of the suit that was led. The winner leads next.</span>
          <span>{s.mode === "bid" ? "Make your call and you score it, plus 0.1 for each extra trick. Fall short and you lose your call." : "Every trick you win is one point."}</span>
          <span>You have {turnSecs} seconds a turn. If time runs out, your lowest allowed card is played for you.</span>
        </>
      }
    >
      <div className={`felt ${looking ? "looking" : ""}`}>
        {[1, 2, 3].map((rel) => {
          const seat = seatAt(rel);
          const turn = waitingSeat === seat;
          return (
            <Opponent key={rel} room={room} seat={seat} className={POS[rel]} secs={turn ? secs : null} total={turnSecs}>
              {looking ? (
                <span className={`bubble ${s.ready[seat] ? "gold" : ""}`}>{s.ready[seat] ? "Ready" : "Looking"}</span>
              ) : s.phase === "bidding" && s.bids[seat] === null ? (
                <span className={`bubble ${turn ? "gold" : ""}`}>{turn ? "Calling…" : "Waiting"}</span>
              ) : (
                <span className="tally" aria-label={s.mode === "bid" ? `${s.won[seat]} tricks won of ${s.bids[seat]} called` : `${s.won[seat]} tricks won`}><b>{tally(seat)}</b> {s.mode === "bid" ? "won/call" : "tricks"}</span>
              )}
            </Opponent>
          );
        })}
        <Trick cards={trick} me={me} lastTrick={s.lastTrick} showSlot={playing} picked={picked !== null} name={name} />
      </div>

      <MeBar room={room} me={me} detail={s.phase === "bidding" && s.bids[me] === null ? "Not called yet" : `${tally(me)} ${s.mode === "bid" ? "won/call" : "tricks"}`}>
        {waitingSeat !== null && <TurnBanner mine={myTurn} secs={secs} text={myTurn ? (s.phase === "bidding" ? "Your call" : "Your turn") : `${name(waitingSeat)}'s ${s.phase === "bidding" ? "call" : "turn"}`} />}
      </MeBar>
      <Hand cards={s.hand} active={playing} ok={(c) => s.legal.includes(c)} picked={picked ? [picked] : []} onTap={tapCard} />
      <p className="hand-hint">{playing ? (picked ? `Tap the ${cardName(picked)} again to play it` : "Tap a lifted card, then tap again to play") : " "}</p>

      {myTurn && s.phase === "bidding" && !reveal && (
        <div className="sheet bid-panel" role="dialog" aria-labelledby="bid-title">
          <h3 id="bid-title">How many tricks will you win?</h3>
          <p>Trump is {SUIT_NAMES[s.trump]}. {s.bids.some((b) => b !== null) ? `Calls so far: ${s.bids.map((b, i) => (b === null ? null : `${name(i)} ${b}`)).filter(Boolean).join(", ")}.` : "You call first."}</p>
          <div className="bids">
            {Array.from({ length: MAX_BID }, (_, i) => i + 1).map((n) => (
              <button key={n} aria-pressed={bid === n} onClick={() => { setBid(n); sfx("select"); vibrate("tick"); }}>{n}</button>
            ))}
          </div>
          <button className="btn btn-primary" disabled={bid === null} onClick={() => { move({ type: "bid", tricks: bid! }); vibrate("tap"); setBid(null); }}>
            {bid === null ? "Pick a number" : `Call ${bid}`}
          </button>
          {secs !== null && <p className="center" style={{ marginTop: 10, fontSize: 14 }}>{secs}s left. If time runs out you call 1.</p>}
        </div>
      )}

      {looking && !reveal && (
        <LookPanel
          s={s}
          ready={s.ready[me]}
          waitingFor={unready.filter((i) => i !== me).map(name)}
          onReady={() => { move({ type: "ready" }); vibrate("tap"); }}
        />
      )}

      {reveal && !over && (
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

      {s.phase === "roundOver" && !showLast && !over && (
        <>
          <div className="veil" />
          <div className="sheet" role="dialog" aria-labelledby="round-title">
            <h3 id="round-title">Round {s.round} scores</h3>
            <ScoreTable s={s} me={me} players={room.players} />
            <NextButton ready={s.ready[me]} secs={secs} label="Next round" onNext={() => move({ type: "ready" })} />
          </div>
        </>
      )}
    </TableFrame>
  );
}

/** Before play without bidding: every card face in full, until all four players say they're ready. */
function LookPanel({ s, ready, waitingFor, onReady }: { s: CallbreakView; ready: boolean; waitingFor: string[]; onReady: () => void }) {
  const others = waitingFor.length > 1 ? `${waitingFor.slice(0, -1).join(", ")} and ${waitingFor.at(-1)}` : waitingFor[0];
  const trumps = s.hand.filter((c) => c.endsWith(s.trump)).length;
  return (
    <div className="sheet look" role="dialog" aria-labelledby="look-title">
      <h3 id="look-title">Your cards</h3>
      <p>{SUIT_NAMES[s.trump]} are trumps. You have {trumps}.</p>
      <ul className="look-cards">
        {s.hand.map((c) => (
          <li key={c} className={c.endsWith(s.trump) ? "trump" : ""}><CardImg card={c} /></li>
        ))}
      </ul>
      <button className="btn btn-primary" disabled={ready} onClick={onReady}>{ready ? `Waiting for ${others ?? "the others"}` : "I'm ready"}</button>
      <p className="center look-note" role="status">{ready || others ? "Play starts when everyone is ready." : "Everyone else is ready."}</p>
    </div>
  );
}

function ScoreTable({ s, me, players }: { s: CallbreakView; me: number; players: RoomView["players"] }) {
  const last = s.results[s.results.length - 1];
  if (!last) return null;
  const tot = totals(s);
  const best = Math.max(...tot);
  const call = last.bids[me];
  const mine =
    s.mode !== "bid"
      ? `You won ${last.won[me]} ${last.won[me] === 1 ? "trick" : "tricks"} this round.`
      : last.won[me] >= (call ?? 0)
        ? `You called ${call} and won ${last.won[me]}, so you score ${formatPoints(last.points[me])}.`
        : `You called ${call} but won ${last.won[me]}, so you lose ${call}.`;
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
          {players.map((pl, i) => (
            <tr key={i} className={tot[i] === best ? "lead" : ""}>
              <td><span className="pname"><Avatar name={pl?.name ?? "?"} photo={pl?.photo} seat={i} />{i === me ? "You" : pl?.name}</span></td>
              {s.mode === "bid" && <td>{last.bids[i]}</td>}
              <td>{last.won[i]}</td>
              <td className={last.points[i] < 0 ? "neg" : ""}>{formatPoints(last.points[i])}</td>
              <td className="total">{formatPoints(tot[i])}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="explain">{mine}</p>
    </>
  );
}
