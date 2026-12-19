import { REFRESH_INTERVAL } from "../../constants/refresh-interval";
import type { auth as Auth, exhibitor as Exhibitor } from "api/types";
import type { AllowAnyStringKey } from "shared";

/** 会议列表轮询间隔（毫秒）：展商首页/详情/互动页统一使用。 */
export const EXHIBITOR_POLL_INTERVAL = REFRESH_INTERVAL;

/** 个人资料展示字段兜底（GET /profile 原始对象 → 视图所需字段） */
export function profileDisplay(p: Auth.Profile | undefined): { nick: string; realName: string; avatar: string } {
  return { nick: p?.nick || "", realName: p?.realName || "", avatar: p?.avatar || "" };
}

/** 会议状态对应的 el-tag type（badgeClass）映射表 */
const BADGE_CLASS = {
  进行中: "success",
  已通过: "success",
  待审核: "warning",
  已结束: "info",
  草稿: "info",
  已驳回: "danger",
  待回答: "warning",
} as const;

/** 会议状态 → el-tag type：进行中/已通过→success、待审核→warning、已结束/草稿→info、已驳回→danger，其余 primary */
export function badgeClass(status: string): "primary" | "success" | "warning" | "info" | "danger" {
  return (BADGE_CLASS as AllowAnyStringKey<typeof BADGE_CLASS>)[status] ?? "primary";
}

/** 会议内待回答的问题数（用于互动红点） */
export function unread(m: Pick<Exhibitor.MeetingView, "questions"> | null | undefined): number {
  return (m?.questions || []).filter((q: Exhibitor.MeetingQuestion) => q.status === "待回答").length;
}

/** 会议类型：优先取字段值，缺失时按标题关键词推断 */
export function meetingType(m: Pick<Exhibitor.MeetingView, "meetingType" | "title">): string {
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
export function posterImages(m: Pick<Exhibitor.MeetingView, "posters" | "poster">): string[] {
  return m.posters?.length ? m.posters : m.poster ? [m.poster] : [];
}