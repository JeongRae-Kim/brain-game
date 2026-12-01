// 📜 마이티 복기 — 판이 끝나면 기보를 조용히 저장하고, 관리자만 다시 보며 기보를 글로 복사
// 저장 위치: replays/{방}/{push} (보안 규칙으로 관리자만 읽기, 새로 쓰기만 허용)
import * as M from "./mighty.js";
import { el } from "./ui-mighty.js";

const KEEP = 200;            // 방마다 최근 몇 판까지 남길지
let D = null;                // deps: { db, ref, push, get, set, ROOM, uid(), myName(), toast, show, onBack }
const saved = new Set();     // 같은 판 두 번 저장 방지

export function initReplay(deps) { D = deps; }

// ---------- 저장 ----------
function friendSpec(st) {
  const f = st.friend || {};
  if (f.type === "card") return { type: "card", card: f.card };
  if (f.type === "player") return { type: "player", player: f.idx };
  return { type: f.type || "none" };
}
export function buildReplay(st, mode) {
  return {
    v: 1, at: Date.now(), mode, room: D?.ROOM || "", seed: st.seed, dealNo: st.dealNo, dealer: st.dealer,
    // 연습판의 "나"는 실제 기기 아이디로 바꿔 저장 (복기에서 내 자리를 알아보게)
    players: st.players.map(p => ({ id: p.id === "me" && D?.uid ? D.uid() : String(p.id), name: p.name, ai: !!p.ai })),
    opts: { mightyFixed: !!st.opts?.mightyFixed, aiLevel: st.opts?.aiLevel || "mid", discardCount: !!st.opts?.discardCount, runBonus: !!st.opts?.runBonus, backRun: st.opts?.backRun || 0 },
    hands0: st.hands0, kitty0: st.kitty0, bids: st.bidLog || [], kitty: st.kittyLog,
    friend: friendSpec(st),
    plays: (st.played || []).map(x => [x.p, x.card, x.js || 0, x.call ? 1 : 0]),
    result: { win: st.dealResult.win, got: st.dealResult.got, V: st.dealResult.V, delta: st.dealResult.delta },
    scoresAfter: st.scores.slice()
  };
}
export function saveReplay(st, mode) {
  if (!D || st.phase !== "dealEnd" || !st.hands0 || !st.dealResult) return;
  const key = `${st.seed}-${st.dealNo}`;
  if (saved.has(key)) return;
  saved.add(key);
  const r = buildReplay(st, mode);
  const c = st.contract;
  D.push(D.ref(D.db, `replays/${D.ROOM}`), {
    v: 1, at: r.at, mode,
    names: r.players.map(p => p.name).join(","),
    ids: r.players.filter(p => !p.ai).map(p => p.id).join(","),
    sum: `${st.players[c.declarer].name} ${M.bidText(c)} · ${r.result.win ? "주공 승" : "야당 승"}`,
    json: JSON.stringify(r)
  }).catch(() => { /* 규칙을 아직 안 붙였으면 조용히 넘어감 */ });
}

// ---------- 다시 만들기 ----------
export function rebuild(r) {
  const players = r.players.map(p => ({ ...p }));
  const st = M.newMatch({ players, seed: r.seed, length: { deals: 99 }, opts: { ...r.opts } });
  Object.assign(st, {
    dealNo: r.dealNo, dealer: r.dealer, hands: r.hands0.map(h => h.slice()), kitty: r.kitty0.slice(),
    bids: new Array(5).fill(null), turn: (r.dealer + 1) % 5, phase: "bid", played: [], tricks: [], log: [],
    scores: r.scoresAfter.map((s, i) => s - r.result.delta[i])
  });
  const nm = p => st.players[p].name;
  const steps = [{ st: structuredClone(st), text: "패를 나눴어요" }];
  for (const b of r.bids) {
    M.applyBid(st, b.p, b.a);
    steps.push({ st: structuredClone(st), text: `${nm(b.p)}: ${b.a === "pass" ? "패스" : M.bidText(b.a)}`, kind: "bid" });
  }
  const d = st.contract.declarer;
  if (r.kitty) {
    M.applyKitty(st, d, r.kitty);
    steps.push({ st: structuredClone(st), text: `${nm(d)} 주공: ${r.kitty.discards.map(M.cardText).join(" ")} 버림`
      + (r.kitty.newTrump ? ` · 기루다 변경 → ${M.bidText(st.contract)}` : ""), kind: "kitty" });
  }
  M.applyFriend(st, d, r.friend);
  steps.push({ st: structuredClone(st), text: `프렌드: ${friendText(st)}`, kind: "friend" });
  for (const [p, card, js, call] of r.plays) {
    const tn = st.trickNo;
    M.applyPlay(st, p, card, { jokerSuit: js || undefined, call: !!call });
    const done = st.tricks.length && st.tricks.at(-1).trickNo === tn && (st.trickNo !== tn || st.phase === "dealEnd");
    steps.push({ st: structuredClone(st), text: `${tn}트릭 · ${nm(p)}: ${M.cardText(card)}${js ? ` (${M.SUIT_SYM[js]} 내라)` : ""}${call ? " 조커 콜!" : ""}`,
      kind: "play", p, card, tn, trickEnd: done });
  }
  return { steps, final: st };
}
function friendText(st) {
  const f = st.friend;
  if (!f) return "";
  if (f.type === "none") return "노프렌드";
  if (f.type === "first") return "초구 프렌드";
  if (f.type === "player") return st.players[f.idx].name;
  return `${M.cardText(f.card)} 가진 사람` + (f.idx != null && f.idx >= 0 ? ` (= ${st.players[f.idx].name})` : "");
}

// ---------- 기보 글 ----------
const fmtDate = t => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
function sortCards(h, trump) {
  const order = { S: 0, D: 1, H: 2, C: 3, J: -1 };
  return h.slice().sort((a, b) => ((order[M.suitOf(a)] - order[M.suitOf(b)]) || (M.rankOf(b) - M.rankOf(a))));
}
export function kifuText(r, me) {
  const { steps, final: st } = rebuild(r);
  const nm = p => st.players[p].name + (me && st.players[p].id === me ? "(나)" : "");
  const L = [];
  L.push(`[마이티 기보] ${fmtDate(r.at)} · 방 ${r.room} · ${r.mode === "practice" ? "연습판" : "탁자"} · ${r.dealNo}판째`);
  L.push(`규칙: 마이티 ${r.opts.mightyFixed ? "항상 ♠A" : "♠A (♠기루다면 ◆A)"} · 컴퓨터 ${M.AI_LEVELS[r.opts.aiLevel] || ""} · 버린 점수 ${r.opts.discardCount ? "주공 편" : "무효"} · 런 ${r.opts.runBonus ? "2배" : "없음"} · 백런 ${!r.opts.backRun ? "없음" : r.opts.backRun === M.BACKRUN_PLEDGE ? "공약 연동 (20−공약+10장 이상) 2배" : r.opts.backRun + "장 이상 2배"}`);
  L.push(`자리: ${st.players.map((p, i) => `${i + 1}.${nm(i)}`).join(" / ")}  (선: ${nm((r.dealer + 1) % 5)})`);
  L.push("", "처음 패:");
  r.hands0.forEach((h, i) => L.push(`  ${nm(i)}: ${sortCards(h).map(M.cardText).join(" ")}`));
  L.push(`  남은 3장: ${r.kitty0.map(M.cardText).join(" ")}`);
  L.push("", "공약: " + r.bids.map(b => `${nm(b.p)} ${b.a === "pass" ? "패스" : M.bidText(b.a)}`).join(" → "));
  const c = st.contract;
  L.push(`주공: ${nm(c.declarer)} · 최종 ${M.bidText(c)}` + (r.kitty?.newTrump ? " (기루다 변경 +2)" : ""));
  if (r.kitty) L.push(`버린 3장: ${r.kitty.discards.map(M.cardText).join(" ")}`);
  L.push(`프렌드: ${friendText(st)} · 마이티 ${M.cardText(M.mightyCard(st))} · 조커 콜 카드 ${M.cardText(M.callCardOf(st.trump))}`);
  L.push("", "트릭:");
  for (const t of st.tricks) {
    const pts = t.cards.filter(x => M.isPoint(x.card)).length;
    L.push(`  ${t.trickNo}) ` + t.cards.map(x => `${nm(x.p)} ${M.cardText(x.card)}`).join(" → ") + `  ⇒ ${nm(t.winner)} 승` + (pts ? ` (점수 ${pts}장)` : ""));
  }
  const res = r.result;
  L.push("", `결과: 주공 편 ${res.got}장 / 공약 ${c.n}장 → ${res.win ? "주공 승리" : "야당 승리"} (기본 점수 ${res.V})`);
  L.push("점수: " + st.players.map((p, i) => `${nm(i)} ${res.delta[i] >= 0 ? "+" : ""}${res.delta[i]}`).join(", "));
  return L.join("\n");
}

// ---------- 화면: 목록 ----------
export async function openReplayList(view) {
  view.textContent = "";
  const card = el("div", "card");
  card.appendChild(el("h2", null, "📜 마이티 복기 (관리자)"));
  card.appendChild(el("p", "note", "판이 끝나면 자동으로 저장돼요. 다섯 명 패를 모두 펼쳐 한 수씩 다시 볼 수 있어요."));
  const onlyMine = el("label", "rp-mine");
  const cb = el("input"); cb.type = "checkbox"; cb.checked = true;
  onlyMine.append(cb, el("span", null, " 내가 참여한 판만"));
  card.appendChild(onlyMine);
  const statsBtn = el("button", "btn", "📊 사람별 실수 통계");
  card.appendChild(statsBtn);
  const list = el("ol", "rp-list");
  card.appendChild(list);
  const back = el("button", "btn", "대기실로");
  back.addEventListener("click", () => D.onBack());
  view.append(card, back);
  list.appendChild(el("li", "note", "불러오는 중…"));
  let rows = [];
  try {
    const snap = await D.get(D.ref(D.db, `replays/${D.ROOM}`));
    const v = snap.val() || {};
    rows = Object.entries(v).map(([k, x]) => ({ k, ...x })).sort((a, b) => b.at - a.at);
    // 오래된 기보 정리
    for (const old of rows.slice(KEEP)) D.set(D.ref(D.db, `replays/${D.ROOM}/${old.k}`), null).catch(() => {});
    rows = rows.slice(0, KEEP);
  } catch {
    list.textContent = "";
    list.appendChild(el("li", "note", "불러오지 못했어요. 관리 코드와 보안 규칙을 확인해 주세요."));
    return;
  }
  const me = D.uid(), myName = D.myName();
  const mine = r => (r.ids || "").split(",").includes(me) || (r.names || "").split(",").includes(myName);
  const draw = () => {
    list.textContent = "";
    const shown = rows.filter(r => !cb.checked || mine(r));
    if (!shown.length) { list.appendChild(el("li", "note", cb.checked ? "내가 참여한 판이 아직 없어요" : "저장된 판이 아직 없어요")); return; }
    for (const r of shown) {
      const li = el("li", "rp-item");
      li.appendChild(el("b", null, `${fmtDate(r.at).slice(5)} · ${r.mode === "practice" ? "연습" : "탁자"}`));
      li.appendChild(el("span", null, r.sum || ""));
      li.appendChild(el("small", null, (r.names || "").split(",").join(", ")));
      li.addEventListener("click", () => {
        try { openReplay(view, JSON.parse(r.json)); } catch (e) { D.toast("이 기보는 열 수 없어요"); console.error(e); }
      });
      list.appendChild(li);
    }
  };
  cb.addEventListener("change", draw);
  statsBtn.addEventListener("click", () => openStats(view, rows));
  draw();
}

// ---------- 화면: 사람별 실수 통계 ----------
const TAGS = ["놓친 자르기", "주공 무늬 선", "점수 바치기", "숨은 프렌드에게 바침", "조커 낭비", "점수 안 얹음", "물패 받아 주기"];
async function openStats(view, rows) {
  view.textContent = "";
  const card = el("div", "card");
  card.appendChild(el("h2", null, "📊 사람별 실수 통계"));
  card.appendChild(el("p", "note", "저장된 판에서 사람이 둔 수만 검사해요 (판당 횟수). 숫자가 클수록 자주 하는 실수예요."));
  const box = el("div", "rp-stats");
  box.appendChild(el("p", "note", "계산 중…"));
  card.appendChild(box);
  const back = el("button", "btn", "목록으로");
  back.addEventListener("click", () => openReplayList(view));
  view.append(card, back);
  const { patternStats } = await import("./analyze.js");
  const reps = [];
  for (const x of rows) { try { reps.push(JSON.parse(x.json)); } catch { /* 깨진 기보 */ } }
  const stats = await patternStats(reps);
  box.textContent = "";
  if (!stats.length) { box.appendChild(el("p", "note", "아직 사람이 둔 판이 없어요")); return; }
  const tbl = el("table", "rp-table");
  const hr = el("tr");
  for (const h of ["이름", "판", ...TAGS, "⭐ 좋은 수"]) hr.appendChild(el("th", null, h));
  tbl.appendChild(hr);
  for (const s of stats) {
    const tr = el("tr");
    tr.appendChild(el("td", null, s.name));
    tr.appendChild(el("td", null, String(s.deals)));
    for (const t of TAGS) {
      const v = (s.tags[t] || 0) / s.deals;
      tr.appendChild(el("td", v >= 0.5 ? "hot" : null, v ? v.toFixed(1) : "-"));
    }
    tr.appendChild(el("td", null, (s.good / s.deals).toFixed(1)));
    tbl.appendChild(tr);
  }
  const wrap = el("div", "rp-table-wrap");
  wrap.appendChild(tbl);
  box.appendChild(wrap);
}

// ---------- 화면: 복기 ----------
const ICON = { bad: "❗", good: "⭐", tip: "💡" };
export function openReplay(view, r, { onClose, closeLabel } = {}) {
  const { steps } = rebuild(r);
  const me = D.uid();
  let i = 0;
  let notes = null, prog = "해설 계산 중…";
  import("./analyze.js").then(({ analyzeReplay }) => analyzeReplay(r, {
    onProgress: (d, t) => { prog = `해설 계산 중… ${Math.round(d / t * 100)}%`; const el_ = root.querySelector(".rp-sum"); if (el_) el_.textContent = prog; }
  })).then(res => { notes = res.notes; if (root.isConnected) draw(); })
    .catch(e => { console.error(e); prog = "해설을 계산하지 못했어요"; notes = []; if (root.isConnected) draw(); });
  let listOpen = false;
  const flagged = () => [...new Set((notes || []).map(n => n.step))].sort((a, b) => a - b);
  const root = el("div", "rp");
  view.textContent = "";
  view.appendChild(root);
  const go = n => { i = Math.max(0, Math.min(steps.length - 1, n)); draw(); };
  const trickStart = dir => {
    // 다음/이전 트릭의 끝으로 이동
    let n = i + dir;
    while (n > 0 && n < steps.length - 1 && !steps[n].trickEnd && steps[n].kind === "play") n += dir;
    go(n);
  };

  function draw() {
    const s = steps[i], st = s.st;
    root.textContent = "";
    const top = el("div", "rp-top");
    top.appendChild(el("b", null, `${i}/${steps.length - 1}`));
    const icons = (notes || []).filter(n => n.step === i).map(n => ICON[n.kind]).join("");
    top.appendChild(el("span", "rp-now", s.text + (icons ? " " + icons : "")));
    root.appendChild(top);
    const ctl = el("div", "rp-ctl");
    for (const [label, fn] of [["⏮", () => trickStart(-1)], ["◀", () => go(i - 1)], ["▶", () => go(i + 1)], ["⏭", () => trickStart(1)]]) {
      const b = el("button", "btn", label); b.addEventListener("click", fn); ctl.appendChild(b);
    }
    root.appendChild(ctl);
    // 해설 요약 + 지적 사이 이동 (❗⭐💡 숫자를 누르면 그 종류의 다음 해설로)
    const sum = el("div", "rp-sum");
    if (!notes) sum.textContent = prog;
    else if (!notes.length) sum.textContent = "해설: 눈에 띄는 실수가 없었어요 👍";
    else {
      sum.appendChild(el("span", null, "해설:"));
      for (const k of ["bad", "good", "tip"]) {
        const at = [...new Set(notes.filter(n => n.kind === k).map(n => n.step))].sort((a, b) => a - b);
        const b = el("button", "rp-kind " + k, `${ICON[k]} ${at.length ? notes.filter(n => n.kind === k).length : 0}`);
        b.disabled = !at.length;
        b.title = "눌러서 이 해설로 가기";
        b.addEventListener("click", () => go(at.find(x => x > i) ?? at[0]));
        sum.appendChild(b);
      }
      const fl = flagged();
      const prev = el("button", "btn small-label", "◀ 이전 해설"), next = el("button", "btn small-label", "다음 해설 ▶");
      prev.addEventListener("click", () => { const t = fl.filter(x => x < i).pop(); if (t != null) go(t); });
      next.addEventListener("click", () => { const t = fl.find(x => x > i); if (t != null) go(t); });
      prev.disabled = !fl.some(x => x < i); next.disabled = !fl.some(x => x > i);
      sum.append(prev, next);
    }
    const sumBtn = el("button", "btn small-label rp-sumbtn", "📘 종합");
    sumBtn.addEventListener("click", () => openSummary());
    sum.appendChild(sumBtn);
    root.appendChild(sum);
    for (const n of (notes || []).filter(n => n.step === i)) {
      const box = el("div", "rp-note " + n.kind);
      box.appendChild(el("b", null, `${ICON[n.kind]} ${st.players[n.p].name} · ${n.tag === "계산" ? (n.kind === "good" ? "좋은 선택" : "더 나은 수") : n.tag}`));
      box.appendChild(el("div", null, n.text));
      root.appendChild(box);
    }
    // 해설 목록: 한 줄을 누르면 그 수로
    if (notes && notes.length) {
      const det = el("details", "rp-notelist");
      det.open = listOpen;
      det.addEventListener("toggle", () => { listOpen = det.open; });
      det.appendChild(el("summary", null, `해설 목록 (${notes.length})`));
      for (const n of notes) {
        const sn = steps[n.step];
        const row = el("button", "rp-nl" + (n.step === i ? " now" : ""),
          `${sn.tn ? sn.tn + "트릭" : ""} · ${sn.st.players[n.p].name} ${ICON[n.kind]} ${n.tag === "계산" ? (n.kind === "good" ? "좋은 선택" : "더 나은 수") : n.tag}`);
        row.addEventListener("click", () => go(n.step));
        det.appendChild(row);
      }
      root.appendChild(det);
    }
    // 정보
    const info = el("div", "mt-info");
    if (st.contract) {
      info.appendChild(el("span", "trump-chip" + (st.contract.suit === "D" || st.contract.suit === "H" ? " red" : ""),
        st.contract.suit === "N" ? "노기루다" : `기루다 ${M.SUIT_SYM[st.contract.suit]}`));
      info.appendChild(el("span", null, `공약 ${st.contract.n}장 (주공 ${st.players[st.contract.declarer].name})`));
      if (st.friend) info.appendChild(el("span", null, `프렌드 ${friendText(st)}`));
      info.appendChild(el("span", null, `마이티 ${M.cardText(M.mightyCard(st))} · 콜 ${M.cardText(M.callCardOf(st.trump))}`));
    } else info.appendChild(el("span", null, "공약 중"));
    root.appendChild(info);
    // 지금 트릭
    if (st.phase === "play" || st.phase === "dealEnd") {
      const t = s.trickEnd ? st.tricks.at(-1) : st.trick;
      const box = el("div", "mt-center");
      if (t?.cards?.length) {
        if (s.trickEnd) box.appendChild(el("div", "mt-win", `${st.players[t.winner].name} 승!`));
        const row = el("div", "mt-trick");
        for (const x of t.cards) {
          const w = el("div", "mt-played" + (s.trickEnd && x.p === t.winner ? " win" : ""));
          w.appendChild(cardChip(x.card, x.p === s.p && x.card === s.card));
          w.appendChild(el("small", null, st.players[x.p].name));
          row.appendChild(w);
        }
        box.appendChild(row);
      }
      if (st.contract) {
        const d = st.contract.declarer, f = st.friend;
        const fk = f && f.idx != null && f.idx >= 0;
        const gov = st.taken[d].length + (fk ? st.taken[f.idx].length : 0);
        const all = st.taken.reduce((a, x) => a + x.length, 0);
        box.appendChild(el("div", "rp-tally", `주공 편 ${gov}장 · 상대 편 ${all - gov}장`));
      }
      root.appendChild(box);
    }
    // 다섯 명 패
    const seats = el("div", "rp-hands");
    st.players.forEach((p, q) => {
      const d = st.contract?.declarer, f = st.friend;
      const role = q === d ? "👑 " : f && f.idx === q ? "🤝 " : "";
      const row = el("div", "rp-hand" + (q === s.p ? " act" : "") + (p.id === me ? " me" : ""));
      const head = el("div", "rp-name");
      head.appendChild(el("b", null, `${role}${p.name}${p.id === me ? " (나)" : ""}`));
      if (st.taken) head.appendChild(el("small", null, ` 점수 ${st.taken[q].length}장`));
      if (st.phase === "bid" || s.kind === "bid") { const b = st.bids?.[q]; if (b) head.appendChild(el("small", null, ` · ${b === "pass" ? "패스" : M.bidText(b)}`)); }
      row.appendChild(head);
      const cards = el("div", "rp-cards");
      for (const c of sortCards(st.hands[q])) cards.appendChild(cardChip(c));
      row.appendChild(cards);
      seats.appendChild(row);
    });
    root.appendChild(seats);
    // 기억 정보
    if (st.phase === "play" || st.phase === "dealEnd") root.appendChild(memoryBox(st));
    if (i === steps.length - 1) {
      const res = r.result;
      root.appendChild(el("p", "mt-status", `${res.win ? "🎉 주공 승리" : "🛡️ 야당 승리"} · 주공 편 ${res.got}장 · `
        + st.players.map((p, q) => `${p.name} ${res.delta[q] >= 0 ? "+" : ""}${res.delta[q]}`).join(", ")));
    }
    // 아래 버튼
    const bottom = el("div", "row");
    const copy = el("button", "btn primary", "📋 기보 복사");
    copy.addEventListener("click", async () => {
      const text = kifuText(r, me);
      try { await navigator.clipboard.writeText(text); D.toast("기보를 복사했어요. Claude 채팅에 붙여 넣으면 해설해 드려요"); }
      catch { showText(text); }
    });
    const list = el("button", "btn", onClose ? (closeLabel || "돌아가기") : "목록으로");
    list.addEventListener("click", () => (onClose ? onClose() : openReplayList(view)));
    bottom.append(copy, list);
    root.appendChild(bottom);
  }
  function showText(text) {
    const ta = el("textarea", "rp-text"); ta.value = text; ta.readOnly = true;
    root.appendChild(el("p", "note", "아래 글을 길게 눌러 전체 선택 후 복사하세요"));
    root.appendChild(ta); ta.focus(); ta.select();
  }

  // ---------- 📘 종합: 한 사람 입장의 최선 전개 ----------
  const lines = {};                 // 자리별 계산 결과 (한 번 계산하면 다시 씀)
  let sumSeat = null;
  function openSummary(seat) {
    if (seat == null) {
      const mine = r.players.findIndex(x => x.id === me);
      seat = sumSeat ?? (mine >= 0 ? mine : (r.players.findIndex(x => !x.ai) >= 0 ? r.players.findIndex(x => !x.ai) : 0));
    }
    sumSeat = seat;
    const st0 = steps.at(-1).st;
    root.textContent = "";
    root.appendChild(el("h3", "rp-sumtitle", "📘 종합 · 최선 전개"));
    const pick = el("div", "rp-seats");
    st0.players.forEach((pl, q) => {
      const d = st0.contract?.declarer, f = st0.friend;
      const role = q === d ? "👑 " : f && f.idx === q ? "🤝 " : "";
      const b = el("button", "btn small-label" + (q === seat ? " primary" : ""), role + pl.name + (pl.id === me ? " (나)" : ""));
      b.addEventListener("click", () => openSummary(q));
      pick.appendChild(b);
    });
    root.appendChild(pick);
    root.appendChild(el("p", "note", "모든 패를 보고 고른 결과론 정답이에요. 실제와 갈라진 뒤에는 다른 사람을 고급 컴퓨터가 자기 패만 보고 대신 둬요. 카드마다 끝까지 둬 보고 고른 근사이고, 마지막 5트릭은 모든 수를 다 따지는 완전 계산(🧮)으로 한 번 더 확인해요. 카드 내기만 다뤄요 (공약·버린 카드·프렌드는 실제 그대로)."));
    const body = el("div", "rp-sumbody");
    root.appendChild(body);
    const back = el("button", "btn", "◀ 복기로 돌아가기");
    back.addEventListener("click", () => draw());
    root.appendChild(back);
    const L = lines[seat];
    if (L && L.res) return drawLine(body, L.res);
    if (L && L.err) { body.textContent = "종합을 계산하지 못했어요"; return; }
    body.appendChild(el("p", "rp-sumprog", "계산 중…"));
    if (L) return;                 // 이미 계산 중
    lines[seat] = {};
    import("./analyze.js").then(({ bestLine }) => bestLine(r, seat, {
      onProgress: (d, t) => { const x = root.querySelector(".rp-sumprog"); if (x && sumSeat === seat) x.textContent = `계산 중… ${d}/${t} 트릭`; }
    })).then(res => { lines[seat].res = res; if (root.isConnected && sumSeat === seat && root.querySelector(".rp-sumbody")) openSummary(seat); })
      .catch(e => { console.error(e); lines[seat].err = true; if (root.isConnected && sumSeat === seat && root.querySelector(".rp-sumbody")) openSummary(seat); });
  }
  function drawLine(body, L) {
    const nm = q => L.players[q];
    const p = L.p, a = L.actual, b = L.result;
    const sg = v => (v >= 0 ? "+" : "") + v;
    const head = el("div", "rp-sumhead");
    head.appendChild(el("div", null, `실제: ${a.win ? "주공 승" : "야당 승"} · 주공 편 ${a.got}장 · ${nm(p)} ${sg(a.delta[p])}점`));
    head.appendChild(el("div", null, `최선 전개: ${b.win ? "주공 승" : "야당 승"} · 주공 편 ${b.got}장 · ${nm(p)} ${sg(b.delta[p])}점`));
    const changed = L.tricks.filter(t => t.moves.some(x => x.mine && x.changed)).length;
    head.appendChild(el("b", null, b.delta[p] > a.delta[p] ? `${sg(b.delta[p] - a.delta[p])}점 더 얻을 수 있었어요` : changed ? "바꿔도 점수는 같았어요" : "실제로 둔 수가 최선이었어요 👍"));
    body.appendChild(head);
    for (const t of L.tricks) {
      const my = t.moves.find(x => x.mine);
      const box = el("div", "rp-ltrick" + (my?.changed ? " changed" : "") + (t.diverged ? " div" : ""));
      let line = `${t.tn}트릭`;
      if (my) {
        if (my.changed) line += ` · 실제 ${M.cardText(my.actual)} → 최선 ${M.cardText(my.card)}`;
        else if (!t.diverged) line += ` · ${M.cardText(my.card)} 실제와 같음 ✓`;
        else line += ` · ${M.cardText(my.card)}`;
        if (my.reason) line += ` — ${my.reason}`;
      }
      box.appendChild(el("b", null, line));
      if (my?.changed && my.actualEv != null) {
        box.appendChild(el("small", null, `이 카드 하나만 바꿔도 끝까지 둬 보면 ${nm(p)} ${sg(my.ev)}점 (실제 결과 ${sg(my.actualEv)}점)`));
      }
      if (my?.exact) {
        const ex = my.exact;
        box.appendChild(el("small", "rp-exact", ex.ok ? `🧮 완전 계산으로도 최선 ✓ (양편 모두 최선이면 주공 편 ${ex.best}장)`
          : `🧮 완전 계산(양편 모두 최선 가정)으로는 ${[...new Set(ex.alt)].map(M.cardText).join("·")} 쪽이 주공 편 ${ex.best}장으로 더 나아요 (이 카드 ${ex.mine}장)`));
      }
      const row = el("div", "mt-trick");
      for (const x of t.moves) {
        const w = el("div", "mt-played" + (x.p === t.winner ? " win" : ""));
        w.appendChild(cardChip(x.card, !!x.mine));
        w.appendChild(el("small", null, nm(x.p) + (x.opts?.call ? " 콜" : x.opts?.jokerSuit && x.card === "JK" ? " " + M.SUIT_SYM[x.opts.jokerSuit] : "")));
        row.appendChild(w);
      }
      box.appendChild(row);
      box.appendChild(el("small", null, `${nm(t.winner)} 승 · 점수 ${t.points}장` + (t.diverged ? " · 실제와 다른 전개 (상대 대응은 컴퓨터)" : "")));
      if (t.diverged && t.real) {
        box.appendChild(el("small", "rp-real", "실제 이 트릭: " + t.real.cards.map(x => `${nm(x.p)} ${M.cardText(x.card)}`).join(", ") + ` → ${nm(t.real.winner)} 승`));
      }
      body.appendChild(box);
    }
  }
  draw();
}

function cardChip(c, hot = false) {
  const red = c !== "JK" && (c[0] === "H" || c[0] === "D");
  const b = el("span", "mc small" + (red ? " red" : "") + (hot ? " picked" : ""));
  if (c === "JK") b.textContent = "🃏";
  else { b.appendChild(el("span", "r", M.RANK_TXT[M.rankOf(c)] || M.rankOf(c))); b.appendChild(el("span", "s", M.SUIT_SYM[M.suitOf(c)])); }
  return b;
}

// 그 시점까지 나온 카드로 본 정보 (모두가 알 수 있는 것)
function memoryBox(st) {
  const box = el("div", "rp-mem");
  const played = st.played || [];
  const m = M.mightyCard(st), callC = M.callCardOf(st.trump);
  const out = new Set(played.map(x => x.card));
  const trump = st.trump !== "N" ? st.trump : null;
  const lines = [];
  lines.push(`마이티 ${out.has(m) ? "나옴" : "안 나옴"} · 조커 ${out.has("JK") ? "나옴" : "안 나옴"} · 콜 카드 ${out.has(callC) ? "나옴" : "안 나옴"}`);
  if (trump) {
    const left = 13 - [...out].filter(c => c !== m && c !== "JK" && M.suitOf(c) === trump).length - (M.suitOf(m) === trump ? 1 : 0);
    lines.push(`기루다(${M.SUIT_SYM[trump]}) 남은 수: ${left}장 (버린 3장 포함)`);
  }
  for (const s of M.SUITS) {
    const cs = played.filter(x => M.suitOf(x.card) === s).map(x => x.card).sort((a, b) => M.rankOf(b) - M.rankOf(a));
    if (cs.length) lines.push(`나온 ${M.SUIT_SYM[s]}: ${cs.map(c => M.RANK_TXT[M.rankOf(c)] || M.rankOf(c)).join(" ")}`);
  }
  const voids = st.players.map((p, q) => {
    const v = new Set();
    for (const x of played) if (x.p === q && x.pos > 0 && x.lead && x.card !== "JK" && x.card !== m && M.suitOf(x.card) !== x.lead) v.add(x.lead);
    return v.size ? `${p.name} ${[...v].map(s => M.SUIT_SYM[s]).join("")}` : null;
  }).filter(Boolean);
  lines.push("떨어진 무늬: " + (voids.length ? voids.join(", ") : "아직 없음"));
  for (const t of lines) box.appendChild(el("div", null, t));
  return box;
}
