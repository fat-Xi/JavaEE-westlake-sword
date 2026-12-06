export const AUTH_QUERY_KEY = {
  /** 当前登录用户（GET /me） */
  ME: "authMe",
  /** 个人资料（GET /profile） */
  PROFILE: "authProfile"
} as const;