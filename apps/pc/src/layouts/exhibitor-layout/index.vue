<script setup lang="ts">
import { computed } from "vue";
import { useMutation, useQuery } from "@tanstack/vue-query";
import { useRoute, useRouter } from "vue-router";
import { AUTH_QUERY_KEY } from "api/query-key";

import { authService } from "../../api";
import { useSession } from "../../composables/use-session";
import { blankMeeting, useEditorDraft } from "../../pages/exhibitor/composables/use-editor-draft";
import { profileDisplay } from "../../pages/exhibitor/utils";

import styles from "./index.module.scss";

const router = useRouter();
const route = useRoute();
const { resetSession } = useSession();
const { editor } = useEditorDraft();

function showForum() {
  router.push({ name: "exhibit-forum" });
}

const { mutate: logout } = useMutation({
  mutationFn: () => authService.Logout(),
  onSuccess: () => {
    resetSession();
    router.replace({ name: "login" });
  },
  onError: (error: Error) => ElMessage.error(error.message),
});

// 当前子页面由路由派生：home / editor / detail / interaction / ai。
const page = computed(() => {
  const name = String(route.name || "");
  return name.startsWith("exhibit-") ? name.slice("exhibit-".length) : "home";
});

// 当前激活的导航项：detail/interaction 归属「我发布的会议」，editor/ai/forum 各自独立。
const activeIndex = computed(() => {
  if (page.value === "editor") return "editor";
  if (page.value === "ai") return "ai";
  if (page.value === "forum" || page.value === "forum-post") return "forum";
  if (["home", "detail", "interaction"].includes(page.value)) return "home";
  return "";
});

function onSelect(key: string) {
  if (key === "forum") return showForum();
  if (key === "editor") return newMeeting();
  router.push({ name: "exhibit-" + key });
}

const { data: profileData } = useQuery({
  queryKey: [AUTH_QUERY_KEY.PROFILE] as const,
  queryFn: () => authService.QueryProfile(),
  staleTime: Infinity,
});
const profile = computed(() => profileDisplay(profileData.value));

function newMeeting() {
  editor.value = blankMeeting();
  router.push({ name: "exhibit-editor" });
}
function signOut() {
  logout();
}
</script>

<template>
  <div :class="styles.app">
    <header :class="styles.header">
      <a :class="styles.brand" href="#" @click.prevent="router.push({ name: 'exhibit-home' })">
        <img src="/logo.png" alt="会享" />会享<span>展商工作台</span>
      </a>

      <el-menu :class="styles.nav" mode="horizontal" :default-active="activeIndex" :ellipsis="false" @select="onSelect">
        <el-menu-item index="home">我发布的会议</el-menu-item>
        <el-menu-item index="editor">发布新的会议</el-menu-item>
        <el-menu-item index="ai">AI 助手</el-menu-item>
        <el-menu-item index="forum">热点广场</el-menu-item>
      </el-menu>

      <div :class="styles.accountGroup">
        <el-button :class="styles.account" text @click="router.push({ name: 'exhibit-profile' })">
          <el-avatar :class="styles.avatar" :size="32" :src="profile.avatar">{{ profile.realName.slice(0, 1) }}</el-avatar>
          {{ profile.nick }}
        </el-button>
        <el-button :class="styles.logout" @click="signOut()">退出</el-button>
      </div>
    </header>

    <main :class="styles.main"><router-view /></main>
  </div>
</template>