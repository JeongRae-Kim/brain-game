// 🃏 마이티 규칙 엔진 (화면과 분리, 상태는 JSON으로 저장 가능)
// 카드: "S14" = 스페이드 A, "D10", "H11"(J), "C3" … "JK" = 조커
import { rng, shuffle } from "./games.js";

export const SUITS = ["S", "D", "H", "C"];
export const SUIT_SYM = { S: "♠", D: "◆", H: "♥", C: "♣", N: "노기루다" };
export const RANK_TXT = { 11: "J", 12: "Q", 13: "K", 14: "A" };
export const MIN_BID = 13, MIN_BID_NT = 12, MAX_BID = 20;
const N = 5;

export const suitOf = c => (c === "JK" ? "J" : c[0]);
export const rankOf = c => (c === "JK" ? 0 : Number(c.slice(1)));
export const isPoint = c => c !== "JK" && rankOf(c) >= 10;
export const cardText = c => (c === "JK" ? "🃏조커" : SUIT_SYM[suitOf(c)] + (RANK_TXT[rankOf(c)] || rankOf(c)));
export const mightyOf = trump => (trump === "S" ? "D14" : "S14");
export const callCardOf = trump => (trump === "C" ? "S3" : "C3");
// 옵션 mightyFixed: 기루다가 ♠여도 마이티는 ♠A 그대로
export const mightyCard = st => (st.opts?.mightyFixed ? "S14" : mightyOf(st.trump));
const isSignalCard = c => c !== "JK" && [3, 6, 9].includes(rankOf(c));
export const bidText = b => (b ? `${SUIT_SYM[b.suit]} ${b.n}장` : "");

export function fullDeck() {
  const d = ["JK"];
  for (const s of SUITS) for (let r = 2; r <= 14; r++) d.push(s + r);
  return d;
}

// ---------- 게임 전체 ----------
// players: [{ id, name, ai }]  · length: { deals } 또는 { minutes }
export function newMatch({ players, seed, length, opts = {} }) {
  const st = {
    players, seed, length, opts, startedAt: Date.now(),
    scores: new Array(N).fill(0), dealNo: 0, dealer: N - 1, history: [], phase: "idle"
  };
  newDeal(st);
  return st;
}

export function newDeal(st) {
  st.dealNo++;
  st.dealer = (st.dealer + 1) % N;
  const rand = rng(st.seed + st.dealNo * 7919);
  const deck = shuffle(fullDeck(), rand);
  st.hands = Array.from({ length: N }, (_, i) => deck.slice(i * 10, i * 10 + 10));
  st.kitty = deck.slice(50);
  st.bids = new Array(N).fill(null);        // null 아직, "pass", {suit,n}
  st.contract = null;                        // { suit, n, declarer }
  st.trump = null;
  st.friend = null;                          // { type: card|first|none|player, card?, player?, idx?, revealed }
  st.discards = [];
  st.trick = null;
  st.trickNo = 0;
  st.taken = Array.from({ length: N }, () => []);
  st.lastTrick = null;
  st.jokerOut = false;
  st.noJokerSignal = false;
  st.played = [];                            // 나온 카드 기록 (모두가 본 정보)
  st.hands0 = st.hands.map(h => h.slice());  // 기보용: 처음 나눈 패
  st.kitty0 = st.kitty.slice();
  st.bidLog = [];                            // 기보용: 공약 순서
  st.kittyLog = null;                        // 기보용: 버린 3장·기루다 바꾸기
  st.tricks = [];                            // 끝난 트릭 기록
  st.turn = (st.dealer + 1) % N;
  st.phase = "bid";
  st.dealResult = null;
  st.log = [];
}

const say = (st, text) => { st.log.push(text); if (st.log.length > 30) st.log.shift(); };
const nameOf = (st, p) => st.players[p].name;

// ---------- 공약 ----------
export function highestBid(st) {
  let best = null, who = -1;
  st.bids.forEach((b, i) => { if (b && b !== "pass" && (!best || beats(b, best))) { best = b; who = i; } });
  return { best, who };
}
function beats(a, b) { return a.n > b.n || (a.n === b.n && a.suit === "N" && b.suit !== "N"); }

export function bidOk(st, bid) {
  if (bid.n > MAX_BID) return false;
  if (bid.n < (bid.suit === "N" ? MIN_BID_NT : MIN_BID)) return false;
  const { best } = highestBid(st);
  return !best || beats(bid, best);
}

export function canDealMiss(st, p) {
  if (st.phase !== "bid" || st.bids[p] !== null) return false;
  const h = st.hands[p];
  if (h.includes("JK") || h.includes("S14") || h.includes("D14")) return false;
  return h.filter(isPoint).length <= 1;
}

export function applyBid(st, p, action) {
  if (st.phase !== "bid" || st.turn !== p) throw new Error("차례가 아니에요");
  if (action === "dealmiss") {
    if (!canDealMiss(st, p)) throw new Error("딜미스를 할 수 없어요");
    say(st, `${nameOf(st, p)}: 딜미스 → 다시 나눔`);
    st.dealer = (st.dealer + N - 1) % N;    // 같은 사람부터 다시
    st.dealNo--;
    newDeal(st);
    return;
  }
  (st.bidLog ||= []).push({ p, a: action });
  if (action === "pass") {
    st.bids[p] = "pass";
    say(st, `${nameOf(st, p)}: 패스`);
  } else {
    if (!bidOk(st, action)) throw new Error("더 높게 불러야 해요");
    st.bids[p] = { suit: action.suit, n: action.n };
    say(st, `${nameOf(st, p)}: ${bidText(action)}`);
  }
  const live = [...Array(N).keys()].filter(i => st.bids[i] !== "pass");
  const { best, who } = highestBid(st);
  if (!live.length) {                       // 모두 패스
    say(st, "모두 패스 → 다시 나눔");
    st.dealNo--;                            // 다시 나눈 판은 판 수에 넣지 않음
    newDeal(st);
    return;
  }
  if (best && live.length === 1 && live[0] === who) {
    st.contract = { ...best, declarer: who };
    st.trump = best.suit;
    st.hands[who] = st.hands[who].concat(st.kitty);
    st.kitty = [];
    st.turn = who;
    st.phase = "kitty";
    say(st, `${nameOf(st, who)} 주공 · ${bidText(best)}`);
    return;
  }
  // 다음 사람 (패스 안 한 사람)
  let q = p;
  do { q = (q + 1) % N; } while (st.bids[q] === "pass");
  st.turn = q;
}

// ---------- 주공: 버리기 · 기루다 바꾸기 ----------
// newTrump: 바꿀 기루다(선택). 바꾸면 공약 +2
export function applyKitty(st, p, { discards, newTrump }) {
  if (st.phase !== "kitty" || p !== st.contract.declarer) throw new Error("주공만 할 수 있어요");
  if (discards.length !== 3 || new Set(discards).size !== 3 || !discards.every(c => st.hands[p].includes(c))) throw new Error("3장을 골라 주세요");
  if (newTrump && newTrump !== st.contract.suit) {
    const n = st.contract.n + 2;
    if (n > MAX_BID) throw new Error("20장을 넘을 수 없어요");
    st.contract = { ...st.contract, suit: newTrump, n };
    st.trump = newTrump;
    say(st, `기루다 변경 → ${bidText(st.contract)}`);
  }
  st.hands[p] = st.hands[p].filter(c => !discards.includes(c));
  st.discards = discards;
  st.kittyLog = { discards: discards.slice(), newTrump: newTrump || null };
  st.phase = "friend";
}

// ---------- 프렌드 ----------
export function applyFriend(st, p, spec) {
  if (st.phase !== "friend" || p !== st.contract.declarer) throw new Error("주공만 할 수 있어요");
  const f = { type: spec.type, revealed: false, idx: null };
  if (spec.type === "card") {
    if (st.hands[p].includes(spec.card) || st.discards.includes(spec.card)) throw new Error("내 카드나 버린 카드는 안 돼요");
    f.card = spec.card;
    f.idx = st.hands.findIndex(h => h.includes(spec.card));
    say(st, `프렌드: ${cardText(spec.card)} 가진 사람`);
  } else if (spec.type === "player") {
    if (spec.player === p) throw new Error("다른 사람을 골라 주세요");
    f.idx = spec.player;
    f.revealed = true;
    say(st, `프렌드: ${nameOf(st, spec.player)}`);
  } else if (spec.type === "first") {
    say(st, "프렌드: 첫 판을 이긴 사람 (초구)");
  } else {
    f.type = "none";
    say(st, "노프렌드!");
  }
  st.friend = f;
  st.phase = "play";
  st.trickNo = 1;
  st.trick = { leader: p, cards: [], leadSuit: null, called: false };
  st.turn = p;
}

// ---------- 진행 ----------
export const jokerActive = st => st.trickNo !== 1 && st.trickNo !== 10 && !st.trick.called;

export function legalPlays(st, p) {
  const h = st.hands[p];
  const t = st.trick;
  const trump = st.trump;
  const mighty = mightyCard(st);
  if (!t.cards.length) {
    // 첫 판에는 기루다를 먼저 낼 수 없음 (기루다밖에 없으면 예외)
    if (st.trickNo === 1 && trump !== "N") {
      const ok = h.filter(c => suitOf(c) !== trump || c === mighty);
      if (ok.length) return ok;
    }
    return h.slice();
  }
  // 조커 콜: 조커를 가진 사람은 조커(또는 마이티)를 내야 함
  if (t.called && h.includes("JK")) return h.filter(c => c === "JK" || c === mighty);
  const lead = t.leadSuit;
  const follow = h.filter(c => suitOf(c) === lead);
  if (!follow.length) return h.slice();
  return h.filter(c => suitOf(c) === lead || c === "JK" || c === mighty);
}

function power(st, c) {
  const t = st.trick;
  if (c === mightyCard(st)) return 1000;
  if (c === "JK") return jokerActive(st) ? 900 : -1;
  if (st.trump !== "N" && suitOf(c) === st.trump) return 500 + rankOf(c);
  if (suitOf(c) === t.leadSuit) return 100 + rankOf(c);
  return 0;
}
export function currentWinner(st) {
  let best = -2, who = -1;
  for (const { p, card } of st.trick.cards) { const v = power(st, card); if (v > best) { best = v; who = p; } }
  return { who, best };
}
export const powerOf = power;

// opts: { jokerSuit (조커를 먼저 낼 때 무늬), call (콜 카드를 먼저 낼 때 조커 콜 여부) }
export function applyPlay(st, p, card, opts = {}) {
  if (st.phase !== "play" || st.turn !== p) throw new Error("차례가 아니에요");
  if (!legalPlays(st, p).includes(card)) throw new Error("그 카드는 지금 낼 수 없어요");
  const t = st.trick;
  if (!t.cards.length) {
    if (card === "JK") t.leadSuit = SUITS.includes(opts.jokerSuit) ? opts.jokerSuit : (st.trump !== "N" ? st.trump : "S");
    else t.leadSuit = suitOf(card);
    if (card === callCardOf(st.trump) && opts.call && st.trickNo !== 1 && st.trickNo !== 10) {
      t.called = true;
      say(st, `${nameOf(st, p)}: 조커 콜!`);
    }
  }
  st.hands[p] = st.hands[p].filter(c => c !== card);
  t.cards.push({ p, card });
  const rec = { p, card, trickNo: st.trickNo, lead: t.leadSuit, pos: t.cards.length - 1 };
  if (rec.pos === 0 && card === "JK") rec.js = t.leadSuit;
  if (rec.pos === 0 && t.called) rec.call = true;
  (st.played ||= []).push(rec);
  if (card === "JK") st.jokerOut = true;
  // 약속 신호: 드러난 프렌드가 먼저 3·6·9를 내면 "조커 없음"
  if (t.cards.length === 1 && isSignalCard(card) && st.friend?.revealed && st.friend.idx === p && suitOf(card) !== st.trump) st.noJokerSignal = true;
  const f = st.friend;
  if (f.type === "card" && card === f.card && !f.revealed) {
    f.revealed = true;
    say(st, `🤝 ${nameOf(st, p)}님이 프렌드!`);
  }
  if (t.cards.length < N) { st.turn = (p + 1) % N; return; }

  // 판 끝
  const { who } = currentWinner(st);
  for (const x of t.cards) if (isPoint(x.card)) st.taken[who].push(x.card);
  st.lastTrick = { cards: t.cards, winner: who, trickNo: st.trickNo, called: t.called };
  (st.tricks ||= []).push({ cards: t.cards.slice(), winner: who, trickNo: st.trickNo, lead: t.leadSuit });
  if (f.type === "first" && st.trickNo === 1) {
    f.idx = who === st.contract.declarer ? null : who;
    f.revealed = true;
    say(st, f.idx === null ? "주공이 첫 판을 이겨 프렌드 없음" : `🤝 첫 판을 이긴 ${nameOf(st, who)}님이 프렌드!`);
  }
  if (st.trickNo === 10) { endDeal(st); return; }
  st.trickNo++;
  st.trick = { leader: who, cards: [], leadSuit: null, called: false };
  st.turn = who;
}

export function teamOf(st, p) {
  const d = st.contract.declarer;
  if (p === d) return "gov";
  const f = st.friend;
  if (f && f.idx === p) return "gov";
  return "opp";
}

// 점수 규칙 옵션 (없으면 꺼짐 — 예전 기보가 그대로 다시 계산되게)
//  discardCount: 주공이 버린 3장 속 점수 카드를 주공 편으로 셈
//  runBonus: 런 — 주공 편이 점수 카드 20장을 모두 먹으면 2배
//  backRun: 백런 — 야당이 이 장수 이상 먹으면 2배 (0이면 안 씀, "pledge"면 공약 연동: (20−공약)+10장)
export const BACKRUN_PLEDGE = "pledge";
// 이 판의 백런 기준 장수 (0이면 안 씀). 공약 연동: 공약 13 → 17장, 16 → 14장, 20 → 10장, 노기루다 12 → 18장
export const backRunLine = (opts, n) => {
  const b = opts?.backRun;
  if (!b) return 0;
  return b === BACKRUN_PLEDGE ? (20 - n) + 10 : b;
};
export const discardPoints = st => (st.discards || []).filter(isPoint);
function endDeal(st) {
  const d = st.contract.declarer;
  const f = st.friend;
  const fIdx = f.idx ?? null;
  const dp = st.opts?.discardCount ? discardPoints(st).length : 0;
  const got = st.taken[d].length + (fIdx !== null ? st.taken[fIdx].length : 0) + dp;
  const oppGot = st.taken.reduce((a, t, i) => a + (i === d || i === fIdx ? 0 : t.length), 0);
  const n = st.contract.n;
  const win = got >= n;
  const run = !!st.opts?.runBonus && win && got >= 20;
  const backRunAt = backRunLine(st.opts, n);
  const backRun = !!backRunAt && !win && oppGot >= backRunAt;
  const mults = [];
  if (st.contract.suit === "N") mults.push("노기루다");
  if (f.type === "none") mults.push("노프렌드");
  if (run) mults.push("런");
  if (backRun) mults.push("백런");
  const mult = 2 ** mults.length;
  const base = win ? (got - n) + (n - MIN_BID) * 2 + 1 : -(n - got);
  const V = base * mult;
  const delta = new Array(N).fill(0);
  for (let i = 0; i < N; i++) {
    if (i === d) delta[i] = fIdx !== null ? 2 * V : 4 * V;
    else if (i === fIdx) delta[i] = V;
    else delta[i] = -V;
  }
  delta.forEach((x, i) => { st.scores[i] += x; });
  st.dealResult = { declarer: d, friend: fIdx, contract: st.contract, got, win, V, delta, base, mult, mults, oppGot, discardPts: dp, run, backRun, backRunAt };
  st.history.push({ dealNo: st.dealNo, declarer: d, friend: fIdx, contract: st.contract, got, win, delta });
  say(st, `${win ? "주공 승리" : "야당 승리"} · 주공 편 ${got}장 / 공약 ${n}장${run ? " · 런!" : ""}${backRun ? " · 백런!" : ""}`);
  st.phase = "dealEnd";
}

export function matchOver(st) {
  if (st.length?.deals) return st.dealNo >= st.length.deals;
  if (st.length?.minutes) return Date.now() - st.startedAt >= st.length.minutes * 60000;
  return false;
}
// 무제한 게임 (길이 설정이 판수도 시간도 아님)
export const isUnlimited = st => !st.length?.deals && !st.length?.minutes;
// 판 끝에서 게임 끝내기 (무제한 게임의 '🏁 여기서 끝내기', 아무도 없는 탁자)
export function endMatch(st) {
  if (st.phase !== "dealEnd") return;
  st.phase = "matchEnd";
}
export function nextDeal(st) {
  if (st.phase !== "dealEnd") return;
  if (matchOver(st)) { st.phase = "matchEnd"; return; }
  newDeal(st);
}

// =====================================================================
// 🤖 컴퓨터
// =====================================================================
const sortLow = (st, cards) => cards.slice().sort((a, b) => lowKey(st, a) - lowKey(st, b));
function lowKey(st, c) {
  if (c === mightyCard(st)) return 900;
  if (c === "JK") return st.trickNo >= 10 ? 1 : 800;   // 마지막 트릭의 조커는 힘이 없으니 버릴 카드
  let k = rankOf(c);
  if (st.trump !== "N" && suitOf(c) === st.trump) k += 300;
  if (isPoint(c)) k += 50;
  return k;
}

function strength(hand, trump, fixed) {
  const m = fixed ? "S14" : mightyOf(trump);
  let s = 0;
  for (const c of hand) {
    if (c === m) s += 3;
    else if (c === "JK") s += 2.5;
    else if (trump !== "N" && suitOf(c) === trump) s += 1 + (rankOf(c) >= 13 ? 1.5 : rankOf(c) >= 11 ? 0.7 : 0.3);
    else if (rankOf(c) === 14) s += 1.2;
    else if (rankOf(c) === 13) s += 0.5;
  }
  return s;
}

export function aiAction(st, p, rand = Math.random) {
  const h = st.hands[p];
  const lvl = aiLevelOf(st, p);
  const hi = lvl === "high" || lvl === "expert";
  if (hi && st.phase === "bid") return aiBidHigh(st, p, rand);
  if (hi && st.phase === "kitty") return aiKittyHigh(st, p);
  if (hi && st.phase === "friend") return aiFriendHigh(st, p);
  if (st.phase === "bid") {
    if (canDealMiss(st, p) && rand() < 0.5) return { kind: "bid", action: "dealmiss" };
    let best = null;
    for (const s of [...SUITS, "N"]) {
      const est = Math.round(6 + strength(h, s, st.opts?.mightyFixed) * 0.85 - (s === "N" ? 1.5 : 0));
      if (!best || est > best.est) best = { suit: s, est };
    }
    // 아무도 안 불렀고 나만 남았으면 조금 무리해서라도 부름 (계속 다시 나누지 않게)
    const lastChance = !highestBid(st).best && st.bids.filter(b => b === "pass").length === N - 1;
    const cap = Math.min(best.est + (lastChance ? 3 : 0), 17);
    for (let n = MIN_BID_NT; n <= cap; n++) {
      if (bidOk(st, { suit: best.suit, n })) return { kind: "bid", action: { suit: best.suit, n } };
    }
    return { kind: "bid", action: "pass" };
  }
  if (st.phase === "kitty") {
    const pickFor = trump => {
      const m = mightyCard({ ...st, trump });
      const count = s => h.filter(c => suitOf(c) === s).length;
      const cand = h.filter(c => c !== m && c !== "JK" && (trump === "N" || suitOf(c) !== trump))
        .sort((a, b) => (isPoint(a) - isPoint(b)) || (count(suitOf(a)) - count(suitOf(b))) || (rankOf(a) - rankOf(b)));
      const pool = cand.length >= 3 ? cand : sortLow({ ...st, trump }, h);
      return pool.slice(0, 3);
    };
    const cur = st.trump, d0 = pickFor(cur);
    // 중급: 밑장을 보고 다른 기루다가 훨씬 나으면 바꿈 (공약 +2)
    if (lvl === "mid" && globalThis.__AIX?.midSwap !== 0 && st.contract.n + 2 <= MAX_BID) {
      const fixed = st.opts?.mightyFixed;
      const est = (s, d) => 6 + strength(h.filter(c => !d.includes(c)), s, fixed) * 0.85 - (s === "N" ? 1.5 : 0);
      const e0 = est(cur, d0), need = st.contract.n + 2, gap = globalThis.__AIX?.midGap ?? 1;
      let best = null;
      for (const s of [...SUITS, "N"]) {
        if (s === cur) continue;
        const d = pickFor(s), e = est(s, d);
        if (e >= need && e >= e0 + gap && (!best || e > best.e)) best = { s, d, e };
      }
      if (best) return { kind: "kitty", discards: best.d, newTrump: best.s };
    }
    return { kind: "kitty", discards: d0 };
  }
  if (st.phase === "friend") {
    const m = mightyCard({ ...st });
    const pick = [m, "JK", st.trump !== "N" ? st.trump + "14" : null, "S14", "D14", "H14", "C14"]
      .find(c => c && !h.includes(c) && !st.discards.includes(c));
    return { kind: "friend", spec: pick ? { type: "card", card: pick } : { type: "first" } };
  }
  if (st.phase === "play") return { kind: "play", ...(lvl === "basic" ? aiPlay(st, p, rand) : lvl === "expert" ? aiPlayExpert(st, p, rand) : aiPlayMid(st, p, rand)) };
  return null;
}

function aiPlay(st, p, rand) {
  const legal = legalPlays(st, p);
  const t = st.trick;
  const m = mightyCard(st);
  const iAmGov = teamOf(st, p) === "gov" || (st.friend.type === "card" && st.hands[p].includes(st.friend.card));
  const ally = q => {
    if (q === p) return true;
    const qGov = teamOf(st, q) === "gov" && (q === st.contract.declarer || st.friend.revealed);
    return iAmGov ? qGov : !qGov;
  };
  const sig = st.opts?.aiSignal;
  const isDecl = p === st.contract.declarer;
  const callC = callCardOf(st.trump);
  if (!t.cards.length) {
    // 약속 신호 (옵션): 조커 없는 프렌드는 3·6·9로 알림 / 신호를 받은 주공은 조커 콜
    if (sig && st.trickNo >= 2 && st.trickNo <= 9 && !st.jokerOut) {
      if (isDecl && st.noJokerSignal && legal.includes(callC)) return { card: callC, opts: { call: true } };
      if (!isDecl && teamOf(st, p) === "gov" && st.friend.revealed && !st.hands[p].includes("JK") && !st.noJokerSignal) {
        const s9 = sortLow(st, legal.filter(c => isSignalCard(c) && suitOf(c) !== st.trump && !isPoint(c)));
        if (s9.length) return { card: s9[0] };
      }
    }
    // 먼저 낼 때
    let card;
    // 9번째 트릭: 조커를 10번째(힘 없음)까지 들고 있지 않음
    if (st.trickNo === 9 && legal.includes("JK")) {
      const cnt = s => st.hands[p].filter(c => suitOf(c) === s).length;
      const js = iAmGov && st.trump !== "N" ? st.trump : SUITS.slice().sort((a, b) => cnt(b) - cnt(a))[0];
      return { card: "JK", opts: { jokerSuit: js } };
    }
    // 야당: 조커가 아직 안 나왔고 내게 조커가 없으면 콜 카드로 조커를 빼냄
    if (!iAmGov && st.trickNo >= 2 && st.trickNo <= 9 && !st.jokerOut && legal.includes(callC)
        && !st.hands[p].includes("JK") && (st.friend.type === "card" && st.friend.card === "JK" ? true : rand() < 0.7)) {
      return { card: callC, opts: { call: true } };
    }
    const trumps = legal.filter(c => st.trump !== "N" && suitOf(c) === st.trump && c !== m);
    const aces = legal.filter(c => rankOf(c) === 14 && c !== m && suitOf(c) !== st.trump);
    if (iAmGov && st.trickNo > 1 && trumps.length >= 2) card = trumps.sort((a, b) => rankOf(b) - rankOf(a))[0];
    else if (aces.length) card = aces[0];
    else {
      const plain = legal.filter(c => c !== "JK" && c !== m && (iAmGov ? c !== callC || st.jokerOut : true));
      const pool = plain.length ? plain : legal;
      const cnt = s => pool.filter(c => suitOf(c) === s).length;
      card = pool.slice().sort((a, b) => (cnt(suitOf(b)) - cnt(suitOf(a))) || (lowKey(st, a) - lowKey(st, b)))[0];
    }
    const opts = {};
    if (card === "JK") {
      const cnt = s => st.hands[p].filter(c => suitOf(c) === s).length;
      opts.jokerSuit = SUITS.slice().sort((a, b) => cnt(b) - cnt(a))[0];
    }
    // 주공 편은 자기 편 조커를 뺏지 않도록 콜하지 않음 (신호 옵션은 위에서 따로)
    if (card === callC && !st.hands[p].includes("JK")) opts.call = !iAmGov && !st.jokerOut;
    return { card, opts };
  }
  const { who, best } = currentWinner(st);
  const pts = t.cards.filter(x => isPoint(x.card)).length;
  const last = t.cards.length === N - 1;
  // 신호를 받은 주공: 이 트릭을 이겨서 다음에 조커 콜을 하러 감
  if (sig && isDecl && st.noJokerSignal && !st.jokerOut && st.hands[p].includes(callC) && st.trickNo < 9) {
    const w = sortLow(st, legal.filter(c => power(st, c) > best && c !== "JK"));
    if (w.length) return { card: w[0] };
  }
  // 9번째 트릭에 힘 있는 조커가 있으면 지금 씀 (10번째엔 힘이 없음)
  if (st.trickNo === 9 && legal.includes("JK") && jokerActive(st) && !t.called && power(st, "JK") > best) return { card: "JK" };
  if (ally(who) && (last || best >= 900)) {
    // 우리 편이 이기고 있으면 점수 카드를 얹어 줌
    const give = sortLow(st, legal.filter(c => isPoint(c) && power(st, c) <= best && c !== m && c !== "JK"));
    if (give.length) return { card: give[give.length - 1] };
    return { card: sortLow(st, legal)[0] };
  }
  if (ally(who)) return { card: sortLow(st, legal)[0] };
  // 상대가 이기고 있을 때: 점수 카드가 1장이라도 걸리거나 후반이면 마이티·조커도 씀
  const big = pts >= 1 || st.trickNo >= 8;
  const winners = sortLow(st, legal.filter(c => power(st, c) > best))
    .filter(c => (c !== m && c !== "JK") || big);
  if (winners.length) return { card: winners[0] };
  const dump = sortLow(st, legal.filter(c => !isPoint(c)));
  return { card: (dump.length ? dump : sortLow(st, legal))[0] };
}

// 컴퓨터 실력: basic(초급) / mid(중급). 시험용으로 자리별 실력(st.aiSeats)도 받음
export const AI_LEVELS = { basic: "초급", mid: "중급", high: "고급", expert: "최고급" };
export const aiLevelOf = (st, p) => st.aiSeats?.[p] || st.opts?.aiLevel || "mid";

// ---------------------------------------------------------------------
// 중급: 나온 카드 기억 + 편 판단 + 자리 순서를 보고 냄 (다른 사람 패는 보지 않음)
// ---------------------------------------------------------------------
export function memoryOf(st, p) {
  const played = st.played || [];
  const seen = new Set(played.map(x => x.card));
  for (const c of st.hands[p]) seen.add(c);
  if (p === st.contract.declarer) for (const c of st.discards) seen.add(c);
  const m = mightyCard(st);
  // 무늬가 떨어진 사람: 그 무늬가 선인데 다른 무늬를 냄 (마이티·조커는 언제든 낼 수 있으니 제외)
  const void_ = Array.from({ length: N }, () => new Set());
  for (const x of played) {
    if (x.pos === 0 || !x.lead) continue;
    if (x.card === "JK" || x.card === m) continue;
    if (suitOf(x.card) !== x.lead) void_[x.p].add(x.lead);
  }
  const unseen = fullDeck().filter(c => !seen.has(c));
  const trump = st.trump;
  const trumpsOut = trump && trump !== "N" ? unseen.filter(c => suitOf(c) === trump && c !== m).length : 0;
  // 이 카드가 그 무늬에서 남은 것 중 가장 높은지
  const isBoss = c => {
    if (c === m) return true;
    if (c === "JK") return false;
    const s = suitOf(c);
    return !unseen.some(u => u !== m && suitOf(u) === s && rankOf(u) > rankOf(c));
  };
  return { seen, unseen, void_, trumpsOut, isBoss, mightyGone: seen.has(m) && !st.hands[p].includes(m),
    callGone: seen.has(callCardOf(trump)) && !st.hands[p].includes(callCardOf(trump)) };
}

// 각 사람이 내 편인지: "ally" / "enemy" / "unknown"(숨은 프렌드일 수도 있는 사람)
export function sidesOf(st, p) {
  const d = st.contract.declarer, f = st.friend;
  const iAmSecretFriend = f.type === "card" && !f.revealed && st.hands[p].includes(f.card);
  const iAmGov = p === d || (f.revealed && f.idx === p) || iAmSecretFriend;
  const friendKnown = f.type === "none" || f.revealed || (f.type === "first" && st.trickNo > 1);
  // 숨은 프렌드 추리: 주공이 이기는 트릭에 점수 카드를 얹어 준 사람
  const sus = new Array(N).fill(0);
  for (const t of st.tricks || []) {
    if (t.winner !== d) continue;
    for (const x of t.cards) if (x.p !== d && isPoint(x.card) && x.pos !== 0) sus[x.p] += 1;
  }
  // 확실한 추리: 프렌드 카드를 가질 수 없는 사람 (그 무늬가 떨어짐 / 조커 콜에 조커를 안 냄)
  let fGuess = null;
  if (!friendKnown && !iAmSecretFriend && f.type === "card") {
    const fc = f.card, m = mightyCard(st), calledT = new Set();
    for (const x of st.played || []) if (x.pos === 0 && x.call) calledT.add(x.trickNo);
    const notF = new Array(N).fill(false);
    notF[d] = true;
    for (const x of st.played || []) {
      if (x.pos === 0) continue;
      if (fc === "JK") { if (calledT.has(x.trickNo) && x.card !== "JK" && x.card !== m) notF[x.p] = true; }
      else if (x.lead && suitOf(fc) === x.lead && suitOf(x.card) !== x.lead && x.card !== "JK") notF[x.p] = true;
    }
    if (p !== d) notF[p] = true;                                  // 나는 아님 (내가 가졌으면 위에서 이미 처리)
    const cand = [0, 1, 2, 3, 4].filter(q => !notF[q]);
    fGuess = { notF, one: cand.length === 1 ? cand[0] : null };
  }
  return Array.from({ length: N }, (_, q) => {
    if (q === p) return "ally";
    if (q === d) return iAmGov ? "ally" : "enemy";
    if (fGuess && q !== d) {
      if (fGuess.one === q) return iAmGov ? "ally" : "enemy";
      if (fGuess.notF[q]) return iAmGov ? "enemy" : "ally";
    }
    if (friendKnown) {
      const qGov = f.type !== "none" && f.idx === q;
      return qGov === iAmGov ? "ally" : "enemy";
    }
    if (iAmSecretFriend) return "enemy";            // 나 말고는 모두 야당
    if (iAmGov) return "unknown";                     // 주공: 누가 프렌드인지 모름
    // 야당: 주공 편일 낌새가 짙으면 상대로 봄
    const maxSus = Math.max(...sus.filter((_, i) => i !== p && i !== d));
    return sus[q] >= 2 && sus[q] === maxSus ? "enemy" : "unknown";
  });
}

function aiPlayMid(st, p, rand) {
  const legal = legalPlays(st, p);
  const t = st.trick;
  const m = mightyCard(st);
  const callC = callCardOf(st.trump);
  const mem = memoryOf(st, p);
  const side = sidesOf(st, p);
  const iAmGov = p === st.contract.declarer || side[st.contract.declarer] === "ally";
  const isDecl = p === st.contract.declarer;
  const sig = st.opts?.aiSignal;
  const hasJK = st.hands[p].includes("JK");
  const trump = st.trump !== "N" ? st.trump : null;
  const order = [];                      // 아직 낼 사람들 (나 다음부터)
  for (let k = t.cards.length + 1; k < N; k++) order.push((t.leader + k) % N);
  const after = order.filter(q => q !== p);
  const enemyAfter = after.some(q => side[q] !== "ally");

  // ---------- 먼저 낼 때 ----------
  if (!t.cards.length) {
    if (sig && st.trickNo >= 2 && st.trickNo <= 9 && !st.jokerOut) {
      if (isDecl && st.noJokerSignal && legal.includes(callC)) return { card: callC, opts: { call: true } };
      if (!isDecl && st.friend.revealed && st.friend.idx === p && !hasJK && !st.noJokerSignal) {
        const s9 = sortLow(st, legal.filter(c => isSignalCard(c) && suitOf(c) !== st.trump && !isPoint(c)));
        if (s9.length) return { card: s9[0] };
      }
    }
    const jokerSuitFor = () => {
      if (iAmGov && trump && mem.trumpsOut > 0) return trump;            // 조커로 선을 잡아 기루다를 부름
      const cnt = s => st.hands[p].filter(c => suitOf(c) === s).length;
      return SUITS.slice().sort((a, b) => cnt(b) - cnt(a))[0];
    };
    // 조커: 9번째엔 반드시, 주공 편은 콜 카드가 남아 있으면 중반(4~7)에 먼저 씀
    if (legal.includes("JK") && jokerActive(st)) {
      if (st.trickNo === 9) return { card: "JK", opts: { jokerSuit: jokerSuitFor() } };
      // D1 조커 타임: 주공은 바깥에 기루다가 남아 있으면 2~8트릭에 조커로 선을 내고 기루다를 불러 뺌
      //  (콜 카드를 들고 있으면 제외 · 전술 연구 ① · 손잡이 __AIX.d1)
      if ((globalThis.__AIX?.d1 ?? 1) && isDecl && trump && mem.trumpsOut > 0 && st.trickNo <= 8 && !legal.includes(callC)) {
        return { card: "JK", opts: { jokerSuit: trump } };
      }
      if (iAmGov && !mem.callGone && st.trickNo >= 4 && st.trickNo <= 7 && !legal.includes(callC)) {
        return { card: "JK", opts: { jokerSuit: jokerSuitFor() } };
      }
      // J8: 8트릭에 선이면 조커를 씀 — 9트릭에 선을 다시 잡는다는 보장이 없고 10트릭 조커는 힘이 없음
      //  (ryu방 12-02 복기: 프렌드가 아끼다 마지막까지 들고 감 · 손잡이 __AIX.j8)
      //  부르는 무늬는 내 손에 가장 많은 무늬 (기루다를 부르면 오히려 손해였음)
      if ((globalThis.__AIX?.j8 ?? 1) && st.trickNo === 8) {
        const cnt = s => st.hands[p].filter(c => c !== "JK" && suitOf(c) === s).length;
        return { card: "JK", opts: { jokerSuit: SUITS.slice().sort((a, b) => cnt(b) - cnt(a))[0] } };
      }
    }
    // 야당: 조커가 안 나왔고 내게 없으면 콜 카드로 빼냄
    if (!iAmGov && st.trickNo >= 2 && st.trickNo <= 9 && !st.jokerOut && legal.includes(callC) && !hasJK) {
      return { card: callC, opts: { call: true } };
    }
    const declVoid = mem.void_[st.contract.declarer];
    const enemies = [0, 1, 2, 3, 4].filter(q => side[q] === "enemy");
    const enemyVoid = s => enemies.some(q => mem.void_[q].has(s));
    const plainOf = arr => arr.filter(c => c !== "JK" && c !== m && !(c === callC && iAmGov && !st.jokerOut));
    // FP 넘겨주기: 프렌드가 2~8트릭에 선을 잡으면 자기 기루다로 기루다를 빼러 가지 않고,
    //  약한 기루다(점수 아닌 것)를 내서 주공에게 선을 넘김 — 주공이 기루다가 떨어졌으면 안 함
    //  (류 전문위원 지적 12-03, 고급 2만 판 주공 편 +0.044 · 보조 보스 먼저 치고 넘기기는 −0.001 · 손잡이 __AIX.fp)
    const passT = sortLow(st, legal.filter(c => trump && suitOf(c) === trump && c !== m && c !== callC && !isPoint(c)));
    if ((globalThis.__AIX?.fp ?? 1) && iAmGov && !isDecl && st.trickNo >= 2 && st.trickNo <= 8 && trump
        && mem.trumpsOut > 0 && passT.length && !mem.void_[st.contract.declarer].has(trump)) return { card: passT[0] };
    if (iAmGov) {
      // 기루다 빼기: 다른 사람 손에 기루다가 남아 있는 동안만
      const myTrumps = legal.filter(c => trump && suitOf(c) === trump && c !== m);
      if (st.trickNo > 1 && trump && mem.trumpsOut > 0 && myTrumps.length >= 2) {
        const bosses = myTrumps.filter(mem.isBoss);
        if (bosses.length) return { card: bosses.sort((a, b) => rankOf(b) - rankOf(a))[0] };
        if (myTrumps.length >= 3) return { card: sortLow(st, myTrumps)[0] };
      }
      // 제일 높은 카드(보스)부터: 상대가 잘라 먹을 무늬는 피함 (상대 기루다가 남았을 때)
      const safe = c => !(mem.trumpsOut > 0 && enemyVoid(suitOf(c)));
      const boss = plainOf(legal).filter(c => (!trump || suitOf(c) !== trump) && mem.isBoss(c) && safe(c));
      if (boss.length) return { card: boss.sort((a, b) => rankOf(b) - rankOf(a))[0] };
    } else {
      // 야당: 보스 카드, 단 주공이 떨어진 무늬는 피함
      const boss = plainOf(legal).filter(c => (!trump || suitOf(c) !== trump) && mem.isBoss(c) && !(declVoid.has(suitOf(c)) && mem.trumpsOut > 0));
      if (boss.length) return { card: boss.sort((a, b) => rankOf(b) - rankOf(a))[0] };
    }
    // 그 밖: 점수 카드가 아닌 낮은 카드, 상대가 잘라 먹을 무늬는 피함
    let pool = plainOf(legal);
    if (!pool.length) pool = legal.slice();
    const risky = s => (iAmGov ? enemyVoid(s) : declVoid.has(s)) && mem.trumpsOut > 0;
    const ranked = pool.slice().sort((a, b) =>
      (risky(suitOf(a)) - risky(suitOf(b))) || (isPoint(a) - isPoint(b))
      || ((trump && suitOf(a) === trump) - (trump && suitOf(b) === trump)) || (lowKey(st, a) - lowKey(st, b)));
    const card = ranked[0];
    const opts = {};
    if (card === "JK") opts.jokerSuit = jokerSuitFor();
    if (card === callC && !hasJK) opts.call = !iAmGov && !st.jokerOut;
    return { card, opts };
  }

  // ---------- 따라 낼 때 ----------
  const { who, best } = currentWinner(st);
  const pts = t.cards.filter(x => isPoint(x.card)).length;
  const last = !after.length;
  const winSide = side[who];
  const winCard = t.cards.find(x => x.p === who).card;
  if (sig && isDecl && st.noJokerSignal && !st.jokerOut && st.hands[p].includes(callC) && st.trickNo < 9) {
    const w = sortLow(st, legal.filter(c => power(st, c) > best && c !== "JK"));
    if (w.length) return { card: w[0] };
  }
  const jkLive = legal.includes("JK") && jokerActive(st) && power(st, "JK") > best;
  // 9번째 트릭: 조커가 10번째(힘 없음)에 남지 않게 지금 씀
  //  J9: 같은 편이 이기는 중이어도, 이길 수 없어도 무조건 냄 (손잡이 __AIX.j9 — 0이면 예전처럼 이길 때만)
  if (st.trickNo === 9 && legal.includes("JK") && ((globalThis.__AIX?.j9 ?? 1) ? !t.called || jkLive : jkLive)) return { card: "JK" };
  // 프렌드: 주공이 물패로 선을 냈고 이미 점수 카드가 깔렸으면 조커·마이티로 받아 줌
  // (점수 없이 미리 받아 주거나, 점수 없이 상대가 넘어섰을 때 받는 방식은 시뮬레이션에서 손해라 쓰지 않음)
  const d = st.contract.declarer;
  if (iAmGov && !isDecl && t.cards[0].p === d && st.trickNo >= 2 && st.trickNo <= 8 && enemyAfter) {
    const leadC = t.cards[0].card;
    const water = leadC !== "JK" && leadC !== m && !isPoint(leadC) && (!trump || suitOf(leadC) !== trump) && !mem.isBoss(leadC);
    if (water && pts >= 1) {
      const mOk = legal.includes(m) && power(st, m) > best;
      // 조커는 10번째에 힘이 없고 콜 당할 수 있으니 먼저 씀. 마이티가 아직 숨어 있으면 마이티를 써서 확실히
      if (jkLive && (mem.mightyGone || !mOk)) return { card: "JK" };
      if (mOk) return { card: m };
      if (jkLive) return { card: "JK" };
    }
  }
  // 지금 이기는 카드가 끝까지 버틸지 (뒤에 상대가 있으면 보스여야 함)
  const holds = (c, pw) => {
    if (last || !enemyAfter || c === m) return true;
    if (c === "JK") return mem.mightyGone;
    if (!mem.isBoss(c)) return false;
    if (pw >= 500) return true;                                       // 가장 높은 기루다
    // 가장 높은 보통 카드: 뒤의 상대가 이 무늬가 떨어져 잘라 먹을 수 있으면 불안
    return mem.trumpsOut === 0 || after.every(q => side[q] === "ally" || !mem.void_[q].has(t.leadSuit));
  };
  // J8f: 8트릭에 따라 낼 때 조커가 이길 수 있고 끝까지 버티면(뒤에 마이티 가진 상대가 없을 때) 씀
  //  상대·모르는 사람이 이기는 중이거나, 같은 편이 이기는 중이지만 불안하고 점수가 걸렸을 때 (손잡이 __AIX.j8f)
  const J8F = globalThis.__AIX?.j8f ?? 2;
  if (J8F && st.trickNo === 8 && jkLive && (holds("JK", 900) || st.hands[p].includes(m))
      && (J8F === 1 ? (winSide !== "ally" || (pts >= 1 && !holds(winCard, best)))
        : J8F === 2 ? pts >= 1 && (winSide !== "ally" || !holds(winCard, best))
        : pts >= 1 && winSide === "enemy")) return { card: "JK" };
  if (winSide === "ally") {
    const winHolds = holds(winCard, best);
    if (winHolds) {
      // 우리 편이 확실히 이기면 점수 카드를 얹음
      const give = sortLow(st, legal.filter(c => isPoint(c) && power(st, c) <= best && c !== m && c !== "JK"));
      // 기루다는 아껴 두고(나중에 잘라 이김), 기루다가 아닌 점수 카드 중 높은 것을 얹음
      // 탈그림: 나중에 혼자 이길 보스(보조 A 등)는 남기고, 대세와 상관없는 그림부터 얹음
      //  (류 전문위원 지적, 같은 패 1만 판 +0.056 · 손잡이 __AIX.tg: 0이면 예전처럼 가장 높은 그림)
      const plainGive = give.filter(c => !trump || suitOf(c) !== trump);
      const notBoss = (globalThis.__AIX?.tg ?? 1) ? plainGive.filter(c => !mem.isBoss(c)) : [];
      if (notBoss.length) return { card: notBoss.sort((a, b) => rankOf(a) - rankOf(b)).at(-1) };
      if (plainGive.length) return { card: plainGive.sort((a, b) => rankOf(a) - rankOf(b)).at(-1) };
    }
    // DC 받쳐 주기: 같은 편이 약한 카드로 이기는 중인데 뒤에 상대가 남았고 점수가 걸렸으면,
    //  끝까지 버틸 가장 낮은 카드로 덮어 선을 가져옴 (조커는 쓰지 않고, 마이티는 8트릭부터)
    //  (류 전문위원 "프렌드가 적극적으로 판을 이겨 줘야" 12-03, 고급 2만 판 주공 편 +0.146 · 손잡이 __AIX.dc)
    if ((globalThis.__AIX?.dc ?? 1) && !winHolds && pts + after.length * 0.4 >= 1) {
      const cover = sortLow(st, legal.filter(c => c !== "JK" && (c !== m || st.trickNo >= 8)
        && power(st, c) > best && holds(c, power(st, c))));
      if (cover.length) return { card: cover[0] };
    }
    const low = sortLow(st, legal.filter(c => c !== m && c !== "JK" && !isPoint(c)));
    return { card: (low.length ? low : sortLow(st, legal))[0] };
  }
  // 상대 또는 모르는 사람이 이기는 중
  const worth = pts + after.length * 0.4;                       // 아직 더 걸릴 점수 기대치
  const bigTrick = pts >= 2 || (pts >= 1 && st.trickNo >= 8) || (isPoint(winCard) && rankOf(winCard) >= 13)
    || (iAmGov && hasJK && !mem.callGone && st.trickNo >= 4 && pts >= 1);
  const cand = sortLow(st, legal.filter(c => power(st, c) > best));
  const hasSafeDump = legal.some(c => !isPoint(c) && c !== m && c !== "JK");
  // O1b: 야당은 주공 편이 이기는 트릭에 점수가 1장 이상이면(8트릭까지) 조커로 뺏음 (전술 연구 ① · 손잡이 __AIX.o1b)
  const oppGrab = (globalThis.__AIX?.o1b ?? 1) && !iAmGov && winSide === "enemy" && pts >= 1 && st.trickNo <= 8;
  for (const c of cand) {
    const pw = power(st, c);
    if (c === m) {
      // F3: 숨은 프렌드는 점수 1장 이하면 8트릭 전엔 마이티로 잡지 않음 (전술 연구 ② · 손잡이 __AIX.f3)
      if ((globalThis.__AIX?.f3 ?? 1) && iAmGov && !isDecl && !st.friend.revealed && pts < 2 && st.trickNo < 8) continue;
      if (bigTrick || (pts >= 1 && last) || st.trickNo >= 8) return { card: c };
      continue;
    }
    if (c === "JK") {
      if (!bigTrick && !(pts >= 1 && last) && !oppGrab) continue;
      // 마이티가 아직 안 나왔고 뒤에 상대가 있으면 조커는 점수가 클 때만 (O1b로 뺏을 때는 따지지 않음)
      if (!oppGrab && !mem.mightyGone && enemyAfter && !st.hands[p].includes(m) && pts < 3 && st.trickNo < 8) continue;
      return { card: c };
    }
    // 보통 카드: 모르는 사람이 이기는 중이면 점수가 걸렸을 때만 뺏음
    if (winSide === "unknown" && pts === 0 && !last) continue;
    // R1: 선 무늬가 없을 때 점수 없는 트릭은 8트릭 전엔 기루다로 자르지 않음, 덧자르기는 제외 (전술 연구 ③ · 손잡이 __AIX.r1)
    if (globalThis.__AIX?.r1 ?? 1) {
      const isRuff = trump && suitOf(c) === trump && t.leadSuit !== trump;
      const isOver = isRuff && suitOf(winCard) === trump && winCard !== m;
      if (isRuff && !isOver && pts === 0 && st.trickNo < 8) continue;
    }
    // 뺏길 점수 카드로는 이기려 하지 않음 — 단, 버릴 카드도 모두 점수 카드뿐이면 이기는 쪽을 택함
    // 단, 주공 편은 7트릭부터 점수가 걸렸으면 점수 카드로라도 잡음 (끝판엔 아낄 이유가 적음)
    const lateGrab = iAmGov && st.trickNo >= 7 && pts >= 1;
    if (isPoint(c) && !holds(c, pw) && hasSafeDump && !lateGrab) continue;
    if (holds(c, pw) || worth >= 1) return { card: c };
  }
  // 못 이기면: 점수 카드를 아끼고 가장 쓸모없는 카드를 버림
  const dump = sortLow(st, legal.filter(c => !isPoint(c) && c !== m && c !== "JK"));
  if (dump.length) return { card: dump[0] };
  const nonBig = sortLow(st, legal.filter(c => c !== m && c !== "JK"));
  return { card: (nonBig.length ? nonBig : sortLow(st, legal))[0] };
}

// ---------------------------------------------------------------------
// 고급: 공약·주공 판단 (중급 카드 내기 + 기대 점수로 공약)
// 패 특징으로 "주공 편이 먹을 점수 카드 장수"를 어림 — 컴퓨터끼리 12,500판 결과로 맞춘 식
// ---------------------------------------------------------------------
const W = { c: 6.79, mighty: 1.672, joker: 2.004, tlen: 0.728, tlen2: 0.358, tA: 0.911, tK: 0.861, tQ: 0.66, tJ: 0.353,
  sA: 1.129, sK: 0.61, void: 0.629, single: 0.341, nt: 1.796, pts: 0.075 };
const SD = 3.0;
function handFeats(hand, s, fixed) {
  const m = fixed ? "S14" : mightyOf(s === "N" ? "N" : s);
  const has = c => hand.includes(c);
  const cnt = t => hand.filter(c => c !== m && c !== "JK" && suitOf(c) === t).length;
  const f = { mighty: has(m) ? 1 : 0, joker: has("JK") ? 1 : 0, pts: hand.filter(isPoint).length };
  if (s !== "N") {
    const L = cnt(s);
    const side = SUITS.filter(t => t !== s);
    Object.assign(f, { tlen: L, tlen2: Math.max(0, L - 4), tA: has(s + "14") && s + "14" !== m ? 1 : 0, tK: has(s + "13") ? 1 : 0,
      tQ: has(s + "12") ? 1 : 0, tJ: has(s + "11") ? 1 : 0, sA: side.filter(t => has(t + "14") && t + "14" !== m).length,
      sK: side.filter(t => has(t + "13")).length, void: side.filter(t => cnt(t) === 0).length * (L >= 3 ? 1 : 0),
      single: side.filter(t => cnt(t) === 1).length * (L >= 3 ? 1 : 0), nt: 0 });
  } else {
    Object.assign(f, { tlen: 0, tlen2: 0, tA: 0, tK: 0, tQ: 0, tJ: 0, sA: SUITS.filter(t => has(t + "14") && t + "14" !== m).length,
      sK: SUITS.filter(t => has(t + "13")).length, void: 0, single: SUITS.filter(t => cnt(t) <= 1).length, nt: 1 });
  }
  return f;
}
export const expectGot = (hand, s, fixed) => { const f = handFeats(hand, s, fixed); return Object.keys(W).reduce((a, k) => a + W[k] * (k === "c" ? 1 : f[k] || 0), 0); };
// 주공이 받을 점수의 기댓값 (먹을 장수가 정규분포라고 보고)
// opts(판 규칙)를 주면 백런 2배도 셈. 런 2배는 넣으면 오히려 손해라(같은 패 2만 판 −0.05) 기본은 백런만
//  (실험 손잡이 __AIX.rr: false 안 씀 · "back" 백런만 · "run" 런만 · true 둘 다)
function bidEV(E, suit, n, noFriend = false, opts = null) {
  const mult = (suit === "N" ? 2 : 1) * (noFriend ? 2 : 1);
  const rr = opts && (globalThis.__AIX?.rr ?? "back");
  const brAt = backRunLine(opts, n);
  let ev = 0, tot = 0;
  for (let g = 0; g <= 20; g++) {
    const pr = Math.exp(-((g - E) ** 2) / (2 * SD * SD));
    let m = mult;
    if (rr && rr !== "back" && opts.runBonus && g >= 20) m *= 2;
    if (rr && rr !== "run" && brAt && g < n && 20 - g >= brAt) m *= 2;
    const V = (g >= n ? (g - n) + (n - MIN_BID) * 2 + 1 : -(n - g)) * m;
    ev += pr * V * (noFriend ? 4 : 2); tot += pr;
  }
  return ev / tot;
}
// 사람이 공약을 부른 판: 그 사람 손에 좋은 패가 있다는 뜻 → 내가 먹을 장수를 낮춰 봄
// (실전 기보 87판: 사람이 공약한 판은 컴퓨터 주공이 예상보다 1.2장 덜 먹음, 안 한 판은 예상대로)
// 사람이 탁자에 있는데 공약은 안 한 판도 0.5장 낮춤 (실전 기보 216판 중 컴퓨터 주공 119판: 사람이 공약한 판은 −1장으로
//  잘 맞고(−0.05), 사람이 있고 공약 안 한 판은 예상보다 0.45장 덜 먹음 · 12-01 · 손잡이 __AIX.penAny)
const humanPenalty = (st, p) => {
  const per = globalThis.__AIX?.pen ?? 1.0;
  const log = st.bidLog || st.bids.map((a, i) => ({ p: i, a }));
  if (log.some(b => b.p !== p && b.a && b.a !== "pass" && b.a !== "dealmiss" && !st.players[b.p].ai)) return per;
  return st.players.some((x, q) => q !== p && !x.ai) ? (globalThis.__AIX?.penAny ?? 0.5) : 0;
};
function aiBidHigh(st, p, rand) {
  const h = st.hands[p], fixed = st.opts?.mightyFixed;
  if (canDealMiss(st, p) && rand() < 0.5) return { kind: "bid", action: "dealmiss" };
  const lastChance = !highestBid(st).best && st.bids.filter(b => b === "pass").length === N - 1;
  let best = null;
  const pen = humanPenalty(st, p);
  for (const s of [...SUITS, "N"]) {
    const E = expectGot(h, s, fixed) - pen;
    for (let n = s === "N" ? MIN_BID_NT : MIN_BID; n <= MAX_BID; n++) {
      if (!bidOk(st, { suit: s, n })) continue;
      const ev = bidEV(E, s, n, false, st.opts);
      if (!best || ev > best.ev) best = { suit: s, n, ev };
    }
  }
  let passV = 0;
  const hb = highestBid(st);
  if (hb.best && hb.who !== p) {
    // 경쟁 공약: 패스하면 그 사람이 주공 — 공약보다 조금 모자라게 먹는다고 봄 (컴퓨터처럼 세게 부르는 상대에 맞춘 값)
    const theirV = bidEV(hb.best.n - 0.5, hb.best.suit, hb.best.n, false, st.opts) / 2;
    passV = -0.6 * theirV;
  }
  if (best && (best.ev > passV || lastChance)) return { kind: "bid", action: { suit: best.suit, n: best.n } };
  return { kind: "bid", action: "pass" };
}
// 주공: 13장 중 버릴 3장 + 기루다 바꾸기(+2장)를 기대 점수로 고름
// 버린 점수 카드 1장당: 기본 규칙이면 2.0장 손해(사실상 안 버림), "버린 점수 카드를 주공 편으로 셈"이면 0.3장 이득
//  (같은 패 2만 판 맞붙이기: 예전 0.35 손해 대비 기본 +0.038, 셈 옵션 +0.51 · 손잡이 __AIX.dpen / __AIX.dbon)
function bestDiscards(hand, s, fixed, opts) {
  const per = opts?.discardCount ? -(globalThis.__AIX?.dbon ?? 0.3) : (globalThis.__AIX?.dpen ?? 2.0);
  const m = fixed ? "S14" : mightyOf(s === "N" ? "N" : s);
  let best = null;
  for (let i = 0; i < hand.length; i++) for (let j = i + 1; j < hand.length; j++) for (let k = j + 1; k < hand.length; k++) {
    const d = [hand[i], hand[j], hand[k]];
    if (d.includes(m) || d.includes("JK")) continue;
    const rest = hand.filter(c => !d.includes(c));
    const sc = expectGot(rest, s, fixed) - per * d.filter(isPoint).length;
    if (!best || sc > best.sc) best = { d, sc, E: sc - 1 };      // 남은 3장을 이미 받았으니 1장만큼 덜어 냄
  }
  return best;
}
function aiKittyHigh(st, p) {
  const h = st.hands[p], fixed = st.opts?.mightyFixed, n = st.contract.n, cur = st.contract.suit;
  let pick = { ...bestDiscards(h, cur, fixed, st.opts), suit: cur };
  const pen = humanPenalty(st, p);
  pick.ev = bidEV(pick.E - pen, cur, n, false, st.opts);
  if (n + 2 <= MAX_BID) {
    for (const s of [...SUITS, "N"]) {
      if (s === cur) continue;
      const b = bestDiscards(h, s, fixed, st.opts);
      const ev = bidEV(b.E - pen, s, n + 2, false, st.opts);
      if (ev > pick.ev + 1) pick = { ...b, suit: s, ev };
    }
  }
  return { kind: "kitty", discards: pick.d, newTrump: pick.suit !== cur ? pick.suit : null };
}
function aiFriendHigh(st, p) {
  const h = st.hands[p], fixed = st.opts?.mightyFixed, n = st.contract.n, s = st.contract.suit;
  const E = expectGot(h, s, fixed) - 1;
  // 아주 강한 패면 노프렌드(점수 2배) — 프렌드 몫만큼(약 3.5장) 덜 먹는다고 봄
  if (bidEV(E - 3.5, s, n, true, st.opts) > bidEV(E, s, n, false, st.opts) + 2) return { kind: "friend", spec: { type: "none" } };
  const m = mightyCard(st);
  const pick = [m, "JK", s !== "N" ? s + "14" : null, s !== "N" ? s + "13" : null, "S14", "D14", "H14", "C14"]
    .find(c => c && !h.includes(c) && !st.discards.includes(c));
  return { kind: "friend", spec: pick ? { type: "card", card: pick } : { type: "first" } };
}

// ---------------------------------------------------------------------
// 최고급: 그 사람이 아는 정보(나온 카드·떨어진 무늬·프렌드)만으로 남은 패를 여러 번 다시 나누고,
// 낼 수 있는 카드마다 끝까지 둬 봐서(고급 컴퓨터끼리) 평균 점수가 가장 높은 카드를 냄
// 남의 패를 보지 않음. 시간이 정해져 있어 휴대폰에서도 한 수에 1초를 넘지 않게 함
// ---------------------------------------------------------------------
const EXPERT = { worlds: 96, ms: 700, margin: 0.4 };   // 표본 24 → 96번: 같은 패 맞붙이기 +0.49 (11-30)
const clone = o => (typeof structuredClone === "function" ? structuredClone(o) : JSON.parse(JSON.stringify(o)));
function sampleWorld(S, p, rand) {
  const Wd = clone(S);
  const mem = memoryOf(S, p);
  const m = mightyCard(S);
  const d = S.contract.declarer;
  const played = new Set((S.played || []).map(x => x.card));
  const known = new Set([...S.hands[p], ...played, ...(p === d ? S.discards : [])]);
  const pool = fullDeck().filter(c => !known.has(c));
  const slots = [];
  for (let q = 0; q < N; q++) if (q !== p) slots.push({ q, cap: S.hands[q].length, cards: [] });
  if (p !== d) slots.push({ q: "discard", cap: S.discards.length, cards: [] });
  const f = S.friend;
  const fCard = f.type === "card" && !f.revealed && !S.hands[p].includes(f.card) ? f.card : null;
  // 조커 콜에 조커를 안 낸 사람은 조커가 없음
  const calledT = new Set((S.played || []).filter(x => x.pos === 0 && x.call).map(x => x.trickNo));
  const noJK = new Set((S.played || []).filter(x => x.pos !== 0 && calledT.has(x.trickNo) && x.card !== "JK" && x.card !== m).map(x => x.p));
  const ok = (slot, c) => {
    if (slot.cards.length >= slot.cap) return false;
    if (c === fCard && (slot.q === "discard" || slot.q === d)) return false;
    if (slot.q === "discard") return true;
    if (c === "JK") return !noJK.has(slot.q);
    if (c === m) return true;
    return !mem.void_[slot.q].has(suitOf(c));
  };
  for (let tries = 0; tries < 30; tries++) {
    slots.forEach(x => (x.cards = []));
    const cards = pool.slice().sort(() => rand() - 0.5)
      .sort((a, b) => slots.filter(x => ok(x, b)).length - slots.filter(x => ok(x, a)).length);
    let fail = false;
    for (const c of cards) {
      const can = slots.filter(x => ok(x, c));
      if (!can.length) { fail = true; break; }
      // 버린 3장은 점수 카드·조커·마이티·기루다일 가능성을 낮게 봄 (사람도 컴퓨터도 낮은 카드를 버림 · 손잡이 __AIX.dw)
      const dw = (c === "JK" || c === m || isPoint(c) || (S.trump !== "N" && suitOf(c) === S.trump)) ? (globalThis.__AIX?.dw ?? 0.25) : 1;
      const wt = x => (x.q === "discard" ? dw : 1);
      let r = rand() * can.reduce((a, x) => a + wt(x), 0), pick = can[can.length - 1];
      for (const x of can) { r -= wt(x); if (r < 0) { pick = x; break; } }
      pick.cards.push(c);
    }
    if (!fail) {
      for (const x of slots) { if (x.q === "discard") Wd.discards = x.cards; else Wd.hands[x.q] = x.cards; }
      if (fCard) Wd.friend.idx = Wd.hands.findIndex(h => h.includes(fCard));
      // 시험 손잡이 __AIX.hum: 계산 속 사람 자리를 다른 실력으로 둠 (예: "basic"). 기본은 끔 —
      //  실전 기보 319판의 사람 수 2,392개를 맞혀 보니 중급·고급 수와 56%, 초급 수와 55% 같아서 더 약한 모형이 맞다는 근거가 없음 (12-02)
      const hum = globalThis.__AIX?.hum ?? 0;
      Wd.aiSeats = S.players.map((pl, q) => (q !== p && pl && pl.ai === false && hum ? hum : "high"));
      Wd.log = [];
      return Wd;
    }
  }
  return null;
}
function rolloutFrom(Wd, p, card, opts, rand) {
  try {
    applyPlay(Wd, p, card, opts);
    let g = 0;
    while (Wd.phase !== "dealEnd" && g++ < 80) aiStep(Wd, whoActs(Wd), rand);
    return Wd.phase === "dealEnd" ? Wd.dealResult.delta[p] : null;
  } catch { return null; }
}
function aiPlayExpert(st, p, rand) {
  const base = aiPlayMid(st, p, rand);
  // 조커는 힘이 없을 때(1·10번째 트릭) 후보에서 뺌 — 계산 속 상대의 잦은 조커 콜 때문에 일찍 버려도 괜찮아 보이는 착시를 막음
  let legal = legalPlays(st, p);
  if (st.trickNo === 1 || st.trickNo === 10) { const nj = legal.filter(c => c !== "JK"); if (nj.length) legal = nj; }
  if (legal.length <= 1) return base.card === legal[0] || !legal.length ? base : { card: legal[0], opts: {} };
  // 8·9트릭 조커 규칙은 계산으로 뒤집지 않음 (계산은 같은 편이 선을 돌려줄 거라 너무 믿음 · 손잡이 __AIX.jlock)
  if ((globalThis.__AIX?.jlock ?? 1) && base.card === "JK" && st.trickNo >= 8) return base;
  const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
  const t0 = now();
  const lead = !st.trick.cards.length;
  const optsFor = c => {
    if (c === base.card) return base.opts || {};
    if (!lead) return {};
    if (c === "JK") { const cnt = x => st.hands[p].filter(y => suitOf(y) === x).length; return { jokerSuit: SUITS.slice().sort((a, b) => cnt(b) - cnt(a))[0] }; }
    if (c === callCardOf(st.trump) && !st.hands[p].includes("JK")) return { call: teamOf(st, p) !== "gov" };
    return {};
  };
  const sums = Object.fromEntries(legal.map(c => [c, 0]));
  let n = 0;
  for (let k = 0; k < EXPERT.worlds; k++) {
    if (k >= 4 && now() - t0 > EXPERT.ms) break;
    const w = sampleWorld(st, p, rand);
    if (!w) continue;
    const vals = {};
    let okAll = true;
    for (const c of legal) {
      const v = rolloutFrom(clone(w), p, c, optsFor(c), rand);
      if (v == null) { okAll = false; break; }
      vals[c] = v;
    }
    if (!okAll) continue;
    for (const c of legal) sums[c] += vals[c];
    n++;
  }
  if (n < 4) return base;
  // 주공 초구: 기루다가 아닌 최상위 카드(A, 마이티 무늬의 K 등)가 있으면 그대로 냄 (사람이 기대하는 수, 점수 차이 없음)
  // 시험 손잡이 lead1: "always"(기본) · 숫자(그 점수 차이가 넘을 때만 바꿈) · "off"(예전처럼 계산대로)
  let margin = EXPERT.margin;
  const l1 = globalThis.__AIX?.lead1 ?? "always";
  if (l1 !== "off" && lead && st.trickNo === 1 && p === st.contract.declarer) {
    const c = base.card, tr = st.trump !== "N" ? st.trump : null;
    if (c !== "JK" && c !== mightyCard(st) && suitOf(c) !== tr && memoryOf(st, p).isBoss(c)) {
      if (l1 === "always") return base;
      margin = l1;
    }
  }
  let best = base.card;
  for (const c of legal) if (sums[c] > sums[best]) best = c;
  // 기본 수와 차이가 작으면 기본 수 (우연한 차이로 흔들리지 않게)
  if (best === base.card || (sums[best] - sums[base.card]) / n < margin) return base;
  return { card: best, opts: optsFor(best) };
}

// 컴퓨터 한 수 적용
export function aiStep(st, p, rand) {
  const a = aiAction(st, p, rand);
  if (!a) return;
  if (a.kind === "bid") applyBid(st, p, a.action);
  else if (a.kind === "kitty") applyKitty(st, p, a);
  else if (a.kind === "friend") applyFriend(st, p, a.spec);
  else applyPlay(st, p, a.card, a.opts);
}

// 지금 누가 행동해야 하는지
export function whoActs(st) {
  if (["bid", "play"].includes(st.phase)) return st.turn;
  if (["kitty", "friend"].includes(st.phase)) return st.contract.declarer;
  return -1;
}
