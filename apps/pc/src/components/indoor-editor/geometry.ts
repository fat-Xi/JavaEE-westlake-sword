import type { map as MapModel } from "api/types";

import type { MeterPoint, RenderShape } from "../indoor-map/geometry";
import type { WorldSize } from "./use-snap";

/** 百分比保留三位小数：楼层最大 100 米级，精度已到毫米以下。 */
function toPercent(value: number) {
  return Math.round(value * 1000) / 1000;
}

/**
 * 米制坐标 → 后端几何 JSON。后端存百分比（0-100），
 * 与只读渲染的 parseGeometry 互为逆运算，改一处必须同时改另一处。
 * `angle` 仅对楼梯/扶梯/电梯/入口这类有向点位图元写入，缺省不带该字段。
 */
export function toShapeGeometry(
  type: MapModel.GeometryType,
  points: MeterPoint[],
  world: WorldSize,
  angle?: number
): string {
  const width = world.width > 0 ? world.width : 1;
  const height = world.height > 0 ? world.height : 1;
  const raw: [number, number][] = points.map((point) => [
    toPercent((point.x / width) * 100),
    toPercent((point.y / height) * 100)
  ]);
  if (angle === undefined) return JSON.stringify({ type, points: raw });
  return JSON.stringify({ type, points: raw, angle: Math.round(((angle % 360) + 360) % 360) });
}

/** 从已有几何 JSON 读出朝向角（度）；脏数据一律按 0 处理。 */
export function angleOfGeometry(raw: string): number {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return 0;
    const angle = (parsed as { angle?: unknown }).angle;
    if (typeof angle !== "number" || !Number.isFinite(angle)) return 0;
    return ((angle % 360) + 360) % 360;
  } catch {
    return 0;
  }
}

/**
 * 只改写已有几何的朝向，点位原样保留。
 * 转向若走「百分比 → 米 → 百分比」往返，每转一次都会带一点坐标漂移。
 */
export function withGeometryAngle(raw: string, angle: number): string {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return raw;
    const record: Record<string, unknown> = { ...(parsed as Record<string, unknown>) };
    record.angle = Math.round(((angle % 360) + 360) % 360);
    return JSON.stringify(record);
  } catch {
    return raw;
  }
}

/** 两个对角点 → 矩形四角（左上、右上、右下、左下），保证多边形不自交。 */
export function rectPoints(a: MeterPoint, b: MeterPoint): MeterPoint[] {
  const left = Math.min(a.x, b.x);
  const right = Math.max(a.x, b.x);
  const top = Math.min(a.y, b.y);
  const bottom = Math.max(a.y, b.y);
  return [
    { x: left, y: top },
    { x: right, y: top },
    { x: right, y: bottom },
    { x: left, y: bottom }
  ];
}

/** 矩形面积（平方米），用于过滤误点产生的零面积图元。 */
export function rectArea(a: MeterPoint, b: MeterPoint): number {
  return Math.abs(a.x - b.x) * Math.abs(a.y - b.y);
}

/** 点位工具在楼层内的默认名，方便 ADMIN 画完立刻能看懂。 */
export const KIND_DEFAULT_NAME: Record<MapModel.ShapeKind, string> = {
  WALL: "墙体",
  ROOM: "房间",
  BOOTH: "展位",
  DOOR: "门洞",
  STAIR: "楼梯",
  ELEVATOR: "电梯",
  ESCALATOR: "扶梯",
  RESTROOM: "洗手间",
  ENTRANCE: "入口",
  SERVICE: "服务台",
  OTHER: "设施"
};

/** 射线法判断点是否在多边形内；多边形自交也不影响常用场景的判定。 */
function insidePolygon(point: MeterPoint, polygon: MeterPoint[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    if (!a || !b) continue;
    const cross = (point.y > a.y) !== (point.y > b.y);
    if (cross && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

function distanceToSegment(point: MeterPoint, a: MeterPoint, b: MeterPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = dx * dx + dy * dy;
  if (length <= 0) return Math.hypot(point.x - a.x, point.y - a.y);
  const t = Math.min(Math.max(((point.x - a.x) * dx + (point.y - a.y) * dy) / length, 0), 1);
  return Math.hypot(point.x - (a.x + dx * t), point.y - (a.y + dy * t));
}

/**
 * 命中测试：画布坐标落到哪个图元上。
 * 点位优先（图标小、必须点准），其次线段，最后多边形；多边形按面积从小到大，
 * 让「房间里的展位」优先于「房间本身」被选中。
 *
 * 容差单位是米，调用方需按当前缩放换算成「屏幕像素容差」再传进来：
 * 固定米制容差在缩小后只剩不到 1 像素，细墙线会变得点不中。
 */
export function hitTest(
  shapes: RenderShape[],
  point: MeterPoint,
  tolerance = 1.2,
  pointTolerance = 2
): number {
  for (const item of shapes) {
    const anchor = item.geometry.points[0];
    if (item.geometry.type === "point" && anchor) {
      if (Math.hypot(point.x - anchor.x, point.y - anchor.y) <= pointTolerance) {
        return item.shape.id;
      }
    }
  }
  for (const item of shapes) {
    if (item.geometry.type !== "segment") continue;
    const a = item.geometry.points[0];
    const b = item.geometry.points[1];
    if (!a || !b) continue;
    if (distanceToSegment(point, a, b) <= tolerance) return item.shape.id;
  }
  const areas = shapes
    .filter((item) => item.geometry.type === "polygon")
    .sort((left, right) => areaOf(left.geometry.points) - areaOf(right.geometry.points));
  for (const item of areas) {
    if (insidePolygon(point, item.geometry.points)) return item.shape.id;
  }
  return 0;
}

/** 多边形面积（鞋带公式），仅用于命中排序。 */
export function areaOf(points: MeterPoint[]): number {
  let sum = 0;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i];
    const b = points[j];
    if (!a || !b) continue;
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum / 2);
}