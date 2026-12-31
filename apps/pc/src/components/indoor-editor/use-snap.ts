import type { MeterPoint } from "../indoor-map/geometry";

/** 画布世界尺寸（米），与楼层 viewBox 同一坐标系。 */
export interface WorldSize {
  width: number;
  height: number;
}

/** 吸附网格步长（米）。 */
export const GRID_STEP = 1;
/** 门吸附墙段的容差（米）：超出即认为没点在墙上。 */
export const WALL_TOLERANCE = 4;
/** 门洞默认宽度（米）。 */
export const DOOR_WIDTH = 1.4;

/** 墙段上的投影结果。 */
export interface WallHit {
  point: MeterPoint;
  distance: number;
  a: MeterPoint;
  b: MeterPoint;
}

export function clampWorld(point: MeterPoint, world: WorldSize): MeterPoint {
  return {
    x: Math.min(Math.max(point.x, 0), world.width),
    y: Math.min(Math.max(point.y, 0), world.height)
  };
}

/** 落点先夹在楼层范围内，再吸附到 1 米网格。 */
export function snapPoint(point: MeterPoint, world: WorldSize, enabled: boolean): MeterPoint {
  const clamped = clampWorld(point, world);
  if (!enabled) return clamped;
  return {
    x: Math.round(clamped.x / GRID_STEP) * GRID_STEP,
    y: Math.round(clamped.y / GRID_STEP) * GRID_STEP
  };
}

function projectOnSegment(p: MeterPoint, a: MeterPoint, b: MeterPoint): WallHit {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = dx * dx + dy * dy;
  if (length <= 0) {
    return { point: { x: a.x, y: a.y }, distance: Math.hypot(p.x - a.x, p.y - a.y), a, b };
  }
  const t = Math.min(Math.max(((p.x - a.x) * dx + (p.y - a.y) * dy) / length, 0), 1);
  const point = { x: a.x + dx * t, y: a.y + dy * t };
  return { point, distance: Math.hypot(p.x - point.x, p.y - point.y), a, b };
}

/** 最近的墙段；超出容差返回 null——门必须贴在墙上，否则门洞会悬空。 */
export function nearestWall(
  point: MeterPoint,
  walls: MeterPoint[][],
  tolerance = WALL_TOLERANCE
): WallHit | null {
  let best: WallHit | null = null;
  for (const wall of walls) {
    const a = wall[0];
    const b = wall[1];
    if (!a || !b) continue;
    const hit = projectOnSegment(point, a, b);
    if (!best || hit.distance < best.distance) best = hit;
  }
  if (!best || best.distance > tolerance) return null;
  return best;
}

/** 门洞：以落点投影为中心沿墙截取一段，长度不超过墙段本身。 */
export function doorSegment(hit: WallHit, width = DOOR_WIDTH): MeterPoint[] {
  const { a, b, point } = hit;
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (length <= 0) return [];
  const span = Math.min(width, length);
  const ux = (b.x - a.x) / length;
  const uy = (b.y - a.y) / length;
  const t = (point.x - a.x) * ux + (point.y - a.y) * uy;
  const start = Math.min(Math.max(t - span / 2, 0), length - span);
  const end = start + span;
  return [
    { x: a.x + ux * start, y: a.y + uy * start },
    { x: a.x + ux * end, y: a.y + uy * end }
  ];
}
