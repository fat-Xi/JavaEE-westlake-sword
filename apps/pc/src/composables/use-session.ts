import { computed, ref } from "vue";
import type { RouteLocationRaw } from "vue-router";
import { useAuthStore } from "shared";

import { api } from "../api";

/** 会话仅拉取一次；登出或会话过期后 ready 保持 true，避免重复请求。 */
let ready = false;

/** 论坛目标定位（showForum 写入，/topic 路由 props 消费）。 */
export const forumTarget = ref<{
  postId?: number | null;
  commentId?: number | null;
  editId?: number | null;
}>({});

/** 会话与角色判断，替代 App.vue 内的 user ref 与 refresh/reset/can。 */
export function useSession() {
  const auth = useAuthStore();

  const user = computed(() => auth.user);

  async function refresh() {
    auth.setUser(await api("/me"));
  }

  async function ensureSession() {
    if (!ready) {
      try {
        await refresh();
      } catch {
        auth.reset();
      } finally {
        ready = true;
      }
    }
    return auth.user;
  }

  function resetSession() {
    auth.reset();
    ready = true;
  }

  function can(code: string) {
    const u = auth.user;
    return u?.role === "ADMIN" || (u?.perms.includes(code) ?? false);
  }

  return { user, refresh, ensureSession, resetSession, can };
}

/** 各角色登录后的首页；未审核用户一律回个人主页。 */
export function homeRoute(): RouteLocationRaw {
  const u = useAuthStore().user;
  if (!u) return { name: "login" };
  if (u.role === "ADMIN") return { name: "admin" };
  if (u.role === "EXHIBITOR") {
    return u.status === "APPROVED" ? { name: "exhibit" } : { name: "mine" };
  }
  if (u.role === "STAFF") return { name: "checkin" };
  return u.status === "APPROVED" ? { name: "events" } : { name: "mine" };
}