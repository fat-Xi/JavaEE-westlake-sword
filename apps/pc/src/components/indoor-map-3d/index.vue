<script setup lang="ts">
import { useQueries, useQuery } from "@tanstack/vue-query";
import { MAP_QUERY_KEY } from "api/query-key";
import type { map as MapModel } from "api/types";
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";
import { EmptyState, ErrorState, LoadingContainer } from "shared";
import type { Object3D } from "three";

import { mapService } from "../../api";
import { type BoothState } from "../indoor-map/constants";
import { centerOf, parseGeometry, type RenderShape } from "../indoor-map/geometry";
import { useBuildingFloors } from "../indoor-map/use-floor-data";
import SelectedCard from "../indoor-map/selected-card.vue";
import { loadThree, type ThreeBundle } from "./three-loader";
import {
  buildFloor,
  buildHighlight,
  shapeIdAt,
  type BuildResult,
  type FloorLabelAnchor,
  type HighlightResult,
  type SpanRecord
} from "./use-build-geometry";
import { useFloorStack, type FloorStackItem } from "./use-floor-stack";
import { createThreeScene, FLOOR_LABEL_GAP, type ThreeScene } from "./use-three-scene";

import styles from "./index.module.scss";

const props = withDefaults(
  defineProps<{
    /** 建筑 id：楼层与图元都由它派生，3D 不新增任何接口 */
    buildingId: number;
    /** 0 表示全部楼层叠放；大于 0 只显示该层 */
    floorId?: number;
    /** 需要定位高亮的图元 id；0 表示只打开建筑不定位 */
    focusShapeId?: number;
    /** 占用着色时间窗起点（ISO 字符串）；为空则全部按中性色渲染 */
    from?: string;
    /** 占用着色时间窗终点 */
    to?: string;
    /** 画布高度 */
    height?: string;
  }>(),
  { floorId: 0, focusShapeId: 0, from: "", to: "", height: "520px" }
);

const emit = defineEmits<{
  select: [shape: MapModel.Shape | null];
  /** 点楼层名标签：请求切到该层单层视角 */
  floor: [floorId: number];
}>();

const host = ref<HTMLElement | null>(null);
const bundle = shallowRef<ThreeBundle | null>(null);
const scene = shallowRef<ThreeScene | null>(null);
const loadError = ref<Error | null>(null);
const selectedId = ref(0);

const buildingIdRef = computed(() => props.buildingId);
const floorsQuery = useBuildingFloors(buildingIdRef);
const floors = computed<MapModel.Floor[]>(() => floorsQuery.floors.value);

/** 每层一个 query，与 2D 共用同一份缓存键，切 2D/3D 不重复请求。 */
const shapeQueries = useQueries({
  queries: () =>
    floors.value.map((floor) => ({
      queryKey: [MAP_QUERY_KEY.SHAPES, floor.id],
      queryFn: () => mapService.Shapes(floor.id),
      staleTime: Infinity
    }))
});

/** 换算成米制的图元按楼层归档：叠层时逐层取用。 */
const shapesByFloor = computed<Map<number, RenderShape[]>>(() => {
  const rows = new Map<number, RenderShape[]>();
  const results = shapeQueries.value;
  floors.value.forEach((floor, index) => {
    const data = results[index]?.data;
    const width = Number(floor.width_meters) || 0;
    const depth = Number(floor.depth_meters) || 0;
    const shapes: RenderShape[] = [];
    for (const shape of data?.shapes ?? []) {
      const geometry = parseGeometry(shape.geometry, width, depth);
      if (geometry) shapes.push({ shape, geometry });
    }
    rows.set(floor.id, shapes);
  });
  return rows;
});

const allShapes = computed<MapModel.Shape[]>(() => {
  const list: MapModel.Shape[] = [];
  for (const shapes of shapesByFloor.value.values()) {
    for (const item of shapes) list.push(item.shape);
  }
  return list;
});

const stack = computed<FloorStackItem[]>(() => useFloorStack(floors.value));

/** 单层模式只取该层；叠放模式取全部，层序与 level 一致。 */
const visibleItems = computed<FloorStackItem[]>(() => {
  if (props.floorId <= 0) return stack.value;
  return stack.value.filter((item) => item.floor.id === props.floorId);
});

const visibleShapeCount = computed(() =>
  visibleItems.value.reduce((total, item) => total + (shapesByFloor.value.get(item.floor.id)?.length ?? 0), 0)
);

const isEmpty = computed(() => visibleItems.value.length === 0 || visibleShapeCount.value === 0);

const boothIds = computed(() => allShapes.value.filter((shape) => shape.kind === "BOOTH").map((shape) => shape.id));

/** 只有传入时间窗才查占用：没有时间窗就没有「占用」语义。 */
const occupancies = useQuery({
  queryKey: computed(() => [
    MAP_QUERY_KEY.OCCUPANCIES,
    "3d",
    props.from,
    props.to,
    boothIds.value.join(",")
  ]),
  queryFn: () =>
    mapService.Occupancies({
      shapeIds: boothIds.value.join(","),
      from: props.from || undefined,
      to: props.to || undefined
    }),
  enabled: computed(() => props.from !== "" && boothIds.value.length > 0),
  staleTime: 30_000
});

const occupancyRows = computed<MapModel.Occupancy[]>(() => occupancies.data.value ?? []);

const boothStates = computed<Record<number, BoothState>>(() => {
  const states: Record<number, BoothState> = {};
  const occupied = new Set<number>();
  for (const row of occupancyRows.value) {
    if (row.status === "EFFECTIVE") occupied.add(row.shape_id);
  }
  for (const shape of allShapes.value) {
    if (shape.kind !== "BOOTH") continue;
    if (shape.availability === "MAINTENANCE") states[shape.id] = "MAINTENANCE";
    else if (occupied.has(shape.id)) states[shape.id] = "OCCUPIED";
    else states[shape.id] = "IDLE";
  }
  return states;
});

const selected = computed<MapModel.Shape | null>(
  () => allShapes.value.find((shape) => shape.id === selectedId.value) ?? null
);

const selectedOccupancies = computed(() =>
  selectedId.value === 0 ? [] : occupancyRows.value.filter((row) => row.shape_id === selectedId.value)
);

const selectedBoothState = computed<BoothState | null>(() =>
  selectedId.value === 0 ? null : (boothStates.value[selectedId.value] ?? null)
);

const isLoading = computed(() => {
  if (floorsQuery.isLoading.value) return true;
  return shapeQueries.value.some((result) => result.isLoading);
});

const error = computed<Error | null>(() => {
  const raw = floorsQuery.error.value ?? shapeQueries.value.find((result) => result.error)?.error;
  return raw instanceof Error ? raw : null;
});

/** 静态几何与描边分开构建：点选只重建描边，不重建整层体块。 */
const builtFloors: Array<{ floorId: number; result: BuildResult }> = [];
const highlighted: Array<{ floorId: number; result: HighlightResult }> = [];

function clearBuilt() {
  const current = scene.value;
  current?.setBillboards([]);
  current?.setFloorLabels([]);
  for (const entry of builtFloors) {
    current?.scene.remove(entry.result.group);
    entry.result.dispose();
  }
  builtFloors.length = 0;
}

function clearHighlighted() {
  const current = scene.value;
  for (const entry of highlighted) {
    current?.scene.remove(entry.result.group);
    entry.result.dispose();
  }
  highlighted.length = 0;
}

function rebuildStatic() {
  const current = scene.value;
  const loaded = bundle.value;
  if (!current || !loaded) return;
  clearBuilt();
  const items = visibleItems.value;
  const stacked = props.floorId <= 0 && items.length > 1;
  const boards: Object3D[] = [];
  const floorLabels: FloorLabelAnchor[] = [];
  for (const item of items) {
    const shapes = shapesByFloor.value.get(item.floor.id) ?? [];
    const result = buildFloor(loaded, {
      item,
      shapes,
      boothStates: boothStates.value,
      detailed: props.floorId > 0 || items.length === 1,
      floorLabel: stacked
        ? {
            text: item.floor.name,
            y: item.baseY + item.height,
            halfWidth: (Number(item.floor.width_meters) || 0) / 2,
            halfDepth: (Number(item.floor.depth_meters) || 0) / 2,
            draft: item.floor.status === "DRAFT",
            floorId: item.floor.id
          }
        : undefined,
      onFloorLabelClick: (floorId) => emit("floor", floorId)
    });
    current.scene.add(result.group);
    builtFloors.push({ floorId: item.floor.id, result });
    boards.push(...result.billboards);
    floorLabels.push(...result.floorLabels);
  }
  current.setBillboards(boards);
  current.setFloorLabels(floorLabels);
}

function rebuildHighlight() {
  const current = scene.value;
  const loaded = bundle.value;
  if (!current || !loaded) return;
  clearHighlighted();
  const ids = new Set<number>();
  if (selectedId.value > 0) ids.add(selectedId.value);
  if (props.focusShapeId > 0) ids.add(props.focusShapeId);
  if (ids.size === 0) return;
  for (const item of visibleItems.value) {
    const shapes = shapesByFloor.value.get(item.floor.id) ?? [];
    if (!shapes.some((shape) => ids.has(shape.shape.id))) continue;
    const result = buildHighlight(loaded, {
      item,
      shapes,
      selectedId: selectedId.value,
      focusId: props.focusShapeId
    });
    current.scene.add(result.group);
    highlighted.push({ floorId: item.floor.id, result });
  }
}

/** 楼层结构变化时重新取景；选中变化不牵动相机，避免点一下就跳视角。 */
const structureKey = computed(() =>
  visibleItems.value
    .map((item) => `${item.floor.id}:${item.baseY}:${item.height}:${item.floor.width_meters}:${item.floor.depth_meters}`)
    .join("|")
);

function frameAll() {
  const current = scene.value;
  const loaded = bundle.value;
  if (!current || !loaded) return;
  const items = visibleItems.value;
  if (items.length === 0) return;
  let halfWidth = 0;
  let halfDepth = 0;
  let top = 0;
  let bottom = Number.POSITIVE_INFINITY;
  for (const item of items) {
    const width = Number(item.floor.width_meters) || 0;
    const depth = Number(item.floor.depth_meters) || 0;
    halfWidth = Math.max(halfWidth, width / 2);
    halfDepth = Math.max(halfDepth, depth / 2);
    top = Math.max(top, item.baseY + item.height);
    bottom = Math.min(bottom, item.baseY);
  }
  /**
   * 叠层时标签列贴在最外侧楼板的屏幕右外沿，相机绕方位后它可能落在任意水平方向，
   * 所以取景按「楼体外接圆 + 标签间距」留白，保证旋转过程中标签始终在画面内。
   */
  const stacked = props.floorId <= 0 && items.length > 1;
  const reach = stacked ? Math.hypot(halfWidth, halfDepth) + FLOOR_LABEL_GAP : 0;
  const minX = Math.min(-halfWidth, -reach);
  const maxX = Math.max(halfWidth, reach);
  const minZ = Math.min(-halfDepth, -reach);
  const maxZ = Math.max(halfDepth, reach);
  const center = new loaded.three.Vector3(
    (minX + maxX) / 2,
    (top + bottom) / 2,
    (minZ + maxZ) / 2
  );
  const half = new loaded.three.Vector3(
    (maxX - minX) / 2,
    (top - bottom) / 2,
    (maxZ - minZ) / 2
  );
  /** 单层看的是平面图，必须俯视；叠层看的是层叠结构，仰角压低才露出层间空气。 */
  current.frame(center, half, stacked ? undefined : 0.95);
}

function frameFocus() {
  const current = scene.value;
  const loaded = bundle.value;
  if (!current || !loaded) return;
  const id = props.focusShapeId;
  if (id <= 0) return;
  for (const item of visibleItems.value) {
    const shapes = shapesByFloor.value.get(item.floor.id);
    const target = shapes?.find((shape) => shape.shape.id === id);
    if (!target) continue;
    selectedId.value = id;
    const width = Number(item.floor.width_meters) || 1;
    const depth = Number(item.floor.depth_meters) || 1;
    const center = centerOf(target.geometry.points);
    const xs = target.geometry.points.map((point) => point.x);
    const ys = target.geometry.points.map((point) => point.y);
    const span = Math.max(8, Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    const point = new loaded.three.Vector3(center.x - width / 2, item.baseY + item.height / 2, center.y - depth / 2);
    /** 看单个图元要俯视才能看清平面轮廓，这里比总览的仰角高得多。 */
    const half = new loaded.three.Vector3(span / 2, item.height / 2, span / 2);
    current.frame(point, half, Math.PI / 3);
    return;
  }
}

/** 合批 mesh 上挂的三角面区间表：结构守卫后再用，避免把脏数据当区间。 */
function spansOf(object: Object3D): SpanRecord[] {
  const raw: unknown = object.userData.spans;
  if (!Array.isArray(raw)) return [];
  const spans: SpanRecord[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const record = item as { from?: unknown; count?: unknown; shapeId?: unknown };
    if (typeof record.from !== "number") continue;
    if (typeof record.count !== "number") continue;
    if (typeof record.shapeId !== "number") continue;
    spans.push({ from: record.from, count: record.count, shapeId: record.shapeId });
  }
  return spans;
}

/** 命中反查：合批后 faceIndex 是全局序号，用区间表定位到具体图元。 */
function pickAt(event: PointerEvent): number {
  const current = scene.value;
  const loaded = bundle.value;
  if (!current || !loaded) return 0;
  const rect = current.canvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return 0;
  const pointer = new loaded.three.Vector2(
    ((event.clientX - rect.left) / rect.width) * 2 - 1,
    -((event.clientY - rect.top) / rect.height) * 2 + 1
  );
  const raycaster = new loaded.three.Raycaster();
  raycaster.setFromCamera(pointer, current.camera);
  const targets = builtFloors.flatMap((entry) => entry.result.pickables);
  const hits = raycaster.intersectObjects(targets, false);
  for (const hit of hits) {
    const faceIndex = hit.faceIndex;
    if (typeof faceIndex !== "number") continue;
    const id = shapeIdAt(spansOf(hit.object), faceIndex);
    if (id > 0) return id;
  }
  return 0;
}

let pointerStart: { x: number; y: number } | null = null;

function onPointerDown(event: PointerEvent) {
  pointerStart = { x: event.clientX, y: event.clientY };
}

/** 拖拽旋转不算点选：位移超过阈值即视为轨道操作。 */
function onPointerUp(event: PointerEvent) {
  const start = pointerStart;
  pointerStart = null;
  if (!start) return;
  if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 6) return;
  const hitId = pickAt(event);
  selectedId.value = hitId;
  emit("select", allShapes.value.find((shape) => shape.id === hitId) ?? null);
}

function startLoad() {
  loadThree()
    .then((loaded) => {
      bundle.value = loaded;
    })
    .catch((reason: unknown) => {
      loadError.value = reason instanceof Error ? reason : new Error(String(reason));
    });
}

function retryLoad() {
  loadError.value = null;
  startLoad();
}

function refetch() {
  floorsQuery.refetch();
  for (const result of shapeQueries.value) result.refetch();
}

watch(
  [host, bundle],
  ([element, loaded], previous) => {
    const previousHost = previous?.[0] ?? null;
    if (scene.value && previousHost !== element) {
      clearBuilt();
      clearHighlighted();
      scene.value.dispose();
      scene.value = null;
    }
    if (!element || !loaded) return;
    if (!scene.value) scene.value = createThreeScene(loaded, element);
  },
  { flush: "post" }
);

watch([scene, structureKey], frameAll, { flush: "post" });

/** 定位目标一变就先清选中，避免取消目的地后信息卡停在上一个目标上。 */
watch(
  () => props.focusShapeId,
  () => {
    selectedId.value = 0;
  }
);

watch([scene, () => props.focusShapeId, shapesByFloor, () => props.floorId], frameFocus, { flush: "post" });

watch(
  [scene, stack, shapesByFloor, () => props.floorId, boothStates],
  () => {
    rebuildStatic();
    rebuildHighlight();
  },
  { flush: "post" }
);

watch([selectedId, () => props.focusShapeId, () => props.floorId], rebuildHighlight, { flush: "post" });

/** 换层或换建筑后清掉选中，避免信息卡停在上一个建筑的图元上。 */
watch([() => props.floorId, () => props.buildingId], () => {
  selectedId.value = 0;
});

onMounted(startLoad);

onBeforeUnmount(() => {
  clearBuilt();
  clearHighlighted();
  scene.value?.dispose();
  scene.value = null;
});
</script>

<template>
  <div :class="styles.root">
    <LoadingContainer :loading="isLoading" text="正在加载馆内地图">
      <ErrorState v-if="error" :error="error" @btn-click="refetch" />
      <ErrorState v-else-if="loadError" :error="loadError" @btn-click="retryLoad" />
      <div v-else :class="styles.canvasWrap" :style="{ height }">
        <div
          ref="host"
          :class="styles.canvasHost"
          @pointerdown="onPointerDown"
          @pointerup="onPointerUp"
          @contextmenu.prevent
        />
        <div v-if="isEmpty" :class="styles.emptyOverlay">
          <EmptyState
            description="该建筑还没有可展示的楼层"
          />
        </div>
        <SelectedCard
          :shape="selected"
          :booth-state="selectedBoothState"
          :occupancies="selectedOccupancies"
        />
      </div>
    </LoadingContainer>
  </div>
</template>