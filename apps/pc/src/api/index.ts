import AdminService from "api/services/admin";
import AiService from "api/services/ai";
import AuthService from "api/services/auth";
import EventService from "api/services/event";
import ExhibitorService from "api/services/exhibitor";
import ForumService from "api/services/forum";
import LiveService from "api/services/live";
import MapService from "api/services/map";
import UserService from "api/services/user";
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

/** auth 域服务：注入 axios request 与 /api 前缀。 */
export const authService = new AuthService<AxiosRequestConfig>({
  request,
  baseURL: "/api"
});

/** admin 域服务：注入 axios request 与 /api 前缀。 */
export const adminService = new AdminService<AxiosRequestConfig>({
  request,
  baseURL: "/api"
});

/** ai 域服务。 */
export const aiService = new AiService<AxiosRequestConfig>({
  request,
  baseURL: "/api"
});

/** event 域服务。 */
export const eventService = new EventService<AxiosRequestConfig>({
  request,
  baseURL: "/api"
});

/** exhibitor 域服务。 */
export const exhibitorService = new ExhibitorService<AxiosRequestConfig>({
  request,
  baseURL: "/api"
});

/** forum 域服务。 */
export const forumService = new ForumService<AxiosRequestConfig>({
  request,
  baseURL: "/api"
});

/** user 域服务。 */
export const userService = new UserService<AxiosRequestConfig>({
  request,
  baseURL: "/api"
});

/** live 域服务（直播状态、推流信令、弹幕、历史记录与回放上传）。 */
export const liveService = new LiveService<AxiosRequestConfig>({
  request,
  baseURL: "/api"
});

/** map 域服务（场馆库、高德配置与地址查询代理）。 */
export const mapService = new MapService<AxiosRequestConfig>({
  request,
  baseURL: "/api"
});
