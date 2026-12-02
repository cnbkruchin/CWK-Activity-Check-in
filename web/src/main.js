import { createApp } from "vue";
import "@fontsource/sarabun/400.css";
import "@fontsource/sarabun/600.css";
import "@fontsource/sarabun/700.css";
import "@fontsource/noto-sans-thai/400.css";
import "./styles.css";
import App from "./App.vue";
import { router } from "./router";
import { initAuth } from "./lib/state";
import { initUpdates } from "./lib/updates";

initAuth();
createApp(App).use(router).mount("#app");
initUpdates();
