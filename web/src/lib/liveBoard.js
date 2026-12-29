// คะแนนห้องแบบเรียลไทม์: รวมคะแนนที่สรุปแล้ว (Firestore) กับยอดสดของกิจกรรมที่กำลังจัด (Realtime Database)
import { computed, effectScope, onScopeDispose, ref, shallowRef, watch } from "vue";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "../firebase";
import { roomBoard } from "./contest";
import { state } from "./state";
import { serverNow } from "./time";

const REDRAW_MS = 600; // เช็กอินพร้อมกันหลายคน: รวมแล้ววาดใหม่ครั้งเดียว
const KEEP_MS = 60_000; // เปลี่ยนหน้าไปมาไม่ต้องเชื่อมต่อใหม่
/** ตัวรับข้อมูล 1 ชุดต่อผู้ใช้และภาคเรียน ใช้ร่วมกันทุกการ์ดบนหน้า */
const feeds = new Map();

function openFeed(semesterId) {
  const scope = effectScope(true);
  return scope.run(() => {
    const base = shallowRef(undefined); // undefined = กำลังโหลด · null = ยังไม่มีคะแนน
    const live = shallowRef(null);
    const now = ref(serverNow());
    const offs = [onSnapshot(doc(db, `awardScores/${semesterId}_rooms`), (s) => (base.value = s.data() ?? null), () => (base.value = null))];
    let closed = false;
    let timer = null;
    Promise.all([import("./rtdb"), import("firebase/database")])
      .then(([{ rtdb }, { onValue, ref: node }]) => {
        if (closed) return;
        let latest = null;
        const draw = () => {
          timer = null;
          live.value = latest;
          now.value = serverNow();
        };
        // อ่านไม่ได้ (ระบบหลังบ้านรุ่นก่อน) = แสดงเฉพาะคะแนนที่สรุปแล้ว
        offs.push(onValue(node(rtdb, `roomLive/${semesterId}`), (s) => {
          latest = s.val();
          if (live.value === null) draw();
          else timer ??= setTimeout(draw, REDRAW_MS);
        }, () => undefined));
      })
      .catch(() => undefined);
    const tick = setInterval(() => (now.value = serverNow()), 10_000);
    return {
      users: 0,
      base,
      board: computed(() => (base.value === undefined ? null : roomBoard(base.value, live.value, now.value))),
      close() {
        closed = true;
        clearInterval(tick);
        clearTimeout(timer);
        offs.forEach((f) => f());
        scope.stop();
      },
    };
  });
}

function use(key, semesterId) {
  const f = feeds.get(key) ?? feeds.set(key, openFeed(semesterId)).get(key);
  clearTimeout(f.idle);
  f.users++;
  return f;
}
function release(key) {
  const f = feeds.get(key);
  if (!f || --f.users > 0) return;
  f.idle = setTimeout(() => {
    feeds.delete(key);
    f.close();
  }, KEEP_MS);
}

/**
 * semesterId: ฟังก์ชันที่คืนรหัสภาคเรียน (ว่าง = ยังไม่รู้)
 * → board { rows, running, rules } หรือ null ระหว่างโหลด · base = เอกสารคะแนนที่สรุปแล้ว
 */
export function useRoomBoard(semesterId) {
  const feed = shallowRef(null);
  let key = "";
  const leave = () => {
    if (key) release(key);
    key = "";
    feed.value = null;
  };
  watch(
    () => [semesterId(), state.user?.uid],
    ([id, uid]) => {
      leave();
      if (!id || !uid) return;
      key = `${uid}|${id}`;
      feed.value = use(key, id);
    },
    { immediate: true },
  );
  onScopeDispose(leave);
  return { board: computed(() => feed.value?.board.value ?? null), base: computed(() => feed.value?.base.value ?? null) };
}
