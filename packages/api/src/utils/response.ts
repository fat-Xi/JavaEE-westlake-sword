/** 后端统一错误响应体（Errors.java 的 @RestControllerAdvice 返回 { message }）。 */
export interface ErrorResp {
  message?: string;
}