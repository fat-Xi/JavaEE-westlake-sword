import type * as Event from "../../types/event";
import type * as User from "../../types/user";
import { BaseService } from "../../utils";

export default class UserService<T> extends BaseService<T> {
  /** 我的通知。 */
  Notes(options?: T): Promise<User.NoteRow[]> {
    return this.request(
      { url: this.genBaseURL("/notes"), method: "GET" },
      options
    );
  }

  /** 标记通知已读。 */
  NotesRead(options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL("/notes/read"), method: "POST" },
      options
    );
  }

  /** 我的订阅。 */
  MySubs(options?: T): Promise<User.SubRow[]> {
    return this.request(
      { url: this.genBaseURL("/my/subs"), method: "GET" },
      options
    );
  }

  /** 我的议程收藏。 */
  MyPlans(options?: T): Promise<User.PlanRow[]> {
    return this.request(
      { url: this.genBaseURL("/my/plans"), method: "GET" },
      options
    );
  }

  /** 我的会议发帖。 */
  MyPosts(options?: T): Promise<User.PostMineRow[]> {
    return this.request(
      { url: this.genBaseURL("/posts/mine"), method: "GET" },
      options
    );
  }

  /** 删除社区发帖。 */
  DeleteCommunity(id: number, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/community/${id}`), method: "DELETE" },
      options
    );
  }

  /** 撤回社区发帖。 */
  WithdrawCommunity(id: number, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/community/${id}/withdraw`), method: "POST" },
      options
    );
  }

  /** 发布社区内容（签名/评论）。 */
  CreateCommunity(req: Event.CommunityPostRequest, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL("/community"), method: "POST", data: req },
      options
    );
  }

  /** 社区内容表态。 */
  CommunityReaction(id: number, req: Event.ReactionRequest, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/community/${id}/reaction`), method: "PUT", data: req },
      options
    );
  }

  /** 举报社区内容。 */
  ReportCommunity(id: number, req: Event.ReportCommunityRequest, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/community/${id}/reports`), method: "POST", data: req },
      options
    );
  }
}