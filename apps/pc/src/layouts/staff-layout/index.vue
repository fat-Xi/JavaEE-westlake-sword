<script setup lang="ts">
import { computed } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useMutation } from "@tanstack/vue-query";

import { authService } from "../../api";
import { homeRoute, useSession } from "../../composables/use-session";

import styles from "./index.module.scss";

const { user, can, resetSession } = useSession();
const route = useRoute();
const router = useRouter();

function home() {
  router.push(homeRoute());
}

// 工作人员导航固定两项，不再按角色派生。
const nav: [string, string][] = [
  ["checkin", "签到工作台"],
  ["meetings", "会议执行信息"],
];

const { mutate: logout, isPending: isLoggingOut } = useMutation({
  mutationFn: () => authService.Logout(),
  onSuccess: () => {
    resetSession();
    router.replace({ name: "login" });
  },
  onError: (error: Error) => ElMessage.error(error.message),
});

const page = computed(() => String(route.name ?? ""));

function go(key: string) {
  router.push({ name: key });
}
</script>

<template>
  <div :class="styles.app">
    <header :class="styles.header">
      <a :class="styles.brand" href="#" @click.prevent="home">
        <img src="/logo.png" alt="会享 Logo" />会享
        <small>工作人员</small>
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

      <div v-if="user" :class="styles.account">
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
      <p
        v-if="user && user.status !== 'APPROVED'"
        :class="styles.empty"
      >
        工作人员权限尚未开通，请联系管理员。
      </p>
      <template v-else-if="route.name === 'checkin' && !can('checkin')">
        <p :class="styles.empty">管理员尚未授权签到核销，请联系管理员。</p>
      </template>
      <router-view v-else />
    </main>
  </div>
</template>