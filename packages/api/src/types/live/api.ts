/**
 * live 域类型，字段与后端 LiveStudio.java / LiveMessages.java / ReplayApi.java
 * 的视图、请求体与 JDBC 行一一对应。SDP 与弹幕时间由后端序列化为字符串。
 */

/** GET /talks/{id}/live/status 直播状态。 */
export interface LiveStatus {
  title: string;
  inProgress: boolean;
  enabled: boolean;
  publishing: boolean;
  reachable: boolean;
  liveSessionId: number | null;
  liveUrl: string;
  replayUrl: string;
  hasReplay: boolean;
}

/** POST /talks/{id}/live/publish 返回的 SDP answer 与租约 token。 */
export interface LivePublication {
  answer: string;
  token: string;
}

/** PUT/DELETE /talks/{id}/live/publish 携带的租约，防止旧连接误关新直播。 */
export interface LiveLease {
  token: string;
}

/** GET /talks/{id}/live/messages 弹幕行；organizer 由 SQL 比较得出，取值为 1/0。 */
export interface LiveMessage {
  id: number;
  body: string;
  created: string;
  nick: string;
  organizer: boolean | number;
}

/** POST /talks/{id}/live/messages 请求体；sessionId 必须与当前场次一致。 */
export interface LiveMessageRequest {
  body: string;
  sessionId: number;
}

/** GET /talks/{id}/live/records 历史场次行；id 为 0 表示旧版按议程保存的弹幕。 */
export interface LiveRecord {
  id: number;
  started_at?: string;
  ended_at?: string;
  end_estimated?: boolean | number;
  duration_seconds?: number;
  message_count: number;
}