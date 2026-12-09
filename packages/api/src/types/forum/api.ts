/**
 * 后端 forum 域接口返回 JDBC 行（Map），字段见 ForumApi.java 系列，前端按需读取。
 */
export type ForumRows = any;
export type ForumDetail = Record<string, any>;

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