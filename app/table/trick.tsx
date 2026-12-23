"use client";

// The pieces Callbreak and Hearts share: cards played to the middle, and a hand held as a fan.

import { useEffect, useState } from "react";
import type { Card } from "@/engine/cards.ts";
import type { Played } from "@/engine/callbreak.ts";
import { sfx } from "@/lib/audio";
import { vibrate } from "@/lib/haptics";
import { CardImg, cardName } from "../ui/bits";

export const POS = ["me", "left", "top", "right"] as const;

type LastTrick = { cards: Played[]; winner: number } | null;
const keyOf = (t: LastTrick) => (t ? t.cards.map((c) => c.card).join() : "");

/** A finished trick stays in the middle for a moment so everyone sees who won it. */
export function useTrick(trick: Played[], lastTrick: LastTrick, me: number, winBuzz = true) {
  const lastKey = keyOf(lastTrick);
  const [seen, setSeen] = useState(lastKey);
  const showLast = lastKey !== "" && seen !== lastKey;
  const mine = winBuzz && lastTrick?.winner === me;
  useEffect(() => {
    if (!lastKey || lastKey === seen) return;
    sfx("play");
    if (mine) vibrate("win");
    const a = setTimeout(() => sfx("trick"), 250);
    const b = setTimeout(() => setSeen(lastKey), 1300);
    return () => {
      clearTimeout(a);
      clearTimeout(b);
    };
  }, [lastKey, seen, mine]);
  const count = trick.length;
  useEffect(() => {
    if (count > 0) sfx("play");
  }, [count]);
  return { showLast, cards: count === 0 && showLast && lastTrick ? lastTrick.cards : trick };
}

export function Trick({ cards, me, lastTrick, showSlot, picked, name }: { cards: Played[]; me: number; lastTrick: LastTrick; showSlot: boolean; picked: boolean; name: (seat: number) => string }) {
  const finished = lastTrick !== null && cards === lastTrick.cards;
  return (
    <div className="trick" aria-live="polite">
      {cards.map((t) => <CardImg key={t.card} card={t.card} className={`tc p-${POS[(t.seat - me + 4) % 4]} fresh`} />)}
      {showSlot && !finished && <div className="slot" aria-hidden>{picked ? "Tap again" : "Your card"}</div>}
      {finished && (
        <p className="trick-note"><b>{name(lastTrick.winner)}</b> {lastTrick.winner === me ? "win" : "wins"} the trick</p>
      )}
    </div>
  );
}

/** Your cards. `ok` cards are lifted when it's your turn; `picked` ones stand up higher. */
export function Hand({ cards, active, ok, picked, onTap, className = "" }: { cards: Card[]; active: boolean; ok: (c: Card) => boolean; picked: readonly Card[]; onTap: (c: Card) => void; className?: string }) {
  return (
    <div className={`hand ${active ? "my-turn" : ""} ${className}`} style={{ "--n": cards.length } as React.CSSProperties} role="group" aria-label="Your cards">
      {cards.map((card, i) => {
        const can = ok(card);
        const up = picked.includes(card);
        return (
          <button key={card} style={{ "--i": i } as React.CSSProperties} className={`${can ? "ok" : "dim"} ${up ? "picked" : ""}`} onClick={() => onTap(card)} aria-label={`${cardName(card)}${active && !can ? ", can't play now" : ""}`} aria-pressed={up}>
            <CardImg card={card} />
          </button>
        );
      })}
    </div>
  );
}

/** Tap a card to lift it, tap it again to play it. The choice is forgotten when the turn changes. */
export function usePick(turnKey: string) {
  const [pick, setPick] = useState<{ card: Card; turn: string } | null>(null);
  const picked = pick && turnKey && pick.turn === turnKey ? pick.card : null;
  return {
    picked,
    tap(card: Card, play: () => void) {
      if (picked === card) {
        play();
        vibrate("tap");
        setPick(null);
      } else {
        setPick({ card, turn: turnKey });
        sfx("select");
        vibrate("tick");
      }
    },
  };
}
