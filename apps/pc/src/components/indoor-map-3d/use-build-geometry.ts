import type { BufferGeometry, Group, Material, Mesh, Object3D, Shape, Texture, Vector3 } from "three";
import type { CSS2DObject } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import type { map as MapModel } from "api/types";

import { type BoothState } from "../indoor-map/constants";
import { centerOf, type MeterPoint, type RenderShape } from "../indoor-map/geometry";
import { mergeAll, type ThreeBundle } from "./three-loader";
import type { FloorStackItem } from "./use-floor-stack";

import styles from "./index.module.scss";

/** 墙体厚度（米）：方案 §6.2 规定 0.2。 */
const WALL_THICKNESS = 0.2;
/** 房间地板片高度：不封顶，避免俯视时看见一整块屋顶。 */
const ROOM_HEIGHT = 0.15;
const BOOTH_HEIGHT = 1.2;
const POINT_HEIGHT = 1.5;
/** 钉头半径：球形深蓝头，直径 0.64m，俯视时一眼可辨。 */
const POINT_HEAD_RADIUS = 0.32;
/** 钉身高度：锥尖落在 y=0 的楼层地面，锥底接在钉头赤道，与钉头合成一枚水滴形图钉。 */
const POINT_NEEDLE_HEIGHT = POINT_HEIGHT - POINT_HEAD_RADIUS;
const DOOR_HEIGHT = 0.04;
const DOOR_WIDTH = 0.3;
const MIN_LENGTH = 0.05;
const OUTLINE_LIFT = 0.03;
const LABEL_LIFT = 0.5;
/** 层内地板相对楼板顶面的抬升量（米）：错开深度，避免共面闪烁。 */
const FLOOR_LIFT = 0.06;
/** 网格线相对层内地板的抬升量（米）：同样要错开深度，否则线会随视角明灭。 */
const GRID_LIFT = 0.03;

/** 设施类标识牌：牌面尺寸（米）与立杆参数。 */
const SIGN_BOARD_WIDTH = 1.9;
const SIGN_BOARD_HEIGHT = 0.95;
const SIGN_BOARD_THICKNESS = 0.12;
const SIGN_POST_HEIGHT = 1.3;
const SIGN_POST_RADIUS = 0.055;
/** 牌面贴图分辨率：文字够清晰，又不至于让每个标识都吃一张大纹理。 */
const SIGN_TEXTURE_WIDTH = 320;
const SIGN_TEXTURE_HEIGHT = 160;

/**
 * 有向图元的水平占地必须与 2D 的视觉占位同量级，否则 2D 上分得开的两个图元
 * 在 3D 里会撞在一起。2D 里这些图元是固定 26px 的图标（带指向箭头约 35px），
 * 百米楼层铺满画布时约合 4.3m × 5.8m——这就是 3D 体量水平占地的预算上限。
 * 因此横向尺寸一律压在这个预算内，「远看能辨」只靠加高与形体差异来换，
 * 绝不用横向放大来换。
 */

/** 楼梯：台阶数、总进深、横向宽度、总抬升高度（米）。 */
const STAIR_STEPS = 7;
const STAIR_RUN = 5.2;
const STAIR_WIDTH = 3.2;
const STAIR_HEIGHT = 3.6;

/** 扶梯：斜坡进深、抬升、宽度、扶手带厚度与高度。 */
const ESCALATOR_RUN = 5.6;
const ESCALATOR_RISE = 2.6;
const ESCALATOR_WIDTH = 2.2;
const ESCALATOR_BAND = 0.24;
const ESCALATOR_RAIL_HEIGHT = 1;

/** 电梯：轿厢边长、层高、壁厚。 */
const ELEVATOR_SIZE = 3.4;
const ELEVATOR_HEIGHT = 3.6;
const ELEVATOR_WALL = 0.18;

/** 入口朝向箭头：长度、宽度、厚度。长度沿朝向，正好落在 2D 图标的 5.8m 预算内。 */
const ARROW_LENGTH = 5.4;
const ARROW_WIDTH = 3;
const ARROW_THICKNESS = 0.26;

/**
 * 适合做成实体标识牌的设施类图元。
 * 楼梯/扶梯/电梯/入口有方向，交给各自的几何体；洗手间、服务台、其他设施
 * 用一块带厚度的立牌表达「这是什么」，比图钉更像真实空间里的东西。
 */
const SIGN_KINDS: ReadonlySet<MapModel.ShapeKind> = new Set<MapModel.ShapeKind>([
  "RESTROOM",
  "SERVICE",
  "OTHER"
]);

/** 各类标识牌的顶部色条：一眼区分功能，不必读字。 */
const SIGN_ACCENT: Partial<Record<MapModel.ShapeKind, string>> = {
  RESTROOM: "#0ea5e9",
  SERVICE: "#6366f1",
  OTHER: "#64748b"
};

const COLOR = {
  floorPlain: 0xfbfcff,
  slab: 0xdbe4f2,
  wall: 0xc9d4e6,
  room: 0xdfe9fb,
  boothIdle: 0xcdbdf8,
  boothOccupied: 0xf3b377,
  boothMaintenance: 0xcfd6e2,
  point: 0x1a365d,
  door: 0x2fa36b,
  selected: 0x7055e8,
  focus: 0xe04f4f,
  grid: 0xdfe6f2
};

const BOOTH_COLOR: Record<BoothState, number> = {
  IDLE: COLOR.boothIdle,
  OCCUPIED: COLOR.boothOccupied,
  MAINTENANCE: COLOR.boothMaintenance
};

/** 逐层构建的输入：该层图元、占用着色、是否详显层。 */
export interface FloorBuildInput {
  item: FloorStackItem;
  shapes: RenderShape[];
  /** 占用着色按图元 id 查表；展位以外的 kind 不使用。 */
  boothStates: Record<number, BoothState>;
  /** 详显层带图元文字；叠放时各层只留体块，避免标签堆成噪点。 */
  detailed: boolean;
  /**
   * 楼层名标签：叠放时整栋楼在「楼体外侧同一根竖轴」上挂一列标签，
   * 每层的锚点落在自己那层的顶面，于是标签跟着自己的层走，
   * 各层尺寸不同也不会串位；水平位置由场景按相机方位每帧重算。
   */
  floorLabel?: {
    text: string;
    /** 板顶高度（世界坐标 y）：标签贴在自己那层的板顶外沿。 */
    y: number;
    /** 楼板半宽（米）：场景按相机方位算支撑半径。 */
    halfWidth: number;
    /** 楼板半深（米）。 */
    halfDepth: number;
    /** 草稿层：标签加角标与虚线描边，与同名正式层区分。 */
    draft: boolean;
    floorId: number;
  };
  /** 点击楼层名标签：由容器切到该层单层视角。 */
  onFloorLabelClick?: (floorId: number) => void;
}

export interface FloorLabelAnchor {
  /** 标签对象：位置每帧由场景改写。 */
  label: CSS2DObject;
  /** 板顶高度（世界坐标 y）。 */
  y: number;
  /** 楼板半宽（米）：场景按相机方位算支撑半径，让标签贴住轮廓外沿。 */
  halfWidth: number;
  /** 楼板半深（米）。 */
  halfDepth: number;
}

export interface BuildResult {
  group: Group;
  /** 拾取目标：合批体块与地板片，命中后按三角面区间反查图元 id。 */
  pickables: Mesh[];
  /**
   * 楼层名标签：水平位置由场景每帧按相机方位重算，
   * 这里只交出标签对象与它该离楼体中心多远。
   */
  floorLabels: FloorLabelAnchor[];
  /**
   * 只绕 Y 轴朝向相机的标识牌：每帧由容器更新 `rotation.y`，
   * 保证牌面法线始终水平，不会随俯视角度翘起或仰倒。
   */
  billboards: Object3D[];
  bounds: { center: Vector3; radius: number };
  dispose: () => void;
}

/** 选中/定位描边的输入：与静态几何分开构建，点选时不必重建整层。 */
export interface HighlightInput {
  item: FloorStackItem;
  shapes: RenderShape[];
  selectedId: number;
  focusId: number;
}

export interface HighlightResult {
  group: Group;
  dispose: () => void;
}

/** 米制坐标 → three 平面坐标：每层以自身中心为原点。 */
function planar(point: MeterPoint, width: number, depth: number): [number, number] {
  return [point.x - width / 2, point.y - depth / 2];
}

/**
 * 形状平面用 -y 存放米制 y：挤出后整体绕 X 轴转 -90°，
 * 正好把形状平面的 y 映射回世界 +Z，且顶面法线朝上。
 */
function polygonShape(
  three: ThreeBundle["three"],
  points: MeterPoint[],
  width: number,
  depth: number
): Shape | null {
  const first = points[0];
  if (!first) return null;
  const [x, z] = planar(first, width, depth);
  const shape = new three.Shape();
  shape.moveTo(x, -z);
  for (let i = 1; i < points.length; i += 1) {
    const point = points[i];
    if (!point) continue;
    const [px, pz] = planar(point, width, depth);
    shape.lineTo(px, -pz);
  }
  return shape;
}

/**
 * 多边形挤出成体块：绕 X 轴 -90° 让挤出方向朝上，
 * 形状平面 (x, -z) 与挤出深度 d 一起变成世界 (x, d, z)。
 */
function extrudePolygon(
  three: ThreeBundle["three"],
  shape: Shape,
  height: number
): BufferGeometry {
  const geometry = new three.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
  geometry.rotateX(-Math.PI / 2);
  return geometry;
}

/** 线段挤出成盒体：按线段方向旋转，让盒体长边贴合墙走向。 */
function segmentBox(
  three: ThreeBundle["three"],
  a: MeterPoint,
  b: MeterPoint,
  width: number,
  depth: number,
  height: number,
  thickness: number,
  lift: number
): BufferGeometry | null {
  const [x1, z1] = planar(a, width, depth);
  const [x2, z2] = planar(b, width, depth);
  const dx = x2 - x1;
  const dz = z2 - z1;
  const length = Math.hypot(dx, dz);
  if (length < MIN_LENGTH) return null;
  const geometry = new three.BoxGeometry(length, height, thickness);
  geometry.rotateY(-Math.atan2(dz, dx));
  geometry.translate((x1 + x2) / 2, lift + height / 2, (z1 + z2) / 2);
  return geometry;
}

/** 多边形轮廓线：选中与定位高亮用，只对多边形图元有意义。 */
function outlineOf(
  three: ThreeBundle["three"],
  points: MeterPoint[],
  width: number,
  depth: number,
  y: number
): BufferGeometry | null {
  if (points.length < 3) return null;
  const first = points[0];
  if (!first) return null;
  const vectors = points.map((point) => {
    const [x, z] = planar(point, width, depth);
    return new three.Vector3(x, y, z);
  });
  const head = vectors[0];
  if (head) vectors.push(head.clone());
  return new three.BufferGeometry().setFromPoints(vectors);
}

/** 图元顶面高度：描边与标签都贴在其上，避免埋进体块内部。 */
function topOf(kind: MapModel.ShapeKind, wallHeight: number): number {
  if (kind === "BOOTH") return BOOTH_HEIGHT;
  if (kind === "ROOM") return ROOM_HEIGHT;
  if (kind === "WALL" || kind === "DOOR") return wallHeight;
  return POINT_HEIGHT;
}

/**
 * 牌面贴图：离屏画一张带圆角底色的文字牌。
 * 用 CanvasTexture 而不是 CSS2D，是因为需要牌面有真实厚度与受光，
 * 且贴图随牌体一起旋转，不会像 DOM 标签那样穿模。
 */
function signTexture(
  three: ThreeBundle["three"],
  title: string,
  accent: string,
  textures: Texture[]
): Texture {
  const canvas = document.createElement("canvas");
  canvas.width = SIGN_TEXTURE_WIDTH;
  canvas.height = SIGN_TEXTURE_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, SIGN_TEXTURE_WIDTH, SIGN_TEXTURE_HEIGHT);
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, SIGN_TEXTURE_WIDTH, 18);
    ctx.fillStyle = accent;
    ctx.font = "600 62px 'PingFang SC', 'Microsoft YaHei', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(title, SIGN_TEXTURE_WIDTH / 2, SIGN_TEXTURE_HEIGHT / 2 + 8);
  }
  const texture = new three.CanvasTexture(canvas);
  texture.colorSpace = three.SRGBColorSpace;
  textures.push(texture);
  return texture;
}

/**
 * 设施标识牌：一根细立杆 + 一块有厚度的牌面，牌面贴文字贴图。
 * 返回的 `billboard` 只绕 Y 轴转向相机，法线始终水平。
 */
function buildSign(
  three: ThreeBundle["three"],
  cx: number,
  cz: number,
  text: string,
  accent: string,
  geometries: BufferGeometry[],
  materials: Material[],
  textures: Texture[]
): Object3D {
  const board = new three.Group();
  board.position.set(cx, 0, cz);

  const post = new three.CylinderGeometry(SIGN_POST_RADIUS, SIGN_POST_RADIUS, SIGN_POST_HEIGHT, 12);
  post.translate(0, SIGN_POST_HEIGHT / 2, 0);
  geometries.push(post);
  const postMaterial = new three.MeshLambertMaterial({ color: 0x64748b });
  materials.push(postMaterial);
  board.add(new three.Mesh(post, postMaterial));

  const plate = new three.BoxGeometry(SIGN_BOARD_WIDTH, SIGN_BOARD_HEIGHT, SIGN_BOARD_THICKNESS);
  plate.translate(0, SIGN_POST_HEIGHT + SIGN_BOARD_HEIGHT / 2, 0);
  geometries.push(plate);
  const faceMaterial = new three.MeshLambertMaterial({ map: signTexture(three, text, accent, textures) });
  const edgeMaterial = new three.MeshLambertMaterial({ color: 0xffffff });
  materials.push(faceMaterial, edgeMaterial);
  /** 盒体六个面按材质索引分组：正面/背面贴字，四周留白边。 */
  board.add(new three.Mesh(plate, [edgeMaterial, edgeMaterial, edgeMaterial, edgeMaterial, faceMaterial, faceMaterial]));

  return board;
}

/** 有向图元的体量配色：与蓝灰墙体拉开色相与明度，叠在墙后也能认出是什么。 */
const DIRECTED_COLOR: Partial<Record<MapModel.ShapeKind, number>> = {
  STAIR: 0xd8b48a,
  ESCALATOR: 0x7fb3a8,
  ELEVATOR: 0x8d7fb0,
  ENTRANCE: 0x22c55e
};

/**
 * 朝向角 → 绕 Y 轴弧度。0° 指向 +x，顺时针与 2D 屏幕方向一致：
 * 2D 的米制 y 映射到世界 +z，因此屏幕顺时针 = 绕 Y 轴负向转。
 */
function directedRadians(angle: number): number {
  return -(angle * Math.PI) / 180;
}

/** 局部几何（原点居中、+x 为「朝前」）先按朝向转，再平移到图元锚点。 */
function placeDirected(
  geometries: BufferGeometry[],
  cx: number,
  cz: number,
  angle: number
): void {
  const radians = directedRadians(angle);
  for (const geometry of geometries) {
    if (radians !== 0) geometry.rotateY(radians);
    geometry.translate(cx, 0, cz);
  }
}

/** 楼梯：沿 +x 逐级抬升的实心台阶，远看就是一段楼梯而不是一根图钉。 */
function stairParts(three: ThreeBundle["three"]): BufferGeometry[] {
  const stepRun = STAIR_RUN / STAIR_STEPS;
  const stepRise = STAIR_HEIGHT / STAIR_STEPS;
  const parts: BufferGeometry[] = [];
  for (let i = 0; i < STAIR_STEPS; i += 1) {
    const height = stepRise * (i + 1);
    const step = new three.BoxGeometry(stepRun, height, STAIR_WIDTH);
    step.translate(-STAIR_RUN / 2 + stepRun * (i + 0.5), height / 2, 0);
    parts.push(step);
  }
  return parts;
}

/**
 * 扶梯：一条沿 +x 爬升的斜坡带 + 两侧扶手带。
 * 斜坡整体绕 Z 轴倾斜，使底端落在 y=0、顶端落在 (run, rise)。
 */
function escalatorParts(three: ThreeBundle["three"]): BufferGeometry[] {
  const slope = Math.atan2(ESCALATOR_RISE, ESCALATOR_RUN);
  const length = Math.hypot(ESCALATOR_RUN, ESCALATOR_RISE);
  const parts: BufferGeometry[] = [];
  const belt = new three.BoxGeometry(length, 0.12, ESCALATOR_WIDTH);
  belt.rotateZ(slope);
  belt.translate(0, ESCALATOR_RISE / 2, 0);
  parts.push(belt);
  const railZ = ESCALATOR_WIDTH / 2 + ESCALATOR_BAND / 2;
  for (const side of [-1, 1]) {
    const rail = new three.BoxGeometry(length, ESCALATOR_BAND, ESCALATOR_BAND);
    rail.rotateZ(slope);
    rail.translate(0, ESCALATOR_RISE / 2 + ESCALATOR_RAIL_HEIGHT, side * railZ);
    parts.push(rail);
    const skirt = new three.BoxGeometry(length, ESCALATOR_RAIL_HEIGHT, ESCALATOR_BAND);
    skirt.rotateZ(slope);
    skirt.translate(0, ESCALATOR_RISE / 2 + ESCALATOR_RAIL_HEIGHT / 2, side * railZ);
    parts.push(skirt);
  }
  return parts;
}

/** 电梯：四面围壁 + 顶板，围出一个能装人的轿厢空腔。 */
function elevatorParts(three: ThreeBundle["three"]): BufferGeometry[] {
  const parts: BufferGeometry[] = [];
  const half = ELEVATOR_SIZE / 2;
  const offset = half - ELEVATOR_WALL / 2;
  for (const side of [-1, 1]) {
    const wallX = new three.BoxGeometry(ELEVATOR_WALL, ELEVATOR_HEIGHT, ELEVATOR_SIZE);
    wallX.translate(side * offset, ELEVATOR_HEIGHT / 2, 0);
    parts.push(wallX);
    const wallZ = new three.BoxGeometry(ELEVATOR_SIZE, ELEVATOR_HEIGHT, ELEVATOR_WALL);
    wallZ.translate(0, ELEVATOR_HEIGHT / 2, side * offset);
    parts.push(wallZ);
  }
  const top = new three.BoxGeometry(ELEVATOR_SIZE, ELEVATOR_WALL, ELEVATOR_SIZE);
  top.translate(0, ELEVATOR_HEIGHT + ELEVATOR_WALL / 2, 0);
  parts.push(top);
  return parts;
}

/** 入口：贴地的箭头片，指向即人流进入的方向。 */
function entranceParts(three: ThreeBundle["three"]): BufferGeometry[] {
  const halfLength = ARROW_LENGTH / 2;
  const halfWidth = ARROW_WIDTH / 2;
  const shaftHalf = ARROW_WIDTH / 4;
  const headBack = halfLength - ARROW_LENGTH * 0.45;
  const shape = new three.Shape();
  shape.moveTo(-halfLength, shaftHalf);
  shape.lineTo(headBack, shaftHalf);
  shape.lineTo(headBack, halfWidth);
  shape.lineTo(halfLength, 0);
  shape.lineTo(headBack, -halfWidth);
  shape.lineTo(headBack, -shaftHalf);
  shape.lineTo(-halfLength, -shaftHalf);
  shape.closePath();
  const geometry = new three.ExtrudeGeometry(shape, { depth: ARROW_THICKNESS, bevelEnabled: false });
  geometry.rotateX(-Math.PI / 2);
  return [geometry];
}

/** 按 kind 取有向图元的体量；非有向图元返回 null，交回图钉逻辑。 */
function directedPartsOf(
  three: ThreeBundle["three"],
  kind: MapModel.ShapeKind
): BufferGeometry[] | null {
  if (kind === "STAIR") return stairParts(three);
  if (kind === "ESCALATOR") return escalatorParts(three);
  if (kind === "ELEVATOR") return elevatorParts(three);
  if (kind === "ENTRANCE") return entranceParts(three);
  return null;
}

/** 有向图元体量的顶高；非有向图元返回 null，交回图钉的固定高度。 */
function directedTopOf(kind: MapModel.ShapeKind): number | null {
  if (kind === "STAIR") return STAIR_HEIGHT;
  if (kind === "ESCALATOR") return ESCALATOR_RISE + ESCALATOR_RAIL_HEIGHT + ESCALATOR_BAND;
  if (kind === "ELEVATOR") return ELEVATOR_HEIGHT + ELEVATOR_WALL;
  if (kind === "ENTRANCE") return ARROW_THICKNESS;
  return null;
}

/** 合批后一段几何的三角面区间：`from` 起 `count` 个三角面属于该图元。 */
export interface SpanRecord {
  from: number;
  count: number;
  shapeId: number;
}

/** 按三角面序号反查图元 id：合批后 faceIndex 是全局序号，用区间表定位。 */
export function shapeIdAt(spans: SpanRecord[], faceIndex: number): number {
  for (const span of spans) {
    if (faceIndex >= span.from && faceIndex < span.from + span.count) return span.shapeId;
  }
  return 0;
}

/** 一组按材质分桶的几何，最终各合批成一个 Mesh。 */
interface Bucket {
  color: number;
  geometries: BufferGeometry[];
  /** 每段几何归属的图元，用于合批后反查命中 id。 */
  owners: Array<{ shapeId: number; count: number }>;
  /** 该桶是否参与拾取：只有房间与展位开拾取。 */
  pickable: boolean;
}

function bucketOf(map: Map<string, Bucket>, key: string, color: number, pickable = false): Bucket {
  const existing = map.get(key);
  if (existing) return existing;
  const created: Bucket = { color, geometries: [], owners: [], pickable };
  map.set(key, created);
  return created;
}

/** 三角面数：索引几何按索引计（Box/Cylinder 都是索引），非索引几何按顶点计。 */
function trianglesOf(geometry: BufferGeometry): number {
  if (geometry.index) return geometry.index.count / 3;
  const position = geometry.getAttribute("position");
  return position ? position.count / 3 : 0;
}

/** 入桶：同时登记三角面数，合批后按累计偏移生成区间表。 */
function pushGeometry(bucket: Bucket, geometry: BufferGeometry, shapeId: number) {
  bucket.geometries.push(geometry);
  bucket.owners.push({ shapeId, count: trianglesOf(geometry) });
}

/**
 * 把一层图元挤成 three 几何：墙体成盒、房间成地板片、展位成矮体块、点位成短柱。
 * 同材质几何合批，一层图元只需十余个 draw call。
 */
export function buildFloor(bundle: ThreeBundle, input: FloorBuildInput): BuildResult {
  const three = bundle.three;
  const { item, shapes, boothStates, detailed, floorLabel, onFloorLabelClick } = input;
  const width = Number(item.floor.width_meters) || 1;
  const depth = Number(item.floor.depth_meters) || 1;
  const wallHeight = item.innerHeight;

  const geometries: BufferGeometry[] = [];
  const materials: Material[] = [];
  const textures: Texture[] = [];
  const labels: CSS2DObject[] = [];
  const floorLabels: FloorLabelAnchor[] = [];
  const billboards: Object3D[] = [];
  const buckets = new Map<string, Bucket>();

  function track(geometry: BufferGeometry | null): BufferGeometry | null {
    if (geometry) geometries.push(geometry);
    return geometry;
  }

  const group = new three.Group();

  /**
   * 楼板与层内空间分两层：楼板是有厚度的实心体，图元全部坐在板顶之上。
   * 没有这块厚度，叠层时每层只是一张零厚度的平面，叠多少层都看不出体量。
   */
  const slabMaterial = new three.MeshLambertMaterial({ color: COLOR.slab });
  materials.push(slabMaterial);
  const slab = new three.BoxGeometry(width, item.slabHeight, depth);
  slab.translate(0, item.baseY + item.slabHeight / 2, 0);
  track(slab);
  group.add(new three.Mesh(slab, slabMaterial));

  const content = new three.Group();
  /**
   * 板顶与地板必须错开：地板与楼板顶面完全共面时深度值相同，
   * 相机一动深度采样就在两者之间跳变，表现为整层地板闪烁。
   * 错开量须比相机近裁面反算出的深度精度高一个数量级，否则抬升等于没抬。
   */
  content.position.y = item.baseY + item.slabHeight + FLOOR_LIFT;
  group.add(content);

  const floorMaterial = new three.MeshLambertMaterial({ color: COLOR.floorPlain });
  materials.push(floorMaterial);

  const floorPlane = new three.PlaneGeometry(width, depth);
  floorPlane.rotateX(-Math.PI / 2);
  track(floorPlane);
  const floorMesh = new three.Mesh(floorPlane, floorMaterial);
  content.add(floorMesh);

  if (!item.floor.imageUrl) {
    const divisions = Math.max(4, Math.round(Math.max(width, depth) / 5));
    const grid = new three.GridHelper(width, divisions, COLOR.grid, COLOR.grid);
    grid.scale.z = depth / width;
    grid.position.y = GRID_LIFT;
    const gridMaterial = Array.isArray(grid.material) ? grid.material[0] : grid.material;
    if (gridMaterial) {
      gridMaterial.transparent = true;
      gridMaterial.opacity = 0.55;
      materials.push(gridMaterial);
    }
    content.add(grid);
  }

  for (const shape of shapes) {
    const { shape: row, geometry } = shape;
    const kind = row.kind;
    if (kind === "WALL") {
      const bucket = bucketOf(buckets, "wall", COLOR.wall);
      for (let i = 1; i < geometry.points.length; i += 1) {
        const a = geometry.points[i - 1];
        const b = geometry.points[i];
        if (!a || !b) continue;
        const box = track(segmentBox(three, a, b, width, depth, wallHeight, WALL_THICKNESS, 0));
        if (box) pushGeometry(bucket, box, row.id);
      }
      continue;
    }
    if (kind === "DOOR") {
      const bucket = bucketOf(buckets, "door", COLOR.door);
      for (let i = 1; i < geometry.points.length; i += 1) {
        const a = geometry.points[i - 1];
        const b = geometry.points[i];
        if (!a || !b) continue;
        const strip = track(
          segmentBox(three, a, b, width, depth, DOOR_HEIGHT, DOOR_WIDTH, 0.02)
        );
        if (strip) pushGeometry(bucket, strip, row.id);
      }
      continue;
    }
    if (kind === "ROOM" || kind === "BOOTH") {
      if (geometry.type !== "polygon") continue;
      const shapePath = polygonShape(three, geometry.points, width, depth);
      if (!shapePath) continue;
      const height = kind === "BOOTH" ? BOOTH_HEIGHT : ROOM_HEIGHT;
      const state: BoothState = boothStates[row.id] ?? "IDLE";
      const color = kind === "BOOTH" ? BOOTH_COLOR[state] : COLOR.room;
      const key = kind === "BOOTH" ? `booth:${state}` : "room";
      const bucket = bucketOf(buckets, key, color, true);
      const solid = track(extrudePolygon(three, shapePath, height));
      if (solid) pushGeometry(bucket, solid, row.id);
      continue;
    }

    const center = centerOf(geometry.points);
    const [cx, cz] = planar(center, width, depth);
    /** 设施类在详显层立实体标识牌，牌面自带文字，不再叠一枚 DOM 标签。 */
    if (detailed && row.name && SIGN_KINDS.has(kind)) {
      const board = buildSign(
        three,
        cx,
        cz,
        row.name,
        SIGN_ACCENT[kind] ?? "#64748b",
        geometries,
        materials,
        textures
      );
      billboards.push(board);
      content.add(board);
      continue;
    }
    /** 有向图元用专属体量表达「是什么」与「朝哪」，不再用图钉。 */
    const directedParts = directedPartsOf(three, kind);
    if (directedParts) {
      const bucket = bucketOf(buckets, `directed:${kind}`, DIRECTED_COLOR[kind] ?? COLOR.point, true);
      placeDirected(directedParts, cx, cz, geometry.angle);
      for (const part of directedParts) {
        const solid = track(part);
        if (solid) pushGeometry(bucket, solid, row.id);
      }
      if (detailed && row.name) {
        const top = directedTopOf(kind) ?? POINT_HEIGHT;
        const label = new bundle.CSS2DObject(makeLabel(row.name, styles.label3d ?? ""));
        placeShapeLabel(label, cx, top + LABEL_LIFT, cz);
        labels.push(label);
        content.add(label);
      }
      continue;
    }
    const bucket = bucketOf(buckets, "point", COLOR.point);
    const head = track(new three.SphereGeometry(POINT_HEAD_RADIUS, 20, 14));
    if (head) {
      head.translate(cx, POINT_HEIGHT - POINT_HEAD_RADIUS, cz);
      pushGeometry(bucket, head, row.id);
    }
    const needle = track(new three.ConeGeometry(POINT_HEAD_RADIUS, POINT_NEEDLE_HEIGHT, 24));
    if (needle) {
      needle.rotateX(Math.PI);
      needle.translate(cx, POINT_NEEDLE_HEIGHT / 2, cz);
      pushGeometry(bucket, needle, row.id);
    }
    if (detailed && row.name) {
      const label = new bundle.CSS2DObject(makeLabel(row.name, styles.label3d ?? ""));
      placeShapeLabel(label, cx, POINT_HEIGHT + LABEL_LIFT, cz);
      labels.push(label);
      content.add(label);
    }
  }

  const pickables: Mesh[] = [];
  for (const bucket of buckets.values()) {
    const merged = mergeAll(bundle, bucket.geometries);
    if (!merged) continue;
    if (merged !== bucket.geometries[0]) geometries.push(merged);
    const material = new three.MeshLambertMaterial({ color: bucket.color });
    materials.push(material);
    const mesh = new three.Mesh(merged, material);
    content.add(mesh);
    if (!bucket.pickable) continue;
    const spans: SpanRecord[] = [];
    let cursor = 0;
    for (const owner of bucket.owners) {
      spans.push({ from: cursor, count: owner.count, shapeId: owner.shapeId });
      cursor += owner.count;
    }
    mesh.userData.spans = spans;
    pickables.push(mesh);
  }

  if (detailed) {
    for (const shape of shapes) {
      if (shape.shape.kind !== "ROOM" && shape.shape.kind !== "BOOTH") continue;
      if (shape.geometry.type !== "polygon") continue;
      if (!shape.shape.name) continue;
      const center = centerOf(shape.geometry.points);
      const [cx, cz] = planar(center, width, depth);
      const label = new bundle.CSS2DObject(makeLabel(shape.shape.name, styles.label3d ?? ""));
      placeShapeLabel(label, cx, topOf(shape.shape.kind, wallHeight) + LABEL_LIFT, cz);
      labels.push(label);
      content.add(label);
    }
  }

  if (floorLabel) {
    const label = new bundle.CSS2DObject(
      makeLabel(floorLabel.text, makeLabelClass([styles.labelFloor, styles.labelFloorClick, floorLabel.draft ? styles.labelFloorDraft : undefined]))
    );
    /**
     * 标签挂在层的根组上（组本身无位移），只先定高度；
     * 水平位置交给场景每帧按相机方位算，保证任何视角下都落在屏幕右侧轮廓之外。
     */
    label.position.set(0, floorLabel.y, 0);
    label.center.set(0, 0.5);
    const element = label.element;
    const floorId = floorLabel.floorId;
    if (onFloorLabelClick) {
      element.style.pointerEvents = "auto";
      element.style.cursor = "pointer";
      element.title = `只看${floorLabel.text}${floorLabel.draft ? "（草稿）" : ""}`;
      element.addEventListener("click", (event) => {
        event.stopPropagation();
        onFloorLabelClick(floorId);
      });
    }
    labels.push(label);
    group.add(label);
    floorLabels.push({
      label,
      y: floorLabel.y,
      halfWidth: floorLabel.halfWidth,
      halfDepth: floorLabel.halfDepth
    });
  }

  const imageUrl = item.floor.imageUrl;
  if (imageUrl) {
    const loader = new three.TextureLoader();
    loader.load(
      imageUrl,
      (texture) => {
        texture.colorSpace = three.SRGBColorSpace;
        textures.push(texture);
        floorMaterial.map = texture;
        floorMaterial.needsUpdate = true;
      },
      undefined,
      () => {
        // 贴图加载失败时保留纯色地板，几何仍可读。
      }
    );
  }

  const radius = Math.hypot(width, depth, item.height) / 2;
  const bounds = {
    center: new three.Vector3(0, item.baseY + item.height / 2, 0),
    radius
  };

  function dispose() {
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    for (const texture of textures) texture.dispose();
    for (const label of labels) label.element.remove();
    geometries.length = 0;
    materials.length = 0;
    textures.length = 0;
    labels.length = 0;
    floorLabels.length = 0;
    group.clear();
  }

  return { group, pickables, floorLabels, billboards, bounds, dispose };
}

/** 描边：选中与定位各一层轮廓线，随选中变化重建，不牵动静态几何。 */
export function buildHighlight(bundle: ThreeBundle, input: HighlightInput): HighlightResult {
  const three = bundle.three;
  const { item, shapes, selectedId, focusId } = input;
  const width = Number(item.floor.width_meters) || 1;
  const depth = Number(item.floor.depth_meters) || 1;

  const group = new three.Group();
  group.position.y = item.baseY + item.slabHeight;

  const geometries: BufferGeometry[] = [];
  const materials: Material[] = [];

  for (const shape of shapes) {
    const id = shape.shape.id;
    const isSelected = id === selectedId;
    const isFocus = id === focusId;
    if (!isSelected && !isFocus) continue;
    if (shape.geometry.type !== "polygon") continue;
    const y = topOf(shape.shape.kind, item.innerHeight) + OUTLINE_LIFT;
    const geometry = outlineOf(three, shape.geometry.points, width, depth, y);
    if (!geometry) continue;
    geometries.push(geometry);
    const material = new three.LineBasicMaterial({
      color: isFocus ? COLOR.focus : COLOR.selected
    });
    materials.push(material);
    group.add(new three.Line(geometry, material));
  }

  function dispose() {
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    geometries.length = 0;
    materials.length = 0;
    group.clear();
  }

  return { group, dispose };
}

/** CSS Modules 下 `styles.xxx` 可能是 undefined，拼接时先滤掉空值。 */
function makeLabelClass(list: Array<string | undefined>): string {
  return list.filter((item): item is string => Boolean(item)).join(" ");
}

/**
 * 图元文字标签：锚点取体量顶面，标签底部对齐锚点。
 * CSS2D 默认以元素中心对齐锚点，等于把标签压在体量正上方遮住模型；
 * 改成底部对齐后标签整体悬在体量之上，只占上方空白区。
 */
function placeShapeLabel(label: CSS2DObject, x: number, y: number, z: number): void {
  label.position.set(x, y, z);
  label.center.set(0.5, 1);
}

function makeLabel(text: string, className: string): HTMLDivElement {
  const element = document.createElement("div");
  if (className) element.className = className;
  element.textContent = text;
  return element;
}
