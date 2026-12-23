"use client";

import { useEffect, useState } from "react";
import { rankOf, type Card } from "@/engine/cards.ts";

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

/** Jacks, queens and kings are WebP pictures; the rest are small SVGs. */
export function cardSrc(card: Card) {
  if (card === "JOKER") return `${BASE}/cards/JOKER.svg`;
  const face = rankOf(card) >= 11 && rankOf(card) <= 13;
  return `${BASE}/cards/${card}.${face ? "webp" : "svg"}`;
}

const RANK_WORDS: Record<string, string> = { J: "jack", Q: "queen", K: "king", A: "ace" };
const SUIT_WORDS: Record<string, string> = { S: "spades", H: "hearts", D: "diamonds", C: "clubs" };
export function cardName(card: Card) {
  const r = card.slice(0, -1);
  return `${RANK_WORDS[r] ?? r} of ${SUIT_WORDS[card.slice(-1)]}`;
}

export function CardImg({ card, className, style }: { card: Card; className?: string; style?: React.CSSProperties }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={cardSrc(card)} alt={cardName(card)} className={className} style={style} draggable={false} />;
}

const COLOURS = ["#f2c14e", "#8fc1e8", "#e7a0b4", "#b7d48a", "#c9b4f0", "#f0b48a"];
export function Avatar({ name, photo, seat, away, className = "" }: { name: string; photo?: string | null; seat: number; away?: boolean; className?: string }) {
  const [broken, setBroken] = useState(false);
  return (
    <span className={`avatar ${away ? "away" : ""} ${className}`} style={{ "--c": COLOURS[seat % COLOURS.length] } as React.CSSProperties} aria-hidden>
      {photo && !broken ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photo} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
      ) : (
        name.slice(0, 1).toUpperCase()
      )}
    </span>
  );
}

export function BackButton({ onClick, label = "Back" }: { onClick: () => void; label?: string }) {
  return (
    <button className="icon-btn" aria-label={label} onClick={onClick}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden>
        <path d="M15 5l-7 7 7 7" />
      </svg>
    </button>
  );
}

/** Seconds left until `deadline`, ticking 4 times a second. `skew` is the server clock minus ours. */
export function useCountdown(deadline: number | null, skew: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!deadline) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [deadline]);
  if (!deadline) return null;
  return Math.max(0, Math.ceil((deadline - (now + skew)) / 1000));
}

/** A countdown ring drawn around an avatar. */
export function Ring({ secs, total, children }: { secs: number | null; total: number; children: React.ReactNode }) {
  if (secs === null) return <>{children}</>;
  const c = 2 * Math.PI * 26;
  return (
    <span className="ring">
      {children}
      <svg viewBox="0 0 56 56" aria-hidden>
        <circle className="track" cx="28" cy="28" r="26" />
        <circle className="left" cx="28" cy="28" r="26" strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(1, secs / total))} />
      </svg>
    </span>
  );
}

export function formatPoints(tenths: number) {
  const v = tenths / 10;
  return v < 0 ? `−${Math.abs(v).toFixed(1)}` : v.toFixed(1);
}
