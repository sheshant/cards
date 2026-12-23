// 13-card points Rummy.
//
// - 2 players use one deck and 1 printed joker; 3 to 6 use two decks and 2 printed jokers.
// - A card is turned up as the wild joker: every card of that rank is a joker for the deal.
// - Each turn: take the top of the closed deck or the discard pile, then discard.
// - To declare, all 13 cards must be in sequences and sets, with at least 2 sequences, 1 of them
//   pure (no jokers). A wrong declaration costs 80 and puts the player out of the deal.
// - Everyone else scores the cards they can't group (up to 80). Dropping costs 20 before your
//   first draw and 40 after it. The host picks how many deals; the fewest points wins.
//
// With two decks the same card can appear twice, so cards here have ids: "7H" and "7H*" are the two
// 7s of hearts. Printed jokers are "JK1" and "JK2".

import { type Card, type Rng, type Suit, SUITS, isCard, makeDeck, rankOf, shuffle, suitOf } from "./cards.ts";
import { RuleError } from "./errors.ts";

export const RUMMY_HAND = 13;
export const MAX_POINTS = 80;
export const DROP_FIRST = 20;
export const DROP_LATER = 40;

/** The card an id stands for, without the second-deck mark. */
export const face = (id: Card): Card => (id.endsWith("*") ? id.slice(0, -1) : id);
export const isPrinted = (id: Card) => id.startsWith("JK");
export const isRummyCard = (v: unknown): v is Card => typeof v === "string" && (v === "JK1" || v === "JK2" || isCard(face(v)));
const rank = (id: Card) => rankOf(face(id));
const suit = (id: Card): Suit => suitOf(face(id));
export const isJoker = (id: Card, wild: number) => isPrinted(id) || rank(id) === wild;
export const cardPoints = (id: Card, wild: number) => (isJoker(id, wild) ? 0 : Math.min(10, rank(id)));

// ---------- groups ----------
export type GroupKind = "pure" | "sequence" | "set";

/** How many cards a run holding these ranks must span at least, or null if two ranks are the same. */
function span(ranks: number[]): number | null {
  if (new Set(ranks).size !== ranks.length) return null;
  const width = (r: number[]) => Math.max(...r) - Math.min(...r) + 1;
  // An ace can be low (1) or high (14).
  return Math.min(width(ranks), width(ranks.map((r) => (r === 14 ? 1 : r))));
}

/** What a group of cards makes, or null if it isn't valid. */
export function groupKind(cards: readonly Card[], wild: number): GroupKind | null {
  const n = cards.length;
  if (n < 3 || n > 13) return null;
  const natural = (list: readonly Card[]) => list.every((c) => !isPrinted(c));
  const sameSuit = (list: readonly Card[]) => list.every((c) => suit(c) === suit(list[0]));
  const sameRank = (list: readonly Card[]) => list.every((c) => rank(c) === rank(list[0])) && new Set(list.map(suit)).size === list.length;
  if (natural(cards) && sameSuit(cards) && span(cards.map(rank)) === n) return "pure";
  if (natural(cards) && sameRank(cards) && n <= 4) return "set";
  const rest = cards.filter((c) => !isJoker(c, wild));
  if (!rest.length) return null;
  if (sameSuit(rest)) {
    const w = span(rest.map(rank));
    if (w !== null && w <= n) return "sequence";
  }
  return n <= 4 && sameRank(rest) ? "set" : null;
}

/** Whether these groups are a valid declaration, and if not, what's missing. */
export function checkDeclaration(groups: readonly (readonly Card[])[], wild: number): string | null {
  const kinds = groups.map((g) => groupKind(g, wild));
  if (!kinds.includes("pure")) return "You need a pure sequence: 3 or more in a row of one suit, with no jokers.";
  if (kinds.filter((k) => k === "pure" || k === "sequence").length < 2) return "You need a second sequence.";
  if (kinds.includes(null)) return "Every card has to be in a sequence or a set.";
  return null;
}

// ---------- best grouping ----------
interface Meld {
  /** One added to the two-bit counter of each different card used. */
  add: number;
  faces: number[];
  jokers: number;
  kind: GroupKind;
}

/**
 * The grouping that leaves the fewest points, used to score everyone when a deal ends and for the
 * "Group for me" button. Returns valid groups, plus the cards left over.
 *
 * It searches over which cards are used: every different card has a two-bit counter (there can be
 * two of each), and three more bits remember whether there's a pure sequence and how many sequences.
 * For each combination it keeps the way that spends the fewest jokers.
 */
export function bestGroups(cards: readonly Card[], wild: number): { groups: Card[][]; rest: Card[]; points: number } {
  const printed = cards.filter(isPrinted);
  const faces = [...new Set(cards.filter((c) => !isPrinted(c)).map(face))];
  const count = faces.map((f) => cards.filter((c) => face(c) === f).length);
  const wildFace = faces.map((f) => rankOf(f) === wild);
  const jokers = printed.length + cards.filter((c) => !isPrinted(c) && rank(c) === wild).length;
  const melds = findMelds(faces, wildFace, jokers);

  // Counters start part-full for single cards, so "3" always means none left.
  const start = count.reduce((a, c, i) => a + (3 - c) * 4 ** i, 0);
  const SEQ = 4 ** faces.length;
  interface Node {
    jokers: number;
    from: number;
    meld: Meld | null;
  }
  const best = new Map<number, Node>([[start, { jokers: 0, from: -1, meld: null }]]);
  const counterOf = (key: number, i: number) => Math.floor(key / 4 ** i) % 4;
  // With two decks the same meld can be made twice, so those get a second pass.
  for (const m of melds.flatMap((m) => (m.faces.every((i) => count[i] === 2) ? [m, m] : [m]))) {
    for (const [key, node] of best) {
      const spent = node.jokers + m.jokers;
      if (spent > jokers || m.faces.some((i) => counterOf(key, i) === 3)) continue;
      const flags = Math.floor(key / SEQ);
      const pure = m.kind === "pure" ? 1 : flags & 1;
      const seqs = Math.min(2, (flags >> 1) + (m.kind === "set" ? 0 : 1));
      const to = (key % SEQ) + m.add + (pure | (seqs << 1)) * SEQ;
      const old = best.get(to);
      if (!old) best.set(to, { jokers: spent, from: key, meld: m });
      else if (spent < old.jokers) Object.assign(old, { jokers: spent, from: key, meld: m });
    }
  }

  const value = faces.map((f, i) => (wildFace[i] ? 0 : Math.min(10, rankOf(f))));
  const everything = count.reduce((a, c, i) => a + c * value[i], 0);
  let pick: number | null = null;
  let points = Infinity;
  for (const key of best.keys()) {
    const flags = Math.floor(key / SEQ);
    if (!(flags & 1) || flags >> 1 < 2) continue;
    const left = value.reduce((a, v, i) => a + v * (3 - counterOf(key, i)), 0);
    if (left < points) [pick, points] = [key, left];
  }
  const valid = pick !== null;
  if (pick === null) {
    // No valid pair of sequences yet: every card counts, but still show the most useful grouping.
    points = everything;
    let most = -1;
    for (const key of best.keys()) {
      const flags = Math.floor(key / SEQ);
      const used = value.reduce((a, v, i) => a + v * (counterOf(key, i) - (3 - count[i])), 0) + (flags & 1) * 1000 + (flags >> 1) * 100;
      if (used > most) [pick, most] = [key, used];
    }
  }

  // Walk back through the melds used, handing out real cards.
  const pool = cards.slice();
  const take = (ok: (c: Card) => boolean) => pool.splice(pool.findIndex(ok), 1)[0];
  const chosen: Meld[] = [];
  for (let key = pick!, node = best.get(key)!; node.meld; key = node.from, node = best.get(key)!) chosen.push(node.meld);
  const groups = chosen.map((m) => ({ m, cards: m.faces.map((i) => take((c) => !isPrinted(c) && face(c) === faces[i])) }));
  for (const g of groups) if (g.m.kind !== "pure") for (let i = 0; i < g.m.jokers; i++) g.cards.push(take((c) => isJoker(c, wild)));
  // Spare jokers can lengthen a sequence (but must leave one pure) or fill out a set.
  if (valid) {
    let firstPure = groups.findIndex((g) => g.m.kind === "pure");
    if (firstPure < 0) firstPure = 0;
    for (;;) {
      const i = pool.findIndex((c) => isJoker(c, wild));
      if (i < 0) break;
      const home = groups.find((g, k) => k !== firstPure && g.m.kind !== "set" && g.cards.length < 13);
      if (!home) break;
      home.cards.push(pool.splice(i, 1)[0]);
    }
  }
  return { groups: groups.map((g) => arrange(g.cards, wild)), rest: pool, points: Math.min(MAX_POINTS, points) };
}

function findMelds(faces: Card[], wildFace: boolean[], jokers: number): Meld[] {
  const melds: Meld[] = [];
  const push = (idx: number[], spent: number, kind: GroupKind) => melds.push({ add: idx.reduce((a, i) => a + 4 ** i, 0), faces: idx, jokers: spent, kind });
  for (const su of SUITS) {
    // Position 1..14, with the ace at both ends.
    const at: number[] = Array(15).fill(-1);
    faces.forEach((f, i) => {
      if (suitOf(f) !== su) return;
      at[rankOf(f)] = i;
      if (rankOf(f) === 14) at[1] = i;
    });
    // Pure runs may use wild cards as themselves, which leaves fewer jokers for elsewhere.
    for (let a = 1; a <= 12; a++) {
      const run: number[] = [];
      for (let b = a; b <= 14 && b - a < 13 && at[b] >= 0; b++) {
        run.push(at[b]);
        if (run.length >= 3) push(run.slice(), run.filter((i) => wildFace[i]).length, "pure");
      }
    }
    // Runs with jokers filling the gaps. A wild card in a run is just another joker.
    const real = at.map((i) => (i >= 0 && !wildFace[i] ? i : -1));
    const grow = (first: number, pos: number, idx: number[]) => {
      const width = pos - first + 1;
      const spent = Math.max(3, width) - idx.length;
      if (spent > 0 && spent <= jokers) push(idx.slice(), spent, "sequence");
      for (let b = pos + 1; b <= 14 && b - first < 13; b++) {
        if (real[b] < 0) continue;
        if (b - first + 1 - (idx.length + 1) > jokers) break;
        grow(first, b, [...idx, real[b]]);
      }
    };
    for (let a = 1; a <= 14; a++) if (real[a] >= 0 && !(a === 14 && real[1] >= 0)) grow(a, a, [real[a]]);
  }
  for (let r = 2; r <= 14; r++) {
    const same = faces.flatMap((f, i) => (rankOf(f) === r && !wildFace[i] ? [i] : []));
    for (let bits = 1; bits < 1 << same.length; bits++) {
      const idx = same.filter((_, k) => bits & (1 << k));
      if (idx.length < 2) continue; // one card and two jokers is always better as a sequence
      const spent = Math.max(0, 3 - idx.length);
      if (spent <= jokers) push(idx, spent, "set");
    }
  }
  return melds;
}

/** Put a group in reading order: sequences low to high with jokers in the gaps. */
export function arrange(cards: readonly Card[], wild: number): Card[] {
  const kind = groupKind(cards, wild);
  if (kind === null || kind === "set") return sortRummy(cards, wild);
  const fixed = kind === "pure" ? cards.slice() : cards.filter((c) => !isJoker(c, wild));
  const spare = kind === "pure" ? [] : cards.filter((c) => isJoker(c, wild));
  const width = (r: number[]) => Math.max(...r) - Math.min(...r);
  const high = fixed.map(rank);
  const low = high.map((r) => (r === 14 ? 1 : r));
  const aceLow = width(low) < width(high);
  const pos = (c: Card) => (aceLow && rank(c) === 14 ? 1 : rank(c));
  fixed.sort((a, b) => pos(a) - pos(b));
  const out: Card[] = [];
  let p = pos(fixed[0]);
  for (const c of fixed) {
    while (p < pos(c) && spare.length) {
      out.push(spare.shift()!);
      p++;
    }
    out.push(c);
    p = pos(c) + 1;
  }
  // Left-over jokers go on the end, or on the front once the run reaches the ace.
  while (spare.length) {
    if (p <= 14) out.push(spare.shift()!);
    else out.unshift(spare.shift()!);
    p++;
  }
  return out;
}

/** Sort loose cards by suit, then rank, with jokers at the end. */
export function sortRummy(cards: readonly Card[], wild: number): Card[] {
  const order: Record<Suit, number> = { S: 0, H: 1, C: 2, D: 3 };
  const key = (c: Card) => (isPrinted(c) ? 999 : isJoker(c, wild) ? 900 + order[suit(c)] : order[suit(c)] * 100 + rank(c));
  return cards.slice().sort((a, b) => key(a) - key(b));
}

// ---------- play ----------
export type RummyStatus = "in" | "dropped" | "wrong";
export type RummyMove = "stock" | "pile" | "discard" | "drop" | "wrong";

export interface RummyResult {
  winner: number;
  how: "declared" | "last";
  points: number[];
  status: RummyStatus[];
  wildCard: Card;
  /** Each player's final groups and left-over cards; null for anyone who dropped. */
  hands: ({ groups: Card[][]; rest: Card[] } | null)[];
}

export interface RummyState {
  deal: number;
  deals: number;
  phase: "playing" | "roundOver" | "gameOver";
  dealer: number;
  turn: number;
  /** Turns taken this deal. */
  turns: number;
  /** The card just drawn, until something is discarded. */
  drawn: { card: Card; from: "stock" | "pile" } | null;
  /** Who has drawn at least once (dropping costs more after that). */
  hasDrawn: boolean[];
  /** Turns in a row each player has run out of time. */
  missed: number[];
  wildCard: Card;
  wild: number;
  stock: Card[];
  pile: Card[];
  hands: Card[][];
  status: RummyStatus[];
  last: { seat: number; move: RummyMove; card: Card | null } | null;
  results: RummyResult[];
  ready: boolean[];
}

export type RummyAction =
  | { type: "draw"; from: "stock" | "pile" }
  | { type: "discard"; card: Card }
  | { type: "declare"; card: Card; groups: Card[][] }
  | { type: "drop" }
  | { type: "ready" };

export function rummyDeck(players: number): Card[] {
  const one = makeDeck();
  return players === 2 ? [...one, "JK1"] : [...one, ...one.map((c) => `${c}*`), "JK1", "JK2"];
}

export function newRummy(players: number, deals: number, rng: Rng, dealer = rng(players)): RummyState {
  return dealRummy(players, 1, deals, dealer, [], rng);
}

function dealRummy(n: number, deal: number, deals: number, dealer: number, results: RummyResult[], rng: Rng): RummyState {
  const deck = shuffle(rummyDeck(n), rng);
  const hands = Array.from({ length: n }, () => deck.splice(0, RUMMY_HAND));
  // The wild joker is turned up and stays out of play. It's never a printed joker.
  const wildCard = deck.splice(deck.findIndex((c) => !isPrinted(c)), 1)[0];
  const wild = rank(wildCard);
  return {
    deal,
    deals,
    phase: "playing",
    dealer,
    turn: (dealer + 1) % n,
    turns: 0,
    drawn: null,
    hasDrawn: Array(n).fill(false),
    missed: Array(n).fill(0),
    wildCard,
    wild,
    pile: [deck.shift()!],
    stock: deck,
    hands: hands.map((h) => sortRummy(h, wild)),
    status: Array(n).fill("in"),
    last: null,
    results,
    ready: Array(n).fill(false),
  };
}

const stillIn = (s: Pick<RummyState, "status">) => s.status.flatMap((x, i) => (x === "in" ? [i] : []));

function nextTurn(s: RummyState) {
  const n = s.hands.length;
  s.drawn = null;
  s.turns++;
  do s.turn = (s.turn + 1) % n;
  while (s.status[s.turn] !== "in");
}

function endDeal(s: RummyState, winner: number, how: RummyResult["how"], winning: Card[][] | null) {
  const points = s.status.map(() => 0);
  const hands = s.hands.map((h, i) => {
    if (i === winner) return { groups: winning ?? [], rest: winning ? [] : sortRummy(h, s.wild) };
    if (s.status[i] === "wrong") points[i] = MAX_POINTS;
    if (s.status[i] === "dropped") points[i] = s.hasDrawn[i] ? DROP_LATER : DROP_FIRST;
    if (s.status[i] !== "in") return null;
    const best = bestGroups(h, s.wild);
    points[i] = best.points;
    return { groups: best.groups, rest: sortRummy(best.rest, s.wild) };
  });
  // If everyone else is out there was no declaration, so the winner's cards stay private.
  if (!winning) hands[winner] = null;
  s.results.push({ winner, how, points, status: s.status.slice(), wildCard: s.wildCard, hands });
  s.drawn = null;
  s.phase = s.deal >= s.deals ? "gameOver" : "roundOver";
}

/** After someone goes out: the last player left wins, otherwise play moves on. */
function outOfDeal(s: RummyState) {
  const left = stillIn(s);
  if (left.length === 1) endDeal(s, left[0], "last", null);
  else nextTurn(s);
}

function drawCard(s: RummyState, from: "stock" | "pile", rng: Rng) {
  if (from === "stock" && !s.stock.length) {
    // The closed deck has run out: shuffle the discards back in, keeping the top one.
    const top = s.pile.pop()!;
    s.stock = shuffle(s.pile, rng);
    s.pile = [top];
  }
  const card = from === "stock" ? s.stock.shift() : s.pile.pop();
  if (!card) throw new RuleError("There's no card to take there.");
  s.hands[s.turn].push(card);
  s.drawn = { card, from };
  s.hasDrawn[s.turn] = true;
  s.last = { seat: s.turn, move: from, card: from === "pile" ? card : null };
}

function discard(s: RummyState, seat: number, card: Card) {
  s.hands[seat] = s.hands[seat].filter((c) => c !== card);
  s.pile.push(card);
  s.last = { seat, move: "discard", card };
}

export function applyRummy(state: RummyState, seat: number, action: RummyAction, rng: Rng): RummyState {
  const s = structuredClone(state);
  if (action.type === "ready") {
    if (s.phase !== "roundOver") throw new RuleError("The deal isn't over yet.");
    s.ready[seat] = true;
    const n = s.hands.length;
    return s.ready.every(Boolean) ? dealRummy(n, s.deal + 1, s.deals, (s.dealer + 1) % n, s.results, rng) : s;
  }
  if (s.phase !== "playing") throw new RuleError("This deal is over.");
  if (s.status[seat] !== "in") throw new RuleError("You're out of this deal.");
  if (s.turn !== seat) throw new RuleError("Wait for your turn.");
  s.missed[seat] = 0;
  switch (action.type) {
    case "draw":
      if (s.drawn) throw new RuleError("You've already taken a card. Now discard one.");
      drawCard(s, action.from, rng);
      return s;
    case "discard":
      if (!s.drawn) throw new RuleError("Take a card first.");
      if (!s.hands[seat].includes(action.card)) throw new RuleError("That card isn't in your hand.");
      if (s.drawn.from === "pile" && s.drawn.card === action.card) throw new RuleError("You can't put back the card you just took from the pile.");
      discard(s, seat, action.card);
      nextTurn(s);
      return s;
    case "declare": {
      if (!s.drawn) throw new RuleError("Take a card first.");
      if (!s.hands[seat].includes(action.card)) throw new RuleError("That card isn't in your hand.");
      const rest = s.hands[seat].filter((c) => c !== action.card);
      const placed = action.groups.flat();
      if (placed.length !== rest.length || new Set(placed).size !== placed.length || !placed.every((c) => rest.includes(c))) throw new RuleError("Those groups don't match your cards.");
      discard(s, seat, action.card);
      if (checkDeclaration(action.groups, s.wild) === null) endDeal(s, seat, "declared", action.groups.map((g) => arrange(g, s.wild)));
      else {
        s.status[seat] = "wrong";
        s.last = { seat, move: "wrong", card: null };
        outOfDeal(s);
      }
      return s;
    }
    case "drop":
      if (s.drawn) throw new RuleError("You can only drop before taking a card.");
      s.status[seat] = "dropped";
      s.last = { seat, move: "drop", card: null };
      outOfDeal(s);
      return s;
    default:
      throw new RuleError("Unknown move.");
  }
}

/**
 * Out of time: the turn is finished by drawing and throwing the drawn card away. Missing two turns
 * in a row drops the player, so nobody can hold up the deal.
 */
export function rummyTimeout(state: RummyState, seat: number, rng: Rng): RummyState {
  if (state.phase === "roundOver") return applyRummy(state, seat, { type: "ready" }, rng);
  const missed = state.missed[seat] + 1;
  if (missed >= 2 && !state.drawn) return applyRummy(state, seat, { type: "drop" }, rng);
  let s = state;
  if (!s.drawn) s = applyRummy(s, seat, { type: "draw", from: "stock" }, rng);
  const { card, from } = s.drawn!;
  const dearest = () => s.hands[seat].filter((c) => c !== card).reduce((a, b) => (cardPoints(b, s.wild) > cardPoints(a, s.wild) ? b : a));
  s = applyRummy(s, seat, { type: "discard", card: from === "pile" ? dearest() : card }, rng);
  s.missed[seat] = missed;
  return s;
}

export function rummyTotals(state: Pick<RummyState, "results" | "status">): number[] {
  const t = state.status.map(() => 0);
  for (const r of state.results) r.points.forEach((p, i) => (t[i] += p));
  return t;
}

export function rummyWinners(state: Pick<RummyState, "results" | "status">): number[] {
  const t = rummyTotals(state);
  const best = Math.min(...t);
  return t.flatMap((v, i) => (v === best ? [i] : []));
}

export interface RummyView extends Omit<RummyState, "hands" | "stock" | "pile" | "drawn"> {
  cards: Card[];
  handCounts: number[];
  stockCount: number;
  /** The top of the discard pile. */
  pileTop: Card | null;
  /** Whether the player whose turn it is has taken a card yet. */
  hasTaken: boolean;
  /** The card you just drew (nobody else sees it). */
  drawn: { card: Card; from: "stock" | "pile" } | null;
}

export function rummyView(state: RummyState, seat: number): RummyView {
  const { hands, stock, pile, drawn, ...rest } = state;
  return {
    ...structuredClone(rest),
    cards: seat >= 0 ? hands[seat].slice() : [],
    handCounts: hands.map((h) => h.length),
    stockCount: stock.length,
    pileTop: pile[pile.length - 1] ?? null,
    hasTaken: drawn !== null,
    drawn: drawn && state.turn === seat ? { ...drawn } : null,
  };
}
