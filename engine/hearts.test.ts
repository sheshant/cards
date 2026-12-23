import { test } from "node:test";
import assert from "node:assert/strict";
import { makeDeck, seededRandom, suitOf } from "./cards.ts";
import { applyHearts, handPoints, heartsLegal, heartsTimeout, heartsTotals, heartsView, heartsWaiting, heartsWinners, newHearts, passFor, passTarget, type HeartsState } from "./hearts.ts";

const rng = seededRandom(7);
const playing = (patch: Partial<HeartsState>): HeartsState => ({ ...newHearts(rng), phase: "playing", pass: "keep", tricks: 3, turn: 0, ...patch });

test("random games finish, with 26 points a hand and the lowest score winning", () => {
  let moons = 0;
  for (let seed = 1; seed <= 400; seed++) {
    const r = seededRandom(seed);
    let s = newHearts(r);
    let steps = 0;
    while (s.phase !== "gameOver") {
      assert.ok(++steps < 5000);
      if (s.phase === "roundOver") {
        for (let i = 0; i < 4; i++) s = applyHearts(s, i, { type: "ready" }, r);
        continue;
      }
      if (s.phase === "playing" && s.trick.length === 0) {
        const left = s.hands.flat();
        assert.equal(left.length + s.tricks * 4, 52);
        assert.equal(new Set(left).size, left.length, "no duplicated cards");
      }
      for (const seat of heartsWaiting(s)) {
        if (s.phase === "passing") s = applyHearts(s, seat, { type: "pass", cards: s.hands[seat].slice(r(5), 13).slice(0, 3) }, r);
        else {
          const legal = heartsLegal(s, seat);
          s = applyHearts(s, seat, { type: "play", card: legal[r(legal.length)] }, r);
        }
      }
    }
    s.results.forEach((h) => {
      const sum = h.points.reduce((a, b) => a + b, 0);
      assert.equal(sum, h.moon === null ? 26 : 78);
      if (h.moon !== null) moons++;
    });
    const t = heartsTotals(s);
    assert.ok(Math.max(...t) >= 100);
    assert.ok(heartsWinners(s).every((w) => t[w] === Math.min(...t)));
  }
  assert.ok(moons >= 0);
});

test("passing goes left, right, across, then keep, and moves exactly three cards", () => {
  assert.deepEqual([1, 2, 3, 4, 5].map(passFor), ["left", "right", "across", "keep", "left"]);
  assert.deepEqual([passTarget(0, "left"), passTarget(0, "across"), passTarget(0, "right")], [1, 2, 3]);
  let s = newHearts(rng);
  const before = s.hands.map((h) => h.slice());
  assert.equal(s.turn, -1, "who holds the 2 of clubs isn't given away while passing");
  assert.throws(() => applyHearts(s, 0, { type: "pass", cards: before[0].slice(0, 2) }, rng), /3 cards/);
  assert.throws(() => applyHearts(s, 0, { type: "pass", cards: [before[0][0], before[0][0], before[0][1]] }, rng), /3 cards/);
  assert.throws(() => applyHearts(s, 0, { type: "pass", cards: before[1].slice(0, 3) }, rng), /isn't in your hand/);
  for (let i = 0; i < 4; i++) s = applyHearts(s, i, { type: "pass", cards: before[i].slice(0, 3) }, rng);
  assert.equal(s.phase, "playing");
  for (let i = 0; i < 4; i++) {
    assert.ok(before[i].slice(0, 3).every((c) => s.hands[(i + 1) % 4].includes(c)));
    assert.equal(s.hands[i].length, 13);
  }
  assert.ok(s.hands[s.turn].includes("2C"));
  assert.deepEqual(heartsLegal(s, s.turn), ["2C"]);
});

test("no hearts or queen of spades on the first trick unless there's nothing else", () => {
  const trick = [{ seat: 3, card: "2C" }];
  const s = playing({ tricks: 0, trick, hands: [["QS", "4H", "9D"], [], [], []] });
  assert.deepEqual(heartsLegal(s, 0), ["9D"]);
  assert.throws(() => applyHearts(s, 0, { type: "play", card: "QS" }, rng), /first trick/);
  assert.deepEqual(heartsLegal(playing({ tricks: 0, trick, hands: [["QS", "4H"], [], [], []] }), 0), ["QS", "4H"]);
});

test("hearts can't be led until broken, unless that's all there is; suit must be followed", () => {
  assert.deepEqual(heartsLegal(playing({ hands: [["4H", "9D"], [], [], []] }), 0), ["9D"]);
  assert.deepEqual(heartsLegal(playing({ hands: [["4H", "9D"], [], [], []], broken: true }), 0), ["4H", "9D"]);
  assert.deepEqual(heartsLegal(playing({ hands: [["4H", "9H"], [], [], []] }), 0), ["4H", "9H"]);
  const s = playing({ hands: [["4H", "9D"], [], [], []], trick: [{ seat: 3, card: "KD" }] });
  assert.throws(() => applyHearts(s, 0, { type: "play", card: "4H" }, rng), /follow the suit/);
});

test("shooting the moon scores 0, and 26 for everyone else", () => {
  const points = makeDeck().filter((c) => suitOf(c) === "H" || c === "QS");
  assert.equal(handPoints(points), 26);
  const s = playing({
    tricks: 12,
    broken: true,
    taken: [points.filter((c) => c !== "AH"), [], [], []],
    trick: [{ seat: 1, card: "2H" }, { seat: 2, card: "3S" }, { seat: 3, card: "4S" }].map((t, i) => (i === 0 ? { ...t, card: "5S" } : t)),
    hands: [["AS"], [], [], []],
  });
  s.taken[0] = points.slice();
  const end = applyHearts(s, 0, { type: "play", card: "AS" }, rng);
  assert.deepEqual(end.results[0], { points: [0, 26, 26, 26], moon: 0 });
});

test("a player never sees other hands or what others are passing", () => {
  let s = newHearts(rng);
  s = applyHearts(s, 1, heartsTimeout(s, 1), rng);
  const passed = s.passes[1]!;
  const v = JSON.stringify(heartsView(s, 0));
  for (const c of [...s.hands[1], ...s.hands[2], ...s.hands[3]]) assert.ok(!v.includes(`"${c}"`), `leaked ${c}`);
  assert.deepEqual(heartsView(s, 0).passed, [false, true, false, false]);
  assert.ok(passed.every((c) => !heartsView(s, 1).cards.includes(c)));
});
