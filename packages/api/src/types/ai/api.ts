/**
 * ai 域返回类型，字段与后端 AiApi.java / AiVoiceApi.java / ExhibitAi.java 对应。
 * Java record 序列化字段名为组件名（camelCase）；JDBC 行字段名与 SQL 列名一致。
 */

/** GET /ai/events 可选会议（events 表部分列）。 */
export interface AiEvent {
  id: number;
  title: string;
  place: string;
  starts: string;
  ends: string;
}

/** GET /ai/voice/status 语音服务状态。 */
export interface VoiceStatus {
  transcribe: boolean;
  synthesize: boolean;
}

/** AiKnowledge.Source：回答引用的资料来源。 */
export interface AiSource {
  id: string;
  kind: string;
  title: string;
  excerpt: string;
  url: string;
}

/** POST /ai/ask 答复（AiApi.Reply record）。 */
export interface AskReply {
  mode: string;
  answer: string;
  sources: AiSource[];
  notice: string;
  model: string;
  replyId: string | null;
  suggestions: string[];
}

/** POST /exhibitor/ai 展商助手答复；refused 分支不含 sources。 */
export interface ExhibitorAiReply {
  mode: string;
  answer: string;
  sources?: AiSource[];
}

/** 提问请求体（POST /ai/ask）。 */
export interface AskRequest {
  question: string;
  eventId: number | null;
  history: Array<{ question: string; answer: string }>;
  conversationId?: string | null;
}

/** 语音合成请求体（POST /ai/voice/synthesize）。 */
export interface SynthesizeRequest {
  replyId: string;
}

/** 展商助手请求体（POST /exhibitor/ai）。 */
export interface ExhibitorAiRequest {
  question: string;
}
export interface Conversation {
  id: string;
  title: string;
}

export interface SavedAnswer {
  question: string;
  eventId: number | null;
  reply: AskReply;
}