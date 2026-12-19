import { useQuery } from "@tanstack/vue-query";
import { AUTH_QUERY_KEY } from "api/query-key";
import { useAuthStore } from "shared";
import { computed, watch } from "vue";
import type { RouteLocationRaw } from "vue-router";

import { authService } from "../api";
import { globalQueryClient } from "../configs/vue-query";

/** 会话与角色判断：/me 经 tanstack query 拉取（staleTime Infinity 只拉一次），登录态存 shared auth store。 */
export function useSession() {
  const auth = useAuthStore();

  const user = computed(() => auth.user);

  /** 启动 /me 查询（App.vue 顶层调用一次），登录后后台刷新用户数据并写 store。 */
  function setupSessionQuery() {
    const { data } = useQuery({
      queryKey: [AUTH_QUERY_KEY.ME] as const,
      queryFn: () => authService.Me(),
      enabled: () => auth.isLoggedIn,
      staleTime: Infinity,
      retry: false
    });
    watch(
      data,
      (me) => {
        if (me) auth.setUser(me);
      },
      { immediate: true }
    );
  }

  /** 确保会话已加载（路由守卫用）：命中缓存直接返回，否则拉取 /me 写 store。 */
  async function ensureSession() {
    if (auth.user) return auth.user;
    try {
      const me = await globalQueryClient.ensureQueryData({
        queryKey: [AUTH_QUERY_KEY.ME] as const,
        queryFn: () => authService.Me(),
        staleTime: Infinity,
        retry: false
      });
      auth.setUser(me);
      return me;
    } catch {
      auth.reset();
      return null;
    }
  }

  function resetSession() {
    auth.reset();
    globalQueryClient.clear();
  }

  function can(code: string) {
    const u = auth.user;
    return u?.role === "ADMIN" || (u?.perms.includes(code) ?? false);
  }

  return { user, ensureSession, resetSession, can, setupSessionQuery };
}

/** 各角色登录后的首页；未审核用户一律回个人主页。 */
export function homeRoute(): RouteLocationRaw {
  const u = useAuthStore().user;
  if (!u) return { name: "login" };
  if (u.role === "ADMIN") return { name: "admin" };
  if (u.role === "EXHIBITOR") {
    return u.status === "APPROVED" ? { name: "exhibit" } : { name: "exhibit-profile" };
  }
  if (u.role === "STAFF") return { name: "checkin" };
  return u.status === "APPROVED" ? { name: "events" } : { name: "mine" };
}