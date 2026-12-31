export const MAP_QUERY_KEY = {
  /** 场馆列表（GET /map/venues）；参数化状态筛选时与 status 组成数组 */
  VENUES: "map-venues",
  /** 场馆详情（GET /map/venues/{id}） */
  VENUE: "map-venue",
  /** 场馆下的建筑列表（GET /map/venues/{id}/buildings） */
  BUILDINGS: "map-buildings",
  /** 建筑下的楼层列表（GET /map/buildings/{id}/floors） */
  FLOORS: "map-floors",
  /** 整层图元（GET /map/floors/{id}/shapes）；按楼层做 key 后缀，切层是高频操作 */
  SHAPES: "map-shapes",
  /** 展位时段占用（GET /map/occupancies） */
  OCCUPANCIES: "map-occupancies",
  /** 高德 JS API 运行时配置（GET /geo/config） */
  GEO_CONFIG: "geo-config",
  /** 地址输入提示（GET /geo/tips） */
  GEO_TIPS: "geo-tips"
} as const;
