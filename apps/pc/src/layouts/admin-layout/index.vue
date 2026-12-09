<script setup lang="ts">
import { computed } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useMutation, useQuery } from "@tanstack/vue-query";
import { ADMIN_QUERY_KEY } from "api/query-key";

import { adminService, authService } from "../../api";
import { REFRESH_INTERVAL } from "../../constants/refresh-interval";
import { useSession } from "../../composables/use-session";
import { normalizeAdminData, pendingCount } from "../../pages/admin/utils";
import "../../pages/admin/base.css";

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

const { mutate: logout } = useMutation({
  mutationFn: () => authService.Logout(),
  onSuccess: () => {
    resetSession();
    router.replace({ name: "login" });
  },
  onError: (error: any) =>
    ElMessage.error(error instanceof Error ? error.message : String(error)),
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
  ["live", "启动直播"],
  ["forum", "广场管理"],
  ["logs", "日志管理"],
  ["stats", "运营看板"],
] as const;

const page = computed(() => String(route.name || "").replace(/^admin-/, ""));

function go(key: string) {
  if (key === "forum") {
    router.push({ name: "topic-admin" });
    return;
  }
  router.push({ name: "admin-" + key });
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function signOut() {
  logout();
}
</script>

<template>
  <div class="admin">
    <header>
      <a class="brand" href="#" @click.prevent="go('accounts')">
        <img src="/logo.png" alt="会享" />会享 <small>管理工作台</small>
      </a>
      <button class="logout" @click="signOut">退出</button>
    </header>

    <nav class="nav">
      <button
        v-for="[k, n] in modules"
        :key="k"
        :class="{ active: page === k }"
        @click="go(k)"
      >
        {{ n }}
        <span v-if="pendingCount(data, k)" class="count">
          {{ pendingCount(data, k) > 99 ? "99+" : pendingCount(data, k) }}
        </span>
      </button>
    </nav>

    <main>
      <router-view />
    </main>
  </div>
</template>