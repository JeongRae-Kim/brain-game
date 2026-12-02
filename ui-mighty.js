// 🃏 마이티 화면 — 연습판(나 + 컴퓨터 4명)과 여러 사람 탁자가 함께 쓰는 탁자 그리기
import * as M from "./mighty.js";
import { createLiveTable, decorBox, isLiveView, setLiveView, myAnimal, botAnimal } from "./ui-table3d.js";

export const SPEEDS = {
  slow: { label: "🐢 천천히", ai: 2000, bid: 2000, pause: 3000 },
  normal: { label: "보통", ai: 1200, bid: 1500, pause: 2000 },
  fast: { label: "🐇 빠르게", ai: 750, bid: 1200, pause: 1300 }
};
export const DEFAULT_OPTS = {
  speed: "slow", aiLevel: "mid", manualNext: true, showTaken: false, dealEndCards: false,
  aiSignal: false, mightyFixed: false, chatQuick: false, specComment: true,
  discardCount: false, runBonus: true, backRun: M.BACKRUN_PLEDGE, brPledge: 1, turnSec: 120
};
const OPT_LABELS = [
  ["manualNext", "트릭마다 '다음 ▶' 눌러 넘기기", "연습판만 · 다섯 장을 천천히 확인"],
  ["showTaken", "먹은 점수 카드 보여 주기", "켜면 기억하기 쉬워지지만 기억 훈련 효과는 줄어요"],
  ["dealEndCards", "판 끝 점수표에 먹은 카드 목록", ""],
  ["aiSignal", "컴퓨터가 '3·6·9 = 조커 없음' 신호 쓰기", "컴퓨터 프렌드가 신호를 내고 컴퓨터 주공이 조커 콜"],
  ["mightyFixed", "마이티는 언제나 ♠A", "끄면: 기루다가 ♠일 때 ◆A가 마이티"],
  ["discardCount", "주공이 버린 점수 카드를 주공 편으로 셈", "끄면(기본): 버린 3장 속 점수 카드는 어느 편 점수도 아님"],
  ["runBonus", "런: 주공 편이 점수 카드 20장을 다 먹으면 2배", ""],
  ["chatQuick", "마이티 중 대화는 빠른 답장만", "여러 사람 탁자만 · 패 이야기 막기"],
  ["specComment", "구경하는 사람에게 해설 보여 주기", "여러 사람 탁자만 · 앉은 사람에게는 안 보여요"]
];
export const BOT_NAMES = ["컴퓨터 가", "컴퓨터 나", "컴퓨터 다", "컴퓨터 라", "컴퓨터 마"];

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* 무시 */ } }
};
// 백런 공약 연동(2026-12-01)을 예전에 저장된 설정에도 한 번 바로 적용 (그 뒤 고른 값은 그대로)
//  saved: 저장돼 있던 값 그대로 (기본값을 섞기 전)
export function migrateOpts(saved) {
  const o = { ...DEFAULT_OPTS, ...(saved || {}) };
  if (saved?.brPledge !== 1) { o.backRun = M.BACKRUN_PLEDGE; o.brPledge = 1; }
  return o;
}
export function loadOpts() {
  try { return migrateOpts(JSON.parse(store.get("bg-mighty-opts") || "{}")); } catch { return { ...DEFAULT_OPTS }; }
}
// 백런 설명 한 줄 (설정·규칙 상자·기보에서 함께 씀)
export function backRunText(b) {
  if (!b) return "없음";
  return b === M.BACKRUN_PLEDGE ? "공약 연동 (야당 20−공약+10장 이상) 2배" : `야당 ${b}장 이상 2배`;
}
export function saveOpts(o) { store.set("bg-mighty-opts", JSON.stringify(o)); }

export function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
const fmtD = v => (v > 0 ? "+" + v : String(v));
const red = c => c !== "JK" && (c[0] === "H" || c[0] === "D");
const LENGTHS = [["d3", "3판"], ["d5", "5판"], ["d10", "10판"], ["m20", "20분"], ["m30", "30분"], ["m60", "60분"], ["u", "♾️ 무제한"]];
// 무제한("u")은 빈 길이 {} → 판 끝 '🏁 여기서 끝내기'로 끝냄
export const lengthOf = k => (k === "u" ? {} : k[0] === "d" ? { deals: Number(k.slice(1)) } : { minutes: Number(k.slice(1)) });
export const lengthText = k => (LENGTHS.find(x => x[0] === k) || [0, k])[1];

const trumpTag = (on, b) => { if (on) b.classList.add("trump"); return b; };
function cardEl(c, { small = false, playable = false, picked = false, onClick, mark, fresh = false } = {}) {
  const b = el("button", "mc" + (small ? " small" : "") + (red(c) ? " red" : "") + (c === "JK" ? " joker" : "")
    + (playable ? " ok" : "") + (picked ? " picked" : "") + (fresh ? " fresh" : ""));
  if (c === "JK") b.textContent = "🃏";
  else {
    b.appendChild(el("span", "r", M.RANK_TXT[M.rankOf(c)] || M.rankOf(c)));
    b.appendChild(el("span", "s", M.SUIT_SYM[M.suitOf(c)]));
  }
  if (mark) b.appendChild(el("span", "mk", mark));
  if (onClick) b.addEventListener("click", onClick);
  else b.disabled = true;
  return b;
}

// 길이·속도·옵션 고르는 상자 (연습판 / 탁자 공용)
export function optionsBox(state, { multi = false, onChange } = {}) {
  const box = el("div");
  box.appendChild(el("p", "note", "게임 길이"));
  const sel = el("div", "seg wrap");
  const lenBtns = LENGTHS.map(([k, label]) => {
    const b = el("button", "btn seg-btn" + (k === state.len ? " selected" : ""), label);
    b.addEventListener("click", () => { state.len = k; lenBtns.forEach(x => x.classList.toggle("selected", x === b)); onChange?.(); });
    sel.appendChild(b);
    return b;
  });
  box.appendChild(sel);
  box.appendChild(el("p", "note", "속도"));
  const sp = el("div", "seg");
  const spBtns = Object.entries(SPEEDS).map(([k, v]) => {
    const b = el("button", "btn seg-btn" + (k === state.opts.speed ? " selected" : ""), v.label);
    b.addEventListener("click", () => { state.opts.speed = k; spBtns.forEach(x => x.classList.toggle("selected", x === b)); onChange?.(); });
    sp.appendChild(b);
    return b;
  });
  box.appendChild(sp);
  box.appendChild(el("p", "note", "컴퓨터 실력"));
  const lv = el("div", "seg wrap lv4");
  const lvBtns = Object.entries(M.AI_LEVELS).map(([k, label]) => {
    const b = el("button", "btn seg-btn" + (k === (state.opts.aiLevel || "mid") ? " selected" : ""), label + (k === "mid" ? " (기본)" : ""));
    b.addEventListener("click", () => { state.opts.aiLevel = k; lvBtns.forEach(x => x.classList.toggle("selected", x === b)); onChange?.(); });
    lv.appendChild(b);
    return b;
  });
  box.appendChild(lv);
  box.appendChild(el("p", "note", "최고급: 낼 카드마다 남은 패를 여러 번 나눠 끝까지 계산해 봐요 (남의 패는 안 봄). 한 수에 조금 더 걸릴 수 있어요."));
  const ul = el("ul", "set-list");
  for (const [k, label, hint] of OPT_LABELS) {
    if (multi && k === "manualNext") continue;
    if (!multi && (k === "chatQuick" || k === "specComment")) continue;
    const li = el("li");
    const lab = el("label");
    const cb = el("input");
    cb.type = "checkbox";
    cb.checked = !!state.opts[k];
    cb.addEventListener("change", () => { state.opts[k] = cb.checked; onChange?.(); });
    const span = el("span");
    span.appendChild(el("span", null, label));
    if (hint) span.appendChild(el("small", "hint", hint));
    lab.append(cb, span);
    li.appendChild(lab);
    ul.appendChild(li);
  }
  box.appendChild(ul);
  box.appendChild(el("p", "note", "백런: 주공이 지고 야당이 점수 카드를 기준 장수 이상 먹으면 2배. 공약 연동(기본)은 기준이 (20−공약)+10장 — 공약 13이면 17장, 16이면 14장, 20이면 10장"));
  const br = el("div", "seg wrap");
  const brBtns = [[0, "안 씀"], [M.BACKRUN_PLEDGE, "공약 연동 (기본)"], [10, "10장"], [11, "11장"], [12, "12장"], [13, "13장"]].map(([v, label]) => {
    const b = el("button", "btn seg-btn" + ((state.opts.backRun ?? M.BACKRUN_PLEDGE) === v ? " selected" : ""), label);
    b.addEventListener("click", () => { state.opts.backRun = v; brBtns.forEach(x => x.classList.toggle("selected", x === b)); onChange?.(); });
    br.appendChild(b);
    return b;
  });
  box.appendChild(br);
  if (multi) {
    box.appendChild(el("p", "note", "차례 시간: 자기 차례에 이 시간 동안 안 내면 컴퓨터가 대신 두고 '💤 자리 비움'이 돼요"));
    const ts = el("div", "seg wrap");
    const tsBtns = [[60, "60초"], [90, "90초"], [120, "120초"], [180, "180초"], [0, "안 씀"]].map(([v, label]) => {
      const b = el("button", "btn seg-btn" + ((state.opts.turnSec ?? 120) === v ? " selected" : ""), label);
      b.addEventListener("click", () => { state.opts.turnSec = v; tsBtns.forEach(x => x.classList.toggle("selected", x === b)); onChange?.(); });
      ts.appendChild(b);
      return b;
    });
    box.appendChild(ts);
    box.appendChild(el("p", "note", "'안 씀'이면 누가 자리를 비웠을 때 탁자가 멈출 수 있어요"));
  }
  return box;
}

// 지금 탁자에 적용되는 규칙을 한눈에 (설정에 따라 바뀜)
export function ruleLines(o = {}) {
  const mult = ["노기루다 2배", "노프렌드 2배"];
  if (o.runBonus) mult.push("런 2배");
  if (o.backRun) mult.push(`백런 ${backRunText(o.backRun)}`);
  return [
    `마이티: ${o.mightyFixed ? "언제나 ♠A" : "♠A (기루다가 ♠면 ◆A)"}`,
    `주공이 버린 점수 카드: ${o.discardCount ? "주공 편으로 셈" : "어느 편 점수도 아님"}`,
    `배수: ${mult.join(" · ")} (겹치면 곱함)`,
    `컴퓨터 실력: ${M.AI_LEVELS[o.aiLevel || "mid"] || "중급"}`
  ];
}
export function ruleSummaryBox(o) {
  const box = el("div", "mt-rules-now");
  box.appendChild(el("div", "st-main", "📋 이 판의 규칙"));
  for (const t of ruleLines(o)) box.appendChild(el("div", "st-sub", "• " + t));
  return box;
}

export function rulesBox(o) {
  const rules = el("details", "rules");
  rules.appendChild(el("summary", null, "규칙 요약 보기"));
  if (o) for (const t of ruleLines(o)) rules.appendChild(el("p", null, "▸ " + t));
  for (const t of [
    "53장(조커 포함), 1인 10장. 점수 카드는 A·K·Q·J·10 (모두 20장)",
    "공약: 기루다 무늬와 장수(13장부터, 노기루다 12장부터). 가장 높게 부른 사람이 주공",
    "주공은 남은 3장을 받아 3장을 버리고 프렌드를 정함 (카드·초구·노프렌드·사람 지정)",
    "센 카드: 마이티(♠A, 기루다가 ♠면 ◆A) > 조커 > 기루다 > 처음 낸 무늬",
    "조커는 첫 트릭·마지막 트릭에 힘이 없음. ♣3(기루다 ♣면 ♠3)을 먼저 내며 조커 콜 가능",
    "같은 무늬가 있으면 같은 무늬를 내야 함 (마이티·조커는 언제나 가능). 첫 트릭엔 기루다를 먼저 못 냄",
    "점수: 이기면 (먹은 장수−공약)+(공약−13)×2+1, 지면 −(공약−먹은 장수). 주공 ×2 · 프렌드 ×1 · 야당 각각 반대로",
    "배수: 노기루다(노카)·노프렌드(솔리)·런·백런은 각각 2배, 겹치면 곱함 (최대 8배)",
    "런: 주공 편이 점수 카드 20장 모두 · 백런: 주공이 지고 야당이 기준 장수 이상 먹음 (기본 공약 연동: (20−공약)+10장, 설정에서 고정 장수도 고를 수 있음)"
  ]) rules.appendChild(el("p", null, "• " + t));
  return rules;
}

// 행동 하나를 엔진에 적용 (연습판·방장 공용)
export function applyAction(st, p, a) {
  if (a.k === "bid") M.applyBid(st, p, a.action);
  else if (a.k === "kitty") M.applyKitty(st, p, { discards: a.discards, newTrump: a.newTrump });
  else if (a.k === "friend") M.applyFriend(st, p, a.spec);
  else if (a.k === "play") M.applyPlay(st, p, a.card, a.opts || {});
  else if (a.k === "next") M.nextDeal(st);
  else if (a.k === "end") M.endMatch(st);
  else throw new Error("알 수 없는 행동");
}

// 컴퓨터 한 수 + 공약 알림 문구
export function aiMove(st, p) {
  const before = st.phase === "bid" ? JSON.stringify(st.bids[p]) : null;
  M.aiStep(st, p);
  if (st.phase !== "bid") return null;
  const b = st.bids[p];
  if (b && b !== "pass" && JSON.stringify(b) !== before) return `방금 ${st.players[p].name}님이 ${M.bidText(b)}으로 올렸어요`;
  if (b === "pass") return `${st.players[p].name}: 패스`;
  return null;
}

// ---------------- 연습판 ----------------
export function openMightyPractice({ view, myName, toast, onExit, onMatchEnd, onDealEnd }) {
  view.textContent = "";
  const state = { len: store.get("bg-mighty-len") || "d5", opts: loadOpts() };
  const setup = el("div", "card");
  setup.appendChild(el("h2", null, "🃏 마이티 연습 (나 + 컴퓨터 4명)"));
  setup.appendChild(el("p", "mt-solo", "혼자 하는 연습판이에요. 다른 사람과 함께 하려면 대기실의 '탁자 (함께 하기)'로 가세요."));
  setup.appendChild(optionsBox(state, { onChange: () => { saveOpts(state.opts); store.set("bg-mighty-len", state.len); } }));
  setup.appendChild(decorBox());
  const go = el("button", "btn primary", "시작");
  setup.appendChild(go);
  setup.appendChild(rulesBox(state.opts));
  const back = el("button", "btn", "대기실로");
  back.addEventListener("click", onExit);
  view.append(setup, back);

  go.addEventListener("click", () => {
    const players = [{ id: "me", name: myName || "나", ai: false }, ...BOT_NAMES.slice(0, 4).map((n, i) => ({ id: "bot" + i, name: n, ai: true }))];
    const st = M.newMatch({ players, seed: Math.floor(Math.random() * 2 ** 31), length: lengthOf(state.len), opts: { ...state.opts } });
    let tbl;
    let aiTimer = null;
    let nextLevel = null;                     // 잠시 대기 중 고른 컴퓨터 실력 (다음 판부터)
    const runAI = () => {
      clearTimeout(aiTimer);
      if (tbl.waiting() || tbl.paused()) return;   // 트릭 결과를 보여 주는 중 · 잠시 대기 중
      const p = M.whoActs(st);
      if (p < 0 || !st.players[p].ai) return;
      const sp = SPEEDS[st.opts.speed] || SPEEDS.slow;
      aiTimer = setTimeout(() => {
        if (tbl.paused()) return;
        let msg = null;
        try { msg = aiMove(st, p); } catch (e) { console.error(e); }
        if (msg) tbl.flash(msg);
        tbl.update();
        runAI();
      }, st.phase === "bid" ? sp.bid : sp.ai);
    };
    tbl = runTable({
      view, getState: () => st, me: 0, toast, multi: false,
      submit: a => {
        // 잠시 대기 중 바꾼 컴퓨터 실력은 다음 판부터 (그 판 기보에 실력이 하나만 적히니까)
        if (a.k === "next" && nextLevel) { st.opts.aiLevel = nextLevel; nextLevel = null; }
        applyAction(st, 0, a); tbl.update(); runAI();
      },
      onIdle: runAI,
      onExit: () => { clearTimeout(aiTimer); onExit(); },
      onMatchEnd, onDealEnd,
      pause: {
        onPause: () => clearTimeout(aiTimer),
        // 시간으로 정한 게임(20·30·60분)은 쉰 만큼 끝나는 시각을 미룸
        onResume: ms => { if (st.length?.minutes) st.startedAt += ms; runAI(); },
        extra: box => {
          const cur = st.opts.aiLevel || "mid";
          const want = nextLevel || cur;
          box.appendChild(el("p", "note", "컴퓨터 실력 (다음 판부터 적용)"));
          const lv = el("div", "seg wrap lv4");
          for (const [k, label] of Object.entries(M.AI_LEVELS)) {
            const b = el("button", "btn seg-btn" + (k === want ? " selected" : ""), label);
            b.addEventListener("click", () => {
              nextLevel = k === cur ? null : k;
              state.opts.aiLevel = k; saveOpts(state.opts);   // 다음 연습판도 이 실력으로
              tbl.update();
            });
            lv.appendChild(b);
          }
          box.appendChild(lv);
          box.appendChild(el("p", "note", nextLevel
            ? `지금 판은 ${M.AI_LEVELS[cur]}, 다음 판부터 ${M.AI_LEVELS[nextLevel]}`
            : `지금 실력: ${M.AI_LEVELS[cur]}`));
        }
      }
    });
    runAI();
  });
}

// ---------------- 탁자 그리기 ----------------
// getState(): 지금 상태, me: 내 자리(-1 = 구경), submit(action): 행동 보내기
// onIdle(): 트릭 결과 보여 주기가 끝났을 때 (연습판 컴퓨터 진행용)
// animalOf(p): 그 자리의 동물 (여러 사람 탁자에서 방 사람 목록으로 알려 줌, 없으면 기본)
const FLY_MS = { slow: 700, normal: 500, fast: 350 };
// idleMs(st)·now: 여러 사람 탁자에서 무응답 교체까지 남은 시간 보여 주기 (차례 시작 시각 st.turnAt 기준)
// asleep(p): 그 사람이 지금 화면을 안 보고 있는지 · onKick(p): 그 자리를 자리 비움으로 돌리기 (앉은 사람·방장)
export function runTable({ view, getState, me, submit, toast, multi, onIdle, onExit, onMatchEnd, header, onJoin, onDealEnd, animalOf, idleMs, now, asleep, onKick, onQuit, pause }) {
  let armedKick = null;                 // 비우기: 한 번 더 눌러야 실행
  let armedEnd = 0;                     // 무제한 '여기서 끝내기' (탁자): 한 번 더 눌러야 실행 (이 시각까지)
  let armedQuit = 0;                    // 그만두고 나가기: 한 번 더 눌러야 실행 (이 시각까지)
  let picks = [], newTrump = null, pendingCard = null, showTrick = null, lastShown = null;
  let bidSuit = null, bidN = null, saved = false, friendKnown = false, lastPhase = null, swapSeen = null;
  let flash = null, flashTimer = null, pauseTimer = null;
  // 잠시 대기 (연습판만): pause = { onPause(), onResume(쉰 ms), extra(box) }
  let paused = 0, idleOwed = false;
  const root = el("div", "mt");
  let live = null;                      // 현장 탁자 (켜면 만들어서 계속 씀)
  const bar = el("div", "lt-bar");      // 현장/간단 바꾸기 + 꾸미기 (다시 그려도 그대로 둠)
  view.textContent = "";
  if (header) view.appendChild(header);
  view.appendChild(root);
  const sp = () => SPEEDS[getState()?.opts?.speed] || SPEEDS.slow;
  const setFlash = text => {
    flash = { text, until: Date.now() + 2600 };
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => { if (root.isConnected) render(); }, 2700);
  };

  // 무응답 교체까지 남은 시간(ms). 사람 차례가 아니거나 모르면 null
  const IDLE_WARN = 30000;
  function idleLeft() {
    const st = getState();
    const lim = multi && idleMs ? idleMs(st) : 0;
    if (!lim || !st?.turnAt || !["bid", "kitty", "friend", "play"].includes(st.phase)) return null;
    const a = M.whoActs(st);
    if (a < 0 || st.players[a].ai) return null;
    return lim - ((now ? now() : Date.now()) - st.turnAt);
  }
  // 마지막 30초에는 1초마다 남은 시간을 다시 그림
  let tickShown = false;
  const ticker = multi && idleMs ? setInterval(() => {
    if (!root.isConnected) { clearInterval(ticker); return; }
    const left = idleLeft();
    const show = left != null && left > 0 && left <= IDLE_WARN && !showTrick;
    if (show || tickShown) render();
    tickShown = show;
  }, 1000) : null;

  function send(a) {
    // 미리 검사해서 안 되는 행동은 바로 알려 줌
    const st = getState();
    try { applyAction(JSON.parse(JSON.stringify(st)), me, a); } catch (e) { toast(e.message); return false; }
    submit(a);
    return true;
  }

  function update() {
    const st = getState();
    if (!st || !root.isConnected) return;
    if (st.phase === "dealEnd") onDealEnd?.(st);
    const f = st.friend;
    if (f && f.revealed && !friendKnown && st.phase !== "bid") {
      friendKnown = true;
      setFlash(f.idx == null ? "프렌드 없이 주공 혼자예요" : `🤝 ${st.players[f.idx].name}님이 프렌드!`);
    }
    if (!f) friendKnown = false;
    // 주공이 밑장을 보고 기루다를 바꿨으면 모두에게 알림 (판마다 한 번)
    if (st.kittyLog?.newTrump && st.contract && swapSeen !== st.dealNo) {
      swapSeen = st.dealNo;
      const d = st.contract.declarer;
      setFlash(d === me ? `기루다를 바꿨어요 → ${M.bidText(st.contract)}` : `👑 ${st.players[d].name}님이 기루다를 바꿨어요 → ${M.bidText(st.contract)}`);
    }
    if (st.phase !== "kitty") { picks = []; newTrump = null; }
    if (lastPhase === "bid" && st.phase !== "bid" && !(f && f.revealed)) flash = null;
    if (st.flash && st.flash.at !== flash?.at && Date.now() - st.flash.at < 2600) { flash = { text: st.flash.text, at: st.flash.at, until: st.flash.at + 2600 }; }
    lastPhase = st.phase;
    // 트릭이 막 끝났으면 결과를 보여 줌
    const key = st.lastTrick ? `${st.dealNo}-${st.lastTrick.trickNo}` : null;
    if (key && key !== lastShown) {
      lastShown = key;
      showTrick = { src: st.lastTrick };
      clearTimeout(pauseTimer);
      const manual = !multi && st.opts?.manualNext;
      if (!manual) pauseTimer = setTimeout(() => {
        if (paused) { idleOwed = true; return; }       // 잠시 대기 중이면 계속할 때 넘김
        showTrick = null; render(); onIdle?.();
      }, sp().pause);
    }
    if (st.phase === "bid" || st.phase === "kitty") showTrick = null;
    render();
  }

  function buildBar() {
    bar.textContent = "";
    const on = isLiveView();
    const tg = el("button", "btn lt-toggle", on ? "📋 간단 화면으로" : "🎪 현장 화면으로");
    tg.type = "button";
    tg.addEventListener("click", () => { setLiveView(!on); buildBar(); render(); });
    bar.appendChild(tg);
    if (on) {
      const d = el("details", "lt-more");
      d.appendChild(el("summary", null, "🎨 장소 · 내 동물"));
      d.appendChild(decorBox({ onChange: render }));
      bar.appendChild(d);
    }
  }
  buildBar();

  function render() {
    const st = getState();
    if (!st || !root.isConnected) return;
    const liveOn = isLiveView();
    if (liveOn && !live) live = createLiveTable();
    const keep = liveOn ? live.el : null;
    // 탁자와 위 막대는 지우지 않고 그대로 둠 (카드가 날아가는 중에 끊기지 않게)
    for (const n of [...root.childNodes]) if (n !== bar && n !== keep) n.remove();
    if (bar.parentNode !== root) root.prepend(bar);
    if (keep && keep.parentNode !== root) root.appendChild(keep);
    const pre = n => (keep ? root.insertBefore(n, keep) : root.appendChild(n));
    if (liveOn) {
      pre(infoBar());
      const showT = showTrick ? showTrick.src : null;
      live.sync({
        st, me, showTrick,
        seatTag: p => seat(p, p === me),
        animalOf: p => animalOf?.(p) || (p === me ? myAnimal() : botAnimal(p)),
        headText: showT ? `${st.players[showT.winner].name} 승!` : st.phase === "play" && st.trick?.called ? "조커 콜!"
          : st.phase === "play" && st.trick?.leadSuit ? `${M.SUIT_SYM[st.trick.leadSuit]} 트릭` : "",
        tally: st.contract && (st.phase === "play" || (showTrick && st.phase === "dealEnd")) ? tally(!!showTrick) : null,
        flyMs: FLY_MS[st.opts?.speed] ?? 700
      });
      const nx = nextBtn();
      if (nx) root.appendChild(nx);
    } else {
      live?.hide();
      const top = el("div", "mt-seats");
      const base = me >= 0 ? me : 0;
      for (let k = me >= 0 ? 1 : 0; k < 5; k++) top.appendChild(seat((base + k) % 5));
      if (me < 0) top.classList.add("five");
      root.appendChild(top);
      root.appendChild(infoBar());
      root.appendChild(center());
      if (me >= 0) root.appendChild(seat(me, true));
    }
    root.appendChild(paused ? pausePanel() : actionPanel());
    if (me >= 0) root.appendChild(hand());
    const log = el("div", "mt-log");
    for (const t of st.log.slice(-4)) log.appendChild(el("div", null, t));
    root.appendChild(log);
    const quit = el("button", "btn link-btn", multi ? "대기실로 (탁자는 계속돼요)" : "그만하고 나가기");
    quit.addEventListener("click", () => { clearTimeout(pauseTimer); onExit(); });
    // 여러 사람 탁자: 게임 중 스스로 그만두기 (내 자리는 컴퓨터가 대신, 두 번 눌러 확인)
    if (multi && onQuit && me >= 0 && st.phase !== "matchEnd" && !st.players[me]?.quit) {
      const armed = armedQuit > Date.now();
      const q = el("button", "btn mt-quit", armed ? "한 번 더 누르면 그만둬요 (컴퓨터가 대신)" : "🚪 그만두고 나가기");
      q.addEventListener("click", () => {
        if (armedQuit > Date.now()) { armedQuit = 0; clearTimeout(pauseTimer); onQuit(); onExit(); return; }
        armedQuit = Date.now() + 5000;
        setTimeout(() => { if (armedQuit && armedQuit <= Date.now()) { armedQuit = 0; render(); } }, 5100);
        render();
      });
      root.appendChild(q);
    }
    if (pause && !paused && !["dealEnd", "matchEnd"].includes(st.phase)) {
      const pb = el("button", "btn mt-quit", "⏸ 잠시 대기");
      pb.addEventListener("click", () => { paused = Date.now(); pendingCard = null; pause.onPause?.(); render(); });
      root.appendChild(pb);
    }
    root.appendChild(quit);
  }
  function pausePanel() {
    const box = el("div", "mt-act");
    const d = el("div", "mt-idle mt-pause");
    d.appendChild(el("p", "st-main", "⏸ 잠시 대기 중"));
    d.appendChild(el("p", "note", "컴퓨터도 기다려요. 시간으로 정한 게임은 쉬는 동안 시간이 줄지 않아요."));
    const go = el("button", "btn primary", "▶ 계속하기");
    go.addEventListener("click", () => {
      const ms = Date.now() - paused;
      paused = 0;
      if (idleOwed) { idleOwed = false; showTrick = null; }
      render();
      pause.onResume?.(ms);
    });
    d.appendChild(go);
    pause.extra?.(d);
    box.appendChild(d);
    return box;
  }

  function teamClass(p) {
    const st = getState();
    if (!st.contract) return "";
    if (p === st.contract.declarer) return " gov-d";
    const f = st.friend;
    if (f && f.revealed && f.idx === p) return " gov-f";
    return "";
  }
  function role(p) {
    const st = getState();
    if (!st.contract) return "";
    if (p === st.contract.declarer) return "👑";
    const f = st.friend;
    if (f && f.revealed && f.idx === p) return "🤝";
    if (p === me && f && f.type === "card" && st.hands[me].includes(f.card)) return "🤝(나만 앎)";
    return "";
  }
  function seat(p, mine = false) {
    const st = getState();
    const secret = p === me && st.friend?.type === "card" && !st.friend.revealed && st.hands[me].includes(st.friend.card);
    const d = el("div", "mt-seat" + (M.whoActs(st) === p ? " turn" : "") + (mine ? " mine" : "") + teamClass(p) + (secret ? " secret-f" : ""));
    d.appendChild(el("b", null, `${role(p)} ${st.players[p].name}${mine ? " (나)" : ""}`));
    const b = st.bids?.[p];
    let sub = `카드 ${st.hands[p].length}`;
    if (st.phase === "bid") sub = b === "pass" ? "패스" : b ? M.bidText(b) : "…";
    else if (st.phase === "play" || st.phase === "dealEnd") sub += ` · 점수 ${st.taken[p].length}`;
    d.appendChild(el("small", null, sub));
    if (st.opts?.showTaken && st.taken[p].length && st.phase !== "bid") {
      d.appendChild(el("small", "taken", st.taken[p].map(M.cardText).join(" ")));
    }
    d.appendChild(el("small", "tot", `총점 ${st.scores[p]}`));
    const pl = st.players[p];
    const lv = M.AI_LEVELS[M.aiLevelOf(st, p)] || "중급";   // 이번 판 실제로 치는 실력
    if (pl.quit && pl.ai) d.appendChild(el("small", "away", `🚪 그만둠 (${lv} 컴퓨터가 대신)`));
    else if (pl.idle && pl.ai) d.appendChild(el("small", "away", `💤 자리 비움 (${lv} 컴퓨터가 대신)`));
    else if (pl.away) d.appendChild(el("small", "away", `🤖 연결 끊김 (${lv} 컴퓨터가 대신)`));
    else if (pl.ai) d.appendChild(el("small", "ai-lv", `🤖 ${lv}`));
    else if (!pl.ai && asleep?.(p)) d.appendChild(el("small", "away", "💤 화면을 안 보고 있어요"));
    if (onKick && p !== me && !pl.ai && st.phase !== "matchEnd") {
      const armed = armedKick && armedKick.p === p && armedKick.until > Date.now();
      const k = el("button", "btn small-label mt-kick", armed ? "한 번 더 누르면 비워요" : "💤 비우기");
      k.addEventListener("click", () => {
        if (armed) { armedKick = null; onKick(p); }
        else { armedKick = { p, until: Date.now() + 5000 }; setTimeout(() => { if (armedKick?.p === p) { armedKick = null; render(); } }, 5100); }
        render();
      });
      d.appendChild(k);
    }
    if (me < 0 && onJoin && pl.ai && st.phase !== "matchEnd") {
      const j = el("button", "btn small-label mt-join", pl.away || pl.idle ? "🙋 이어받기" : "🙋 앉기");
      j.addEventListener("click", () => onJoin(p));
      d.appendChild(j);
    }
    return d;
  }
  function infoBar() {
    const st = getState();
    const d = el("div", "mt-info");
    const parts = [`${st.dealNo}판째` + (st.length.deals ? `/${st.length.deals}` : st.length.minutes ? ` · ${st.length.minutes}분` : " · 무제한")];
    if (st.contract) {
      const tr = st.contract.suit;
      parts.push({ cls: "trump-chip" + (tr === "D" || tr === "H" ? " red" : ""),
        text: tr === "N" ? "노기루다" : `기루다 ${M.SUIT_SYM[tr]}` });
      parts.push(`공약 ${st.contract.n}장 (주공 ${st.players[st.contract.declarer].name})`);
      const f = st.friend;
      if (f) parts.push(f.type === "none" ? "노프렌드" : f.type === "first" ? (f.revealed ? `프렌드 ${f.idx === null ? "없음" : st.players[f.idx].name}` : "초구 프렌드")
        : f.type === "card" ? `프렌드 ${M.cardText(f.card)}${f.revealed ? ` = ${st.players[f.idx].name}` : ""}` : `프렌드 ${st.players[f.idx].name}`);
      if (st.phase === "play") {
        const gov = st.taken[st.contract.declarer].length + (st.friend?.revealed && st.friend.idx != null ? st.taken[st.friend.idx].length : 0);
        parts.push(`주공 편 ${gov}장 · ${st.trickNo}/10트릭`);
        parts.push(`마이티 ${M.cardText(M.mightyCard(st))} · 콜 ${M.cardText(M.callCardOf(st.trump))}`);
      }
    } else if (st.phase === "bid") {
      const { best, who } = M.highestBid(st);
      parts.push(best ? `최고 공약 ${st.players[who].name} ${M.bidText(best)}` : "공약을 불러 주세요");
    }
    for (const t of parts) d.appendChild(typeof t === "string" ? el("span", null, t) : el("span", t.cls, t.text));
    return d;
  }
  function center() {
    const st = getState();
    const d = el("div", "mt-center");
    const cards = showTrick ? showTrick.src.cards : st.trick?.cards || [];
    if (showTrick) d.appendChild(el("div", "mt-win", `${st.players[showTrick.src.winner].name} 승!`));
    else if (st.trick?.called) d.appendChild(el("div", "mt-win", "조커 콜!"));
    else if (st.trick?.leadSuit) d.appendChild(el("div", "mt-lead", `${M.SUIT_SYM[st.trick.leadSuit]} 트릭`));
    const row = el("div", "mt-trick");
    for (const { p, card } of cards) {
      const w = el("div", "mt-played" + (showTrick && p === showTrick.src.winner ? " win" : "") + teamClass(p));
      w.appendChild(cardEl(card, { small: true }));
      w.appendChild(el("small", null, st.players[p].name));
      row.appendChild(w);
    }
    d.appendChild(row);
    if (st.contract && (st.phase === "play" || (showTrick && st.phase === "dealEnd"))) d.appendChild(tally(!!showTrick));
    const nx = nextBtn();
    if (nx) d.appendChild(nx);
    return d;
  }
  // 연습판 '다음 ▶' (트릭마다 넘기기)
  function nextBtn() {
    const st = getState();
    if (paused || !(showTrick && !multi && st.opts?.manualNext && st.phase === "play")) return null;
    const nx = el("button", "btn primary mt-next", "다음 ▶");
    nx.addEventListener("click", () => { showTrick = null; render(); onIdle?.(); });
    return nx;
  }

  // 주공 편 / 상대 편 그림 카드(점수 카드) 현황
  function tally(big) {
    const st = getState();
    const dcl = st.contract.declarer, f = st.friend, n = st.contract.n;
    const fKnown = f && f.revealed && f.idx != null;
    const gov = st.taken[dcl].length + (fKnown ? st.taken[f.idx].length : 0);
    const all = st.taken.reduce((a, t) => a + t.length, 0);
    const opp = all - gov;
    const box = el("div", "mt-tally" + (big ? " big" : ""));
    const line = el("div", "tl-line");
    line.append(el("span", "tl-gov", `주공 편 ${gov}장`), el("span", "tl-vs", " · "), el("span", "tl-opp", `상대 편 ${opp}장`));
    box.appendChild(line);
    const left = n - gov;
    box.appendChild(el("div", "tl-sub", left > 0 ? `공약 ${n}장까지 ${left}장 남음` : `공약 ${n}장 달성! (+${gov - n}장)`));
    if (f && f.type !== "none" && !fKnown) box.appendChild(el("div", "tl-note", "프렌드가 아직 안 밝혀져서 프렌드가 먹은 카드는 상대 편에 섞여 있어요"));
    return box;
  }

  function sortHand(h) {
    const st = getState();
    const order = { [st.trump && st.trump !== "N" ? st.trump : "S"]: 0 };
    let i = 1;
    for (const s of M.SUITS) if (!(s in order)) order[s] = i++;
    const m = st.trump ? M.mightyCard(st) : "S14";
    const key = c => (c === m ? -2 : c === "JK" ? -1 : order[M.suitOf(c)] * 20 + (20 - M.rankOf(c)));
    return h.slice().sort((a, b) => key(a) - key(b));
  }
  function hand() {
    const st = getState();
    const d = el("div", "mt-hand");
    const h = sortHand(st.hands[me]);
    const myTurnPlay = !paused && st.phase === "play" && st.turn === me && !showTrick && !pendingCard;
    const legal = myTurnPlay ? M.legalPlays(st, me) : [];
    const discarding = st.phase === "kitty" && st.contract.declarer === me;
    // 버리는 중에 바꿀 기루다를 고르면 마이티·콜·기루다 표시도 미리 그 기루다로 보여 줌
    const tr = discarding && newTrump ? newTrump : st.trump;
    const mCard = tr ? M.mightyCard({ ...st, trump: tr }) : null, cCard = tr ? M.callCardOf(tr) : null;
    const markOf = c => (c === mCard ? "M" : c === cCard ? "콜" : undefined);
    const fresh = discarding ? (st.kitty0 || []) : [];
    for (const c of h) {
      const mark = markOf(c);
      const isTrump = tr && tr !== "N" && c !== "JK" && M.suitOf(c) === tr && c !== mCard;
      if (discarding) {
        d.appendChild(trumpTag(isTrump, cardEl(c, { mark, playable: true, picked: picks.includes(c), fresh: fresh.includes(c), onClick: () => {
          if (paused) return;
          picks = picks.includes(c) ? picks.filter(x => x !== c) : picks.length < 3 ? picks.concat(c) : picks;
          render();
        } })));
      } else if (myTurnPlay && legal.includes(c)) {
        d.appendChild(trumpTag(isTrump, cardEl(c, { mark, playable: true, onClick: () => playCard(c) })));
      } else d.appendChild(trumpTag(isTrump, cardEl(c, { mark })));
    }
    return d;
  }
  function playCard(c) {
    const st = getState();
    const leading = !st.trick.cards.length;
    if (leading && c === "JK") { pendingCard = { card: c, kind: "joker" }; render(); return; }
    if (leading && c === M.callCardOf(st.trump) && st.trickNo !== 1 && st.trickNo !== 10 && !st.hands[me].includes("JK")) {
      pendingCard = { card: c, kind: "call" }; render(); return;
    }
    send({ k: "play", card: c });
  }

  function actionPanel() {
    const st = getState();
    const box = el("div", "mt-act");
    const actor = M.whoActs(st);
    if (st.phase === "dealEnd") return dealEndPanel(box);
    if (st.phase === "matchEnd") return matchEndPanel(box);
    if (flash && flash.until > Date.now()) box.appendChild(el("p", "mt-flash", flash.text));
    // 자리 비움(차례 시간 초과·비우기)으로 컴퓨터가 대신 치는 중이면 돌아오기 버튼
    if (multi && me >= 0 && st.players[me]?.idle && st.players[me].ai) {
      const back = el("div", "mt-idle");
      back.appendChild(el("p", "st-main", "💤 자리 비움: 컴퓨터가 대신 치고 있어요"));
      const b = el("button", "btn primary", "🙋 다시 할게요");
      b.addEventListener("click", () => { submit({ k: "back" }); b.disabled = true; b.textContent = "돌아가는 중…"; });
      back.appendChild(b);
      box.appendChild(back);
    }
    if (showTrick) return box;
    const left = idleLeft();
    const secs = left != null && left > 0 && left <= IDLE_WARN ? Math.ceil(left / 1000) : null;
    if (actor !== me) {
      if (actor >= 0) box.appendChild(el("p", secs ? "note mt-hurry" : "note", `${st.players[actor].name} 차례…` + (secs ? ` · ${secs}초 남음` : "")));
      return box;
    }
    if (secs) box.appendChild(el("p", "mt-flash mt-hurry", `⏳ ${secs}초 안에 안 내면 컴퓨터가 대신 쳐요`));
    if (st.phase === "bid") {
      const { best, who } = M.highestBid(st);
      if (!bidSuit) bidSuit = best?.suit && best.suit !== "N" ? best.suit : "S";
      const minFor = s => {
        for (let n = s === "N" ? M.MIN_BID_NT : M.MIN_BID; n <= M.MAX_BID; n++) if (M.bidOk(st, { suit: s, n })) return n;
        return null;
      };
      if (bidN == null || !M.bidOk(st, { suit: bidSuit, n: bidN })) bidN = minFor(bidSuit);
      box.appendChild(el("p", "mt-status", best
        ? `지금 최고: ${st.players[who].name} ${M.bidText(best)}${who === me ? " (나)" : ""} · 이기려면 더 높게`
        : "아직 아무도 안 불렀어요 · 13장부터 (노기루다 12장부터)"));
      box.appendChild(el("p", "note", "내 차례: 공약을 부르거나 패스"));
      const suits = el("div", "mt-suits");
      for (const s of [...M.SUITS, "N"]) {
        const b = el("button", "btn seg-btn" + (s === bidSuit ? " selected" : "") + (s === "D" || s === "H" ? " redtxt" : ""), M.SUIT_SYM[s]);
        b.addEventListener("click", () => { bidSuit = s; bidN = minFor(s); render(); });
        suits.appendChild(b);
      }
      box.appendChild(suits);
      const nrow = el("div", "level-line");
      const dn = el("button", "btn small", "－"), up = el("button", "btn small", "＋");
      nrow.append(dn, el("span", null, bidN ? `${bidN}장` : "더 못 불러요"), up);
      dn.addEventListener("click", () => { if (bidN && M.bidOk(st, { suit: bidSuit, n: bidN - 1 })) { bidN--; render(); } });
      up.addEventListener("click", () => { if (bidN && bidN < M.MAX_BID) { bidN++; render(); } });
      box.appendChild(nrow);
      const row = el("div", "row");
      const call = el("button", "btn primary", "부르기");
      call.disabled = !bidN;
      call.addEventListener("click", () => {
        const bid = { suit: bidSuit, n: bidN };
        if (send({ k: "bid", action: bid })) { setFlash(`${M.bidText(bid)}으로 불렀어요`); toast(`${M.bidText(bid)}으로 불렀어요`); }
      });
      const pass = el("button", "btn", "패스");
      pass.addEventListener("click", () => send({ k: "bid", action: "pass" }));
      row.append(call, pass);
      box.appendChild(row);
      if (M.canDealMiss(st, me)) {
        const dm = el("button", "btn link-btn", "딜미스 (다시 나눠 주세요)");
        dm.addEventListener("click", () => send({ k: "bid", action: "dealmiss" }));
        box.appendChild(dm);
      }
      return box;
    }
    if (st.phase === "kitty") {
      const cur = st.contract, next = newTrump ? { suit: newTrump, n: cur.n + 2 } : cur;
      box.appendChild(el("p", "mt-kitty-h", "👑 주공이 됐어요! 밑장 3장을 받았어요"));
      const got = el("div", "mt-kitty-got");
      got.appendChild(el("span", "note", "받은 카드:"));
      for (const c of st.kitty0 || []) got.appendChild(cardEl(c, { small: true }));
      box.appendChild(got);
      box.appendChild(el("p", "note", "① 기루다를 바꿀까요? 바꾸면 공약이 2장 올라가요"));
      const trs = el("div", "mt-suits");
      const canSwap = cur.n + 2 <= M.MAX_BID;
      for (const s of [null, ...(canSwap ? [...M.SUITS, "N"].filter(s => s !== cur.suit) : [])]) {
        const b = el("button", "btn seg-btn" + (newTrump === s ? " selected" : ""), s ? `${M.SUIT_SYM[s]} ${cur.n + 2}` : `그대로 ${M.bidText(cur)}`);
        b.addEventListener("click", () => { newTrump = s; render(); });
        trs.appendChild(b);
      }
      box.appendChild(trs);
      if (!canSwap) box.appendChild(el("p", "note", `공약이 ${cur.n}장이라 더 올릴 수 없어서 기루다는 그대로예요`));
      box.appendChild(el("p", "mt-kitty-bid" + (newTrump ? " on" : ""), newTrump ? `공약 ${M.bidText(cur)} → ${M.bidText(next)}` : `공약 ${M.bidText(cur)} 그대로`));
      box.appendChild(el("p", "note", `② 버릴 카드 3장을 손패에서 고르세요 (${picks.length}/3) · 초록 테두리가 받은 카드예요`));
      const ok = el("button", "btn primary", newTrump ? `버리고 ${M.bidText(next)}로 바꾸기` : "버리기");
      ok.disabled = picks.length !== 3;
      ok.addEventListener("click", () => { if (send({ k: "kitty", discards: picks, newTrump })) { picks = []; newTrump = null; } });
      box.appendChild(ok);
      return box;
    }
    if (st.phase === "friend") {
      box.appendChild(el("p", "note", "프렌드를 정하세요"));
      const m = M.mightyCard(st);
      const quick = [m, "JK", ...(st.trump !== "N" ? [st.trump + "14", st.trump + "13"] : []), "S14", "D14", "H14", "C14"]
        .filter((c, i, a) => a.indexOf(c) === i && !st.hands[me].includes(c) && !st.discards.includes(c)).slice(0, 5);
      const row = el("div", "mt-suits");
      for (const c of quick) {
        const b = el("button", "btn seg-btn", M.cardText(c) + (c === m ? "(마이티)" : ""));
        b.addEventListener("click", () => send({ k: "friend", spec: { type: "card", card: c } }));
        row.appendChild(b);
      }
      box.appendChild(row);
      const row2 = el("div", "mt-suits");
      const first = el("button", "btn seg-btn", "초구 프렌드");
      first.addEventListener("click", () => send({ k: "friend", spec: { type: "first" } }));
      const none = el("button", "btn seg-btn", "노프렌드(2배)");
      none.addEventListener("click", () => send({ k: "friend", spec: { type: "none" } }));
      row2.append(first, none);
      for (let k = 1; k < 5; k++) {
        const p = (me + k) % 5;
        const b = el("button", "btn seg-btn", `${st.players[p].name} 지정`);
        b.addEventListener("click", () => send({ k: "friend", spec: { type: "player", player: p } }));
        row2.appendChild(b);
      }
      box.appendChild(row2);
      return box;
    }
    if (st.phase === "play") {
      if (pendingCard?.kind === "joker") {
        box.appendChild(el("p", "note", "조커로 시작: 다른 사람이 낼 무늬를 고르세요"));
        const row = el("div", "mt-suits");
        for (const s of M.SUITS) {
          const b = el("button", "btn seg-btn" + (s === "D" || s === "H" ? " redtxt" : ""), M.SUIT_SYM[s]);
          b.addEventListener("click", () => { const c = pendingCard.card; pendingCard = null; send({ k: "play", card: c, opts: { jokerSuit: s } }); render(); });
          row.appendChild(b);
        }
        box.appendChild(row);
        return box;
      }
      if (pendingCard?.kind === "call") {
        box.appendChild(el("p", "note", `${M.cardText(pendingCard.card)}로 조커 콜을 할까요?`));
        const row = el("div", "row");
        const y = el("button", "btn primary", "조커 콜!"), n = el("button", "btn", "그냥 내기");
        y.addEventListener("click", () => { const c = pendingCard.card; pendingCard = null; send({ k: "play", card: c, opts: { call: true } }); render(); });
        n.addEventListener("click", () => { const c = pendingCard.card; pendingCard = null; send({ k: "play", card: c, opts: { call: false } }); render(); });
        row.append(y, n);
        box.appendChild(row);
        return box;
      }
      box.appendChild(el("p", "note", st.trick.cards.length ? "내 차례: 밝은 카드 중 하나를 내세요" : "내 차례: 먼저 낼 카드를 고르세요"));
    }
    return box;
  }

  function dealEndPanel(box) {
    const st = getState();
    const r = st.dealResult;
    box.appendChild(el("h3", null, r.win ? "🎉 주공 편 승리!" : "🛡️ 야당 승리!"));
    const n = r.contract.n, all = st.taken.reduce((a, t) => a + t.length, 0), opp = r.oppGot ?? all - r.got;
    const diff = r.got - n;
    const sum = el("div", "mt-settle");
    sum.appendChild(el("div", "st-main", `공약 ${M.bidText(r.contract)} → 주공 편 ${r.got}장 `
      + (diff >= 0 ? `(${diff ? diff + "장 넘김" : "딱 맞춤"})` : `(${-diff}장 부족)`) + ` · 상대 편 ${opp}장`));
    sum.appendChild(el("div", "st-sub", `주공 ${st.players[r.declarer].name}`
      + (r.friend != null ? ` · 프렌드 ${st.players[r.friend].name}` : " · 프렌드 없음")));
    const dpc = M.discardPoints(st);
    if (dpc.length) sum.appendChild(el("div", "st-sub", `주공이 버린 점수 카드 ${dpc.map(M.cardText).join(" ")} → `
      + (st.opts?.discardCount ? "주공 편으로 셈" : "어느 편 점수도 아님")));
    const mult = r.mult ?? (r.contract.suit === "N" ? 2 : 1) * (r.friend == null ? 2 : 1);
    const mults = r.mults ?? [];
    const base = r.base ?? r.V / mult;
    const formula = r.win ? `(${r.got}−${n}) + (${n}−13)×2 + 1 = ${base}` : `−(${n}−${r.got}) = ${base}`;
    if (r.run) sum.appendChild(el("div", "st-main", "🏃 런! 점수 카드 20장을 모두 먹었어요"));
    if (r.backRun) sum.appendChild(el("div", "st-main", `🔙 백런! 야당이 ${r.oppGot}장을 먹었어요`
      + (st.opts?.backRun === M.BACKRUN_PLEDGE ? ` (기준 ${r.backRunAt}장 = 20−${n}+10)` : ` (기준 ${r.backRunAt ?? st.opts?.backRun}장)`)));
    sum.appendChild(el("div", "st-sub", `기본 점수 ${formula}` + (mult > 1 ? ` × ${mult}${mults.length ? ` (${mults.join("·")})` : ""} = ${r.V}` : "")));
    const roles = r.friend != null
      ? `주공 ×2 = ${fmtD(2 * r.V)} · 프렌드 ×1 = ${fmtD(r.V)} · 상대 편 각 ${fmtD(-r.V)}`
      : `주공 ×4 = ${fmtD(4 * r.V)} · 상대 편 각 ${fmtD(-r.V)}`;
    sum.appendChild(el("div", "st-sub", roles));
    box.appendChild(sum);
    const ol = el("ol", "board");
    st.players.map((pl, i) => ({ pl, i })).sort((a, b) => st.scores[b.i] - st.scores[a.i]).forEach(({ pl, i }) => {
      const li = el("li", i === me ? "me" : "");
      const who = el("span", "who", pl.name);
      if (st.opts?.dealEndCards) who.appendChild(el("small", "taken-line", st.taken[i].length ? st.taken[i].map(M.cardText).join(" ") : "먹은 점수 카드 없음"));
      const prev = st.scores[i] - r.delta[i];
      li.append(who, el("span", "time", `${prev} ${r.delta[i] >= 0 ? "+" : "−"} ${Math.abs(r.delta[i])} = ${st.scores[i]}`));
      ol.appendChild(li);
    });
    box.appendChild(ol);
    if (me >= 0) {
      const next = el("button", "btn primary", M.matchOver(st) ? "최종 결과 보기" : "다음 판");
      next.addEventListener("click", () => { showTrick = null; bidSuit = null; bidN = null; send({ k: "next" }); });
      box.appendChild(next);
      // 무제한 게임: 판 끝에서 끝내기 (탁자는 실수 방지로 두 번 눌러야)
      if (M.isUnlimited(st)) {
        const end = el("button", "btn", armedEnd > Date.now() ? "한 번 더 누르면 게임을 끝내요" : "🏁 여기서 끝내기");
        end.addEventListener("click", () => {
          if (multi && armedEnd <= Date.now()) { armedEnd = Date.now() + 5000; render(); setTimeout(render, 5100); return; }
          armedEnd = 0; showTrick = null; bidSuit = null; bidN = null; send({ k: "end" });
        });
        box.appendChild(end);
      }
      const sec = st.opts?.turnSec ?? 120;
      if (multi) box.appendChild(el("p", "note", "탁자에 앉은 누구든 눌러서 넘길 수 있어요" + (sec ? ` · ${sec}초 동안 아무도 안 누르면 저절로 넘어가요` : "")));
    }
    return box;
  }
  function matchEndPanel(box) {
    const st = getState();
    box.appendChild(el("h3", null, "🏁 게임 끝!"));
    const ol = el("ol", "board");
    const ranked = st.players.map((pl, i) => ({ pl, i })).sort((a, b) => st.scores[b.i] - st.scores[a.i]);
    ranked.forEach(({ pl, i }, k) => {
      const li = el("li", i === me ? "me" : "");
      li.append(el("span", "rank", ["🥇", "🥈", "🥉"][k] || `${k + 1}위`), el("span", "who", pl.name), el("span", "time", `${st.scores[i]}점`));
      ol.appendChild(li);
    });
    box.appendChild(ol);
    if (!saved) { saved = true; onMatchEnd?.(st, me); }
    return box;
  }

  update();
  return { update, flash: setFlash, waiting: () => !!showTrick, paused: () => !!paused };
}
