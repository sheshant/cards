"use client";

import { useEffect, useState } from "react";
import type { Card } from "@/engine/cards.ts";
import { chaalPrice, raisePrice, tpName, tpOptions, tpScore, tpWinners, TP_RANKS, type TeenPattiView } from "@/engine/teenpatti.ts";
import { sfx } from "@/lib/audio";
import { vibrate } from "@/lib/haptics";
import { CardImg } from "../ui/bits";
import { NextButton, Opponent, TableFrame, useSeats, useToast, useTurnAlert, type TableProps } from "./common";

/** Where the other players sit, going clockwise from your left, for 1 to 5 of them. */
const PLACES = [[], ["tc"], ["tl", "tr"], ["ml", "tc", "mr"], ["ml", "tl", "tr", "mr"], ["ml", "tl", "tc", "tr", "mr"]];
const chips = (n: number) => n.toLocaleString("en-IN");

export default function TeenPattiTable(p: TableProps) {
  const { room, notice } = p;
  const s = room.state as TeenPattiView;
  const { me, n, secs, turnSecs, seatAt, name, move } = useSeats(p);
  const over = room.status === "ended";
  const toast = useToast(notice);
  const betting = s.phase === "betting" && !over;
  const myTurn = betting && s.turn === me;
  useTurnAlert(myTurn ? `${s.hand}-${s.moves}` : "", secs);
  const blind = s.status[me] === "blind";
  const mine = s.status[me];
  const result = s.result;
  // After the last hand, show who won it before the final standings.
  const [seenFinal, setSeenFinal] = useState(false);
  if (seenFinal && s.phase !== "gameOver") setSeenFinal(false);

  useEffect(() => {
    if (s.phase === "betting") sfx("shuffle");
  }, [s.hand, s.phase]);
  // Chips landing in the pot, and a hand won or lost.
  useEffect(() => {
    if (s.moves > 0) sfx(s.last?.act === "pack" ? "select" : "chips");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.moves, s.hand]);
  const change = result?.change[me] ?? 0;
  useEffect(() => {
    if (!result) return;
    const won = result.winners.includes(me);
    sfx(won ? "win" : "trick");
    if (change !== 0) vibrate(won ? "win" : "heavy");
    // Only when a hand finishes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.hand, result !== null]);

  const o = tpOptions(s, me);
  const act = (type: "see" | "chaal" | "raise" | "pack" | "show") => {
    move({ type });
    vibrate("tap");
  };

  const lastText = () => {
    const l = s.last;
    if (!l) return `Everyone put in the boot of ${s.stake}`;
    const you = l.seat === me;
    const who = name(l.seat);
    if (l.act === "see") return `${who} looked at ${you ? "your" : "their"} cards`;
    if (l.act === "pack") return `${who} packed`;
    if (l.act === "raise") return `${who} raised to ${chips(l.amount)}`;
    if (l.act === "show") return `${who} asked for a show`;
    if (l.act === "allin") return `${who} went all in with ${chips(l.amount)}`;
    return `${who} played chaal for ${chips(l.amount)}`;
  };

  const status = (seat: number) => {
    if (result?.winners.includes(seat)) return { text: result.winners.length > 1 ? "Shares the pot" : "Wins", gold: true };
    if (result?.shown[seat]) return { text: tpName(result.shown[seat]!), gold: false };
    return { text: { blind: "Blind", seen: "Seen", packed: "Packed", out: "Out of chips" }[s.status[seat]], gold: false };
  };

  const order = s.chips.map((_, i) => i).sort((a, b) => s.chips[b] - s.chips[a]);
  const myKind = s.cards ? tpScore(s.cards)[0] : -1;

  return (
    <TableFrame
      p={p}
      className="teenpatti"
      title={<>Hand <b>{s.hand}</b> of {s.maxHands}</>}
      chip={<span className="trump-chip" aria-label={`You have ${chips(s.chips[me])} chips`}><i className="chip-i" aria-hidden />{chips(s.chips[me])}</span>}
      toast={toast.text}
      waiting={betting ? [s.turn] : []}
      standings={
        s.phase === "gameOver" && seenFinal
          ? {
              winners: tpWinners(s),
              text: `Chips after ${s.hand} ${s.hand === 1 ? "hand" : "hands"}. Everyone started with 1,000.`,
              rows: order.map((seat) => ({ seat, value: chips(s.chips[seat]) })),
            }
          : null
      }
      helpTitle="Hand rankings, best first"
      help={
        <>
          <ol className="rank-list">
            {TP_RANKS.map((r, i) => ({ r, i })).reverse().map(({ r, i }) => (
              <li key={r} className={i === myKind ? "yours" : ""}>
                <b>{r}</b>
                <span>{["None of the others", "Two of the same rank", "Three of the same suit", "Three in a row, mixed suits", "Three in a row, same suit", "Three of the same rank"][i]}{i === myKind ? ". This is your hand." : ""}</span>
              </li>
            ))}
          </ol>
          <span><b>Blind</b> players pay the stake; once you&apos;ve looked at your cards you pay double. A raise doubles the stake.</span>
          <span>With two players left, either can ask for a <b>show</b>. You have {turnSecs} seconds a turn; if time runs out, you pack.</span>
        </>
      }
    >
      <div className="felt">
        {Array.from({ length: n - 1 }, (_, k) => {
          const seat = seatAt(k + 1);
          const shown = result?.shown[seat];
          const st = status(seat);
          const quiet = s.status[seat] === "packed" || s.status[seat] === "out";
          return (
            <div key={seat} className={`tp-seat ${PLACES[n - 1][k]} ${quiet ? "packed" : ""}`}>
              {shown ? (
                <div className="tp-shown">{shown.map((c) => <CardImg key={c} card={c} />)}</div>
              ) : (
                <div className="tp-backs" aria-hidden>{s.status[seat] !== "out" && [0, 1, 2].map((i) => <i key={i} />)}</div>
              )}
              <Opponent room={room} seat={seat} className="inline" secs={betting && s.turn === seat ? secs : null} total={turnSecs}>
                <span className="tally"><b>{chips(s.chips[seat])}</b> chips</span>
                <span className={`bubble ${st.gold ? "gold" : ""}`}>{st.text}</span>
              </Opponent>
            </div>
          );
        })}
        <div className="pot">
          <div className="chips" aria-hidden><i /><i /><i /><i /></div>
          <b>Pot {chips(s.pot)}</b>
          <span aria-live="polite">{lastText()}</span>
        </div>
      </div>

      <div className="tp-me">
        {result ? (
          <div className="tp-label" role="status">
            <b>{result.winners.includes(me) ? (result.winners.length > 1 ? "You share the pot" : `You win ${chips(result.pot)}`) : `${result.winners.map(name).join(" and ")} ${result.winners.length > 1 ? "share" : "wins"} ${chips(result.pot)}`}</b>
            <span>
              {result.how === "packed" ? "Everyone else packed." : result.shown[result.winners[0]] ? `${tpName(result.shown[result.winners[0]]!)}.` : ""}
              {!result.winners.includes(me) && change < 0 ? ` You lost ${chips(-change)}.` : ""}
            </span>
          </div>
        ) : (
          <div className="tp-label">
            <b>{mine === "packed" ? "You packed" : mine === "out" ? "You're out of chips" : s.cards ? tpName(s.cards) : "Playing blind"}</b>
            <span className={myTurn ? "now" : ""}>{myTurn ? `Your turn, ${secs ?? turnSecs} seconds left` : betting ? `${name(s.turn)}'s turn` : ""}</span>
          </div>
        )}
        {mine !== "out" && (
          <div className={`tp-cards ${mine === "packed" ? "packed" : ""}`}>
            {s.cards ? s.cards.map((c: Card) => <CardImg key={c} card={c} />) : [0, 1, 2].map((i) => <i key={i} className="cback" aria-hidden />)}
            {blind && betting && <button className="btn btn-quiet btn-small see" onClick={() => { act("see"); sfx("deal"); }}>See your cards</button>}
          </div>
        )}
      </div>

      {result ? (
        <div className="tp-actions one">
          {s.phase === "gameOver" ? (
            <button className="btn btn-primary" onClick={() => setSeenFinal(true)}>Final standings</button>
          ) : (
            <NextButton ready={s.ready[me]} secs={secs} label="Next hand" onNext={() => move({ type: "ready" })} />
          )}
        </div>
      ) : (
        <div className="tp-actions">
          <button className="btn btn-quiet" disabled={!myTurn} onClick={() => act("pack")}>Pack</button>
          {o.allIn && myTurn ? (
            <button className="btn btn-primary wide" onClick={() => act("show")}>All in {chips(s.chips[me])} and show</button>
          ) : (
            <>
              <button className="btn btn-primary" disabled={!myTurn} onClick={() => act("chaal")}>Chaal {chips(chaalPrice(s, me))}</button>
              <button className="btn btn-quiet" disabled={!myTurn || !o.canRaise} onClick={() => act("raise")}>Raise {chips(raisePrice(s, me))}</button>
              {o.canShow && <button className="btn btn-quiet full" disabled={!myTurn} onClick={() => act("show")}>Show for {chips(chaalPrice(s, me))}</button>}
            </>
          )}
        </div>
      )}
    </TableFrame>
  );
}
