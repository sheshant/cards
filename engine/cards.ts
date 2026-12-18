// Cards are short codes that match the card image files: "AS" is the ace of spades,
// "10H" the ten of hearts. Ranks run 2..14 (J=11, Q=12, K=13, A=14).

export type Suit = "S" | "H" | "D" | "C";
export type Card = string;

export const SUITS: readonly Suit[] = ["S", "H", "D", "C"];
const RANK_CODES = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"] as const;

export const SUIT_NAMES: Record<Suit, string> = { S: "Spades", H: "Hearts", D: "Diamonds", C: "Clubs" };
export const SUIT_SYMBOLS: Record<Suit, string> = { S: "♠", H: "♥", D: "♦", C: "♣" };

export function suitOf(card: Card): Suit {
  return card[card.length - 1] as Suit;
}

/** 2..14, with the ace high. */
export function rankOf(card: Card): number {
  return RANK_CODES.indexOf(card.slice(0, -1) as (typeof RANK_CODES)[number]) + 2;
}

export function isCard(value: unknown): value is Card {
  return typeof value === "string" && /^(10|[2-9JQKA])[SHDC]$/.test(value);
}

export function makeDeck(): Card[] {
  return SUITS.flatMap((s) => RANK_CODES.map((r) => r + s));
}

/** Source of randomness; tests pass a seeded one, the server uses `secureRandom`. */
export type Rng = (n: number) => number;

/** Uniform integer in [0, n) from the platform's cryptographic generator, without modulo bias. */
export const secureRandom: Rng = (n) => {
  const limit = Math.floor(0x100000000 / n) * n;
  const buf = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buf);
    if (buf[0] < limit) return buf[0] % n;
  }
};

/** Fisher–Yates shuffle into a new array. */
export function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = rng(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Sort a hand for display: grouped by suit (alternating colours), low to high within a suit. */
export function sortHand(hand: readonly Card[]): Card[] {
  const order: Record<Suit, number> = { S: 0, H: 1, C: 2, D: 3 };
  return hand.slice().sort((a, b) => order[suitOf(a)] - order[suitOf(b)] || rankOf(a) - rankOf(b));
}

/** A small deterministic generator for tests and simulations. */
export function seededRandom(seed: number): Rng {
  let s = seed >>> 0 || 1;
  return (n) => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s % n;
  };
}
