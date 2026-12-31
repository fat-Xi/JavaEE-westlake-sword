<script setup lang="ts">
import { useElementSize, useDebounceFn } from "@vueuse/core";
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";

import { mapService } from "../../../api";
import type { map as MapModel } from "api/types";

import type { FootprintArea } from "../../amap-view/footprint";
import { footprintBox, insideFootprint } from "../../amap-view/footprint";
import { loadAmap } from "../../amap-view/use-amap";
import type {
  AMapMapEvent,
  AMapMapInstance,
  AMapMarkerInstance,
  AMapNamespace,
  AMapOverlay,
  AMapPolygonInstance
} from "../../amap-view/types";

import styles from "./index.module.scss";

const props = withDefaults(
  defineProps<{
    /** 场馆经度，卫星底图的初始中心 */
    centerLng: number;
    /** 场馆纬度，卫星底图的初始中心 */
    centerLat: number;
    /** 已描的点，GCJ-02 的 [经度, 纬度] */
    points: [number, number][];
    /** 已选的 POI 点位经度；0 表示尚未选点 */
    poiLng?: number;
    /** 已选的 POI 点位纬度 */
    poiLat?: number;
    /** 已选的 POI 名称 */
    poiName?: string;
    /** 同场馆的其他建筑，作为空间参照弱化渲染 */
    neighbors?: FootprintArea[];
    height?: string;
  }>(),
  { poiLng: 0, poiLat: 0, poiName: "", neighbors: () => [], height: "320px" }
);

type FootprintPoints = [number, number][];
type PoiPoint = { lng: number; lat: number; name: string };

const emit = defineEmits<{
  "update:points": [value: FootprintPoints];
  "update:poi": [value: PoiPoint];
}>();

const container = ref<HTMLElement | null>(null);
const amap = shallowRef<AMapNamespace | null>(null);
const map = shallowRef<AMapMapInstance | null>(null);
const polygon = shallowRef<AMapPolygonInstance | null>(null);
const poiMarker = shallowRef<AMapMarkerInstance | null>(null);
const vertices = shallowRef<AMapOverlay[]>([]);
const neighborOverlays = shallowRef<AMapOverlay[]>([]);

const loading = ref(true);
const failed = ref<Error | null>(null);

const keywords = ref("");
const tips = ref<MapModel.GeoTip[]>([]);
const tipsLoading = ref(false);
const tipsError = ref<Error | null>(null);

const canvasStyle = computed(() => ({ height: props.height }));
const count = computed(() => props.points.length);
const ready = computed(() => count.value >= 3);

/**
 * 是否已有定位点。
 * 后端旧数据可能不带 poi 字段，回读出来是 NaN；`NaN !== 0` 为真会把「没有点」误判成「有点」，
 * 于是拿着 NaN 坐标去画 Marker，高德抛 Invalid Object 把整段渲染中断，连首帧取景都跑不到。
 */
const hasPoi = computed(
  () => Number.isFinite(props.poiLng) && Number.isFinite(props.poiLat) && props.poiLng !== 0 && props.poiLat !== 0
);

/**
 * 定位点是否落在轮廓内。
 * POI 与轮廓描述的是同一栋楼：点位跑到轮廓外，导航就会把人带到隔壁建筑，
 * 后端也会拒收，所以在描点阶段就要看得见。
 * 轮廓未闭合时没有可判定的多边形，此时既不能说「在轮廓内」也不能说「在轮廓外」，
 * 故返回 null 交由界面表达「尚未校验」。
 */
const poiInside = computed<boolean | null>(() => {
  if (!hasPoi.value) return null;
  if (!ready.value) return null;
  return insideFootprint(props.points, props.poiLng, props.poiLat);
});

const poiStateText = computed(() => {
  if (poiInside.value === null) return "轮廓未闭合，暂不能校验定位点是否落在建筑内";
  return poiInside.value ? "定位点在轮廓内" : "定位点落在轮廓外，请重新选点或调整轮廓";
});

/**
 * 关键词与已保存的定位点联动。
 * 编辑态打开时输入框若仍为空，用户看不出这栋楼用的是哪个高德标注，会误以为没选过而重复选点；
 * 故已有点位时回填其名称，清除点位时一并清空。用户正在输入的关键词不受影响——
 * 只有 poiName 本身变化才回填，键入过程不触发。
 */
watch(
  () => props.poiName,
  (name) => {
    keywords.value = hasPoi.value ? name : "";
  },
  { immediate: true }
);

/** 容器从 display:none 展开时高德不会自动重算尺寸，需在可见后 resize。 */
const { width: boxWidth, height: boxHeight } = useElementSize(container);

/**
 * 地图是否已完成首帧渲染。
 * 实例创建后经纬度投影要等 `complete` 才可用，此前 `lngLatToContainer` 返回 NaN 像素，
 * 覆盖物画上去会抛 `Invalid Object: Pixel(NaN, NaN)`；容器宽度为 0 时同样投影不出像素。
 * 两个条件都满足才允许落笔，否则覆盖物要么抛错要么画在错位处。
 */
const mapReady = ref(false);

function canRender() {
  return mapReady.value && boxWidth.value > 0 && boxHeight.value > 0;
}

function renderAll() {
  renderNeighbors();
  render();
  renderPoi();
}

/** 自动取景的四周留白（像素）与放大上限：上限与初始层级一致，避免小楼被拉到最大倍数后看不见周边。 */
const FIT_AVOID: [number, number, number, number] = [24, 24, 24, 24];
const FIT_MAX_ZOOM = 18;

/** 取景只做一次：此后用户自行平移缩放，重算尺寸或描点都不应把视野抢回去。 */
const viewFitted = ref(false);

/**
 * 首帧取景：按「当前轮廓 + 同场馆其他建筑」的实际范围适配视野，没有可框对象时退回场馆中心。
 * 新建与编辑共用同一段逻辑——编辑态同样要看得到隔壁楼，两个入口看到的范围才一致。
 */
function fitInitialView() {
  const instance = map.value;
  if (!instance || viewFitted.value || !canRender()) return;
  const overlays = [
    ...neighborOverlays.value,
    ...(polygon.value ? [polygon.value] : []),
    ...vertices.value
  ];
  viewFitted.value = true;
  if (overlays.length > 0) {
    instance.setFitView(overlays, true, FIT_AVOID, FIT_MAX_ZOOM);
    return;
  }
  instance.setCenter([props.centerLng || 120.15, props.centerLat || 30.28]);
  instance.setZoom(18);
}

/** 首帧完成后放开落笔：complete 前到达的 props 变化都停在 canRender 之外。 */
function onMapComplete() {
  mapReady.value = true;
}

/**
 * 落笔与取景的唯一触发点。
 * 两个前置条件谁先到并不固定：弹窗从隐藏展开时容器尺寸先变、complete 后到；地图先就绪时反过来。
 * 只在某一路回调里做，就会漏掉另一种顺序导致首帧取景被跳过，故统一由这个 watcher 收口。
 * 取景放在 finally：即便某个覆盖物渲染失败，也不能连带把取景一起吞掉。
 */
watch([mapReady, boxWidth, boxHeight], () => {
  if (!canRender()) return;
  map.value?.resize();
  try {
    renderAll();
  } finally {
    fitInitialView();
  }
});

/** 多边形重心（顶点均值）：名称标签钉在楼体中央，比钉在某个顶点更贴合建筑。
 *  非闭合多边形顶点均值只是近似重心，用于放标签足够。 */
function centroidOf(points: [number, number][]): [number, number] {
  const sum = points.reduce<[number, number]>((acc, item) => [acc[0] + item[0], acc[1] + item[1]], [0, 0]);
  return [sum[0] / points.length, sum[1] / points.length];
}

/** 邻居建筑弱化渲染：新建时看不到隔壁楼，就无从判断自己描的圈是否重叠、错位。 */
function renderNeighbors() {
  const ns = amap.value;
  const instance = map.value;
  if (!ns || !instance || !canRender()) return;
  for (const item of neighborOverlays.value) item.setMap(null);
  neighborOverlays.value = props.neighbors.flatMap((item) => {
    if (item.points.length < 3) return [];
    const area = new ns.Polygon({
      path: item.points,
      map: instance,
      strokeColor: "#ff8a3d",
      strokeWeight: 2,
      strokeOpacity: 0.95,
      fillColor: "#ff8a3d",
      fillOpacity: 0.22
    });
    const label = new ns.Marker({
      position: centroidOf(item.points),
      map: instance,
      anchor: "center",
      content: `<div class="footprint-neighbor">${item.name}</div>`
    });
    return [area, label];
  });
}

function render() {
  const ns = amap.value;
  const instance = map.value;
  if (!ns || !instance || !canRender()) return;
  for (const item of vertices.value) item.setMap(null);
  vertices.value = props.points.map(
    (point) => new ns.Marker({ position: point, map: instance, bubble: true })
  );
  if (props.points.length >= 3) {
    if (polygon.value) {
      polygon.value.setPath(props.points);
    } else {
      polygon.value = new ns.Polygon({
        path: props.points,
        map: instance,
        strokeColor: "#2f7bff",
        strokeWeight: 4,
        fillColor: "#2f7bff",
        fillOpacity: 0.18,
        bubble: true
      });
    }
  } else if (polygon.value) {
    polygon.value.setMap(null);
    polygon.value = null;
  }
}

watch(() => props.points, render, { deep: true });
watch(() => props.neighbors, renderNeighbors, { deep: true });
watch(() => [props.poiLng, props.poiLat, props.poiName], renderPoi);

/**
 * 定位点单独渲染：与描点用的白色气泡 Marker 区分开，一眼能看出「哪个点是导航落点」。
 * 名称随点位一起显示，用户不必回头对照输入框确认选的是不是这栋楼。
 */
function renderPoi() {
  const ns = amap.value;
  const instance = map.value;
  if (!ns || !instance || !canRender()) return;
  if (poiMarker.value) {
    poiMarker.value.setMap(null);
    poiMarker.value = null;
  }
  if (!hasPoi.value) return;
  const label = props.poiName.trim() || "定位点";
  poiMarker.value = new ns.Marker({
    position: [props.poiLng, props.poiLat],
    map: instance,
    anchor: "bottom-center",
    content: `<div class="footprint-poi">${label}</div>`
  });
}

/** 选中联想项即定位：POI 名称与坐标一并回传，建筑名可据此自动带出。 */
function chooseTip(tip: MapModel.GeoTip) {
  const lng = Number(tip.lng);
  const lat = Number(tip.lat);
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return;
  keywords.value = tip.name;
  tips.value = [];
  map.value?.setCenter([lng, lat]);
  map.value?.setZoom(18);
  emit("update:poi", { lng, lat, name: tip.name });
}

function clearPoi() {
  keywords.value = "";
  tips.value = [];
  emit("update:poi", { lng: 0, lat: 0, name: "" });
}

const searchPoi = useDebounceFn(async () => {
  const kw = keywords.value.trim();
  if (!kw) {
    tips.value = [];
    tipsError.value = null;
    return;
  }
  tipsLoading.value = true;
  tipsError.value = null;
  try {
    const res = await mapService.GeoTips({ keywords: kw });
    tips.value = res.data;
  } catch (e) {
    tipsError.value = e instanceof Error ? e : new Error("地点搜索失败");
    tips.value = [];
  } finally {
    tipsLoading.value = false;
  }
}, 300);

function handleClick(event: AMapMapEvent) {
  const lng = Number(event.lnglat.getLng().toFixed(6));
  const lat = Number(event.lnglat.getLat().toFixed(6));
  emit("update:points", [...props.points, [lng, lat]]);
}

function undo() {
  if (props.points.length === 0) return;
  emit("update:points", props.points.slice(0, -1));
}

function clear() {
  if (props.points.length === 0) return;
  emit("update:points", []);
}

async function setup() {
  if (!container.value) return;
  loading.value = true;
  failed.value = null;
  // 重试会重建地图实例，上一实例的 complete 状态不能沿用，否则新实例投影未就绪就落笔。
  mapReady.value = false;
  viewFitted.value = false;
  map.value?.destroy();
  map.value = null;
  try {
    const ns = await loadAmap();
    amap.value = ns;
    // 已描点时按轮廓外接矩形中心取景，避免用第 0 个角点导致楼体偏出画面；
    // 未描点时退回场馆中心，两个入口取景口径一致。
    const box = footprintBox(props.points);
    const center: [number, number] = box
      ? [(box.minLng + box.maxLng) / 2, (box.minLat + box.maxLat) / 2]
      : [props.centerLng || 120.15, props.centerLat || 30.28];
    const instance = new ns.Map(container.value, {
      zoom: 18,
      center,
      viewMode: "2D",
      resizeEnable: true,
      doubleClickZoom: false,
      layers: [new ns.TileLayer.Satellite()]
    });
    map.value = instance;
    instance.on("click", handleClick);
    // 首帧渲染完成后投影才可用，此时再落覆盖物；此前画上去只会抛 NaN 像素。
    instance.on("complete", onMapComplete);
    loading.value = false;
  } catch (e) {
    failed.value = e instanceof Error ? e : new Error("卫星底图加载失败");
    loading.value = false;
  }
}

onMounted(setup);

onBeforeUnmount(() => {
  map.value?.off("click", handleClick);
  map.value?.off("complete", onMapComplete);
  for (const item of vertices.value) item.setMap(null);
  for (const item of neighborOverlays.value) item.setMap(null);
  neighborOverlays.value = [];
  vertices.value = [];
  poiMarker.value?.setMap(null);
  poiMarker.value = null;
  polygon.value?.setMap(null);
  polygon.value = null;
  map.value?.destroy();
  map.value = null;
});
</script>

<template>
  <div :class="styles.root">
    <div :class="styles.poiBar">
      <el-input
        v-model="keywords"
        placeholder="搜索高德已标注的建筑名称，选中即为导航落点"
        clearable
        @input="searchPoi"
      >
        <template #append>
          <el-button :loading="tipsLoading" @click="searchPoi">搜索</el-button>
        </template>
      </el-input>
      <div v-if="hasPoi" :class="styles.poiState">
        <span :class="[styles.state, poiInside === true ? styles.ok : styles.warn]">
          {{ poiStateText }}
        </span>
        <el-button size="small" @click="clearPoi()">清除定位点</el-button>
      </div>
      <p v-else :class="styles.state">尚未选定位点：搜索并选中建筑名，导航落点由该点确定</p>
      <p v-if="tipsError" :class="styles.tipError">{{ tipsError.message }}</p>
      <ul v-else-if="tips.length" :class="styles.tipList">
        <li v-for="tip in tips" :key="tip.id || tip.name" @click="chooseTip(tip)">
          <strong>{{ tip.name }}</strong>
          <small v-if="tip.district || tip.address">
            {{ [tip.district, tip.address].filter(Boolean).join("") }}
          </small>
        </li>
      </ul>
    </div>
    <div :class="styles.toolbar">
      <span :class="styles.count">已描 {{ count }} 点</span>
      <span :class="[styles.state, ready ? styles.ok : styles.warn]">
        {{ ready ? "轮廓已闭合" : "至少需要 3 个点" }}
      </span>
      <div :class="styles.spacer" />
      <el-button size="small" :disabled="count === 0" @click="undo()">撤销上一点</el-button>
      <el-button size="small" :disabled="count === 0" @click="clear()">清空</el-button>
    </div>
    <div :class="styles.canvasWrap">
      <div ref="container" :class="styles.canvas" :style="canvasStyle" />
      <div v-if="loading" :class="styles.mask" :style="canvasStyle">卫星底图加载中…</div>
      <div v-else-if="failed" :class="styles.mask" :style="canvasStyle">
        <p>{{ failed.message }}</p>
        <el-button size="small" type="primary" @click="setup">重试</el-button>
      </div>
    </div>
  </div>
</template>