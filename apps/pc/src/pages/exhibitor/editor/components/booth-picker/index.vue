<script setup lang="ts">
import { useQuery } from "@tanstack/vue-query";
import { MAP_QUERY_KEY } from "api/query-key";
import type { exhibitor as Exhibitor, map as MapModel } from "api/types";
import dayjs from "dayjs";
import { formatMonthDayTime } from "@/utils/datetime";
import { computed, watch } from "vue";
import { EmptyState, ErrorState } from "shared";

import { mapService } from "../../../../../api";
import IndoorMap from "../../../../../components/indoor-map/index.vue";
import { useBuildingFloors, useFloorData } from "../../../../../components/indoor-map/use-floor-data";

import styles from "./index.module.scss";

const props = defineProps<{
  /** 已选场馆 id；为空表示还没选场馆 */
  venueId: number | null;
  /** 已选建筑 id */
  buildingId: number | null;
  /** 已选楼层 id */
  floorId: number | null;
  /** 已选展位与时段 */
  booths: Exhibitor.MeetingBooth[];
  /** 会议开始时间，作为展位时段默认值 */
  starts: string;
  /** 会议结束时间 */
  ends: string;
}>();

const emit = defineEmits<{
  "update:buildingId": [value: number | null];
  "update:floorId": [value: number | null];
  "update:booths": [value: Exhibitor.MeetingBooth[]];
}>();

const buildingsQuery = useQuery({
  queryKey: computed(() => [MAP_QUERY_KEY.BUILDINGS, props.venueId ?? 0]),
  queryFn: () => mapService.Buildings(props.venueId ?? 0),
  enabled: computed(() => (props.venueId ?? 0) > 0),
  staleTime: Infinity
});

const buildings = computed<MapModel.Building[]>(() => buildingsQuery.data.value ?? []);

const buildingIdRef = computed(() => props.buildingId ?? 0);
const floorsQuery = useBuildingFloors(buildingIdRef);
const floors = computed<MapModel.Floor[]>(() => floorsQuery.floors.value);

const floorIdRef = computed(() => props.floorId ?? 0);
const { shapes } = useFloorData(floorIdRef);

/** 建筑或楼层任一读取失败都收敛到同一个错误位，避免失败被空态掩盖。 */
const error = computed<Error | null>(() => buildingsQuery.error.value ?? floorsQuery.error.value);

function retryTree() {
  buildingsQuery.refetch();
  floorsQuery.refetch();
}

/** 建筑就绪后落到首个可用项；缓存温热时首帧已非空，故必须 immediate。 */
watch(
  buildings,
  (list) => {
    if (props.buildingId != null && list.some((item) => item.id === props.buildingId)) return;
    emit("update:buildingId", list[0]?.id ?? null);
  },
  { immediate: true }
);

watch(
  floors,
  (list) => {
    if (props.floorId != null && list.some((item) => item.id === props.floorId)) return;
    emit("update:floorId", list[0]?.id ?? null);
  },
  { immediate: true }
);

const pickedIds = computed(() => props.booths.map((item) => item.shapeId));

/**
 * 换建筑/换楼层必须清空已选展位，与换场馆同构。
 * 不清会让上一层的展位留在列表里、名称退化成「展位 #id」，
 * 且直到最后一步提交才被后端「展位不属于所选楼层」拦下。
 * 只在「原本已选定 → 换成另一个」时清，避免初始化自动回退时误清草稿。
 */
watch(
  [() => props.buildingId, () => props.floorId],
  ([nextBuilding, nextFloor], [prevBuilding, prevFloor]) => {
    if (props.booths.length === 0) return;
    const switched =
      (prevBuilding != null && nextBuilding !== prevBuilding) ||
      (prevFloor != null && nextFloor !== prevFloor);
    if (!switched) return;
    emit("update:booths", []);
  }
);

/** 占用查询时间窗取所有已选展位时段的包络，一次请求覆盖全部冲突判断。 */
const windowFrom = computed(() => {
  const list = props.booths.map((item) => item.starts).filter((item) => item.length > 0);
  return [...list].sort()[0] ?? "";
});

const windowTo = computed(() => {
  const list = props.booths.map((item) => item.ends).filter((item) => item.length > 0);
  return [...list].sort().at(-1) ?? "";
});

const occupanciesQuery = useQuery({
  queryKey: computed(() => [
    MAP_QUERY_KEY.OCCUPANCIES,
    props.floorId ?? 0,
    windowFrom.value,
    windowTo.value,
    pickedIds.value.join(",")
  ]),
  queryFn: () =>
    mapService.Occupancies({
      shapeIds: pickedIds.value.join(","),
      from: windowFrom.value || undefined,
      to: windowTo.value || undefined
    }),
  enabled: computed(() => pickedIds.value.length > 0 && windowFrom.value !== "" && windowTo.value !== ""),
  staleTime: 30_000
});

const occupancyRows = computed<MapModel.Occupancy[]>(() => occupanciesQuery.data.value ?? []);

/**
 * 整点化：后端要求时段起止落在整点，且必须落在会议时间范围内。
 * 故开始向上取整、结束向下取整——向下取整开始会让时段早于会议开始，被后端拒绝。
 */
function toHourStart(value: string): string {
  if (!value) return "";
  const at = dayjs(value);
  const floored = at.minute(0).second(0).millisecond(0);
  return (floored.isBefore(at) ? floored.add(1, "hour") : floored).format("YYYY-MM-DD[T]HH:mm");
}

function toHourEnd(value: string): string {
  if (!value) return "";
  return dayjs(value).minute(0).second(0).millisecond(0).format("YYYY-MM-DD[T]HH:mm");
}

const defaultStarts = computed(() => toHourStart(props.starts));
const defaultEnds = computed(() => toHourEnd(props.ends));

/**
 * 先选展位、后填会议时间时，展位时段在选中那一刻拿到的默认值是空串。
 * 会议时间补齐后要把这些空时段回填成默认值，否则行内永远提示「请先设置时段」。
 * 只补空值：用户已手动设过的时段不覆盖。
 */
watch(
  [defaultStarts, defaultEnds],
  ([starts, ends]) => {
    if (starts === "" && ends === "") return;
    const stale = props.booths.some((item) => !item.starts || !item.ends);
    if (!stale) return;
    emit(
      "update:booths",
      props.booths.map((item) => ({
        ...item,
        starts: item.starts || starts,
        ends: item.ends || ends
      }))
    );
  },
  { immediate: true }
);

/** 时段是否落在会议范围内：超范围后端会拒绝，前端先标出来，免得到提交才报错。 */
function outOfRange(booth: Exhibitor.MeetingBooth): string {
  if (!booth.starts || !booth.ends) return "请先为展位设置时段";
  if (!dayjs(booth.ends).isAfter(dayjs(booth.starts))) return "结束时间须晚于开始时间";
  if (props.starts && dayjs(booth.starts).isBefore(dayjs(props.starts))) return "开始时间早于会议开始时间";
  if (props.ends && dayjs(booth.ends).isAfter(dayjs(props.ends))) return "结束时间晚于会议结束时间";
  return "";
}

function shapeName(id: number): string {
  const shape = shapes.value.find((item) => item.id === id);
  if (!shape) return `展位 #${id}`;
  return shape.name.trim() || `展位 #${id}`;
}

/** 冲突只做软提示：命中已有 EFFECTIVE 占用即标出冲突会议，不阻止提交。 */
const conflicts = computed(() => {
  const result: Record<number, MapModel.Occupancy[]> = {};
  for (const booth of props.booths) {
    if (!booth.starts || !booth.ends) continue;
    const hits = occupancyRows.value.filter(
      (row) =>
        row.shape_id === booth.shapeId &&
        dayjs(row.starts).isBefore(dayjs(booth.ends)) &&
        dayjs(row.ends).isAfter(dayjs(booth.starts))
    );
    if (hits.length > 0) result[booth.shapeId] = hits;
  }
  return result;
});

function conflictText(shapeId: number): string {
  const hits = conflicts.value[shapeId];
  if (!hits) return "";
  return hits
    .map((row) => `${formatMonthDayTime(row.starts)} 起已被${row.title ? `「${row.title}」` : "其他议程"}占用`)
    .join("；");
}

function onPick(shape: MapModel.Shape) {
  if (props.booths.some((item) => item.shapeId === shape.id)) {
    emit(
      "update:booths",
      props.booths.filter((item) => item.shapeId !== shape.id)
    );
    return;
  }
  emit("update:booths", [
    ...props.booths,
    { shapeId: shape.id, starts: defaultStarts.value, ends: defaultEnds.value }
  ]);
}

function updateTime(index: number, key: "starts" | "ends", value: string) {
  const next = key === "starts" ? toHourStart(value) : toHourEnd(value);
  emit(
    "update:booths",
    props.booths.map((item, i) => (i === index ? { ...item, [key]: next } : item))
  );
}

function removeBooth(shapeId: number) {
  emit(
    "update:booths",
    props.booths.filter((item) => item.shapeId !== shapeId)
  );
}
</script>

<template>
  <section :class="styles.root">
    <header :class="styles.head">
      <h3>馆内展位</h3>
    </header>

    <div :class="styles.selects">
      <el-select
        :model-value="buildingId ?? null"
        placeholder="选择建筑"
        clearable
        :disabled="buildings.length === 0"
        @update:model-value="emit('update:buildingId', $event as number | null)"
      >
        <el-option v-for="item in buildings" :key="item.id" :value="item.id" :label="item.name" />
      </el-select>
      <el-select
        :model-value="floorId ?? null"
        placeholder="选择楼层"
        clearable
        :disabled="floors.length === 0"
        @update:model-value="emit('update:floorId', $event as number | null)"
      >
        <el-option v-for="item in floors" :key="item.id" :value="item.id" :label="item.name" />
      </el-select>
    </div>

    <ErrorState
      v-if="error"
      :error="error"
      @btn-click="retryTree"
    />

    <EmptyState
      v-else-if="venueId && !buildingsQuery.isLoading && buildings.length === 0"
      description="该场馆还没有已发布建筑"
    />

    <IndoorMap
      v-else-if="floorId"
      :floor-id="floorId"
      :from="windowFrom"
      :to="windowTo"
      height="380px"
      pick-mode
      :picked-ids="pickedIds"
      @pick="onPick"
    />

    <EmptyState
      v-else-if="venueId && buildings.length > 0"
      description="该建筑还没有已发布楼层"
    />

    <div v-if="booths.length > 0" :class="styles.list">
      <div v-for="(booth, i) in booths" :key="booth.shapeId" :class="styles.row">
        <span :class="styles.name">{{ shapeName(booth.shapeId) }}</span>
        <el-date-picker
          :model-value="booth.starts"
          type="datetime"
          value-format="YYYY-MM-DDTHH:mm"
          placeholder="开始"
          @update:model-value="updateTime(i, 'starts', $event as string)"
        />
        <el-date-picker
          :model-value="booth.ends"
          type="datetime"
          value-format="YYYY-MM-DDTHH:mm"
          placeholder="结束"
          @update:model-value="updateTime(i, 'ends', $event as string)"
        />
        <el-button text type="danger" @click="removeBooth(booth.shapeId)">移除</el-button>
        <p v-if="outOfRange(booth)" :class="styles.warn">{{ outOfRange(booth) }}</p>
        <p v-if="conflicts[booth.shapeId]" :class="styles.conflict">{{ conflictText(booth.shapeId) }}</p>
      </div>
    </div>
  </section>
</template>