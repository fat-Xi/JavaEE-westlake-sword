import type { map as MapModel } from "api/types";

export interface FloorStackItem {
  floor: MapModel.Floor;
  /** 该层在世界坐标系中的底面高度（米）。 */
  baseY: number;
  /** 楼板厚度（米）：叠层时体量的主体，没有它每层只是一张零厚度的平面。 */
  slabHeight: number;
  /** 板顶之上的净高（米）：墙、房间等图元在这一层空间里。 */
  innerHeight: number;
  /** 该层总高 = 楼板厚度 + 净高。 */
  height: number;
}

/**
 * 每层体量相对整栋楼短边的比例：楼板厚度、板顶净高、层间空气。
 * 楼板是一块薄板，不是一块混凝土大板：取短边的 3%，三十米进深对应不到一米，
 * 与真实楼板的比例一致，屏幕上仍清晰可辨。整栋楼共用一套值。
 * 层间空气必须大于楼板自身在屏幕上的投影高度（约 `进深 * tan(仰角)`），
 * 否则上层楼板会把下层整块盖住，俯视时只看得到最上面一层。
 */
const SLAB_RATIO = 0.03;
const INNER_RATIO = 0.08;
const LAYER_GAP_RATIO = 0.36;
/** 楼体尺寸缺失时的兜底米数。 */
const SLAB_FLOOR = 1.2;
const INNER_FLOOR = 4;
const LAYER_GAP_FLOOR = 12;

/**
 * 按 `level` 由低到高叠放：每层底面高度 = 其下各层总高与层间空隙之和。
 * `level` 相同时草稿层压到正式层下方，再按 id 排保证顺序稳定：
 * 草稿是同一层的待发布副本、与正式层同名，排在上方会让人误点。
 * 每层厚度与层间间隔都取同一套固定比例——真实层高在叠层视图里没有可读的信息价值，
 * 反而会让各层厚薄不一、把层间空气压得看不出分层。
 */
/** 同层排序权重：草稿层（DRAFT）压到正式层下方。 */
function draftRank(floor: MapModel.Floor): number {
  return floor.status === "DRAFT" ? 1 : 0;
}

export function useFloorStack(floors: MapModel.Floor[]) {
  const ordered = [...floors].sort((a, b) => a.level - b.level || draftRank(a) - draftRank(b) || a.id - b.id);
  let span = Number.POSITIVE_INFINITY;
  for (const floor of ordered) {
    const width = Number(floor.width_meters) || 0;
    const depth = Number(floor.depth_meters) || 0;
    if (width > 0 && depth > 0) span = Math.min(span, width, depth);
  }
  const scaled = Number.isFinite(span);
  const slabHeight = scaled ? Math.max(span * SLAB_RATIO, SLAB_FLOOR) : SLAB_FLOOR;
  const innerHeight = scaled ? Math.max(span * INNER_RATIO, INNER_FLOOR) : INNER_FLOOR;
  const gap = scaled ? Math.max(span * LAYER_GAP_RATIO, LAYER_GAP_FLOOR) : LAYER_GAP_FLOOR;
  const height = slabHeight + innerHeight;
  const items: FloorStackItem[] = [];
  let cursor = 0;
  for (const floor of ordered) {
    items.push({ floor, baseY: cursor, slabHeight, innerHeight, height });
    cursor += height + gap;
  }
  return items;
}
