/** 后端以 HTTP 状态码区分错误（无业务码包裹），统一常见状态码。 */
export const HTTP_STATUS = {
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  PAYLOAD_TOO_LARGE: 413
} as const;