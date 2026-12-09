<script setup lang="ts">
import { computed } from "vue";
import { useMutation, useQuery } from "@tanstack/vue-query";
import { useRoute, useRouter } from "vue-router";
import { AUTH_QUERY_KEY } from "api/query-key";

import { authService } from "../../api";
import { useSession } from "../../composables/use-session";
import { blankMeeting, useEditorDraft } from "../../pages/exhibitor/composables/use-editor-draft";
import { profileDisplay } from "../../pages/exhibitor/utils";
import "../../pages/exhibitor/base.css";

const router = useRouter();
const route = useRoute();
const { resetSession } = useSession();
const { editor } = useEditorDraft();

function showForum() {
  router.push({ name: "topic" });
}

const { mutate: logout } = useMutation({
  mutationFn: () => authService.Logout(),
  onSuccess: () => {
    resetSession();
    router.replace({ name: "login" });
  },
  onError: (error: any) =>
    ElMessage.error(error instanceof Error ? error.message : String(error)),
});

// 当前子页面由路由派生：home / editor / detail / interaction / ai。
const page = computed(() => {
  const name = String(route.name || "");
  return name.startsWith("exhibit-") ? name.slice("exhibit-".length) : "home";
});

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
  <div class="exhibitor-app">
    <header>
      <a class="brand" href="#" @click.prevent="router.push({ name: 'exhibit-home' })"><img src="/logo.png" alt="会享" />会享<span>展商工作台</span></a>
      <nav>
        <button :class="{ active: ['home', 'detail', 'interaction'].includes(page) }" @click="router.push({ name: 'exhibit-home' })">我发布的会议</button>
        <button :class="{ active: page === 'editor' }" @click="newMeeting()">发布新的会议</button>
        <button :class="{ active: page === 'ai' }" @click="router.push({ name: 'exhibit-ai' })">AI 助手</button>
        <button @click="showForum()">热点广场</button>
      </nav>
      <div class="account-group">
        <button class="account" @click="router.push({ name: 'mine' })">
          <span class="avatar">
            <img v-if="profile.avatar" :src="profile.avatar" alt="头像" />
            <template v-else>{{ profile.realName.slice(0, 1) }}</template>
          </span>
          <span>{{ profile.nick }}</span>
        </button>
        <button class="logout" @click="signOut()">退出</button>
      </div>
    </header>

    <main><router-view /></main>
  </div>
</template>