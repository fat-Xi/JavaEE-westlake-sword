/** 后端 event 域接口返回 JDBC 行，字段见 EventApi.java 系列。 */
export type EventRows = any;
export type EventDetail = Record<string, any>;

/** 报名活动请求体（POST /events/{id}/join）。 */
export interface JoinEventRequest {
  channel: string;
}

/** 发起提问请求体（POST /questions）。 */
export interface CreateQuestionRequest {
  eventId: number;
  body: string;
  talkId: number | null;
}

/** 问卷/投票提交请求体（POST /surveys/{id}/vote、/events/{id}/polls/vote）。 */
export interface VoteRequest {
  answers: Array<Record<string, any>>;
}

/** 签到扫码核销请求体（POST /attendance/scan）。 */
export interface ScanRequest {
  sessionId: number;
  token: string;
}

/** 活动发帖请求体（POST /community）。 */
export interface CommunityPostRequest {
  eventId: number;
  kind: string;
  body: string;
  tags?: string;
  anonymous?: boolean;
  font?: string;
  replyTo?: number | null;
}

/** 互动表态请求体（PUT /community/{id}/reaction）。 */
export interface ReactionRequest {
  value: string;
}

/** 举报社区内容请求体（POST /community/{id}/reports）。 */
export interface ReportCommunityRequest {
  reason: string;
}