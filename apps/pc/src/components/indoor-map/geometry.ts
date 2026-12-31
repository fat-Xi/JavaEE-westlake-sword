import type { map as MapModel } from "api/types";

/** 米制坐标点：1 单位 = 1 米，与楼层 viewBox 同一坐标系。 */
export interface MeterPoint {
  x: number;
  y: number;
}

/** 换算后的几何：百分比坐标已按楼层米制尺寸展开。 */
export interface MeterGeometry {
  type: MapModel.GeometryType;
  points: MeterPoint[];
  /** 朝向角（度，0-360，顺时针，0 指向 +x）；只有点位型图元会带。 */
  angle: number;
}

/** 渲染用图元：原始行 + 已换算几何。 */
export interface RenderShape {
  shape: MapModel.Shape;
  geometry: MeterGeometry;
}

function isPair(value: unknown): value is [number, number] {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    typeof value[0] === "number" &&
    typeof value[1] === "number"
  );
}

function isType(value: unknown): value is MapModel.GeometryType {
  return value === "polygon" || value === "segment" || value === "point";
}

/** 朝向角守卫：非有限数或越界一律视为 0，不让脏数据把图元转飞。 */
function readAngle(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  const normalized = ((value % 360) + 360) % 360;
  return normalized;
}

/**
 * 解析图元几何并把百分比换算成米。后端写入时已校验结构与范围，
 * 这里仍做结构守卫：单条脏数据不应让整层渲染抛异常。
 */
export function parseGeometry(
  raw: string,
  widthMeters: number,
  depthMeters: number
): MeterGeometry | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const record = parsed as { type?: unknown; points?: unknown; angle?: unknown };
  if (!isType(record.type)) return null;
  if (!Array.isArray(record.points)) return null;
  const points: MeterPoint[] = [];
  for (const item of record.points) {
    if (!isPair(item)) return null;
    points.push({ x: (item[0] / 100) * widthMeters, y: (item[1] / 100) * depthMeters });
  }
  if (points.length === 0) return null;
  return { type: record.type, points, angle: readAngle(record.angle) };
}

/** 多边形路径（闭合）。 */
export function polygonPath(points: MeterPoint[]): string {
  const head = points[0];
  if (!head) return "";
  const body = points
    .slice(1)
    .map((point) => `L ${point.x} ${point.y}`)
    .join(" ");
  return `M ${head.x} ${head.y} ${body} Z`;
}

/** 线段路径（不闭合）。 */
export function segmentPath(points: MeterPoint[]): string {
  const head = points[0];
  if (!head) return "";
  const rest = points
    .slice(1)
    .map((point) => `L ${point.x} ${point.y}`)
    .join(" ");
  return `M ${head.x} ${head.y} ${rest}`;
}

/** 多边形质心用顶点平均值：室内图元都是凸形，平均值足够定位文字与徽标。 */
export function centerOf(points: MeterPoint[]): MeterPoint {
  if (points.length === 0) return { x: 0, y: 0 };
  let x = 0;
  let y = 0;
  for (const point of points) {
    x += point.x;
    y += point.y;
  }
  return { x: x / points.length, y: y / points.length };
}