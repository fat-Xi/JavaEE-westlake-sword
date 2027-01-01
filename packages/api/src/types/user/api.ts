/**
 * user 域行类型，字段与后端 Api.java / ServiceApi.java / ContentApi.java 中
 * 各接口 SQL 的 SELECT 列一一对应。后端直接返回 JDBC 行（Map），键名与 SQL
 * 列名一致（snake_case），时间字段由 LocalDateTime/Timestamp 序列化为字符串。
 */

/** GET /notes 我的通知行（notes 表）。 */
export interface NoteRow {
  id: number;
  user_id: number;
  body: string;
  seen: boolean;
  created: string;
  ref_type: string | null;
  ref_id: number | null;
}

/** GET /my/subs 我的订阅行（events 表全列）。 */
export interface SubRow {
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
}

/** GET /my/plans 我的议程收藏行（talks 表列，去除 live_url/replay_url，补充 event_title）。 */
export interface PlanRow {
  id: number;
  event_id: number;
  title: string;
  speaker: string;
  room: string;
  starts: string;
  ends: string;
  tags?: string;
  live_on?: boolean;
  had_live?: boolean;
  event_title: string;
}

/** GET /posts/mine 我的会议发帖行（posts 表列，补充 event_title/event_status/nick/avatar）。 */
export interface PostMineRow {
  id: number;
  event_id: number;
  user_id: number;
  reply_to_id?: number | null;
  kind: string;
  title: string;
  body: string;
  url?: string;
  image?: string;
  product?: string;
  status: string;
  reason?: string;
  created: string;
  anonymous?: boolean;
  font?: string;
  event_title: string;
  event_status: string;
  nick: string;
  avatar?: string;
}