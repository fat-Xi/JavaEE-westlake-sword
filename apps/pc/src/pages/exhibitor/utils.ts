import { REFRESH_INTERVAL } from "../../constants/refresh-interval";

/** 会议列表轮询间隔（毫秒）：展商首页/详情/互动页统一使用。 */
export const EXHIBITOR_POLL_INTERVAL = REFRESH_INTERVAL;

/** 个人资料展示字段兜底（GET /profile 原始对象 → 视图所需字段） */
export function profileDisplay(p: any): { nick: string; realName: string; avatar: string } {
  return { nick: p?.nick || "", realName: p?.realName || "", avatar: p?.avatar || "" };
}

/** 会议状态对应的样式类（badgeClass）映射表 */
const BADGE_CLASS = {
  进行中: "live",
  已通过: "approved",
  待审核: "pending",
  已结束: "ended",
  草稿: "draft",
  已驳回: "rejected",
  待回答: "pending",
} as const;

/** 会议状态 → 徽标样式类 */
export function badgeClass(status: string): string {
  return BADGE_CLASS[status as keyof typeof BADGE_CLASS] ?? "";
}

/** 会议内待回答的问题数（用于互动红点） */
export function unread(m: any): number {
  return (m.questions || []).filter((q: any) => q.status === "待回答").length;
}

/** 会议类型：优先取字段值，缺失时按标题关键词推断 */
export function meetingType(m: any): string {
  return (
    m.meetingType ||
    (m.title.includes("AI")
      ? "人工智能"
      : m.title.includes("云")
        ? "云安全"
        : m.title.includes("签到")
          ? "现场体验"
          : m.title.includes("交流")
            ? "行业交流"
            : "数据安全")
  );
}

/** 提取会议海报列表：优先 posters，其次单张 poster */
export function posterImages(m: any): string[] {
  return m.posters?.length ? m.posters : m.poster ? [m.poster] : [];
}