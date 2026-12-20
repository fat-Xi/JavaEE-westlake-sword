import type * as Live from "../../types/live";
import { BaseService } from "../../utils";

export default class LiveService<T> extends BaseService<T> {
  /** 直播状态（举办方或管理员）。 */
  Status(talkId: number, options?: T): Promise<Live.LiveStatus> {
    return this.request(
      { url: this.genBaseURL(`/talks/${talkId}/live/status`), method: "GET" },
      options
    );
  }

  /** 协商推流会话；body 为浏览器生成的 SDP offer。 */
  Publish(talkId: number, offer: string, options?: T): Promise<Live.LivePublication> {
    return this.request(
      {
        url: this.genBaseURL(`/talks/${talkId}/live/publish`),
        method: "POST",
        data: offer,
        headers: { "Content-Type": "application/sdp" }
      },
      options
    );
  }

  /** 确认推流已连通，开放参会观看。 */
  Confirm(talkId: number, lease: Live.LiveLease, options?: T): Promise<void> {
    return this.request(
      {
        url: this.genBaseURL(`/talks/${talkId}/live/publish`),
        method: "PUT",
        data: lease
      },
      options
    );
  }

  /** 结束推流并关闭观看；租约不符时后端静默忽略。 */
  Stop(talkId: number, lease: Live.LiveLease, options?: T): Promise<void> {
    return this.request(
      {
        url: this.genBaseURL(`/talks/${talkId}/live/publish`),
        method: "DELETE",
        data: lease
      },
      options
    );
  }

  /** 当前直播弹幕；after 用于增量拉取。 */
  Messages(
    talkId: number,
    params: { sessionId?: number; after?: number },
    options?: T
  ): Promise<Live.LiveMessage[]> {
    return this.request(
      { url: this.genBaseURL(`/talks/${talkId}/live/messages`), method: "GET", params },
      options
    );
  }

  /** 发送弹幕；sessionId 必须与当前场次一致。 */
  SendMessage(talkId: number, req: Live.LiveMessageRequest, options?: T): Promise<void> {
    return this.request(
      {
        url: this.genBaseURL(`/talks/${talkId}/live/messages`),
        method: "POST",
        data: req
      },
      options
    );
  }

  /** 历史直播场次（举办方与管理员）。 */
  Records(talkId: number, params: { before?: number }, options?: T): Promise<Live.LiveRecord[]> {
    return this.request(
      { url: this.genBaseURL(`/talks/${talkId}/live/records`), method: "GET", params },
      options
    );
  }

  /** 指定场次的弹幕；recordId 为 0 表示旧版按议程保存的弹幕。 */
  RecordMessages(
    talkId: number,
    recordId: number,
    params: { after?: number },
    options?: T
  ): Promise<Live.LiveMessage[]> {
    return this.request(
      {
        url: this.genBaseURL(`/talks/${talkId}/live/records/${recordId}/messages`),
        method: "GET",
        params
      },
      options
    );
  }

  /** 上传议程回放（MP4/WebM，20 MB 以内）。 */
  UploadReplay(talkId: number, file: File, options?: T): Promise<void> {
    const data = new FormData();
    data.append("file", file);
    return this.request(
      { url: this.genBaseURL(`/talks/${talkId}/replay`), method: "POST", data },
      options
    );
  }
}