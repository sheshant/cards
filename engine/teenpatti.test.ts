import { test } from "node:test";
import assert from "node:assert/strict";
import { seededRandom } from "./cards.ts";
import { applyTeenPatti, chaalPrice, newTeenPatti, teenPattiView, tpCompare, tpIn, tpName, tpOptions, tpPot, tpWinners, type TeenPattiState } from "./teenpatti.ts";

const h = (t: string) => t.split(" ");
const rng = seededRandom(3);

test("hands rank in the right order", () => {
  const order = ["AS AH AD", "2S 2H 2D", "AH KH QH", "AH 2H 3H", "KH QH JH", "4D 3D 2D", "AS KH QD", "AS 2H 3D", "KS QH JD", "8D 9S 10C", "AD 9D 4D", "2D 8D JD", "AS AH 2C", "KH KS 7C", "KH KS 6C", "2H 2S 3C", "AS KC JD", "AS JC 7D", "5S 3C 2D"].map(h);
  for (let i = 0; i < order.length; i++) for (let j = i + 1; j < order.length; j++) assert.ok(tpCompare(order[i], order[j]) > 0, `${order[i]} should beat ${order[j]}`);
  assert.equal(tpCompare(h("AS KC JD"), h("AH KD JC")), 0);
  assert.equal(tpName(h("KH KS 7C")), "Pair of kings");
  assert.equal(tpName(h("8D 9S 10C")), "Sequence, 10 high");
  assert.equal(tpName(h("AH 2H 3H")), "Pure sequence, A-2-3");
  assert.equal(tpName(h("AS JC 7D")), "Ace high");
});

test("random games finish and never create or lose a chip", () => {
  for (let seed = 1; seed <= 2000; seed++) {
    const r = seededRandom(seed);
    const n = 2 + r(5);
    let s = newTeenPatti(n, 10, r);
    let steps = 0;
    while (s.phase !== "gameOver") {
      assert.ok(++steps < 20_000, "game ends");
      if (s.phase === "roundOver") {
        assert.equal(s.chips.reduce((a, b) => a + b, 0), n * 1000);
        assert.equal(s.result!.change.reduce((a, b) => a + b, 0), 0);
        for (let i = 0; i < n && s.phase === "roundOver"; i++) if (!s.ready[i]) s = applyTeenPatti(s, i, { type: "ready" }, r);
        continue;
      }
      assert.equal(s.chips.reduce((a, b) => a + b, 0) + tpPot(s), n * 1000);
      assert.ok(s.chips.every((c) => c >= 0));
      if (r(4) === 0) {
        const blind = tpIn(s).filter((i) => s.status[i] === "blind");
        if (blind.length) s = applyTeenPatti(s, blind[r(blind.length)], { type: "see" }, r);
      }
      const o = tpOptions(s, s.turn);
      const acts = [r(4) === 0 ? "pack" : null, o.canChaal ? "chaal" : null, o.canRaise ? "raise" : null, o.canShow || o.allIn ? "show" : null].filter((x) => x !== null) as ("pack" | "chaal")[];
      s = applyTeenPatti(s, s.turn, { type: acts[r(acts.length)] }, r);
    }
    assert.equal(s.chips.reduce((a, b) => a + b, 0), n * 1000);
    assert.ok(tpWinners(s).length >= 1);
  }
});

function table(cards: string[], patch: Partial<TeenPattiState> = {}): TeenPattiState {
  const s = newTeenPatti(cards.length, 10, rng, cards.length - 1);
  return { ...s, cards: cards.map(h), ...patch };
}

test("blind pays the stake, seen pays double, and a raise doubles the stake", () => {
  let s = table(["2S 5H 9D", "KH KS 7C", "3S 6H 9C"]);
  assert.equal(s.turn, 0);
  assert.equal(tpPot(s), 30);
  s = applyTeenPatti(s, 0, { type: "chaal" }, rng);
  assert.equal(s.paid[0], 20);
  s = applyTeenPatti(s, 1, { type: "see" }, rng);
  assert.equal(s.turn, 1, "looking doesn't use up the turn");
  s = applyTeenPatti(s, 1, { type: "raise" }, rng);
  assert.equal(s.stake, 20);
  assert.equal(s.paid[1], 50);
  assert.equal(chaalPrice(s, 2), 20);
  assert.equal(chaalPrice(s, 1), 40);
  assert.throws(() => applyTeenPatti(s, 0, { type: "chaal" }, rng), /Wait for your turn/);
  assert.throws(() => applyTeenPatti(s, 2, { type: "show" }, rng), /only two players/);
});

test("a show between two players: better hand wins, and an exact tie goes against the asker", () => {
  const win = applyTeenPatti(table(["KH KS 7C", "AS JC 7D"]), 0, { type: "show" }, rng);
  assert.deepEqual(win.result!.winners, [0]);
  assert.equal(win.chips[0], 1010);
  const tie = applyTeenPatti(table(["AS KC JD", "AH KD JC"]), 0, { type: "show" }, rng);
  assert.deepEqual(tie.result!.winners, [1]);
});

test("the last player in wins without showing any cards", () => {
  const s = applyTeenPatti(table(["2S 5H 9D", "KH KS 7C"]), 0, { type: "pack" }, rng);
  assert.deepEqual(s.result!.winners, [1]);
  assert.deepEqual(s.result!.shown, [null, null]);
  assert.ok(!JSON.stringify(teenPattiView(s, 0)).includes("KS"));
});

test("a player who can't afford the chaal goes all in and everyone shows", () => {
  const s = table(["AS AH AD", "KH KS 7C", "3S 6H 9C"], { chips: [15, 900, 900], stake: 40 });
  assert.deepEqual(tpOptions(s, 0), { canChaal: false, canRaise: false, canShow: false, allIn: true });
  assert.throws(() => applyTeenPatti(s, 0, { type: "chaal" }, rng), /enough chips/);
  const end = applyTeenPatti(s, 0, { type: "show" }, rng);
  assert.deepEqual(end.result!.winners, [0]);
  assert.equal(end.result!.pot, 45);
});

test("a blind player's own cards aren't sent to them, and nobody sees anyone else's", () => {
  let s = table(["2S 5H 9D", "KH KS 7C"]);
  assert.equal(teenPattiView(s, 0).cards, null);
  s = applyTeenPatti(s, 0, { type: "see" }, rng);
  assert.deepEqual(teenPattiView(s, 0).cards, h("2S 5H 9D"));
  for (const c of h("KH KS 7C")) assert.ok(!JSON.stringify(teenPattiView(s, 0)).includes(`"${c}"`));
});
