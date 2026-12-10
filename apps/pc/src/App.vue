<script setup lang="ts">
import { useMutation } from "@tanstack/vue-query";
import zhCn from "element-plus/es/locale/lang/zh-cn";
import { watch, onMounted, onBeforeUnmount } from "vue";
import { useRouter } from "vue-router";

import { adminService } from "./api";
import { useSession } from "./composables/use-session";

const { user, resetSession, setupSessionQuery } = useSession();
setupSessionQuery();

const router = useRouter();

// 页面切换回顶部；聊天发送仅滚动聊天区，不滚动整页。
watch(
  () => router.currentRoute.value.fullPath,
  () => window.scrollTo({ top: 0, behavior: "instant" }),
);

// 访问埋点：ADMIN / EXHIBITOR 全屏工作台不上报。
const { mutate: trackVisit } = useMutation({
  mutationFn: (page: string) => adminService.Visit({ page }),
  onError: () => {},
});
watch(
  () => [user.value?.id, router.currentRoute.value.fullPath],
  () => {
    const u = user.value;
    if (!u || ["ADMIN", "EXHIBITOR"].includes(u.role)) return;
    const name = router.currentRoute.value.name;
    const page = name === "event-detail" ? "detail" : String(name ?? "");
    if (page) trackVisit(page);
  },
  { immediate: true },
);

function onSessionEnded() {
  resetSession();
  router.replace({ name: "login" });
}

onMounted(() => {
  window.addEventListener("session-ended", onSessionEnded);
});
onBeforeUnmount(() => {
  window.removeEventListener("session-ended", onSessionEnded);
});
</script>

<template>
  <el-config-provider :locale="zhCn">
    <router-view />
  </el-config-provider>
</template>