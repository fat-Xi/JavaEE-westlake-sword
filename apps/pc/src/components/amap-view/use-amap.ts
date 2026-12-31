import { load } from "@amap/amap-jsapi-loader";

import { mapService } from "../../api";

import type { AMapNamespace } from "./types";

/**
 * 高德 JS API 单例加载器。
 * 高德脚本重复注入会产生多个全局实例并报「AMap 已存在」，因此整个应用共用同一个 Promise；
 * 组件卸载只销毁自己的 map 实例，绝不重置这个 Promise。
 */
let loading: Promise<AMapNamespace> | null = null;

/** 记录已下发的配置，避免每次挂载都请求一次 /geo/config。 */
let config: { jsKey: string; securityCode: string; version: string } | null = null;

declare global {
  interface Window {
    _AMapSecurityConfig?: { securityJsCode: string };
    AMap?: AMapNamespace;
  }
}

async function resolveConfig() {
  if (config) return config;
  config = await mapService.GeoConfig();
  return config;
}

/** 加载高德 JS API；并发调用共享同一个 Promise。 */
export function loadAmap(): Promise<AMapNamespace> {
  if (loading) return loading;
  loading = (async () => {
    const cfg = await resolveConfig();
    // securityJsCode 必须在脚本加载前挂到全局，否则高德会拒绝请求。
    window._AMapSecurityConfig = { securityJsCode: cfg.securityCode };
    return (await load({
      key: cfg.jsKey,
      version: cfg.version,
      plugins: ["AMap.Geolocation"]
    })) as AMapNamespace;
  })();
  // 加载失败时清空，允许用户点「重试」重新拉起，而不是把失败永久缓存。
  loading.catch(() => {
    loading = null;
    config = null;
  });
  return loading;
}
