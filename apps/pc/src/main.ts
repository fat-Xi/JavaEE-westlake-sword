import { createPinia } from "pinia";
import piniaPluginPersistedstate from "pinia-plugin-persistedstate";
import { createApp } from "vue";

import App from "./App.vue";
import router from "./configs/router";
import "./style.css";
import "./attendee.css";
import { reveal } from "./reveal";

createApp(App)
  .use(router)
  .use(createPinia().use(piniaPluginPersistedstate))
  .directive("reveal", reveal)
  .mount("#app");