"use client";

import { useEffect, useState } from "react";
import type { Card } from "@/engine/cards.ts";
import { PASS_COUNT, handPoints, heartsRefusal, heartsTotals, heartsWinners, passTarget, type HeartsView } from "@/engine/hearts.ts";
import type { RoomView } from "@/engine/protocol.ts";
import { sfx } from "@/lib/audio";
import { vibrate } from "@/lib/haptics";
import { Avatar, CardImg, cardName } from "../ui/bits";
import { MeBar, NextButton, Opponent, TableFrame, TurnBanner, useSeats, useToast, useTurnAlert, type TableProps } from "./common";
import { Hand, POS, Trick, usePick, useTrick } from "./trick";

const pts = (n: number) => `${n} ${n === 1 ? "point" : "points"}`;

export default function HeartsTable(p: TableProps) {
  const { room, notice } = p;
  const s = room.state as HeartsView;
  const { me, secs, turnSecs, seatAt, name, move } = useSeats(p);
  const over = room.status === "ended";
  const toast = useToast(notice);
  const passing = s.phase === "passing" && !over;
  const choosing = passing && !s.passed[me];
  const playing = s.phase === "playing" && !over && s.turn === me;
  const turnKey = choosing ? `${s.hand}-pass` : playing ? `${s.hand}-${s.tricks}-${s.trick.length}` : "";
  useTurnAlert(turnKey, secs);
  const { picked, tap } = usePick(turnKey);
  const { showLast, cards: trick } = useTrick(s.trick, s.lastTrick, me, false);
  const tot = heartsTotals(s);

  // The three cards chosen to pass sit in the slots until they're sent.
  const [slots, setSlots] = useState<{ hand: number; cards: Card[] }>({ hand: 0, cards: [] });
  const chosen = choosing && slots.hand === s.hand ? slots.cards.filter((c) => s.cards.includes(c)) : [];
  const toggle = (card: Card) => {
    if (chosen.includes(card)) setSlots({ hand: s.hand, cards: chosen.filter((c) => c !== card) });
    else if (chosen.length < PASS_COUNT) setSlots({ hand: s.hand, cards: [...chosen, card] });
    else return toast.show("You've already chosen 3. Tap one in the slots to take it back.");
    sfx("select");
    vibrate("tick");
  };

  const handOver = s.phase === "roundOver" || s.phase === "gameOver";
  useEffect(() => {
    if (!handOver) sfx("shuffle");
  }, [s.hand, handOver]);

  // Taking points is bad news: one heavy buzz.
  const myPoints = handPoints(s.taken[me]);
  useEffect(() => {
    if (myPoints > 0) vibrate("heavy");
  }, [myPoints]);

  const tapCard = (card: Card) => {
    if (choosing) return toggle(card);
    if (!playing) return sfx("select");
    if (!s.legal.includes(card)) return toast.show(heartsRefusal(s, s.cards));
    tap(card, () => move({ type: "play", card }));
  };

  const target = passTarget(me, s.pass);
  const waiting = over ? [] : passing ? s.passed.flatMap((d, i) => (d ? [] : [i])) : s.phase === "playing" ? [s.turn] : [];
  const justPassed = s.phase === "playing" && s.tricks === 0 && s.received.length > 0;
  const last = s.results[s.results.length - 1];

  return (
    <TableFrame
      p={p}
      title={<><b>Hearts</b>, hand {s.hand}</>}
      chip={<span className="trump-chip plain">{s.broken ? "Hearts are open" : "Lowest wins"}</span>}
      toast={toast.text}
      waiting={waiting}
      standings={
        s.phase === "gameOver" && !showLast
          ? {
              winners: heartsWinners(s),
              text: `${last?.moon != null ? `${name(last.moon)} shot the moon in the last hand. ` : ""}Lowest score wins, after ${s.hand} ${s.hand === 1 ? "hand" : "hands"}.`,
              rows: [0, 1, 2, 3].sort((a, b) => tot[a] - tot[b]).map((seat) => ({ seat, value: String(tot[seat]) })),
            }
          : null
      }
      helpTitle="Hearts in short"
      help={
        <>
          <span><b>Avoid points.</b> Each heart is 1 and the queen of spades is 13.</span>
          <span><b>Follow the suit</b> that was led if you can. If you can&apos;t, play anything, which is your chance to give points away.</span>
          <span>Hearts can&apos;t be led until one has been played. The highest card of the suit led takes the trick.</span>
          <span>Take all 26 points in a hand and you score 0, while everyone else gets 26.</span>
          <span>You have {turnSecs} seconds a turn. If time runs out, your lowest allowed card is played for you.</span>
        </>
      }
    >
      <div className="felt">
        {[1, 2, 3].map((rel) => {
          const seat = seatAt(rel);
          const waits = waiting.includes(seat);
          const taken = handPoints(s.taken[seat]);
          return (
            <Opponent key={rel} room={room} seat={seat} className={POS[rel]} secs={waits ? secs : null} total={turnSecs}>
              {passing ? (
                <span className={`bubble ${target === seat ? "gold" : ""}`}>{target === seat ? `Gets your ${PASS_COUNT}` : s.passed[seat] ? "Ready" : "Choosing"}</span>
              ) : (
                <span className="tally" aria-label={`${pts(taken)} this hand, ${tot[seat]} in all`}><b>{taken}</b> now, {tot[seat]} total</span>
              )}
            </Opponent>
          );
        })}
        {!passing && <Trick cards={trick} me={me} lastTrick={s.lastTrick} showSlot={playing} picked={picked !== null} name={name} />}
        {passing && (
          <div className="pass">
            <h3>{choosing ? `Pass ${PASS_COUNT} cards to ${name(target)}` : "Cards chosen"}</h3>
            <p>{choosing ? (chosen.length ? "Tap a card in the slots to take it back." : `This hand passes ${s.pass === "across" ? "across the table" : `to the ${s.pass}`}.`) : "Waiting for the others to choose…"}</p>
            {choosing && (
              <div className="pass-slots">
                {Array.from({ length: PASS_COUNT }, (_, i) =>
                  chosen[i] ? (
                    <button key={chosen[i]} onClick={() => toggle(chosen[i])} aria-label={`Take back the ${cardName(chosen[i])}`}><CardImg card={chosen[i]} /></button>
                  ) : (
                    <i key={i} aria-hidden />
                  ),
                )}
              </div>
            )}
          </div>
        )}
      </div>

      <MeBar room={room} me={me} detail={passing ? `${pts(tot[me])} so far` : `${myPoints} now, ${tot[me]} total`}>
        {choosing ? (
          <button className="btn btn-primary btn-small" disabled={chosen.length < PASS_COUNT} onClick={() => { move({ type: "pass", cards: chosen }); sfx("play"); vibrate("tap"); }}>
            {chosen.length < PASS_COUNT ? `Choose ${PASS_COUNT - chosen.length} more` : `Pass these ${PASS_COUNT}`}
          </button>
        ) : (
          s.phase === "playing" && !over && <TurnBanner mine={playing} secs={secs} text={playing ? "Your turn" : `${name(s.turn)}'s turn`} />
        )}
      </MeBar>
      <Hand cards={s.cards.filter((c) => !chosen.includes(c))} active={playing} ok={(c) => s.legal.includes(c)} picked={picked ? [picked] : []} onTap={tapCard} className={justPassed ? "fresh-pass" : ""} />
      <p className="hand-hint">
        {choosing && secs !== null
          ? `${secs}s left. If time runs out, your 3 highest cards are passed.`
          : playing
            ? picked
              ? `Tap the ${cardName(picked)} again to play it`
              : s.tricks === 0 && s.trick.length === 0
                ? "The 2 of clubs starts. Tap it twice to play it"
                : "Tap a lifted card, then tap again to play"
            : justPassed
              ? `You were passed the ${s.received.map(cardName).join(", ")}`
              : " "}
      </p>

      {s.phase === "roundOver" && !showLast && !over && last && (
        <>
          <div className="veil" />
          <div className="sheet" role="dialog" aria-labelledby="round-title">
            <h3 id="round-title">{last.moon !== null ? `${name(last.moon)} shot the moon` : `Hand ${s.hand} scores`}</h3>
            <HeartsScores s={s} me={me} players={room.players} tot={tot} />
            <p className="explain">
              {last.moon !== null
                ? last.moon === me
                  ? "You took all 26 points, so everyone else gets 26 and you get none."
                  : `${name(last.moon)} took all 26 points, so everyone else gets 26.`
                : last.points[me] === 0
                  ? "A clean hand: no points for you."
                  : `You took ${pts(last.points[me])}. The game ends when someone reaches ${s.target}.`}
            </p>
            <NextButton ready={s.ready[me]} secs={secs} label="Next hand" onNext={() => move({ type: "ready" })} />
          </div>
        </>
      )}
    </TableFrame>
  );
}

function HeartsScores({ s, me, players, tot }: { s: HeartsView; me: number; players: RoomView["players"]; tot: number[] }) {
  const last = s.results[s.results.length - 1];
  const best = Math.min(...tot);
  return (
    <table className="scores">
      <thead><tr><th>Player</th><th>This hand</th><th>Total</th></tr></thead>
      <tbody>
        {players.map((pl, i) => (
          <tr key={i} className={tot[i] === best ? "lead" : ""}>
            <td><span className="pname"><Avatar name={pl?.name ?? "?"} photo={pl?.photo} seat={i} />{i === me ? "You" : pl?.name}</span></td>
            <td>{last.points[i]}</td>
            <td className="total">{tot[i]}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
