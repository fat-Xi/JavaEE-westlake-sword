<script setup>
import zhCn from "element-plus/es/locale/lang/zh-cn";
import { watch, provide, onMounted, onBeforeUnmount } from "vue";
import { useRouter } from "vue-router";

import { api } from "./api";
import { useAppContext } from "./composables/use-app-context";

const app = useAppContext();
provide("app", app);

const router = useRouter();

// 页面切换回顶部；聊天发送仅滚动聊天区，不滚动整页。
watch(
  () => router.currentRoute.value.fullPath,
  () => window.scrollTo({ top: 0, behavior: "instant" }),
);

// 深链接 ?event=/:id&tab=…&talk=… 的详情页标签定位。
watch(
  () => router.currentRoute.value.query,
  (query) => {
    if (typeof query.tab === "string") app.detailTab.value = query.tab;
    else if (query.talk !== undefined && query.talk !== null)
      app.detailTab.value = "talks";
  },
  { immediate: true },
);

// 访问埋点：ADMIN / EXHIBITOR 全屏工作台不上报。
watch(
  () => [app.user.value?.id, router.currentRoute.value.fullPath],
  () => {
    const u = app.user.value;
    if (!u || ["ADMIN", "EXHIBITOR"].includes(u.role)) return;
    const name = router.currentRoute.value.name;
    const page = name === "event-detail" ? "detail" : String(name ?? "");
    if (page) api("/visits", "POST", { page }).catch(() => {});
  },
  { immediate: true },
);

function onSessionEnded() {
  app.resetSession();
  router.replace({ name: "login" });
}

onMounted(() => {
  window.addEventListener("session-ended", onSessionEnded);
  window.addEventListener("message", app.forumMessage);
});
onBeforeUnmount(() => {
  window.removeEventListener("session-ended", onSessionEnded);
  window.removeEventListener("message", app.forumMessage);
});
</script>

<template>
  <el-config-provider :locale="zhCn">
    <router-view />
  </el-config-provider>
</template>