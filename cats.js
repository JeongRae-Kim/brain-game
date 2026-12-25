// 🐱 고양이 찾기 문제 생성기 (seed가 같으면 같은 문제, 답은 항상 하나, 찍지 않고 풀 수 있음)
import { rng, shuffle } from "./games.js";

// 단계별 판 구성: 크기 n, 필요한 추리 수준 lo~hi (1 한 칸 남음, 2 줄·구역 겹쳐 보기, 3 여러 구역 묶어 보기)
const CAT_STAGES = {
  1: [[4, 1, 2], [5, 1, 2], [5, 1, 2]],
  2: [[5, 1, 2], [6, 1, 2], [6, 2, 2]],
  3: [[6, 2, 2], [7, 2, 2], [7, 2, 2]],
  4: [[7, 2, 2], [8, 2, 2], [8, 2, 3]],
  5: [[8, 2, 3], [9, 2, 3], [9, 3, 3]]
};

function placeCats(n, rand) {
  const cols = [];
  const go = r => {
    if (r === n) return true;
    for (const c of shuffle([...Array(n).keys()], rand)) {
      if (cols.includes(c) || (r && Math.abs(cols[r - 1] - c) < 2)) continue;
      cols[r] = c;
      if (go(r + 1)) return true;
      cols.length = r;
    }
    return false;
  };
  go(0);
  return cols;
}

const nbrs = (n, i) => {
  const r = Math.floor(i / n), c = i % n, o = [];
  if (r) o.push(i - n);
  if (r < n - 1) o.push(i + n);
  if (c) o.push(i - 1);
  if (c < n - 1) o.push(i + 1);
  return o;
};

function growRegions(n, cols, rand) {
  const reg = Array(n * n).fill(-1);
  cols.forEach((c, r) => { reg[r * n + c] = r; });
  const w = cols.map(() => 0.25 + rand());
  for (let left = n * n - n; left > 0;) {
    const open = [];
    reg.forEach((g, i) => { if (g < 0) for (const j of nbrs(n, i)) if (reg[j] >= 0) open.push([i, reg[j]]); });
    const [i, g] = open[Math.floor(rand() * open.length)];
    if (rand() > w[g]) continue;
    reg[i] = g;
    left--;
  }
  return reg;
}

// 정답과 다른 답 하나 찾기 (없으면 null)
export function otherSolution(n, reg, cols) {
  const cur = [], usedC = Array(n).fill(false), usedG = Array(n).fill(false);
  const go = (r, same) => {
    if (r === n) return !same;
    for (let c = 0; c < n; c++) {
      const g = reg[r * n + c];
      if (usedC[c] || usedG[g] || (r && Math.abs(cur[r - 1] - c) < 2)) continue;
      cur[r] = c; usedC[c] = usedG[g] = true;
      if (go(r + 1, same && c === cols[r])) return true;
      usedC[c] = usedG[g] = false;
    }
    return false;
  };
  return go(0, true) ? cur.slice(0, n) : null;
}

function connectedWithout(n, reg, i) {
  const cells = [];
  reg.forEach((g, j) => { if (g === reg[i] && j !== i) cells.push(j); });
  const seen = new Set([cells[0]]), q = [cells[0]];
  while (q.length) for (const j of nbrs(n, q.pop())) if (j !== i && reg[j] === reg[i] && !seen.has(j)) { seen.add(j); q.push(j); }
  return seen.size === cells.length;
}

const cnt = x => { let s = 0; for (; x; x &= x - 1) s++; return s; };

// 사람이 쓰는 추리만으로 풀어 보고 필요한 수준을 돌려줌 (못 풀면 0)
export function grade(n, reg) {
  const N = n * n, cand = Array(N).fill(true);
  const units = [];
  for (let k = 0; k < n; k++) {
    units.push([...Array(n).keys()].map(c => k * n + c), [...Array(n).keys()].map(r => r * n + k),
      [...Array(N).keys()].filter(i => reg[i] === k));
  }
  const row = i => Math.floor(i / n), col = i => i % n;
  const sees = (a, b) => a !== b && (row(a) === row(b) || col(a) === col(b) || reg[a] === reg[b] ||
    (Math.abs(row(a) - row(b)) < 2 && Math.abs(col(a) - col(b)) < 2));
  const placed = new Set();
  let level = 1;
  for (;;) {
    const live = units.map(u => u.filter(i => cand[i]));
    if (live.some(u => !u.length)) return 0;
    const one = live.find(u => u.length === 1 && !placed.has(u[0]));
    if (one) {
      placed.add(one[0]);
      for (let i = 0; i < N; i++) if (sees(one[0], i)) cand[i] = false;
      if (placed.size === n) return level;
      continue;
    }
    let hit = false;
    for (let i = 0; i < N; i++) {
      if (cand[i] && !placed.has(i) && live.some(u => !u.includes(i) && u.every(j => sees(i, j)))) { cand[i] = false; hit = true; }
    }
    if (hit) { level = Math.max(level, 2); continue; }
    // 구역 k개가 줄 k개 안에만 있으면 그 줄의 다른 칸은 비움 (반대도)
    for (let m = 1; m < (1 << n) - 1 && !hit; m++) {
      for (const f of [row, col]) {
        const k = cnt(m);
        let g = 0, l = 0;
        for (let i = 0; i < N; i++) if (cand[i]) { if (m >> reg[i] & 1) l |= 1 << f(i); if (m >> f(i) & 1) g |= 1 << reg[i]; }
        if (cnt(l) === k) for (let i = 0; i < N; i++) if (cand[i] && (l >> f(i) & 1) && !(m >> reg[i] & 1)) { cand[i] = false; hit = true; }
        if (cnt(g) === k) for (let i = 0; i < N; i++) if (cand[i] && (g >> reg[i] & 1) && !(m >> f(i) & 1)) { cand[i] = false; hit = true; }
        if (hit) break;
      }
    }
    if (!hit) return 0;
    level = 3;
  }
}

function makeBoard(n, lo, hi, rand) {
  for (;;) {
    const cols = placeCats(n, rand);
    const reg = growRegions(n, cols, rand);
    let ok = false;
    for (let k = 0; k < 80; k++) {
      const alt = otherSolution(n, reg, cols);
      if (!alt) { ok = true; break; }
      const moves = [];
      alt.forEach((c, r) => {
        const i = r * n + c;
        if (c === cols[r] || !connectedWithout(n, reg, i)) return;
        for (const j of nbrs(n, i)) if (reg[j] !== reg[i]) moves.push([i, reg[j]]);
      });
      if (!moves.length) break;
      const [i, g] = moves[Math.floor(rand() * moves.length)];
      reg[i] = g;
    }
    if (!ok) continue;
    const lv = grade(n, reg);
    if (lv >= lo && lv <= hi) return { n, reg, cols, level: lv };
  }
}

// 한 게임 = 3판. 판마다 { n 크기, reg 칸별 구역, cols 줄별 고양이 자리 }
export function makeCats(seed, stage = 2) {
  const rand = rng(seed);
  return (CAT_STAGES[stage] || CAT_STAGES[2]).map(([n, lo, hi]) => makeBoard(n, lo, hi, rand));
}
