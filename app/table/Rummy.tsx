"use client";

import { useEffect, useRef, useState } from "react";
import { rankOf, type Card } from "@/engine/cards.ts";
import {
  DROP_FIRST,
  DROP_LATER,
  MAX_POINTS,
  arrange,
  bestGroups,
  cardPoints,
  checkDeclaration,
  face,
  groupKind,
  isJoker,
  isPrinted,
  rummyTotals,
  rummyWinners,
  sortRummy,
  type RummyResult,
  type RummyView,
} from "@/engine/rummy.ts";
import type { RoomView } from "@/engine/protocol.ts";
import { sfx } from "@/lib/audio";
import { vibrate } from "@/lib/haptics";
import { Avatar, CardImg, cardName, cardSrc } from "../ui/bits";
import { NextButton, TableFrame, TurnBanner, useSeats, useToast, useTurnAlert, type TableProps } from "./common";

const KIND = { pure: "Pure sequence", sequence: "Sequence", set: "Set" } as const;
const RANK: Record<number, string> = { 11: "jack", 12: "queen", 13: "king", 14: "ace" };
const nameOf = (c: Card) => (isPrinted(c) ? "joker" : cardName(face(c)));

function RCard({ card, wild, className = "" }: { card: Card; wild: number; className?: string }) {
  if (isPrinted(card)) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={cardSrc("JOKER")} alt="Joker" className={className} draggable={false} />;
  }
  return (
    <>
      <CardImg card={face(card)} className={className} />
      {rankOf(face(card)) === wild && <span className="wild" title="Wild joker" aria-label="wild joker">★</span>}
    </>
  );
}

/** Cards laid out by suit, one group each: the starting point for arranging them. */
function bySuit(cards: readonly Card[], wild: number): Card[][] {
  const out = new Map<string, Card[]>();
  for (const c of sortRummy(cards, wild)) {
    const k = isJoker(c, wild) ? "joker" : face(c).slice(-1);
    out.set(k, [...(out.get(k) ?? []), c]);
  }
  return [...out.values()];
}

/** Everything grouped except one card: that card can finish the deal. */
function findFinish(groups: Card[][], wild: number, prefer: Card | null): Card | null {
  const works = (c: Card) => checkDeclaration(groups.map((g) => g.filter((x) => x !== c)).filter((g) => g.length), wild) === null;
  if (prefer) return works(prefer) ? prefer : null;
  // Try cards that are on their own first, so a finished group isn't broken up.
  const all = groups.slice().sort((a, b) => a.length - b.length).flat();
  return all.find(works) ?? null;
}

type Drop = { kind: "group"; index: number } | { kind: "new" } | { kind: "pile" } | null;
interface Drag {
  card: Card;
  x: number;
  y: number;
  startX: number;
  startY: number;
  moving: boolean;
  over: Drop;
}

function dropAt(x: number, y: number): Drop {
  const el = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-drop]");
  if (!el) return null;
  const d = el.dataset.drop!;
  return d === "new" ? { kind: "new" } : d === "pile" ? { kind: "pile" } : { kind: "group", index: Number(d) };
}

export default function RummyTable(p: TableProps) {
  const { room, notice } = p;
  const s = room.state as RummyView;
  const { me, n, secs, turnSecs, seatAt, name, move } = useSeats(p);
  const over = room.status === "ended";
  const toast = useToast(notice);
  const playing = s.phase === "playing" && !over;
  const inDeal = s.status[me] === "in";
  const myTurn = playing && s.turn === me && inDeal;
  const mustDraw = myTurn && !s.hasTaken;
  const mustDiscard = myTurn && s.hasTaken;
  useTurnAlert(myTurn ? `${s.deal}-${s.turns}` : "", secs);

  // ---- your arrangement: kept on this device, and matched up with the cards you really hold ----
  const dealKey = `${s.deal}-${s.wildCard}`;
  const [layout, setLayout] = useState<{ deal: string; groups: Card[][] }>({ deal: "", groups: [] });
  const [selected, setSelected] = useState<Card[]>([]);
  const saved = layout.deal === dealKey ? layout.groups : bySuit(s.cards, s.wild);
  const kept = saved.map((g) => g.filter((c) => s.cards.includes(c))).filter((g) => g.length);
  const fresh = s.cards.filter((c) => !kept.flat().includes(c));
  const groups = fresh.length ? [...kept, fresh] : kept;
  const sel = selected.filter((c) => s.cards.includes(c));
  const save = (next: Card[][]) => setLayout({ deal: dealKey, groups: next.filter((g) => g.length).map((g) => (groupKind(g, s.wild) ? arrange(g, s.wild) : g)) });
  const moveCards = (cards: Card[], to: number | "new") => {
    const next = groups.map((g) => g.filter((c) => !cards.includes(c)));
    if (to === "new") next.push(cards);
    else next[to] = [...next[to], ...cards];
    save(next);
    setSelected([]);
    sfx("select");
    vibrate("tick");
  };
  const autoGroup = () => {
    const b = bestGroups(s.cards, s.wild);
    save([...b.groups, ...bySuit(b.rest, s.wild)]);
    setSelected([]);
    sfx("shuffle");
  };

  // ---- moves ----
  const [ask, setAsk] = useState<"drop" | "wrong" | null>(null);
  const one = sel.length === 1 ? sel[0] : null;
  const finish = mustDiscard && sel.length <= 1 ? findFinish(groups, s.wild, one) : null;
  const draw = (from: "stock" | "pile") => {
    if (!mustDraw) return toast.show(mustDiscard ? "You've already taken a card. Now discard one." : "Wait for your turn.");
    move({ type: "draw", from });
    sfx("play");
    vibrate("tap");
  };
  const throwAway = (card: Card) => {
    if (!mustDiscard) return toast.show(mustDraw ? "Take a card first." : "Wait for your turn.");
    if (s.drawn?.from === "pile" && s.drawn.card === card) return toast.show("You can't put back the card you just took from the pile.");
    save(groups);
    move({ type: "discard", card });
    setSelected([]);
    sfx("play");
    vibrate("tap");
  };
  const declare = (card: Card) => {
    setAsk(null);
    move({ type: "declare", card, groups: groups.map((g) => g.filter((c) => c !== card)).filter((g) => g.length) });
    setSelected([]);
    vibrate("tap");
  };

  // ---- dragging a card to a group, a gap or the discard pile ----
  const [drag, setDrag] = useState<Drag | null>(null);
  const onDown = (card: Card) => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDrag({ card, x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, moving: false, over: null });
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const moving = drag.moving || Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > 8;
    setDrag({ ...drag, x: e.clientX, y: e.clientY, moving, over: moving ? dropAt(e.clientX, e.clientY) : null });
  };
  const toggle = (card: Card) => {
    setSelected(sel.includes(card) ? sel.filter((c) => c !== card) : [...sel, card]);
    sfx("select");
    vibrate("tick");
  };
  const onUp = () => {
    if (!drag) return;
    const { card, moving, over: to } = drag;
    setDrag(null);
    if (!moving) return toggle(card);
    if (to?.kind === "pile") throwAway(card);
    else if (to?.kind === "new") moveCards([card], "new");
    else if (to?.kind === "group" && !groups[to.index]?.includes(card)) moveCards([card], to.index);
  };

  // ---- sounds ----
  const prevLast = useRef(s.last);
  useEffect(() => {
    if (s.last && s.last !== prevLast.current && s.last.seat !== me) sfx("play");
    prevLast.current = s.last;
  }, [s.last, me]);
  useEffect(() => {
    sfx("shuffle");
  }, [dealKey]);

  const lastText = () => {
    const l = s.last;
    if (!l) return `${name(s.turn)} ${s.turn === me ? "go" : "goes"} first`;
    const who = name(l.seat);
    if (l.move === "stock") return `${who} took a card from the deck`;
    if (l.move === "pile") return `${who} took the ${nameOf(l.card!)} from the pile`;
    if (l.move === "discard") return `${who} discarded the ${nameOf(l.card!)}`;
    if (l.move === "drop") return `${who} dropped`;
    return `${who} made a wrong declaration and ${l.seat === me ? "are" : "is"} out`;
  };

  const result = s.phase !== "playing" ? s.results[s.results.length - 1] : null;
  const [seenFinal, setSeenFinal] = useState(false);
  if (seenFinal && s.phase !== "gameOver") setSeenFinal(false);
  const tot = rummyTotals(s);
  const wildRank = RANK[s.wild] ?? String(s.wild);
  const dropCost = s.hasDrawn[me] ? DROP_LATER : DROP_FIRST;
  const missing = checkDeclaration(groups.map((g) => g.filter((c) => c !== one)).filter((g) => g.length), s.wild);

  return (
    <TableFrame
      p={p}
      className="rummy"
      title={s.deals > 1 ? <>Deal <b>{s.deal}</b> of {s.deals}</> : <b>Rummy</b>}
      chip={
        <span className="trump-chip wild-chip" aria-label={`Wild joker: any ${wildRank}`}>
          <CardImg card={face(s.wildCard)} />Any {wildRank} is wild
        </span>
      }
      toast={toast.text}
      waiting={playing ? [s.turn] : []}
      standings={
        s.phase === "gameOver" && seenFinal
          ? {
              winners: rummyWinners(s),
              text: `Points after ${s.deals} ${s.deals === 1 ? "deal" : "deals"}. Fewest wins.`,
              rows: tot.map((_, i) => i).sort((a, b) => tot[a] - tot[b]).map((seat) => ({ seat, value: String(tot[seat]) })),
            }
          : null
      }
      helpTitle="Rummy in short"
      help={
        <>
          <span><b>Each turn</b>, take the top card of the deck or the discard pile, then discard one.</span>
          <span><b>To declare</b>, put all 13 cards in sequences and sets. You need at least 2 sequences, and 1 of them pure (no jokers).</span>
          <span><b>Arrange your cards</b> by dragging them, or tap a few and choose Group. Group for me finds your best groups.</span>
          <span>Printed jokers and every {wildRank} (marked ★) stand in for any card.</span>
          <span>You have {turnSecs} seconds a turn. If time runs out, a card is drawn and thrown away for you; twice in a row and you&apos;re dropped.</span>
        </>
      }
    >
      <div className="r-opps">
        {Array.from({ length: n - 1 }, (_, k) => {
          const seat = seatAt(k + 1);
          const pl = room.players[seat];
          const turn = playing && s.turn === seat;
          const st = s.status[seat];
          return (
            <div key={seat} className={`r-opp ${turn ? "turn" : ""} ${st !== "in" ? "packed" : ""}`}>
              <Avatar name={pl?.name ?? "?"} photo={pl?.photo} seat={seat} away={!pl?.connected} />
              <span>
                <b>{pl?.name}</b>
                <small>{st === "dropped" ? "Dropped" : st === "wrong" ? "Out, 80" : turn ? `Playing${secs !== null ? `, ${secs}s` : ""}` : s.deals > 1 ? `${tot[seat]} points` : `${s.handCounts[seat]} cards`}</small>
              </span>
            </div>
          );
        })}
      </div>

      <div className="r-mid">
        <button className={`pile ${mustDraw ? "live" : ""}`} onClick={() => draw("stock")} aria-label="Take a card from the deck">
          <i className="cback stack" aria-hidden />
          <span>Deck</span>
        </button>
        <button className={`pile ${mustDraw && s.pileTop ? "live" : ""} ${drag?.over?.kind === "pile" ? "over" : ""}`} data-drop="pile" onClick={() => (mustDiscard && one ? throwAway(one) : draw("pile"))} aria-label={mustDiscard && one ? `Discard the ${nameOf(one)}` : s.pileTop ? `Take the ${nameOf(s.pileTop)} from the discard pile` : "Discard pile, empty"}>
          <span className="pile-card">{s.pileTop ? <RCard card={s.pileTop} wild={s.wild} /> : <i className="empty" aria-hidden />}</span>
          <span>Discard pile</span>
        </button>
        <p className="r-last" aria-live="polite">{lastText()}</p>
      </div>

      <div className="me">
        <span className="who">
          <span>{inDeal ? `Your cards` : s.status[me] === "wrong" ? "You're out of this deal" : "You dropped"}</span>
        </span>
        {playing && (inDeal ? (
          <TurnBanner mine={myTurn} secs={secs} text={mustDraw ? "Take a card" : mustDiscard ? "Now discard one" : `${name(s.turn)}'s turn`} />
        ) : (
          <TurnBanner mine={false} secs={null} text={`${name(s.turn)}'s turn`} />
        ))}
      </div>

      <div className={`r-hand ${inDeal ? "" : "packed"}`} role="group" aria-label="Your cards, in groups">
        {groups.map((g, i) => {
          const kind = groupKind(g, s.wild);
          const target = sel.length > 0 && !sel.every((c) => g.includes(c));
          const points = g.reduce((a, c) => a + cardPoints(c, s.wild), 0);
          return (
            <div key={g[0]} data-drop={i} className={`rg ${kind ? "ok" : ""} ${drag?.moving && drag.over?.kind === "group" && drag.over.index === i ? "over" : ""}`}>
              <div className="rg-cards">
                {g.map((c) => (
                  <button
                    key={c}
                    className={`${sel.includes(c) ? "picked" : ""} ${s.drawn?.card === c ? "new" : ""} ${drag?.moving && drag.card === c ? "lifted" : ""}`}
                    onPointerDown={onDown(c)}
                    onPointerMove={onMove}
                    onPointerUp={onUp}
                    onPointerCancel={() => setDrag(null)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        toggle(c);
                      }
                    }}
                    aria-pressed={sel.includes(c)}
                    aria-label={`${nameOf(c)}${s.drawn?.card === c ? ", just taken" : ""}`}
                  >
                    <RCard card={c} wild={s.wild} />
                  </button>
                ))}
              </div>
              {target ? (
                <button className="rg-label move" onClick={() => moveCards(sel, i)}>Move here</button>
              ) : (
                <span className="rg-label">{kind ? `✓ ${KIND[kind]}` : `${points} points`}</span>
              )}
            </div>
          );
        })}
        {drag?.moving && <div data-drop="new" className={`rg new-group ${drag.over?.kind === "new" ? "over" : ""}`}>New group</div>}
      </div>

      <div className="r-actions">
        {mustDiscard && finish ? (
          <button className="btn btn-primary" onClick={() => declare(finish)}>Finish with the {nameOf(finish)} and declare</button>
        ) : mustDiscard && one ? (
          <button className="btn btn-primary" onClick={() => throwAway(one)}>Discard the {nameOf(one)}</button>
        ) : null}
        <div className="r-tools">
          {sel.length >= 2 && <button className="btn btn-quiet btn-small" onClick={() => moveCards(sel, "new")}>Group these {sel.length}</button>}
          {sel.length < 2 && inDeal && <button className="btn btn-quiet btn-small" onClick={autoGroup}>Group for me</button>}
          {mustDraw && <button className="btn btn-quiet btn-small" onClick={() => setAsk("drop")}>Drop</button>}
          {mustDiscard && one && finish && <button className="btn btn-quiet btn-small" onClick={() => throwAway(one)}>Just discard</button>}
          {mustDiscard && one && !finish && <button className="btn btn-quiet btn-small" onClick={() => setAsk("wrong")}>Declare</button>}
        </div>
      </div>

      {drag?.moving && (
        <div className="drag-card" style={{ left: drag.x, top: drag.y }} aria-hidden><RCard card={drag.card} wild={s.wild} /></div>
      )}

      {ask && myTurn && (
        <>
          <div className="veil" onClick={() => setAsk(null)} />
          <div className="alert" role="alertdialog" aria-labelledby="ask-title">
            <h3 id="ask-title">{ask === "drop" ? "Drop this deal?" : "Not ready to declare"}</h3>
            <p>{ask === "drop" ? <>You score <b>{dropCost} points</b> and sit out until the next deal.</> : <>{missing} A wrong declaration costs <b>{MAX_POINTS} points</b> and puts you out of this deal.</>}</p>
            <button className="btn btn-primary" onClick={() => setAsk(null)}>Keep playing</button>
            <button className="btn btn-quiet" onClick={() => { if (ask === "drop") { setAsk(null); move({ type: "drop" }); } else if (one) declare(one); }}>{ask === "drop" ? `Drop for ${dropCost} points` : "Declare anyway"}</button>
          </div>
        </>
      )}

      {result && !(over && (room.endReason || seenFinal)) && (
        <>
          <div className="veil" />
          <div className="sheet" role="dialog" aria-labelledby="round-title">
            <h3 id="round-title">{result.winner === me ? "You won the deal" : `${name(result.winner)} won the deal`}</h3>
            <p>{result.how === "declared" ? `${name(result.winner)} declared with every card grouped.` : "Everyone else is out."}</p>
            <DealScores r={result} me={me} players={room.players} tot={s.deals > 1 ? tot : null} />
            {s.phase === "gameOver" ? (
              <button className="btn btn-primary" onClick={() => setSeenFinal(true)}>Final standings</button>
            ) : (
              <NextButton ready={s.ready[me]} secs={secs} label="Next deal" onNext={() => move({ type: "ready" })} />
            )}
          </div>
        </>
      )}
    </TableFrame>
  );
}

function DealScores({ r, me, players, tot }: { r: RummyResult; me: number; players: RoomView["players"]; tot: number[] | null }) {
  const wild = rankOf(face(r.wildCard));
  const order = r.points.map((_, i) => i).sort((a, b) => r.points[a] - r.points[b]);
  return (
    <ul className="deal-scores">
      {order.map((i) => {
        const h = r.hands[i];
        const pl = players[i];
        return (
          <li key={i}>
            <div className="line">
              <Avatar name={pl?.name ?? "?"} photo={pl?.photo} seat={i} />
              <b>{i === me ? "You" : pl?.name}</b>
              {r.status[i] !== "in" && <small>{r.status[i] === "dropped" ? "Dropped" : "Wrong declaration"}</small>}
              <span>{r.points[i]} {r.points[i] === 1 ? "point" : "points"}{tot && <small>{tot[i]} in all</small>}</span>
            </div>
            {h && (
              <div className="shown-groups">
                {h.groups.map((g) => <span key={g[0]} className="mini-group">{g.map((c) => <span key={c}><RCard card={c} wild={wild} /></span>)}</span>)}
                {h.rest.length > 0 && <span className="mini-group loose">{h.rest.map((c) => <span key={c}><RCard card={c} wild={wild} /></span>)}</span>}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
