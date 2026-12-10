import type * as Forum from "../../types/forum";
import { BaseService } from "../../utils";

export default class ForumService<T> extends BaseService<T> {
  /** 广场话题列表。 */
  Topics(options?: T): Promise<Forum.ForumTopic[]> {
    return this.request(
      { url: this.genBaseURL("/forum/topics"), method: "GET" },
      options
    );
  }

  /** 广场信息流（分页、排序、话题、搜索、范围）。 */
  Posts(params: Forum.ForumPostsQuery, options?: T): Promise<{ rows: Forum.ForumPost[]; total: number; page: number }> {
    return this.request(
      { url: this.genBaseURL("/forum/posts"), method: "GET", params },
      options
    );
  }

  /** 发帖可关联的会议列表。 */
  Events(options?: T): Promise<Forum.ForumEvent[]> {
    return this.request(
      { url: this.genBaseURL("/forum/events"), method: "GET" },
      options
    );
  }

  /** 我的广场数据（发帖、点赞、收藏、关注、粉丝、屏蔽）。 */
  Mine(options?: T): Promise<Forum.ForumMine> {
    return this.request(
      { url: this.genBaseURL("/forum/mine"), method: "GET" },
      options
    );
  }

  /** 帖子详情。 */
  Post(id: number, options?: T): Promise<Forum.ForumPost> {
    return this.request(
      { url: this.genBaseURL(`/forum/posts/${id}`), method: "GET" },
      options
    );
  }

  /** 帖子评论（分页）。 */
  Comments(id: number, page: number, options?: T): Promise<{ rows: Forum.ForumComment[]; total: number }> {
    return this.request(
      {
        url: this.genBaseURL(`/forum/posts/${id}/comments`),
        method: "GET",
        params: { page }
      },
      options
    );
  }

  /** 发帖或编辑帖子（id 为空时 POST 新建，否则 PUT 更新）。 */
  SavePost(id: number | null, req: Forum.SavePostRequest, options?: T): Promise<void> {
    return this.request(
      {
        url: this.genBaseURL(id == null ? "/forum/posts" : `/forum/posts/${id}`),
        method: id == null ? "POST" : "PUT",
        data: req
      },
      options
    );
  }

  /** 撤回帖子。 */
  WithdrawPost(id: number, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/forum/posts/${id}/withdraw`), method: "POST" },
      options
    );
  }

  /** 删除帖子。 */
  DeletePost(id: number, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/forum/posts/${id}`), method: "DELETE" },
      options
    );
  }

  /** 设置与作者的关系（关注/屏蔽）。 */
  SetRelation(id: number, req: Forum.ActionRequest, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/forum/authors/${id}/relation`), method: "POST", data: req },
      options
    );
  }

  /** 帖子互动动作（点赞/收藏/不感兴趣）。 */
  PostAction(id: number, req: Forum.ActionRequest, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/forum/posts/${id}/action`), method: "POST", data: req },
      options
    );
  }

  /** 举报帖子。 */
  ReportPost(id: number, req: Forum.ReportRequest, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/forum/posts/${id}/report`), method: "POST", data: req },
      options
    );
  }

  /** 发表评论。 */
  AddComment(postId: number, req: Forum.CommentRequest, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/forum/posts/${postId}/comments`), method: "POST", data: req },
      options
    );
  }

  /** 删除评论。 */
  DeleteComment(id: number, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/forum/comments/${id}`), method: "DELETE" },
      options
    );
  }

  /** 广场运营聚合数据（待审、举报等）。 */
  Admin(options?: T): Promise<Forum.ForumAdmin> {
    return this.request(
      { url: this.genBaseURL("/forum/admin"), method: "GET" },
      options
    );
  }

  /** 审核帖子。 */
  ReviewPost(id: number, req: Forum.ReviewPostRequest, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/forum/admin/posts/${id}/review`), method: "POST", data: req },
      options
    );
  }

  /** 处理举报（删除或保留）。 */
  ResolveReport(id: number, req: Forum.ResolveReportRequest, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/forum/admin/reports/${id}`), method: "POST", data: req },
      options
    );
  }

  /** 帖子运营（置顶/加精/删除）。 */
  ModeratePost(id: number, req: Forum.ModeratePostRequest, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/forum/admin/posts/${id}/moderate`), method: "POST", data: req },
      options
    );
  }

  /** 新增话题或开关话题。 */
  SaveTopic(req: Forum.TopicRequest, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL("/forum/admin/topics"), method: "POST", data: req },
      options
    );
  }
}