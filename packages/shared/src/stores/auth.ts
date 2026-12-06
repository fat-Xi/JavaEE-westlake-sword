import { defineStore } from "pinia";
import type { auth as Auth } from "api/types";

/** 鉴权状态：仅存当前用户，业务调用（登录/拉取）由 app 层完成后写入。 */
export const useAuthStore = defineStore("auth", {
  state: (): { user: Auth.User | null } => ({
    user: null
  }),
  getters: {
    isLoggedIn: (state) => state.user !== null,
    role: (state) => state.user?.role ?? null
  },
  actions: {
    setUser(user: Auth.User | null) {
      this.user = user;
    },
    reset() {
      this.user = null;
    }
  }
});