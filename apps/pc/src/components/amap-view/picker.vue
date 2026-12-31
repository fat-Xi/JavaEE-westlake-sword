<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";
import { useDebounceFn, useElementSize } from "@vueuse/core";

import { mapService } from "../../api";
import type { map as MapModel } from "api/types";

import { loadAmap } from "./use-amap";
import type {
  AMapLngLat,
  AMapMapInstance,
  AMapMapEvent,
  AMapMarkerInstance,
  AMapNamespace
} from "./types";

import styles from "./index.module.scss";

const props = withDefaults(
  defineProps<{
    /** 已选经度；0 表示未选 */
    lng?: number;
    /** 已选纬度；0 表示未选 */
    lat?: number;
    /** 城市，用于输入提示的召回范围 */
    city?: string;
    /** 画布高度；小于 300px 时收敛搜索区 */
    height?: string;
  }>(),
  { lng: 0, lat: 0, city: "", height: "320px" }
);

const emit = defineEmits<{
  /** 选点变化（点击地图或选中联想项） */
  pick: [value: { lng: number; lat: number }];
  /** 反查到的地址文本 */
  address: [value: { formatted: string; city: string }];
  /** 地图加载失败 */
  error: [message: Error];
}>();

const container = ref<HTMLElement | null>(null);
const amap = shallowRef<AMapNamespace | null>(null);
const map = shallowRef<AMapMapInstance | null>(null);
const marker = shallowRef<AMapMarkerInstance | null>(null);

const loading = ref(true);
const failed = ref<Error | null>(null);

const keywords = ref("");
const tips = ref<MapModel.GeoTip[]>([]);
const tipsLoading = ref(false);
const tipsError = ref<Error | null>(null);

const hasPoint = computed(() => props.lng !== 0 && props.lat !== 0);

const canvasStyle = computed(() => ({ height: props.height }));

/** 容器从 display:none 展开时高德不会自动重算尺寸，需在可见后 resize。 */
const { width: boxWidth, height: boxHeight } = useElementSize(container);
watch([boxWidth, boxHeight], ([w, h]) => {
  if (w > 0 && h > 0) map.value?.resize();
});

function place(lng: number, lat: number, recenter: boolean) {
  const instance = map.value;
  const ns = amap.value;
  if (!instance || !ns) return;
  if (marker.value) marker.value.setMap(null);
  marker.value = new ns.Marker({ position: [lng, lat], map: instance });
  if (recenter) instance.setCenter([lng, lat]);
}

async function reverse(lng: number, lat: number) {
  try {
    const res = await mapService.Regeo({ lng, lat });
    emit("address", { formatted: res.data.formatted, city: res.data.city ?? "" });
  } catch {
    // 反查失败不影响选点本身：坐标已确定，地址文本可由用户手填。
  }
}

function handleClick(event: AMapMapEvent) {
  const lnglat: AMapLngLat = event.lnglat;
  const lng = Number(lnglat.getLng().toFixed(6));
  const lat = Number(lnglat.getLat().toFixed(6));
  place(lng, lat, false);
  emit("pick", { lng, lat });
  void reverse(lng, lat);
}

async function setup() {
  if (!container.value) return;
  loading.value = true;
  failed.value = null;
  try {
    const ns = await loadAmap();
    amap.value = ns;
    const center: [number, number] = hasPoint.value
      ? [props.lng, props.lat]
      : [120.15, 30.28];
    const instance = new ns.Map(container.value, {
      zoom: hasPoint.value ? 16 : 11,
      center,
      viewMode: "2D",
      resizeEnable: true
    });
    map.value = instance;
    instance.on("click", handleClick);
    if (hasPoint.value) place(props.lng, props.lat, false);
    loading.value = false;
  } catch (e) {
    const message = e instanceof Error ? e.message : "地图服务加载失败";
    failed.value = new Error(message);
    loading.value = false;
    emit("error", failed.value);
  }
}

const search = useDebounceFn(async () => {
  const kw = keywords.value.trim();
  if (!kw) {
    tips.value = [];
    tipsError.value = null;
    return;
  }
  tipsLoading.value = true;
  tipsError.value = null;
  try {
    const res = await mapService.GeoTips({ keywords: kw, city: props.city || undefined });
    tips.value = res.data;
  } catch (e) {
    tipsError.value = e instanceof Error ? e : new Error("地址搜索失败");
    tips.value = [];
  } finally {
    tipsLoading.value = false;
  }
}, 300);

function chooseTip(tip: MapModel.GeoTip) {
  const lng = Number(tip.lng);
  const lat = Number(tip.lat);
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return;
  place(lng, lat, true);
  map.value?.setZoom(16);
  emit("pick", { lng, lat });
  emit("address", { formatted: [tip.district, tip.address].filter(Boolean).join(""), city: "" });
  keywords.value = tip.name;
  tips.value = [];
}

onMounted(setup);

onBeforeUnmount(() => {
  map.value?.off("click", handleClick);
  marker.value?.setMap(null);
  map.value?.destroy();
  marker.value = null;
  map.value = null;
});
</script>

<template>
  <div :class="styles.picker">
    <div :class="styles.search">
      <el-input
        v-model="keywords"
        placeholder="搜索地点名称"
        clearable
        @input="search"
      >
        <template #append>
          <el-button :loading="tipsLoading" @click="search">搜索</el-button>
        </template>
      </el-input>
      <p v-if="tipsError" :class="styles.tipError">{{ tipsError.message }}</p>
      <ul v-else-if="tips.length" :class="styles.tipList">
        <li v-for="tip in tips" :key="tip.id || tip.name" @click="chooseTip(tip)">
          <strong>{{ tip.name }}</strong>
          <small v-if="tip.district || tip.address">{{ [tip.district, tip.address].filter(Boolean).join("") }}</small>
        </li>
      </ul>
    </div>
    <div :class="styles.canvasWrap">
      <div ref="container" :class="styles.canvas" :style="canvasStyle" />
      <div v-if="loading" :class="styles.mask" :style="canvasStyle">地图加载中…</div>
      <div v-else-if="failed" :class="styles.mask" :style="canvasStyle">
        <p>{{ failed.message }}</p>
        <el-button size="small" type="primary" @click="setup">重试</el-button>
      </div>
    </div>
  </div>
</template>
