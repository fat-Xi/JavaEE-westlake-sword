<script setup lang="ts">
import { computed } from "vue";

import { centerOf, type RenderShape } from "../geometry";
import styles from "../index.module.scss";

const props = defineProps<{
  /** 已换算为米制的图元 */
  shapes: RenderShape[];
  /** 反向缩放倍数，等于 1 / k，抵消画布缩放以保持字号恒定 */
  inverse: number;
}>();

/** 只给有名字的多边形打文字：墙体、门洞、无名的点没有可读内容。 */
const labels = computed(() =>
  props.shapes
    .filter((item) => item.geometry.type === "polygon" && item.shape.name.trim().length > 0)
    .map((item) => {
      const center = centerOf(item.geometry.points);
      return {
        id: item.shape.id,
        name: item.shape.name,
        left: `${center.x}px`,
        top: `${center.y}px`,
        scale: props.inverse
      };
    })
);
</script>

<template>
  <div :class="styles.labels" aria-hidden="true">
    <span
      v-for="item in labels"
      :key="item.id"
      :class="styles.label"
      :style="{
        left: item.left,
        top: item.top,
        transform: `translate(-50%, -50%) scale(${item.scale})`
      }"
    >{{ item.name }}</span>
  </div>
</template>
