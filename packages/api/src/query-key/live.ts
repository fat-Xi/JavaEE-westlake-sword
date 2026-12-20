export const LIVE_QUERY_KEY = {
  /** 直播状态（GET /talks/{id}/live/status） */
  STATUS: "talk-live-status",
  /** 当前直播弹幕（GET /talks/{id}/live/messages） */
  MESSAGES: "talk-live-messages",
  /** 历史直播场次（GET /talks/{id}/live/records） */
  RECORDS: "talk-live-records",
  /** 指定场次弹幕（GET /talks/{id}/live/records/{recordId}/messages） */
  RECORD_MESSAGES: "talk-live-record-messages"
} as const;