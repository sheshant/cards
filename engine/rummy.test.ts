import { test } from "node:test";
import assert from "node:assert/strict";
import { rankOf, seededRandom, shuffle, type Card } from "./cards.ts";
import { applyRummy, arrange, bestGroups, cardPoints, checkDeclaration, face, groupKind, isJoker, isPrinted, newRummy, rummyDeck, rummyTimeout, rummyTotals, rummyView, rummyWinners, type RummyState } from "./rummy.ts";

const c = (t: string) => (t ? t.split(" ") : []);
const NONE = 99; // no wild rank

test("sequences, sets and jokers are recognised", () => {
  const kind = (t: string, wild = NONE) => groupKind(c(t), wild);
  assert.equal(kind("4H 5H 6H"), "pure");
  assert.equal(kind("6H 4H 5H"), "pure");
  assert.equal(kind("AS 2S 3S"), "pure");
  assert.equal(kind("QS KS AS"), "pure");
  assert.equal(kind("KS AS 2S"), null, "no wrapping round the ace");
  assert.equal(kind("4H 5H 6D"), null);
  assert.equal(kind("4H 4H* 5H"), null);
  assert.equal(kind("4H 5H"), null);
  assert.equal(kind("4H JK1 6H"), "sequence");
  assert.equal(kind("4H JK1 7H"), null);
  assert.equal(kind("4H JK1 JK2 7H"), "sequence");
  assert.equal(kind("QS KS 2S", 2), "sequence", "a wild 2 stands in for the ace");
  assert.equal(kind("AS 2S 3S", 2), "pure", "a wild card can also be itself");
  assert.equal(kind("8S 8D 8C"), "set");
  assert.equal(kind("8S 8D 8C 8H"), "set");
  assert.equal(kind("8S 8D 8S*"), null, "suits must differ");
  assert.equal(kind("8S 8D JK1"), "set");
  assert.equal(kind("8S 8D 8C 8H JK1"), null, "at most four in a set");
  assert.equal(kind("JK1 JK2 5H"), "sequence");
});

test("a declaration needs two sequences, one of them pure, and every card grouped", () => {
  const ok = [c("4H 5H 6H"), c("9C 10C JK1"), c("8S 8D 8C 8H"), c("KS KD KC")];
  assert.equal(checkDeclaration(ok, NONE), null);
  assert.match(checkDeclaration([c("4H 5H JK1"), c("9C 10C JC JK2"), c("8S 8D 8C")], NONE)!, /pure sequence/);
  assert.match(checkDeclaration([c("4H 5H 6H"), c("8S 8D 8C")], NONE)!, /second sequence/);
  assert.match(checkDeclaration([c("4H 5H 6H"), c("9C 10C JC"), c("2S")], NONE)!, /Every card/);
});

test("sequences are laid out in order with jokers in the gaps", () => {
  assert.deepEqual(arrange(c("7H JK1 5H"), NONE), c("5H JK1 7H"));
  assert.deepEqual(arrange(c("KS AS JK1 QS"), NONE), c("JK1 QS KS AS"));
  assert.deepEqual(arrange(c("3S AS 2S"), NONE), c("AS 2S 3S"));
});

test("leftover points: capped at 80, and everything counts without two sequences", () => {
  assert.equal(bestGroups(c("4H 5H 6H 9C 10C JC KS QD 2C 7D 7S 8H 3D"), NONE).points, 10 + 10 + 2 + 7 + 7 + 8 + 3);
  assert.equal(bestGroups(c("4H 5H 6H KS QD JC 10C 9S 9D 8H 7S 6C 5D"), NONE).points, 80);
  assert.equal(bestGroups(c("4H 5H 6H 9C 10C JK1 8S 8D 8C KS KD KC KH"), NONE).points, 0);
});

/** Slow but obviously correct: try every way of splitting the cards into groups. */
function bruteForce(cards: Card[], wild: number): number {
  let best = Infinity;
  const all = cards.reduce((a, x) => a + cardPoints(x, wild), 0);
  const subsets: { bits: number; kind: string }[] = [];
  for (let bits = 1; bits < 1 << cards.length; bits++) {
    const g = cards.filter((_, i) => bits & (1 << i));
    const k = groupKind(g, wild);
    if (k) subsets.push({ bits, kind: k });
  }
  const walk = (used: number, from: number, pure: number, seqs: number) => {
    if (pure && seqs >= 2) best = Math.min(best, cards.reduce((a, x, i) => a + (used & (1 << i) ? 0 : cardPoints(x, wild)), 0));
    for (let i = from; i < subsets.length; i++) {
      const s = subsets[i];
      if (!(s.bits & used)) walk(used | s.bits, i + 1, pure + +(s.kind === "pure"), seqs + +(s.kind !== "set"));
    }
  };
  walk(0, 0, 0, 0);
  return Math.min(80, best === Infinity ? all : best);
}

test("the best grouping matches a brute-force search", () => {
  const r = seededRandom(11);
  let grouped = 0;
  for (let t = 0; t < 1500; t++) {
    const wild = 2 + r(13);
    // Few suits and ranks, so groups are common; 10 cards keeps the brute force quick.
    const pool = rummyDeck(3).filter((x) => isPrinted(x) || ("SH".includes(face(x).slice(-1)) && rankOf(face(x)) <= 8) || rankOf(face(x)) === wild);
    const hand = shuffle(pool, r).slice(0, 10);
    const b = bestGroups(hand, wild);
    assert.equal(b.points, bruteForce(hand, wild), `${hand.join(" ")} wild ${wild}`);
    assert.deepEqual([...b.groups.flat(), ...b.rest].sort(), hand.slice().sort(), "uses each card once");
    for (const g of b.groups) assert.ok(groupKind(g, wild), `${g.join(" ")} wild ${wild}`);
    if (b.points < 80 && checkDeclaration(b.groups, wild) === null) grouped++;
  }
  assert.ok(grouped > 300, `only ${grouped} hands had two sequences`);
});

test("grouping 14 cards is quick, even with many jokers", () => {
  const r = seededRandom(5);
  let worst = 0;
  for (let t = 0; t < 400; t++) {
    const wild = 2 + r(13);
    const deck = shuffle(rummyDeck(6), r);
    const extra = t % 4 === 0 ? deck.filter((x) => isJoker(x, wild)).slice(0, 6) : [];
    const hand = [...extra, ...deck.filter((x) => !extra.includes(x))].slice(0, 14);
    const t0 = performance.now();
    bestGroups(hand, wild);
    worst = Math.max(worst, performance.now() - t0);
  }
  console.log(`    slowest grouping: ${worst.toFixed(1)} ms`);
  assert.ok(worst < 400);
});

test("random games finish with every card accounted for", () => {
  let declared = 0;
  for (let seed = 1; seed <= 250; seed++) {
    const r = seededRandom(seed);
    const n = 2 + r(5);
    let s = newRummy(n, 3, r);
    const size = rummyDeck(n).length;
    let steps = 0;
    while (s.phase !== "gameOver") {
      assert.ok(++steps < 30_000);
      if (s.phase === "roundOver") {
        for (let i = 0; i < n; i++) s = applyRummy(s, i, { type: "ready" }, r);
        continue;
      }
      const every = [...s.hands.flat(), ...s.stock, ...s.pile, s.wildCard];
      assert.equal(every.length, size);
      assert.equal(new Set(every).size, size, "no duplicated cards");
      const seat = s.turn;
      if (r(300) === 0) {
        s = applyRummy(s, seat, { type: "drop" }, r);
        continue;
      }
      s = applyRummy(s, seat, { type: "draw", from: r(3) === 0 ? "pile" : "stock" }, r);
      const b = bestGroups(s.hands[seat], s.wild);
      // Throw away the dearest loose card; declare when everything else is grouped.
      const loose = b.rest.filter((x) => !(s.drawn!.from === "pile" && s.drawn!.card === x));
      const out = loose.sort((x, y) => cardPoints(y, s.wild) - cardPoints(x, s.wild))[0] ?? s.hands[seat].find((x) => x !== s.drawn!.card)!;
      const groups = b.groups;
      if (b.rest.length === 1 && b.rest[0] === out && checkDeclaration(groups, s.wild) === null) {
        s = applyRummy(s, seat, { type: "declare", card: out, groups }, r);
        assert.equal(s.results.at(-1)!.winner, seat);
        assert.equal(s.results.at(-1)!.points[seat], 0);
        declared++;
      } else s = applyRummy(s, seat, { type: "discard", card: out }, r);
    }
    assert.equal(s.results.length, 3);
    s.results.forEach((x) => assert.ok(x.points.every((p) => p >= 0 && p <= 80)));
    assert.ok(rummyWinners(s).every((w) => rummyTotals(s)[w] === Math.min(...rummyTotals(s))));
  }
  assert.ok(declared > 400, `only ${declared} declared`);
});

const start = (n = 3) => newRummy(n, 1, seededRandom(9), 0);
const r9 = seededRandom(10);

test("dropping costs 20 before the first draw and 40 after; the last player in wins", () => {
  let s = start(3);
  s = applyRummy(s, 1, { type: "drop" }, r9);
  s = applyRummy(s, 2, { type: "draw", from: "stock" }, r9);
  assert.throws(() => applyRummy(s, 2, { type: "drop" }, r9), /before taking/);
  s = applyRummy(s, 2, { type: "discard", card: s.hands[2][0] }, r9);
  s = applyRummy(s, 0, { type: "draw", from: "stock" }, r9);
  s = applyRummy(s, 0, { type: "discard", card: s.hands[0][0] }, r9);
  assert.equal(s.turn, 2, "the player who dropped is skipped");
  s = applyRummy(s, 2, { type: "drop" }, r9);
  assert.equal(s.phase, "gameOver");
  assert.deepEqual(s.results[0].points, [0, 20, 40]);
  assert.deepEqual(s.results[0].hands, [null, null, null], "no hands are shown");
});

test("a wrong declaration costs 80 and the others play on", () => {
  let s = applyRummy(start(3), 1, { type: "draw", from: "stock" }, r9);
  const [out, ...rest] = s.hands[1];
  assert.throws(() => applyRummy(s, 1, { type: "declare", card: out, groups: [rest.slice(1)] }, r9), /don't match/);
  s = applyRummy(s, 1, { type: "declare", card: out, groups: [rest] }, r9);
  assert.equal(s.status[1], "wrong");
  assert.equal(s.phase, "playing");
  assert.equal(s.turn, 2);
  s = applyRummy(s, 2, { type: "drop" }, r9);
  assert.deepEqual(s.results[0].points, [0, 80, 20]);
});

test("a card taken from the pile can't go straight back", () => {
  const s = applyRummy(start(2), 1, { type: "draw", from: "pile" }, r9);
  assert.throws(() => applyRummy(s, 1, { type: "discard", card: s.drawn!.card }, r9), /can't put back/);
});

test("running out of time plays a safe turn, and twice in a row drops the player", () => {
  let s = start(3);
  const hand = s.hands[1].slice();
  s = rummyTimeout(s, 1, r9);
  assert.deepEqual(s.hands[1].slice().sort(), hand.sort(), "the drawn card is thrown away");
  s = rummyTimeout(rummyTimeout(s, 2, r9), 0, r9);
  s = rummyTimeout(s, 1, r9);
  assert.equal(s.status[1], "dropped");
});

test("a player never sees other hands, the closed deck or what someone drew from it", () => {
  const s: RummyState = applyRummy(start(3), 1, { type: "draw", from: "stock" }, r9);
  const seen = JSON.stringify(rummyView(s, 0));
  for (const x of [...s.hands[1], ...s.hands[2], ...s.stock]) assert.ok(!seen.includes(`"${x}"`), `leaked ${x}`);
  assert.equal(rummyView(s, 1).drawn!.card, s.drawn!.card);
});
