import { computed, ref } from "vue";
import { useRouter } from "vue-router";
import type { RouteLocationRaw } from "vue-router";

import { api } from "../api";
import { forumTarget, homeRoute, useSession } from "./use-session";

// 四个角色的页面树独立，不用同一参会主页叠加后台按钮。
const menus: Record<string, [string, string][]> = {
  ADMIN: [["admin", "管理中心"]],
  EXHIBITOR: [
    ["exhibit", "展商工作台"],
    ["topic", "热点广场"],
  ],
  STAFF: [
    ["checkin", "签到工作台"],
    ["meetings", "会议执行信息"],
  ],
  USER: [
    ["events", "发现活动"],
    ["topic", "热点广场"],
    ["ai", "AI 助手"],
  ],
};

export type AppContext = ReturnType<typeof createAppContext>;

/** 全局上下文：保持 inject("app") 接口不变，业务组件零改动。 */
function createAppContext() {
  const { user, refresh, resetSession, can } = useSession();
  const router = useRouter();

  const search = ref("");
  const message = ref("");
  const busy = ref(false);
  const detailTab = ref("intro");
  const focusPost = ref<unknown>(null);
  let pending = 0;

  // page 由路由派生；保留可写语义以兼容存量组件 page.value = "mine"。
  const page = computed({
    get: () => pageName(router.currentRoute.value.name),
    set: (value: string) => {
      if (pageName(router.currentRoute.value.name) === value) return;
      const target = pageRoute(value, router.currentRoute.value.params.id);
      if (target) router.push(target);
    },
  });

  // 兼容原 provide("app") 暴露的 eventId（当前详情页活动 id）。
  const eventId = computed(() => {
    const id = router.currentRoute.value.params.id;
    return typeof id === "string" ? Number(id) || null : null;
  });

  const nav = computed<[string, string][]>(() => {
    const u = user.value;
    if (!u) return [];
    const items: [string, string][] = [];
    if (u.status === "APPROVED") items.push(...(menus[u.role] ?? []));
    if (u.role !== "USER" && u.role !== "STAFF") {
      items.push(["mine", "个人主页"]);
    }
    return items;
  });

  function home() {
    router.push(homeRoute());
  }

  function showForum(
    postId: number | null = null,
    commentId: number | null = null,
    editId: number | null = null,
  ) {
    forumTarget.value = { postId, commentId, editId };
    router.push({ name: "topic" });
  }

  function open(id: number, target = "intro", post: unknown = null) {
    const u = user.value;
    if (u && u.role === "USER" && u.status === "APPROVED") {
      search.value = "";
      detailTab.value = target;
      focusPost.value = post;
      router.push({ name: "event-detail", params: { id: String(id) } });
    }
  }

  async function run(work: () => Promise<void>) {
    pending++;
    busy.value = true;
    message.value = "";
    try {
      await work();
    } catch (error) {
      message.value = error instanceof Error ? error.message : String(error);
    } finally {
      pending--;
      busy.value = pending > 0;
    }
  }

  async function logout() {
    await run(async () => {
      await api("/logout", "POST");
      resetSession();
      router.replace({ name: "login" });
    });
  }

  function forumMessage(event: MessageEvent) {
    if (event.origin !== location.origin) return;
    if (event.data?.type !== "forum-open-event") return;
    const id = Number(event.data.id);
    const u = user.value;
    if (Number.isInteger(id) && id > 0 && u?.role === "USER") open(id);
  }

  return {
    user,
    page,
    eventId,
    message,
    busy,
    run,
    open,
    can,
    refresh,
    search,
    detailTab,
    focusPost,
    showForum,
    nav,
    home,
    logout,
    resetSession,
    forumMessage,
  };
}

let context: AppContext | null = null;

/** 单例：根组件与各路由页面共享同一份响应式状态，避免多实例不同步。 */
export function useAppContext(): AppContext {
  if (!context) context = createAppContext();
  return context;
}

function pageName(name: unknown): string {
  if (name === "event-detail") return "detail";
  return typeof name === "string" ? name : "";
}

function pageRoute(value: string, eventId: unknown): RouteLocationRaw | null {
  switch (value) {
    case "login":
    case "admin":
    case "exhibit":
    case "events":
    case "ai":
    case "topic":
    case "mine":
    case "checkin":
    case "meetings":
      return { name: value };
    case "detail":
      return typeof eventId === "string"
        ? { name: "event-detail", params: { id: eventId } }
        : null;
    default:
      return null;
  }
}