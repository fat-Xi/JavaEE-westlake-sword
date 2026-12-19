import type { AxiosError } from "axios";

/** 将任意值规范化为 Error，空值返回 undefined */
export function unknownToError(err: unknown): Error | undefined {
  if (!err) return undefined;
  if (err instanceof Error) return err;
  const message = typeof err === "string" ? err : JSON.stringify(err);
  return new Error(message);
}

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