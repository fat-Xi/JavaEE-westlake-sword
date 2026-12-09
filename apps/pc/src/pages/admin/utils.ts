/** admin 工作台共享的纯工具函数与静态常量（无状态、无副作用） */
import dayjs from "dayjs";

export const ROLES: Record<string, string> = {
  ADMIN: "管理员",
  USER: "参会者",
  EXHIBITOR: "展商",
  STAFF: "工作人员",
};

export const STATUS_LABELS: Record<string, string> = {
  PENDING: "待审核",
  APPROVED: "已通过",
  REJECTED: "已驳回",
  WITHDRAWN: "已撤销",
  REMOVED: "已删除",
  CLOSED: "已关闭",
};

export const REPORT_LABELS: Record<string, string> = {
  PENDING: "待审核",
  KEPT: "保留评论",
  REMOVED: "已删除",
};

export const REVIEW_LABELS: Record<"qa" | "polls" | "comments" | "wall", [string, string]> = {
  qa: ["让问题与解答，有序连接。", "审核参会者提问和主办方提交的答复。"],
  polls: ["倾听观点，让选择更透明。", "审核展商提交的投票题目、选项与有效时间。"],
  comments: ["让讨论，保有温度。", "参会者评论直接公开。可在这里删除违规评论及其回复。"],
  wall: ["让相遇，留下真诚回响。", "审核参会者提交的签名，通过后进入公开签名墙。"],
};

export const LOG_CATEGORIES = ["全部", "报名", "会议", "问答", "账户", "权限", "系统"];
export const LOG_ACTORS = ["全部", "管理员", "参会者", "展商", "工作人员", "历史账户"];

/** 审核状态码 → 中文文案，未知状态原样返回 */
export function state(s: string): string {
  return STATUS_LABELS[s] || s;
}

/** 时间戳格式化，缺失/非法时兜底为“—”。 */
export function fmt(s: string | number | Date | null | undefined): string {
  if (!s) return "—";
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? String(s) : dayjs(s).format("YYYY/MM/DD HH:mm:ss");
}

/** 会议所处阶段：已结束 / 未开始 / 进行中 */
export function stage(m: { ends: string | number | Date; starts: string | number | Date }): string {
  return new Date(m.ends) < new Date()
    ? "已结束"
    : new Date(m.starts) > new Date()
      ? "未开始"
      : "进行中";
}

/** 状态文案 → 徽标样式类 */
export function badgeClass(s: string | undefined): string {
  if (s === "待审核") return "pending";
  if (s === "已通过" || s === "进行中") return "ok";
  if (s === "已驳回") return "no";
  return "";
}

/** 日志动作 → 业务分类 */
export function category(l: { action: string }): string {
  if (l.action.includes("报名")) return "报名";
  if (l.action.includes("会议")) return "会议";
  if (l.action.includes("问答") || l.action.includes("提问")) return "问答";
  if (l.action.includes("账户") || l.action.includes("登录") || l.action.includes("签到")) return "账户";
  if (l.action.includes("权限") || l.action.includes("审核")) return "权限";
  return "系统";
}

/** 当前时间偏移 offset 小时 → datetime-local 字符串（用于发布签到起止时间） */
export function date(offset: number): string {
  return dayjs(Date.now() + offset * 3600000).format("YYYY-MM-DDTHH:mm");
}

/** 秒 → “X分Y秒” */
export function duration(n: number | string): string {
  const seconds = Math.round(Number(n) || 0);
  return Math.floor(seconds / 60) + "分" + (seconds % 60) + "秒";
}

/** 增长率，基期不足时返回说明文案 */
export function growth(value: number | string, previous: number | string, since: string, kind: string): string {
  if (!since) return "暂无完整基期";
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  if (kind === "yearly") {
    start.setFullYear(start.getFullYear() - 1);
    start.setDate(start.getDate() - 7);
  } else {
    start.setDate(start.getDate() - 14);
  }
  if (new Date(since) > start) return "暂无完整基期";
  if (Number(previous) === 0) return Number(value) === 0 ? "持平" : "基期为0，无法计算";
  return (((Number(value) - Number(previous)) / Number(previous)) * 100).toFixed(1) + "%";
}

/** 提取会议海报列表：优先 posters，其次单张 poster */
export function posterImages(m: any): string[] {
  if (!m) return [];
  return m.posters?.length ? m.posters : m.poster ? [m.poster] : [];
}

/** 安全解析 JSON，失败时回退 fallback（对齐 walk-next 容错风格） */
export function parseJSON(raw: string | null | undefined, fallback: any = {}): any {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

/** GET /admin/desk + GET /admin/analytics 加工后的扁平数据结构 */
export interface AdminData {
  users: any[];
  meetings: any[];
  items: any[];
  commentReports: any[];
  talks: any[];
  sessions: any[];
  logs: any[];
  traffic: number[];
  siteViews: number;
  joins: any[];
  events: any[];
  analytics: any;
  trackingSince: string;
  forumPending: number;
}

/** 原始接口响应 → 视图所需数据结构（纯函数，无副作用） */
export function normalizeAdminData(payload: { desk: any; analytics: any } | undefined): AdminData {
  const desk = payload?.desk ?? {};
  const analytics = payload?.analytics ?? null;

  const users = (desk.users || []).map((u: any) => ({
    ...u,
    nick: u.nick || u.name,
    real: u.real_name,
    role: ROLES[u.role],
    status: state(u.status),
  }));

  const meetings: any[] = (desk.meetings || []).map((m: any) => {
    const p = parseJSON(m.payload);
    const e = (desk.events || []).find((ev: any) => ev.id === m.event_id);
    return {
      ...p,
      id: m.event_id || -m.id,
      requestId: m.id,
      owner: m.owner,
      status: m.status === "APPROVED" && e?.status === "CLOSED" ? "已关闭" : state(m.status),
      reason: m.reason,
      type: p.meetingType || "会议",
      coverTitle: p.coverTitle || p.title,
      body: p.content,
      views: e?.views || 0,
    };
  });

  // 管理员直接创建的会议（不在审批流里，而是挂到 events 上的开放会议）。
  for (const e of desk.events || [])
    if (!meetings.some((m) => m.id === e.id))
      meetings.push({
        ...e,
        body: e.content,
        type: e.meeting_type || "会议",
        coverTitle: e.cover_title || e.title,
        owner: "管理员",
        status: e.status === "OPEN" ? "已通过" : "已关闭",
        talks: [] as any[],
        features: [],
        materials: [],
      });

  const talks = (desk.talks || []).map((t: any) => ({ ...t, event: t.event_id }));
  const sessions = (desk.sessions || []).map((s: any) => ({ ...s, talk: s.talk_id }));

  const items = [
    ...(desk.questions || [])
      .filter((r: any) => r.status !== "WITHDRAWN")
      .map((r: any) => ({
        ...r,
        id: "q" + r.id,
        source: "question",
        sourceId: r.id,
        event: r.event_id,
        kind: "qa",
        role: "参会者",
        status: state(r.status),
        talk: r.talk_id,
      })),
    ...(desk.posts || [])
      .filter((r: any) => r.status !== "WITHDRAWN")
      .map((r: any) => ({
        ...r,
        id: "p" + r.id,
        source: "post",
        sourceId: r.id,
        event: r.event_id,
        kind: r.kind === "COMMENT" ? "comments" : "wall",
        role: "参会者",
        status: state(r.status),
      })),
    ...(desk.interactions || []).map((r: any) => {
      const p = parseJSON(r.payload);
      return {
        ...p,
        id: "i" + r.id,
        source: "interaction",
        sourceId: r.id,
        event: r.event_id,
        kind: r.kind === "ANSWER" ? "qa" : r.kind === "POLL" ? "polls" : "check",
        role: "展商",
        author: r.author,
        status: state(r.status),
        reason: r.reason,
        body: p.answer || p.title || p.talkTitle,
        question: p.questionText || p.question,
        talk: p.talkId,
      };
    }),
  ];

  const logs = (desk.logs || []).map((l: any) => ({
    id: l.id,
    role: ROLES[l.actor_role] || "历史账户",
    time: l.created,
    actor: l.actor || "历史账户",
    action: l.action,
    target: l.detail,
    result: "已记录",
  }));

  const traffic = Array.from({ length: 7 }, (_, i) => {
    const key = dayjs()
      .subtract(6 - i, "day")
      .format("YYYY-MM-DD");
    return (desk.traffic || []).find((r: any) => r.day === key)?.views || 0;
  });

  return {
    users,
    meetings,
    items,
    commentReports: desk.commentReports ?? [],
    talks,
    sessions,
    logs,
    traffic,
    siteViews: desk.siteViews ?? 0,
    joins: desk.joins ?? [],
    events: desk.events ?? [],
    analytics,
    trackingSince: desk.trackingSince ?? "",
    forumPending: desk.forumPending ?? 0,
  };
}

/** 管理端导航模块 key（与 admin-layout 导航顺序一致） */
export const ADMIN_MODULES = [
  "accounts",
  "joins",
  "meetings",
  "qa",
  "polls",
  "comments",
  "reports",
  "wall",
  "check",
  "live",
  "forum",
  "logs",
  "stats",
] as const;

/** 某模块待处理审批数（纯函数，供导航徽标与运营看板复用） */
export function pendingCount(data: AdminData, key: string): number {
  if (key === "forum") return data.forumPending || 0;
  const base =
    key === "accounts"
      ? data.users.filter((u) => u.status === "待审核").length
      : key === "meetings"
        ? data.meetings.filter((m) => m.status === "待审核").length
        : key === "reports"
          ? data.commentReports.filter((r) => r.status === "PENDING").length
          : data.items.filter((i) => i.kind === key && i.status === "待审核").length;
  if (key === "joins") return base + (data.joins || []).filter((j) => j.status === "PENDING").length;
  return base;
}

/** 全部待处理审批合计 */
export function pendingTotal(data: AdminData): number {
  return ADMIN_MODULES.reduce((s, k) => s + pendingCount(data, k), 0);
}