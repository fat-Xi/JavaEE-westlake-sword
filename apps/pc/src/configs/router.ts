import { createRouter, createWebHistory } from "vue-router";
import type { LocationQuery, RouteLocationRaw } from "vue-router";

import { homeRoute, useSession } from "../composables/use-session";

import LoginPage from "../pages/login/index.vue";
import TopicPage from "../pages/topic/index.vue";
import AdminPage from "../pages/admin/index.vue";
import ExhibitorPage from "../pages/exhibitor/index.vue";
import AttendeeLayout from "../layouts/attendee-layout/index.vue";
import EventList from "../components/EventList.vue";
import EventDetail from "../components/EventDetail.vue";
import AiPage from "../components/AiPage.vue";
import ProfilePage from "../components/ProfilePage.vue";
import MeetingPanel from "../components/MeetingPanel.vue";

declare module "vue-router" {
  interface RouteMeta {
    allowNoAuth?: boolean;
    roles?: string[];
    approved?: boolean;
    /** 路由参数/查询变化时强制重建组件，用于详情页等依赖 onMounted 加载的页面。 */
    recreateComponentByPath?: boolean;
  }
}

const CheckinPanel = () => import("../components/CheckinPanel.vue");

const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: "/login",
      name: "login",
      component: LoginPage,
      meta: { allowNoAuth: true },
    },
    {
      path: "/admin",
      name: "admin",
      component: AdminPage,
      meta: { roles: ["ADMIN"] },
    },
    {
      path: "/exhibit",
      name: "exhibit",
      component: ExhibitorPage,
      meta: { roles: ["EXHIBITOR"], approved: true },
    },
    {
      path: "/",
      component: AttendeeLayout,
      children: [
        // 根路径先解析旧分享链接，否则落到参会者默认页；
        // 角色/审核状态的二次跳转交给 beforeEach 守卫（对齐 walk-next 的守卫负责跳转）。
        {
          path: "",
          name: "index",
          redirect: (to) => resolveLegacy(to.query) ?? { name: "events" },
        },
        {
          path: "events",
          name: "events",
          component: EventList,
          meta: { roles: ["USER"], approved: true },
        },
        {
          path: "events/:id",
          name: "event-detail",
          component: EventDetail,
          props: (route) => ({ eventId: Number(route.params.id) }),
          meta: { roles: ["USER"], approved: true, recreateComponentByPath: true },
        },
        {
          path: "ai",
          name: "ai",
          component: AiPage,
          meta: { roles: ["USER"], approved: true },
        },
        {
          path: "topic",
          name: "topic",
          component: TopicPage,
          meta: { roles: ["USER", "EXHIBITOR"], approved: true },
        },
        {
          path: "mine",
          name: "mine",
          component: ProfilePage,
          meta: { roles: ["USER", "EXHIBITOR"] },
        },
        {
          path: "checkin",
          name: "checkin",
          component: CheckinPanel,
          meta: { roles: ["STAFF"] },
        },
        {
          path: "meetings",
          name: "meetings",
          component: MeetingPanel,
          meta: { roles: ["STAFF"] },
        },
      ],
    },
    { path: "/:pathMatch(.*)*", redirect: "/" },
  ],
});

// 兼容历史分享链接：?event=/:id、?forumPost=/:id、?page=mine 等旧参数。
function resolveLegacy(q: LocationQuery): RouteLocationRaw | null {
  if (typeof q.event === "string") {
    const id = Number(q.event);
    if (Number.isInteger(id) && id > 0) {
      const query: Record<string, string> = {};
      for (const key of ["talk", "attendance", "code", "channel", "kind", "tab"]) {
        const value = q[key];
        if (typeof value === "string") query[key] = value;
      }
      return { name: "event-detail", params: { id: String(id) }, query };
    }
  }
  if (typeof q.forumPost === "string") {
    return { name: "topic", query: { forumPost: q.forumPost } };
  }
  if (q.page === "mine") return { name: "mine" };
  return null;
}

router.beforeEach(async (to) => {
  const { ensureSession } = useSession();
  const user = await ensureSession();

  if (!user) {
    if (to.meta.allowNoAuth) return true;
    return { name: "login", query: { redirect: to.fullPath } };
  }
  if (to.name === "login") return homeRoute();
  if (to.meta.roles && !to.meta.roles.includes(user.role)) return homeRoute();
  if (to.meta.approved && user.status !== "APPROVED") return homeRoute();
  return true;
});

export default router;