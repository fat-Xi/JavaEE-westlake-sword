<script setup lang="ts">
import { computed } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useMutation, useQuery } from "@tanstack/vue-query";
import { ADMIN_QUERY_KEY } from "api/query-key";

import { adminService, api, authService } from "../../api";
import { REFRESH_INTERVAL } from "../../constants/refresh-interval";
import { useSession } from "../../composables/use-session";
import { normalizeAdminData, pendingCount } from "../../pages/admin/utils";

import styles from "./index.module.scss";

const route = useRoute();
const router = useRouter();
const { resetSession } = useSession();
const { data: deskData } = useQuery({
  queryKey: [ADMIN_QUERY_KEY.DESK],
  queryFn: async () => {
    const [desk, analytics] = await Promise.all([adminService.Desk(), adminService.Analytics()]);
    return { desk, analytics };
  },
  staleTime: REFRESH_INTERVAL,
  refetchInterval: REFRESH_INTERVAL,
});
const data = computed(() => normalizeAdminData(deskData.value));

const { data: queueCounts } = useQuery({
  queryKey: ["admin-approval-pending-counts"],
  queryFn: async () => await api("/admin/ai-approvals/pending-counts") as Record<string, number>,
  refetchInterval: REFRESH_INTERVAL,
});

function badge(key: string) {
  return queueCounts.value?.[key] ?? pendingCount(data.value, key);
}

const { mutate: logout } = useMutation({
  mutationFn: () => authService.Logout(),
  onSuccess: () => {
    resetSession();
    router.replace({ name: "login" });
  },
  onError: (error: Error) => ElMessage.error(error.message),
});

const modules = [
  ["accounts", "账户管理"],
  ["joins", "报名审批"],
  ["meetings", "会议审批"],
  ["qa", "问答审批"],
  ["polls", "投票审批"],
  ["comments", "评论管理"],
  ["reports", "评论举报"],
  ["wall", "签名墙审批"],
  ["check", "发布签到"],
  ["live", "直播审查"],
  ["venues", "场馆库"],
  ["forum", "广场管理"],
  ["logs", "日志管理"],
  ["ai-approvals", "AI 初审"],
  ["stats", "运营看板"],
] as const;

const page = computed(() => {
  const name = String(route.name || "").replace(/^admin-/, "");
  // 广场管理（admin-topic/admin-topic-post）归属「广场管理」，
  // 馆内地图（admin-venues-map）归属「场馆库」——都是同域下的独立路由页。
  if (name.startsWith("topic")) return "forum";
  if (name.startsWith("venues")) return "venues";
  return name;
});

function go(key: string) {
  if (key === "forum") {
    router.push({ name: "admin-topic" });
    return;
  }
  router.push({ name: "admin-" + key });
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function signOut() {
  logout();
}

function onSelect(key: string) {
  go(key);
}
</script>

<template>
  <div :class="styles.app">
    <header :class="styles.header">
      <a :class="styles.brand" href="#" @click.prevent="go('accounts')">
        <img src="/logo.png" alt="会享" />会享 <small>管理工作台</small>
      </a>
      <el-button @click="signOut">退出</el-button>
    </header>

    <el-menu :class="styles.nav" mode="horizontal" :default-active="page" :ellipsis="false" @select="onSelect">
      <el-menu-item v-for="[k, n] in modules" :key="k" :index="k">
        <el-badge :value="badge(k)" :max="99" :hidden="!badge(k)">
          {{ n }}
        </el-badge>
      </el-menu-item>
    </el-menu>

    <main :class="styles.main">
      <router-view />
    </main>
  </div>
</template>