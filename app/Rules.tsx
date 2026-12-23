"use client";

import type { GameId } from "@/engine/games.ts";
import { BackButton, CardImg } from "./ui/bits";

const RULES: Record<GameId, { title: string; body: React.ReactNode }> = {
  callbreak: {
    title: "Callbreak rules",
    body: (
      <>
<div className="facts">
<span>4 players</span>
<span>13 cards each</span>
<span>5 rounds</span>
</div>
<section className="rsec">
<h3>The aim</h3>
<p>Win tricks. In <b>With bidding</b> you first call how many tricks you&apos;ll win, then try to make your call. In <b>Without bidding</b> every trick you win is a point.</p>
</section>
<section className="rsec">
<h3>The trump suit</h3>
<p>Before each deal the game picks a trump suit at random, and it changes every round. Any trump beats any card of another suit.</p>
<p>If someone is dealt no trumps at all, the cards are dealt again with the same trump.</p>
<p>Without bidding, you then see all 13 of your cards. Play starts only when all four players have tapped <b>I&apos;m ready</b>.</p>
</section>
<section className="rsec">
<h3>Playing a trick</h3>
<ol className="steps">
<li>The leader plays any card.</li>
<li>Everyone else must play the suit that was led, if they have it.</li>
<li>No cards of that suit? You must play a trump if you have one. It doesn&apos;t have to beat a trump already played.</li>
<li>No trumps either? Play any card.</li>
<li>The highest trump wins. With no trump played, the highest card of the suit led wins. The winner leads next.</li>
</ol>
<div className="ex">
<span className="mini">
<CardImg card="4H" />
<CardImg card="AH" />
<CardImg card="6H" />
<CardImg card="5C" />
</span>
<div>
<b>Clubs are trumps</b>
<span>Hearts were led. You have no hearts, so you must trump, and your 5♣ wins the trick.</span>
</div>
</div>
</section>
<section className="rsec">
<h3>Scoring with bidding</h3>
<p>After seeing your cards, call 1 to 13 tricks.</p>
<div className="score-rows">
<div>
<b>Make your call</b>
<span>Score your call, plus 0.1 for each extra trick. Call 3, win 5: <b>3.2</b>
</span>
</div>
<div>
<b>Miss your call</b>
<span>Lose your call. Call 4, win 3: <b className="neg">−4</b>
</span>
</div>
</div>
</section>
<section className="rsec">
<h3>Scoring without bidding</h3>
<p>1 point for every trick you win.</p>
</section>
<section className="rsec">
<h3>Winning</h3>
<p>After 5 rounds the highest total wins. Players who tie share first place.</p>
</section>
      </>
    ),
  },
  hearts: {
    title: "Hearts rules",
    body: (
      <>
<div className="facts">
<span>4 players</span>
<span>13 cards each</span>
<span>Lowest score wins</span>
</div>
<section className="rsec">
<h3>The aim</h3>
<p>Avoid taking tricks that hold hearts or the queen of spades. Every point is bad.</p>
<div className="ex">
<span className="mini">
<CardImg card="QS" />
</span>
<div>
<b>Queen of spades</b>
<span>13 points</span>
</div>
</div>
<div className="ex">
<span className="mini">
<CardImg card="3H" />
<CardImg card="10H" />
<CardImg card="KH" />
</span>
<div>
<b>Every heart</b>
<span>1 point each, 26 points in a hand</span>
</div>
</div>
</section>
<section className="rsec">
<h3>Passing</h3>
<p>Before each hand, choose 3 cards to pass on.</p>
<div className="pass-cycle">
<span>Hand 1<b>Left</b>
</span>
<span>Hand 2<b>Right</b>
</span>
<span>Hand 3<b>Across</b>
</span>
<span>Hand 4<b>Keep</b>
</span>
</div>
<p>Then the pattern repeats.</p>
</section>
<section className="rsec">
<h3>Playing a trick</h3>
<ol className="steps">
<li>Whoever holds the 2♣ leads the first trick with it.</li>
<li>Play the suit that was led if you can. If you can&apos;t, play any card.</li>
<li>The highest card of the suit led wins the trick, and its winner leads next.</li>
<li>No hearts or queen of spades on the first trick, unless you have nothing else.</li>
<li>You can&apos;t lead a heart until one has been played, unless hearts are all you have left.</li>
</ol>
</section>
<section className="rsec">
<h3>Shooting the moon</h3>
<p>Take <b>all 13 hearts and the queen of spades</b> in one hand, and you score 0 while everyone else gets 26.</p>
</section>
<section className="rsec">
<h3>Winning</h3>
<p>When anyone reaches 100 points, the game ends and the lowest score wins.</p>
</section>
      </>
    ),
  },
  teenpatti: {
    title: "Teen Patti rules",
    body: (
      <>
<div className="facts">
<span>2 to 6 players</span>
<span>3 cards each</span>
<span>Play chips only</span>
</div>
<section className="rsec">
<h3>The aim</h3>
<p>Hold the best three cards when the hands are shown, or be the last player still in.</p>
</section>
<section className="rsec">
<h3>Starting a hand</h3>
<p>Everyone starts the game with 1,000 chips. Each hand, everyone puts the boot of 10 into the pot and gets 3 cards face down.</p>
<p>The host picks 10 or 25 hands. Whoever has the most chips at the end wins. The game also ends if only one player has chips left.</p>
</section>
<section className="rsec">
<h3>Blind or seen</h3>
<p>You can play <b>blind</b> without looking at your cards. Look at them at any time and you&apos;re <b>seen</b> from then on. Blind players bet half as much.</p>
</section>
<section className="rsec">
<h3>On your turn</h3>
<div className="score-rows">
<div>
<b>Pack</b>
<span>Give up the hand. The chips you put in stay in the pot.</span>
</div>
<div>
<b>Chaal</b>
<span>Stay in. Blind: pay the stake. Seen: pay twice the stake.</span>
</div>
<div>
<b>Raise</b>
<span>Double the stake, then pay as for chaal.</span>
</div>
<div>
<b>Show</b>
<span>Only when two players are left. It costs the same as a chaal. Both hands are shown and the better one takes the pot.</span>
</div>
<div>
<b>All in</b>
<span>If you can&apos;t afford the chaal, you can put in all your chips. Everyone still in then shows, and the best hand takes the pot.</span>
</div>
</div>
<p className="note">You have 60 seconds a turn. If time runs out, you pack. The stake starts at the boot. If it is 20, a blind chaal costs 20 and a seen chaal costs 40.</p>
</section>
<section className="rsec">
<h3>Hand rankings, best first</h3>
<div className="ranks">
<div className="rank">
<i>1</i>
<span className="mini">
<CardImg card="AS" />
<CardImg card="AH" />
<CardImg card="AD" />
</span>
<div>
<b>Trail</b>
<span>Three of the same rank</span>
</div>
</div>
<div className="rank">
<i>2</i>
<span className="mini">
<CardImg card="QH" />
<CardImg card="KH" />
<CardImg card="AH" />
</span>
<div>
<b>Pure sequence</b>
<span>Three in a row, same suit</span>
</div>
</div>
<div className="rank">
<i>3</i>
<span className="mini">
<CardImg card="8D" />
<CardImg card="9S" />
<CardImg card="10C" />
</span>
<div>
<b>Sequence</b>
<span>Three in a row, mixed suits</span>
</div>
</div>
<div className="rank">
<i>4</i>
<span className="mini">
<CardImg card="2D" />
<CardImg card="8D" />
<CardImg card="JD" />
</span>
<div>
<b>Colour</b>
<span>Three of the same suit</span>
</div>
</div>
<div className="rank">
<i>5</i>
<span className="mini">
<CardImg card="KH" />
<CardImg card="KS" />
<CardImg card="7C" />
</span>
<div>
<b>Pair</b>
<span>Two of the same rank</span>
</div>
</div>
<div className="rank">
<i>6</i>
<span className="mini">
<CardImg card="AS" />
<CardImg card="JC" />
<CardImg card="7D" />
</span>
<div>
<b>High card</b>
<span>None of the above</span>
</div>
</div>
</div>
<p>A-K-Q is the highest sequence, then A-2-3, then K-Q-J and on down.</p>
<p>Equal ranks are decided by the highest card, then the next. If two hands are exactly equal at a show, the player who asked for it loses.</p>
</section>
<section className="rsec">
<h3>Chips</h3>
<p>Chips are only for play. They can&apos;t be bought, sold or cashed out.</p>
</section>
      </>
    ),
  },
  rummy: {
    title: "Rummy rules",
    body: (
      <>
<div className="facts">
<span>2 to 6 players</span>
<span>13 cards each</span>
<span>Fewest points wins</span>
</div>
<section className="rsec">
<h3>The aim</h3>
<p>Arrange all 13 cards into sequences and sets, then declare before anyone else.</p>
</section>
<section className="rsec">
<h3>Cards and jokers</h3>
<p>Two players use one deck and 1 printed joker. Three to six players use two decks and 2 printed jokers.</p>
<p>At the start a card is picked at random as the <b>wild joker</b>: every card of that rank is a joker for this deal. Jokers can stand in for any card.</p>
</section>
<section className="rsec">
<h3>Your turn</h3>
<ol className="steps">
<li>Take the top card from the closed deck or the discard pile.</li>
<li>Discard one card, so you&apos;re back to 13. You can&apos;t put back a card you just took from the pile.</li>
</ol>
<p className="note">You have 60 seconds a turn. If time runs out, a card is drawn and thrown away for you. Miss two turns in a row and you&apos;re dropped.</p>
</section>
<section className="rsec">
<h3>Valid groups</h3>
<div className="ex">
<span className="mini">
<CardImg card="4H" />
<CardImg card="5H" />
<CardImg card="6H" />
</span>
<div>
<b>Pure sequence</b>
<span>3 or more in a row, same suit, no jokers</span>
</div>
</div>
<div className="ex">
<span className="mini">
<CardImg card="QS" />
<CardImg card="KS" />
<CardImg card="2S" />
</span>
<div>
<b>Sequence with a joker</b>
<span>2s are wild this deal, so the 2♠ stands in for the A♠</span>
</div>
</div>
<div className="ex">
<span className="mini">
<CardImg card="8S" />
<CardImg card="8D" />
<CardImg card="8C" />
</span>
<div>
<b>Set</b>
<span>3 or 4 of the same rank, each a different suit</span>
</div>
</div>
<p>An ace can go low (A-2-3) or high (Q-K-A).</p>
</section>
<section className="rsec">
<h3>Declaring</h3>
<p>You need <b>at least 2 sequences, and 1 of them pure</b>. Every other card must be in a sequence or a set. When 13 cards are grouped, finish with the 14th and declare. If your groups aren&apos;t valid, the game warns you first.</p>
</section>
<section className="rsec">
<h3>Points</h3>
<p>The host picks 1 deal or 3. Points add up, and the fewest wins.</p>
<div className="score-rows">
<div>
<b>Winner</b>
<span>0 points</span>
</div>
<div>
<b>Everyone else</b>
<span>Count the cards outside valid groups. A, K, Q and J are 10, number cards are their number, jokers are 0. Without a pure sequence and a second sequence, every card counts. The game finds your best groups for you. Most you can lose: 80.</span>
</div>
<div>
<b>Drop before your first draw</b>
<span>20 points</span>
</div>
<div>
<b>Drop later</b>
<span>40 points</span>
</div>
<div>
<b>Wrong declaration</b>
<span>80 points, and you&apos;re out of the deal while the others play on</span>
</div>
</div>
</section>
      </>
    ),
  },
};

export function Rules({ game, onBack }: { game: GameId; onBack: () => void }) {
  const r = RULES[game];
  return (
    <main className="app">
      <div className="topline">
        <BackButton onClick={onBack} />
        <h1>{r.title}</h1>
      </div>
      {r.body}
      <div style={{ height: 24 }} />
    </main>
  );
}
