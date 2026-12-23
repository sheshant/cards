// Plays against the local game server (npm run server) with test sign-ins.
import { test } from "node:test";
import assert from "node:assert/strict";
import WebSocket from "ws";
import type { CallbreakView } from "../engine/callbreak.ts";
import type { HeartsView } from "../engine/hearts.ts";
import type { RoomView, ServerMessage } from "../engine/protocol.ts";
import { bestGroups, checkDeclaration, type RummyView } from "../engine/rummy.ts";
import type { TeenPattiView } from "../engine/teenpatti.ts";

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

  /** Callbreak's state, for the Callbreak tests. */
  get cb() {
    return this.room!.state as CallbreakView;
  }

  /** `v` is the app version; leaving it out acts like an app from before the newer games. */
  constructor(name: string, roomCode: string, create?: object, origin = ORIGIN, token = `dev:${name}`, v?: number) {
    this.name = name;
    this.ws = new WebSocket(`${BASE}/ws/${roomCode}`, { origin });
    this.ws.on("open", () => this.ws.send(JSON.stringify({ t: "hello", token, create, v })));
    this.ws.on("message", (data) => {
      const msg = JSON.parse(String(data)) as ServerMessage;
      if (msg.t === "room") this.room = msg.room;
      if (msg.t === "error") this.errors.push(msg);
      if (msg.t === "closed") this.closed = msg.message;
      this.waiters.splice(0).forEach((w) => w());
    });
    this.ws.on("close", (_code, reason) => {
      this.closed ??= String(reason) || "socket closed";
      this.waiters.splice(0).forEach((w) => w());
    });
    this.ws.on("unexpected-response", (_req, res) => {
      this.closed = `HTTP ${res.statusCode}`;
      this.waiters.splice(0).forEach((w) => w());
    });
    this.ws.on("error", () => {});
  }

  private sent: number[] = [];

  send(msg: object) {
    this.sent.push(Date.now());
    this.ws.send(JSON.stringify(msg));
  }

  /** The server cuts off anyone sending over 25 messages in 5 seconds, so fast test games wait. */
  async pace() {
    this.sent = this.sent.filter((t) => Date.now() - t < 5_200);
    if (this.sent.length >= 22) await new Promise((r) => setTimeout(r, this.sent[this.sent.length - 22] + 5_200 - Date.now()));
  }

  async until(check: (p: this) => unknown, what: string, ms = 10_000) {
    const end = Date.now() + ms;
    while (!check(this)) {
      if (Date.now() > end) throw new Error(`${this.name}: timed out waiting for ${what}${this.closed ? ` (closed: ${this.closed})` : ""}`);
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
  const all = [host];
  // One at a time, so everyone's seat is known.
  for (const name of ["Arjun", "Meera", "Kabir"]) {
    const p = new Player(name, c);
    await p.until((q) => q.room, "joined");
    all.push(p);
  }
  await host.until((p) => p.room!.players.every(Boolean), "four seated");
  return { c, host, all };
}

/** Each player acts from their own view only, as a real client would. */
async function playToEnd(all: Player[]) {
  for (let step = 0; step < 400; step++) {
    const r = all[0].room!;
    if (r.status === "ended") return;
    const s = r.state as CallbreakView;
    const actor = all.find((p) => p.room!.seat === s.turn)!;
    const mine = actor.cb;
    // Nobody ever receives anyone else's cards.
    for (const p of all) {
      assert.ok(!("hands" in p.cb), "full hands never sent");
      assert.equal(p.cb.hand.length, p.cb.handCounts[p.room!.seat]);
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
    if (mode === "bid") assert.equal(host.cb.phase, "bidding");
    else assert.equal(host.cb.phase, "playing");
    // Every player sees the same trump and 13 cards of their own.
    for (const p of all) {
      await p.until((q) => q.room!.state, "state");
      assert.equal(p.cb.hand.length, 13);
      assert.equal(p.cb.trump, host.cb.trump);
    }
    await playToEnd(all);
    const end = host.room!;
    assert.equal(end.state!.phase, "gameOver");
    assert.equal((end.state as CallbreakView).results.length, 1);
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
  const s = host.cb;
  const waiting = all.find((p) => p.room!.seat !== s.turn)!;
  const errorsBefore = (p: Player) => p.errors.length;
  // This may be the guest who was already refused once, so wait for a new error.
  const earlier = errorsBefore(waiting);
  waiting.send({ t: "move", action: { type: "play", card: waiting.cb.hand[0] } });
  await waiting.until((p) => p.errors.length > earlier, "out-of-turn refusal");
  assert.match(waiting.errors.at(-1)!.message, /Wait for your turn/);
  // Lead a card, then try to break suit while holding the suit led.
  const leader = all.find((p) => p.room!.seat === s.turn)!;
  const lead = leader.cb.hand[0];
  leader.send({ t: "move", action: { type: "play", card: lead } });
  await host.until((p) => p.cb.trick.length === 1, "lead");
  const nextP = all.find((p) => p.room!.seat === host.cb.turn)!;
  await nextP.until((p) => p.cb.trick.length === 1, "lead seen");
  const base = errorsBefore(nextP);
  const ns = nextP.cb;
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
  const hand = kabir.cb.hand.slice();
  kabir.close();
  await host.until((p) => p.room!.players[kabir.room!.seat]?.connected === false, "Kabir shown as away");
  assert.ok(host.room!.players[kabir.room!.seat]!.holdUntil! > Date.now());
  const back = new Player("Kabir", c);
  await back.until((p) => p.room?.state, "rejoined");
  assert.deepEqual(back.cb.hand.slice().sort(), hand.slice().sort(), "same cards back");
  await host.until((p) => p.room!.players.every((x) => x!.connected), "Kabir shown as back");
  // Nobody moves: after the quick 5-second turn timer, the server plays for the idle player.
  const turn = host.cb.turn;
  await host.until((p) => p.cb.turn !== turn, "timeout move", 9_000);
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

// ---------- Hearts, Teen Patti and Rummy ----------
const NAMES = ["Priya", "Arjun", "Meera", "Kabir", "Rohan", "Zoya", "Dev"];
const join = (name: string, c: string, create?: object) => new Player(name, c, create, ORIGIN, `dev:${name}`, 2);

async function seat(game: string, mode: string, n: number, quick = true) {
  const c = code();
  const host = join(NAMES[0], c, { game, mode, quick });
  await host.until((p) => p.room, "room created");
  const all = [host];
  for (const name of NAMES.slice(1, n)) {
    const p = join(name, c);
    await p.until((q) => q.room, "joined");
    all.push(p);
  }
  await host.until((p) => p.room!.players.filter(Boolean).length === n, "everyone seated");
  return { c, host, all };
}

/** Sends one move and waits until every player has seen it. */
async function act(all: Player[], actor: Player, action: object) {
  await actor.pace();
  const rev = all[0].room!.rev;
  const errors = actor.errors.length;
  actor.send({ t: "move", action });
  await Promise.all(all.map((p) => p.until((q) => q.room!.rev > rev || actor.errors.length > errors, "everyone to see the move")));
  assert.deepEqual(actor.errors.slice(errors), []);
}

/** No player's messages may contain a card that only someone else can see. */
function noLeaks(all: Player[], held: (p: Player) => string[]) {
  for (const p of all) for (const q of all) if (p !== q) for (const c of held(q)) assert.ok(!JSON.stringify(p.room).includes(`"${c}"`), `${p.name} was sent ${q.name}'s ${c}`);
}

test("Hearts: four players pass, play a whole hand and see the result", async () => {
  const { host, all } = await seat("hearts", "full", 4);
  host.send({ t: "start" });
  for (const p of all) await p.until((q) => q.room!.state, "deal");
  const view = (p: Player) => p.room!.state as HeartsView;
  assert.equal(view(host).phase, "passing");
  noLeaks(all, (p) => view(p).cards);
  const deadline = host.room!.deadline;
  await act(all, all[2], { type: "pass", cards: view(all[2]).cards.slice(0, 3) });
  assert.equal(host.room!.deadline, deadline, "one player choosing doesn't restart the clock");
  assert.deepEqual(view(host).passed, [false, false, true, false]);
  for (const p of [all[0], all[1], all[3]]) await act(all, p, { type: "pass", cards: view(p).cards.slice(0, 3) });
  for (let i = 0; i < 52; i++) {
    const p = all.find((q) => view(q).legal.length)!;
    if (i % 4 === 0) noLeaks(all, (q) => view(q).cards);
    await act(all, p, { type: "play", card: view(p).legal[0] });
  }
  assert.equal(host.room!.status, "ended");
  assert.ok([26, 78].includes(view(host).results[0].points.reduce((a, b) => a + b, 0)));
  all.forEach((p) => p.close());
});

test("Teen Patti: any number from 2 to 6 can play, and blind cards stay on the server", async () => {
  for (const n of [2, 3, 6]) {
    const { host, all } = await seat("teenpatti", "h10", n);
    host.send({ t: "start" });
    for (const p of all) await p.until((q) => q.room!.state, "deal");
    const view = (p: Player) => p.room!.state as TeenPattiView;
    assert.equal(host.room!.players.length, n, "empty chairs are gone");
    assert.ok(all.every((p) => view(p).cards === null), "nobody has cards until they look");
    const looker = all[n - 1];
    const deadline = host.room!.deadline;
    await act(all, looker, { type: "see" });
    assert.equal(view(looker).cards!.length, 3);
    assert.equal(host.room!.deadline, deadline, "looking doesn't restart the clock");
    noLeaks(all, (p) => view(p).cards ?? []);
    for (let step = 0; host.room!.status === "playing"; step++) {
      assert.ok(step < 200);
      const s = view(host);
      if (s.phase === "roundOver") {
        for (const p of all) if (view(p).phase === "roundOver" && !view(p).ready[p.room!.seat]) await act(all, p, { type: "ready" });
        continue;
      }
      const p = all.find((q) => q.room!.seat === s.turn)!;
      const left = s.status.filter((x) => x === "blind" || x === "seen").length;
      await act(all, p, { type: left === 2 ? "show" : step % 3 === 2 ? "pack" : "chaal" });
    }
    assert.equal(view(host).chips.reduce((a, b) => a + b, 0), n * 1000);
    for (const p of all) p.send({ t: "rematch" });
    await host.until((p) => p.room!.status === "playing", "rematch");
    all.forEach((p) => p.close());
  }
});

test("Rummy: players draw, discard and declare, and see only their own cards", async () => {
  for (const n of [2, 4]) {
    // Full 60-second turns: pacing a long game could outlast the quick 5-second ones.
    const { host, all } = await seat("rummy", "d1", n, false);
    host.send({ t: "start" });
    for (const p of all) await p.until((q) => q.room!.state, "deal");
    const view = (p: Player) => p.room!.state as RummyView;
    let turns = 0;
    while (host.room!.status === "playing") {
      assert.ok(++turns < 900, "someone declares");
      const p = all.find((q) => q.room!.seat === view(host).turn)!;
      // Cards taken from the pile were seen by everyone, so only check until that happens.
      if (turns < 3) noLeaks(all, (q) => view(q).cards.filter((c) => c !== view(host).last?.card));
      const deadline = host.room!.deadline;
      // Take the discard if it helps, as a person would.
      const before = view(p);
      const helps = before.pileTop && bestGroups([...before.cards, before.pileTop], before.wild).rest.length < bestGroups(before.cards, before.wild).rest.length;
      await act(all, p, { type: "draw", from: helps ? "pile" : "stock" });
      assert.equal(host.room!.deadline, deadline, "drawing doesn't restart the clock");
      const v = view(p);
      const b = bestGroups(v.cards, v.wild);
      if (b.rest.length === 1 && checkDeclaration(b.groups, v.wild) === null) await act(all, p, { type: "declare", card: b.rest[0], groups: b.groups });
      else {
        const loose = [...b.rest, ...v.cards].filter((c) => c !== v.drawn!.card || v.drawn!.from === "stock");
        await act(all, p, { type: "discard", card: loose[0] });
      }
    }
    const r = view(host).results[0];
    assert.equal(r.how, "declared");
    assert.equal(r.points[r.winner], 0);
    all.forEach((p) => p.close());
  }
});

test("too few players can't start, a seventh is turned away, and bad moves are refused", async () => {
  const solo = await seat("rummy", "d1", 1);
  solo.host.send({ t: "start" });
  await solo.host.until((p) => p.errors.length, "refusal");
  assert.match(solo.host.errors[0].message, /needs 2 players/);
  solo.host.close();
  const { c, host, all } = await seat("teenpatti", "h10", 6);
  const extra = join("Dev", c);
  await extra.until((p) => p.closed, "refusal");
  assert.equal(extra.errors[0].code, "full");
  host.send({ t: "mode", mode: "bid" });
  await host.until((p) => p.errors.length === 1, "another game's mode refused");
  host.send({ t: "start" });
  await host.until((p) => p.room!.state, "start");
  for (const bad of [{ type: "play", card: "AS" }, { type: "__proto__" }, null, 7]) host.send({ t: "move", action: bad });
  await host.until((p) => p.errors.length === 5, "bad moves refused");
  all.forEach((p) => p.close());
});

test("an app from before these games is told to update, but can still play Callbreak", async () => {
  const { c, all } = await seat("hearts", "full", 1);
  const old = new Player("Kabir", c);
  await old.until((p) => p.closed, "refusal");
  assert.equal(old.errors[0].code, "not-found");
  assert.match(old.errors[0].message, /playing Hearts.*latest version/);
  all.forEach((p) => p.close());
});

test("Hearts carries on when idle players run out of time, and waits for one who dropped out", async () => {
  const { c, host, all } = await seat("hearts", "full", 4);
  host.send({ t: "start" });
  await host.until((p) => p.room!.state, "deal");
  await all[1].until((p) => p.room!.state, "deal");
  const before = (all[1].room!.state as HeartsView).cards.slice().sort();
  all[1].close();
  await host.until((p) => p.room!.players[1]!.connected === false, "Arjun away");
  await host.until((p) => (p.room!.state as HeartsView).passed.filter(Boolean).length === 3, "timeouts for the others", 9_000);
  const back = join("Arjun", c);
  await back.until((p) => p.room, "rejoined");
  assert.deepEqual((back.room!.state as HeartsView).cards.slice().sort(), before, "same cards back");
  assert.ok(back.room!.deadline, "their own clock starts");
  back.send({ t: "move", action: { type: "pass", cards: before.slice(0, 3) } });
  await host.until((p) => (p.room!.state as HeartsView).phase === "playing", "play starts");
  [host, all[2], all[3], back].forEach((p) => p.close());
});

test("a host who reconnects with their first request gets their own table back; anyone else is refused", async () => {
  const { c, host } = await table();
  host.close();
  const back = new Player("Priya", c, { game: "callbreak", mode: "nobid", quick: true });
  await back.until((p) => p.room, "back at the table");
  assert.equal(back.room!.players.filter(Boolean).length, 4);
  const other = new Player("Rohan", c, { game: "callbreak", mode: "nobid", quick: true });
  await other.until((p) => p.closed, "refusal");
  assert.equal(other.errors[0].code, "taken");
  back.close();
});

// ---------- Callbreak without bidding: look at your cards first ----------
async function lookTable(versions: (number | undefined)[]) {
  const c = code();
  const sit = (i: number, create?: object) => new Player(NAMES[i], c, create, ORIGIN, `dev:${NAMES[i]}`, versions[i]);
  const all = [sit(0, { game: "callbreak", mode: "nobid", quick: true })];
  await all[0].until((p) => p.room, "room created");
  for (let i = 1; i < 4; i++) {
    all.push(sit(i));
    await all[i].until((q) => q.room, "joined");
  }
  await all[0].until((p) => p.room!.players.every(Boolean), "four seated");
  all[0].send({ t: "start" });
  for (const p of all) await p.until((q) => q.room!.state, "deal");
  return { c, all };
}

test("play waits, with no time limit, until all four players are ready", async () => {
  const { all } = await lookTable([3, 3, 3, 3]);
  const [host] = all;
  assert.equal(host.cb.phase, "looking");
  assert.equal(host.room!.deadline, null, "no clock while looking");
  for (const p of all) assert.equal(p.cb.hand.length, 13);
  noLeaks(all, (p) => p.cb.hand);
  const first = all.find((p) => p.room!.seat === host.cb.turn)!;
  first.send({ t: "move", action: { type: "play", card: first.cb.hand[0] } });
  await first.until((p) => p.errors.length, "early card refused");
  assert.match(first.errors[0].message, /isn't time to play/);
  for (const p of all.slice(0, 3)) await act(all, p, { type: "ready" });
  // Longer than the quick 5-second turn: the last player isn't hurried or skipped.
  await new Promise((r) => setTimeout(r, 6_500));
  assert.equal(host.cb.phase, "looking");
  assert.deepEqual(host.cb.ready, [true, true, true, false]);
  await act(all, all[3], { type: "ready" });
  assert.equal(host.cb.phase, "playing");
  assert.ok(host.room!.deadline, "the first turn's clock starts");
  await playToEnd(all);
  all.forEach((p) => p.close());
});

test("players on an older app, with no Ready button, don't hold the table up", async () => {
  const { all } = await lookTable([3, 2, undefined, 3]);
  assert.deepEqual(all[0].cb.ready, [false, true, true, false]);
  await act(all, all[0], { type: "ready" });
  await act(all, all[3], { type: "ready" });
  assert.equal(all[0].cb.phase, "playing");
  all.forEach((p) => p.close());
});

test("a player who drops out while looking comes back to the same cards; if they don't, the game ends", async () => {
  const { c, all } = await lookTable([3, 3, 3, 3]);
  const [host] = all;
  for (const p of all.slice(0, 3)) await act(all, p, { type: "ready" });
  const hand = all[3].cb.hand.slice();
  all[3].close();
  await host.until((p) => !p.room!.players[3]!.connected, "away");
  assert.equal(host.cb.phase, "looking");
  const back = new Player(NAMES[3], c, undefined, ORIGIN, `dev:${NAMES[3]}`, 3);
  await back.until((p) => p.room?.state, "rejoined");
  assert.deepEqual(back.cb.hand, hand);
  assert.deepEqual(back.cb.ready, [true, true, true, false]);
  back.close();
  await host.until((p) => p.room!.status === "ended", "game ended", 15_000);
  assert.equal(host.room!.endReason, "Kabir left the game");
  all.slice(0, 3).forEach((p) => p.close());
});
