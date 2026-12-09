<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useMutation } from "@tanstack/vue-query";

import { authService, roles } from "../../api";
import NotificationBell from "../../components/NotificationBell.vue";
import { homeRoute, useSession } from "../../composables/use-session";

const { user, can, resetSession } = useSession();
const route = useRoute();
const router = useRouter();

function home() {
  router.push(homeRoute());
}

function showForum(
  postId: number | null = null,
  commentId: number | null = null,
  editId: number | null = null,
) {
  const query: Record<string, string> = {};
  if (postId != null) query.postId = String(postId);
  if (commentId != null) query.commentId = String(commentId);
  if (editId != null) query.editId = String(editId);
  router.push({ name: "topic", query });
}

const { mutate: logout, isPending: isLoggingOut } = useMutation({
  mutationFn: () => authService.Logout(),
  onSuccess: () => {
    resetSession();
    router.replace({ name: "login" });
  },
  onError: (error: any) =>
    ElMessage.error(error instanceof Error ? error.message : String(error)),
});

// 参会者导航：按角色与审核状态派生。
const menus: Record<string, [string, string][]> = {
  ADMIN: [["admin", "管理中心"]],
  EXHIBITOR: [
    ["exhibit", "展商工作台"],
    ["topic", "热点广场"],
  ],
  STAFF: [
    ["checkin", "签到工作台"],
    ["meetings", "会议执行信息"],
  ],
  USER: [
    ["events", "发现活动"],
    ["topic", "热点广场"],
    ["ai", "AI 助手"],
  ],
};
const nav = computed<[string, string][]>(() => {
  const u = user.value;
  if (!u) return [];
  const items: [string, string][] = [];
  if (u.status === "APPROVED") items.push(...(menus[u.role] ?? []));
  if (u.role !== "USER" && u.role !== "STAFF") {
    items.push(["mine", "个人主页"]);
  }
  return items;
});

const page = computed(() => String(route.name ?? ""));
const frameClass = computed(() => [
  !!user.value && ["USER", "STAFF", "EXHIBITOR"].includes(user.value.role)
    ? "attendee-app"
    : "auth-app",
  { "staff-app": user.value?.role === "STAFF" },
  { "profile-view": page.value === "mine" },
]);

// 全局搜索框：输入即导航到 events 页，搜索词真相由 events 页的 useStoredUrlQuery 维护。
const search = ref("");
watch(
  () => route.query.q,
  (q) => {
    const next = typeof q === "string" ? q : "";
    if (search.value !== next) search.value = next;
  },
  { immediate: true },
);
function onSearch() {
  const q = search.value.trim();
  const target = { name: "events", query: q ? { q } : {} };
  if (route.name === "events") router.replace(target);
  else router.push(target);
}

function go(key: string) {
  if (key === "topic") showForum();
  else router.push({ name: key });
}

</script>

<template>
  <div :class="frameClass">
    <header>
      <button class="brand" @click="home">
        <img class="brand-logo" src="/logo.png" alt="会享 Logo" />会享
        <small>西湖论剑</small>
      </button>
      <nav v-if="user">
        <button
          v-for="[key, label] in nav"
          :key="key"
          :class="{ active: page === key }"
          @click="go(key)"
        >
          {{ label }}
        </button>
      </nav>
      <input
        v-if="user?.role === 'USER' && user.status === 'APPROVED'"
        v-model="search"
        class="header-search"
        placeholder="搜索会议、地点或关键词"
        aria-label="搜索活动"
        @input="onSearch"
      />
      <div v-if="user" class="account">
        <NotificationBell
          v-if="user.role === 'USER' || user.role === 'EXHIBITOR'"
        />
        <button
          v-if="user.role !== 'STAFF'"
          class="account-link"
          @click="router.push({ name: 'mine' })"
        >
          <img
            class="avatar"
            :src="user.avatar || '/avatar.svg'"
            alt="个人头像"
          />{{ user.nick
          }}{{ user.role === "USER" ? "" : " · " + roles[user.role as keyof typeof roles] }}</button
        ><button :disabled="isLoggingOut" @click="logout()">退出</button>
      </div>
      <span v-else class="muted">连接会议，让协作更简单</span>
    </header>
    <main>
      <p
        v-if="user && user.role === 'STAFF' && user.status !== 'APPROVED'"
        class="empty"
      >
        工作人员权限尚未开通，请联系管理员。
      </p>
      <template v-else-if="route.name === 'checkin' && !can('checkin')">
        <p class="empty">管理员尚未授权签到核销，请联系管理员。</p>
      </template>
      <router-view
        v-else
        :key="route.meta.recreateComponentByPath ? route.fullPath : undefined"
      />
    </main>
  </div>
</template>