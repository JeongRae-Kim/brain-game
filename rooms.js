// 🚪 방 등록부 — 열 수 있는 방을 코드가 아니라 Firebase의 roomList/{방}에서 관리
// - 누구나 "이 방이 있는지" 하나씩 확인할 수 있고, 목록 보기·만들기·닫기는 관리자만 (database.rules.json)
// - 방을 닫아도 그 방의 기록·기보는 지워지지 않고 입장만 막힘
import { inviteUrl } from "./kakao-share.js";

export const ROOM_RE = /^[a-z0-9-]{2,20}$/;
export const normRoom = s => String(s || "").trim().toLowerCase();

// 새 보안 규칙을 게시하기 전(roomList를 읽을 권한이 없을 때)에만 쓰는 예전 목록
const FALLBACK_ROOMS = ["family", "lee", "ryu", "park", "taean-plant"];

// 방이 등록부에 있는지 확인. 읽기 권한 자체가 없으면(새 규칙 게시 전) 예전 목록으로 판단
export async function roomExists({ db, ref, get }, room) {
  if (!ROOM_RE.test(room)) return false;
  try { return (await get(ref(db, `roomList/${room}`))).exists(); }
  catch { return FALLBACK_ROOMS.includes(room); }
}

// 관리 화면의 "방 관리" 카드
// deps: { db, ref, get, set, serverTimestamp, uid(), ROOM, toast, box }
export function setupRoomAdmin(deps) {
  const { db, ref, get, set, serverTimestamp, toast, box } = deps;
  const list = box.querySelector(".room-list");
  const input = box.querySelector(".room-new");
  const info = box.querySelector(".room-info");

  async function load() {
    list.textContent = "";
    let rooms = {};
    try { rooms = (await get(ref(db, "roomList"))).val() || {}; }
    catch { info.textContent = "방 목록을 읽지 못했어요. 새 보안 규칙이 게시됐는지 확인해 주세요"; return; }
    const names = Object.keys(rooms).sort();
    info.textContent = `열린 방 ${names.length}개 · 지금 방: ${deps.ROOM}`;
    for (const name of names) list.appendChild(row(name));
  }

  function row(name) {
    const li = document.createElement("li");
    li.className = "room-item";
    li.style.marginTop = "10px";
    const label = document.createElement("div");
    label.style.fontWeight = "700";
    label.textContent = name + (name === deps.ROOM ? " (지금 방)" : "");
    const copy = document.createElement("button");
    copy.className = "btn";
    copy.textContent = "🔗 링크 복사";
    copy.addEventListener("click", async () => {
      const url = inviteUrl(name);
      try { await navigator.clipboard.writeText(url); toast("방 링크를 복사했어요"); }
      catch { toast(url); }
    });
    const btns = document.createElement("div");
    btns.className = "row";
    btns.append(copy);
    li.append(label, btns);
    if (name !== deps.ROOM) {
      const close = document.createElement("button");
      close.className = "btn";
      close.textContent = "닫기";
      let armed = null;
      close.addEventListener("click", async () => {
        if (!armed) {   // 두 번 눌러야 닫힘
          close.textContent = "정말 닫을까요?";
          armed = setTimeout(() => { armed = null; close.textContent = "닫기"; }, 3000);
          return;
        }
        clearTimeout(armed); armed = null;
        try { await set(ref(db, `roomList/${name}`), null); toast(`${name} 방을 닫았어요 (기록은 남아 있어요)`); load(); }
        catch { toast("닫지 못했어요. 관리 코드를 다시 입력해 주세요"); }
      });
      btns.append(close);
    }
    return li;
  }

  box.querySelector(".room-add").addEventListener("click", async () => {
    const name = normRoom(input.value);
    if (!ROOM_RE.test(name)) { toast("영문 소문자·숫자·- 로 2~20자로 적어 주세요"); return; }
    try {
      if ((await get(ref(db, `roomList/${name}`))).exists()) { toast("이미 있는 방이에요"); return; }
      await set(ref(db, `roomList/${name}`), { by: deps.uid(), at: serverTimestamp() });
      input.value = "";
      toast(`${name} 방을 만들었어요`);
      load();
    } catch { toast("만들지 못했어요. 관리 코드를 다시 입력해 주세요"); }
  });

  return { open() { box.hidden = false; load(); } };
}
