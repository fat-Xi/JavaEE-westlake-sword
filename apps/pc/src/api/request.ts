import type { ServiceOptions } from "api/utils";
import axios, {
  type AxiosError,
  type AxiosRequestConfig,
  type AxiosResponse
} from "axios";
import { HTTP_STATUS, RequestError } from "shared";

/** 兼容层请求选项：signal 用于取消，responseType 区分二进制/流式响应。 */
export type ApiOptions = {
  contentType?: string;
  keepalive?: boolean;
  signal?: AbortSignal;
  responseType?: "blob" | "stream";
};

const DEFAULT_ERROR_MESSAGE = "操作失败，请检查登录状态和输入内容";

/** 会享后端：成功直接返回业务数据，失败返回 { message } + HTTP 状态码。 */
const axiosInstance = axios.create({ withCredentials: true });

axiosInstance.interceptors.request.use((config) => {
  // 后端 WebConfig 对写请求校验该头，跨站表单无法携带，用于防跨站请求。
  config.headers["X-App-Request"] = "1";
  return config;
});

axiosInstance.interceptors.response.use(
  (response) => response,
  async (err: AxiosError) => {
    // axios 取消转成 fetch 风格的 AbortError，兼容存量组件按 name 判断取消。
    if (axios.isCancel(err)) {
      const abortError = new Error("请求已取消");
      abortError.name = "AbortError";
      throw abortError;
    }
    const status = err.response?.status ?? err.code ?? "";
    // /me 是路由守卫的探活请求，未登录返回 401 属预期，不应触发「会话结束」跳转（否则守卫会再次探活，形成循环）。
    if (
      status === HTTP_STATUS.UNAUTHORIZED &&
      !err.config?.url?.endsWith("/login") &&
      !err.config?.url?.endsWith("/me")
    ) {
      window.dispatchEvent(new Event("session-ended"));
    }
    const requestError = new RequestError(
      await errorMessage(err.response),
      status
    );
    requestError.originError = err;
    throw requestError;
  }
);

/** 从错误响应提取后端 message；二进制响应体需从 Blob 读取。 */
async function errorMessage(response?: AxiosResponse): Promise<string> {
  const data = response?.data as unknown;
  if (data instanceof Blob) {
    try {
      const text = await data.text();
      const parsed = JSON.parse(text) as { message?: unknown };
      if (typeof parsed.message === "string" && parsed.message) {
        return parsed.message;
      }
    } catch {
      /* 非 JSON 错误体，保留默认提示。 */
    }
    return DEFAULT_ERROR_MESSAGE;
  }
  if (typeof data === "object" && data !== null && "message" in data) {
    const message = (data as { message?: unknown }).message;
    if (typeof message === "string" && message) return message;
  }
  return DEFAULT_ERROR_MESSAGE;
}

/** 流式语音响应：axios/XHR 无法逐块读取，保留 fetch 的 ReadableStream。 */
async function streamRequest(
  path: string,
  method: string,
  data: unknown,
  signal?: AbortSignal
): Promise<ReadableStream> {
  const isFile = data instanceof FormData;
  const headers: Record<string, string> = { "X-App-Request": "1" };
  if (!isFile) headers["Content-Type"] = "application/json";
  const response = await fetch("/api" + path, {
    method,
    credentials: "same-origin",
    signal,
    headers,
    body:
      data === undefined
        ? undefined
        : isFile
          ? data
          : JSON.stringify(data)
  });
  if (!response.ok) {
    const text = await response.text();
    let body: { message?: string } = {};
    try {
      body = text ? JSON.parse(text) : {};
    } catch {
      /* 非 JSON 错误体，保留默认提示。 */
    }
    if (response.status === HTTP_STATUS.UNAUTHORIZED && path !== "/login") {
      window.dispatchEvent(new Event("session-ended"));
    }
    throw new RequestError(
      body.message || DEFAULT_ERROR_MESSAGE,
      response.status
    );
  }
  if (!response.body) {
    throw new RequestError("响应流不可用", response.status);
  }
  return response.body;
}

/** 供 Service 注入的 request：成功解包 response.data（即业务数据）。 */
export const request: ServiceOptions<AxiosRequestConfig>["request"] = async (
  req,
  options
) => {
  const { data: body } = await axiosInstance({
    url: req.url,
    method: req.method,
    params: req.params,
    data: req.data,
    headers: req.headers,
    ...options
  });
  return body;
};

/**
 * 存量组件的统一请求入口（兼容原 api.js 签名）。
 * 默认返回后端业务数据（对象/数组），responseType 为 "blob"/"stream" 时
 * 分别返回 Blob/ReadableStream，返回类型随 responseType 动态变化，调用方需自行收窄。
 */
export async function api(
  path: string,
  method = "GET",
  data?: unknown,
  options: ApiOptions = {}
): Promise<unknown> {
  const { signal, responseType } = options;
  if (responseType === "stream") {
    return streamRequest(path, method, data, signal);
  }
  if (options.keepalive) {
    const response = await fetch("/api" + path, {
      method, signal, keepalive: true, credentials: "same-origin",
      headers: { "X-App-Request": "1", "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    if (!response.ok) throw new RequestError("结束直播失败", response.status);
    return;
  }
  const response = await axiosInstance.request({
    headers: options.contentType ? { "Content-Type": options.contentType } : undefined,
    url: "/api" + path,
    method,
    data,
    signal,
    responseType
  });
  return response.data;
}