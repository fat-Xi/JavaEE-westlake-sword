import type * as Admin from "../../types/admin";
import { BaseService } from "../../utils";

export default class AdminService<T> extends BaseService<T> {
  /** 管理端工作台聚合数据（用户、会议、互动、提问、发帖、举报、签到、日志、访问统计）。 */
  Desk(options?: T): Promise<Admin.DeskResponse> {
    return this.request(
      { url: this.genBaseURL("/admin/desk"), method: "GET" },
      options
    );
  }

  /** 管理端运营分析（活跃时长、访问量、报名、签到、问卷、角色分布等）。 */
  Analytics(options?: T): Promise<Admin.AnalyticsResponse> {
    return this.request(
      { url: this.genBaseURL("/admin/analytics"), method: "GET" },
      options
    );
  }

  /** 审核账户（通过/驳回）。 */
  ReviewAccount(id: number, req: Admin.ReviewRequest, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/admin/users/${id}/review`), method: "POST", data: req },
      options
    );
  }

  /** 删除账户（保留历史业务记录）。 */
  DeleteUser(id: number, req: Admin.DeleteUserRequest, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/admin/users/${id}/delete`), method: "POST", data: req },
      options
    );
  }

  /** 审核会议申请（通过/驳回）。 */
  ReviewMeeting(requestId: number, req: Admin.ReviewRequest, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/exhibit-review/meetings/${requestId}`), method: "POST", data: req },
      options
    );
  }

  /** 审核展商互动（签到申请、投票、展商回答）。 */
  ReviewInteraction(sourceId: number, req: Admin.ReviewRequest, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/exhibit-review/interactions/${sourceId}`), method: "POST", data: req },
      options
    );
  }

  /** 审核参会者提问。 */
  ReviewQuestion(sourceId: number, req: Admin.ReviewRequest, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/review/questions/${sourceId}`), method: "POST", data: req },
      options
    );
  }

  /** 审核签名/评论发帖。 */
  ReviewPost(sourceId: number, req: Admin.ReviewRequest, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/review/posts/${sourceId}`), method: "POST", data: req },
      options
    );
  }

  /** 处理评论举报（保留或删除）。 */
  ResolveCommentReport(reportId: number, req: Admin.ResolveCommentReportRequest, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/review/comment-reports/${reportId}`), method: "PUT", data: req },
      options
    );
  }

  /** 删除已发布评论及其回复。 */
  DeletePost(id: number, req: Admin.DeletePostRequest, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/review/posts/${id}`), method: "DELETE", data: req },
      options
    );
  }

  /** 更新提问状态（精选/关闭）。 */
  UpdateQuestionState(sourceId: number, req: Admin.UpdateQuestionStateRequest, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/review/questions/${sourceId}/state`), method: "PUT", data: req },
      options
    );
  }

  /** 审核参会报名。 */
  ReviewJoin(id: number, req: Admin.ReviewRequest, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/admin/joins/${id}`), method: "POST", data: req },
      options
    );
  }

  /** 发布议程签到。 */
  PublishAttendance(req: Admin.PublishAttendanceRequest, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL("/attendance"), method: "POST", data: req },
      options
    );
  }

  /** 查询签到场次核销结果。 */
  QueryAttendanceResults(id: number, options?: T): Promise<Admin.AttendanceResultsResponse> {
    return this.request(
      { url: this.genBaseURL(`/attendance/${id}/results`), method: "GET" },
      options
    );
  }

  /** 页面访问埋点。 */
  Visit(req: Admin.VisitRequest, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL("/visits"), method: "POST", data: req },
      options
    );
  }
}