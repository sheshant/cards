// Callbreak rules, shared by the server (which decides) and the app (which shows legal cards).
//
// Rules chosen for this app:
// - 4 players, 13 cards each, 5 rounds; the dealer moves one seat each round.
// - Before each deal a random trump suit is picked (a new one every round). If anyone is dealt
//   no trumps, the cards are dealt again with the same trump.
// - Relaxed play: follow the suit led if you can; if you can't, you must play a trump if you have
//   one (it needn't beat an earlier trump); otherwise play anything.
// - "bid" mode: everyone calls 1..13 tricks. Make it: call + 0.1 per extra trick. Miss it: −call.
// - "nobid" mode: 1 point per trick. There is no calling step to study your cards in, so after
//   the deal everyone looks at their hand and play opens only once all four say they're ready.
// Scores are kept in tenths (integers) so 3.2 is stored as 32 and never suffers rounding.

import { type Card, type Rng, type Suit, SUITS, makeDeck, rankOf, shuffle, sortHand, suitOf } from "./cards.ts";
import { RuleError } from "./errors.ts";

export type Mode = "bid" | "nobid";
export const SEATS = 4;
export const ROUNDS = 5;
export const MAX_BID = 13;

export interface Played {
  seat: number;
  card: Card;
}

export interface RoundResult {
  trump: Suit;
  bids: (number | null)[];
  won: number[];
  /** Points for the round, in tenths. */
  points: number[];
}

export type Phase = "looking" | "bidding" | "playing" | "roundOver" | "gameOver";

export interface CallbreakState {
  mode: Mode;
  /** Rounds in this game (5 normally; fewer only in local quick tests). */
  rounds: number;
  round: number;
  dealer: number;
  trump: Suit;
  /** How many times this round's cards were dealt again because someone had no trumps. */
  redeals: number;
  phase: Phase;
  hands: Card[][];
  bids: (number | null)[];
  won: number[];
  trick: Played[];
  turn: number;
  lastTrick: { cards: Played[]; winner: number } | null;
  results: RoundResult[];
  /** Who has tapped Ready: before play while looking at their cards, and between rounds. */
  ready: boolean[];
}

export type CallbreakAction = { type: "bid"; tricks: number } | { type: "play"; card: Card } | { type: "ready" };

export { RuleError };

const next = (seat: number) => (seat + 1) % SEATS;

export function newGame(mode: Mode, rng: Rng, dealer = rng(SEATS), rounds = ROUNDS): CallbreakState {
  return deal({ mode, rounds, round: 1, dealer, results: [] }, rng);
}

function deal(base: Pick<CallbreakState, "mode" | "rounds" | "round" | "dealer" | "results">, rng: Rng): CallbreakState {
  const trump = SUITS[rng(SUITS.length)];
  let redeals = 0;
  let hands: Card[][];
  for (;;) {
    const deck = shuffle(makeDeck(), rng);
    hands = Array.from({ length: SEATS }, (_, i) => sortHand(deck.slice(i * 13, i * 13 + 13)));
    if (hands.every((h) => h.some((c) => suitOf(c) === trump))) break;
    redeals++;
  }
  return {
    ...base,
    trump,
    redeals,
    phase: base.mode === "bid" ? "bidding" : "looking",
    hands,
    bids: Array(SEATS).fill(null),
    won: Array(SEATS).fill(0),
    trick: [],
    turn: next(base.dealer),
    lastTrick: null,
    ready: Array(SEATS).fill(false),
  };
}

/** Does card `a` beat the current best card `b` in a trick where `led` was led? */
function beats(a: Card, b: Card, trump: Suit): boolean {
  const sa = suitOf(a);
  const sb = suitOf(b);
  if (sa === sb) return rankOf(a) > rankOf(b);
  return sa === trump;
}

export function trickWinner(trick: readonly Played[], trump: Suit): number {
  let best = trick[0];
  for (const p of trick.slice(1)) if (beats(p.card, best.card, trump)) best = p;
  return best.seat;
}

/** The cards `seat` may play right now (empty when it isn't their turn to play). */
export function legalPlays(state: CallbreakState, seat: number): Card[] {
  if (state.phase !== "playing" || state.turn !== seat) return [];
  const hand = state.hands[seat];
  if (state.trick.length === 0) return hand.slice();
  const led = suitOf(state.trick[0].card);
  const follow = hand.filter((c) => suitOf(c) === led);
  if (follow.length) return follow;
  const trumps = hand.filter((c) => suitOf(c) === state.trump);
  return trumps.length ? trumps : hand.slice();
}

export function roundPoints(mode: Mode, bid: number | null, won: number): number {
  if (mode === "nobid" || bid === null) return won * 10;
  return won >= bid ? bid * 10 + (won - bid) : -bid * 10;
}

/** Running totals in tenths. */
export function totals(state: Pick<CallbreakState, "results">): number[] {
  const t = Array(SEATS).fill(0);
  for (const r of state.results) r.points.forEach((p, i) => (t[i] += p));
  return t;
}

/** Seats sharing the best total (only meaningful once the game is over). */
export function winners(state: Pick<CallbreakState, "results">): number[] {
  const t = totals(state);
  const best = Math.max(...t);
  return t.flatMap((v, i) => (v === best ? [i] : []));
}

export function apply(state: CallbreakState, seat: number, action: CallbreakAction, rng: Rng): CallbreakState {
  const s: CallbreakState = structuredClone(state);
  switch (action.type) {
    case "bid": {
      if (s.phase !== "bidding") throw new RuleError("It isn't time to call.");
      if (s.turn !== seat) throw new RuleError("Wait for your turn to call.");
      const n = action.tricks;
      if (!Number.isInteger(n) || n < 1 || n > MAX_BID) throw new RuleError("Call between 1 and 13 tricks.");
      s.bids[seat] = n;
      s.turn = next(seat);
      if (s.bids.every((b) => b !== null)) {
        s.phase = "playing";
        s.turn = next(s.dealer);
      }
      return s;
    }
    case "play": {
      if (s.phase !== "playing") throw new RuleError("It isn't time to play a card.");
      if (s.turn !== seat) throw new RuleError("Wait for your turn.");
      if (!s.hands[seat].includes(action.card)) throw new RuleError("That card isn't in your hand.");
      if (!legalPlays(s, seat).includes(action.card)) {
        const led = suitOf(s.trick[0].card);
        const hasLed = s.hands[seat].some((c) => suitOf(c) === led);
        throw new RuleError(hasLed ? "You must follow the suit that was led." : "You must play a trump.");
      }
      s.hands[seat] = s.hands[seat].filter((c) => c !== action.card);
      s.trick.push({ seat, card: action.card });
      if (s.trick.length < SEATS) {
        s.turn = next(seat);
        return s;
      }
      const winner = trickWinner(s.trick, s.trump);
      s.won[winner]++;
      s.lastTrick = { cards: s.trick, winner };
      s.trick = [];
      s.turn = winner;
      if (s.hands.every((h) => h.length === 0)) {
        s.results.push({
          trump: s.trump,
          bids: s.bids.slice(),
          won: s.won.slice(),
          points: s.won.map((w, i) => roundPoints(s.mode, s.bids[i], w)),
        });
        s.phase = s.round >= s.rounds ? "gameOver" : "roundOver";
        s.ready = Array(SEATS).fill(false);
      }
      return s;
    }
    case "ready": {
      if (s.phase !== "roundOver" && s.phase !== "looking") throw new RuleError("The round isn't over yet.");
      s.ready[seat] = true;
      if (!s.ready.every(Boolean)) return s;
      if (s.phase === "roundOver") return deal({ mode: s.mode, rounds: s.rounds, round: s.round + 1, dealer: next(s.dealer), results: s.results }, rng);
      s.phase = "playing";
      s.ready = Array(SEATS).fill(false);
      return s;
    }
    default:
      throw new RuleError("Unknown move.");
  }
}

/** Whose turn it is, or null when it's nobody's (looking at cards, or between rounds). */
export function waitingOn(state: CallbreakState): number | null {
  return state.phase === "bidding" || state.phase === "playing" ? state.turn : null;
}

/**
 * The move made for a player whose time ran out. This is not a computer opponent: it only
 * happens on a timeout, and always makes the smallest safe move.
 */
export function timeoutAction(state: CallbreakState, seat: number): CallbreakAction {
  if (state.phase === "bidding") return { type: "bid", tricks: 1 };
  if (state.phase === "roundOver" || state.phase === "looking") return { type: "ready" };
  const legal = legalPlays(state, seat);
  const lowest = legal.reduce((a, b) => (rankOf(b) < rankOf(a) ? b : a));
  return { type: "play", card: lowest };
}

/** What one player is allowed to see: their own hand, but only the size of everyone else's. */
export interface CallbreakView extends Omit<CallbreakState, "hands"> {
  hand: Card[];
  handCounts: number[];
  legal: Card[];
}

export function viewFor(state: CallbreakState, seat: number): CallbreakView {
  const { hands, ...rest } = state;
  return {
    ...structuredClone(rest),
    hand: seat >= 0 ? sortHand(hands[seat]) : [],
    handCounts: hands.map((h) => h.length),
    legal: seat >= 0 ? legalPlays(state, seat) : [],
  };
}
