import type { map as MapModel } from "api/types";
import type { Component } from "vue";
import DoorOpenIcon from "~icons/mdi/door-open";
import ElevatorIcon from "~icons/mdi/elevator";
import EscalatorIcon from "~icons/mdi/escalator";
import InformationOutlineIcon from "~icons/mdi/information-outline";
import MapMarkerRadiusIcon from "~icons/mdi/map-marker-radius";
import StairsIcon from "~icons/mdi/stairs";
import ToiletIcon from "~icons/mdi/human-male-female";

/**
 * 点位图元到图标的映射。图标必须静态导入：unplugin-icons 只为模板里
 * 出现的字面量类名生成样式，动态拼 `i-mdi-*` 拿不到图标。
 */
export const KIND_ICON: Partial<Record<MapModel.ShapeKind, Component>> = {
  STAIR: StairsIcon,
  ELEVATOR: ElevatorIcon,
  ESCALATOR: EscalatorIcon,
  RESTROOM: ToiletIcon,
  ENTRANCE: DoorOpenIcon,
  SERVICE: InformationOutlineIcon,
  OTHER: MapMarkerRadiusIcon
};
