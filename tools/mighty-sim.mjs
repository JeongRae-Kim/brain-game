// 🃏 마이티 컴퓨터 맞붙이기 (같은 패 비교) — 화면과 상관없는 개발용 스크립트
// 쓰는 법: node tools/mighty-sim.mjs '{"new":{"dpen":0.9},"old":{},"deals":2000,"opts":{"runBonus":true,"backRun":11}}'
//  - 같은 패(seed)를 한 번은 모두 old로, 한 번은 한 자리만 new로 둬서 그 자리 점수 차이를 잼 (5자리 돌아가며)
//  - new/old는 globalThis.__AIX 손잡이 값 (mighty.js 참고). 결과: 판당 평균 점수 차이 ± 표준오차
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import os from "node:os";
import { fileURLToPath } from "node:url";

const self = fileURLToPath(import.meta.url);

async function runRange({ from, to, cfg }) {
  const M = await import("../mighty.js");
  const { rng } = await import("../games.js");
  const level = cfg.level || "high";
  const play = (seed, seatNew) => {
    const players = Array.from({ length: 5 }, (_, i) => ({ id: "c" + i, name: "c" + i, ai: true }));
    const st = M.newMatch({ players, seed, length: { deals: 1 }, opts: { aiLevel: level, ...(cfg.opts || {}) } });
    const r = rng(seed * 31 + 7);
    for (let g = 0; g < 20000 && st.phase !== "dealEnd" && st.phase !== "matchEnd"; g++) {
      const p = M.whoActs(st);
      globalThis.__AIX = p === seatNew ? cfg.new : cfg.old;
      M.aiStep(st, p, r);
    }
    return st;
  };
  const diffs = [];
  let changed = 0;
  for (let seed = from; seed < to; seed++) {
    const base = play(seed, -1);
    for (let k = 0; k < 5; k++) {
      const v = play(seed, k);
      const d = v.scores[k] - base.scores[k];
      if (d !== 0 || JSON.stringify(v.contract) !== JSON.stringify(base.contract) || String(v.discards) !== String(base.discards)) changed++;
      diffs.push(d);
    }
  }
  return { diffs, changed };
}

if (isMainThread) {
  const cfg = JSON.parse(process.argv[2] || "{}");
  const deals = cfg.deals || 1000, start = cfg.start || 1;
  const W = Math.min(cfg.workers || os.cpus().length, deals);
  const chunk = Math.ceil(deals / W);
  const t0 = Date.now();
  const parts = await Promise.all(Array.from({ length: W }, (_, i) => new Promise((res, rej) => {
    const from = start + i * chunk, to = Math.min(start + deals, from + chunk);
    const w = new Worker(self, { workerData: { from, to, cfg } });
    w.on("message", res); w.on("error", rej);
  })));
  const diffs = parts.flatMap(x => x.diffs), changed = parts.reduce((a, x) => a + x.changed, 0);
  const n = diffs.length, mean = diffs.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(diffs.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1));
  console.log(JSON.stringify({ new: cfg.new, opts: cfg.opts, deals, samples: n, changed, mean: +mean.toFixed(4), se: +(sd / Math.sqrt(n)).toFixed(4), sec: (Date.now() - t0) / 1000 }));
} else {
  parentPort.postMessage(await runRange(workerData));
}
