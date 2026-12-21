import type * as Ai from "../../types/ai";
import { BaseService } from "../../utils";

export default class AiService<T> extends BaseService<T> {
  conversations(): Promise<Ai.Conversation[]> {
    return this.request({
      url: this.genBaseURL("/ai/conversations"),
      method: "GET",
    });
  }

  messages(id: string): Promise<Ai.SavedAnswer[]> {
    return this.request({
      url: this.genBaseURL(`/ai/conversations/${id}`),
      method: "GET",
    });
  }

  create(title: string): Promise<Ai.Conversation> {
    return this.request({
      url: this.genBaseURL("/ai/conversations"),
      method: "POST",
      data: { title },
    });
  }

  rename(id: string, title: string): Promise<void> {
    return this.request({
      url: this.genBaseURL(`/ai/conversations/${id}`),
      method: "PUT",
      data: { title },
    });
  }

  removeSelected(ids: string[]): Promise<number> {
    return this.request({
      url: this.genBaseURL("/ai/conversations/delete"),
      method: "POST",
      data: ids,
    });
  }

  remove(id: string): Promise<void> {
    return this.request({
      url: this.genBaseURL(`/ai/conversations/${id}`),
      method: "DELETE",
    });
  }

  /** AI 助手可选会议列表。 */
  Events(options?: T): Promise<Ai.AiEvent[]> {
    return this.request(
      { url: this.genBaseURL("/ai/events"), method: "GET" },
      options,
    );
  }

  /** 语音服务状态。 */
  VoiceStatus(options?: T): Promise<Ai.VoiceStatus> {
    return this.request(
      { url: this.genBaseURL("/ai/voice/status"), method: "GET" },
      options,
    );
  }

  /** 提问（返回答复与语音 replyId）。 */
  Ask(req: Ai.AskRequest, options?: T): Promise<Ai.AskReply> {
    return this.request(
      { url: this.genBaseURL("/ai/ask"), method: "POST", data: req },
      options,
    );
  }

  /** 语音合成（blob 降级路径，流式在 voice/playback.ts 用 fetch）。 */
  Synthesize(req: Ai.SynthesizeRequest, options?: T): Promise<Blob> {
    return this.request(
      {
        url: this.genBaseURL("/ai/voice/synthesize"),
        method: "POST",
        data: req,
      },
      options,
    );
  }
}
