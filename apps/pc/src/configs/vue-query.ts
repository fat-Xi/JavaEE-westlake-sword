import { QueryCache, QueryClient, type QueryClientConfig } from "@tanstack/vue-query";

/** 全局 QueryClient 配置：默认现拉现用（staleTime 0），不缓存、不全局加载态。 */
const globalQueryClientConfig: QueryClientConfig = {
  queryCache: new QueryCache({
    onError: (err) => console.error(err)
  }),
  defaultOptions: {
    queries: {
      retry: (count, error: any) => ![401, 403].includes(Number(error?.status ?? error?.code)) && count < 1,
      staleTime: 0
    }
  }
};

export const globalQueryClient = new QueryClient(globalQueryClientConfig);