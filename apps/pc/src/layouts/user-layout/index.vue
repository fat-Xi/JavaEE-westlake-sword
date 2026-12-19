<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useMutation } from "@tanstack/vue-query";

import { authService } from "../../api";
import NotificationBell from "../../components/NotificationBell.vue";
import { homeRoute, useSession } from "../../composables/use-session";

import styles from "./index.module.scss";

const { user, resetSession } = useSession();
const route = useRoute();
const router = useRouter();

function home() {
  router.push(homeRoute());
}

// 参会者导航固定三项，不再按角色派生。
const nav: [string, string][] = [
  ["events", "发现活动"],
  ["topic", "热点广场"],
  ["ai", "AI 助手"],
];

const { mutate: logout, isPending: isLoggingOut } = useMutation({
  mutationFn: () => authService.Logout(),
  onSuccess: () => {
    resetSession();
    router.replace({ name: "login" });
  },
  onError: (error: Error) => ElMessage.error(error.message),
});

const page = computed(() => {
  const name = String(route.name ?? "");
  // 详情页等子路由归属到父级菜单项，保持顶部导航高亮
  const menuAlias: Record<string, string> = {
    "event-detail": "events",
    "topic-post": "topic",
  };
  return menuAlias[name] ?? name;
});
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
  router.push({ name: key });
}
</script>

<template>
  <div :class="[styles.app, page === 'mine' ? styles.profileView : '']">
    <header :class="styles.header">
      <a :class="styles.brand" href="#" @click.prevent="home">
        <img src="/logo.png" alt="会享 Logo" />会享
        <small>西湖论剑</small>
      </a>

      <el-menu
        v-if="user"
        :class="styles.nav"
        mode="horizontal"
        :default-active="page"
        :ellipsis="false"
        @select="go"
      >
        <el-menu-item v-for="[key, label] in nav" :key="key" :index="key">
          {{ label }}
        </el-menu-item>
      </el-menu>

      <el-input
        v-if="user?.status === 'APPROVED'"
        v-model="search"
        :class="styles.search"
        placeholder="搜索会议、地点或关键词"
        aria-label="搜索活动"
        @input="onSearch"
      />

      <div v-if="user" :class="styles.account">
        <NotificationBell />
        <el-button
          :class="styles.accountLink"
          text
          @click="router.push({ name: 'mine' })"
        >
          <el-avatar
            :class="styles.avatar"
            :size="32"
            :src="user.avatar || '/avatar.svg'"
            >{{ user.nick.slice(0, 1) }}</el-avatar
          >
          {{ user.nick }}
        </el-button>
        <el-button
          :class="styles.logout"
          :disabled="isLoggingOut"
          @click="logout()"
          >退出</el-button
        >
      </div>
      <span v-else :class="styles.muted">连接会议，让协作更简单</span>
    </header>
    <main :class="styles.main">
      <router-view
        :key="route.meta.recreateComponentByPath ? route.fullPath : undefined"
      />
    </main>
  </div>
</template>