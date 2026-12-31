/**
 * event 域行类型，字段与后端 Api.java / MeetingApi.java / TalkApi.java /
 * ContentApi.java / QuestionApi.java / PollApi.java / SurveyApi.java /
 * FieldApi.java / ServiceApi.java 中各接口 SQL 的 SELECT 列一一对应。
 * 后端直接返回 JDBC 行（Map），键名与 SQL 列名一致（多为 snake_case），
 * 时间字段（starts/ends 等）由 LocalDateTime 序列化为 ISO 字符串。
 */

/** events 表行；cover/poster 等展商字段由 Upgrade 增量补充。 */
export interface Event {
  id: number;
  title: string;
  place: string;
  starts: string;
  ends: string;
  capacity: number;
  content: string;
  status: string;
  cover?: string | null;
  poster?: string | null;
  posters?: string | null;
  cover_title?: string;
  meeting_type?: string;
  features?: string | null;
  /** 会场级场馆绑定（Upgrade 增量列）；为空表示未设置会场位置。 */
  venue_id?: number | null;
  /** GET /events、/events/{id} 补充 event_info.views。 */
  views?: number;
  /** GET /meetings/{id}、/admin/events 补充 event_info 直播回放。 */
  live_url?: string;
  replay_url?: string;
}

/** GET /events/summary 返回的活动汇总。 */
export interface EventSummary {
  talks: number;
  speakers: number;
}

/** talks 表行（含直播回放字段）。 */
export interface Talk {
  id: number;
  event_id: number;
  title: string;
  speaker: string;
  room: string;
  starts: string;
  ends: string;
  tags?: string;
  live_url?: string;
  replay_url?: string;
  live_on?: boolean;
  had_live?: boolean;
  /** 议程绑定的馆内图元 id（会议室），未绑定为 null */
  map_shape_id?: number | null;
}

/** GET /events/{id} 活动详情。 */
export interface EventDetail extends Event {
  views: number;
}

/** requests 表行（展商办会申请，管理员详情补充 u.name）。 */
export interface RequestRow {
  id: number;
  user_id: number;
  title: string;
  place: string;
  starts: string;
  ends: string;
  capacity: number;
  contact: string;
  content: string;
  status: string;
  reason: string;
  event_id?: number | null;
  created: string;
  poll_title?: string;
  news?: string | null;
  result?: string | null;
  exhibit?: string | null;
  image?: string | null;
  name?: string;
}

/** GET /meetings/{id} 会议详情（管理员/工作人员视角）。 */
export interface MeetingDetail extends Event {
  live_url?: string;
  replay_url?: string;
  talks?: Talk[];
  files?: Array<{ id: number; name: string; size: number }>;
  posts?: Array<EventPostRow>;
  request?: Array<RequestRow>;
}

/** GET /joins 我的报名记录行。 */
export interface JoinRow {
  id: number;
  user_id: number;
  event_id: number;
  status: string;
  reason: string;
  created: string;
  title: string;
  starts: string;
  place: string;
  channel?: string | null;
  legacy_checked?: string | null;
}

/** GET /events/{id}/ticket 参会签到票据。 */
export interface Ticket {
  token: string;
  checked?: string | null;
}

/** GET /events/{id}/posts 社区内容行（评论/签名）。 */
export interface EventPostRow {
  id: number;
  event_id: number;
  user_id?: number;
  reply_to_id?: number | null;
  kind: string;
  title: string;
  body: string;
  url: string;
  image: string;
  product: string;
  status: string;
  reason: string;
  created: string;
  anonymous?: boolean;
  font?: string;
  name: string;
  nick: string;
  avatar?: string | null;
  likes: number;
  dislikes: number;
  reported: boolean;
  reaction?: "LIKE" | "DISLIKE" | null;
}

/** GET /events/{id}/files 资料行。 */
export interface FileRow {
  id: number;
  name: string;
  size: number;
  created: string;
}

/** GET /events/{id}/questions 提问行。 */
export interface QuestionRow {
  id: number;
  event_id: number;
  user_id: number;
  talk_id?: number | null;
  featured: boolean;
  closed: boolean;
  body: string;
  answer: string;
  status: string;
  reason: string;
  created: string;
  name: string;
  avatar?: string | null;
  talk_title?: string | null;
  votes: number;
  supported: boolean;
  dislikes: number;
  disliked: boolean;
  mine: boolean;
}

/** GET /events/{id}/media 议程媒体行；live_url 仅在直播真实可看时下发。 */
export interface MediaRow {
  id: number;
  title: string;
  starts: string;
  ends: string;
  live_on: boolean;
  had_live: boolean;
  live_url: string;
  replay_url: string;
  /** 当前未结束的直播场次；无直播时为 null。 */
  live_session_id: number | null;
  /** 直播已开启但 HLS 尚未就绪，前端应显示「等待信号」。 */
  awaiting_signal?: boolean;
}

/** 问卷问题（后端由 questions JSON 反序列化后补充 totals/choice）。 */
export interface SurveyQuestion {
  title: string;
  type: "SINGLE" | "MULTI";
  required: boolean;
  options: string[];
  min: number;
  max: number;
  totals?: number[];
  choice?: number[];
}

/** GET /events/{id}/surveys 问卷行。 */
export interface SurveyRow {
  id: number;
  event_id: number;
  title: string;
  starts: string;
  ends: string;
  enabled: boolean;
  release_mode: string;
  questions: SurveyQuestion[];
  submitted: boolean;
  people: number;
}

/** GET /events/{id}/poll-info 投票概览。 */
export interface PollInfo {
  title: string;
  publisher: string;
  people: number;
}

/** 投票选项（含票数）。 */
export interface PollOption {
  id: number;
  label: string;
  total: number;
}

/** GET /events/{id}/polls 投票行。 */
export interface PollRow {
  id: number;
  event_id: number;
  title: string;
  starts: string;
  ends: string;
  enabled: boolean;
  release_mode?: string;
  heading?: string;
  options: PollOption[];
  choice: number[];
}

/** GET /attendance 签到场次行。 */
export interface AttendanceRow {
  id: number;
  talk_id: number;
  starts: string;
  ends: string;
  enabled: boolean;
  code: string;
  title: string;
  event_id: number;
  talk_starts: string;
  talk_ends: string;
  room: string;
  checked?: string | null;
  total: number;
}

/** GET /attendance/{id}/results 签到核销结果。 */
export interface AttendanceResults {
  rows: Array<{
    name: string;
    nick: string;
    real_name: string;
    checked: string;
    staff: string;
  }>;
  eligible: number;
}

/** GET /events/{id}/recommend 推荐议程行。 */
export interface RecommendRow {
  id: number;
  event_id: number;
  title: string;
  speaker: string;
  room: string;
  starts: string;
  ends: string;
  tags?: string;
  event_title: string;
  popularity: number;
  score: number;
  matched_tags: string[];
  conflicts: Array<{
    id: number;
    event_id: number;
    title: string;
    room: string;
    starts: string;
    ends: string;
    event_title: string;
  }>;
  reason: string;
}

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

/** 问卷提交请求体（POST /surveys/{id}/vote）：每道题按选项索引作答。 */
export interface SurveyVoteRequest {
  answers: number[][];
}

/** 投票提交请求体（POST /events/{id}/polls/vote）：逐项投票的 { pollId, optionId }。 */
export interface PollVoteRequest {
  answers: { pollId: number; optionId: number }[];
}

/** 签到扫码核销请求体（POST /attendance/scan）。 */
export interface ScanRequest {
  sessionId: number;
  token: string;
}

/** 签到扫码核销结果（POST /attendance/scan 返回）。 */
export interface ScanResult {
  name: string;
  message: string;
  duplicate: boolean;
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
