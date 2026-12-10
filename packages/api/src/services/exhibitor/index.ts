import type * as Ai from "../../types/ai";
import type * as Exhibitor from "../../types/exhibitor";
import { BaseService } from "../../utils";

export default class ExhibitorService<T> extends BaseService<T> {
  /** 展商会议列表。 */
  Meetings(options?: T): Promise<Exhibitor.MeetingView[]> {
    return this.request(
      { url: this.genBaseURL("/exhibitor/meetings"), method: "GET" },
      options
    );
  }

  /** 新增/更新展商会议（提交审核）。 */
  SaveMeeting(req: Exhibitor.MeetingSaveRequest, options?: T): Promise<Exhibitor.SaveMeetingResult> {
    return this.request(
      { url: this.genBaseURL("/exhibitor/meetings"), method: "POST", data: req },
      options
    );
  }

  /** 撤回展商会议。 */
  WithdrawMeeting(id: number, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/exhibitor/meetings/${id}/withdraw`), method: "POST" },
      options
    );
  }

  /** 新增展商互动（kind：CHECK 签到 / POLL 投票问卷 / ANSWER 提问回答）。 */
  CreateInteraction(
    id: number,
    kind: string,
    req: Exhibitor.CreateInteractionRequest,
    options?: T
  ): Promise<void> {
    return this.request(
      {
        url: this.genBaseURL(`/exhibitor/meetings/${id}/interactions/${kind}`),
        method: "POST",
        data: req
      },
      options
    );
  }

  /** 撤回展商互动。 */
  WithdrawInteraction(id: number, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/exhibitor/interactions/${id}/withdraw`), method: "POST" },
      options
    );
  }

  /** 手动发布展商投票。 */
  ReleasePoll(id: number, poll: number, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/exhibitor/meetings/${id}/polls/${poll}/release`), method: "POST" },
      options
    );
  }

  /** 手动发布展商问卷。 */
  ReleaseSurvey(id: number, survey: number, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/exhibitor/meetings/${id}/surveys/${survey}/release`), method: "POST" },
      options
    );
  }

  /** 收藏/取消收藏展商会议议程。 */
  TogglePlan(id: number, talk: number, save: boolean, options?: T): Promise<void> {
    return this.request(
      {
        url: this.genBaseURL(`/exhibitor/meetings/${id}/plans/${talk}`),
        method: save ? "POST" : "DELETE"
      },
      options
    );
  }

  /** 展商助手问答。 */
  Ai(req: Ai.ExhibitorAiRequest, options?: T): Promise<Ai.ExhibitorAiReply> {
    return this.request(
      { url: this.genBaseURL("/exhibitor/ai"), method: "POST", data: req },
      options
    );
  }
}