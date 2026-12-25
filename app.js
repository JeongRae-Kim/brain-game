import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, signInAnonymously } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getDatabase, ref, set, update, get, onValue, off, onDisconnect, serverTimestamp,
  push, query, limitToLast
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import { firebaseConfig } from "./config.js";
import {
  GAMES, SPEED_TRIALS, SPEED_PENALTY_MS, HINT_PENALTY_MS, MAX_HINTS, LEVEL_MIN, LEVEL_MAX,
  makeSpeedPuzzle, makeMatchPuzzle, suggestLevel, fmtTime, rankResults
} from "./games.js";
import { makeSudoku, SUDOKU_LEVELS, PEERS, ROW, COL } from "./sudoku.js";
import { playCrossword, playAnagram, playWordle, playIdiom } from "./ui-english.js";
import { playCats } from "./ui-cats.js";
import { playShooter } from "./ui-shooter.js";
import { playBrick } from "./ui-brick.js";
import { playBlocks } from "./ui-blocks.js";
import { playMaze } from "./ui-maze.js";
import { openMightyPractice } from "./ui-mighty.js";
import { myAnimal, onMyAnimalChange } from "./ui-table3d.js";
import { setupMightyNet } from "./mighty-net.js";
import { loadKakao, sendInvite, inviteUrl } from "./kakao-share.js";
import { initReplay, saveReplay, openReplayList } from "./replay.js";
import { normRoom, ROOM_RE, roomExists, setupRoomAdmin } from "./rooms.js";
const ARCADE = { shooter: playShooter, brick: playBrick, blocks: playBlocks, maze: playMaze };
import { LEVEL_NAMES, WORDS } from "./words.js";
import { makeCrossword, makeAnagram, makeWordle, engList, ENG_MIN } from "./english.js";
import { IDIOMS, IDIOM_LEVELS, IDIOM_MIN, idiomList, parseIdioms, makeIdiomCross } from "./idioms.js";

// ---------- 기본 ----------
const params = new URLSearchParams(location.search);
// 열 수 있는 방은 Firebase의 방 등록부(roomList)에서 확인 (rooms.js)
const ROOM = normRoom(params.get("room") || "family");
const COUNTDOWN_MS = 5000;
const JOIN_WINDOW_MS = 10 * 60 * 1000; // 시작 후 10분까지는 늦게 와도 참여 가능

const $ = id => document.getElementById(id);
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* 무시 */ } }
};

function show(view) {
  for (const v of document.querySelectorAll(".view")) v.hidden = v.id !== view;
  // 마이티 화면에서는 제목을 "치매 예방 게임"으로
  const h1 = document.querySelector("header h1");
  if (h1) h1.textContent = view === "view-mighty" || view === "view-replay" ? "🧠 치매 예방 게임" : "🧠 가족 두뇌게임";
}
function toast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (t.hidden = true), 2200);
}

let db, uid, myName = "";
let serverOffset = 0;
const now = () => Date.now() + serverOffset;

let players = {};
let hostUid = null;
let round = null;
let selectedGame = null;
let levelOverride = {};       // 방장이 직접 바꾼 단계 (다음 시작에만 적용)
let sudokuLevel = "easy";
let englishLevel = Number(store.get("bg-eng") || 1);
let idiomLevel = store.get("bg-idiom") || "easy";
let customRaw = {};           // 관리 화면에서 바꾼 단어 목록 (원문)
let custom = {};              // 위 목록을 읽어 둔 것
let usedWords = {};           // 이 방에서 이미 나온 단어
let handoverTo = null;
let bestData = {};
let mightyNet = null;
let hiddenGames = {};          // 방 설정: 숨긴 게임
let keyHandler = null;        // 실제 키보드 입력 (PC)
document.addEventListener("keydown", e => {
  if (e.target.closest?.("input, textarea, select")) return;   // 채팅·입력칸 타자는 게임으로 보내지 않음
  if (keyHandler) keyHandler(e);
});
let activeRoundId = null;     // 내가 참여 중이거나 참여한 판
let resultsRef = null;
let latestResults = {};
let countdownTimer = null;
let gameTimer = null;

$("room-label").textContent = "방: " + ROOM;

// ---------- 시작 ----------
main().catch(err => {
  console.error(err);
  show("view-setup");
  $("view-setup").querySelector("p:last-child").textContent = "연결에 실패했어요. 잠시 후 새로고침 해 주세요.";
});

function roomClosed() {
  show("view-setup");
  $("view-setup").querySelector(".big").textContent = "열 수 없는 방이에요";
  $("view-setup").querySelector("p:last-child").textContent = "받은 링크가 맞는지 확인해 주세요. 링크를 보낸 분께 다시 물어봐 주세요.";
}

async function main() {
  if (!ROOM_RE.test(ROOM)) { roomClosed(); return; }
  if (!firebaseConfig.apiKey || !firebaseConfig.databaseURL) { show("view-setup"); return; }
  const app = initializeApp(firebaseConfig);
  db = getDatabase(app);
  const auth = getAuth(app);
  await signInAnonymously(auth);
  uid = auth.currentUser.uid;
  if (!(await roomExists({ db, ref, get }, ROOM))) { roomClosed(); return; }

  onValue(ref(db, ".info/serverTimeOffset"), s => { serverOffset = s.val() || 0; });

  myName = store.get("bg-name") || "";
  if (myName) join(); else askName();
}

function askName() {
  show("view-name");
  $("name-input").value = myName;
  $("name-input").focus();
}

$("name-form").addEventListener("submit", e => {
  e.preventDefault();
  const n = $("name-input").value.trim().slice(0, 10);
  if (!n) return;
  myName = n;
  store.set("bg-name", n);
  if (uid) { update(ref(db, `rooms/${ROOM}/players/${uid}`), { name: n }); }
  if (!join.done) join(); else show("view-lobby");
});

// ---------- 방 참여 ----------
function join() {
  join.done = true;
  const base = `rooms/${ROOM}`;
  const meRef = ref(db, `${base}/players/${uid}`);

  onValue(ref(db, ".info/connected"), async s => {
    if (!s.val()) return;
    await onDisconnect(ref(db, `${base}/players/${uid}/online`)).set(false);
    await update(meRef, { name: myName, online: true, seen: serverTimestamp(), animal: myAnimal() });
  });

  // 마이티 현장 탁자: 내 동물을 바꾸면 방 사람들에게도 보이게
  onMyAnimalChange(a => { update(meRef, { animal: a }).catch(() => {}); });
  onValue(ref(db, `${base}/players`), s => { players = s.val() || {}; renderLobby(); mightyNet?.playersChanged(); });
  onValue(ref(db, `${base}/host`), s => {
    const was = hostUid;
    hostUid = s.val();
    if (was !== hostUid) mightyNet?.hostChanged();
    if (!hostUid) claimHost(true);
    else if (hostUid === uid && was !== uid) onDisconnect(ref(db, `rooms/${ROOM}/host`)).remove().catch(() => {});
    renderLobby();
  });
  onValue(ref(db, `${base}/round`), s => { round = s.val(); onRound(); });
  onValue(ref(db, `${base}/used`), s => { usedWords = s.val() || {}; });
  onValue(ref(db, `${base}/settings/hidden`), s => { hiddenGames = s.val() || {}; applyHidden(); });
  onValue(ref(db, `${base}/best`), s => { bestData = s.val() || {}; renderHof(); });
  onValue(ref(db, "custom"), s => { customRaw = s.val() || {}; custom = parseCustom(customRaw); });
  startChat();
  mightyNet = setupMightyNet({
    db, ref, set, push, onValue, onDisconnect, get, ROOM, toast, sysChat,
    uid: () => uid, myName: () => myName, isHost: () => hostUid === uid, playersOf: () => players,
    now, hostUid: () => hostUid, beat: () => update(ref(db, `rooms/${ROOM}/players/${uid}`), { beat: serverTimestamp() }).catch(() => {}),
    show, onView: () => { show("view-lobby"); renderLobby(); },
    invite: text => sendInvite({ text, url: inviteUrl(ROOM, "mighty"), toast, buttons: [
      { title: "탁자로 가기", url: inviteUrl(ROOM, "mighty") }, { title: "👀 구경하기", url: inviteUrl(ROOM, "watch") }] }),
    saveReplay
  });
  initReplay({ db, ref, push, get, set, ROOM, uid: () => uid, myName: () => myName, toast, show,
    onBack: () => { show("view-lobby"); renderLobby(); } });
  checkReplayAdmin();
  mightyNet.hostChanged();

  show("view-lobby");
  // 초대장으로 들어오면 바로 마이티 탁자로
  if (params.get("go") === "mighty" || params.get("go") === "watch") setTimeout(() => mightyNet.open(), 600);
  if (params.get("go") === "watch") setTimeout(() => toast("구경 중이에요 · 같이 치려면 컴퓨터 자리의 '🙋 앉기'"), 1500);
}

function hostOnline() {
  return hostUid && players[hostUid] && players[hostUid].online === true;
}

async function claimHost(silent) {
  try {
    await set(ref(db, `rooms/${ROOM}/host`), uid);
    await onDisconnect(ref(db, `rooms/${ROOM}/host`)).remove();
    if (!silent) toast("이제 방장입니다");
  } catch {
    if (!silent) toast("방장을 맡을 수 없어요");
  }
}
$("claim-host-btn").addEventListener("click", () => claimHost(false));

async function handover(id) {
  if (handoverTo !== id) {
    handoverTo = id;
    renderLobby();
    setTimeout(() => { if (handoverTo === id) { handoverTo = null; renderLobby(); } }, 4000);
    return;
  }
  handoverTo = null;
  try {
    await onDisconnect(ref(db, `rooms/${ROOM}/host`)).cancel();
    await set(ref(db, `rooms/${ROOM}/host`), id);
    toast(`${players[id]?.name || "손님"}님이 방장이 됐어요`);
  } catch { toast("방장을 넘기지 못했어요"); }
}

// ---------- 대기실 화면 ----------
function renderLobby() {
  const list = $("player-list");
  list.textContent = "";
  const online = Object.entries(players).filter(([, p]) => p.online);
  $("online-count").textContent = `(${online.length}명)`;
  for (const [id, p] of online) {
    const li = document.createElement("li");
    li.textContent = (id === hostUid ? "👑 " : "") + (p.name || "손님") + (id === uid ? " (나)" : "");
    if (id === uid) li.className = "me";
    if (hostUid === uid && id !== uid) {
      li.classList.add("tappable");
      if (handoverTo === id) { li.classList.add("pick"); li.textContent += " · 한 번 더 누르면 방장 넘김"; }
      li.addEventListener("click", () => handover(id));
    }
    list.appendChild(li);
  }
  const iAmHost = hostUid === uid;
  $("host-panel").hidden = !iAmHost;
  $("guest-panel").hidden = iAmHost;
  $("claim-host-btn").hidden = iAmHost || hostOnline();
  if (iAmHost) renderLevelPanel();
  if (round && !renderLobby.hofInit) { renderLobby.hofInit = true; pickHof(round.game, round.level); }
  renderBoard($("last-board"), latestResults);
  $("last-result").hidden = !round || Object.keys(latestResults).length === 0;
  if (round) $("last-result-title").textContent = `${GAMES[round.game]?.title || ""} ${levelText(round)} 순위`;
}

for (const b of document.querySelectorAll(".choice")) {
  b.addEventListener("click", () => {
    selectedGame = b.dataset.game;
    for (const x of document.querySelectorAll(".choice")) x.classList.toggle("selected", x === b);
    $("start-btn").disabled = false;
    renderLevelPanel();
  });
}

// ---------- 단계 ----------
function plannedLevel(game) {
  const s = suggestLevel(game, round, latestResults);
  if (levelOverride[game] != null) return { ...s, level: levelOverride[game], manual: true };
  return s;
}
const fmtMed = v => (GAMES[selectedGame]?.scoreGame ? `${Math.round(v)}점` : fmtTime(v));
const stars = n => "★".repeat(n) + "☆".repeat(LEVEL_MAX - n);

function renderLevelPanel() {
  const leveled = selectedGame && GAMES[selectedGame].leveled;
  $("level-row").hidden = !leveled;
  $("sudoku-row").hidden = selectedGame !== "sudoku";
  $("eng-row").hidden = !(selectedGame && GAMES[selectedGame].english);
  $("idiom-row").hidden = selectedGame !== "idiom";
  for (const b of document.querySelectorAll("[data-il]")) b.classList.toggle("selected", b.dataset.il === idiomLevel);
  for (const b of document.querySelectorAll("[data-el]")) b.classList.toggle("selected", Number(b.dataset.el) === englishLevel);
  if (leveled) {
    const p = plannedLevel(selectedGame);
    $("level-label").textContent = `${stars(p.level)} ${p.level}단계`;
    $("level-note").textContent = p.manual ? "방장이 직접 정한 단계예요"
      : p.change > 0 ? `지난 판 기록이 좋아서 한 단계 올렸어요 (중간 기록 ${fmtMed(p.median)})`
      : p.change < 0 ? `지난 판이 어려웠던 것 같아 한 단계 내렸어요 (중간 기록 ${fmtMed(p.median)})`
      : p.median != null ? `지난 판 중간 기록 ${fmtMed(p.median)} · 단계 유지` : "기록이 좋아지면 자동으로 어려워져요";
    $("level-down").disabled = p.level <= LEVEL_MIN;
    $("level-up").disabled = p.level >= LEVEL_MAX;
  }
  for (const b of document.querySelectorAll("[data-sl]")) b.classList.toggle("selected", b.dataset.sl === sudokuLevel);
}
function bumpLevel(d) {
  const cur = plannedLevel(selectedGame).level;
  levelOverride[selectedGame] = Math.min(LEVEL_MAX, Math.max(LEVEL_MIN, cur + d));
  renderLevelPanel();
}
$("level-down").addEventListener("click", () => bumpLevel(-1));
$("level-up").addEventListener("click", () => bumpLevel(1));
for (const b of document.querySelectorAll("[data-el]")) {
  b.addEventListener("click", () => { englishLevel = Number(b.dataset.el); store.set("bg-eng", englishLevel); renderLevelPanel(); });
}
for (const b of document.querySelectorAll("[data-il]")) {
  b.addEventListener("click", () => { idiomLevel = b.dataset.il; store.set("bg-idiom", idiomLevel); renderLevelPanel(); });
}
for (const b of document.querySelectorAll("[data-sl]")) {
  b.addEventListener("click", () => { sudokuLevel = b.dataset.sl; renderLevelPanel(); });
}

function levelText(r) {
  if (r.game === "sudoku") return SUDOKU_LEVELS[r.level]?.label || "";
  if (GAMES[r.game]?.english) return `${r.level}등급(${LEVEL_NAMES[r.level] || ""})`;
  if (r.game === "idiom") return IDIOM_LEVELS[r.level]?.label || "";
  return r.level ? `${r.level}단계` : "";
}

$("start-btn").addEventListener("click", async () => {
  if (hostUid !== uid || !selectedGame) return;
  const id = Date.now().toString(36);
  const levels = { ...(round?.levels || {}) };
  let level;
  if (GAMES[selectedGame].leveled) {
    level = plannedLevel(selectedGame).level;
    levels[selectedGame] = level;
  } else if (GAMES[selectedGame].english) {
    level = englishLevel;
  } else if (selectedGame === "idiom") {
    level = idiomLevel;
  } else {
    level = sudokuLevel;
  }
  // 이미 나온 단어 빼기
  const bk = bankKey(selectedGame, level);
  let exclude = [], reset = false;
  if (bk) {
    const list = bankList(bk);
    const used = usedWords[bk] || {};
    exclude = list.map(x => x.w).filter(w => used[w]);
    if (list.length - exclude.length < (bk.startsWith("idiom") ? IDIOM_MIN : ENG_MIN)) { exclude = []; reset = true; }
  }
  const r = {
    id,
    game: selectedGame,
    level,
    levels,
    seed: Math.floor(Math.random() * 2 ** 31),
    startAt: now() + COUNTDOWN_MS,
    by: uid,
    exclude
  };
  try {
    await set(ref(db, `rooms/${ROOM}/round`), r);
    levelOverride = {};
    sysChat(`새 게임 시작: ${GAMES[r.game]?.title || ""} ${levelText(r)}`);
    if (bk) {
      const next = reset ? {} : { ...(usedWords[bk] || {}) };
      for (const w of puzzleWords(r)) next[w] = true;
      set(ref(db, `rooms/${ROOM}/used/${bk}`), next).catch(() => {});
    }
  } catch {
    toast("시작하지 못했어요. 다시 눌러 주세요");
  }
});

loadKakao();
$("share-btn").addEventListener("click", () => {
  sendInvite({
    text: `🧠 ${myName || "가족"}님이 두뇌게임에 초대했어요!\n같이 퍼즐 풀고 마이티도 쳐요 (방: ${ROOM})`,
    url: inviteUrl(ROOM), button: "게임 들어가기", toast
  });
});

$("rename-btn").addEventListener("click", askName);
$("back-btn").addEventListener("click", () => { show("view-lobby"); renderLobby(); });

// ---------- 단어 목록 ----------
function bankKey(game, level) {
  if (GAMES[game]?.english) return "eng" + level;
  if (game === "idiom") return "idiom" + level;
  return null;
}
function bankList(key) {
  return key.startsWith("idiom") ? idiomList(key.slice(5), custom) : engList(Number(key.slice(3)), custom);
}
function optsFor(r) {
  return { custom, exclude: new Set(r.exclude || []) };
}
function puzzleWords(r) {
  const o = optsFor(r);
  if (r.game === "cross") return makeCrossword(r.seed, r.level, o).entries.map(e => e.word);
  if (r.game === "anagram") return makeAnagram(r.seed, r.level, o).map(x => x.word);
  if (r.game === "wordle") return makeWordle(r.seed, r.level, o).map(x => x.word);
  if (r.game === "idiom") return makeIdiomCross(r.seed, r.level, o).entries.map(e => e.word);
  return [];
}
function parseLines(text, isIdiom) {
  if (isIdiom) return parseIdioms(text);
  return String(text).split(/\r?\n|,/).map(s => s.trim()).filter(Boolean).map(s => {
    const i = s.search(/[:：]/);
    if (i < 0) return null;
    return { w: s.slice(0, i).trim().toUpperCase(), m: s.slice(i + 1).trim() };
  }).filter(x => x && /^[A-Z]{2,15}$/.test(x.w) && x.m);
}
function parseCustom(raw) {
  const out = {};
  for (const [k, v] of Object.entries(raw || {})) out[k] = parseLines(v, k.startsWith("idiom"));
  return out;
}

// ---------- 판 진행 ----------
async function onRound() {
  if (!round) { latestResults = {}; renderLobby(); return; }

  // 결과 구독 (이 판 기준)
  if (resultsRef) off(resultsRef);
  resultsRef = ref(db, `rooms/${ROOM}/results/${round.id}`);
  onValue(resultsRef, s => {
    latestResults = s.val() || {};
    renderBoard($("result-board"), latestResults);
    renderLobby();
  });

  if (round.id === activeRoundId) return;
  if (now() > round.startAt + JOIN_WINDOW_MS) { renderLobby(); return; }

  // 이미 끝낸 판이면 다시 하지 않음
  const mine = await get(ref(db, `rooms/${ROOM}/results/${round.id}/${uid}`));
  if (mine.exists() && (typeof mine.val().timeMs === "number" || mine.val().gaveUp)) { activeRoundId = round.id; return; }

  activeRoundId = round.id;
  startCountdown(round);
}

function startCountdown(r) {
  clearInterval(countdownTimer);
  show("view-countdown");
  $("countdown-game").textContent = `${GAMES[r.game]?.title || ""} · ${levelText(r)}`;
  const tick = () => {
    const left = r.startAt - now();
    if (left <= 0) {
      clearInterval(countdownTimer);
      playRound(r);
      return;
    }
    $("countdown-num").textContent = Math.ceil(left / 1000);
  };
  tick();
  countdownTimer = setInterval(tick, 100);
}

function playRound(r) {
  const myResultRef = ref(db, `rooms/${ROOM}/results/${r.id}/${uid}`);
  set(myResultRef, { name: myName, playing: true });

  show("view-game");
  $("game-controls").textContent = "";
  $("game-grid").className = "grid";
  $("game-grid").style.maxWidth = "";
  const t0 = performance.now();
  let penalty = 0;
  let limitEnd = null, onExpire = null;
  const timerEl = $("game-timer");
  timerEl.classList.remove("warn");
  $("game-progress").classList.remove("warn");
  clearInterval(gameTimer);
  gameTimer = setInterval(() => {
    const t = performance.now();
    if (limitEnd == null) { timerEl.textContent = fmtTime(t - t0 + penalty); return; }
    const left = Math.max(0, limitEnd - t);
    const m = Math.floor(left / 60000), sec = Math.floor((left % 60000) / 1000);
    timerEl.textContent = `남은 ${m}:${String(sec).padStart(2, "0")}`;
    timerEl.classList.toggle("warn", left <= 30000);
    if (left <= 0 && onExpire) { const f = onExpire; onExpire = null; f(); }
  }, 200);
  const setLimit = (ms, fn) => { limitEnd = t0 + ms; onExpire = fn; };

  let ended = false;
  const end = () => {
    if (ended) return false;
    ended = true;
    clearInterval(gameTimer);
    keyHandler = null;
    quitHandler = null;
    return true;
  };
  const finish = (detail, summary) => {
    if (!end()) return;
    const timeMs = Math.round(performance.now() - t0 + penalty);
    set(myResultRef, { name: myName, timeMs, ...detail, finishedAt: serverTimestamp() });
    $("my-result").textContent = detail?.scoreMode
      ? `🎮 종료! ${detail.scoreText} (${detail.wrongLabel || "맞은 횟수"} ${detail.wrong || 0})`
      : detail?.failed ? `😿 세 번 틀려서 끝났어요 · ${detail.scoreText}`
      : detail?.partial
        ? `⏰ 시간 안에 다 못 풀었어요 · ${detail.scoreText}`
        : `🎉 완료! ${fmtTime(timeMs)}`;
    sysChat(detail?.scoreMode ? `${myName}님 ${detail.scoreText}!`
      : detail?.failed ? `${myName}님 세 번 틀림 · ${detail.scoreText}`
      : detail?.partial ? `${myName}님 시간 종료 · ${detail.scoreText}` : `${myName}님 완료! ${fmtTime(timeMs)}`);
    saveRecord(r, timeMs, detail || {});
    showSummary(summary);
    show("view-result");
  };
  quitHandler = () => {
    if (!end()) return;
    set(myResultRef, { name: myName, gaveUp: true, finishedAt: serverTimestamp() });
    $("my-result").textContent = "이번 판은 포기했어요";
    $("my-record").hidden = true;
    showSummary(null);
    show("view-result");
  };
  quitArmed = false;
  resetQuitLabels();

  const addPenalty = ms => { penalty += ms; };
  if (r.game === "match") playMatch(r.seed, r.level, finish);
  else if (r.game === "sudoku") playSudoku(r.seed, r.level, addPenalty, finish);
  else if (r.game === "cats") playCats(gameCtx(r, addPenalty, finish, setLimit, () => ended));
  else if (GAMES[r.game]?.english) {
    const ctx = gameCtx(r, addPenalty, finish, setLimit, () => ended);
    ({ cross: playCrossword, anagram: playAnagram, wordle: playWordle })[r.game](ctx);
  }
  else if (r.game === "idiom") playIdiom(gameCtx(r, addPenalty, finish, setLimit, () => ended));
  else if (ARCADE[r.game]) ARCADE[r.game](gameCtx(r, addPenalty, finish, setLimit, () => ended));
  else playSpeed(r.seed, r.level, addPenalty, finish);
}

function gameCtx(r, addPenalty, finish, setLimit, isOver) {
  return {
    setLimit, isOver,
    seed: r.seed, level: r.level, opts: optsFor(r),
    grid: $("game-grid"), controls: $("game-controls"), prompt: $("game-prompt"), progress: $("game-progress"),
    toast, addPenalty, finish, setKeys: fn => { keyHandler = fn; }
  };
}

// 그만하기: 맨 위 "✕ 그만"(늘 보임)과 맨 아래 "포기하기" 둘 다 — 실수 방지로 두 번 눌러야 끝남
let quitHandler = null, quitArmed = false, quitTimer = null;
function resetQuitLabels() {
  $("quit-btn").textContent = "🏳️ 포기하기";
  $("quit-top").textContent = "✕ 그만";
  $("quit-top").classList.remove("armed");
}
function onQuitClick() {
  if (!quitHandler) return;
  if (!quitArmed) {
    quitArmed = true;
    $("quit-btn").textContent = "정말 그만할까요? 한 번 더 누르세요";
    $("quit-top").textContent = "한 번 더 ✕";
    $("quit-top").classList.add("armed");
    clearTimeout(quitTimer);
    quitTimer = setTimeout(() => { quitArmed = false; resetQuitLabels(); }, 3500);
    return;
  }
  clearTimeout(quitTimer);
  quitArmed = false;
  resetQuitLabels();
  quitHandler();
}
$("quit-btn").addEventListener("click", onQuitClick);
$("quit-top").addEventListener("click", onQuitClick);

function showSummary(lines) {
  const box = $("my-summary");
  box.hidden = !lines?.length;
  const ul = $("summary-list");
  ul.textContent = "";
  for (const t of lines || []) {
    const li = document.createElement("li");
    li.textContent = t;
    ul.appendChild(li);
  }
}

// ---------- 게임 1: 빨리 찾기 ----------
function playSpeed(seed, level, addPenalty, finish) {
  const trials = makeSpeedPuzzle(seed, level || 3);
  const grid = $("game-grid");
  let i = 0, wrong = 0;

  const render = () => {
    const t = trials[i];
    $("game-progress").textContent = `${i + 1} / ${SPEED_TRIALS}`;
    $("game-prompt").textContent = `${t.target} 를 찾아 누르세요`;
    grid.style.gridTemplateColumns = `repeat(${t.cols}, 1fr)`;
    grid.textContent = "";
    for (const e of t.cells) {
      const b = document.createElement("button");
      b.className = "cell";
      b.textContent = e;
      b.addEventListener("click", () => {
        if (e === t.target) {
          i++;
          if (i >= SPEED_TRIALS) finish({ wrong });
          else render();
        } else {
          wrong++;
          addPenalty(SPEED_PENALTY_MS);
          b.classList.remove("wrong");
          void b.offsetWidth;
          b.classList.add("wrong");
        }
      });
      grid.appendChild(b);
    }
  };
  render();
}

// ---------- 게임 2: 짝맞추기 ----------
function playMatch(seed, level, finish) {
  const { cards, cols, pairs } = makeMatchPuzzle(seed, level || 2);
  const grid = $("game-grid");
  grid.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
  grid.textContent = "";
  $("game-prompt").textContent = "같은 그림 두 장을 찾으세요";
  let open = [], matched = 0, moves = 0, lock = false;
  $("game-progress").textContent = `0 / ${pairs}쌍`;

  cards.forEach(face => {
    const b = document.createElement("button");
    b.className = "cell back";
    b.textContent = face;
    b.addEventListener("click", () => {
      if (lock || !b.classList.contains("back")) return;
      b.classList.remove("back");
      open.push({ b, face });
      if (open.length < 2) return;
      moves++;
      const [x, y] = open;
      open = [];
      if (x.face === y.face) {
        x.b.classList.add("matched"); y.b.classList.add("matched");
        matched++;
        $("game-progress").textContent = `${matched} / ${pairs}쌍`;
        if (matched === pairs) setTimeout(() => finish({ moves }), 300);
      } else {
        lock = true;
        setTimeout(() => { x.b.classList.add("back"); y.b.classList.add("back"); lock = false; }, 700);
      }
    });
    grid.appendChild(b);
  });
}

// ---------- 게임 3: 스도쿠 ----------
function playSudoku(seed, level, addPenalty, finish) {
  const { puzzle, solution } = makeSudoku(seed, level || "easy");
  const vals = puzzle.slice();
  const given = puzzle.map(v => v !== 0);
  const hinted = new Array(81).fill(false);
  const notes = Array.from({ length: 81 }, () => new Set());
  let sel = given.indexOf(false);
  let memo = false, hints = 0, done = false;

  const grid = $("game-grid");
  grid.className = "sudoku";
  grid.style.gridTemplateColumns = "";
  grid.textContent = "";
  $("game-prompt").textContent = `스도쿠 · ${SUDOKU_LEVELS[level]?.label || ""}`;

  const cells = [];
  for (let i = 0; i < 81; i++) {
    const b = document.createElement("button");
    b.className = "sd";
    if (COL(i) % 3 === 2 && COL(i) < 8) b.classList.add("br");
    if (ROW(i) % 3 === 2 && ROW(i) < 8) b.classList.add("bb");
    b.addEventListener("click", () => { sel = i; render(); });
    grid.appendChild(b);
    cells.push(b);
  }

  // 숫자판 + 도구
  const ctr = $("game-controls");
  const pad = document.createElement("div");
  pad.className = "pad";
  const padBtns = [];
  for (let n = 1; n <= 9; n++) {
    const b = document.createElement("button");
    b.className = "btn";
    b.textContent = n;
    b.addEventListener("click", () => press(n));
    pad.appendChild(b);
    padBtns.push(b);
  }
  const tools = document.createElement("div");
  tools.className = "tools";
  const mk = (txt, fn) => {
    const b = document.createElement("button");
    b.className = "btn";
    b.textContent = txt;
    b.addEventListener("click", fn);
    tools.appendChild(b);
    return b;
  };
  const memoBtn = mk("✏️ 메모 끔", () => { memo = !memo; render(); });
  mk("⌫ 지우기", () => {
    if (sel < 0 || given[sel] || hinted[sel]) return;
    vals[sel] = 0;
    notes[sel].clear();
    render();
  });
  const hintBtn = mk("", useHint);
  ctr.append(pad, tools);

  function press(n) {
    if (done || sel < 0 || given[sel] || hinted[sel]) return;
    if (memo) {
      if (vals[sel]) return;
      notes[sel].has(n) ? notes[sel].delete(n) : notes[sel].add(n);
    } else {
      vals[sel] = vals[sel] === n ? 0 : n;
      notes[sel].clear();
      if (vals[sel]) for (const p of PEERS[sel]) notes[p].delete(n);
    }
    render();
    check();
  }

  function useHint() {
    if (done) return;
    if (hints >= MAX_HINTS) { toast(`힌트는 최대 ${MAX_HINTS}개까지예요`); return; }
    let i = sel;
    if (i < 0 || given[i] || hinted[i] || vals[i] === solution[i]) {
      i = vals.findIndex((v, k) => !given[k] && v !== solution[k]);
    }
    if (i < 0) return;
    vals[i] = solution[i];
    hinted[i] = true;
    notes[i].clear();
    for (const p of PEERS[i]) notes[p].delete(solution[i]);
    hints++;
    addPenalty(HINT_PENALTY_MS);
    toast("힌트 사용 · +30초");
    sel = i;
    render();
    check();
  }

  function check() {
    if (vals.every((v, i) => v === solution[i])) {
      done = true;
      setTimeout(() => finish({ hints }), 400);
    } else if (vals.every(v => v)) {
      toast("다 채웠지만 틀린 칸이 있어요");
    }
  }

  function conflicts() {
    const bad = new Set();
    for (let i = 0; i < 81; i++) {
      if (!vals[i]) continue;
      for (const p of PEERS[i]) if (vals[p] === vals[i]) { bad.add(i); bad.add(p); }
    }
    return bad;
  }

  function render() {
    const bad = conflicts();
    const sv = sel >= 0 ? vals[sel] : 0;
    for (let i = 0; i < 81; i++) {
      const b = cells[i];
      b.classList.toggle("given", given[i]);
      b.classList.toggle("hinted", hinted[i]);
      b.classList.toggle("sel", i === sel);
      b.classList.toggle("peer", sel >= 0 && i !== sel && PEERS[sel].includes(i));
      b.classList.toggle("same", sv > 0 && i !== sel && vals[i] === sv);
      b.classList.toggle("conflict", bad.has(i) && !given[i]);
      b.textContent = "";
      if (vals[i]) {
        b.textContent = vals[i];
      } else if (notes[i].size) {
        const g = document.createElement("div");
        g.className = "notes";
        for (let n = 1; n <= 9; n++) {
          const s = document.createElement("span");
          s.textContent = notes[i].has(n) ? n : "";
          g.appendChild(s);
        }
        b.appendChild(g);
      }
    }
    const counts = new Array(10).fill(0);
    vals.forEach(v => counts[v]++);
    padBtns.forEach((b, k) => b.classList.toggle("done", counts[k + 1] >= 9));
    memoBtn.textContent = memo ? "✏️ 메모 켬" : "✏️ 메모 끔";
    memoBtn.classList.toggle("toggle", true);
    memoBtn.classList.toggle("on", memo);
    hintBtn.textContent = `💡 힌트 ${MAX_HINTS - hints}`;
    hintBtn.disabled = hints >= MAX_HINTS;
    $("game-progress").textContent = `빈칸 ${vals.filter(v => !v).length}개`;
  }
  render();
}

// ---------- 순위표 ----------
function renderBoard(el, results) {
  el.textContent = "";
  const { done, playing } = rankResults(results);
  const medals = ["🥇", "🥈", "🥉"];
  done.forEach((r, k) => {
    const extra = (r.hints ? ` 💡${r.hints}` : "") + (r.wrong ? ` ✗${r.wrong}` : "");
    const main = r.scoreMode ? `${r.score}점` : r.partial ? `${r.failed ? "😿" : "⏰"} ${r.scoreText || r.score + "점"}` : fmtTime(r.timeMs);
    el.appendChild(row(medals[k] || `${k + 1}위`, r.name, main + extra, r.uid === uid));
  });
  for (const r of playing) {
    const label = r.gaveUp ? "포기" : players[r.uid]?.online ? "푸는 중…" : "나감";
    const li = row("", r.name, label, r.uid === uid);
    li.querySelector(".time").className = "time playing";
    el.appendChild(li);
  }
}
function row(rank, name, time, me) {
  const li = document.createElement("li");
  if (me) li.className = "me";
  for (const [cls, txt] of [["rank", rank], ["who", name || "손님"], ["time", time]]) {
    const s = document.createElement("span");
    s.className = cls;
    s.textContent = txt;
    li.appendChild(s);
  }
  return li;
}


// ---------- 단어 관리 ----------
const ADMIN_CATS = [
  ...Object.keys(WORDS).map(l => [`eng${l}`, `영어 ${l}등급 (${LEVEL_NAMES[l]})`]),
  ...Object.entries(IDIOM_LEVELS).map(([k, v]) => [`idiom${k}`, `사자성어 ${v.label}`])
];
for (const [k, label] of ADMIN_CATS) {
  const o = document.createElement("option");
  o.value = k;
  o.textContent = label;
  $("admin-cat").appendChild(o);
}
const defaultList = k => (k.startsWith("idiom") ? IDIOMS[k.slice(5)] : WORDS[Number(k.slice(3))]);
const toText = list => list.map(x => `${x.w}${x.h ? `(${x.h})` : ""} : ${x.m}`).join("\n");

function loadAdminCat() {
  const k = $("admin-cat").value;
  const isCustom = customRaw[k] != null;
  const list = isCustom ? parseLines(customRaw[k], k.startsWith("idiom")) : defaultList(k);
  $("admin-text").value = toText(list);
  const used = Object.keys(usedWords[k] || {}).length;
  $("admin-info").textContent = `${isCustom ? "바꾼 목록" : "기본 목록"} · ${list.length}개 · 이 방에서 나온 단어 ${used}개`;
}

$("admin-btn").addEventListener("click", async () => {
  show("view-admin");
  let ok = false;
  try { ok = (await get(ref(db, `admins/${uid}`))).exists(); } catch { /* 권한 없음 */ }
  $("admin-login").hidden = ok;
  $("admin-panel").hidden = !ok;
  if (ok) { loadAdminCat(); roomAdmin().open(); }
});
let roomAdminUi = null;
const roomAdmin = () => (roomAdminUi ||= setupRoomAdmin({ db, ref, get, set, serverTimestamp, uid: () => uid, ROOM, toast, box: $("room-admin") }));
// 📜 복기: 관리 코드를 넣은 기기에서만 버튼이 보임
async function checkReplayAdmin() {
  let ok = false;
  try { ok = (await get(ref(db, `admins/${uid}`))).exists(); } catch { /* 권한 없음 */ }
  $("replay-btn").hidden = !ok;
}
$("replay-btn").addEventListener("click", () => { show("view-replay"); openReplayList($("view-replay")); });

$("admin-back").addEventListener("click", () => { show("view-lobby"); renderLobby(); });
$("admin-cat").addEventListener("change", loadAdminCat);

$("admin-login-btn").addEventListener("click", async () => {
  const code = $("admin-code").value.trim();
  if (!code) return;
  const tries = [code];
  if (/^\d+$/.test(code)) tries.push(Number(code));
  for (const c of tries) {
    try {
      await set(ref(db, `admins/${uid}`), { code: c });
      $("replay-btn").hidden = false;
      $("admin-login").hidden = true;
      $("admin-panel").hidden = false;
      loadAdminCat();
      roomAdmin().open();
      return;
    } catch { /* 다음 시도 */ }
  }
  toast("관리 코드가 맞지 않아요");
});

$("admin-save").addEventListener("click", async () => {
  const k = $("admin-cat").value;
  const raw = $("admin-text").value;
  const lines = raw.split(/\r?\n/).filter(s => s.trim());
  const list = parseLines(raw, k.startsWith("idiom"));
  if (list.length < 10) { toast(`10개 이상 필요해요 (지금 ${list.length}개)`); return; }
  try {
    await set(ref(db, `custom/${k}`), toText(list));
    const bad = lines.length - list.length;
    toast(`저장했어요 · ${list.length}개` + (bad > 0 ? ` (형식이 틀린 ${bad}줄 제외)` : ""));
    setTimeout(loadAdminCat, 300);
  } catch {
    toast("저장 권한이 없어요. 관리 코드를 다시 입력해 주세요");
    $("admin-login").hidden = false;
  }
});
$("admin-reset").addEventListener("click", async () => {
  const k = $("admin-cat").value;
  try { await set(ref(db, `custom/${k}`), null); toast("기본 목록으로 되돌렸어요"); setTimeout(loadAdminCat, 300); }
  catch { toast("권한이 없어요"); }
});
$("admin-clear").addEventListener("click", async () => {
  const k = $("admin-cat").value;
  try { await set(ref(db, `rooms/${ROOM}/used/${k}`), null); toast("이미 나온 단어를 초기화했어요"); setTimeout(loadAdminCat, 300); }
  catch { toast("방장이나 관리자만 할 수 있어요"); }
});

// ---------- 💬 대화 ----------
const CHAT_KEEP = 50;
let chatOpen = false, unread = 0, chatSeen = null, chatStarted = false;
const wide = () => window.matchMedia("(min-width: 1000px)").matches;

function chatRef() { return ref(db, `rooms/${ROOM}/chat`); }

async function sendChat(text, sys = false) {
  text = String(text).trim().slice(0, 100);
  if (!text || !db) return;
  try {
    await push(chatRef(), { uid, name: myName, text, sys, t: serverTimestamp() });
    // 오래된 메시지 정리
    const s = await get(query(chatRef(), limitToLast(CHAT_KEEP + 20)));
    if (s.size >= CHAT_KEEP + 20) {
      const keys = Object.keys(s.val()).slice(0, 20);
      for (const k of keys) set(ref(db, `rooms/${ROOM}/chat/${k}`), null).catch(() => {});
    }
  } catch { if (!sys) toast("메시지를 보내지 못했어요"); }
}
const sysChat = text => sendChat(text, true);

function startChat() {
  if (chatStarted) return;
  chatStarted = true;
  sysChat(`${myName}님이 들어왔어요`);
  onValue(query(chatRef(), limitToLast(CHAT_KEEP)), s => {
    const msgs = [];
    s.forEach(c => { msgs.push({ id: c.key, ...c.val() }); });
    renderChat(msgs);
  });
}

function renderChat(msgs) {
  const list = $("chat-list");
  const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
  list.textContent = "";
  for (const m of msgs) {
    const li = document.createElement("li");
    if (m.sys) {
      li.className = "sys";
      li.textContent = m.text;
    } else {
      li.className = m.uid === uid ? "mine" : "";
      if (m.uid !== uid) {
        const n = document.createElement("b");
        n.textContent = m.name || "손님";
        li.appendChild(n);
      }
      const t = document.createElement("span");
      t.className = "bubble";
      t.textContent = m.text;
      li.appendChild(t);
      if (typeof m.t === "number") {
        const d = new Date(m.t);
        const tm = document.createElement("small");
        tm.textContent = `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
        li.appendChild(tm);
      }
    }
    list.appendChild(li);
  }
  if (atBottom || chatSeen === null) list.scrollTop = list.scrollHeight;
  // 안 읽은 메시지 (닫혀 있을 때, 남이 쓴 일반 메시지)
  const lastId = msgs.length ? msgs[msgs.length - 1].id : null;
  if (chatSeen !== null && !chatOpen && !wide()) {
    const idx = msgs.findIndex(m => m.id === chatSeen);
    const fresh = (idx < 0 ? msgs : msgs.slice(idx + 1)).filter(m => m.uid !== uid && !m.sys);
    unread += fresh.length;
  }
  chatSeen = lastId;
  drawBadge();
}

function drawBadge() {
  const b = $("chat-badge");
  b.hidden = unread === 0;
  b.textContent = unread > 9 ? "9+" : unread;
}

function setChatOpen(open) {
  chatOpen = open;
  document.body.classList.toggle("chat-open", open);
  if (open) {
    unread = 0;
    drawBadge();
    const list = $("chat-list");
    list.scrollTop = list.scrollHeight;
  }
}
$("chat-fab").addEventListener("click", () => setChatOpen(!chatOpen));
$("chat-close").addEventListener("click", () => setChatOpen(false));
$("chat-form").addEventListener("submit", e => {
  e.preventDefault();
  const v = $("chat-input").value;
  $("chat-input").value = "";
  sendChat(v);
});
for (const b of document.querySelectorAll("[data-q]")) b.addEventListener("click", () => sendChat(b.dataset.q));

// ---------- 🏆 명예의 전당 · 📈 기록 변화 ----------
const LEVEL_OPTS = {
  speed: [1, 2, 3, 4, 5].map(n => [String(n), `${n}단계`]),
  match: [1, 2, 3, 4, 5].map(n => [String(n), `${n}단계`]),
  cats: [1, 2, 3, 4, 5].map(n => [String(n), `${n}단계`]),
  brick: [1, 2, 3, 4, 5].map(n => [String(n), `${n}단계`]),
  blocks: [1, 2, 3, 4, 5].map(n => [String(n), `${n}단계`]),
  maze: [1, 2, 3, 4, 5].map(n => [String(n), `${n}단계`]),
  shooter: [1, 2, 3, 4, 5].map(n => [String(n), `${n}단계`]),
  sudoku: Object.entries(SUDOKU_LEVELS).map(([k, v]) => [k, v.label]),
  idiom: Object.entries(IDIOM_LEVELS).map(([k, v]) => [k, v.label]),
  cross: Object.keys(WORDS).map(n => [n, `${n}등급(${LEVEL_NAMES[n]})`]),
  anagram: Object.keys(WORDS).map(n => [n, `${n}등급(${LEVEL_NAMES[n]})`]),
  wordle: Object.keys(WORDS).map(n => [n, `${n}등급(${LEVEL_NAMES[n]})`])
};
const recKey = (game, level) => `${game}-${level}`;
const monthKey = () => "m" + new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 7).replace("-", "");
const keyLabel = k => {
  const i = k.indexOf("-");
  const g = k.slice(0, i), l = k.slice(i + 1);
  const lv = (LEVEL_OPTS[g] || []).find(x => x[0] === l)?.[1] || l;
  return `${GAMES[g]?.title || g} ${lv}`;
};
const fmtDate = t => {
  if (typeof t !== "number") return "";
  const d = new Date(t);
  return `${d.getMonth() + 1}/${d.getDate()}`;
};
function fillSelect(sel, opts, value) {
  sel.textContent = "";
  for (const [v, label] of opts) {
    const o = document.createElement("option");
    o.value = v;
    o.textContent = label;
    sel.appendChild(o);
  }
  if (value != null && opts.some(o => o[0] === String(value))) sel.value = String(value);
}
const gameOpts = Object.entries(GAMES).map(([k, v]) => [k, v.title]);

// 완료한 판 기록 저장: 기록 변화 + 명예의 전당(역대·이번 달)
async function saveRecord(r, timeMs, detail) {
  const key = recKey(r.game, r.level);
  const box = $("my-record");
  box.hidden = true;
  try {
    await push(ref(db, `rooms/${ROOM}/history/${uid}`), {
      key, timeMs, partial: !!detail.partial, score: detail.score ?? null, hints: detail.hints || 0, at: serverTimestamp(),
      ...(detail.failed ? { failed: true } : {})
    });
  } catch { /* 규칙 미적용 등 */ }
  if (detail.partial) return;
  const sm = !!detail.scoreMode;
  const better = (a, b) => (sm ? (a.score ?? -1) > (b.score ?? -1) : a.timeMs < b.timeMs);
  const msgs = [];
  for (const [scope, label] of [["all", "역대"], [monthKey(), "이번 달"]]) {
    try {
      const path = `rooms/${ROOM}/best/${key}/${scope}`;
      const list = (await get(ref(db, path))).val() || {};
      const prev = list[uid];
      const mine = { timeMs, score: detail.score ?? null };
      if (prev && !better(mine, prev)) continue;
      await set(ref(db, `${path}/${uid}`), { name: myName, timeMs, score: detail.score ?? null, hints: detail.hints || 0, at: serverTimestamp() });
      const ranked = { ...list, [uid]: mine };
      const rank = Object.entries(ranked).sort((a, b) => (better(a[1], b[1]) ? -1 : better(b[1], a[1]) ? 1 : 0)).findIndex(([id]) => id === uid) + 1;
      if (rank <= 3) msgs.push([label, rank]);
      else if (prev) msgs.push([label, 0]);
    } catch { /* 무시 */ }
  }
  if (!msgs.length) return;
  const top = msgs.find(m => m[1] > 0);
  box.textContent = top
    ? `🏆 새 기록! ${keyLabel(key)} ${top[0]} ${top[1]}위`
    : "👏 내 최고 기록을 새로 세웠어요";
  box.hidden = false;
  if (top) sysChat(`🏆 ${myName}님 ${keyLabel(key)} ${top[0]} ${top[1]}위! ${sm ? detail.score + "점" : fmtTime(timeMs)}`);
}

let hofScope = "all";
function pickHof(game, level) {
  fillSelect($("hof-game"), gameOpts, game || $("hof-game").value || "speed");
  fillSelect($("hof-level"), LEVEL_OPTS[$("hof-game").value], level ?? $("hof-level").value);
  renderHof();
}
function renderHof() {
  if (!$("hof-game").value) { pickHof("speed", "2"); return; }
  for (const b of document.querySelectorAll("[data-hs]")) b.classList.toggle("selected", b.dataset.hs === hofScope);
  const key = recKey($("hof-game").value, $("hof-level").value);
  const scope = hofScope === "all" ? "all" : monthKey();
  const sm = GAMES[$("hof-game").value]?.scoreGame;
  const rows = Object.entries(bestData[key]?.[scope] || {})
    .sort((a, b) => (sm ? (b[1].score ?? 0) - (a[1].score ?? 0) : a[1].timeMs - b[1].timeMs)).slice(0, 3);
  const el = $("hof-board");
  el.textContent = "";
  if (!rows.length) {
    const li = document.createElement("li");
    li.className = "empty";
    li.textContent = "아직 기록이 없어요. 첫 기록의 주인공이 되어 보세요!";
    el.appendChild(li);
    return;
  }
  rows.forEach(([id, b], k) => {
    const li = row(["🥇", "🥈", "🥉"][k], `${b.name || "손님"} · ${fmtDate(b.at)}`,
      (sm ? `${b.score ?? 0}점` : fmtTime(b.timeMs)) + (b.hints ? ` 💡${b.hints}` : ""), id === uid);
    el.appendChild(li);
  });
}
$("hof-game").addEventListener("change", () => pickHof($("hof-game").value, null));
$("hof-level").addEventListener("change", renderHof);
for (const b of document.querySelectorAll("[data-hs]")) b.addEventListener("click", () => { hofScope = b.dataset.hs; renderHof(); });

// 📈 기록 변화
let histData = {};
$("stats-btn").addEventListener("click", async () => {
  show("view-stats");
  try { histData = (await get(ref(db, `rooms/${ROOM}/history`))).val() || {}; } catch { histData = {}; }
  const people = Object.keys(histData);
  if (!people.includes(uid)) people.unshift(uid);
  fillSelect($("st-person"), people.map(id => [id, (players[id]?.name || "손님") + (id === uid ? " (나)" : "")]), uid);
  stPerson();
});
$("st-back").addEventListener("click", () => { show("view-lobby"); renderLobby(); });
$("st-person").addEventListener("change", stPerson);
$("st-game").addEventListener("change", stGame);
$("st-level").addEventListener("change", renderStats);

function myRecs() { return Object.values(histData[$("st-person").value] || {}); }
function stPerson() {
  const keys = [...new Set(myRecs().map(x => x.key))];
  const games = [...new Set(keys.map(k => k.slice(0, k.indexOf("-"))))];
  const opts = gameOpts.filter(([g]) => games.includes(g));
  fillSelect($("st-game"), opts.length ? opts : gameOpts, round?.game);
  stGame();
}
function stGame() {
  const g = $("st-game").value;
  const have = new Set(myRecs().map(x => x.key));
  const opts = (LEVEL_OPTS[g] || []).filter(([l]) => have.has(recKey(g, l)));
  fillSelect($("st-level"), opts.length ? opts : LEVEL_OPTS[g] || [], round?.game === g ? round.level : null);
  renderStats();
}

function renderStats() {
  const g = $("st-game").value;
  const sm = !!GAMES[g]?.scoreGame;
  const key = recKey(g, $("st-level").value);
  const recs = myRecs().filter(x => x.key === key).sort((a, b) => (a.at || 0) - (b.at || 0));
  const done = recs.filter(x => !x.partial);
  const val = x => (sm ? x.score ?? 0 : x.timeMs);
  const fmtV = v => (sm ? `${Math.round(v)}점` : fmtTime(v));
  const sum = $("st-summary"), chart = $("st-chart"), list = $("st-list");
  chart.textContent = ""; list.textContent = "";
  if (!recs.length) { sum.textContent = "이 게임·난이도의 기록이 아직 없어요."; return; }
  const best = done.length ? (sm ? Math.max : Math.min)(...done.map(val)) : null;
  const avg = a => a.reduce((p, x) => p + val(x), 0) / a.length;
  let trend = "";
  if (done.length >= 4) {
    const n = Math.min(3, Math.floor(done.length / 2));
    const first = avg(done.slice(0, n)), last = avg(done.slice(-n));
    const pct = Math.round(sm ? (last / Math.max(1, first) - 1) * 100 : (1 - last / first) * 100);
    const good = sm ? "높아졌어요" : "빨라졌어요", bad = sm ? "낮아졌어요" : "느려졌어요";
    trend = pct > 0 ? ` · 처음보다 ${pct}% ${good} 👍` : pct < 0 ? ` · 처음보다 ${-pct}% ${bad}` : " · 처음과 비슷해요";
  }
  sum.textContent = `${recs.length}판` + (sm ? "" : ` · 완주 ${done.length}판`) + (best != null ? ` · 최고 ${fmtV(best)}` : "") + trend;
  if (done.length >= 2) drawChart(chart, done, val, fmtV, sm);
  for (const x of recs.slice().reverse().slice(0, 20)) {
    const li = row(fmtDate(x.at), x.failed ? `😿 고양이 ${x.score ?? 0}마리` : x.partial ? `⏰ ${x.score ?? 0}점` : (val(x) === best ? "최고 기록 ⭐" : sm ? "기록" : "완주"),
      x.failed ? "세 번 틀림" : x.partial ? "시간 초과" : fmtV(val(x)) + (x.hints ? ` 💡${x.hints}` : ""), false);
    list.appendChild(li);
  }
}

// 완주 기록 시간 그래프 (아래로 내려갈수록 빠름)
function drawChart(box, recs, val = x => x.timeMs, fmtV = fmtTime, higherBetter = false) {
  const NS = "http://www.w3.org/2000/svg";
  const W = 340, H = 190, L = 52, R = 12, T = 14, B = 28;
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "기록 변화 그래프");
  const ts = recs.map(val);
  let lo = Math.min(...ts), hi = Math.max(...ts);
  if (hi - lo < 1000) { lo -= 1000; hi += 1000; }
  const pad = (hi - lo) * 0.1; lo = Math.max(0, lo - pad); hi += pad;
  const x = i => L + (recs.length === 1 ? 0 : (i * (W - L - R)) / (recs.length - 1));
  const yy = t => higherBetter ? H - B - ((t - lo) / (hi - lo)) * (H - T - B) : T + ((t - lo) / (hi - lo)) * (H - T - B);   // 좋은 기록일수록 위쪽
  const mk = (tag, attrs, text) => {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    if (text != null) e.textContent = text;
    svg.appendChild(e);
    return e;
  };
  for (const t of [lo, (lo + hi) / 2, hi]) {
    mk("line", { x1: L, x2: W - R, y1: yy(t), y2: yy(t), stroke: "#eadfce", "stroke-width": 1 });
    mk("text", { x: L - 6, y: yy(t) + 4, "text-anchor": "end", "font-size": 11, fill: "#6b6b6b" }, fmtV(t).replace(".0초", "초"));
  }
  const pts = recs.map((r, i) => `${x(i)},${yy(val(r))}`).join(" ");
  mk("polyline", { points: pts, fill: "none", stroke: "#e8743b", "stroke-width": 2.5, "stroke-linejoin": "round" });
  const best = higherBetter ? Math.max(...ts) : Math.min(...ts);
  recs.forEach((r, i) => {
    mk("circle", { cx: x(i), cy: yy(val(r)), r: val(r) === best ? 6 : 4, fill: val(r) === best ? "#2f9e5b" : "#e8743b", stroke: "#fff", "stroke-width": 1.5 });
  });
  mk("text", { x: L, y: H - 8, "font-size": 11, fill: "#6b6b6b" }, fmtDate(recs[0].at));
  mk("text", { x: W - R, y: H - 8, "text-anchor": "end", "font-size": 11, fill: "#6b6b6b" }, fmtDate(recs[recs.length - 1].at));
  mk("text", { x: W - R, y: T - 2, "text-anchor": "end", "font-size": 11, fill: "#6b6b6b" }, higherBetter ? "위로 갈수록 높은 점수 ↑" : "위로 갈수록 빠름 ↑");
  box.appendChild(svg);
}

// ---------- ⚙️ 방 설정: 게임 보이기·숨기기 ----------
function applyHidden() {
  for (const b of document.querySelectorAll(".choice")) b.hidden = !!hiddenGames[b.dataset.game];
  if (selectedGame && hiddenGames[selectedGame]) {
    selectedGame = null;
    for (const x of document.querySelectorAll(".choice")) x.classList.remove("selected");
    $("start-btn").disabled = true;
    renderLevelPanel();
  }
}
$("settings-btn").addEventListener("click", () => {
  const ul = $("set-list");
  ul.textContent = "";
  for (const [k, v] of Object.entries(GAMES)) {
    const li = document.createElement("li");
    const label = document.createElement("label");
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.dataset.game = k;
    cb.checked = !hiddenGames[k];
    const span = document.createElement("span");
    span.textContent = v.title;
    label.append(cb, span);
    li.appendChild(label);
    ul.appendChild(li);
  }
  show("view-settings");
});
$("set-back").addEventListener("click", () => { show("view-lobby"); renderLobby(); });
$("set-save").addEventListener("click", async () => {
  const hidden = {};
  for (const cb of document.querySelectorAll("#set-list input")) if (!cb.checked) hidden[cb.dataset.game] = true;
  if (Object.keys(hidden).length >= Object.keys(GAMES).length) { toast("게임을 하나 이상 남겨 주세요"); return; }
  try {
    await set(ref(db, `rooms/${ROOM}/settings/hidden`), Object.keys(hidden).length ? hidden : null);
    toast("저장했어요");
    show("view-lobby");
    renderLobby();
  } catch { toast("방장이나 관리자만 바꿀 수 있어요"); }
});

// ---------- 🃏 마이티 연습 ----------
$("mighty-btn").addEventListener("click", () => {
  show("view-mighty");
  openMightyPractice({
    view: $("view-mighty"), myName, toast,
    onDealEnd: st => saveReplay(st, "practice"),
    onExit: () => { show("view-lobby"); renderLobby(); },
    onMatchEnd: (st, me) => {
      const rank = st.players.map((_, i) => i).sort((a, b) => st.scores[b] - st.scores[a]).indexOf(me) + 1;
      sysChat(`🃏 ${myName}님 마이티 연습 ${rank}위 (${st.scores[me]}점)`);
    }
  });
});
