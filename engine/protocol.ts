// Messages between the app and the game server, shared so both sides agree.

import type { GameId } from "./games.ts";
import type { GameAction, GameView } from "./registry.ts";

export type { GameId };

/**
 * Sent when connecting. Apps from before Hearts, Teen Patti and Rummy don't send it; 3 added the
 * Ready button before play in Callbreak without bidding.
 */
export const CLIENT_VERSION = 3;
export const READY_VERSION = 3;

/** Times, in milliseconds. The server can shorten them only in local quick tests. */
export const TIMING = {
  turn: 60_000,
  /** How long a dropped player's seat and cards are kept for them. */
  hold: 120_000,
  /** After a round, the next one starts on its own if not everyone has tapped Ready. */
  roundBreak: 30_000,
  /** A room with no activity for this long is deleted. */
  idle: 2 * 60 * 60_000,
  /** A finished game stays viewable (and can be replayed) for this long, then it is deleted. */
  endedKeep: 10 * 60_000,
};

export const QUICK_TIMING = { turn: 5_000, hold: 6_000, roundBreak: 3_000, idle: 10 * 60_000, endedKeep: 60_000 };

export interface CreateOptions {
  game: GameId;
  mode: string;
  /** Local quick test only (shortest game, short timers). The live server ignores it. */
  quick?: boolean;
}

export type ClientMessage =
  | { t: "hello"; token: string; create?: CreateOptions; v?: number }
  | { t: "mode"; mode: string }
  | { t: "start" }
  | { t: "move"; action: GameAction }
  | { t: "rematch" }
  | { t: "leave" };

export interface PlayerInfo {
  uid: string;
  name: string;
  photo: string | null;
  connected: boolean;
  /** When a dropped player's held seat runs out (ms since epoch), or null if they're here. */
  holdUntil: number | null;
}

export type RoomStatus = "lobby" | "playing" | "ended";

export interface RoomView {
  /** Goes up by one with every change, so a late or repeated update can be ignored. */
  rev: number;
  code: string;
  game: GameId;
  mode: string;
  status: RoomStatus;
  hostUid: string;
  you: string;
  /** Your seat, or -1 if you aren't seated. */
  seat: number;
  players: (PlayerInfo | null)[];
  state: GameView | null;
  /** When the current turn (or round break) times out. */
  deadline: number | null;
  /** The server's clock, so the app can show countdowns correctly. */
  now: number;
  /** Why the game ended early, e.g. "Kabir left the game". */
  endReason: string | null;
  /** Players who asked to play again. */
  rematch: string[];
  quick: boolean;
}

export type ErrorCode = "auth" | "not-found" | "taken" | "full" | "started" | "rule" | "bad-request" | "busy";

export type ServerMessage =
  | { t: "room"; room: RoomView }
  | { t: "error"; code: ErrorCode; message: string }
  | { t: "closed"; message: string };
