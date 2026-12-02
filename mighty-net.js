// 🃏 마이티 여러 사람 탁자 — Firebase로 함께 하기
// 진행(행동 적용·컴퓨터 차례)은 탁자에 앉아 접속 중인 첫 번째 사람이 맡고, 모두가 같은 상태를 봄
// - 앉은 사람 누구나 시작 가능
// - 진행 중에도 컴퓨터 자리에 들어와 이어서 칠 수 있음
// - 게임 중 연결이 1분 넘게 끊기면 컴퓨터가 대신 치고, 돌아오면 다시 넘겨줌
import * as M from "./mighty.js";
import { commentary } from "./spectate.js";
import { buildReplay, openReplay } from "./replay.js";
import {
  runTable, applyAction, aiMove, optionsBox, rulesBox, ruleSummaryBox, el, BOT_NAMES, SPEEDS, DEFAULT_OPTS, lengthOf, lengthText, migrateOpts
} from "./ui-mighty.js";
import { decorBox, validAnimal, myAnimal, botAnimal } from "./ui-table3d.js";

const AWAY_MS = 60000;
// 차례 시간: 접속은 돼 있는데 자기 차례에 이 시간 동안 아무것도 안 하면 컴퓨터가 대신 (탁자 설정 turnSec, 0 = 안 씀)
const idleMsOf = s => (s?.opts?.turnSec ?? 120) * 1000;
// 차례가 바뀌었는지 알아보는 열쇠
const turnKeyOf = s => (s.phase === "dealEnd" ? `end-${s.dealNo}` : `${s.phase}-${s.dealNo}-${s.trickNo}-${M.whoActs(s)}-${s.trick?.cards?.length ?? 0}`);
const BEAT_MS = 15000;       // 탁자에 앉아 화면을 보고 있는 동안 "살아 있음" 표시 간격
const ALIVE_MS = 45000;      // 이 안에 표시가 있어야 진행을 맡을 수 있음

// deps: { db, ref, set, push, onValue, onDisconnect, uid(), myName(), ROOM, isHost(), playersOf(), toast, show, sysChat, onView }
export function setupMightyNet(deps) {
  const { db, ref, set, push, onValue, onDisconnect } = deps;
  const base = `rooms/${deps.ROOM}/mighty`;
  let seats = [null, null, null, null, null];
  let setupData = { len: "d5", opts: { ...DEFAULT_OPTS } };
  let game = null, st = null;           // game: Firebase 원본, st: 펼친 상태
  let viewOpen = false, tbl = null, tblKey = null;
  let seatGuard = null;                 // 시작 전 내 자리: 연결이 끊기면 자동으로 비움
  let specLog = [], specPrev = null;    // 관전자 해설 (이 기기에서만 쌓임)
  let lastReplay = null, replayOpen = false, watchers = {}, watching = false;

  const me = () => deps.uid();
  const online = id => deps.playersOf()[id]?.online === true;
  const now = () => (deps.now ? deps.now() : Date.now());
  // 살아 있음: 접속 중이고, 최근 45초 안에 화면에서 표시를 남김 (표시가 없는 예전 기기는 접속만 봄)
  const alive = id => {
    if (!online(id)) return false;
    const b = deps.playersOf()[id]?.beat;
    return typeof b !== "number" || now() - b < ALIVE_MS;
  };
  const nameOf = id => deps.playersOf()[id]?.name || "손님";
  const isBot = p => String(p.id).startsWith("bot");
  const playing = () => !!(st && st.phase !== "matchEnd");
  const mySeat = () => (st ? st.players.findIndex(p => p.id === me()) : seats.indexOf(me()));
  const iAmSeated = () => seats.includes(me());

  // 진행 담당: 게임 중이면 탁자의 사람 중 살아 있는 첫 번째 (자리 번호 순)
  // 휴대폰이 다른 앱으로 넘어가 화면이 멈추면 표시가 끊겨 다음 사람 기기가 이어받음
  // 앉은 사람 기기가 모두 멈췄으면 탁자를 보고 있는 방장 기기가 맡음
  function runnerUid() {
    if (!st) return null;
    const p = st.players.find(p => !isBot(p) && !p.quit && alive(p.id));   // 그만둔 사람은 진행을 맡지 않음
    if (p) return p.id;
    const host = deps.hostUid?.();
    if (host && typeof deps.playersOf()[host]?.beat === "number" && alive(host)) return host;
    const q = st.players.find(p => !isBot(p) && online(p.id));
    return q ? q.id : null;
  }
  const asleepUid = id => online(id) && typeof deps.playersOf()[id]?.beat === "number" && !alive(id);
  // 게임 중이고 내가 앉아 있으면 화면이 보이는 동안 살아 있음 표시
  let beatTimer = null;
  // 방장은 앉지 않아도 탁자를 보고 있으면 표시 (앉은 사람이 모두 멈췄을 때 진행을 맡으려고)
  const beatWanted = () => playing() && (mySeat() >= 0 || (deps.isHost() && viewOpen));
  function beatNow() { if (beatWanted() && document.visibilityState === "visible") deps.beat?.(); }
  function updateBeat() {
    const want = beatWanted();
    if (want && !beatTimer) { beatNow(); beatTimer = setInterval(beatNow, BEAT_MS); }
    else if (!want && beatTimer) { clearInterval(beatTimer); beatTimer = null; }
  }
  document.addEventListener("visibilitychange", beatNow);

  // ---------- 구독 ----------
  onValue(ref(db, `${base}/seats`), s => {
    const v = s.val() || {};
    seats = [0, 1, 2, 3, 4].map(i => v[i] || null);
    syncMySeat();
    guardMySeat();
    renderLobbyCard();
    if (viewOpen && !st) renderSetup();
  });
  onValue(ref(db, `${base}/setup`), s => {
    const v = s.val();
    if (v) setupData = { len: v.len || "d5", opts: migrateOpts(v.opts) };
    if (viewOpen && !st) renderSetup();
  });
  onValue(ref(db, `${base}/game`), s => {
    game = s.val();
    let parsed = null;
    try { parsed = game?.json ? JSON.parse(game.json) : null; } catch { parsed = null; }
    const wasPlaying = !!st;
    // 관전자 해설: 이전 상태와 비교해 새 문장 쌓기
    if (parsed) {
      for (const t of commentary(specPrev, parsed)) specLog.push(t);
      if (specLog.length > 80) specLog = specLog.slice(-80);
      if (parsed.phase === "dealEnd" && parsed.dealResult) { try { lastReplay = buildReplay(parsed, "table"); } catch { /* 예전 상태 */ } }
    } else { specLog = []; }
    specPrev = parsed;
    st = parsed;
    syncMySeat();
    guardMySeat();
    updateBeat();
    refreshRunner();
    if (runner.active) runner.onRemote(parsed);
    renderLobbyCard();
    applyChatRule();
    // 내가 탁자에 있으면 시작될 때 탁자로 자동 이동
    if (!wasPlaying && st && st.phase !== "matchEnd" && mySeat() >= 0 && !viewOpen) open();
    if (viewOpen && !replayOpen) {
      if (st) drawTable(); else renderSetup();
    }
    updateWatching();
  });
  // 구경하는 사람 수
  onValue(ref(db, `${base}/watch`), s => { watchers = s.val() || {}; drawWatchers(); });
  function updateWatching() {
    const want = viewOpen && !!st && mySeat() < 0 && !replayOpen;
    if (want === watching) return;
    watching = want;
    const r = ref(db, `${base}/watch/${me()}`);
    if (want) { set(r, true).catch(() => {}); onDisconnect(r).remove().catch(() => {}); }
    else { set(r, null).catch(() => {}); onDisconnect(r).cancel().catch(() => {}); }
  }
  function drawWatchers() {
    const n = Object.keys(watchers).filter(id => online(id)).length;
    const elw = document.querySelector("#view-mighty .mt-watch");
    if (elw) { elw.textContent = n ? `👀 ${n}명 구경 중` : ""; elw.hidden = !n; }
  }

  // 게임 명단에 있는데(그만두지 않음) 자리표에 없으면 내 자리를 적어 둠: 보안 규칙은 자리표로 '앉은 사람'을 판단함
  // (게임 중에 들어왔는데 진행 기기의 자리 쓰기가 실패한 경우 등). 남의 자리가 남아 있으면 규칙이 막으므로 그대로 둠
  function syncMySeat() {
    if (!playing()) return;
    const i = mySeat();
    if (i < 0 || st.players[i].quit || iAmSeated() || seats[i]) return;
    set(ref(db, `${base}/seats/${i}`), me()).catch(() => {});
  }

  // 시작 전에는 연결이 끊기면 내 자리를 비우고, 게임 중에는 자리를 지킴
  function guardMySeat() {
    const i = seats.indexOf(me());
    const want = i >= 0 && !st ? i : null;
    if (want === seatGuard) return;
    if (seatGuard !== null) onDisconnect(ref(db, `${base}/seats/${seatGuard}`)).cancel().catch(() => {});
    if (want !== null) onDisconnect(ref(db, `${base}/seats/${want}`)).remove().catch(() => {});
    seatGuard = want;
  }

  // ---------- 대기실 카드 ----------
  const card = document.getElementById("mighty-card");
  function renderLobbyCard() {
    if (!card) return;
    const line = card.querySelector(".mt-line");
    const here = seats.filter(id => id && online(id));
    const waiting = !playing() && here.length > 0;
    let text;
    if (playing()) {
      const free = st.players.filter(p => p.ai).length;
      text = `진행 중 · ${st.dealNo}판째 · ${st.players.filter(p => !isBot(p)).map(p => p.name).join(", ")}`
        + (free ? ` · 컴퓨터 자리 ${free}개 — 탁자를 눌러 들어가세요` : "");
    } else if (waiting) text = `🙋 ${here.map(nameOf).join(", ")}님이 탁자에서 기다려요 · 자리 ${seats.filter(Boolean).length}/5`;
    else text = "아직 아무도 안 앉았어요 · 함께 하려면 '탁자'를 누르세요";
    line.textContent = text;
    card.classList.toggle("mt-waiting", waiting || (playing() && st.players.some(p => p.ai)));
  }
  card?.querySelector(".mt-open")?.addEventListener("click", open);

  function open() {
    viewOpen = true;
    replayOpen = false;
    updateBeat();
    deps.show("view-mighty");
    if (st) drawTable(); else renderSetup();
    updateWatching();
  }
  function close() {
    viewOpen = false;
    updateBeat();
    replayOpen = false;
    updateWatching();
    tbl = null; tblKey = null;
    deps.onView("lobby");
  }

  // ---------- 자리 앉기 · 시작 ----------
  function renderSetup() {
    tbl = null; tblKey = null;
    const view = document.getElementById("view-mighty");
    view.textContent = "";
    const c = el("div", "card");
    c.appendChild(el("h2", null, "🃏 마이티 탁자 (함께 하기)"));
    c.appendChild(el("p", "note", "자리를 골라 앉으세요. 앉은 사람 누구나 시작할 수 있고, 빈자리는 컴퓨터가 채워요."));
    const grid = el("div", "mt-seatpick");
    const mine = seats.indexOf(me());
    seats.forEach((id, i) => {
      const gone = id && !online(id);
      const b = el("div", "mt-pick" + (id === me() ? " me" : id ? " taken" : ""));
      b.appendChild(el("b", null, `${i + 1}번 자리`));
      b.appendChild(el("span", null, id ? nameOf(id) + (id === me() ? " (나)" : gone ? " (나감)" : "") : "빈자리 🤖"));
      if (!id && mine < 0) {
        const sit = el("button", "btn small-label", "앉기");
        sit.addEventListener("click", () => set(ref(db, `${base}/seats/${i}`), me()).catch(() => deps.toast("앉지 못했어요. 보안 규칙을 확인해 주세요")));
        b.appendChild(sit);
      } else if (id === me()) {
        const up = el("button", "btn small-label", "일어나기");
        up.addEventListener("click", () => set(ref(db, `${base}/seats/${i}`), null));
        b.appendChild(up);
      } else if (id && (gone || deps.isHost() || mine >= 0)) {
        // 앉은 사람·방장은 접속 중인 사람 자리도 비울 수 있음 (한 번 더 눌러 확인)
        const kick = el("button", "btn small-label", "비우기");
        let armed = false;
        kick.addEventListener("click", () => {
          if (!gone && !armed) { armed = true; kick.textContent = "한 번 더 누르면 비워요"; setTimeout(() => { armed = false; kick.textContent = "비우기"; }, 5000); return; }
          set(ref(db, `${base}/seats/${i}`), null).catch(() => deps.toast("비우지 못했어요"));
        });
        b.appendChild(kick);
      }
      grid.appendChild(b);
    });
    c.appendChild(grid);
    if (iAmSeated() || deps.isHost()) {
      const state = { len: setupData.len, opts: { ...setupData.opts } };
      c.appendChild(el("h3", null, "게임 설정"));
      c.appendChild(optionsBox(state, { multi: true, onChange: () => set(ref(db, `${base}/setup`), state).catch(() => {}) }));
      if (iAmSeated()) {
        const go = el("button", "btn primary", "시작 (빈자리는 컴퓨터)");
        go.addEventListener("click", () => startGame(state));
        c.appendChild(go);
      } else c.appendChild(el("p", "note", "자리에 앉으면 시작할 수 있어요"));
    } else {
      c.appendChild(el("p", "mt-status", `설정: ${lengthText(setupData.len)} · ${SPEEDS[setupData.opts.speed]?.label || ""}`));
      c.appendChild(ruleSummaryBox(setupData.opts));
      c.appendChild(el("p", "note", "자리에 앉으면 설정을 바꾸고 시작할 수 있어요"));
    }
    c.appendChild(el("h3", null, "내 설정"));
    c.appendChild(decorBox());
    c.appendChild(inviteBtn());
    c.appendChild(rulesBox(setupData.opts));
    const back = el("button", "btn", "대기실로");
    back.addEventListener("click", close);
    view.append(c, back);
  }

  async function startGame(state) {
    if (!iAmSeated()) return;
    if (st && st.phase !== "matchEnd") { deps.toast("이미 게임이 진행 중이에요"); return; }
    let b = 0;
    const live = seats.map(id => (id && online(id) ? id : null));     // 나간 사람 자리는 컴퓨터로
    const players = live.map(id => (id
      ? { id, name: nameOf(id).slice(0, 10), ai: false }
      : { id: "bot" + b, name: BOT_NAMES[b++], ai: true }));
    const s = M.newMatch({ players, seed: Math.floor(Math.random() * 2 ** 31), length: lengthOf(state.len), opts: { ...state.opts } });
    try {
      await set(ref(db, `${base}/setup`), state);
      await set(ref(db, `${base}/actions`), null);
      // 나가서 컴퓨터로 바뀐 사람은 자리표에서도 빼서, 자리표와 게임 명단을 맞춤
      for (let i = 0; i < 5; i++) if (seats[i] && !live[i]) set(ref(db, `${base}/seats/${i}`), null).catch(() => {});
      runner.reset();
      await runner.write(s);
      deps.sysChat(`🃏 마이티 시작! ${players.map(p => p.name).join(", ")} · ${lengthText(state.len)}`);
    } catch { deps.toast("시작하지 못했어요. 보안 규칙을 확인해 주세요"); }
  }

  // ---------- 탁자 ----------
  const send = a => push(ref(db, `${base}/actions`), { uid: me(), a: JSON.stringify(a), t: Date.now() })
    .catch(() => deps.toast("보내지 못했어요"));
  // 그만두고 나간 사람은 관리하지 않음. 끝난 게임은 방 사람 누구나 정리할 수 있음 (보안 규칙도 같은 기준)
  const canManage = () => deps.isHost() || iAmSeated() || (mySeat() >= 0 && !st.players[mySeat()].quit) || st?.phase === "matchEnd";

  function drawTable() {
    const view = document.getElementById("view-mighty");
    const myIdx = mySeat();
    // 게임이 끝나거나 내가 그만두면 닫기 버튼이 바뀌므로 다시 그림
    const key = `${st.seed}-${me()}-${myIdx}-${st.phase === "matchEnd"}-${!!st.players[myIdx]?.quit}`;
    if (tbl && tblKey === key) { tbl.update(); drawSpec(); return; }
    tblKey = key;
    const header = el("div", "mt-head");
    header.appendChild(el("span", null, myIdx >= 0 ? "🃏 마이티 탁자" : "🃏 마이티 탁자 (구경 중)"));
    header.appendChild(el("span", "mt-watch"));
    if (canManage()) {
      const stop = el("button", "btn link-btn", "탁자 닫기");
      let armed = false;
      stop.addEventListener("click", () => {
        if (!armed) { armed = true; stop.textContent = "한 번 더 누르면 게임을 끝내요"; setTimeout(() => { armed = false; stop.textContent = "탁자 닫기"; }, 6000); return; }
        endTable();
      });
      header.appendChild(stop);
    }
    if (st.phase !== "matchEnd" && st.players.some(p => p.ai)) {
      const ib = inviteBtn();
      ib.textContent = "💬 카톡 초대";
      header.appendChild(ib);
    }
    tbl = runTable({
      view, header, getState: () => st, me: myIdx, toast: deps.toast, multi: true,
      submit: send, idleMs: idleMsOf, now,
      asleep: p => !isBot(st.players[p]) && asleepUid(st.players[p].id),
      onKick: canManage() ? p => send({ k: "kick", seat: p }) : null,
      // 그만두고 나가기: 내 자리를 컴퓨터에게 넘기고, 다음 게임을 위해 대기실 자리도 비움
      onQuit: myIdx >= 0 ? () => {
        send({ k: "quit" });
        const i = seats.indexOf(me());
        if (i >= 0) set(ref(db, `${base}/seats/${i}`), null).catch(() => {});
      } : null,
      // 동물: 사람 자리는 방 사람 목록에 저장된 것, 컴퓨터 자리는 자리마다 정해진 것
      animalOf: p => {
        const pl = st.players[p];
        if (isBot(pl)) return botAnimal(p);
        return validAnimal(deps.playersOf()[pl.id]?.animal) || (pl.id === me() ? myAnimal() : botAnimal(p));
      },
      onJoin: myIdx < 0 ? p => { send({ k: "join", seat: p, name: (deps.myName() || "손님").slice(0, 10) }); deps.toast("자리에 들어가는 중…"); } : null,
      onExit: close,
      onDealEnd: s => { if (runnerUid() === me()) deps.saveReplay?.(s, "table"); },
      onMatchEnd: s => {
        if (runnerUid() !== me()) return;
        const ranked = s.players.map((p, i) => ({ p, i })).sort((a, b) => s.scores[b.i] - s.scores[a.i]);
        deps.sysChat(`🏁 마이티 끝! ${ranked.map(({ p, i }, k) => `${k + 1}위 ${p.name}(${s.scores[i]})`).join(" · ")}`);
      }
    });
    if (myIdx >= 0 && st.players[myIdx].away) {
      view.insertBefore(el("p", "mt-solo", "연결이 끊긴 동안 컴퓨터가 대신 쳤어요. 곧 다시 넘겨받아요."), view.children[1] || null);
    }
    if (st.phase === "matchEnd" && canManage()) {
      const again = el("button", "btn", "새 게임 준비 (탁자 비우기)");
      again.addEventListener("click", endTable);
      view.appendChild(again);
    }
    const spec = el("div", "mt-spec");
    view.appendChild(spec);
    drawSpec();
    drawWatchers();
  }

  // 관전자 칸: 실시간 해설 + 판 끝 복기 (앉은 사람에게는 해설을 보여 주지 않음)
  function drawSpec() {
    const box = document.querySelector("#view-mighty .mt-spec");
    if (!box || !st) return;
    box.textContent = "";
    const spectator = mySeat() < 0;
    const showRp = lastReplay && (spectator || st.phase === "matchEnd");
    if (showRp) {
      const b = el("button", "btn primary", st.phase === "dealEnd" || st.phase === "matchEnd" ? "📜 이 판 복기 보기 (다섯 명 패 + 해설)" : "📜 지난 판 복기 보기");
      b.addEventListener("click", () => {
        replayOpen = true; updateWatching();
        openReplay(document.getElementById("view-mighty"), lastReplay, {
          closeLabel: "탁자로 돌아가기",
          onClose: () => { replayOpen = false; tblKey = null; tbl = null; drawTable(); updateWatching(); }
        });
      });
      box.appendChild(b);
    }
    if (!spectator || st.opts?.specComment === false) return;
    box.appendChild(el("h3", null, "🎙️ 관전 해설"));
    const list = el("div", "mt-spec-list");
    for (const t of specLog.slice(-14).reverse()) list.appendChild(el("div", null, t));
    if (!specLog.length) list.appendChild(el("div", "note", "카드가 나오면 해설이 여기에 쌓여요"));
    box.appendChild(list);
  }

  // 카톡으로 초대
  function inviteBtn() {
    const b = el("button", "btn kakao-btn", "💬 카톡으로 초대하기");
    b.addEventListener("click", () => {
      const me_ = (deps.myName() || "").slice(0, 10) || "가족";
      let text;
      if (playing()) {
        const free = st.players.filter(p => p.ai).length;
        text = `🃏 ${me_}님이 마이티 탁자에 초대했어요!\n지금 ${st.dealNo}판째 진행 중` + (free ? ` · 컴퓨터 자리 ${free}개 (들어와서 '🙋 앉기')` : "");
      } else {
        const n = seats.filter(Boolean).length;
        text = `🃏 ${me_}님이 마이티 탁자에 초대했어요!\n빈자리 ${5 - n}개 · 들어와서 자리에 앉아 주세요`;
      }
      deps.invite?.(text + "\n(구경만 해도 돼요 — 관전 해설이 나와요)");
    });
    return b;
  }

  // 게임을 끝내고, 나간 사람 자리는 비움
  async function endTable() {
    try {
      await set(ref(db, `${base}/game`), null);
      for (let i = 0; i < 5; i++) if (seats[i] && !online(seats[i])) set(ref(db, `${base}/seats/${i}`), null).catch(() => {});
    } catch { deps.toast(st?.phase === "matchEnd" ? "닫지 못했어요. 잠시 뒤 다시 눌러 주세요" : "닫지 못했어요. 방장이나 탁자에 앉아 있는 사람이 닫을 수 있어요"); }
  }

  // ---------- 대화 제한 옵션 ----------
  function applyChatRule() {
    const on = !!(playing() && st.opts?.chatQuick && mySeat() >= 0);
    document.body.classList.toggle("chat-quick-only", on);
  }

  // ---------- 진행 담당 ----------
  const runner = {
    active: false, st: null, ver: null, holdUntil: 0, lastTrickKey: null, timer: null, busy: false, queue: [],
    done: new Set(), offSince: {}, awayTimer: null,
    reset() { this.st = null; this.ver = null; this.lastTrickKey = null; this.holdUntil = 0; },
    start() {
      if (this.active) return;
      this.active = true;
      this.st = null; this.ver = null;
      this.unsub = onValue(ref(db, `${base}/actions`), s => {
        const v = s.val() || {};
        this.queue = Object.keys(v).sort().map(k => ({ k, ...v[k] }));
        this.pump();
      });
      this.onRemote(st);
      this.awayTimer = setInterval(() => this.checkAway(), 5000);
    },
    stop() {
      if (!this.active) return;
      this.active = false;
      this.unsub?.();
      clearTimeout(this.timer);
      clearInterval(this.awayTimer);
    },
    onRemote(parsed) {
      if (!parsed) { this.st = null; this.ver = null; return; }
      if (!this.st || this.ver == null || (game?.ver ?? 0) > this.ver) { this.st = parsed; this.ver = game?.ver ?? 0; }
      this.schedule();
      this.checkAway();
    },
    async write(s) {
      // 차례가 바뀌면 그 차례가 시작된 시각을 적어 둠 (차례 시간 계산, 모두 같은 시각을 봄)
      const tk = turnKeyOf(s);
      if (tk !== s.turnKey) { s.turnKey = tk; s.turnAt = now(); }
      this.ver = Math.max(this.ver ?? 0, game?.ver ?? 0) + 1;
      this.st = s;
      const k = s.lastTrick ? `${s.dealNo}-${s.lastTrick.trickNo}` : null;
      if (k && k !== this.lastTrickKey) { this.lastTrickKey = k; this.holdUntil = Date.now() + (SPEEDS[s.opts?.speed] || SPEEDS.slow).pause; }
      await set(ref(db, `${base}/game`), { json: JSON.stringify(s), ver: this.ver, status: s.phase === "matchEnd" ? "ended" : "playing", at: Date.now() });
      this.schedule();
    },
    async pump() {
      if (this.busy || !this.active || !this.st) return;
      this.busy = true;
      try {
        while (this.queue.length && this.active && this.st) {
          const a = this.queue.shift();
          if (this.done.has(a.k)) continue;
          this.done.add(a.k);
          set(ref(db, `${base}/actions/${a.k}`), null).catch(() => {});
          const s = this.st;
          let act;
          try { act = JSON.parse(a.a); } catch { continue; }
          if (act.k === "join") { if (this.join(s, a.uid, act)) await this.write(s); continue; }
          if (act.k === "kick") { if (this.kick(s, a.uid, act)) await this.write(s); continue; }
          if (act.k === "quit") { if (this.quit(s, a.uid)) await this.write(s); continue; }
          const p = s.players.findIndex(pl => pl.id === a.uid);
          if (p < 0) continue;
          const wasAi = s.players[p].ai;
          if (wasAi) { s.players[p].ai = false; s.players[p].away = false; s.players[p].idle = false; s.players[p].quit = false; }   // 돌아와서 직접 둠
          if (act.k === "back") {
            if (wasAi) { s.log.push(`🙋 ${s.players[p].name}님이 돌아왔어요`); await this.write(s); }
            continue;
          }
          try { applyAction(s, p, act); } catch (e) { if (wasAi) await this.write(s); continue; }
          await this.write(s);
        }
      } finally { this.busy = false; }
    },
    // 앉은 사람이나 방장이 다른 사람 자리를 '자리 비움'으로 돌림 (그 사람은 '다시 할게요'로 돌아올 수 있음)
    kick(s, uid, act) {
      if (s.phase === "matchEnd") return false;
      const by = s.players.find(p => p.id === uid);
      if (!by && uid !== deps.hostUid?.()) return false;
      const t = s.players[act.seat];
      if (!t || isBot(t) || t.ai || t.id === uid) return false;
      t.ai = true; t.idle = true;
      const text = `💤 ${by ? by.name : "방장"}님이 ${t.name}님 자리를 자리 비움으로 돌렸어요`;
      s.log.push(text);
      s.flash = { text, at: Date.now() };
      return true;
    },
    // 스스로 그만둠: 내 자리를 '자리 비움'으로 돌리고 컴퓨터가 대신 (다른 사람이 이어받을 수 있음)
    quit(s, uid) {
      if (s.phase === "matchEnd") return false;
      const t = s.players.find(p => p.id === uid);
      if (!t || t.quit) return false;
      t.ai = true; t.idle = true; t.quit = true;
      const text = `🚪 ${t.name}님이 그만두고 나갔어요 (컴퓨터가 대신)`;
      s.log.push(text);
      s.flash = { text, at: Date.now() };
      return true;
    },
    // 컴퓨터 자리(또는 오래 비운 사람 자리)에 새 사람이 들어옴
    join(s, uid, act) {
      if (s.phase === "matchEnd" || s.players.some(p => p.id === uid)) return false;
      const i = act.seat;
      const p = s.players[i];
      // 컴퓨터 자리, 오래 끊긴 사람 자리, 차례 시간 초과·비우기로 컴퓨터가 대신 치는 자리에 들어올 수 있음
      if (!p || !(isBot(p) || (p.away && !online(p.id)) || (p.idle && p.ai))) return false;
      const name = String(act.name || nameOf(uid)).slice(0, 10);
      s.players[i] = { id: uid, name, ai: false };
      s.log.push(`🙋 ${name}님이 ${p.name} 자리에 들어왔어요`);
      if (s.turnKey) s.turnKey = null;            // 들어온 사람 차례면 시간을 새로 셈
      set(ref(db, `${base}/seats/${i}`), uid).catch(() => {});
      deps.sysChat(`🃏 ${name}님이 마이티 탁자에 들어왔어요`);
      return true;
    },
    // 연결이 1분 넘게 끊긴 사람은 컴퓨터가 대신, 돌아오면 다시 사람
    checkAway() {
      const s = this.st;
      if (!this.active || !s || s.phase === "matchEnd") return;
      let changed = false;
      const t = now();
      s.players.forEach(p => {
        if (isBot(p)) return;
        if (online(p.id)) {
          delete this.offSince[p.id];
          // 연결이 끊겼던 사람은 돌아오면 다시 사람. 무응답으로 바뀐 사람은 '다시 할게요'를 눌러야 돌아옴
          if (p.away && !p.idle) { p.away = false; p.ai = false; if (!p.flap) s.log.push(`${p.name}님이 돌아왔어요`); p.flap = true; changed = true; }
          else if (p.away) { p.away = false; changed = true; }
        } else {
          this.offSince[p.id] ??= t;
          if (!p.away && t - this.offSince[p.id] >= AWAY_MS) {
            // 끊김·복귀를 되풀이하면 기록은 처음 한 번만
            p.away = true; p.ai = true; if (!p.flap) s.log.push(`${p.name}님 연결이 끊겨 컴퓨터가 대신 쳐요`); changed = true;
          }
        }
      });
      if (this.checkIdle(s, t)) changed = true;
      if (changed) this.write(s).catch(() => {});
    },
    // 접속은 돼 있는데 차례 시간 동안 아무것도 안 하면 컴퓨터가 대신(자리 비움), 판 끝 '다음 판'도 같은 시간 뒤 저절로
    checkIdle(s, t) {
      // 차례 시작 시각이 없는 게임(이 기능 전에 시작)은 지금부터 셈
      if (!s.turnAt) { s.turnKey = turnKeyOf(s); s.turnAt = t; return true; }
      const lim = idleMsOf(s);
      if (!lim || t - s.turnAt < lim) return false;
      if (s.phase === "dealEnd") {
        // 무제한 탁자에 사람이 하나도 없으면(모두 컴퓨터 대신·끊김·나감) 컴퓨터끼리 끝없이 치지 않게 끝냄
        if (M.isUnlimited(s) && s.players.every(pl => pl.ai)) {
          M.endMatch(s);
          s.log.push("🏁 탁자에 사람이 없어서 게임을 끝냈어요");
          return true;
        }
        try { applyAction(s, -1, { k: "next" }); } catch { return false; }
        s.log.push("⏭️ 한동안 아무도 안 눌러서 다음 판으로 넘어갔어요");
        return true;
      }
      const p = M.whoActs(s);
      const pl = s.players[p];
      if (p < 0 || !pl || pl.ai) return false;
      pl.ai = true; pl.idle = true;
      const text = `💤 ${pl.name}님이 ${lim / 1000}초 동안 응답이 없어 자리 비움 (컴퓨터가 대신)`;
      s.log.push(text);
      s.flash = { text, at: Date.now() };
      return true;
    },
    schedule() {
      clearTimeout(this.timer);
      const s = this.st;
      if (!this.active || !s) return;
      const p = M.whoActs(s);
      if (p < 0 || !s.players[p].ai) return;
      const sp = SPEEDS[s.opts?.speed] || SPEEDS.slow;
      const wait = Math.max(this.holdUntil - Date.now(), 0) + (s.phase === "bid" ? sp.bid : sp.ai);
      this.timer = setTimeout(async () => {
        if (!this.active || this.st !== s || M.whoActs(s) !== p || !s.players[p].ai) return;
        let msg = null;
        try { msg = aiMove(s, p); } catch (e) { console.error(e); return; }
        s.flash = msg ? { text: msg, at: Date.now() } : s.flash;
        await this.write(s).catch(() => {});
      }, wait);
    }
  };

  function refreshRunner() {
    if (st && runnerUid() === me()) runner.start(); else runner.stop();
  }

  // 방장·접속자가 바뀔 때 호출
  function hostChanged() {
    refreshRunner();
    if (viewOpen) { tblKey = null; if (st) drawTable(); else renderSetup(); }
  }
  function playersChanged() {
    refreshRunner();
    if (runner.active) runner.checkAway();
    renderLobbyCard();
    if (viewOpen && !st) renderSetup();
  }

  return { open, hostChanged, playersChanged, renderLobbyCard };
}
