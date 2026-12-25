// 🐱 고양이 찾기 화면 — 가로줄·세로줄·색깔 구역마다 한 마리, 대각선으로도 붙지 않음
import { makeCats } from "./cats.js";
import { HINT_PENALTY_MS, MAX_HINTS } from "./games.js";

const LIVES = 3;
const EMPTY = 0, MARK = 1, CAT = 2;
const TINT = ["#ffd36e", "#a9d8f5", "#f7b3c2", "#b9e0a0", "#d3bdf0", "#ffb287", "#93dccb", "#e3d6c3", "#c3cad6"];
const COAT = [["#f2a24a", "#cf7626"], ["#5b5a66", "#3c3b46"], ["#f7f1e6", "#e0a15c"], ["#a9adb8", "#7d828f"], ["#e9d3b2", "#7a5a43"]];
const RULE = "가로줄, 세로줄, 색깔 구역마다 고양이가 한 마리씩 있어요. 고양이끼리는 대각선으로도 붙지 않아요.";

function catSvg(k) {
  const [a, b] = COAT[k % COAT.length];
  return `<svg viewBox="0 0 100 100" aria-hidden="true">
<path d="M14 46 17 10q1-5 6-2l20 15h14L77 8q5-3 6 2l3 36z" fill="${a}"/>
<path d="M22 32 24 17l13 10zM78 32 76 17 63 27z" fill="#f59a9a"/>
<ellipse cx="50" cy="57" rx="40" ry="35" fill="${a}"/>
<path d="M42 23h16l-3 15q-5 5-10 0zM10 55q10-2 14 3l-12 8zM90 55q-10-2-14 3l12 8z" fill="${b}"/>
<ellipse cx="50" cy="70" rx="17" ry="12" fill="#fff8ee"/>
<circle cx="33" cy="53" r="8.5" fill="#fff"/><circle cx="67" cy="53" r="8.5" fill="#fff"/>
<circle cx="34" cy="54" r="6" fill="#2b2118"/><circle cx="66" cy="54" r="6" fill="#2b2118"/>
<circle cx="36" cy="51" r="2" fill="#fff"/><circle cx="68" cy="51" r="2" fill="#fff"/>
<path d="M45 63h10l-5 6z" fill="#e8706f"/>
<path d="M50 69q-1 7-8 5M50 69q1 7 8 5" stroke="#2b2118" stroke-width="2.5" fill="none" stroke-linecap="round"/>
<path d="M4 63l20 3M5 75l19-3M96 63l-20 3M95 75l-19-3" stroke="#8a7a6a" stroke-width="2" stroke-linecap="round"/></svg>`;
}
const MARK_SVG = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 4l12 12M16 4 4 16" stroke="#4b4036" stroke-width="3" stroke-linecap="round"/></svg>';

export function playCats(ctx) {
  const boards = makeCats(ctx.seed, ctx.level);
  let bi = 0, B, st, cells, lives, busy = false, mode = "mark";
  let hints = 0, found = 0, wrong = 0;
  let paint = null;            // 끌어서 ✕ 치는 중이면 칠할 값

  ctx.grid.className = "cats";
  ctx.grid.style.gridTemplateColumns = "";
  ctx.grid.textContent = "";
  const bd = document.createElement("div");
  bd.className = "cats-bd";
  ctx.grid.appendChild(bd);

  const tools = document.createElement("div");
  tools.className = "cats-tools";
  const mk = (html, fn) => {
    const b = document.createElement("button");
    b.className = "btn";
    b.type = "button";
    b.innerHTML = html;
    b.addEventListener("click", fn);
    tools.appendChild(b);
    return b;
  };
  const markBtn = mk(MARK_SVG + "없는 칸 표시", () => setMode("mark"));
  const catBtn = mk(catSvg(0) + "고양이 찾기", () => setMode("cat"));
  mk("✕ 모두 지우기", () => {
    if (stopped()) return;
    st = st.map(v => (v === CAT ? CAT : EMPTY));
    render();
  });
  const hintBtn = mk("", useHint);
  const msg = document.createElement("p");
  msg.className = "note cats-msg";
  msg.setAttribute("role", "status");
  ctx.controls.append(tools, msg);

  const stopped = () => busy || ctx.isOver();
  const isCat = i => B.cols[Math.floor(i / B.n)] === i % B.n;
  const setMode = m => {
    mode = m;
    for (const [b, k] of [[markBtn, "mark"], [catBtn, "cat"]]) {
      b.classList.toggle("on", m === k);
      b.setAttribute("aria-pressed", m === k);
    }
  };

  function openBoard() {
    B = boards[bi];
    const n = B.n;
    st = Array(n * n).fill(EMPTY);
    lives = LIVES;
    busy = false;
    paint = null;
    bd.style.gridTemplateColumns = `repeat(${n}, minmax(0, 1fr))`;
    bd.textContent = "";
    cells = B.reg.map((g, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.style.background = TINT[g];
      if (i % n < n - 1 && B.reg[i + 1] !== g) b.style.borderRightWidth = "3px";
      if (i + n < n * n && B.reg[i + n] !== g) b.style.borderBottomWidth = "3px";
      bd.appendChild(b);
      return b;
    });
    msg.textContent = RULE;
    setMode("mark");
    render();
  }

  function render() {
    const n = B.n;
    cells.forEach((b, i) => {
      if (b.dataset.v === String(st[i])) return;
      b.dataset.v = st[i];
      b.className = st[i] === CAT ? "cat" : st[i] === MARK ? "mark" : "";
      b.innerHTML = st[i] === CAT ? catSvg(B.reg[i]) : st[i] === MARK ? MARK_SVG : "";
      b.setAttribute("aria-label", `${Math.floor(i / n) + 1}줄 ${i % n + 1}칸 구역 ${B.reg[i] + 1} ${["", "없음", "고양이"][st[i]]}`);
    });
    ctx.progress.textContent = `${bi + 1}/${boards.length}판 · ${st.filter(v => v === CAT).length}/${n}마리`;
    ctx.prompt.textContent = "❤️".repeat(lives) + "🤍".repeat(LIVES - lives);
    ctx.prompt.setAttribute("aria-label", `남은 기회 ${lives}번`);
    hintBtn.textContent = `힌트 ${MAX_HINTS - hints}개 (+30초)`;
    hintBtn.disabled = hints >= MAX_HINTS;
  }

  function placeCat(i) {
    const n = B.n, r = Math.floor(i / n), c = i % n;
    st[i] = CAT;
    found++;
    // 이제 고양이가 있을 수 없는 칸은 자동으로 ✕
    st.forEach((v, j) => {
      const a = Math.floor(j / n), b = j % n;
      if (v === EMPTY && (a === r || b === c || B.reg[j] === B.reg[i] || (Math.abs(a - r) < 2 && Math.abs(b - c) < 2))) st[j] = MARK;
    });
    render();
    if (st.filter(v => v === CAT).length < n) return;
    busy = true;
    if (bi === boards.length - 1) {
      setTimeout(() => ctx.finish({ hints, wrong }), 400);
      return;
    }
    msg.textContent = "다 찾았어요! 다음 판으로 갈게요.";
    setTimeout(() => {
      if (ctx.isOver()) return;
      bi++;
      openBoard();
    }, 700);
  }

  function guess(i) {
    if (st[i] === CAT) return;
    if (isCat(i)) {
      msg.textContent = "찾았어요! 있을 수 없는 칸은 자동으로 ✕ 했어요.";
      placeCat(i);
      return;
    }
    lives--;
    wrong++;
    st[i] = MARK;
    render();
    const b = cells[i];
    b.classList.add("miss");
    setTimeout(() => b.classList.remove("miss"), 400);
    msg.textContent = `여기는 고양이가 없어요. 남은 기회 ${lives}번`;
    if (lives) return;
    busy = true;
    setTimeout(() => ctx.finish({ partial: true, failed: true, score: found, scoreText: `고양이 ${found}마리`, hints, wrong }), 700);
  }

  function useHint() {
    if (stopped() || hints >= MAX_HINTS) return;
    const i = st.findIndex((v, k) => v !== CAT && isCat(k));
    if (i < 0) return;
    hints++;
    ctx.addPenalty(HINT_PENALTY_MS);
    ctx.toast("힌트 사용 · +30초");
    msg.textContent = "힌트로 한 마리를 찾았어요.";
    placeCat(i);
  }

  // 누르기·끌기 (✕는 끌어서 여러 칸, 고양이는 한 칸씩)
  const cellAt = e => cells.indexOf(document.elementFromPoint(e.clientX, e.clientY)?.closest("button"));
  bd.addEventListener("pointerdown", e => {
    const i = cellAt(e);
    if (i < 0 || stopped() || e.button || !e.isPrimary) return;
    if (mode === "cat") { guess(i); return; }
    if (st[i] === CAT) return;
    paint = st[i] === MARK ? EMPTY : MARK;
    st[i] = paint;
    render();
  });
  bd.addEventListener("pointermove", e => {
    if (!e.buttons) paint = null;
    if (paint === null || stopped() || !e.isPrimary) return;
    const i = cellAt(e);
    if (i < 0 || st[i] === CAT || st[i] === paint) return;
    st[i] = paint;
    render();
  });
  for (const t of ["pointerup", "pointercancel"]) bd.addEventListener(t, () => { paint = null; });
  // 키보드(탭 → 엔터·스페이스): 이때의 click은 detail이 0
  bd.addEventListener("click", e => {
    const i = cells.indexOf(e.target.closest("button"));
    if (e.detail || i < 0 || stopped()) return;
    if (mode === "cat") guess(i);
    else if (st[i] !== CAT) { st[i] = st[i] === MARK ? EMPTY : MARK; render(); }
  });

  openBoard();
}
