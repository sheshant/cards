// One Durable Object per 6-digit room code. It seats players, deals, checks every move, sends each
// player only their own cards, holds a dropped player's seat for a while, and deletes itself when
// the game is over or the room has been idle.

import { DurableObject } from "cloudflare:workers";
import { secureRandom } from "../../engine/cards.ts";
import { RuleError } from "../../engine/errors.ts";
import { GAMES, isGameId, isModeOf, type GameId } from "../../engine/games.ts";
import { ENGINES, type GameState } from "../../engine/registry.ts";
import {
  QUICK_TIMING,
  READY_VERSION,
  TIMING,
  type ClientMessage,
  type CreateOptions,
  type ErrorCode,
  type RoomStatus,
  type RoomView,
  type ServerMessage,
} from "../../engine/protocol.ts";
import { verifyToken, type Identity } from "./auth.ts";

export interface Env {
  ROOMS: DurableObjectNamespace<Room>;
  FIREBASE_PROJECT_ID: string;
  ALLOWED_ORIGINS: string;
  DEV_AUTH?: string;
}

interface Seat extends Identity {
  /** When this player's last connection dropped, or null while they're connected. */
  awaySince: number | null;
  /** The version of the app they're using, if it says. */
  v?: number;
}

interface RoomRecord {
  rev: number;
  code: string;
  game: GameId;
  mode: string;
  quick: boolean;
  hostUid: string;
  /** In the lobby, one entry per chair (null if empty). Once play starts, only the players. */
  seats: (Seat | null)[];
  status: RoomStatus;
  state: GameState | null;
  deadline: number | null;
  /** Which decision the deadline is for, so the timer restarts only when a new one begins. */
  turnKey?: string | null;
  lastActive: number;
  endedAt: number | null;
  endReason: string | null;
  rematch: string[];
}

interface Attachment {
  uid: string | null;
  code: string;
}

const MAX_MESSAGE_BYTES = 2048;
const RATE_WINDOW_MS = 5_000;
const RATE_MAX = 25;

export class Room extends DurableObject<Env> {
  private room: RoomRecord | null = null;
  private rate = new Map<WebSocket, { start: number; count: number }>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.room = (await ctx.storage.get<RoomRecord>("room")) ?? null;
    });
  }

  private get timing() {
    return this.room?.quick ? QUICK_TIMING : TIMING;
  }

  async fetch(request: Request): Promise<Response> {
    const code = request.headers.get("X-Room-Code") ?? "";
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    // Hibernatable: the room sleeps between moves, so waiting costs nothing.
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ uid: null, code } satisfies Attachment);
    return new Response(null, { status: 101, webSocket: client });
  }

  // ---------- messages ----------

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    if (typeof raw !== "string" || raw.length > MAX_MESSAGE_BYTES) return this.fail(ws, "bad-request", "That message was too large.");
    if (this.rateLimited(ws)) return ws.close(1008, "Too many messages");
    let msg: ClientMessage;
    try {
      msg = JSON.parse(raw);
    } catch {
      return this.fail(ws, "bad-request", "That message couldn't be read.");
    }
    const att = ws.deserializeAttachment() as Attachment;
    if (msg?.t === "hello") return this.hello(ws, att, msg);
    if (!att.uid) return this.fail(ws, "auth", "Sign in first.");
    await this.handle(ws, att.uid, msg);
  }

  async webSocketClose(ws: WebSocket) {
    await this.dropped(ws);
  }

  async webSocketError(ws: WebSocket) {
    await this.dropped(ws);
  }

  private rateLimited(ws: WebSocket) {
    const now = Date.now();
    const r = this.rate.get(ws);
    if (!r || now - r.start > RATE_WINDOW_MS) {
      this.rate.set(ws, { start: now, count: 1 });
      return false;
    }
    return ++r.count > RATE_MAX;
  }

  private async hello(ws: WebSocket, att: Attachment, msg: Extract<ClientMessage, { t: "hello" }>) {
    let id: Identity;
    try {
      if (typeof msg.token !== "string" || msg.token.length > 4096) throw new Error("bad token");
      id = await verifyToken(msg.token, this.env);
    } catch {
      this.fail(ws, "auth", "Your sign-in has expired. Please sign in again.");
      return ws.close(4001, "auth");
    }
    const now = Date.now();
    const sitting: Seat = { ...id, awaySince: null, v: typeof msg.v === "number" ? msg.v : 0 };

    // A host who reconnects may ask to create their own table again: that's just coming back to it.
    if (msg.create && this.room?.hostUid !== id.uid) {
      const opts = msg.create as CreateOptions;
      if (!isGameId(opts.game) || !isModeOf(opts.game, opts.mode)) return this.fail(ws, "bad-request", "Unknown game.");
      if (this.room) {
        this.fail(ws, "taken", "That code is in use.");
        return ws.close(4009, "taken");
      }
      this.room = {
        rev: 0,
        code: att.code,
        game: opts.game,
        mode: opts.mode,
        quick: opts.quick === true && this.env.DEV_AUTH === "1",
        hostUid: id.uid,
        seats: Array.from({ length: GAMES[opts.game].max }, (_, i) => (i === 0 ? sitting : null)),
        status: "lobby",
        state: null,
        deadline: null,
        lastActive: now,
        endedAt: null,
        endReason: null,
        rematch: [],
      };
    } else {
      const room = this.room;
      if (!room) {
        this.fail(ws, "not-found", "There's no game with that code. Check the number and try again.");
        return ws.close(4004, "not-found");
      }
      if (room.game !== "callbreak" && !(typeof msg.v === "number" && msg.v >= 2)) {
        // An app from before this game was added can't show it.
        this.fail(ws, "not-found", `This table is playing ${GAMES[room.game].name}. Get the latest version of Taash to join.`);
        return ws.close(4004, "old-app");
      }
      const mine = room.seats.findIndex((s) => s?.uid === id.uid);
      if (mine >= 0) {
        // Coming back: same seat, same cards. If the game was waiting for them, their time starts again.
        room.seats[mine] = sitting;
        this.refreshDeadline(room);
      } else if (room.status !== "lobby") {
        this.fail(ws, "started", "This game has already started.");
        return ws.close(4003, "started");
      } else {
        const empty = room.seats.indexOf(null);
        if (empty < 0) {
          this.fail(ws, "full", "This table is full.");
          return ws.close(4003, "full");
        }
        room.seats[empty] = sitting;
      }
      room.lastActive = now;
    }
    ws.serializeAttachment({ ...att, uid: id.uid } satisfies Attachment);
    await this.commit();
  }

  private async handle(ws: WebSocket, uid: string, msg: ClientMessage) {
    const room = this.room;
    if (!room) return this.fail(ws, "not-found", "This game has closed.");
    const seat = room.seats.findIndex((s) => s?.uid === uid);
    const isHost = room.hostUid === uid;
    room.lastActive = Date.now();

    switch (msg.t) {
      case "mode":
        if (!isHost || room.status !== "lobby" || !isModeOf(room.game, msg.mode)) return this.fail(ws, "bad-request", "Only the host can change the mode before the game starts.");
        room.mode = msg.mode;
        break;
      case "start":
        if (!isHost || room.status !== "lobby") return this.fail(ws, "bad-request", "Only the host can start the game.");
        if (room.seats.filter(Boolean).length < GAMES[room.game].min) return this.fail(ws, "bad-request", `The game needs ${GAMES[room.game].min} players at the table.`);
        if (room.seats.some((s) => s?.awaySince)) return this.fail(ws, "bad-request", "Wait for everyone to reconnect.");
        this.startGame(room);
        break;
      case "move": {
        if (room.status !== "playing" || !room.state || seat < 0) return this.fail(ws, "rule", "There's no game in progress.");
        const engine = ENGINES[room.game];
        const action = msg.action && typeof msg.action === "object" ? engine.parse(msg.action as unknown as Record<string, unknown>) : null;
        if (!action) return this.fail(ws, "bad-request", "Unknown move.");
        try {
          room.state = engine.apply(room.state, seat, action, secureRandom);
        } catch (e) {
          if (e instanceof RuleError) return this.fail(ws, "rule", e.message);
          throw e;
        }
        this.afterMove(room);
        break;
      }
      case "rematch":
        if (room.status !== "ended" || seat < 0 || room.endReason) return this.fail(ws, "bad-request", "A new game needs everyone from this table.");
        if (!room.rematch.includes(uid)) room.rematch.push(uid);
        if (room.seats.every((s) => s && !s.awaySince && room.rematch.includes(s.uid))) this.startGame(room);
        break;
      case "leave":
        await this.leave(uid);
        return;
      default:
        return this.fail(ws, "bad-request", "Unknown message.");
    }
    await this.commit();
  }

  private startGame(room: RoomRecord) {
    room.seats = room.seats.filter((s) => s !== null);
    room.state = ENGINES[room.game].start(room.seats.length, room.mode, room.quick, secureRandom);
    room.status = "playing";
    room.endedAt = null;
    room.endReason = null;
    room.rematch = [];
    room.turnKey = null;
    this.refreshDeadline(room);
  }

  private afterMove(room: RoomRecord) {
    if (room.state?.phase === "gameOver") {
      room.status = "ended";
      room.endedAt = Date.now();
    }
    this.refreshDeadline(room);
  }

  /**
   * Every new decision gets a full timer, and between hands there's a short break. Moves that don't
   * end the turn leave the clock running. If everyone the game is waiting for has dropped out, the
   * clock stops: their held seats have their own timer.
   */
  private refreshDeadline(room: RoomRecord) {
    this.readyOldApps(room);
    const s = room.state;
    if (room.status !== "playing" || !s) {
      room.deadline = null;
      return;
    }
    const engine = ENGINES[room.game];
    const key = engine.turnKey(s);
    const fresh = key !== room.turnKey;
    room.turnKey = key;
    const now = Date.now();
    // Play waits for everyone to say they're ready, however long they look at their cards.
    if (s.phase === "looking") room.deadline = null;
    else if (s.phase === "roundOver") {
      if (fresh || !room.deadline) room.deadline = now + this.timing.roundBreak;
    } else if (!engine.waiting(s).some((i) => !room.seats[i]?.awaySince)) room.deadline = null;
    else if (fresh || !room.deadline) room.deadline = now + this.timing.turn;
  }

  /** An app from before the Ready button has no way to say it, so it never holds the table up. */
  private readyOldApps(room: RoomRecord) {
    for (let i = 0; i < room.seats.length; i++) {
      const s = room.state;
      if (room.status !== "playing" || s?.phase !== "looking") return;
      if ((room.seats[i]?.v ?? 0) < READY_VERSION && !s.ready[i]) room.state = ENGINES[room.game].apply(s, i, { type: "ready" }, secureRandom);
    }
  }

  private async leave(uid: string) {
    const room = this.room;
    if (!room) return;
    const seat = room.seats.findIndex((s) => s?.uid === uid);
    for (const ws of this.socketsOf(uid)) {
      this.send(ws, { t: "closed", message: "You left the game." });
      ws.close(1000, "left");
    }
    if (seat < 0) return;
    if (room.status === "lobby") {
      if (await this.removeFromLobby(room, seat)) return;
    } else if (room.status === "playing") {
      this.endEarly(room, `${room.seats[seat]!.name} left the game`);
    }
    await this.commit();
  }

  /** Returns true if the room was deleted because nobody is left. */
  private async removeFromLobby(room: RoomRecord, seat: number) {
    room.seats[seat] = null;
    const remaining = room.seats.filter((s): s is Seat => s !== null);
    if (!remaining.length) {
      await this.destroy("Everyone left the room.");
      return true;
    }
    if (!remaining.some((s) => s.uid === room.hostUid)) room.hostUid = remaining[0].uid;
    return false;
  }

  private endEarly(room: RoomRecord, reason: string) {
    room.status = "ended";
    room.endReason = reason;
    room.endedAt = Date.now();
    room.deadline = null;
  }

  private async dropped(ws: WebSocket) {
    this.rate.delete(ws);
    const { uid } = (ws.deserializeAttachment() ?? {}) as Attachment;
    const room = this.room;
    if (!uid || !room) return;
    if (this.socketsOf(uid).some((s) => s !== ws)) return; // still open in another tab
    const seat = room.seats.find((s) => s?.uid === uid);
    if (!seat || seat.awaySince) return;
    seat.awaySince = Date.now();
    this.refreshDeadline(room);
    await this.commit();
  }

  // ---------- timers ----------

  async alarm() {
    const room = this.room;
    if (!room) return;
    const now = Date.now();
    const t = this.timing;
    if ((room.status === "ended" && room.endedAt && now >= room.endedAt + t.endedKeep) || now >= room.lastActive + t.idle) {
      return this.destroy(room.status === "ended" ? "This game has closed." : "This room closed after a long time without play.");
    }
    for (let i = 0; i < room.seats.length; i++) {
      const s = room.seats[i];
      if (!s?.awaySince || now < s.awaySince + t.hold) continue;
      if (room.status === "lobby") {
        if (await this.removeFromLobby(room, i)) return;
      } else if (room.status === "playing") {
        this.endEarly(room, `${s.name} left the game`);
      }
    }
    if (room.status === "playing" && room.state && room.deadline && now >= room.deadline) {
      const engine = ENGINES[room.game];
      let s = room.state;
      if (s.phase === "roundOver") {
        // Not everyone tapped Next: carry on without waiting any longer.
        for (let i = 0; i < room.seats.length && s.phase === "roundOver"; i++) if (!s.ready[i]) s = engine.timeout(s, i, secureRandom);
      } else {
        for (const w of engine.waiting(s)) if (!room.seats[w]?.awaySince) s = engine.timeout(s, w, secureRandom);
      }
      room.state = s;
      this.afterMove(room);
    }
    await this.commit();
  }

  private async schedule() {
    const room = this.room;
    if (!room) return;
    const t = this.timing;
    const times = [room.lastActive + t.idle];
    if (room.deadline) times.push(room.deadline);
    if (room.endedAt) times.push(room.endedAt + t.endedKeep);
    for (const s of room.seats) if (s?.awaySince) times.push(s.awaySince + t.hold);
    await this.ctx.storage.setAlarm(Math.min(...times));
  }

  // ---------- storage and sending ----------

  private async commit() {
    if (!this.room) return;
    this.room.rev++;
    await this.ctx.storage.put("room", this.room);
    await this.schedule();
    this.broadcast();
  }

  private async destroy(message: string) {
    for (const ws of this.ctx.getWebSockets()) {
      this.send(ws, { t: "closed", message });
      ws.close(1000, "closed");
    }
    this.room = null;
    await this.ctx.storage.deleteAll();
  }

  private socketsOf(uid: string) {
    return this.ctx.getWebSockets().filter((ws) => (ws.deserializeAttachment() as Attachment | null)?.uid === uid);
  }

  private broadcast() {
    for (const ws of this.ctx.getWebSockets()) {
      const { uid } = (ws.deserializeAttachment() ?? {}) as Attachment;
      if (uid) this.send(ws, { t: "room", room: this.viewFor(uid) });
    }
  }

  private viewFor(uid: string): RoomView {
    const room = this.room!;
    const seat = room.seats.findIndex((s) => s?.uid === uid);
    const hold = this.timing.hold;
    return {
      rev: room.rev,
      code: room.code,
      game: room.game,
      mode: room.mode,
      status: room.status,
      hostUid: room.hostUid,
      you: uid,
      seat,
      players: room.seats.map((s) =>
        s ? { uid: s.uid, name: s.name, photo: s.photo, connected: !s.awaySince, holdUntil: s.awaySince ? s.awaySince + hold : null } : null,
      ),
      state: room.state ? ENGINES[room.game].view(room.state, seat) : null,
      deadline: room.deadline,
      now: Date.now(),
      endReason: room.endReason,
      rematch: room.rematch,
      quick: room.quick,
    };
  }

  private send(ws: WebSocket, msg: ServerMessage) {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // The socket closed under us; its close handler deals with it.
    }
  }

  private fail(ws: WebSocket, code: ErrorCode, message: string) {
    this.send(ws, { t: "error", code, message });
  }
}
