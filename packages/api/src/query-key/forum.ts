export const FORUM_QUERY_KEY = {
  /** 广场话题列表（GET /forum/topics） */
  TOPICS: "forum-topics",
  /** 广场信息流（GET /forum/posts） */
  FEED: "forum-feed",
  /** 发帖可选会议（GET /forum/events） */
  EVENTS: "forum-events",
  /** 我的广场数据（GET /forum/mine） */
  MINE: "forum-mine",
  /** 帖子详情（GET /forum/posts/{id}） */
  POST: "forum-post",
  /** 帖子评论（GET /forum/posts/{id}/comments） */
  COMMENTS: "forum-comments",
  /** 广场运营数据（GET /forum/admin） */
  ADMIN: "forum-admin"
} as const;