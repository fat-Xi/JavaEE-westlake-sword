import type { AxiosError } from "axios";

/** 请求错误：message 取后端 { message } 或网络错误提示，status 记录 HTTP 状态码。 */
export class RequestError extends Error {
  public override message: string;
  public status: number | string;
  public originError: unknown = null;

  constructor(message: string, status: number | string) {
    super(message);
    this.name = "RequestError";
    this.message = message;
    this.status = status;
  }

  static fromAxiosError(err: AxiosError): RequestError {
    return new RequestError(
      "网络异常，请稍后重试",
      err.response?.status ?? err.code ?? ""
    );
  }
}