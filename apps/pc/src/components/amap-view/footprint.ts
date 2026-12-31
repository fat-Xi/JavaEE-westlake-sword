/** 后端 `footprint` 的多边形结构：`{ type: "polygon", points: [[lng, lat], ...] }`。 */
interface FootprintJson {
  type?: string;
  points?: unknown;
}

/** 从建筑 footprint 读出轮廓经纬度点；脏数据一律按空数组处理。 */
export function footprintPointsOf(raw: string): [number, number][] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as FootprintJson;
    if (!Array.isArray(parsed.points)) return [];
    return parsed.points
      .map((item) => (Array.isArray(item) ? item : []))
      .filter((item): item is [number, number] => item.length >= 2)
      .map((item) => [Number(item[0]), Number(item[1])] as [number, number]);
  } catch {
    return [];
  }
}

/** 轮廓经纬度外接矩形。 */
export interface FootprintBox {
  minLng: number;
  maxLng: number;
  minLat: number;
  maxLat: number;
}

/** 外接矩形；点数不足时返回 null。 */
export function footprintBox(points: [number, number][]): FootprintBox | null {
  if (points.length < 3) return null;
  let minLng = Number.POSITIVE_INFINITY;
  let maxLng = Number.NEGATIVE_INFINITY;
  let minLat = Number.POSITIVE_INFINITY;
  let maxLat = Number.NEGATIVE_INFINITY;
  for (const [lng, lat] of points) {
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
    minLng = Math.min(minLng, lng);
    maxLng = Math.max(maxLng, lng);
    minLat = Math.min(minLat, lat);
    maxLat = Math.max(maxLat, lat);
  }
  if (minLng > maxLng || minLat > maxLat) return null;
  return { minLng, maxLng, minLat, maxLat };
}

/** 点位是否落在轮廓外接矩形内；与后端 validBuilding 的判定口径一致。 */
export function insideFootprintBox(
  points: [number, number][],
  lng: number,
  lat: number
): boolean {
  const box = footprintBox(points);
  if (!box) return false;
  return lng >= box.minLng && lng <= box.maxLng && lat >= box.minLat && lat <= box.maxLat;
}

/**
 * 点位是否落在轮廓多边形内（射线法）。
 * 后端只按外接矩形粗校验，这里按真实多边形判定，
 * 才能在描点阶段就看出「定位点选到了隔壁楼」。
 */
export function insideFootprint(
  points: [number, number][],
  lng: number,
  lat: number
): boolean {
  if (points.length < 3) return false;
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i];
    const b = points[j];
    if (!a || !b) continue;
    const cross = (lat > a[1]) !== (lat > b[1]);
    if (cross && lng < ((b[0] - a[0]) * (lat - a[1])) / (b[1] - a[1]) + a[0]) {
      inside = !inside;
    }
  }
  return inside;
}

/** 每度经/纬对应的米数近似：经度随纬度收缩，纬度固定。 */
const METER_PER_LNG = 111320;
const METER_PER_LAT = 110574;

/** 轮廓换算成楼层米制尺寸与米制点位（原点在轮廓外接矩形左上角，y 轴向下）。 */
export interface FootprintMetrics {
  /** 外接矩形东西向长度（米），对应楼层面宽 */
  width: number;
  /** 外接矩形南北向长度（米），对应楼层进深 */
  depth: number;
  /** 轮廓顶点换算后的米制坐标，可直接写进图元几何 */
  points: [number, number][];
}

/** 轮廓 → 米制尺寸；点数不足或退化（零面积）时 width/depth 为 0。 */
export function footprintMetrics(points: [number, number][]): FootprintMetrics {
  const box = footprintBox(points);
  if (!box) return { width: 0, depth: 0, points: [] };
  const midLat = (box.minLat + box.maxLat) / 2;
  const lngMeter = METER_PER_LNG * Math.cos((midLat * Math.PI) / 180);
  const width = (box.maxLng - box.minLng) * lngMeter;
  const depth = (box.maxLat - box.minLat) * METER_PER_LAT;
  const meters = points.map(
    ([lng, lat]) =>
      [(lng - box.minLng) * lngMeter, (box.maxLat - lat) * METER_PER_LAT] as [number, number]
  );
  return { width, depth, points: meters };
}

/** 建筑轮廓：在地图上高亮的一圈范围，与 POI 定位点互补。 */
export interface FootprintArea {
  /** 建筑 id，用于区分不同多边形 */
  id: number;
  /** 建筑名称，鼠标悬停或点击时展示 */
  name: string;
  /** 轮廓经纬度点（GCJ-02） */
  points: [number, number][];
  /** 高德 POI 点位（GCJ-02）；null 表示旧数据尚未选点，此时只有轮廓没有定位点 */
  poi?: [number, number] | null;
}

/** POI 点位是否可用：旧数据存 0 或 null，拿去画 Marker 会让高德抛错并中断整段渲染。 */
export function poiPointOf(lng: number, lat: number): [number, number] | null {
  if (!Number.isFinite(lng) || !Number.isFinite(lat) || lng === 0 || lat === 0) return null;
  return [lng, lat];
}