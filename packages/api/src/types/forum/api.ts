/**
 * forum 域行类型，字段与后端 ForumApi.java 中各接口 SQL 的 SELECT 列一一对应。
 * 后端直接返回 JDBC 行（Map），键名与 SQL 列名一致（snake_case）。
 */

/** 待审修订内容（ForumApi.Form record 序列化）。 */
export interface ForumDraft {
  title: string;
  body: string;
  images: string[];
  topicId: number;
  eventId: number | null;
}

/** 广场帖子（GET /forum/posts、/forum/posts/{id}、/forum/mine 等）。 */
export interface ForumPost {
  id: number;
  user_id: number;
  title: string;
  body: string;
  images: string[];
  topic_id: number;
  event_id: number | null;
  status: string;
  /** 仅本人视角返回（其余接口已移除），内容为待审修订 JSON。 */
  draft?: ForumDraft | null;
  reason?: string;
  views: number;
  pin_until: string | null;
  featured: boolean;
  created: string;
  updated: string;
  topic: string;
  nick: string;
  avatar: string;
  author_role: string;
  event_title: string | null;
  likes: number;
  saves: number;
  comments: number;
  liked: boolean;
  saved: boolean;
  following: boolean;
  editing: boolean;
}

/** 广场评论（GET /forum/posts/{id}/comments）。 */
export interface ForumComment {
  id: number;
  post_id: number;
  user_id: number;
  parent_id?: number | null;
  body: string;
  status: string;
  created: string;
  nick: string;
  avatar: string;
  reply_to?: string | null;
}

/** 广场话题（GET /forum/topics）。 */
export interface ForumTopic {
  id: number;
  name: string;
  active: boolean;
  posts: number;
  likes: number;
  comments: number;
}

/** 发帖可关联的会议（GET /forum/events）。 */
export interface ForumEvent {
  id: number;
  title: string;
}

/** 我的评论（/forum/mine.comments）。 */
export interface ForumMineComment extends ForumComment {
  title: string;
  author_id: number;
  author_nick: string;
  author_avatar: string;
  author_role: string;
}

/** 关注/屏蔽对象（/forum/mine.follows、/forum/mine.blocks）。 */
export interface ForumFollow {
  author_id: number;
  nick: string;
  avatar: string;
  role: string;
  /** 仅粉丝视角（/forum/mine.followers）返回是否已互相关注。 */
  following?: boolean;
}

/** 粉丝（/forum/mine.followers）。 */
export interface ForumFollower extends ForumFollow {
  following: boolean;
}

/** 已隐藏帖子（/forum/mine.hidden）。 */
export interface ForumHidden {
  id: number;
  title: string;
  user_id: number;
  nick: string;
  avatar: string;
  author_role: string;
  created: string;
}

/** 举报行（/forum/admin.reports）。 */
export interface ForumReport {
  id: number;
  user_id: number;
  post_id: number;
  comment_id?: number | null;
  reason: string;
  status: string;
  decision: string;
  created: string;
  title: string;
  reporter: string;
  comment_body?: string | null;
}

/** 后台话题原始行（/forum/admin.topics）。 */
export interface ForumTopicRaw {
  id: number;
  name: string;
  active: boolean;
}

/** 我的广场数据（GET /forum/mine）。 */
export interface ForumMine {
  posts: ForumPost[];
  summary: {
    likes: number;
    followers: number;
    posts: number;
  };
  comments: ForumMineComment[];
  follows: ForumFollow[];
  followers: ForumFollower[];
  blocks: ForumFollow[];
  hidden: ForumHidden[];
}

/** 广场运营聚合数据（GET /forum/admin）。 */
export interface ForumAdmin {
  pending: ForumPost[];
  reports: ForumReport[];
  topics: ForumTopicRaw[];
  stats: {
    posts: number;
    authors: number;
    comments: number;
    likes: number;
    saves: number;
    reports: number;
  };
}

/** 信息流分页查询参数（GET /forum/posts）。 */
export interface ForumPostsQuery {
  page: number;
  sort: string;
  scope: string;
  topic: number;
  q: string;
}

/** 发帖/编辑帖请求体（POST/PUT /forum/posts）。 */
export interface SavePostRequest {
  title: string;
  body: string;
  images: string[];
  topicId: number;
  eventId: number | null;
}

/** 审核帖子请求体（POST /forum/admin/posts/{id}/review）。 */
export interface ReviewPostRequest {
  pass: boolean;
  reason: string;
}

/** 处理举报请求体（POST /forum/admin/reports/{id}）。 */
export interface ResolveReportRequest {
  remove: boolean;
  reason: string;
}

/** 置顶/加精/删除运营请求体（POST /forum/admin/posts/{id}/moderate）。 */
export interface ModeratePostRequest {
  remove: boolean;
  reason: string;
  featured: boolean;
  pinUntil: string | null;
}

/** 话题新增/开关请求体（POST /forum/admin/topics）。 */
export interface TopicRequest {
  name: string;
  active: boolean;
}

/** 关注/收藏/点赞等动作请求体（POST /forum/posts/{id}/action、/forum/authors/{id}/relation）。 */
export interface ActionRequest {
  kind: string;
  enabled: boolean;
}

/** 帖子举报请求体（POST /forum/posts/{id}/report）。 */
export interface ReportRequest {
  reason: string;
  commentId: number | null;
}

/** 帖子评论请求体（POST /forum/posts/{id}/comments）。 */
export interface CommentRequest {
  body: string;
  parentId: number | null;
}