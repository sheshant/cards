// Hearts rules, shared by the server (which decides) and the app (which shows legal cards).
//
// - 4 players, 13 cards each. Before each hand everyone passes 3 cards: left, right, across, then
//   a hand with no passing, and round again.
// - The 2 of clubs leads. Follow suit if you can. No hearts or queen of spades on the first trick
//   unless you have nothing else. Hearts can't be led until one has been played, unless hearts are
//   all you have.
// - Each heart is 1 point and the queen of spades 13. Taking all 26 scores 0, and everyone else 26.
// - The game ends when anyone reaches 100. The lowest score wins.

import { type Card, type Rng, makeDeck, rankOf, shuffle, sortHand, suitOf } from "./cards.ts";
import { RuleError } from "./errors.ts";
import type { Played } from "./callbreak.ts";

export const HEARTS_SEATS = 4;
export const HEARTS_TARGET = 100;
export const PASS_COUNT = 3;
const N = HEARTS_SEATS;

export type PassTo = "left" | "right" | "across" | "keep";
export const PASS_ORDER: readonly PassTo[] = ["left", "right", "across", "keep"];
/** How many seats round the table (clockwise, so 1 is the player on your left). */
const PASS_OFFSET: Record<PassTo, number> = { left: 1, across: 2, right: 3, keep: 0 };

export interface HeartsResult {
  points: number[];
  /** The seat that shot the moon, if anyone did. */
  moon: number | null;
}

export interface HeartsState {
  target: number;
  /** Which hand this is, starting at 1. */
  hand: number;
  phase: "passing" | "playing" | "roundOver" | "gameOver";
  pass: PassTo;
  hands: Card[][];
  /** The cards each player has chosen to pass; null until they choose. */
  passes: (Card[] | null)[];
  /** The cards each player was passed this hand. */
  received: Card[][];
  trick: Played[];
  /** Tricks finished this hand. */
  tricks: number;
  turn: number;
  lastTrick: { cards: Played[]; winner: number } | null;
  /** A heart has been played, so hearts can be led. */
  broken: boolean;
  /** Hearts and the queen of spades each player has taken this hand. */
  taken: Card[][];
  results: HeartsResult[];
  ready: boolean[];
}

export type HeartsAction = { type: "pass"; cards: Card[] } | { type: "play"; card: Card } | { type: "ready" };

const next = (seat: number) => (seat + 1) % N;
export const pointsOf = (card: Card) => (card === "QS" ? 13 : suitOf(card) === "H" ? 1 : 0);
export const handPoints = (taken: readonly Card[]) => taken.reduce((a, c) => a + pointsOf(c), 0);
export const passTarget = (seat: number, pass: PassTo) => (seat + PASS_OFFSET[pass]) % N;
export const passFor = (hand: number): PassTo => PASS_ORDER[(hand - 1) % PASS_ORDER.length];

export function newHearts(rng: Rng, target = HEARTS_TARGET): HeartsState {
  return deal(target, 1, [], rng);
}

function deal(target: number, hand: number, results: HeartsResult[], rng: Rng): HeartsState {
  const deck = shuffle(makeDeck(), rng);
  const hands = Array.from({ length: N }, (_, i) => sortHand(deck.slice(i * 13, i * 13 + 13)));
  const pass = passFor(hand);
  return {
    target,
    hand,
    phase: pass === "keep" ? "playing" : "passing",
    pass,
    hands,
    passes: Array(N).fill(null),
    received: Array.from({ length: N }, () => []),
    trick: [],
    tricks: 0,
    // Not set until play starts, or it would give away who holds the 2 of clubs.
    turn: pass === "keep" ? hands.findIndex((h) => h.includes("2C")) : -1,
    lastTrick: null,
    broken: false,
    taken: Array.from({ length: N }, () => []),
    results,
    ready: Array(N).fill(false),
  };
}

export function heartsLegal(state: HeartsState, seat: number): Card[] {
  if (state.phase !== "playing" || state.turn !== seat) return [];
  const hand = state.hands[seat];
  const first = state.tricks === 0;
  if (state.trick.length === 0) {
    if (first) return ["2C"];
    if (state.broken) return hand.slice();
    const others = hand.filter((c) => suitOf(c) !== "H");
    return others.length ? others : hand.slice();
  }
  const led = suitOf(state.trick[0].card);
  const follow = hand.filter((c) => suitOf(c) === led);
  if (follow.length) return follow;
  if (first) {
    const safe = hand.filter((c) => pointsOf(c) === 0);
    if (safe.length) return safe;
  }
  return hand.slice();
}

/** Why a card in your hand can't be played right now, in words for the player. */
export function heartsRefusal(state: Pick<HeartsState, "trick" | "tricks">, hand: readonly Card[]): string {
  if (state.trick.length === 0) return state.tricks === 0 ? "The 2 of clubs starts the first trick." : "You can't lead a heart until one has been played.";
  const led = suitOf(state.trick[0].card);
  if (hand.some((c) => suitOf(c) === led)) return "You must follow the suit that was led.";
  return "No hearts or queen of spades on the first trick.";
}

export function heartsTotals(state: Pick<HeartsState, "results">): number[] {
  const t = Array(N).fill(0);
  for (const r of state.results) r.points.forEach((p, i) => (t[i] += p));
  return t;
}

export function heartsWinners(state: Pick<HeartsState, "results">): number[] {
  const t = heartsTotals(state);
  const best = Math.min(...t);
  return t.flatMap((v, i) => (v === best ? [i] : []));
}

export function applyHearts(state: HeartsState, seat: number, action: HeartsAction, rng: Rng): HeartsState {
  const s = structuredClone(state);
  switch (action.type) {
    case "pass": {
      if (s.phase !== "passing") throw new RuleError("It isn't time to pass cards.");
      if (s.passes[seat]) throw new RuleError("You've already passed your cards.");
      const cards = action.cards;
      if (cards.length !== PASS_COUNT || new Set(cards).size !== PASS_COUNT) throw new RuleError("Choose 3 cards to pass.");
      if (!cards.every((c) => s.hands[seat].includes(c))) throw new RuleError("That card isn't in your hand.");
      s.passes[seat] = cards.slice();
      if (s.passes.every(Boolean)) {
        for (let i = 0; i < N; i++) s.hands[i] = s.hands[i].filter((c) => !s.passes[i]!.includes(c));
        for (let i = 0; i < N; i++) {
          const to = passTarget(i, s.pass);
          s.received[to] = s.passes[i]!.slice();
          s.hands[to] = sortHand([...s.hands[to], ...s.passes[i]!]);
        }
        s.phase = "playing";
        s.turn = s.hands.findIndex((h) => h.includes("2C"));
      }
      return s;
    }
    case "play": {
      if (s.phase !== "playing") throw new RuleError("It isn't time to play a card.");
      if (s.turn !== seat) throw new RuleError("Wait for your turn.");
      if (!s.hands[seat].includes(action.card)) throw new RuleError("That card isn't in your hand.");
      if (!heartsLegal(s, seat).includes(action.card)) throw new RuleError(heartsRefusal(s, s.hands[seat]));
      s.hands[seat] = s.hands[seat].filter((c) => c !== action.card);
      s.trick.push({ seat, card: action.card });
      if (suitOf(action.card) === "H") s.broken = true;
      if (s.trick.length < N) {
        s.turn = next(seat);
        return s;
      }
      const led = suitOf(s.trick[0].card);
      const winner = s.trick.filter((p) => suitOf(p.card) === led).reduce((a, b) => (rankOf(b.card) > rankOf(a.card) ? b : a)).seat;
      s.taken[winner].push(...s.trick.map((p) => p.card).filter((c) => pointsOf(c) > 0));
      s.lastTrick = { cards: s.trick, winner };
      s.trick = [];
      s.tricks++;
      s.turn = winner;
      if (s.tricks === 13) {
        const raw = s.taken.map(handPoints);
        const moon = raw.indexOf(26);
        s.results.push({ points: moon < 0 ? raw : raw.map((_, i) => (i === moon ? 0 : 26)), moon: moon < 0 ? null : moon });
        s.phase = heartsTotals(s).some((t) => t >= s.target) ? "gameOver" : "roundOver";
      }
      return s;
    }
    case "ready": {
      if (s.phase !== "roundOver") throw new RuleError("The hand isn't over yet.");
      s.ready[seat] = true;
      return s.ready.every(Boolean) ? deal(s.target, s.hand + 1, s.results, rng) : s;
    }
    default:
      throw new RuleError("Unknown move.");
  }
}

/** Every seat the game is waiting on: everyone still choosing cards to pass, or the player to play. */
export function heartsWaiting(state: HeartsState): number[] {
  if (state.phase === "passing") return state.passes.flatMap((p, i) => (p ? [] : [i]));
  return state.phase === "playing" ? [state.turn] : [];
}

/** Out of time: pass your three highest cards, or play your lowest allowed one. */
export function heartsTimeout(state: HeartsState, seat: number): HeartsAction {
  if (state.phase === "passing") return { type: "pass", cards: state.hands[seat].slice().sort((a, b) => rankOf(b) - rankOf(a)).slice(0, PASS_COUNT) };
  if (state.phase === "roundOver") return { type: "ready" };
  return { type: "play", card: heartsLegal(state, seat).reduce((a, b) => (rankOf(b) < rankOf(a) ? b : a)) };
}

export interface HeartsView extends Omit<HeartsState, "hands" | "passes" | "received"> {
  hand: number;
  cards: Card[];
  handCounts: number[];
  legal: Card[];
  /** Who has chosen their cards to pass (not which cards). */
  passed: boolean[];
  /** The cards you were passed. */
  received: Card[];
}

export function heartsView(state: HeartsState, seat: number): HeartsView {
  const { hands, passes, received, ...rest } = state;
  const mine = seat >= 0 ? hands[seat].filter((c) => state.phase !== "passing" || !passes[seat]?.includes(c)) : [];
  return {
    ...structuredClone(rest),
    cards: sortHand(mine),
    handCounts: hands.map((h) => h.length),
    legal: seat >= 0 ? heartsLegal(state, seat) : [],
    passed: passes.map(Boolean),
    received: seat >= 0 ? received[seat].slice() : [],
  };
}
