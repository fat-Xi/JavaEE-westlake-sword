/** 管理端审核「通过/驳回」请求体（账户、会议、展商互动、参会者提问、发帖、报名共用）。 */
export interface ReviewRequest {
  pass: boolean;
  reason: string;
}

/** 删除账户请求体（POST /admin/users/{id}/delete）。 */
export interface DeleteUserRequest {
  name: string;
}

/** 处理评论举报请求体（PUT /review/comment-reports/{id}）。 */
export interface ResolveCommentReportRequest {
  /** true 删除评论，false 保留评论 */
  remove: boolean;
  reason?: string;
}

/** 删除已发布评论及其回复请求体（DELETE /review/posts/{id}）。 */
export interface DeletePostRequest {
  reason: string;
}

/** 更新提问状态请求体（PUT /review/questions/{id}/state），仅传需要变更的字段。 */
export interface UpdateQuestionStateRequest {
  featured?: boolean;
  closed?: boolean;
}

/** 发布议程签到请求体（POST /attendance）。 */
export interface PublishAttendanceRequest {
  talkId: number | string;
  starts: string;
  ends: string;
  enabled: boolean;
}

/** 页面访问埋点请求体（POST /visits）。 */
export interface VisitRequest {
  page: string;
}

/** 签到场次核销结果（GET /attendance/{id}/results）。 */
export interface AttendanceResultsResponse {
  rows: Array<{ nick: string; checked: string; staff: string }>;
  eligible: number;
}

/**
 * 后端 GET /admin/desk、GET /admin/analytics 返回 Map<String, Object>（JDBC 行，
 * 具体字段见 AdminDesk.java / AnalyticsApi.java），由前端 normalizeAdminData 再加工。
 */
export type DeskResponse = Record<string, any>;
export type AnalyticsResponse = Record<string, any>;