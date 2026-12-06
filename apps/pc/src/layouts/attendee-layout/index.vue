<script setup>
import { computed } from "vue";
import { useRoute } from "vue-router";

import { roles } from "../../api";
import NotificationBell from "../../components/NotificationBell.vue";
import { useAppContext } from "../../composables/use-app-context";

const { user, nav, page, search, message, busy, can, logout, home, showForum } =
  useAppContext();
const route = useRoute();

const frameClass = computed(() => [
  ["USER", "STAFF", "EXHIBITOR"].includes(user.value?.role)
    ? "attendee-app"
    : "auth-app",
  { "staff-app": user.value?.role === "STAFF" },
  { "profile-view": page.value === "mine" },
]);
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
          @click="key === 'topic' ? showForum() : (page = key)"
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
        @input="page = 'events'"
      />
      <div v-if="user" class="account">
        <NotificationBell
          v-if="user.role === 'USER' || user.role === 'EXHIBITOR'"
        />
        <button
          v-if="user.role !== 'STAFF'"
          class="account-link"
          @click="page = 'mine'"
        >
          <img
            class="avatar"
            :src="user.avatar || '/avatar.svg'"
            alt="个人头像"
          />{{ user.nick
          }}{{ user.role === "USER" ? "" : " · " + roles[user.role] }}</button
        ><button :disabled="busy" @click="logout">退出</button>
      </div>
      <span v-else class="muted">连接会议，让协作更简单</span>
    </header>
    <main>
      <div v-if="message" class="notice" role="status">
        {{ message }}<button @click="message = ''">关闭</button>
      </div>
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