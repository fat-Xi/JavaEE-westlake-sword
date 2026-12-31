<script setup lang="ts">
import { useQuery } from "@tanstack/vue-query";
import { MAP_QUERY_KEY } from "api/query-key";
import type { map as MapModel } from "api/types";
import { computed, ref, watch } from "vue";
import { EmptyState, ErrorState, LoadingContainer } from "shared";
import EyeIcon from "~icons/mdi/eye";
import EyeOffIcon from "~icons/mdi/eye-off";
import FitIcon from "~icons/mdi/fit-to-page-outline";
import GridIcon from "~icons/mdi/grid";
import GridOffIcon from "~icons/mdi/grid-off";
import ZoomInIcon from "~icons/mdi/magnify-plus-outline";
import ZoomOutIcon from "~icons/mdi/magnify-minus-outline";

import { mapService } from "../../api";
import { type BoothState } from "./constants";
import { centerOf } from "./geometry";
import BackdropLayer from "./layers/backdrop.vue";
import GeometryLayer from "./layers/geometry.vue";
import InteractionLayer from "./layers/interaction.vue";
import LabelsLayer from "./layers/labels.vue";
import PinsLayer from "./layers/pins.vue";
import SelectedCard from "./selected-card.vue";
import { useFloorData } from "./use-floor-data";
import { useMapPanZoom } from "./use-map-pan-zoom";

import styles from "./index.module.scss";

const props = withDefaults(
  defineProps<{
    /** 当前楼层 id；0 表示未选楼层 */
    floorId: number;
    /** 需要定位高亮的图元 id（议程绑定的房间）；0 表示只打开楼层不定位 */
    focusShapeId?: number;
    /** 占用着色时间窗起点（ISO 字符串）；为空则全部按中性色渲染 */
    from?: string;
    /** 占用着色时间窗终点 */
    to?: string;
    /** 画布高度；矮容器（展商议程卡片）传 240px */
    height?: string;
    /** 是否显示缩放工具条与比例尺 */
    controls?: boolean;
    /** 选展位子模式：只允许点选展位，维修中的展位拒绝点击 */
    pickMode?: boolean;
    /** 已被选中的展位 id（多选），用于额外描边；仅在 pickMode 下有意义 */
    pickedIds?: number[];
  }>(),
  {
    focusShapeId: 0,
    from: "",
    to: "",
    height: "420px",
    controls: true,
    pickMode: false,
    pickedIds: () => []
  }
);

const emit = defineEmits<{
  select: [shape: MapModel.Shape | null];
  pick: [shape: MapModel.Shape];
}>();

const canvas = ref<HTMLElement | null>(null);
const selectedId = ref(0);
const imageShown = ref(true);
const gridShown = ref(true);

const floorIdRef = computed(() => props.floorId);

const { floor, renderShapes, world, isLoading, error, refetch } = useFloorData(floorIdRef);

const panZoom = useMapPanZoom(canvas, world);
const { transform, zoomIn, zoomOut, fit, centerOn, onWheel, startPan, dragged, scaleBar } = panZoom;

/** 反向缩放：DOM 文字与图标层用 1/k 抵消画布缩放，字号恒定。 */
const inverse = computed(() => 1 / panZoom.state.value.k);

/**
 * 网格步长（米）随缩放自适应：默认 1 米，只有当 1 米线在屏幕上挤到 3px 以内、
 * 糊成一片底色时才退到 2/5/10 米。与编辑器用同一套规则，两处网格密度一致。
 */
const GRID_STEPS = [1, 2, 5, 10, 20, 50, 100];
const gridStep = computed(() => {
  const k = panZoom.state.value.k;
  return GRID_STEPS.find((step) => step * k >= 3) ?? GRID_STEPS[GRID_STEPS.length - 1]!;
});

function meterTicks(size: number, step: number) {
  return Array.from({ length: Math.floor(size / step) + 1 }, (_, i) => i * step);
}

const minorTicks = computed(() => {
  if (!gridShown.value) return { xs: [], ys: [] };
  const step = gridStep.value;
  return {
    xs: meterTicks(world.value.width, step),
    ys: meterTicks(world.value.height, step)
  };
});

/** 主网格线：每 10 条细线加重一条，用于数格。 */
const majorTicks = computed(() => {
  if (!gridShown.value) return { xs: [], ys: [] };
  const step = gridStep.value * 10;
  return {
    xs: meterTicks(world.value.width, step),
    ys: meterTicks(world.value.height, step)
  };
});

/** 网格线宽按 1/k 反算，屏幕上恒为 1px；否则放大后网格线会变成一条条色带。 */
const gridHairline = computed(() => `${1 / panZoom.state.value.k}px`);

const gridTitle = computed(() => (gridShown.value ? "网格已显示，点击隐藏" : "网格已隐藏，点击显示"));

/** 有底图时网格默认关闭：底图本身带线稿，再叠一层网格只是噪音；无底图时网格提供尺度参照。 */
watch(
  () => [props.floorId, floor.value?.imageUrl] as const,
  () => {
    gridShown.value = !floor.value?.imageUrl;
  }
);

const booths = computed(() => renderShapes.value.filter((item) => item.shape.kind === "BOOTH"));

const boothIds = computed(() => booths.value.map((item) => item.shape.id));

/** 只有传入时间窗才查占用：没有时间窗就没有「占用」语义。 */
const occupancies = useQuery({
  queryKey: computed(() => [
    MAP_QUERY_KEY.OCCUPANCIES,
    props.floorId,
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
  for (const item of booths.value) {
    if (item.shape.availability === "MAINTENANCE") states[item.shape.id] = "MAINTENANCE";
    else if (occupied.has(item.shape.id)) states[item.shape.id] = "OCCUPIED";
    else states[item.shape.id] = "IDLE";
  }
  return states;
});

const selected = computed<MapModel.Shape | null>(
  () => renderShapes.value.find((item) => item.shape.id === selectedId.value)?.shape ?? null
);

/** 选中展位的占用明细：信息卡列出占用时段与会议名，让读者知道「被什么占着」。 */
const selectedOccupancies = computed(() =>
  selectedId.value === 0
    ? []
    : occupancyRows.value.filter((row) => row.shape_id === selectedId.value)
);

const selectedBoothState = computed<BoothState | null>(() =>
  selectedId.value === 0 ? null : (boothStates.value[selectedId.value] ?? null)
);

/** 选展位子模式下维修中的展位不可选：热区显示禁用光标，点击无响应。 */
const disabledIds = computed(() =>
  props.pickMode
    ? booths.value.filter((item) => item.shape.availability === "MAINTENANCE").map((item) => item.shape.id)
    : []
);

function onSelect(shape: MapModel.Shape) {
  if (dragged.value) return;
  if (props.pickMode) {
    if (shape.kind !== "BOOTH") return;
    selectedId.value = shape.id;
    emit("pick", shape);
    return;
  }
  selectedId.value = shape.id === selectedId.value ? 0 : shape.id;
  emit("select", selectedId.value === 0 ? null : shape);
}

watch(
  () => props.focusShapeId,
  () => {
    selectedId.value = 0;
  }
);

/** 定位：数据到位后把目标图元居中放大，并保持呼吸描边。 */
watch(
  [renderShapes, () => props.focusShapeId, () => world.value.width],
  () => {
    if (props.focusShapeId <= 0) return;
    if (world.value.width <= 0) return;
    const target = renderShapes.value.find((item) => item.shape.id === props.focusShapeId);
    if (!target) return;
    selectedId.value = props.focusShapeId;
    centerOn(centerOf(target.geometry.points));
  },
  { flush: "post", immediate: true }
);

const focusId = computed(() => props.focusShapeId);
</script>

<template>
  <div :class="styles.root">
    <LoadingContainer :loading="isLoading" text="正在加载楼层数据">
      <ErrorState v-if="error" :error="error" @btn-click="refetch" />
      <div v-else :class="styles.canvasWrap" :style="{ height }">
        <div
          ref="canvas"
          :class="styles.canvas"
          @wheel="onWheel"
          @pointerdown="startPan"
          @contextmenu.prevent
        >
          <div :class="styles.viewport" :style="{ transform, width: `${world.width}px`, height: `${world.height}px` }">
            <BackdropLayer
              :image-url="floor?.imageUrl ?? ''"
              :width="world.width"
              :height="world.height"
              :shown="imageShown"
            />
            <!-- 网格只铺楼层范围（米制、随缩放自适应），且位于图元之下：不再是「铺满屏幕、拖到哪都有」的旧式背景 -->
            <svg
              :class="styles.gridLayer"
              :viewBox="`0 0 ${world.width} ${world.height}`"
              :style="{ '--grid-hairline': gridHairline }"
              aria-hidden="true"
            >
              <g :class="styles.gridMinor">
                <line
                  v-for="x in minorTicks.xs"
                  :key="`mx-${x}`"
                  :x1="x"
                  y1="0"
                  :x2="x"
                  :y2="world.height"
                />
                <line
                  v-for="y in minorTicks.ys"
                  :key="`my-${y}`"
                  x1="0"
                  :y1="y"
                  :x2="world.width"
                  :y2="y"
                />
              </g>
              <g :class="styles.gridMajor">
                <line
                  v-for="x in majorTicks.xs"
                  :key="`gx-${x}`"
                  :x1="x"
                  y1="0"
                  :x2="x"
                  :y2="world.height"
                />
                <line
                  v-for="y in majorTicks.ys"
                  :key="`gy-${y}`"
                  x1="0"
                  :y1="y"
                  :x2="world.width"
                  :y2="y"
                />
              </g>
            </svg>
            <GeometryLayer
              :shapes="renderShapes"
              :width="world.width"
              :height="world.height"
              :booth-states="boothStates"
              :selected-id="selectedId"
            />
            <InteractionLayer
              :shapes="renderShapes"
              :width="world.width"
              :height="world.height"
              :selected-id="selectedId"
              :focus-id="focusId"
              :picked-ids="props.pickedIds"
              :disabled-ids="disabledIds"
              @select="onSelect"
            />
            <LabelsLayer :shapes="renderShapes" :inverse="inverse" />
            <PinsLayer
              :shapes="renderShapes"
              :inverse="inverse"
              :selected-id="selectedId"
              @select="onSelect"
            />
          </div>

          <EmptyState
            v-if="renderShapes.length === 0"
            :class="styles.empty"
            description="该楼层还没有图元"
          />

          <div v-if="controls" :class="styles.toolbar">
            <el-button size="small" :class="styles.iconButton" title="缩小" @click="zoomOut">
              <component :is="ZoomOutIcon" />
            </el-button>
            <el-button size="small" :class="styles.iconButton" title="放大" @click="zoomIn">
              <component :is="ZoomInIcon" />
            </el-button>
            <el-button size="small" :class="styles.iconButton" title="适配画布" @click="fit">
              <component :is="FitIcon" />
            </el-button>
            <el-button
              size="small"
              :class="[styles.iconButton, gridShown ? styles.toolActive : '']"
              :title="gridTitle"
              @click="gridShown = !gridShown"
            >
              <component :is="gridShown ? GridIcon : GridOffIcon" />
            </el-button>
            <el-button
              v-if="floor?.imageUrl"
              size="small"
              :class="[styles.iconButton, imageShown ? styles.toolActive : '']"
              :title="imageShown ? '隐藏底图' : '显示底图'"
              @click="imageShown = !imageShown"
            >
              <component :is="imageShown ? EyeIcon : EyeOffIcon" />
            </el-button>
          </div>

          <div v-if="controls" :class="styles.scale">
            <span :class="styles.scaleBar" :style="{ width: `${scaleBar.px}px` }" />
            <span :class="styles.scaleText">{{ scaleBar.meters }} 米</span>
          </div>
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