import type { map as MapModel } from "api/types";
import type { Component } from "vue";
import CursorIcon from "~icons/mdi/cursor-default";
import DoorIcon from "~icons/mdi/door";
import DoorOpenIcon from "~icons/mdi/door-open";
import ElevatorIcon from "~icons/mdi/elevator";
import EraserIcon from "~icons/mdi/eraser";
import EscalatorIcon from "~icons/mdi/escalator";
import MarkerIcon from "~icons/mdi/map-marker";
import RectangleIcon from "~icons/mdi/rectangle-outline";
import StairsIcon from "~icons/mdi/stairs";
import StorefrontIcon from "~icons/mdi/storefront";
import PolygonIcon from "~icons/mdi/vector-polygon";
import WallIcon from "~icons/mdi/wall";

/** 编辑器工具；`select` 是默认态，其余为绘制工具。 */
export type DrawTool =
  | "select"
  | "erase"
  | "wall"
  | "room-rect"
  | "room-polygon"
  | "booth"
  | "door"
  | "stair"
  | "escalator"
  | "elevator"
  | "entrance"
  | "pin";

/** 工具交互方式：不绘制 / 连续点击落点 / 拖拽出矩形 / 拖拽定朝向 / 点击即完成 / 点击即删除。 */
export type ToolMode = "none" | "click" | "drag" | "directed" | "instant" | "erase";

export interface ToolSpec {
  value: DrawTool;
  label: string;
  /** 工具条图标，必须静态导入：动态拼 `i-mdi-*` 类名拿不到图标。 */
  icon: Component;
  mode: ToolMode;
  /** 该工具产出的几何原语，决定预览路径闭合与否。 */
  geometry: MapModel.GeometryType;
  /** 该工具产出的图元类型；点位工具的实际 kind 由 PIN_KINDS 选择。 */
  kind: MapModel.ShapeKind;
}

export const TOOLS: ToolSpec[] = [
  { value: "select", label: "选择", icon: CursorIcon, mode: "none", geometry: "polygon", kind: "OTHER" },
  { value: "erase", label: "橡皮擦", icon: EraserIcon, mode: "erase", geometry: "polygon", kind: "OTHER" },
  { value: "wall", label: "墙体", icon: WallIcon, mode: "click", geometry: "segment", kind: "WALL" },
  { value: "room-rect", label: "矩形房间", icon: RectangleIcon, mode: "drag", geometry: "polygon", kind: "ROOM" },
  {
    value: "room-polygon",
    label: "多边形房间",
    icon: PolygonIcon,
    mode: "click",
    geometry: "polygon",
    kind: "ROOM"
  },
  { value: "booth", label: "展位", icon: StorefrontIcon, mode: "drag", geometry: "polygon", kind: "BOOTH" },
  { value: "door", label: "门", icon: DoorIcon, mode: "instant", geometry: "segment", kind: "DOOR" },
  { value: "stair", label: "楼梯", icon: StairsIcon, mode: "directed", geometry: "point", kind: "STAIR" },
  {
    value: "escalator",
    label: "扶梯",
    icon: EscalatorIcon,
    mode: "directed",
    geometry: "point",
    kind: "ESCALATOR"
  },
  {
    value: "elevator",
    label: "电梯",
    icon: ElevatorIcon,
    mode: "directed",
    geometry: "point",
    kind: "ELEVATOR"
  },
  {
    value: "entrance",
    label: "入口",
    icon: DoorOpenIcon,
    mode: "directed",
    geometry: "point",
    kind: "ENTRANCE"
  },
  { value: "pin", label: "点位", icon: MarkerIcon, mode: "instant", geometry: "point", kind: "OTHER" }
];

export const SELECT_SPEC: ToolSpec = {
  value: "select",
  label: "选择",
  icon: CursorIcon,
  mode: "none",
  geometry: "polygon",
  kind: "OTHER"
};

/**
 * 点位工具可选的 kind：图标由 indoor-map 的静态映射提供。
 * 楼梯/扶梯/电梯/入口有朝向、有专属几何，只能由各自的专项工具创建，不在此列。
 */
export const PIN_KINDS = ["RESTROOM", "SERVICE", "OTHER"] as const satisfies readonly MapModel.ShapeKind[];

/** 点位工具的默认 kind，必须是 PIN_KINDS 里的一项，否则下拉会回显裸枚举。 */
export const DEFAULT_PIN_KIND: MapModel.ShapeKind = PIN_KINDS[0];