import AuthService from "api/services/auth";
import type { AxiosRequestConfig } from "axios";

import { api, request } from "./request";

export { api, request };
export type { ApiOptions } from "./request";

// 存量组件按原 api.js 的小写符号名消费，这里映射 shared 的规范命名。
export {
  STATES as states,
  ROLES as roles,
  KINDS as kinds
} from "shared";
export { formatTime as time, formatPostedTime as postedTime } from "shared";

/** auth 域服务：注入 axios request 与 /api 前缀。 */
export const authService = new AuthService<AxiosRequestConfig>({
  request,
  baseURL: "/api"
});