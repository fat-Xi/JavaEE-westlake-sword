import { VueQueryPlugin } from "@tanstack/vue-query";
import dayjs from "dayjs";
import zhCn from "dayjs/locale/zh-cn";
import { createPinia } from "pinia";
import piniaPluginPersistedstate from "pinia-plugin-persistedstate";
import { createApp } from "vue";

import App from "./App.vue";
import router from "./configs/router";
import { globalQueryClient } from "./configs/vue-query";
import "./style.css";
import "./attendee.css";
import { reveal } from "./reveal";

dayjs.locale(zhCn);

createApp(App)
  .use(router)
  .use(VueQueryPlugin, { queryClient: globalQueryClient })
  .use(createPinia().use(piniaPluginPersistedstate))
  .directive("reveal", reveal)
  .mount("#app");