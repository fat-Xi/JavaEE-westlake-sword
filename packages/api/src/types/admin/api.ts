/** 审核页展位摘要由 map 域定义，此处按需引用，避免重复声明。 */
import type { ReviewBooth } from "../map/api";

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

/** 签到场次核销结果（GET /attendance/{id}/results）；`attended` 为 false 表示已报名但未签到。 */
export interface AttendanceResultsResponse {
  rows: Array<{ nick: string; checked: string | null; staff: string | null; attended: boolean }>;
  eligible: number;
}

/**
 * admin 域返回类型，字段与后端 AdminDesk.java / AnalyticsApi.java 的 SQL 列一一对应。
 * 行字段名与 SQL 列名/别名一致（snake_case），聚合值由 Jackson 序列化为 number。
 */

/** GET /admin/desk 的 users 行。 */
export interface AdminUserRow {
  id: number;
  name: string;
  role: string;
  status: string;
  reason: string;
  nick: string | null;
  real_name: string;
  email: string;
  phone: string;
}

/** GET /admin/desk 的 meetings 行（exhibit_meetings 表 + owner + 展位摘要）。 */
export interface AdminMeetingRow {
  id: number;
  user_id: number;
  event_id: number | null;
  status: string;
  payload: string;
  reason: string;
  created: string;
  owner: string;
  booths: ReviewBooth[];
}

/** GET /admin/desk 的 events 行（events 表 + views）。 */
export interface AdminEventRow {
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
  views: number;
}

/** GET /admin/desk 的 talks 行。 */
export interface AdminTalkRow {
  id: number;
  event_id: number;
  title: string;
  speaker: string;
  room: string;
  starts: string;
  ends: string;
  tags: string;
  live_url?: string;
  replay_url?: string;
  live_on?: boolean;
  had_live?: boolean;
}

/** GET /admin/desk 的 interactions 行（exhibit_reviews 表 + event_id + author）。 */
export interface AdminInteractionRow {
  id: number;
  meeting_id: number;
  kind: string;
  payload: string;
  status: string;
  reason: string;
  created: string;
  event_id: number | null;
  author: string;
}

/** GET /admin/desk 的 questions 行（questions 表 + author + votes）。 */
export interface AdminQuestionRow {
  id: number;
  event_id: number;
  user_id: number;
  talk_id: number | null;
  featured: boolean;
  closed: boolean;
  body: string;
  answer: string;
  status: string;
  reason: string;
  created: string;
  author: string;
  votes: number;
}

/** GET /admin/desk 的 posts 行（posts 表 + author）。 */
export interface AdminPostRow {
  id: number;
  event_id: number;
  user_id: number;
  reply_to_id: number | null;
  kind: string;
  title: string;
  body: string;
  url: string;
  image: string;
  product: string;
  status: string;
  reason: string;
  created: string;
  anonymous: boolean;
  font: string;
  author: string;
}

/** GET /admin/desk 的 commentReports 行（comment_reports 表 + 评论/会议/作者/举报人）。 */
export interface AdminCommentReportRow {
  id: number;
  post_id: number;
  reporter_id: number;
  reason: string;
  status: string;
  resolution: string;
  created: string;
  reviewed_at: string | null;
  body: string;
  event_title: string;
  author: string;
  reporter: string;
}

/** GET /admin/desk 的 sessions 行（attendance 表 + 打卡人数 count）。 */
export interface AdminSessionRow {
  id: number;
  talk_id: number;
  starts: string;
  ends: string;
  enabled: boolean;
  code: string;
  count: number;
}

/** GET /admin/desk 的 logs 行（logs 表 + actor + actor_role）。 */
export interface AdminLogRow {
  id: number;
  user_id: number;
  action: string;
  detail: string;
  created: string;
  actor: string | null;
  actor_role: string | null;
}

/** GET /admin/desk 的 joins 行（joins 表 + name）。 */
export interface AdminJoinRow {
  id: number;
  user_id: number;
  event_id: number;
  status: string;
  reason: string;
  created: string;
  name: string;
}

/** GET /admin/desk 的 traffic 行（site_views 近 7 日）。 */
export interface TrafficRow {
  day: string;
  views: number;
}

/** GET /admin/desk 聚合结果。 */
export interface DeskResponse {
  users: AdminUserRow[];
  meetings: AdminMeetingRow[];
  events: AdminEventRow[];
  talks: AdminTalkRow[];
  interactions: AdminInteractionRow[];
  questions: AdminQuestionRow[];
  posts: AdminPostRow[];
  commentReports: AdminCommentReportRow[];
  sessions: AdminSessionRow[];
  logs: AdminLogRow[];
  siteViews: number;
  traffic: TrafficRow[];
  trackingSince: string | null;
  joins: AdminJoinRow[];
  forumPending: number;
}

/** GET /admin/analytics 的 engagement 聚合块。 */
export interface EngagementStats {
  visits: number;
  visitors: number;
  seconds: number;
  average: number;
  pages: number;
  since: string | null;
}

/** GET /admin/analytics 的 today 聚合块。 */
export interface TodayStats {
  visits: number;
  visitors: number;
  average: number;
}

/** GET /admin/analytics 的 pvPeriods 聚合块。 */
export interface PvPeriodStats {
  current: number;
  previous: number;
  yearly: number;
  since: string | null;
}

/** GET /admin/analytics 的 joins 聚合块。 */
export interface JoinStats {
  total: number;
  approved: number;
  pending: number;
  rejected: number;
}

/** GET /admin/analytics 的 attendance 聚合块。 */
export interface AttendanceStats {
  marks: number;
  people: number;
}

/** GET /admin/analytics 的 surveys 聚合块。 */
export interface SurveyStats {
  questionnaires: number;
  submissions: number;
  people: number;
}

/** GET /admin/analytics 的 roles 行。 */
export interface RoleVisitRow {
  role: string;
  visits: number;
  visitors: number;
  average: number;
}

/** GET /admin/analytics 的 recentVisits 行。 */
export interface RecentVisitRow {
  day: string;
  visits: number;
  visitors: number;
  average: number;
}

/** GET /admin/analytics 的 forum 聚合块。 */
export interface ForumStats {
  posts: number;
  authors: number;
  comments: number;
  likes: number;
  pending_reports: number;
}

/** GET /admin/analytics 聚合结果。 */
export interface AnalyticsResponse {
  engagement: EngagementStats;
  today: TodayStats;
  online: number;
  pvPeriods: PvPeriodStats;
  joins: JoinStats;
  attendance: AttendanceStats;
  surveys: SurveyStats;
  roles: RoleVisitRow[];
  recentVisits: RecentVisitRow[];
  forum: ForumStats;
}