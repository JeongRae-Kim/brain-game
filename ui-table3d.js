// 🎪 마이티 현장 탁자 — 둘러앉은 원탁, 동물 캐릭터, 카드가 가운데로 날아가고 이긴 사람에게 쓸려 감
// 규칙·진행은 건드리지 않고 보이는 모습만 바꿈. 장소·동물·화면 방식은 각자 기기에 저장 (내 설정)
import * as M from "./mighty.js";

export const ANIMALS = [["🐻", "곰"], ["🐰", "토끼"], ["🦊", "여우"], ["🐧", "펭귄"], ["🐼", "판다"], ["🐯", "호랑이"],
  ["🐶", "강아지"], ["🐱", "고양이"], ["🐷", "돼지"], ["🐵", "원숭이"], ["🦁", "사자"], ["🐨", "코알라"]];
export const PLACES = [
  { id: "room", name: "🪵 원탁", props: [["🪴", 3, 84], ["🪴", 88, 86], ["🫖", 86, 32]] },
  { id: "grass", name: "🌳 잔디밭", props: [["🌳", 1, 30], ["🌼", 6, 90], ["🌷", 89, 91], ["🦋", 88, 32], ["🧺", 3, 72]] },
  { id: "beach", name: "🏖️ 백사장", props: [["⛱️", 88, 30], ["🐚", 5, 91], ["🦀", 89, 91], ["🍹", 3, 32]] },
  { id: "pavilion", name: "🏯 정자 평상", props: [["🎐", 16, 3], ["🎐", 78, 3], ["🍉", 88, 89], ["🫖", 3, 89]] },
  { id: "valley", name: "🏞️ 계곡 바위", props: [["🌲", 89, 30], ["🪨", 3, 88], ["🐟", 6, 30], ["🍃", 89, 89]] }
];
const ANIMAL_SET = new Set(ANIMALS.map(a => a[0]));
// 컴퓨터 자리는 자리 번호로 정해진 동물 (사람이 고른 동물과 겹쳐도 괜찮음)
const BOT_ANIMALS = ["🐧", "🐼", "🐨", "🐵", "🐷"];

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* 무시 */ } }
};
export const isLiveView = () => store.get("bg-mighty-view") === "live";       // 기본은 간단 화면
export const setLiveView = on => store.set("bg-mighty-view", on ? "live" : "simple");
export const myPlace = () => { const p = store.get("bg-mighty-place"); return PLACES.some(x => x.id === p) ? p : "room"; };
export const myAnimal = () => { const a = store.get("bg-mighty-animal"); return ANIMAL_SET.has(a) ? a : "🐰"; };
export const validAnimal = a => (ANIMAL_SET.has(a) ? a : null);
export const botAnimal = p => BOT_ANIMALS[p % 5];
export const soundOn = () => store.get("bg-mighty-sound") === "on";       // 효과음: 기본 꺼짐

// ---------- 효과음 (소리 파일 없이 기기에서 만들어 냄 · 현장 화면에서만) ----------
let ac = null;
function audio() {
  if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch { ac = null; } }
  if (ac && ac.state === "suspended") ac.resume().catch(() => {});
  return ac;
}
// 브라우저는 사람이 한 번 누른 뒤에야 소리를 내 줌 → 처음 누를 때 깨워 둠
if (typeof document !== "undefined") {
  const wake = () => { if (soundOn()) audio(); };
  document.addEventListener("pointerdown", wake, { passive: true });
  document.addEventListener("keydown", wake);
}
function tone(f, t0, dur, type = "sine", vol = 0.18, f2) {
  const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + t0;
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(ac.destination);
  o.start(t); o.stop(t + dur + 0.02);
}
function noise(t0, dur, vol = 0.15, hp = 1200) {
  const b = ac.createBuffer(1, Math.ceil(ac.sampleRate * dur), ac.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  f.type = "highpass"; f.frequency.value = hp; g.gain.value = vol;
  s.buffer = b; s.connect(f).connect(g).connect(ac.destination); s.start(ac.currentTime + t0);
}
const SFX = {
  card: () => noise(0, 0.07, 0.22, 1800),
  deal: () => noise(0, 0.04, 0.1, 2500),
  sweep: () => noise(0, 0.3, 0.12, 600),
  turn: () => { tone(880, 0, 0.18); tone(1320, 0.12, 0.25); },
  bid: () => tone(520, 0, 0.12, "triangle", 0.14),
  crown: () => { tone(523, 0, 0.14, "triangle"); tone(659, 0.12, 0.14, "triangle"); tone(784, 0.24, 0.3, "triangle"); },
  friend: () => { tone(660, 0, 0.15); tone(880, 0.1, 0.15); tone(1100, 0.2, 0.3); },
  mighty: () => { tone(110, 0, 0.5, "sawtooth", 0.16, 55); tone(880, 0.05, 0.4, "square", 0.07, 1760); },
  joker: () => { tone(740, 0, 0.12, "square", 0.06); tone(554, 0.1, 0.12, "square", 0.06); tone(740, 0.2, 0.2, "square", 0.06); },
  win: () => [523, 659, 784, 1046].forEach((f, i) => tone(f, i * 0.13, 0.3, "triangle", 0.16)),
  lose: () => [392, 349, 311, 262].forEach((f, i) => tone(f, i * 0.18, 0.35, "sine", 0.14))
};
export function sfx(k) {
  if (!soundOn() || !audio() || ac.state !== "running") return;
  try { SFX[k](); } catch { /* 소리는 없어도 됨 */ }
}

// 내 동물이 바뀌면 알려 줄 곳 (여러 사람 탁자: 방 사람 목록에 저장)
let animalHook = null;
export function onMyAnimalChange(fn) { animalHook = fn; }

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

// 내 설정: 놀이 장소 + 내 동물 (연습판 설정, 탁자 화면에서 함께 씀)
export function decorBox({ onChange } = {}) {
  const box = el("div", "lt-decor");
  box.appendChild(el("p", "note", "🎪 놀이 장소 (현장 화면에서만 보여요 · 내 기기에만 저장)"));
  const pl = el("div", "seg wrap");
  const pBtns = PLACES.map(p => {
    const b = el("button", "btn seg-btn" + (p.id === myPlace() ? " selected" : ""), p.name);
    b.type = "button";
    b.addEventListener("click", () => {
      store.set("bg-mighty-place", p.id);
      pBtns.forEach(x => x.classList.toggle("selected", x === b));
      onChange?.();
    });
    pl.appendChild(b);
    return b;
  });
  box.appendChild(pl);
  box.appendChild(el("p", "note", "🐾 내 동물 (함께 하는 탁자에서는 다른 사람에게도 보여요)"));
  const grid = el("div", "lt-animals");
  const aBtns = ANIMALS.map(([a, name]) => {
    const b = el("button", "lt-animal" + (a === myAnimal() ? " selected" : ""), a);
    b.type = "button";
    b.title = name;
    b.setAttribute("aria-label", name);
    b.addEventListener("click", () => {
      store.set("bg-mighty-animal", a);
      aBtns.forEach(x => x.classList.toggle("selected", x === b));
      animalHook?.(a);
      onChange?.();
    });
    grid.appendChild(b);
    return b;
  });
  box.appendChild(grid);
  const lab = el("label", "lt-sound");
  const cb = el("input");
  cb.type = "checkbox";
  cb.checked = soundOn();
  cb.addEventListener("change", () => {
    store.set("bg-mighty-sound", cb.checked ? "on" : "off");
    if (cb.checked) { audio(); setTimeout(() => sfx("turn"), 50); }
  });
  lab.append(cb, el("span", null, "🔊 효과음 (현장 화면에서만 · 내 기기에만 저장)"));
  box.appendChild(lab);
  return box;
}

// 자리: 나(또는 구경할 때 1번 자리)는 늘 아래, 다음 사람부터 시계 방향(왼쪽 → 위 → 오른쪽)
const POS = [{ x: 50, y: 87 }, { x: 14, y: 56 }, { x: 28, y: 15 }, { x: 72, y: 15 }, { x: 86, y: 56 }];
const ROT = [-3, 7, -8, 6, -6];
const SUIT_SYM = { S: "♠", D: "◆", H: "♥", C: "♣" };

function pileCard(c) {
  const e = el("div", "lt-card" + (c === "JK" ? " jk" : (c[0] === "H" || c[0] === "D") ? " red" : ""));
  if (c === "JK") e.textContent = "🃏";
  else {
    e.appendChild(el("span", "r", M.RANK_TXT[M.rankOf(c)] || String(M.rankOf(c))));
    e.appendChild(el("span", "s", SUIT_SYM[M.suitOf(c)]));
  }
  e.setAttribute("aria-label", M.cardText(c));
  return e;
}

// 탁자 하나 (화면을 다시 그려도 같은 요소를 계속 써서 움직임이 끊기지 않음)
// 2단계: 게임 상태가 바뀐 것을 보고 이 기기에서 스스로 연출함 (기기끼리 새로 주고받는 것 없음)
export function createLiveTable() {
  const stage = el("div", "lt-stage");
  const scene = el("div", "lt-scene");
  const props = el("div", "lt-props");
  const floor = el("div", "lt-floor");
  floor.appendChild(el("div", "lt-mat"));
  const head = el("div", "lt-head");
  const tallySlot = el("div", "lt-tally");
  const layer = el("div", "lt-layer");
  const seatsEl = el("div", "lt-seats");
  const fxEl = el("div", "lt-fx");          // 말풍선·하트 (카드보다 위)
  stage.append(scene, props, floor, head, tallySlot, layer, seatsEl, fxEl);
  const seats = Array.from({ length: 5 }, () => {
    const s = el("div", "lt-seat");
    const ava = el("div", "lt-ava");
    const em = el("span", "lt-em");
    const badge = el("span", "lt-badge");
    ava.append(em, badge);
    const tag = el("div", "lt-tag");
    const pileEl = el("div", "lt-pile");
    s.append(ava, tag, pileEl);
    seatsEl.appendChild(s);
    const bub = el("div", "lt-bubble");
    fxEl.appendChild(bub);
    return { s, ava, em, badge, tag, pileEl, bub, bubTimer: null };
  });
  let place = null, base = -1, mounted = false;
  let pile = { key: null, els: new Map() };
  const seen = {};                          // 이미 연출한 일 (같은 일을 두 번 하지 않게)

  const posOf = p => POS[(p - base + 5) % 5];
  const slotOf = p => { const q = posOf(p); return { x: 50 + (q.x - 50) * 0.3, y: 48 + (q.y - 50) * 0.3 }; };
  const once = (k, v) => { if (seen[k] === v) return false; seen[k] = v; return true; };

  function setPlace(id) {
    if (id === place) return;
    place = id;
    PLACES.forEach(p => stage.classList.toggle("p-" + p.id, p.id === id));
    props.textContent = "";
    for (const [e, x, y] of PLACES.find(p => p.id === id).props) {
      const s = el("span", null, e);
      s.style.left = x + "%"; s.style.top = y + "%";
      props.appendChild(s);
    }
  }

  function sweep(els, winner, ms) {
    const to = winner != null ? posOf(winner) : { x: 50, y: 48 };
    for (const e of els.values()) {
      e.style.setProperty("--t", ms + "ms");
      e.style.left = to.x + "%"; e.style.top = to.y + "%";
      e.style.transform = "translate(-50%,-50%) scale(.3)";
      e.style.opacity = "0";
      setTimeout(() => e.remove(), ms + 50);
    }
  }

  // ---------- 연출 ----------
  const restart = (e, cls) => { e.classList.remove(cls); void e.offsetWidth; e.classList.add(cls); };
  function say(p, text, kind = "") {
    const b = seats[p].bub;
    clearTimeout(seats[p].bubTimer);
    b.textContent = text;
    b.className = "lt-bubble" + (kind ? " " + kind : "") + (posOf(p).y < 30 ? " below" : "");
    void b.offsetWidth;
    b.classList.add("on");
    seats[p].bubTimer = setTimeout(() => b.classList.remove("on"), 1900);
  }
  function hop(p) { const a = seats[p].ava; a.classList.remove("dance", "droop"); restart(a, "hop"); }
  function hearts(from, to, e = "💛", n = 5) {
    const a = posOf(from), b = posOf(to);
    for (let k = 0; k < n; k++) {
      const s = el("span", "lt-spark", e);
      s.style.left = a.x + "%"; s.style.top = (a.y - 6) + "%";
      fxEl.appendChild(s);
      setTimeout(() => {
        s.style.left = (b.x + Math.random() * 10 - 5) + "%"; s.style.top = (b.y - 6 + Math.random() * 10 - 5) + "%";
        s.style.opacity = "0"; s.style.transform = "translate(-50%,-50%) scale(1.6)";
      }, 30 + k * 120);
      setTimeout(() => s.remove(), 1200 + k * 120);
    }
  }
  function dealOut() {
    for (let r = 0; r < 10; r++) for (let i = 0; i < 5; i++) {
      const k = r * 5 + i;
      setTimeout(() => {
        const e = el("div", "lt-card back");
        e.style.setProperty("--t", "320ms");
        e.style.left = "50%"; e.style.top = "48%";
        layer.appendChild(e);
        e.getBoundingClientRect();
        const q = POS[i];
        e.style.left = q.x + "%"; e.style.top = q.y + "%"; e.style.opacity = "0";
        e.style.transform = `translate(-50%,-50%) rotate(${i * 70}deg) scale(.6)`;
        setTimeout(() => e.remove(), 380);
        if (i === 0) sfx("deal");
      }, (r < 2 ? k * 70 : 700 + (k - 10) * 35));
    }
  }
  const bidWord = a => (a === "pass" ? "패스" : `${M.bidText(a)}!`);
  function friendWord(st) {
    const f = st.friend;
    if (f.type === "card") return `프렌드는 ${M.cardText(f.card)}!`;
    if (f.type === "player") return `${st.players[f.idx].name} 프렌드!`;
    if (f.type === "first") return "초구 프렌드!";
    return "노프렌드!";
  }

  // 상태를 보고 할 연출 (go=false면 기억만 하고 움직이지 않음: 처음 열거나 간단 화면에서 돌아왔을 때)
  function effects(st, me, showTrick, go) {
    const dn = st.dealNo;
    const d = st.contract?.declarer;
    // 새 판: 춤·고개 숙임 지우고 나눠 주기
    if (once("deal", dn)) {
      seats.forEach(x => x.ava.classList.remove("dance", "droop", "hop"));
      // 막 나눈 판이면 (처음 열었을 때도) 나눠 주기를 보여 줌
      if (stage.isConnected && st.phase === "bid" && !st.bidLog?.length) dealOut();
    }
    // 공약 말풍선
    const log = st.bidLog || [];
    if (seen.bidDeal !== dn) { seen.bidDeal = dn; seen.bidN = go ? 0 : log.length; }
    for (; seen.bidN < log.length; seen.bidN++) {
      const { p, a } = log[seen.bidN];
      if (go) { say(p, bidWord(a), a === "pass" ? "pass" : ""); sfx("bid"); }
    }
    // 주공 👑
    if (st.contract && st.phase !== "bid" && once("crown", dn) && go) {
      restart(seats[d].badge, "drop"); hop(d); sfx("crown");
    }
    // 밑장 보고 기루다 바꿈
    if (st.kittyLog?.newTrump && st.contract && once("swap", dn) && go) say(d, `기루다 ${M.SUIT_SYM[st.contract.suit] || "노기루다"}로!`, "hot");
    // 프렌드 부르기
    const f = st.friend;
    if (f && st.phase !== "friend" && once("fcall", dn) && go) say(d, friendWord(st));
    // 프렌드 드러남 🤝
    if (f && f.revealed && f.idx != null && once("frev", dn) && go) {
      restart(seats[f.idx].badge, "pop"); hop(f.idx); hearts(f.idx, d); sfx("friend");
      if (f.type === "card") setTimeout(() => say(f.idx, "제가 프렌드!", "hot"), 500);
    }
    // 트릭 이김: 이긴 동물이 폴짝
    if (showTrick && once("won", `${dn}-${showTrick.src.trickNo}`) && go) hop(showTrick.src.winner);
    // 판 끝: 이긴 편 춤, 진 편 고개 숙임
    const r = st.dealResult;
    if (st.phase === "dealEnd" && r && !showTrick && once("end", dn) && go) {
      for (let p = 0; p < 5; p++) {
        const gov = p === r.declarer || p === r.friend;
        const a = seats[p].ava;
        a.classList.remove("hop", "dance", "droop");
        void a.offsetWidth;
        a.classList.add(gov === r.win ? "dance" : "droop");
      }
      const meGov = me >= 0 ? (me === r.declarer || me === r.friend) : true;
      sfx(meGov === r.win ? "win" : "lose");
    }
    // 내 차례 알림 소리
    const turn = M.whoActs(st);
    if (me >= 0 && turn === me && !showTrick) {
      if (once("turn", `${dn}-${st.phase}-${st.trickNo}-${st.trick?.cards.length ?? 0}-${log.length}`) && go) sfx("turn");
    } else seen.turn = null;
  }
  // 막 나온 카드에 따른 연출
  function cardFx(st, p, card, first, called) {
    if (card === M.mightyCard(st)) {
      say(p, "마이티!", "hot"); restart(stage, "shake"); sfx("mighty");
    } else if (card === "JK") {
      say(p, "조커!", "hot"); sfx("joker");
    } else if (first && called) {
      say(p, "조커 콜!", "hot"); sfx("joker");
    } else sfx("card");
  }

  // 이름표 옆 먹은 점수 더미: 뒤집힌 카드로 장수만 (카드 이름은 '먹은 점수 카드 보여 주기'를 켰을 때 이름표에 글자로)
  // 트릭 결과를 보여 주는 동안은 아직 쓸려 가기 전이라 그 트릭 점수는 빼고 셈
  function drawPile(st, p, showTrick) {
    const box = seats[p].pileEl;
    let n = (st.phase === "play" || st.phase === "dealEnd") ? st.taken[p].length : 0;
    if (showTrick && showTrick.src.winner === p) n -= showTrick.src.cards.filter(x => M.isPoint(x.card)).length;
    n = Math.max(0, n);
    if (box.childElementCount === n) return;
    box.textContent = "";
    for (let i = 0; i < n; i++) box.appendChild(el("span", "lt-mini"));
    box.title = `점수 카드 ${n}장`;
  }

  // st: 상태 · me: 내 자리(-1 구경) · showTrick: 막 끝난 트릭을 보여 주는 중이면 그 트릭
  // seatTag(p): 자리 이름표(기존 자리 상자) · animalOf(p) · headText · tally(요소) · flyMs: 카드 움직이는 시간
  function sync({ st, me, showTrick, seatTag, animalOf, headText, tally, flyMs }) {
    setPlace(myPlace());
    const nb = me >= 0 ? me : 0;
    if (nb !== base) { base = nb; for (const e of pile.els.values()) e.remove(); pile = { key: null, els: new Map() }; }
    const go = mounted && stage.isConnected;
    const turn = M.whoActs(st);
    const f = st.friend;
    for (let p = 0; p < 5; p++) {
      const { s, em, badge, tag, bub } = seats[p];
      const q = posOf(p);
      s.style.left = q.x + "%"; s.style.top = q.y + "%";
      bub.style.left = q.x + "%"; bub.style.top = q.y + "%";
      s.classList.toggle("turn", turn === p && !showTrick);
      s.classList.toggle("bottom", q === POS[0]);
      em.textContent = animalOf(p);
      badge.textContent = st.contract && st.phase !== "bid" && p === st.contract.declarer ? "👑"
        : f && f.revealed && f.idx === p ? "🤝" : "";
      tag.textContent = "";
      tag.appendChild(seatTag(p));
      drawPile(st, p, showTrick);
    }
    head.textContent = headText || "";
    head.hidden = !headText;
    tallySlot.textContent = "";
    if (tally) tallySlot.appendChild(tally);
    tallySlot.hidden = !tally;
    effects(st, me, showTrick, go);

    // 가운데 카드: 지금 트릭(또는 막 끝난 트릭)
    let cards = [], key = `${st.dealNo}-x`, called = false;
    if (showTrick) { cards = showTrick.src.cards; key = `${st.dealNo}-${showTrick.src.trickNo}`; called = !!showTrick.src.called; }
    else if (st.phase === "play" && st.trick) { cards = st.trick.cards; key = `${st.dealNo}-${st.trickNo}`; called = !!st.trick.called; }
    if (key !== pile.key) {
      if (pile.els.size) {
        const lt = st.lastTrick;
        const won = lt && pile.key === `${st.dealNo}-${lt.trickNo}` ? lt.winner : null;
        sweep(pile.els, won, go ? flyMs : 0);
        if (go && won != null) sfx("sweep");
      }
      pile = { key, els: new Map() };
    }
    cards.forEach(({ p, card }, i) => {
      if (pile.els.has(p)) return;
      const e = pileCard(card);
      const from = posOf(p), to = slotOf(p);
      e.style.setProperty("--t", (go ? flyMs : 0) + "ms");
      e.style.left = from.x + "%"; e.style.top = from.y + "%";
      e.style.transform = "translate(-50%,-50%) scale(.5)";
      e.style.opacity = go ? ".3" : "1";
      layer.appendChild(e);
      e.getBoundingClientRect();           // 시작 위치를 먼저 그리게 함
      e.style.left = to.x + "%"; e.style.top = to.y + "%";
      e.style.transform = `translate(-50%,-50%) rotate(${ROT[(p - base + 5) % 5]}deg)`;
      e.style.opacity = "1";
      pile.els.set(p, e);
      if (go) cardFx(st, p, card, i === 0, called);
    });
    for (const [p, e] of pile.els) e.classList.toggle("win", !!showTrick && p === showTrick.src.winner);
    mounted = true;
  }
  // 간단 화면으로 바꾸면: 다시 켤 때 그동안 지난 일을 한꺼번에 연출하지 않게
  function hide() { mounted = false; }

  return { el: stage, sync, hide };
}
