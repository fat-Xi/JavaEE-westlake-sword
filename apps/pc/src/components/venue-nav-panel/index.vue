<script setup lang="ts">
import { computed } from "vue";
import { EmptyState } from "shared";

import AmapView from "../amap-view/index.vue";

import styles from "./index.module.scss";

const props = withDefaults(
  defineProps<{
    /** 场馆经度（GCJ-02）；0 表示未绑定场馆 */
    lng?: number;
    /** 场馆纬度（GCJ-02） */
    lat?: number;
    /** 场馆名称 */
    name?: string;
    /** 场馆地址文本 */
    address?: string;
    /** 场馆城市 */
    city?: string;
    /** 卡片标题 */
    title?: string;
    /** 画布高度，默认 320px；展商议程卡片传 180px 适配其矮容器 */
    height?: string;
  }>(),
  { lng: 0, lat: 0, name: "", address: "", city: "", title: "会场位置", height: "320px" }
);

const emit = defineEmits<{
  error: [message: Error];
}>();

/** 坐标缺失即「未绑定场馆」，是业务空态而非加载失败。 */
const bound = computed(() => props.lng !== 0 && props.lat !== 0);
</script>

<template>
  <div :class="styles.root">
    <header :class="styles.head">
      <span :class="styles.title">{{ title }}</span>
      <span v-if="bound" :class="styles.place">{{ name }}</span>
    </header>
    <AmapView
      v-if="bound"
      mode="viewer"
      :lng="lng"
      :lat="lat"
      :name="name"
      :address="address"
      :city="city"
      :height="height"
      @error="emit('error', $event)"
    />
    <EmptyState v-else description="该会议未设置会场位置" />
    <p v-if="bound && address" :class="styles.address">{{ address }}</p>
  </div>
</template>
