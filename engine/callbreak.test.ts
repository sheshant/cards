import { test } from "node:test";
import assert from "node:assert/strict";
import { makeDeck, seededRandom, suitOf, SUITS, type Card } from "./cards.ts";
import {
  apply,
  legalPlays,
  newGame,
  roundPoints,
  timeoutAction,
  totals,
  trickWinner,
  viewFor,
  winners,
  RuleError,
  type CallbreakState,
} from "./callbreak.ts";

const everyoneReady = (s: CallbreakState, rng: ReturnType<typeof seededRandom>) => [0, 1, 2, 3].reduce((x, seat) => apply(x, seat, { type: "ready" }, rng), s);

/** Plays a whole game with random legal moves, checking invariants after every move. */
function playOut(mode: "bid" | "nobid", seed: number) {
  const rng = seededRandom(seed);
  let s = newGame(mode, rng);
  const trumpsSeen = new Set<string>();
  let moves = 0;
  while (s.phase !== "gameOver") {
    trumpsSeen.add(s.trump);
    if (s.phase === "roundOver" || s.phase === "looking") {
      for (let seat = 0; seat < 4; seat++) s = apply(s, seat, { type: "ready" }, rng);
      continue;
    }
    // Invariant: the 52 cards are all accounted for (hands + current trick + tricks already won).
    const inHands = s.hands.flat().length + s.trick.length;
    const tricksDone = s.won.reduce((a, b) => a + b, 0);
    assert.equal(inHands + tricksDone * 4, 52);
    assert.equal(new Set([...s.hands.flat(), ...s.trick.map((p) => p.card)]).size, inHands, "no duplicated cards");

    const seat = s.turn;
    if (s.phase === "bidding") {
      s = apply(s, seat, { type: "bid", tricks: 1 + rng(13) }, rng);
    } else {
      const legal = legalPlays(s, seat);
      assert.ok(legal.length > 0);
      s = apply(s, seat, { type: "play", card: legal[rng(legal.length)] }, rng);
    }
    moves++;
  }
  return { s, moves, trumpsSeen };
}

test("a thousand random games finish with consistent scores", () => {
  for (let seed = 1; seed <= 500; seed++) {
    for (const mode of ["bid", "nobid"] as const) {
      const { s } = playOut(mode, seed);
      assert.equal(s.results.length, 5);
      for (const r of s.results) {
        assert.equal(r.won.reduce((a, b) => a + b, 0), 13, "13 tricks per round");
        r.points.forEach((p, i) => assert.equal(p, roundPoints(mode, r.bids[i], r.won[i])));
        if (mode === "nobid") assert.deepEqual(r.bids, [null, null, null, null]);
      }
      assert.ok(winners(s).length >= 1);
    }
  }
});

test("every deal gives every player at least one trump", () => {
  for (let seed = 1; seed <= 3000; seed++) {
    const s = newGame("bid", seededRandom(seed));
    for (const hand of s.hands) assert.ok(hand.some((c) => suitOf(c) === s.trump));
  }
});

test("the trump is spread across all four suits and changes between rounds", () => {
  const counts: Record<string, number> = { S: 0, H: 0, D: 0, C: 0 };
  let changed = 0;
  for (let seed = 1; seed <= 4000; seed++) {
    const rng = seededRandom(seed);
    let s = everyoneReady(newGame("nobid", rng), rng);
    counts[s.trump]++;
    const first = s.trump;
    // Finish round 1 quickly and look at round 2's trump.
    while (s.phase === "playing") s = apply(s, s.turn, timeoutAction(s, s.turn), rng);
    for (let seat = 0; seat < 4; seat++) s = apply(s, seat, { type: "ready" }, rng);
    if (s.trump !== first) changed++;
  }
  for (const suit of SUITS) assert.ok(counts[suit] > 850 && counts[suit] < 1150, `${suit} picked ${counts[suit]} of 4000 times`);
  // With a fresh random pick, about 3 in 4 rounds get a different trump.
  assert.ok(changed > 2700 && changed < 3300, `trump changed ${changed} of 4000 times`);
});

function stateWith(hands: Card[][], trick: { seat: number; card: Card }[], trump: "S" | "H" | "D" | "C", turn: number): CallbreakState {
  return {
    mode: "bid", rounds: 5, round: 1, dealer: 3, trump, redeals: 0, phase: "playing", hands, bids: [1, 1, 1, 1],
    won: [0, 0, 0, 0], trick, turn, lastTrick: null, results: [], ready: [false, false, false, false],
  };
}

test("you must follow the suit led when you can", () => {
  const s = stateWith([["2H"], ["AH", "3H", "KS", "5C"], ["4D"], ["6D"]], [{ seat: 0, card: "2H" }], "S", 1);
  assert.deepEqual(legalPlays(s, 1).sort(), ["3H", "AH"]);
  assert.throws(() => apply(s, 1, { type: "play", card: "KS" }, seededRandom(1)), /follow the suit/);
});

test("a void player holding a trump must trump, and may play a low one", () => {
  // Clubs are trumps; hearts were led and already trumped with the K♣. Seat 2 has no hearts.
  const s = stateWith([["2H"], ["KC"], ["3C", "AD", "9S"], ["6D"]], [{ seat: 0, card: "2H" }, { seat: 1, card: "KC" }], "C", 2);
  assert.deepEqual(legalPlays(s, 2), ["3C"], "only the trump is allowed, even though it can't win");
  assert.throws(() => apply(s, 2, { type: "play", card: "AD" }, seededRandom(1)), /must play a trump/);
  const after = apply(s, 2, { type: "play", card: "3C" }, seededRandom(1));
  assert.equal(after.turn, 3);
});

test("with no led suit and no trump, any card is allowed", () => {
  const s = stateWith([["2H"], ["AD", "9S"], ["4D"], ["6D"]], [{ seat: 0, card: "2H" }], "C", 1);
  assert.deepEqual(legalPlays(s, 1).sort(), ["9S", "AD"]);
});

test("the highest trump wins, otherwise the highest card of the suit led", () => {
  assert.equal(trickWinner([{ seat: 0, card: "4H" }, { seat: 1, card: "AH" }, { seat: 2, card: "6H" }, { seat: 3, card: "5C" }], "C"), 3);
  assert.equal(trickWinner([{ seat: 0, card: "4H" }, { seat: 1, card: "AH" }, { seat: 2, card: "AS" }, { seat: 3, card: "5D" }], "C"), 1);
  assert.equal(trickWinner([{ seat: 0, card: "4H" }, { seat: 1, card: "2C" }, { seat: 2, card: "KC" }, { seat: 3, card: "AH" }], "C"), 2);
});

test("scoring with and without bidding", () => {
  assert.equal(roundPoints("bid", 3, 5), 32, "call 3, win 5 = 3.2");
  assert.equal(roundPoints("bid", 4, 3), -40, "call 4, win 3 = −4");
  assert.equal(roundPoints("bid", 13, 13), 130);
  assert.equal(roundPoints("nobid", null, 6), 60);
  assert.deepEqual(totals({ results: [{ trump: "S", bids: [], won: [], points: [31, -20, 10, 40] }, { trump: "H", bids: [], won: [], points: [40, 21, 31, -30] }] }), [71, 1, 41, 10]);
  assert.deepEqual(winners({ results: [{ trump: "S", bids: [], won: [], points: [30, 30, 10, 0] }] }), [0, 1], "a tie shares first place");
});

test("bids are 1 to 13, in turn, and only in bidding mode", () => {
  const rng = seededRandom(7);
  const s = newGame("bid", rng, 3);
  assert.equal(s.phase, "bidding");
  assert.equal(s.turn, 0, "the player after the dealer calls first");
  assert.throws(() => apply(s, 1, { type: "bid", tricks: 3 }, rng), RuleError);
  assert.throws(() => apply(s, 0, { type: "bid", tricks: 0 }, rng), /between 1 and 13/);
  assert.throws(() => apply(s, 0, { type: "bid", tricks: 14 }, rng), /between 1 and 13/);
  assert.equal(apply(s, 0, { type: "bid", tricks: 13 }, rng).bids[0], 13);
  const nb = newGame("nobid", rng, 3);
  assert.equal(nb.phase, "looking");
  assert.throws(() => apply(nb, 0, { type: "bid", tricks: 3 }, rng), RuleError);
});

test("a player's view never contains another player's cards", () => {
  const s = newGame("bid", seededRandom(11));
  for (let seat = 0; seat < 4; seat++) {
    const v = viewFor(s, seat);
    const json = JSON.stringify(v);
    const others = s.hands.filter((_, i) => i !== seat).flat();
    assert.ok(!("hands" in v));
    for (const c of others) assert.ok(!new RegExp(`"${c}"`).test(json), `seat ${seat} can see ${c}`);
    assert.deepEqual(v.handCounts, [13, 13, 13, 13]);
  }
});

test("timeout moves are always legal", () => {
  for (let seed = 1; seed <= 300; seed++) {
    const rng = seededRandom(seed);
    let s = newGame(seed % 2 ? "bid" : "nobid", rng);
    while (s.phase !== "gameOver") {
      if (s.phase === "roundOver" || s.phase === "looking") {
        for (let seat = 0; seat < 4; seat++) s = apply(s, seat, timeoutAction(s, seat), rng);
        continue;
      }
      s = apply(s, s.turn, timeoutAction(s, s.turn), rng);
    }
  }
  assert.equal(makeDeck().length, 52);
});

test("a short game for quick local testing ends after its set number of rounds", () => {
  const rng = seededRandom(5);
  let s = everyoneReady(newGame("nobid", rng, 0, 1), rng);
  while (s.phase === "playing") s = apply(s, s.turn, timeoutAction(s, s.turn), rng);
  assert.equal(s.phase, "gameOver");
  assert.equal(s.results.length, 1);
});

test("without bidding, play opens only when all four players are ready, every round", () => {
  const rng = seededRandom(21);
  let s = newGame("nobid", rng);
  for (let round = 1; round <= 2; round++) {
    assert.equal(s.round, round);
    assert.equal(s.phase, "looking");
    const hands = structuredClone(s.hands);
    for (const seat of [2, 0, 3]) {
      s = apply(s, seat, { type: "ready" }, rng);
      s = apply(s, seat, { type: "ready" }, rng); // tapping twice changes nothing
      assert.equal(s.phase, "looking");
      for (let i = 0; i < 4; i++) {
        assert.deepEqual(legalPlays(s, i), []);
        assert.throws(() => apply(s, i, { type: "play", card: s.hands[i][0] }, rng), RuleError);
      }
    }
    assert.equal(viewFor(s, 1).hand.length, 13, "the last player can still see all their cards");
    s = apply(s, 1, { type: "ready" }, rng);
    assert.equal(s.phase, "playing");
    assert.deepEqual(s.hands, hands, "the same cards");
    assert.equal(s.turn, (s.dealer + 1) % 4);
    assert.deepEqual(s.ready, [false, false, false, false]);
    assert.throws(() => apply(s, 1, { type: "ready" }, rng), RuleError);
    while (s.phase === "playing") s = apply(s, s.turn, timeoutAction(s, s.turn), rng);
    s = everyoneReady(s, rng);
  }
});

test("with bidding, calling opens straight after the deal", () => {
  assert.equal(newGame("bid", seededRandom(3)).phase, "bidding");
});
