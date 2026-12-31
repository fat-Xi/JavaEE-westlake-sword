<script setup lang="ts">
import { useQuery } from "@tanstack/vue-query";
import { MAP_QUERY_KEY } from "api/query-key";
import type { map as MapModel } from "api/types";
import { computed, ref, watch } from "vue";
import { EmptyState, ErrorState, LoadingContainer } from "shared";

import { mapService } from "../../api";
import IndoorMap from "../indoor-map/index.vue";
import IndoorMap3D from "../indoor-map-3d/index.vue";

import styles from "./index.module.scss";

const props = withDefaults(
  defineProps<{
    /** 场馆 id；0 表示会议未绑定场馆 */
    venueId?: number;
    /** 需要定位的图元 id（议程绑定的会议室）；0 表示只展示楼层不定位 */
    shapeId?: number;
    /** 占用着色时间窗起点（ISO 字符串） */
    from?: string;
    /** 占用着色时间窗终点 */
    to?: string;
    /** 画布高度 */
    height?: string;
    /** 卡片标题 */
    title?: string;
    /** 初始楼层；0 表示按「目标图元所在层 → 最低层」自动推断 */
    initialFloorId?: number;
    /** 初始建筑；0 表示取场馆下首个已发布建筑 */
    initialBuildingId?: number;
  }>(),
  {
    venueId: 0,
    shapeId: 0,
    from: "",
    to: "",
    height: "420px",
    title: "馆内位置",
    initialFloorId: 0,
    initialBuildingId: 0
  }
);

const emit = defineEmits<{
  error: [message: Error];
}>();

const floorId = ref(0);

/** 视图模式：2D 平面图与 3D 叠层共用同一 floorId 与 focusShapeId。 */
const mode = ref<"2d" | "3d">("2d");

/** 3D 默认叠放全部楼层；点某一层则退出叠放，只看该层。 */
const stackAll = ref(true);

/** 有目标图元时用反查接口直取楼层，省掉「列建筑再列楼层」两次往返。 */
const contextQuery = useQuery({
  queryKey: computed(() => [MAP_QUERY_KEY.SHAPES, "context", props.shapeId]),
  queryFn: () => mapService.ShapeContext(props.shapeId),
  enabled: computed(() => props.shapeId > 0),
  staleTime: Infinity,
});

const context = computed<MapModel.ShapeContext | null>(() => contextQuery.data.value ?? null);

/** 无目标图元时退化为「场馆 → 首个已发布建筑 → 其楼层」。 */
const buildingsQuery = useQuery({
  queryKey: computed(() => [MAP_QUERY_KEY.BUILDINGS, props.venueId]),
  queryFn: () => mapService.Buildings(props.venueId),
  enabled: computed(() => props.venueId > 0 && props.shapeId <= 0 && props.initialBuildingId <= 0),
  staleTime: Infinity,
});

const buildings = computed<MapModel.Building[]>(() => buildingsQuery.data.value ?? []);

const buildingId = computed(() => {
  if (context.value) return context.value.building_id;
  if (props.initialBuildingId > 0) return props.initialBuildingId;
  const first = buildings.value[0];
  return first ? first.id : 0;
});

const floorsQuery = useQuery({
  queryKey: computed(() => [MAP_QUERY_KEY.FLOORS, buildingId.value]),
  queryFn: () => mapService.Floors(buildingId.value),
  enabled: computed(() => buildingId.value > 0),
  staleTime: Infinity,
});

const floors = computed<MapModel.Floor[]>(() => floorsQuery.data.value ?? []);

const isLoading = computed(
  () => contextQuery.isLoading.value || buildingsQuery.isLoading.value || floorsQuery.isLoading.value
);

const error = computed<Error | null>(() => {
  const raw = contextQuery.error.value ?? buildingsQuery.error.value ?? floorsQuery.error.value;
  return raw instanceof Error ? raw : null;
});

/** 目标楼层优先；否则取最低层，让人一进来就落在「首层」而不是最高层。 */
watch(
  floors,
  (list) => {
    if (floorId.value > 0 && list.some((f) => f.id === floorId.value)) return;
    const preferred = props.initialFloorId;
    if (preferred > 0 && list.some((f) => f.id === preferred)) {
      floorId.value = preferred;
      return;
    }
    const target = context.value;
    if (target && list.some((f) => f.id === target.floor_id)) {
      floorId.value = target.floor_id;
      return;
    }
    const lowest = [...list].sort((a, b) => a.level - b.level)[0];
    floorId.value = lowest ? lowest.id : 0;
  },
  { immediate: true }
);

/** 目标图元只在它自己那一层才定位，切到别的楼层不应再拉回视野。 */
const focusShapeId = computed(() => {
  if (props.shapeId <= 0 || !context.value) return 0;
  return context.value.floor_id === floorId.value ? props.shapeId : 0;
});

const buildingName = computed(() => {
  if (context.value) return context.value.building_name;
  const first = buildings.value[0];
  return first ? first.name : "";
});

const hasMap = computed(() => floors.value.length > 0);

/** 3D 用 0 表示「全部叠放」，2D 必须落在具体楼层。 */
const mapFloorId = computed(() => (mode.value === "3d" && stackAll.value ? 0 : floorId.value));

/** 楼层条高亮跟着「实际正在看哪层」走：叠放时 0 即全部都不高亮，2D 下永远落在一层。 */
const activeFloorId = computed(() => mapFloorId.value);

/** 目标图元只在叠放以外的单层模式才有意义：叠放时多层互相遮挡，定位会看不准。 */
const mapFocusShapeId = computed(() => (mode.value === "3d" && stackAll.value ? 0 : focusShapeId.value));

/** 切到 3D 且带定位目标时自动落到目标层：叠放视角下目标会被上层挡住。 */
watch(mode, (next) => {
  if (next !== "3d") return;
  if (props.shapeId > 0 && context.value) {
    floorId.value = context.value.floor_id;
    stackAll.value = false;
    return;
  }
  stackAll.value = true;
});

/** 手动点某一层即退出叠放，让人明确只看这一层。 */
function selectFloor(id: number) {
  floorId.value = id;
  stackAll.value = false;
}

/** 切换控件选项：value 与 mode 一一对应。 */
const modeOptions = [
  { label: "2D", value: "2d" },
  { label: "3D", value: "3d" }
];

function refetch() {
  contextQuery.refetch();
  buildingsQuery.refetch();
  floorsQuery.refetch();
}
</script>

<template>
  <div :class="styles.root">
    <header :class="styles.head">
      <span :class="styles.title">{{ title }}</span>
      <span v-if="buildingName" :class="styles.place">{{ buildingName }}</span>
      <el-segmented v-if="hasMap" v-model="mode" :class="styles.mode" size="small" :options="modeOptions" />
    </header>

    <LoadingContainer :loading="isLoading" text="正在加载馆内地图">
      <ErrorState v-if="error" :error="error" @btn-click="refetch" />
      <EmptyState
        v-else-if="!hasMap"
        description="该会场还没有馆内地图"
      />
      <template v-else>
        <div :class="styles.floors">
          <el-button
            v-if="mode === '3d'"
            size="small"
            :type="stackAll ? 'primary' : 'default'"
            @click="stackAll = true"
          >全部楼层</el-button>
          <el-button
            v-for="floor in floors"
            :key="floor.id"
            size="small"
            :type="floor.id === activeFloorId ? 'primary' : 'default'"
            @click="selectFloor(floor.id)"
          >{{ floor.name }}</el-button>
        </div>
        <IndoorMap3D
          v-if="mode === '3d'"
          :building-id="buildingId"
          :floor-id="mapFloorId"
          :focus-shape-id="mapFocusShapeId"
          :from="from"
          :to="to"
          :height="height"
          @floor="selectFloor"
        />
        <IndoorMap
          v-else
          :floor-id="floorId"
          :focus-shape-id="focusShapeId"
          :from="from"
          :to="to"
          :height="height"
        />
      </template>
    </LoadingContainer>
  </div>
</template>