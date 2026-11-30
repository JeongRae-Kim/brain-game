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
  stage.append(scene, props, floor, head, tallySlot, layer, seatsEl);
  const seats = Array.from({ length: 5 }, () => {
    const s = el("div", "lt-seat");
    const ava = el("div", "lt-ava");
    const tag = el("div", "lt-tag");
    s.append(ava, tag);
    seatsEl.appendChild(s);
    return { s, ava, tag };
  });
  let place = null, base = -1, mounted = false;
  let pile = { key: null, els: new Map() };

  const posOf = p => POS[(p - base + 5) % 5];
  const slotOf = p => { const q = posOf(p); return { x: 50 + (q.x - 50) * 0.3, y: 48 + (q.y - 50) * 0.3 }; };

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

  // st: 상태 · me: 내 자리(-1 구경) · showTrick: 막 끝난 트릭을 보여 주는 중이면 그 트릭
  // seatTag(p): 자리 이름표(기존 자리 상자) · animalOf(p) · headText · tally(요소) · flyMs: 카드 움직이는 시간
  function sync({ st, me, showTrick, seatTag, animalOf, headText, tally, flyMs }) {
    setPlace(myPlace());
    const nb = me >= 0 ? me : 0;
    if (nb !== base) { base = nb; for (const e of pile.els.values()) e.remove(); pile = { key: null, els: new Map() }; }
    const turn = M.whoActs(st);
    for (let p = 0; p < 5; p++) {
      const { s, ava, tag } = seats[p];
      const q = posOf(p);
      s.style.left = q.x + "%"; s.style.top = q.y + "%";
      s.classList.toggle("turn", turn === p && !showTrick);
      s.classList.toggle("bottom", q === POS[0]);
      ava.textContent = animalOf(p);
      tag.textContent = "";
      tag.appendChild(seatTag(p));
    }
    head.textContent = headText || "";
    head.hidden = !headText;
    tallySlot.textContent = "";
    if (tally) tallySlot.appendChild(tally);
    tallySlot.hidden = !tally;

    // 가운데 카드: 지금 트릭(또는 막 끝난 트릭)
    let cards = [], key = `${st.dealNo}-x`;
    if (showTrick) { cards = showTrick.src.cards; key = `${st.dealNo}-${showTrick.src.trickNo}`; }
    else if (st.phase === "play" && st.trick) { cards = st.trick.cards; key = `${st.dealNo}-${st.trickNo}`; }
    if (key !== pile.key) {
      if (pile.els.size) {
        const lt = st.lastTrick;
        const won = lt && pile.key === `${st.dealNo}-${lt.trickNo}` ? lt.winner : null;
        sweep(pile.els, won, mounted ? flyMs : 0);
      }
      pile = { key, els: new Map() };
    }
    for (const { p, card } of cards) {
      if (pile.els.has(p)) continue;
      const e = pileCard(card);
      const from = posOf(p), to = slotOf(p);
      const animate = mounted && stage.isConnected;
      e.style.setProperty("--t", (animate ? flyMs : 0) + "ms");
      e.style.left = from.x + "%"; e.style.top = from.y + "%";
      e.style.transform = "translate(-50%,-50%) scale(.5)";
      e.style.opacity = animate ? ".3" : "1";
      layer.appendChild(e);
      e.getBoundingClientRect();           // 시작 위치를 먼저 그리게 함
      e.style.left = to.x + "%"; e.style.top = to.y + "%";
      e.style.transform = `translate(-50%,-50%) rotate(${ROT[(p - base + 5) % 5]}deg)`;
      e.style.opacity = "1";
      pile.els.set(p, e);
    }
    for (const [p, e] of pile.els) e.classList.toggle("win", !!showTrick && p === showTrick.src.winner);
    mounted = true;
  }

  return { el: stage, sync };
}
