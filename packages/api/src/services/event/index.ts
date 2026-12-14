import type * as Event from "../../types/event";
import { BaseService } from "../../utils";

export default class EventService<T> extends BaseService<T> {
  /** 活动列表。 */
  Events(options?: T): Promise<Event.Event[]> {
    return this.request(
      { url: this.genBaseURL("/events"), method: "GET" },
      options
    );
  }

  LiveEvents(options?: T): Promise<number[]> {
    return this.request({ url: this.genBaseURL("/events/live"), method: "GET" }, options);
  }

  /** 活动汇总（首页总览）。 */
  EventsSummary(options?: T): Promise<Event.EventSummary> {
    return this.request(
      { url: this.genBaseURL("/events/summary"), method: "GET" },
      options
    );
  }

  /** 活动详情。 */
  EventDetail(id: number, options?: T): Promise<Event.EventDetail> {
    return this.request(
      { url: this.genBaseURL(`/events/${id}`), method: "GET" },
      options
    );
  }

  /** 会议列表（工作人员视角）。 */
  Meetings(options?: T): Promise<Event.Event[]> {
    return this.request(
      { url: this.genBaseURL("/meetings"), method: "GET" },
      options
    );
  }

  /** 会议详情。 */
  MeetingDetail(id: number, options?: T): Promise<Event.MeetingDetail> {
    return this.request(
      { url: this.genBaseURL(`/meetings/${id}`), method: "GET" },
      options
    );
  }

  /** 我的报名记录。 */
  Joins(options?: T): Promise<Event.JoinRow[]> {
    return this.request(
      { url: this.genBaseURL("/joins"), method: "GET" },
      options
    );
  }

  /** 参会签到票据（GET /events/{id}/ticket）。 */
  Ticket(id: number, options?: T): Promise<Event.Ticket> {
    return this.request(
      { url: this.genBaseURL(`/events/${id}/ticket`), method: "GET" },
      options
    );
  }

  /** 活动议程。 */
  EventTalks(id: number, options?: T): Promise<Event.Talk[]> {
    return this.request(
      { url: this.genBaseURL(`/events/${id}/talks`), method: "GET" },
      options
    );
  }

  /** 我的议程收藏。 */
  EventPlans(id: number, options?: T): Promise<Event.Talk[]> {
    return this.request(
      { url: this.genBaseURL(`/events/${id}/plans`), method: "GET" },
      options
    );
  }

  /** 活动发帖。 */
  EventPosts(id: number, options?: T): Promise<Event.EventPostRow[]> {
    return this.request(
      { url: this.genBaseURL(`/events/${id}/posts`), method: "GET" },
      options
    );
  }

  /** 活动资料。 */
  EventFiles(id: number, options?: T): Promise<Event.FileRow[]> {
    return this.request(
      { url: this.genBaseURL(`/events/${id}/files`), method: "GET" },
      options
    );
  }

  /** 活动提问。 */
  EventQuestions(id: number, options?: T): Promise<Event.QuestionRow[]> {
    return this.request(
      { url: this.genBaseURL(`/events/${id}/questions`), method: "GET" },
      options
    );
  }

  /** 活动直播回放。 */
  EventMedia(id: number, options?: T): Promise<Event.MediaRow[]> {
    return this.request(
      { url: this.genBaseURL(`/events/${id}/media`), method: "GET" },
      options
    );
  }

  /** 活动问卷。 */
  EventSurveys(id: number, options?: T): Promise<Event.SurveyRow[]> {
    return this.request(
      { url: this.genBaseURL(`/events/${id}/surveys`), method: "GET" },
      options
    );
  }

  /** 活动推荐。 */
  EventRecommend(id: number, options?: T): Promise<Event.RecommendRow[]> {
    return this.request(
      { url: this.genBaseURL(`/events/${id}/recommend`), method: "GET" },
      options
    );
  }

  /** 活动投票概览。 */
  EventPollInfo(id: number, options?: T): Promise<Event.PollInfo> {
    return this.request(
      { url: this.genBaseURL(`/events/${id}/poll-info`), method: "GET" },
      options
    );
  }

  /** 活动投票列表。 */
  EventPolls(id: number, options?: T): Promise<Event.PollRow[]> {
    return this.request(
      { url: this.genBaseURL(`/events/${id}/polls`), method: "GET" },
      options
    );
  }

  /** 报名活动。 */
  JoinEvent(id: number, req: Event.JoinEventRequest, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/events/${id}/join`), method: "POST", data: req },
      options
    );
  }

  /** 取消报名。 */
  DeleteJoin(id: number, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/events/${id}/join`), method: "DELETE" },
      options
    );
  }

  /** 取消订阅。 */
  DeleteSub(id: number, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/events/${id}/sub`), method: "DELETE" },
      options
    );
  }

  /** 发起提问。 */
  CreateQuestion(req: Event.CreateQuestionRequest, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL("/questions"), method: "POST", data: req },
      options
    );
  }

  /** 收藏/取消收藏议程。 */
  TogglePlan(talkId: number, method: "POST" | "DELETE", options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/talks/${talkId}/plan`), method },
      options
    );
  }

  /** 提交问卷。 */
  VoteSurvey(id: number, req: Event.SurveyVoteRequest, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/surveys/${id}/vote`), method: "POST", data: req },
      options
    );
  }

  /** 提交投票。 */
  VotePolls(eventId: number, req: Event.PollVoteRequest, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/events/${eventId}/polls/vote`), method: "POST", data: req },
      options
    );
  }

  /** 赞同/点踩提问。 */
  QuestionAction(questionId: number, route: string, method: "POST" | "DELETE", options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/questions/${questionId}/${route}`), method },
      options
    );
  }

  /** 签到场次列表。 */
  Attendance(eventId: number, options?: T): Promise<Event.AttendanceRow[]> {
    return this.request(
      { url: this.genBaseURL("/attendance"), method: "GET", params: { eventId } },
      options
    );
  }

  /** 签到场次核销结果。 */
  AttendanceResults(id: number, options?: T): Promise<Event.AttendanceResults> {
    return this.request(
      { url: this.genBaseURL(`/attendance/${id}/results`), method: "GET" },
      options
    );
  }

  /** 扫码核销签到。 */
  Scan(req: Event.ScanRequest, options?: T): Promise<Event.ScanResult> {
    return this.request(
      { url: this.genBaseURL("/attendance/scan"), method: "POST", data: req },
      options
    );
  }
}