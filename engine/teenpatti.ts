// Teen Patti rules, with play chips only.
//
// - 2 to 6 players start with 1,000 chips. Each hand everyone puts in the boot (10) and gets three
//   cards face down. The host picks how many hands to play; most chips at the end wins.
// - Blind players pay the stake; players who have looked pay twice the stake. A raise doubles it.
// - With two players left either can ask for a show, paying the same as a chaal. If the hands are
//   exactly equal, the player who asked loses.
// - A player who can't afford the chaal can put in all their chips; then everyone left shows.

import { type Card, type Rng, makeDeck, rankOf, shuffle, suitOf } from "./cards.ts";
import { RuleError } from "./errors.ts";

export const START_CHIPS = 1000;
export const BOOT = 10;

export type TPStatus = "blind" | "seen" | "packed" | "out";
export type TPAct = "boot" | "see" | "chaal" | "raise" | "pack" | "show" | "allin";

export interface TPResult {
  winners: number[];
  pot: number;
  /** How the hand ended: everyone else packed, or the cards were shown. */
  how: "packed" | "show";
  /** Chips won or lost by each seat this hand. */
  change: number[];
  /** Hands that were shown; null for anyone who wasn't in the show. */
  shown: (Card[] | null)[];
}

export interface TeenPattiState {
  hand: number;
  maxHands: number;
  phase: "betting" | "roundOver" | "gameOver";
  dealer: number;
  turn: number;
  /** Goes up with every bet or pack, so each turn can be told apart. */
  moves: number;
  chips: number[];
  /** Chips each seat has put in this hand. */
  paid: number[];
  stake: number;
  status: TPStatus[];
  cards: Card[][];
  last: { seat: number; act: TPAct; amount: number } | null;
  result: TPResult | null;
  ready: boolean[];
}

export type TeenPattiAction = { type: "see" | "chaal" | "raise" | "pack" | "show" | "ready" };

// ---------- hand rankings ----------
export const TP_RANKS = ["High card", "Pair", "Colour", "Sequence", "Pure sequence", "Trail"] as const;

/** A list of numbers that compares hands: the kind of hand first, then its tie-breakers. */
export function tpScore(cards: readonly Card[]): number[] {
  const r = cards.map(rankOf).sort((a, b) => b - a);
  const flush = cards.every((c) => suitOf(c) === suitOf(cards[0]));
  if (r[0] === r[2]) return [5, r[0]];
  // A-K-Q is the highest run, then A-2-3, then K-Q-J and on down.
  const run = r[0] === 14 && r[1] === 13 && r[2] === 12 ? 16 : r[0] === 14 && r[1] === 3 && r[2] === 2 ? 15 : r[0] - r[1] === 1 && r[1] - r[2] === 1 ? r[0] : 0;
  if (run) return [flush ? 4 : 3, run];
  if (flush) return [2, ...r];
  if (r[0] === r[1] || r[1] === r[2]) return [1, r[1], r[0] === r[1] ? r[2] : r[0]];
  return [0, ...r];
}

export function tpCompare(a: readonly Card[], b: readonly Card[]): number {
  const x = tpScore(a);
  const y = tpScore(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
}

const RANK_ONE: Record<number, string> = { 11: "jack", 12: "queen", 13: "king", 14: "ace" };
const rankWord = (r: number) => RANK_ONE[r] ?? String(r);
/** "Pair of kings", "Sequence to 10", "Ace high". */
export function tpName(cards: readonly Card[]): string {
  const [kind, top] = tpScore(cards);
  const plural = (r: number) => (RANK_ONE[r] ? `${RANK_ONE[r]}s` : `${r}s`);
  if (kind === 5) return `Trail of ${plural(top)}`;
  if (kind === 4 || kind === 3) return `${TP_RANKS[kind]}, ${top === 16 ? "A-K-Q" : top === 15 ? "A-2-3" : `${rankWord(top)} high`}`;
  if (kind === 1) return `Pair of ${plural(top)}`;
  const w = rankWord(top);
  return kind === 2 ? `Colour, ${w} high` : `${w[0].toUpperCase()}${w.slice(1)} high`;
}

// ---------- play ----------
export function newTeenPatti(players: number, maxHands: number, rng: Rng, dealer = rng(players)): TeenPattiState {
  return deal(Array(players).fill(START_CHIPS), 1, maxHands, dealer, rng);
}

function deal(chips: number[], hand: number, maxHands: number, dealer: number, rng: Rng): TeenPattiState {
  const n = chips.length;
  const deck = shuffle(makeDeck(), rng);
  const inHand = chips.map((c) => c >= BOOT);
  const s: TeenPattiState = {
    hand,
    maxHands,
    phase: "betting",
    dealer,
    turn: dealer,
    moves: 0,
    chips: chips.map((c, i) => (inHand[i] ? c - BOOT : c)),
    paid: inHand.map((x) => (x ? BOOT : 0)),
    stake: BOOT,
    status: inHand.map((x) => (x ? "blind" : "out")),
    cards: inHand.map((x, i) => (x ? deck.slice(i * 3, i * 3 + 3) : [])),
    last: null,
    result: null,
    ready: Array(n).fill(false),
  };
  s.turn = nextIn(s, dealer);
  return s;
}

const isIn = (s: Pick<TeenPattiState, "status">, seat: number) => s.status[seat] === "blind" || s.status[seat] === "seen";
export const tpIn = (s: Pick<TeenPattiState, "status">) => s.status.flatMap((_, i) => (isIn(s, i) ? [i] : []));
export const tpPot = (s: Pick<TeenPattiState, "paid">) => s.paid.reduce((a, b) => a + b, 0);

function nextIn(s: Pick<TeenPattiState, "status">, seat: number): number {
  const n = s.status.length;
  for (let i = 1; i <= n; i++) if (isIn(s, (seat + i) % n)) return (seat + i) % n;
  return seat;
}

type Prices = Pick<TeenPattiState, "status" | "stake" | "chips">;
export const chaalPrice = (s: Prices, seat: number) => s.stake * (s.status[seat] === "seen" ? 2 : 1);
export const raisePrice = (s: Prices, seat: number) => 2 * chaalPrice(s, seat);

/** What a player may do on their turn. */
export function tpOptions(s: Prices, seat: number) {
  const chips = s.chips[seat];
  const canChaal = chips >= chaalPrice(s, seat);
  return { canChaal, canRaise: chips >= raisePrice(s, seat), canShow: canChaal && tpIn(s).length === 2, allIn: !canChaal };
}

function pay(s: TeenPattiState, seat: number, amount: number) {
  s.chips[seat] -= amount;
  s.paid[seat] += amount;
}

function finish(s: TeenPattiState, winners: number[], how: TPResult["how"], shown: TPResult["shown"]) {
  const pot = tpPot(s);
  const share = Math.floor(pot / winners.length);
  const won = s.chips.map(() => 0);
  winners.forEach((w, i) => (won[w] = share + (i < pot - share * winners.length ? 1 : 0)));
  s.result = { winners, pot, how, shown, change: won.map((w, i) => w - s.paid[i]) };
  s.chips = s.chips.map((c, i) => c + won[i]);
  s.phase = s.hand >= s.maxHands || s.chips.filter((c) => c >= BOOT).length < 2 ? "gameOver" : "roundOver";
  // Anyone out of chips doesn't hold up the next hand.
  s.ready = s.chips.map((c) => c < BOOT);
}

function showdown(s: TeenPattiState, asker: number) {
  const seats = tpIn(s);
  let best = seats.filter((a) => seats.every((b) => tpCompare(s.cards[a], s.cards[b]) >= 0));
  // Exactly equal hands: the player who asked for the show loses.
  if (best.length > 1) best = best.filter((x) => x !== asker);
  finish(s, best, "show", s.cards.map((c, i) => (seats.includes(i) ? c.slice() : null)));
}

export function applyTeenPatti(state: TeenPattiState, seat: number, action: TeenPattiAction, rng: Rng): TeenPattiState {
  const s = structuredClone(state);
  if (action.type === "ready") {
    if (s.phase !== "roundOver") throw new RuleError("The hand isn't over yet.");
    s.ready[seat] = true;
    if (!s.ready.every(Boolean)) return s;
    let dealer = s.dealer;
    do dealer = (dealer + 1) % s.chips.length;
    while (s.chips[dealer] < BOOT);
    return deal(s.chips, s.hand + 1, s.maxHands, dealer, rng);
  }
  if (s.phase !== "betting") throw new RuleError("This hand is over.");
  if (!isIn(s, seat)) throw new RuleError("You're not in this hand.");
  if (action.type === "see") {
    if (s.status[seat] === "seen") throw new RuleError("You've already looked at your cards.");
    s.status[seat] = "seen";
    s.last = { seat, act: "see", amount: 0 };
    return s;
  }
  if (s.turn !== seat) throw new RuleError("Wait for your turn.");
  const o = tpOptions(s, seat);
  s.moves++;
  switch (action.type) {
    case "chaal":
    case "raise": {
      const amount = action.type === "raise" ? raisePrice(s, seat) : chaalPrice(s, seat);
      if (s.chips[seat] < amount) throw new RuleError("You don't have enough chips for that.");
      if (action.type === "raise") s.stake *= 2;
      pay(s, seat, amount);
      s.last = { seat, act: action.type, amount };
      s.turn = nextIn(s, seat);
      return s;
    }
    case "show": {
      if (!o.canShow && !o.allIn) throw new RuleError("You can ask for a show when only two players are left.");
      const amount = o.allIn ? s.chips[seat] : chaalPrice(s, seat);
      pay(s, seat, amount);
      s.last = { seat, act: o.allIn ? "allin" : "show", amount };
      showdown(s, seat);
      return s;
    }
    case "pack": {
      s.status[seat] = "packed";
      s.last = { seat, act: "pack", amount: 0 };
      const left = tpIn(s);
      if (left.length === 1) finish(s, left, "packed", s.cards.map(() => null));
      else s.turn = nextIn(s, seat);
      return s;
    }
    default:
      throw new RuleError("Unknown move.");
  }
}

export function tpWinners(state: Pick<TeenPattiState, "chips">): number[] {
  const best = Math.max(...state.chips);
  return state.chips.flatMap((c, i) => (c === best ? [i] : []));
}

export interface TeenPattiView extends Omit<TeenPattiState, "cards"> {
  /** Your cards, once you've looked at them or the hand is over. */
  cards: Card[] | null;
  pot: number;
}

export function teenPattiView(state: TeenPattiState, seat: number): TeenPattiView {
  const { cards, ...rest } = state;
  // A blind player's own cards stay on the server, so nobody can peek and still pay the blind price.
  const mine = seat >= 0 && cards[seat].length > 0 && (state.status[seat] === "seen" || state.phase !== "betting");
  return { ...structuredClone(rest), cards: mine ? cards[seat].slice() : null, pot: tpPot(state) };
}
