// Gives the server one way to run every game: deal, check a move, act when time runs out, and work
// out what each player may see.

import { isCard, type Rng } from "./cards.ts";
import * as cb from "./callbreak.ts";
import * as he from "./hearts.ts";
import * as tp from "./teenpatti.ts";
import * as ru from "./rummy.ts";
import type { GameId } from "./games.ts";

export type GameState = cb.CallbreakState | he.HeartsState | tp.TeenPattiState | ru.RummyState;
export type GameAction = cb.CallbreakAction | he.HeartsAction | tp.TeenPattiAction | ru.RummyAction;
export type GameView = cb.CallbreakView | he.HeartsView | tp.TeenPattiView | ru.RummyView;

export interface GameEngine<S extends { phase: string }, A, V> {
  /** `quick` is the local test mode: the shortest possible game. */
  start(players: number, mode: string, quick: boolean, rng: Rng): S;
  /** Only well-formed moves get as far as the rules. */
  parse(raw: Record<string, unknown>): A | null;
  apply(state: S, seat: number, action: A, rng: Rng): S;
  /** Seats the game is waiting on; empty between hands. */
  waiting(state: S): number[];
  /** Changes whenever a new decision starts, which is when the turn timer starts again. */
  turnKey(state: S): string;
  /** Makes the smallest safe move for a player whose time ran out. */
  timeout(state: S, seat: number, rng: Rng): S;
  view(state: S, seat: number): V;
}

const cardList = (v: unknown, max: number, ok: (c: unknown) => boolean): v is string[] => Array.isArray(v) && v.length <= max && v.every(ok);
const between = (phase: string) => phase === "roundOver" || phase === "gameOver";

const callbreak: GameEngine<cb.CallbreakState, cb.CallbreakAction, cb.CallbreakView> = {
  start: (_n, mode, quick, rng) => cb.newGame(mode as cb.Mode, rng, undefined, quick ? 1 : undefined),
  parse(m) {
    if (m.type === "bid" && Number.isInteger(m.tricks)) return { type: "bid", tricks: m.tricks as number };
    if (m.type === "play" && isCard(m.card)) return { type: "play", card: m.card };
    return m.type === "ready" ? { type: "ready" } : null;
  },
  apply: cb.apply,
  waiting(s) {
    if (s.phase === "looking") return s.ready.flatMap((r, i) => (r ? [] : [i]));
    const w = cb.waitingOn(s);
    return w === null ? [] : [w];
  },
  turnKey: (s) => (between(s.phase) || s.phase === "looking" ? `${s.round}-${s.phase}` : `${s.round}-${s.phase}-${s.turn}-${s.won.join()}-${s.trick.length}`),
  timeout: (s, seat, rng) => cb.apply(s, seat, cb.timeoutAction(s, seat), rng),
  view: cb.viewFor,
};

const hearts: GameEngine<he.HeartsState, he.HeartsAction, he.HeartsView> = {
  start: (_n, _mode, quick, rng) => he.newHearts(rng, quick ? 1 : undefined),
  parse(m) {
    if (m.type === "pass" && cardList(m.cards, 3, isCard)) return { type: "pass", cards: m.cards };
    if (m.type === "play" && isCard(m.card)) return { type: "play", card: m.card };
    return m.type === "ready" ? { type: "ready" } : null;
  },
  apply: he.applyHearts,
  waiting: he.heartsWaiting,
  turnKey: (s) => (s.phase === "playing" ? `${s.hand}-${s.tricks}-${s.trick.length}` : `${s.hand}-${s.phase}`),
  timeout: (s, seat, rng) => he.applyHearts(s, seat, he.heartsTimeout(s, seat), rng),
  view: he.heartsView,
};

const TP_ACTIONS = ["see", "chaal", "raise", "pack", "show", "ready"];
const teenpatti: GameEngine<tp.TeenPattiState, tp.TeenPattiAction, tp.TeenPattiView> = {
  start: (n, mode, quick, rng) => tp.newTeenPatti(n, quick ? 2 : mode === "h25" ? 25 : 10, rng),
  parse: (m) => (TP_ACTIONS.includes(m.type as string) ? ({ type: m.type } as tp.TeenPattiAction) : null),
  apply: tp.applyTeenPatti,
  waiting: (s) => (s.phase === "betting" ? [s.turn] : []),
  // Looking at your cards doesn't restart anyone's timer.
  turnKey: (s) => `${s.hand}-${s.phase}-${s.phase === "betting" ? s.moves : ""}`,
  timeout: (s, seat, rng) => tp.applyTeenPatti(s, seat, { type: s.phase === "roundOver" ? "ready" : "pack" }, rng),
  view: tp.teenPattiView,
};

const rummy: GameEngine<ru.RummyState, ru.RummyAction, ru.RummyView> = {
  start: (n, mode, quick, rng) => ru.newRummy(n, !quick && mode === "d3" ? 3 : 1, rng),
  parse(m) {
    if (m.type === "draw" && (m.from === "stock" || m.from === "pile")) return { type: "draw", from: m.from };
    if (m.type === "discard" && ru.isRummyCard(m.card)) return { type: "discard", card: m.card };
    if (m.type === "declare" && ru.isRummyCard(m.card) && Array.isArray(m.groups) && m.groups.length <= 13 && m.groups.every((g) => cardList(g, 13, ru.isRummyCard))) {
      return { type: "declare", card: m.card, groups: m.groups as string[][] };
    }
    return m.type === "drop" || m.type === "ready" ? { type: m.type } : null;
  },
  apply: ru.applyRummy,
  waiting: (s) => (s.phase === "playing" ? [s.turn] : []),
  // One timer covers the whole turn: taking a card doesn't restart it.
  turnKey: (s) => `${s.deal}-${s.phase}-${s.phase === "playing" ? s.turns : ""}`,
  timeout: ru.rummyTimeout,
  view: ru.rummyView,
};

type AnyEngine = GameEngine<GameState, GameAction, GameView>;
/** A room only ever passes a game its own state, so the server can treat every engine alike. */
export const ENGINES = { callbreak, hearts, teenpatti, rummy } as unknown as Record<GameId, AnyEngine>;
