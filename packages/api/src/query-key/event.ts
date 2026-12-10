export const EVENT_QUERY_KEY = {
  /** 活动列表（GET /events） */
  LIST: "events",
  /** 活动汇总（GET /events/summary） */
  SUMMARY: "events-summary",
  /** 活动详情（GET /events/{id}） */
  DETAIL: "event",
  /** 会议列表（GET /meetings，工作人员视角） */
  MEETINGS: "meetings",
  /** 会议详情（GET /meetings/{id}） */
  MEETING: "meeting",
  /** 我的报名记录（GET /joins） */
  JOINS: "joins",
  /** 我的报名票据（GET /joins 派生） */
  MY_JOINS: "my-joins",
  /** 活动议程（GET /events/{id}/talks） */
  TALKS: "event-talks",
  /** 活动议程收藏（GET /events/{id}/plans） */
  PLANS: "event-plans",
  /** 活动发帖（GET /events/{id}/posts） */
  POSTS: "event-posts",
  /** 活动资料（GET /events/{id}/files） */
  FILES: "event-files",
  /** 活动提问（GET /events/{id}/questions） */
  QUESTIONS: "event-questions",
  /** 活动直播回放（GET /events/{id}/media） */
  MEDIA: "event-media",
  /** 活动问卷（GET /events/{id}/surveys） */
  SURVEYS: "event-surveys",
  /** 活动推荐（GET /events/{id}/recommend） */
  RECOMMEND: "event-recommend",
  /** 活动投票概览（GET /events/{id}/poll-info） */
  POLL_INFO: "event-poll-info",
  /** 活动投票列表（GET /events/{id}/polls） */
  POLLS: "event-polls",
  /** 签到场次（GET /attendance） */
  ATTENDANCE: "attendance",
  /** 签到场次（GET /attendance，工作人员工作台） */
  CHECKIN_SESSIONS: "checkin-sessions",
  /** 签到核销结果（GET /attendance/{id}/results） */
  CHECKIN_RESULTS: "checkin-results"
} as const;