import { useQuery } from "@tanstack/vue-query";
import { api } from "../../api";
/** admin 工作台共享的纯工具函数与静态常量（无状态、无副作用） */
import dayjs from "dayjs";
import { formatDate } from "@/utils/datetime";
import type { admin as Admin, exhibitor as Exhibitor, map as MapModel } from "api/types";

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
  CANCELLED: "已取消",
};

export const REPORT_LABELS: Record<string, string> = {
  PENDING: "待审核",
  KEPT: "保留评论",
  REMOVED: "已删除",
};

export const REVIEW_LABELS: Record<"qa" | "polls" | "comments" | "wall", string> = {
  qa: "让问题与解答，有序连接。",
  polls: "倾听观点，让选择更透明。",
  comments: "让讨论，保有温度。",
  wall: "让相遇，留下真诚回响。",
};

export const LOG_CATEGORIES = ["全部", "报名", "会议", "问答", "账户", "权限", "系统"];
export const LOG_ACTORS = ["全部", "管理员", "参会者", "展商", "工作人员", "历史账户"];

/** 审核状态码 → 中文文案，未知状态原样返回 */
export function state(s: string): string {
  return STATUS_LABELS[s] || s;
}

/** 昵称与角色名同名时（演示账号昵称常等于角色），角色徽标不应重复展示同一文字 */
export function showRole(author: string | undefined, role: string | undefined): boolean {
  return !!role && author !== role;
}

/** 会议所处阶段：已结束 / 未开始 / 进行中 */
export function stage(m: { ends: string | number | Date; starts: string | number | Date }): string {
  return new Date(m.ends) < new Date()
    ? "已结束"
    : new Date(m.starts) > new Date()
      ? "未开始"
      : "进行中";
}

/** 状态文案 → el-tag type：待审核→warning、已通过/进行中→success、已驳回→danger，其余 primary */
export function badgeClass(s: string | undefined): "primary" | "success" | "warning" | "danger" {
  if (s === "待审核") return "warning";
  if (s === "已通过" || s === "进行中") return "success";
  if (s === "已驳回") return "danger";
  return "primary";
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
export function growth(value: number | string, previous: number | string, since: string | null, kind: string): string {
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
export function posterImages(m: AdminMeetingView | null | undefined): string[] {
  if (!m) return [];
  const posters = Array.isArray(m.posters) ? m.posters : parseJSON<string[]>(m.posters, []);
  if (posters.length) return posters;
  return m.poster ? [m.poster] : [];
}

/** 安全解析 JSON，失败时回退 fallback（对齐 walk-next 容错风格） */
export function parseJSON<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/** 账户审核视图行：角色/状态已映射为中文，nick 兜底为账号名，real 对应真实姓名。 */
export type AdminUserView = Omit<Admin.AdminUserRow, "nick"> & { nick: string; real: string };

/** 会议审核视图行：审批流会议（payload 解析）与管理员直建会议（events 行）合并后的扁平结构。 */
export interface AdminMeetingView {
  id: number;
  requestId?: number;
  owner: string;
  status: string;
  reason?: string;
  type: string;
  coverTitle: string;
  body: string;
  views: number;
  title: string;
  place?: string;
  content?: string;
  capacity?: string | number;
  cover?: string | null;
  poster?: string | null;
  posters?: string[] | string | null;
  cover_title?: string;
  meeting_type?: string;
  starts?: string;
  ends?: string;
  features?: Exhibitor.MeetingFeature[];
  talks?: Exhibitor.MeetingTalk[];
  materials?: Exhibitor.MeetingMaterial[];
  booths?: MapModel.ReviewBooth[];
  [key: string]: unknown;
}

/** 议程视图行：原始议程行 + 会议索引 event。 */
export type AdminTalkView = Admin.AdminTalkRow & { event: number };

/** 签到场次视图行：原始场次行 + 议程索引 talk。 */
export type AdminSessionView = Admin.AdminSessionRow & { talk: number };

/** 操作日志视图行：角色已映射为中文。 */
export interface AdminLogView {
  id: number;
  role: string;
  time: string;
  actor: string;
  action: string;
  target: string;
}

/** 待审核内容视图行：提问/发帖/展商互动三类原始行统一加工后的扁平结构。 */
export interface AdminItemView {
  id: string;
  source: string;
  sourceId: number;
  event: number | null;
  kind: string;
  role: string;
  status: string;
  author?: string;
  body?: string;
  title?: string;
  question?: string;
  answer?: string;
  talk?: number | null;
  reason?: string;
  options?: string[];
  questions?: AdminQuestionView[];
  starts?: string;
  ends?: string;
  featured?: boolean;
  closed?: boolean;
  votes?: number;
  [key: string]: unknown;
}

/** 问卷式投票的题目结构（展商侧 payload 里 `questions[]` 的元素）。 */
export interface AdminQuestionView {
  title?: string;
  type?: string;
  required?: boolean;
  min?: number;
  max?: number;
  options?: string[];
}

/** 展商互动 payload（JSON 字符串）中实际读取的字段。 */
interface InteractionPayload {
  answer?: string;
  title?: string;
  talkTitle?: string;
  questionText?: string;
  question?: string;
  talkId?: number;
  options?: string[];
  questions?: AdminQuestionView[];
  starts?: string;
  ends?: string;
}

/** GET /admin/desk + GET /admin/analytics 加工后的扁平数据结构 */
export interface AdminData {
  users: AdminUserView[];
  meetings: AdminMeetingView[];
  items: AdminItemView[];
  commentReports: Admin.AdminCommentReportRow[];
  talks: AdminTalkView[];
  sessions: AdminSessionView[];
  logs: AdminLogView[];
  traffic: number[];
  siteViews: number;
  joins: Admin.AdminJoinRow[];
  events: Admin.AdminEventRow[];
  analytics: Admin.AnalyticsResponse | null;
  trackingSince: string;
  forumPending: number;
}

/** 原始接口响应 → 视图所需数据结构（纯函数，无副作用） */
export function normalizeAdminData(
  payload: { desk: Admin.DeskResponse; analytics?: Admin.AnalyticsResponse | null } | undefined,
): AdminData {
  const desk = payload?.desk;
  const analytics = payload?.analytics ?? null;

  const users: AdminUserView[] = (desk?.users ?? []).map((u) => ({
    ...u,
    nick: u.nick || u.name,
    real: u.real_name,
    role: ROLES[u.role] || u.role,
    status: state(u.status),
  }));

  const meetings: AdminMeetingView[] = (desk?.meetings ?? []).map((m) => {
    const p = parseJSON<Partial<Exhibitor.MeetingView>>(m.payload, {});
    const e = (desk?.events ?? []).find((ev) => ev.id === m.event_id);
    return {
      ...p,
      id: m.event_id || -m.id,
      requestId: m.id,
      owner: m.owner,
      status: m.status === "APPROVED" && e?.status === "CLOSED" ? "已关闭" : state(m.status),
      reason: m.reason,
      type: p.meetingType || "",
      title: p.title || e?.title || "",
      coverTitle: p.coverTitle || p.title || e?.title || "",
      body: p.content || "",
      views: e?.views || 0,
      booths: m.booths ?? [],
    };
  });

  // 管理员直接创建的会议（不在审批流里，而是挂到 events 上的开放会议）。
  for (const e of desk?.events ?? [])
    if (!meetings.some((m) => m.id === e.id))
      meetings.push({
        ...e,
        body: e.content,
        type: e.meeting_type || "",
        coverTitle: e.cover_title || e.title,
        owner: "管理员",
        status: e.status === "OPEN" ? "已通过" : "已关闭",
        talks: [],
        features: [],
        materials: [],
      });

  const talks: AdminTalkView[] = (desk?.talks ?? []).map((t) => ({ ...t, event: t.event_id }));
  const sessions: AdminSessionView[] = (desk?.sessions ?? []).map((s) => ({ ...s, talk: s.talk_id }));

  const items: AdminItemView[] = [
    ...(desk?.questions ?? [])
      .filter((r) => r.status !== "WITHDRAWN")
      .map((r) => ({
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
    ...(desk?.posts ?? [])
      .filter((r) => r.status !== "WITHDRAWN")
      .map((r) => ({
        ...r,
        id: "p" + r.id,
        source: "post",
        sourceId: r.id,
        event: r.event_id,
        kind: r.kind === "COMMENT" ? "comments" : "wall",
        role: "参会者",
        status: state(r.status),
      })),
    ...(desk?.interactions ?? [])
      .filter((r) => r.status !== "WITHDRAWN")
      .map((r) => {
        const p = parseJSON<InteractionPayload>(r.payload, {});
        const first = Array.isArray(p.questions) ? p.questions[0] : undefined;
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
          question: p.questionText || p.question || first?.title,
          options: p.options ?? first?.options,
          talk: p.talkId,
        };
      }),
  ];

  const logs: AdminLogView[] = (desk?.logs ?? []).map((l) => ({
    id: l.id,
    role: ROLES[l.actor_role ?? ""] || "历史账户",
    time: l.created,
    actor: l.actor || "历史账户",
    action: l.action,
    target: l.detail,
  }));

  const traffic = Array.from({ length: 7 }, (_, i) => {
    const key = formatDate(dayjs().subtract(6 - i, "day").toISOString());
    return (desk?.traffic ?? []).find((r) => r.day === key)?.views || 0;
  });

  return {
    users,
    meetings,
    items,
    commentReports: desk?.commentReports ?? [],
    talks,
    sessions,
    logs,
    traffic,
    siteViews: desk?.siteViews ?? 0,
    joins: desk?.joins ?? [],
    events: desk?.events ?? [],
    analytics,
    trackingSince: desk?.trackingSince ?? "",
    forumPending: desk?.forumPending ?? 0,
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
  "venues",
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
export function useApprovalLabels() {
  const { data } = useQuery({
    queryKey: ["admin-ai-pending-labels"],
    queryFn: async () => await api("/admin/ai-approvals/pending-labels") as Record<string, string>,
    refetchInterval: 10000,
  });
  return (type: string, id: number | string | undefined, status: string | undefined) =>
    data.value?.[type + ":" + id] ?? status;
}