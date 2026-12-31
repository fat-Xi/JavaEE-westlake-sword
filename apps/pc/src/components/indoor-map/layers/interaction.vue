<script setup lang="ts">
import { computed } from "vue";

import { polygonPath, type RenderShape } from "../geometry";
import styles from "../index.module.scss";

const props = defineProps<{
  /** 已换算为米制的图元 */
  shapes: RenderShape[];
  /** 画布宽（米） */
  width: number;
  /** 画布深（米） */
  height: number;
  /** 当前选中的图元 id，0 表示无 */
  selectedId: number;
  /** 需要呼吸描边定位的图元 id，0 表示无 */
  focusId: number;
  /** 选展位子模式下已选中的展位 id 集合，额外描边 */
  pickedIds?: number[];
  /** 不可点选的图元 id 集合：热区显示禁用光标，点击不产生选择 */
  disabledIds?: number[];
}>();

const emit = defineEmits<{
  select: [shape: RenderShape["shape"]];
}>();

const viewBox = computed(() => `0 0 ${props.width} ${props.height}`);

/**
 * 交互层只覆盖多边形（房间/展位）：线段与点位的命中区太窄，
 * 点位由 DOM 图标层承担点击，墙体不需要点选。
 */
const areas = computed(() =>
  props.shapes.filter((item) => item.geometry.type === "polygon")
);

const selected = computed(() => areas.value.find((item) => item.shape.id === props.selectedId) ?? null);
const focused = computed(() => areas.value.find((item) => item.shape.id === props.focusId) ?? null);

/** 多选描边只给展位：房间与点位在选展位子模式里不参与选择。 */
const picked = computed(() => {
  const ids = new Set(props.pickedIds ?? []);
  return areas.value.filter((item) => ids.has(item.shape.id));
});

const disabled = computed(() => new Set(props.disabledIds ?? []));

function select(item: RenderShape) {
  if (disabled.value.has(item.shape.id)) return;
  emit("select", item.shape);
}
</script>

<template>
  <svg :class="[styles.layer, styles.interaction]" :viewBox="viewBox">
    <path
      v-for="item in areas"
      :key="item.shape.id"
      :d="polygonPath(item.geometry.points)"
      :class="[styles.hotArea, disabled.has(item.shape.id) && styles.hotAreaDisabled]"
      role="button"
      tabindex="0"
      :aria-disabled="disabled.has(item.shape.id) ? 'true' : undefined"
      @click.stop="select(item)"
      @keydown.enter.prevent="select(item)"
    />
    <path
      v-for="item in picked"
      :key="`picked-${item.shape.id}`"
      :d="polygonPath(item.geometry.points)"
      :class="styles.picked"
    />
    <path
      v-if="selected"
      :key="`selected-${selected.shape.id}`"
      :d="polygonPath(selected.geometry.points)"
      :class="styles.selected"
    />
    <path
      v-if="focused"
      :key="`focus-${focused.shape.id}`"
      :d="polygonPath(focused.geometry.points)"
      :class="styles.focus"
    />
  </svg>
</template>
