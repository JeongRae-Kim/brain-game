// 고양이 찾기 생성기 점검: node tools/cats-check.mjs [단계별 게임 수]
// 답이 하나뿐인지, 추리만으로 풀리는지, 같은 seed면 같은 문제인지 확인
import { makeCats, otherSolution, grade } from "../cats.js";

const N = Number(process.argv[2] || 200);
let bad = 0;
for (let stage = 1; stage <= 5; stage++) {
  let max = 0;
  for (let k = 0; k < N; k++) {
    const seed = k * 7919 + 1, t = performance.now();
    const boards = makeCats(seed, stage);
    max = Math.max(max, performance.now() - t);
    for (const b of boards) if (otherSolution(b.n, b.reg, b.cols) || !grade(b.n, b.reg)) bad++;
    if (JSON.stringify(boards) !== JSON.stringify(makeCats(seed, stage))) bad++;
  }
  console.log(`${stage}단계: ${N * 3}판, 가장 오래 걸린 생성 ${max.toFixed(0)}ms`);
}
console.log(bad ? `문제 ${bad}건` : "모두 정상");
process.exit(bad ? 1 : 0);
