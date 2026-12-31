<script setup lang="ts">
import { computed } from "vue";

import styles from "../index.module.scss";

const props = withDefaults(
  defineProps<{
    /** 底图地址；空串表示该楼层没有底图 */
    imageUrl: string;
    /** 画布宽（米） */
    width: number;
    /** 画布深（米） */
    height: number;
    /** 「显示底图」开关，只影响可见性不改数据 */
    shown?: boolean;
  }>(),
  { shown: true }
);

/**
 * 底图铺满整个 viewBox：ADMIN 是看着这张垫图点的坐标，
 * 铺满规则固定则图元与底图永远同域，长宽比不符只会轻微变形。
 */
const viewBox = computed(() => `0 0 ${props.width} ${props.height}`);
</script>

<template>
  <svg
    v-if="imageUrl && shown"
    :class="[styles.layer, styles.backdrop]"
    :viewBox="viewBox"
    preserveAspectRatio="none"
    aria-hidden="true"
  >
    <image
      x="0"
      y="0"
      :width="width"
      :height="height"
      preserveAspectRatio="none"
      :href="imageUrl"
    />
  </svg>
</template>
