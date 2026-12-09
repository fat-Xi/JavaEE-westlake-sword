/** 后端 ai 域接口返回 JDBC 行。 */
export type AiRows = any;

/** 提问请求体（POST /ai/ask）。 */
export interface AskRequest {
  question: string;
  eventId: number | null;
  history: Array<{ question: string; answer: string }>;
}

/** 语音合成请求体（POST /ai/voice/synthesize）。 */
export interface SynthesizeRequest {
  replyId: number;
}

/** 展商助手请求体（POST /exhibitor/ai）。 */
export interface ExhibitorAiRequest {
  question: string;
}