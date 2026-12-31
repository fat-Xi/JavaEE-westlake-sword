<script setup lang="ts">
import { defineAsyncComponent } from "vue";

import styles from "./index.module.scss";

const Viewer = defineAsyncComponent(() => import("./viewer.vue"));
const Picker = defineAsyncComponent(() => import("./picker.vue"));

withDefaults(
  defineProps<{
    /** 渲染模式：只读查看 / 选点 */
    mode?: "viewer" | "picker";
    /** 场馆经度（GCJ-02） */
    lng?: number;
    /** 场馆纬度（GCJ-02） */
    lat?: number;
    /** 场馆名称 */
    name?: string;
    /** 场馆地址文本 */
    address?: string;
    /** 城市，用于选点搜索召回 */
    city?: string;
    /** 初始缩放级别 */
    zoom?: number;
    /** 画布高度；<300px 时组件自动收敛为只留底图 */
    height?: string;
    /** 场馆内各建筑的轮廓多边形，用于在地图上高亮建筑范围 */
    footprints?: FootprintArea[];
  }>(),
  { mode: "viewer", lng: 0, lat: 0, name: "", address: "", city: "", zoom: 16, height: "320px" }
);

import type { FootprintArea } from "./footprint";

const emit = defineEmits<{
  pick: [value: { lng: number; lat: number }];
  address: [value: { formatted: string; city: string }];
  error: [message: Error];
}>();
</script>

<template>
  <div :class="styles.root">
    <Viewer
      v-if="mode === 'viewer'"
      :lng="lng"
      :lat="lat"
      :name="name"
      :address="address"
      :zoom="zoom"
      :height="height"
      :footprints="footprints"
      @error="emit('error', $event)"
    />
    <Picker
      v-else
      :lng="lng"
      :lat="lat"
      :city="city"
      :height="height"
      @pick="emit('pick', $event)"
      @address="emit('address', $event)"
      @error="emit('error', $event)"
    />
  </div>
</template>
