// โมดูลที่เปิดใช้อยู่ตอนนี้ (เปลี่ยนทันทีเมื่อผู้ดูแลระบบเปิด/ปิด)
import { allows, usableModes } from "./moduleList";
import { state } from "./state";

/** ใช้ใน template/computed ได้โดยตรง */
export const moduleOn = (need) => allows(state.publicSettings.modules, need);
/** รูปแบบเช็กอินของกิจกรรมที่ใช้ได้จริง */
export const modesOf = (a) => usableModes(a?.modes, state.publicSettings.modules);
