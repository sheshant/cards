// Plays against the local game server (npm run server) with test sign-ins.
import { test } from "node:test";
import assert from "node:assert/strict";
import WebSocket from "ws";
import type { RoomView, ServerMessage } from "../engine/protocol.ts";

const BASE = process.env.SERVER ?? "ws://127.0.0.1:8787";
const ORIGIN = "http://localhost:3000";
const code = () => String(100000 + Math.floor(Math.random() * 900000));

class Player {
  ws: WebSocket;
  room: RoomView | null = null;
  errors: { code: string; message: string }[] = [];
  closed: string | null = null;
  private waiters: (() => void)[] = [];

  name: string;

  constructor(name: string, roomCode: string, create?: object, origin = ORIGIN, token = `dev:${name}`) {
    this.name = name;
    this.ws = new WebSocket(`${BASE}/ws/${roomCode}`, { origin });
    this.ws.on("open", () => this.ws.send(JSON.stringify({ t: "hello", token, create })));
    this.ws.on("message", (data) => {
      const msg = JSON.parse(String(data)) as ServerMessage;
      if (msg.t === "room") this.room = msg.room;
      if (msg.t === "error") this.errors.push(msg);
      if (msg.t === "closed") this.closed = msg.message;
      this.waiters.splice(0).forEach((w) => w());
    });
    this.ws.on("close", () => {
      this.closed ??= "socket closed";
      this.waiters.splice(0).forEach((w) => w());
    });
    this.ws.on("unexpected-response", (_req, res) => {
      this.closed = `HTTP ${res.statusCode}`;
      this.waiters.splice(0).forEach((w) => w());
    });
    this.ws.on("error", () => {});
  }

  send(msg: object) {
    this.ws.send(JSON.stringify(msg));
  }

  async until(check: (p: this) => unknown, what: string, ms = 10_000) {
    const end = Date.now() + ms;
    while (!check(this)) {
      if (Date.now() > end) throw new Error(`${this.name}: timed out waiting for ${what}`);
      await new Promise<void>((r) => {
        this.waiters.push(r);
        setTimeout(r, 200);
      });
    }
  }

  close() {
    this.ws.close();
  }
}

async function table(mode: "bid" | "nobid" = "nobid") {
  const c = code();
  const host = new Player("Priya", c, { game: "callbreak", mode, quick: true });
  await host.until((p) => p.room, "room created");
  const others = ["Arjun", "Meera", "Kabir"].map((n) => new Player(n, c));
  for (const p of others) await p.until((q) => q.room, "joined");
  const all = [host, ...others];
  await host.until((p) => p.room!.players.every(Boolean), "four seated");
  return { c, host, all };
}

/** Each player acts from their own view only, as a real client would. */
async function playToEnd(all: Player[]) {
  for (let step = 0; step < 400; step++) {
    const r = all[0].room!;
    if (r.status === "ended") return;
    const s = r.state!;
    const actor = all.find((p) => p.room!.seat === s.turn)!;
    const mine = actor.room!.state!;
    // Nobody ever receives anyone else's cards.
    for (const p of all) {
      assert.ok(!("hands" in p.room!.state!), "full hands never sent");
      assert.equal(p.room!.state!.hand.length, p.room!.state!.handCounts[p.room!.seat]);
    }
    const rev = r.rev;
    if (mine.phase === "bidding") actor.send({ t: "move", action: { type: "bid", tricks: 3 } });
    else if (mine.phase === "playing") actor.send({ t: "move", action: { type: "play", card: mine.legal[0] } });
    await Promise.all(all.map((p) => p.until((q) => q.room!.rev > rev, "everyone to see the move")));
  }
  throw new Error("game didn't finish");
}

test("four players play a full game in both modes, then all agree to a rematch", async () => {
  for (const mode of ["bid", "nobid"] as const) {
    const { host, all } = await table(mode);
    assert.equal(host.room!.status, "lobby");
    host.send({ t: "start" });
    await host.until((p) => p.room!.status === "playing", "game start");
    if (mode === "bid") assert.equal(host.room!.state!.phase, "bidding");
    else assert.equal(host.room!.state!.phase, "playing");
    // Every player sees the same trump and 13 cards of their own.
    for (const p of all) {
      await p.until((q) => q.room!.state, "state");
      assert.equal(p.room!.state!.hand.length, 13);
      assert.equal(p.room!.state!.trump, host.room!.state!.trump);
    }
    await playToEnd(all);
    const end = host.room!;
    assert.equal(end.state!.phase, "gameOver");
    assert.equal(end.state!.results.length, 1);
    assert.equal(end.endReason, null);
    for (const p of all) p.send({ t: "rematch" });
    await host.until((p) => p.room!.status === "playing", "rematch start");
    all.forEach((p) => p.close());
  }
});

test("a fifth player is turned away, and so is a wrong code", async () => {
  const { c, all } = await table();
  const fifth = new Player("Rohan", c);
  await fifth.until((p) => p.closed, "rejection");
  assert.equal(fifth.errors[0]?.code, "full");
  const lost = new Player("Rohan", code());
  await lost.until((p) => p.closed, "rejection");
  assert.equal(lost.errors[0]?.code, "not-found");
  all.forEach((p) => p.close());
});

test("moves out of turn, illegal cards and non-host starts are refused", async () => {
  const { host, all } = await table("nobid");
  const guest = all[1];
  guest.send({ t: "start" });
  await guest.until((p) => p.errors.length, "start refused");
  assert.match(guest.errors[0].message, /Only the host/);
  host.send({ t: "start" });
  await host.until((p) => p.room!.status === "playing", "start");
  for (const p of all) await p.until((q) => q.room!.state, "state");
  const s = host.room!.state!;
  const waiting = all.find((p) => p.room!.seat !== s.turn)!;
  const errorsBefore = (p: Player) => p.errors.length;
  waiting.send({ t: "move", action: { type: "play", card: waiting.room!.state!.hand[0] } });
  await waiting.until((p) => p.errors.length, "out-of-turn refusal");
  assert.match(waiting.errors.at(-1)!.message, /Wait for your turn/);
  // Lead a card, then try to break suit while holding the suit led.
  const leader = all.find((p) => p.room!.seat === s.turn)!;
  const lead = leader.room!.state!.hand[0];
  leader.send({ t: "move", action: { type: "play", card: lead } });
  await host.until((p) => p.room!.state!.trick.length === 1, "lead");
  const nextP = all.find((p) => p.room!.seat === host.room!.state!.turn)!;
  await nextP.until((p) => p.room!.state!.trick.length === 1, "lead seen");
  const base = errorsBefore(nextP);
  const ns = nextP.room!.state!;
  const offSuit = ns.hand.find((c) => !ns.legal.includes(c));
  if (offSuit) {
    nextP.send({ t: "move", action: { type: "play", card: offSuit } });
    await nextP.until((p) => p.errors.length > base, "illegal refusal");
    assert.match(nextP.errors.at(-1)!.message, /follow the suit|must play a trump/);
  }
  // A card that isn't in the hand at all, and garbage.
  nextP.send({ t: "move", action: { type: "play", card: "ZZ" } });
  nextP.send({ t: "move", action: { type: "play", card: lead } });
  await nextP.until((p) => p.errors.length >= base + (offSuit ? 3 : 2), "refusals");
  all.forEach((p) => p.close());
});

test("a dropped player keeps their seat and cards, and the turn timer plays for an idle player", async () => {
  const { c, host, all } = await table("nobid");
  host.send({ t: "start" });
  await host.until((p) => p.room!.status === "playing", "start");
  const kabir = all[3];
  await kabir.until((p) => p.room!.state, "state");
  const hand = kabir.room!.state!.hand.slice();
  kabir.close();
  await host.until((p) => p.room!.players[kabir.room!.seat]?.connected === false, "Kabir shown as away");
  assert.ok(host.room!.players[kabir.room!.seat]!.holdUntil! > Date.now());
  const back = new Player("Kabir", c);
  await back.until((p) => p.room?.state, "rejoined");
  assert.deepEqual(back.room!.state!.hand.slice().sort(), hand.slice().sort(), "same cards back");
  await host.until((p) => p.room!.players.every((x) => x!.connected), "Kabir shown as back");
  // Nobody moves: after the quick 5-second turn timer, the server plays for the idle player.
  const turn = host.room!.state!.turn;
  await host.until((p) => p.room!.state!.turn !== turn, "timeout move", 9_000);
  all.slice(0, 3).forEach((p) => p.close());
  back.close();
});

test("if a dropped player doesn't come back in time, the game ends for everyone", async () => {
  const { host, all } = await table("nobid");
  host.send({ t: "start" });
  await host.until((p) => p.room!.status === "playing", "start");
  all[2].close();
  await host.until((p) => p.room!.status === "ended", "game ended", 15_000);
  assert.equal(host.room!.endReason, "Meera left the game");
  host.send({ t: "rematch" });
  await host.until((p) => p.errors.length, "rematch refused");
  all.forEach((p) => p.close());
});

test("leaving the lobby passes the host role on; leaving a game ends it", async () => {
  const { host, all } = await table();
  host.send({ t: "leave" });
  await all[1].until((p) => p.room!.hostUid !== host.room!.you && p.room!.players[0] === null, "new host");
  assert.equal(all[1].room!.hostUid, all[1].room!.you);
  all.forEach((p) => p.close());

  const t2 = await table();
  t2.host.send({ t: "start" });
  await t2.host.until((p) => p.room!.status === "playing", "start");
  t2.all[1].send({ t: "leave" });
  await t2.host.until((p) => p.room!.status === "ended", "ended");
  assert.equal(t2.host.room!.endReason, "Arjun left the game");
  t2.all.forEach((p) => p.close());
});

test("connections from other websites and bad sign-ins are refused", async () => {
  const evil = new Player("Eve", code(), { game: "callbreak", mode: "bid" }, "https://evil.example");
  await evil.until((p) => p.closed, "refusal");
  assert.equal(evil.closed, "HTTP 403");
  const forged = new Player("Eve", code(), { game: "callbreak", mode: "bid" }, ORIGIN, "not-a-real-token");
  await forged.until((p) => p.closed, "refusal");
  assert.equal(forged.errors[0]?.code, "auth");
});
