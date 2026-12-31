import { createRouter, createWebHistory } from "vue-router";
import type { LocationQuery, RouteLocationRaw } from "vue-router";

import { homeRoute, useSession } from "../composables/use-session";

import LoginPage from "../pages/login/index.vue";
import TopicFeed from "../pages/topic/index.vue";
import TopicDetail from "../pages/topic/detail/index.vue";
import TopicAdmin from "../pages/topic/admin/index.vue";
import TopicAdminDetail from "../pages/topic/admin/detail/index.vue";
import UserLayout from "../layouts/user-layout/index.vue";
import StaffLayout from "../layouts/staff-layout/index.vue";
import AdminLayout from "../layouts/admin-layout/index.vue";
import ExhibitorLayout from "../layouts/exhibitor-layout/index.vue";
import EventList from "../pages/events/index.vue";
import EventDetail from "../pages/event-detail/index.vue";
import AiPage from "../pages/ai/index.vue";
import ProfilePage from "../pages/mine/index.vue";
import MeetingPanel from "../pages/meetings/index.vue";
import ExhibitorForum from "../pages/exhibitor/forum/index.vue";
import ExhibitorForumDetail from "../pages/exhibitor/forum/detail/index.vue";
import ExhibitorProfile from "../pages/exhibitor/profile/index.vue";

declare module "vue-router" {
  interface RouteMeta {
    allowNoAuth?: boolean;
    roles?: string[];
    approved?: boolean;
    /** 路由参数/查询变化时强制重建组件，用于详情页等依赖 onMounted 加载的页面。 */
    recreateComponentByPath?: boolean;
  }
}

const CheckinPanel = () => import("../pages/checkin/index.vue");

const router = createRouter({
  history: createWebHistory(),
  scrollBehavior(to, from, savedPosition) {
    if (savedPosition) return savedPosition;
    if (to.path !== from.path) return { top: 0 };
    return false;
  },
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
      component: AdminLayout,
      meta: { roles: ["ADMIN"] },
      redirect: { name: "admin-accounts" },
      children: [
        { path: "accounts", name: "admin-accounts", component: () => import("../pages/admin/accounts/index.vue") },
        { path: "joins", name: "admin-joins", component: () => import("../pages/admin/joins/index.vue") },
        { path: "meetings", name: "admin-meetings", component: () => import("../pages/admin/meetings/index.vue") },
        { path: "qa", name: "admin-qa", component: () => import("../pages/admin/qa/index.vue") },
        { path: "polls", name: "admin-polls", component: () => import("../pages/admin/polls/index.vue") },
        { path: "comments", name: "admin-comments", component: () => import("../pages/admin/comments/index.vue") },
        { path: "reports", name: "admin-reports", component: () => import("../pages/admin/reports/index.vue") },
        { path: "wall", name: "admin-wall", component: () => import("../pages/admin/wall/index.vue") },
        { path: "check", name: "admin-check", component: () => import("../pages/admin/check/index.vue") },
        { path: "live", name: "admin-live", component: () => import("../pages/admin/live/index.vue") },
        { path: "venues", name: "admin-venues", component: () => import("../pages/admin/venues/index.vue") },
        {
          path: "venues/:id/map",
          name: "admin-venues-map",
          component: () => import("../pages/admin/venue-editor/index.vue"),
        },
        { path: "logs", name: "admin-logs", component: () => import("../pages/admin/logs/index.vue") },
        { path: "ai-approvals", name: "admin-ai-approvals", component: () => import("../pages/admin/AiApprovals.vue") },
        { path: "stats", name: "admin-stats", component: () => import("../pages/admin/stats/index.vue") },
        { path: "topic", name: "admin-topic", component: TopicAdmin },
        {
          path: "topic/post/:id",
          name: "admin-topic-post",
          component: TopicAdminDetail,
          meta: { recreateComponentByPath: true },
        },
      ],
    },
    {
      path: "/exhibit",
      name: "exhibit",
      component: ExhibitorLayout,
      meta: { roles: ["EXHIBITOR"], approved: true },
      redirect: { name: "exhibit-home" },
      children: [
        { path: "home", name: "exhibit-home", component: () => import("../pages/exhibitor/home/index.vue") },
        { path: "editor", name: "exhibit-editor", component: () => import("../pages/exhibitor/editor/index.vue") },
        { path: "detail", name: "exhibit-detail", component: () => import("../pages/exhibitor/detail/index.vue") },
        { path: "interaction", name: "exhibit-interaction", component: () => import("../pages/exhibitor/interaction/index.vue") },
        { path: "live", name: "exhibit-live", component: () => import("../pages/exhibitor/live/index.vue") },
        { path: "ai", name: "exhibit-ai", component: () => import("../pages/exhibitor/ai/index.vue") },
        { path: "forum", name: "exhibit-forum", component: ExhibitorForum },
        {
          path: "forum/post/:id",
          name: "exhibit-forum-post",
          component: ExhibitorForumDetail,
          meta: { recreateComponentByPath: true },
        },
        { path: "profile", name: "exhibit-profile", component: ExhibitorProfile, meta: { approved: false } },
      ],
    },
    {
      path: "/",
      component: UserLayout,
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
          component: TopicFeed,
          meta: { roles: ["USER"], approved: true },
        },
        {
          path: "topic/post/:id",
          name: "topic-post",
          component: TopicDetail,
          meta: { roles: ["USER"], approved: true, recreateComponentByPath: true },
        },
        {
          path: "mine",
          name: "mine",
          component: ProfilePage,
          meta: { roles: ["USER"] },
        },
      ],
    },
    {
      path: "/staff",
      name: "staff",
      component: StaffLayout,
      meta: { roles: ["STAFF"] },
      redirect: { name: "checkin" },
      children: [
        { path: "checkin", name: "checkin", component: CheckinPanel },
        { path: "meetings", name: "meetings", component: MeetingPanel },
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

  // 广场分享深链（?forumPost=）落到各角色自己的广场路由，避免 USER 专属 feed 被跨角色访问。
  if (to.name === "topic" && typeof to.query.forumPost === "string") {
    if (user.role === "EXHIBITOR") return { name: "exhibit-forum", query: to.query };
    if (user.role === "ADMIN") {
      return { name: "admin-topic-post", params: { id: to.query.forumPost } };
    }
  }

  if (to.meta.roles && !to.meta.roles.includes(user.role)) return homeRoute();
  if (to.meta.approved && user.status !== "APPROVED") return homeRoute();
  return true;
});

export default router;