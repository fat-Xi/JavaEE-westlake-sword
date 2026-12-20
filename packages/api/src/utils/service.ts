interface RequestFnParams {
  url: string;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** 请求体：JSON 对象、FormData，或需自定义 Content-Type 的原始字符串（如 SDP）。 */
  data?: object | string;
  /** 用对象表示的 query 参数 */
  params?: object;
  /** 额外请求头，用于 SDP 等非 JSON 请求体。 */
  headers?: Record<string, string>;
}

export interface ServiceOptions<T> {
  baseURL?: string;
  request<R>(
    params: RequestFnParams,
    /** 各端请求函数需要的自定义参数（如 AxiosRequestConfig） */
    options?: T
  ): Promise<R>;
}

export abstract class BaseService<T> {
  #baseURL: string = "";
  request: ServiceOptions<T>["request"] = () => {
    throw new Error("Service.request is undefined");
  };

  constructor(options: ServiceOptions<T>) {
    this.request = options.request;
    this.#baseURL = options.baseURL ?? "";
  }

  genBaseURL(path: `/${string}`) {
    return this.#baseURL + path;
  }
}