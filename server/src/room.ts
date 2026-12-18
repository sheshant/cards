// One Durable Object per 6-digit room code. It seats players, deals, checks every move, sends each
// player only their own cards, holds a dropped player's seat for a while, and deletes itself when
// the game is over or the room has been idle.

import { DurableObject } from "cloudflare:workers";
import { isCard, secureRandom } from "../../engine/cards.ts";
import {
  apply,
  newGame,
  RuleError,
  SEATS,
  timeoutAction,
  viewFor,
  waitingOn,
  type CallbreakAction,
  type CallbreakState,
  type Mode,
} from "../../engine/callbreak.ts";
import {
  QUICK_TIMING,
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
}

interface RoomRecord {
  rev: number;
  code: string;
  game: "callbreak";
  mode: Mode;
  quick: boolean;
  hostUid: string;
  seats: (Seat | null)[];
  status: RoomStatus;
  state: CallbreakState | null;
  deadline: number | null;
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

const isMode = (m: unknown): m is Mode => m === "bid" || m === "nobid";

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

    if (msg.create) {
      const opts = msg.create as CreateOptions;
      if (opts.game !== "callbreak" || !isMode(opts.mode)) return this.fail(ws, "bad-request", "Unknown game.");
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
        seats: [{ ...id, awaySince: null }, null, null, null],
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
      const mine = room.seats.findIndex((s) => s?.uid === id.uid);
      if (mine >= 0) {
        // Coming back: same seat, same cards.
        room.seats[mine] = { ...id, awaySince: null };
        if (room.state && waitingOn(room.state) === mine && room.status === "playing") room.deadline = now + this.timing.turn;
      } else if (room.status !== "lobby") {
        this.fail(ws, "started", "This game has already started.");
        return ws.close(4003, "started");
      } else {
        const empty = room.seats.indexOf(null);
        if (empty < 0) {
          this.fail(ws, "full", "This table is full.");
          return ws.close(4003, "full");
        }
        room.seats[empty] = { ...id, awaySince: null };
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
        if (!isHost || room.status !== "lobby" || !isMode(msg.mode)) return this.fail(ws, "bad-request", "Only the host can change the mode before the game starts.");
        room.mode = msg.mode;
        break;
      case "start":
        if (!isHost || room.status !== "lobby") return this.fail(ws, "bad-request", "Only the host can start the game.");
        if (room.seats.some((s) => !s || s.awaySince)) return this.fail(ws, "bad-request", "The game needs 4 players at the table.");
        this.startGame(room);
        break;
      case "move": {
        if (room.status !== "playing" || !room.state || seat < 0) return this.fail(ws, "rule", "There's no game in progress.");
        const action = parseAction(msg.action);
        if (!action) return this.fail(ws, "bad-request", "Unknown move.");
        try {
          room.state = apply(room.state, seat, action, secureRandom);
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
    room.state = newGame(room.mode, secureRandom, undefined, room.quick ? 1 : undefined);
    room.status = "playing";
    room.endedAt = null;
    room.endReason = null;
    room.rematch = [];
    this.refreshDeadline(room);
  }

  private afterMove(room: RoomRecord) {
    if (room.state?.phase === "gameOver") {
      room.status = "ended";
      room.endedAt = Date.now();
    }
    this.refreshDeadline(room);
  }

  /** Every turn gets a fresh full timer; between rounds there's a short break. */
  private refreshDeadline(room: RoomRecord) {
    const s = room.state;
    if (room.status !== "playing" || !s) {
      room.deadline = null;
      return;
    }
    const now = Date.now();
    if (s.phase === "roundOver") room.deadline = now + this.timing.roundBreak;
    else {
      const w = waitingOn(s);
      // A dropped player's turn waits for them; their held seat has its own timer.
      room.deadline = w !== null && !room.seats[w]?.awaySince ? now + this.timing.turn : null;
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
    for (let i = 0; i < SEATS; i++) {
      const s = room.seats[i];
      if (!s?.awaySince || now < s.awaySince + t.hold) continue;
      if (room.status === "lobby") {
        if (await this.removeFromLobby(room, i)) return;
      } else if (room.status === "playing") {
        this.endEarly(room, `${s.name} left the game`);
      }
    }
    if (room.status === "playing" && room.state && room.deadline && now >= room.deadline) {
      const s = room.state;
      if (s.phase === "roundOver") {
        let next = s;
        for (let i = 0; i < SEATS; i++) if (!next.ready[i] && next.phase === "roundOver") next = apply(next, i, { type: "ready" }, secureRandom);
        room.state = next;
      } else {
        const w = waitingOn(s);
        if (w !== null && !room.seats[w]?.awaySince) room.state = apply(s, w, timeoutAction(s, w), secureRandom);
      }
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
      state: room.state ? viewFor(room.state, seat) : null,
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

/** Only well-formed moves get as far as the rules. */
function parseAction(a: unknown): CallbreakAction | null {
  if (!a || typeof a !== "object") return null;
  const m = a as Record<string, unknown>;
  if (m.type === "bid" && Number.isInteger(m.tricks)) return { type: "bid", tricks: m.tricks as number };
  if (m.type === "play" && isCard(m.card)) return { type: "play", card: m.card };
  if (m.type === "ready") return { type: "ready" };
  return null;
}
