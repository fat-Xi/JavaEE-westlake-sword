import type { map as MapModel } from "api/types";

/** 图元类型的中文名，与后端 kind 白名单一一对应。 */
export const KIND_LABEL: Record<MapModel.ShapeKind, string> = {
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
  OTHER: "其他设施"
};

/** 几何类型与 kind 的绑定关系，用于渲染层分流。 */
export const KIND_GEOMETRY: Record<MapModel.ShapeKind, MapModel.GeometryType> = {
  WALL: "segment",
  ROOM: "polygon",
  BOOTH: "polygon",
  DOOR: "segment",
  STAIR: "point",
  ELEVATOR: "point",
  ESCALATOR: "point",
  RESTROOM: "point",
  ENTRANCE: "point",
  SERVICE: "point",
  OTHER: "point"
};

/** 有向点位图元的 kind：几何 JSON 里的 `angle` 只对它们有意义。 */
export const DIRECTED_KINDS: MapModel.ShapeKind[] = ["STAIR", "ESCALATOR", "ELEVATOR", "ENTRANCE"];

/** 展位在给定时段内的占用情况，决定着色。 */
export type BoothState = "IDLE" | "OCCUPIED" | "MAINTENANCE";

/** 展位着色对应的文案，用于信息卡与图例。 */
export const BOOTH_LABEL: Record<BoothState, string> = {
  IDLE: "空闲",
  OCCUPIED: "已占用",
  MAINTENANCE: "维修中"
};

/** 只读模式的容器高度档位：议程卡片容器矮，用 compact 收敛工具条。 */
export type MapDensity = "normal" | "compact";