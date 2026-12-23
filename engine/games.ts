// The list of games: what each one is called, how many can play and the choices the host has.
// Shared by the app and the server.

export type GameId = "callbreak" | "hearts" | "teenpatti" | "rummy";

export interface ModeInfo {
  id: string;
  title: string;
  text: string;
}

export interface GameInfo {
  id: GameId;
  name: string;
  min: number;
  max: number;
  /** One line for the home screen. */
  text: string;
  /** The host's choices. The first is the default; a single choice isn't shown. */
  modes: ModeInfo[];
}

export const GAMES: Record<GameId, GameInfo> = {
  callbreak: {
    id: "callbreak",
    name: "Callbreak",
    min: 4,
    max: 4,
    text: "4 players. A new trump suit every round, with or without bidding.",
    modes: [
      { id: "bid", title: "With bidding", text: "Call how many tricks you'll win. Make your call to score it; miss and you lose it." },
      { id: "nobid", title: "Without bidding", text: "Just play. Every trick you win is a point." },
    ],
  },
  hearts: {
    id: "hearts",
    name: "Hearts",
    min: 4,
    max: 4,
    text: "4 players. Dodge the hearts and the queen of spades.",
    modes: [{ id: "full", title: "To 100 points", text: "The game ends when someone reaches 100. Lowest score wins." }],
  },
  teenpatti: {
    id: "teenpatti",
    name: "Teen Patti",
    min: 2,
    max: 6,
    text: "2 to 6 players, three cards each, play chips only.",
    modes: [
      { id: "h10", title: "10 hands", text: "A quick game. Most chips after 10 hands wins." },
      { id: "h25", title: "25 hands", text: "A longer game, with time to win your chips back." },
    ],
  },
  rummy: {
    id: "rummy",
    name: "Rummy",
    min: 2,
    max: 6,
    text: "2 to 6 players. Make sequences and sets from 13 cards.",
    modes: [
      { id: "d1", title: "1 deal", text: "One deal. The first to declare wins." },
      { id: "d3", title: "3 deals", text: "Points add up over 3 deals. Fewest points wins." },
    ],
  },
};

export const GAME_IDS = Object.keys(GAMES) as GameId[];
export const isGameId = (v: unknown): v is GameId => typeof v === "string" && Object.hasOwn(GAMES, v);
export const isModeOf = (game: GameId, mode: unknown): mode is string => GAMES[game].modes.some((m) => m.id === mode);
