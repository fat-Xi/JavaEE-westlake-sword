/**
 * map 域行类型，字段与后端 MapApi.java / GeoApi.java 中各接口的返回结构一一对应。
 * 场馆行来自 map_venues 表，键名与 SQL 列名一致；lng/lat 为 DECIMAL，
 * 经 JDBC 序列化为 number，但接口回传字符串时同样兼容。
 */

/** 场馆状态：草稿（仅 ADMIN 可见）/ 已发布（可选）/ 已停用（不可新选，已绑定仍可读）。 */
export type VenueStatus = "DRAFT" | "PUBLISHED" | "DISABLED";

/** map_venues 表行。 */
export interface Venue {
  id: number;
  name: string;
  address: string;
  city: string;
  poi_id: string;
  lng: number;
  lat: number;
  status: VenueStatus;
  note: string;
  created: string;
  updated: string;
}

/** POST /map/venues、PUT /map/venues/{id} 的请求体。 */
export interface VenueInput {
  name: string;
  address: string;
  city: string;
  poiId: string;
  lng: number;
  lat: number;
  note: string;
}

/** PUT /map/venues/{id}/status 的请求体。 */
export interface VenueStatusInput {
  status: VenueStatus;
}

/** 楼层/建筑/场馆共用的发布状态。 */
export type MapStatus = VenueStatus;

/** 图元类型白名单，与后端 MapApi.GEOMETRY 一一对应。 */
export type ShapeKind =
  | "WALL"
  | "ROOM"
  | "BOOTH"
  | "DOOR"
  | "STAIR"
  | "ELEVATOR"
  | "ESCALATOR"
  | "RESTROOM"
  | "ENTRANCE"
  | "SERVICE"
  | "OTHER";

/** 几何原语：点数为 3+ 的多边形、2 点的线段、1 点的锚点。 */
export type GeometryType = "polygon" | "segment" | "point";

/** 几何 JSON 结构，坐标一律百分比（0-100）。 */
export interface ShapeGeometry {
  type: GeometryType;
  points: [number, number][];
  /**
   * 朝向角（度，0-360，顺时针，0 指向楼层 +x 方向）。
   * 仅点位型的有向图元（楼梯/扶梯/电梯/入口）使用；缺省视为 0。
   */
  angle?: number;
}

/** 展位物理可用性：只有 BOOTH 有意义，其余 kind 恒为 AVAILABLE。 */
export type ShapeAvailability = "AVAILABLE" | "MAINTENANCE";

/** map_buildings 行（GET /map/venues/{id}/buildings 的返回项）。 */
export interface Building {
  id: number;
  venue_id: number;
  name: string;
  /** 手描外墙轮廓多边形（GCJ-02），只回答「占多大范围」 */
  footprint: string;
  /** 高德已标注的建筑点位经度，回答「建筑在哪」；0 表示旧数据尚未选点 */
  poi_lng: number;
  /** 高德已标注的建筑点位纬度 */
  poi_lat: number;
  /** 选中的高德 POI 名称，与建筑名不一致时留作对照 */
  poi_name: string;
  status: MapStatus;
  sort: number;
}

/** POST /map/buildings、PUT /map/buildings/{id} 的请求体。 */
export interface BuildingInput {
  venueId: number;
  name: string;
  footprint: string;
  /** 高德 POI 点位经度；必填，不选点就无法在场馆地图上标出这栋楼 */
  poiLng: number;
  /** 高德 POI 点位纬度 */
  poiLat: number;
  /** 选中的高德 POI 名称 */
  poiName: string;
}

/** map_floors 行（GET /map/buildings/{id}/floors 的返回项）。 */
export interface Floor {
  id: number;
  building_id: number;
  name: string;
  level: number;
  width_meters: number;
  depth_meters: number;
  height_meters: number;
  status: MapStatus;
  updated: string;
  has_image: number;
  imageUrl: string;
}

/** POST /map/floors、PUT /map/floors/{id} 的请求体（不含底图，底图走独立二进制接口）。 */
export interface FloorInput {
  buildingId: number;
  name: string;
  level: number;
  widthMeters: number;
  depthMeters: number;
  heightMeters: number;
}

/** map_shapes 行（GET /map/floors/{id}/shapes 的 shapes 项）。 */
export interface Shape {
  id: number;
  floor_id: number;
  kind: ShapeKind;
  name: string;
  geometry: string;
  availability: ShapeAvailability;
  note: string;
  sort: number;
}

/** POST /map/shapes、PUT /map/shapes/{id} 的请求体。 */
export interface ShapeInput {
  floorId: number;
  kind: ShapeKind;
  name: string;
  geometry: string;
  availability: ShapeAvailability;
  note: string;
}

/** GET /map/floors/{id}/shapes 的完整响应：整层图元 + 楼层（含 imageUrl）。 */
export interface FloorShapes {
  floor: Floor;
  shapes: Shape[];
}

/** GET /map/shapes/{id}/context 的返回：图元反查所在楼层/建筑/场馆。 */
export interface ShapeContext {
  id: number;
  kind: ShapeKind;
  name: string;
  floor_id: number;
  building_id: number;
  /** 建筑名：定位态下建筑列表查询被关掉，面板头部靠它显示「在哪个馆」 */
  building_name: string;
  level: number;
  floor_name: string;
  venue_id: number;
}

/** GET /map/occupancies 的返回项。 */
export interface Occupancy {
  shape_id: number;
  starts: string;
  ends: string;
  status: "EFFECTIVE" | "CANCELLED";
  title: string | null;
}

/** 审核页展位摘要（GET /exhibit-review 的 meetings[].booths 项）。 */
export interface ReviewBooth {
  shapeId: number;
  name: string;
  starts: string;
  ends: string;
  conflicts: { starts: string; ends: string; title: string | null }[];
}

/** GET /geo/config 返回的 JS API 运行时配置（Web 服务 key 永不下发）。 */
export interface GeoConfig {
  jsKey: string;
  securityCode: string;
  version: string;
}

/** GET /geo/tips 单条输入提示（无坐标的纯名称项已被后端过滤）。 */
export interface GeoTip {
  id: string;
  name: string;
  district: string;
  address: string;
  lng: string;
  lat: string;
}

/** GET /geo/geocode 地址解析结果。 */
export interface GeoLocation {
  lng: string;
  lat: string;
  formatted: string;
  city: string;
}

/** GET /geo/regeo 逆地理编码结果。 */
export interface GeoAddress {
  formatted: string;
  province?: string;
  city?: string;
  district?: string;
  address?: string;
}

/** GeoApi 统一响应外壳：成功 ok=true，失败由 HTTP 状态与 message 表达。 */
export interface GeoResponse<T> {
  ok: boolean;
  data: T;
}