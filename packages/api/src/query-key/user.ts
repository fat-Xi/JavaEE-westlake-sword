export const USER_QUERY_KEY = {
  /** 我的通知（GET /notes） */
  NOTES: "mine-notes",
  /** 我的广场记录（GET /forum/mine） */
  FORUM: "mine-forum",
  /** 我的会议数据聚合（GET /joins、/my/subs、/my/plans、/posts/mine） */
  MY_DATA: "mine-mydata",
  /** 我的会议发帖（GET /posts/mine） */
  POSTS_MINE: "posts-mine"
} as const;