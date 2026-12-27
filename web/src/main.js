import { createApp } from "vue";
import "@fontsource/sarabun/400.css";
import "@fontsource/sarabun/600.css";
import "@fontsource/sarabun/700.css";
import "@fontsource/noto-sans-thai/400.css";
import "./styles.css";
import App from "./App.vue";
import { router } from "./router";
import { initAuth } from "./lib/state";
import { initUpdates, recoverMissingChunk } from "./lib/updates";
import { toast } from "./lib/toast";

initAuth();
const app = createApp(App).use(router);

// ข้อผิดพลาดที่ไม่คาดคิดในหน้าจอ: แจ้งผู้ใช้แทนการค้างเงียบ ๆ
app.config.errorHandler = (e) => {
  console.error(e);
  toast("เกิดข้อผิดพลาดในหน้านี้ กรุณาลองใหม่ หรือปิดแล้วเปิดแอปอีกครั้ง", "bad", 6000);
};
router.onError(async (e, to) => {
  console.error(e);
  if (/dynamically imported module|Importing a module script|Unable to preload|error loading/i.test(String(e?.message))) {
    if (await recoverMissingChunk(router.resolve(to.fullPath).href)) return;
    toast(navigator.onLine ? "เปิดหน้านี้ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง" : "หน้านี้ต้องใช้อินเทอร์เน็ตในการเปิดครั้งแรก", "bad", 6000);
  }
});

app.mount("#app");
initUpdates(router);
