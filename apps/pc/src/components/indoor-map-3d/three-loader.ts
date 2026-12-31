import type { BufferGeometry } from "three";

/** three 及其按需子模块的集合：一次动态加载后全局复用。 */
export interface ThreeBundle {
  three: typeof import("three");
  OrbitControls: typeof import("three/examples/jsm/controls/OrbitControls.js")["OrbitControls"];
  CSS2DRenderer: typeof import("three/examples/jsm/renderers/CSS2DRenderer.js")["CSS2DRenderer"];
  CSS2DObject: typeof import("three/examples/jsm/renderers/CSS2DRenderer.js")["CSS2DObject"];
  mergeGeometries: typeof import("three/examples/jsm/utils/BufferGeometryUtils.js")["mergeGeometries"];
}

let cached: Promise<ThreeBundle> | null = null;

/**
 * 动态加载 three：vite 会把它拆成独立 chunk，2D 页面永不下载。
 * 失败时清空缓存，允许重试。
 */
export function loadThree(): Promise<ThreeBundle> {
  if (!cached) {
    cached = (async () => {
      const [three, orbit, label, utils] = await Promise.all([
        import("three"),
        import("three/examples/jsm/controls/OrbitControls.js"),
        import("three/examples/jsm/renderers/CSS2DRenderer.js"),
        import("three/examples/jsm/utils/BufferGeometryUtils.js")
      ]);
      return {
        three,
        OrbitControls: orbit.OrbitControls,
        CSS2DRenderer: label.CSS2DRenderer,
        CSS2DObject: label.CSS2DObject,
        mergeGeometries: utils.mergeGeometries
      };
    })();
    cached = cached.catch((error: unknown) => {
      cached = null;
      throw error;
    });
  }
  return cached;
}

/** 合批：全部先转成非索引几何，保证属性集一致，否则 merge 返回 null。 */
export function mergeAll(bundle: ThreeBundle, geometries: BufferGeometry[]): BufferGeometry | null {
  if (geometries.length === 0) return null;
  const normalized = geometries.map((geometry) =>
    geometry.index ? geometry.toNonIndexed() : geometry
  );
  if (normalized.length === 1) return normalized[0] ?? null;
  return bundle.mergeGeometries(normalized, false);
}
