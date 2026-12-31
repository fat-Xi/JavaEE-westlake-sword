<script setup lang="ts">
import { computed } from "vue";

import type { BoothState } from "../constants";
import { polygonPath, segmentPath, type MeterPoint, type RenderShape } from "../geometry";
import styles from "../index.module.scss";

const props = defineProps<{
  /** 已换算为米制的图元 */
  shapes: RenderShape[];
  /** 画布宽（米） */
  width: number;
  /** 画布深（米） */
  height: number;
  /** 展位着色状态；未传入时间窗时为空对象，全部按中性色渲染 */
  boothStates: Record<number, BoothState>;
  /** 选中图元 id，0 表示未选中：选中项排到同组末尾，压住后画的同级图元 */
  selectedId?: number;
}>();

const viewBox = computed(() => `0 0 ${props.width} ${props.height}`);

/**
 * 选中项在同组内提到末尾：SVG 按文档顺序叠放，后画的盖住先画的。
 * 持久层级由 `sort` 落库决定（点选即置顶），这里只兜住「置顶回包未到」的那一帧，
 * 让点击反馈立刻可见，而不是等一次网络往返后才跳上来。
 */
function raiseSelected(items: RenderShape[]): RenderShape[] {
  const index = items.findIndex((item) => item.shape.id === props.selectedId);
  if (index < 0 || index === items.length - 1) return items;
  const raised = items.slice();
  const picked = raised.splice(index, 1)[0];
  if (picked) raised.push(picked);
  return raised;
}

const areas = computed(() =>
  raiseSelected(props.shapes.filter((item) => item.geometry.type === "polygon"))
);

const lines = computed(() =>
  raiseSelected(props.shapes.filter((item) => item.geometry.type === "segment"))
);

function areaClass(kind: RenderShape["shape"]["kind"], id: number) {
  if (kind !== "BOOTH") return styles.room;
  const state = props.boothStates[id] ?? "IDLE";
  if (state === "OCCUPIED") return styles.boothOccupied;
  if (state === "MAINTENANCE") return styles.boothMaintenance;
  return styles.booth;
}

function areaPath(points: MeterPoint[]) {
  return polygonPath(points);
}

function linePath(points: MeterPoint[]) {
  return segmentPath(points);
}
</script>

<template>
  <svg :class="styles.layer" :viewBox="viewBox" aria-hidden="true">
    <path
      v-for="item in areas"
      :key="item.shape.id"
      :d="areaPath(item.geometry.points)"
      :class="areaClass(item.shape.kind, item.shape.id)"
    />
    <path
      v-for="item in lines"
      :key="item.shape.id"
      :d="linePath(item.geometry.points)"
      :class="item.shape.kind === 'DOOR' ? styles.door : styles.wall"
    />
  </svg>
</template>
