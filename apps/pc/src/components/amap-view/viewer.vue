<script setup lang="ts">
import { useElementSize } from "@vueuse/core";
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";

import type { FootprintArea } from "./footprint";
import { loadAmap } from "./use-amap";
import { markerUrl, navigationUrl, type Point, type TravelMode } from "./navigate";
import type {
  AMapGeolocationInstance,
  AMapInfoWindowInstance,
  AMapMapInstance,
  AMapMarkerInstance,
  AMapNamespace,
  AMapPolygonInstance
} from "./types";

import styles from "./index.module.scss";

const props = withDefaults(
  defineProps<{
    /** 场馆经度（GCJ-02） */
    lng: number;
    /** 场馆纬度（GCJ-02） */
    lat: number;
    /** 场馆名称，用作标记标题与导航终点名 */
    name: string;
    /** 场馆地址文本，用于信息窗体与复制 */
    address?: string;
    /** 初始缩放级别 */
    zoom?: number;
    /** 画布高度；小于 300px 时收敛为只留底图 */
    height?: string;
    /** 场馆内各建筑的轮廓多边形，用于在地图上高亮建筑范围 */
    footprints?: FootprintArea[];
  }>(),
  { address: "", zoom: 16, height: "320px", footprints: () => [] }
);

const emit = defineEmits<{
  /** 地图加载失败 */
  error: [message: Error];
}>();

const container = ref<HTMLElement | null>(null);
const amap = shallowRef<AMapNamespace | null>(null);
const map = shallowRef<AMapMapInstance | null>(null);
const marker = shallowRef<AMapMarkerInstance | null>(null);
const info = shallowRef<AMapInfoWindowInstance | null>(null);
const geo = shallowRef<AMapGeolocationInstance | null>(null);
const me = shallowRef<AMapMarkerInstance | null>(null);
const areas = shallowRef<AMapPolygonInstance[]>([]);
const areaLabels = shallowRef<AMapMarkerInstance[]>([]);

const loading = ref(true);
const failed = ref<Error | null>(null);
/** 当前定位；null 表示尚未定位或用户拒绝授权。 */
const located = ref<Point | null>(null);
const locating = ref(false);
const copied = ref(false);

const venue = computed(() => ({ lng: props.lng, lat: props.lat, name: props.name }));

/** 「我的位置」标记：蓝点钉在坐标上，文字标签向右挂出，避免锚点被文字带偏。 */
const ME_CONTENT = '<div class="amap-me"><span class="amap-me-label">我的位置</span></div>';

const canvasStyle = computed(() => ({ height: props.height }));

/** 容器从 display:none 展开时高德不会自动重算尺寸，需在可见后 resize。 */
const { width: boxWidth, height: boxHeight } = useElementSize(container);
watch([boxWidth, boxHeight], ([w, h]) => {
  if (w > 0 && h > 0) map.value?.resize();
});

const travelModes: { key: TravelMode; label: string }[] = [
  { key: "car", label: "驾车" },
  { key: "bus", label: "公交" },
  { key: "walk", label: "步行" }
];

function fail(message: string) {
  const err = new Error(message);
  failed.value = err;
  loading.value = false;
  emit("error", err);
}

/** 关闭按钮：高德默认窗体自带 ×，自定义窗体须自己提供，否则用户只能靠拖动地图关掉。 */
function createCloseButton(onClick: () => void) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "amap-bubble-close";
  button.setAttribute("aria-label", "关闭");
  button.textContent = "×";
  button.addEventListener("click", onClick);
  return button;
}

/**
 * 场馆气泡：卡片与下方尖角用同一块白底拼成一个整体，阴影由 `drop-shadow` 跟随外轮廓，
 * 避免高德默认窗体「矩形卡片 + border 三角尖」两个元素拼接时露出缝隙与描边。
 * 自定义窗体会把内容元素的左上角钉在坐标点上，故外层用零尺寸容器、内层绝对定位并水平居中，
 * 让尖角底端正好落在锚点。
 */
function createInfoWindow(ns: AMapNamespace) {
  const root = document.createElement("div");
  root.className = "amap-bubble";

  const visual = document.createElement("div");
  visual.className = "amap-bubble-visual";

  const card = document.createElement("div");
  card.className = "amap-bubble-card";
  const title = document.createElement("strong");
  title.textContent = props.name;
  card.append(title);
  if (props.address) {
    const place = document.createElement("p");
    place.className = "amap-bubble-place";
    place.textContent = props.address;
    card.append(place);
  }

  const sharp = document.createElement("div");
  sharp.className = "amap-bubble-sharp";

  const popup = new ns.InfoWindow({
    isCustom: true,
    content: root,
    offset: new ns.Pixel(0, -32),
    autoMove: true
  });

  const close = () => popup.close();
  card.append(createCloseButton(close));
  visual.append(card, sharp);
  root.append(visual);
  return popup;
}

/** 场馆气泡按需展开：默认不弹，否则它会遮住半张地图，而名称与地址面板里已有。 */
function openInfo() {
  const instance = map.value;
  const popup = info.value;
  if (!instance || !popup) return;
  popup.open(instance, [props.lng, props.lat]);
}

/**
 * 建筑轮廓高亮：POI 只标「建筑在哪」，轮廓才给出「建筑占多大范围」。
 * 高德不提供建筑轮廓几何，这些多边形是管理端手工描点采集的。
 * 轮廓只有色块没有名称，用户无从知道框住的是哪栋楼，故中心同时挂楼名标签；
 * 有 POI 点位的建筑再钉一个落点，导航终点落在这里。
 */
function renderAreas() {
  const ns = amap.value;
  const instance = map.value;
  if (!ns || !instance) return;
  for (const area of areas.value) area.setMap(null);
  for (const label of areaLabels.value) label.setMap(null);
  const drawable = props.footprints.filter((item) => item.points.length >= 3);
  areas.value = drawable.map(
    (item) =>
      new ns.Polygon({
        path: item.points,
        map: instance,
        strokeColor: "#4b3fd6",
        strokeWeight: 2,
        strokeOpacity: 0.9,
        fillColor: "#6b5ce7",
        fillOpacity: 0.18
      })
  );
  areaLabels.value = drawable.flatMap((item) => {
    const label = item.name.trim();
    // 有定位点时只画落点气泡：落点自带楼名，再在重心挂一个同名标签只会两个标签叠在一起，
    // 用户既读不出区别，也挡掉了楼体本身的轮廓。
    if (item.poi) {
      return [
        new ns.Marker({
          position: item.poi,
          map: instance,
          anchor: "bottom-center",
          content: `<div class="amap-area-poi">${label || "定位点"}</div>`
        })
      ];
    }
    if (!label) return [];
    return [
      new ns.Marker({
        position: centroidOf(item.points),
        map: instance,
        anchor: "center",
        content: `<div class="amap-area-label">${label}</div>`
      })
    ];
  });
}

/** 多边形重心（顶点均值）：楼名钉在楼体中央，比钉在某个顶点更贴合建筑。 */
function centroidOf(points: [number, number][]): [number, number] {
  const sum = points.reduce<[number, number]>(
    (acc, item) => [acc[0] + item[0], acc[1] + item[1]],
    [0, 0]
  );
  return [sum[0] / points.length, sum[1] / points.length];
}

/** 取景四周留白 24px：轮廓贴边会让描边压在画布边框上看不清。 */
const FIT_AVOID: [number, number, number, number] = [24, 24, 24, 24];
/** 最大缩放 18 级：单个建筑直接框满会放大到只剩一块色块，失去周边参照。 */
const FIT_MAX_ZOOM = 18;
/** 取景只做一次：用户自己拖动或缩放后不该被强制拉回。 */
const viewFitted = ref(false);

/**
 * 首屏取景：有轮廓时按「场馆标记 + 全部建筑轮廓」的实际范围适配视图。
 * 只按场馆坐标定死 zoom 级，小场馆里的建筑轮廓会缩成几个像素，
 * 用户看不出楼在哪、也看不出占多大范围。
 * 轮廓是异步查询来的，可能晚于建图：此时先落回默认尺度且不置标记，
 * 等轮廓到达后再按真实范围取景。
 */
function fitInitialView() {
  const instance = map.value;
  if (!instance || viewFitted.value) return;
  const overlays = [...areas.value, ...(marker.value ? [marker.value] : [])];
  if (overlays.length > 1) {
    viewFitted.value = true;
    instance.setFitView(overlays, true, FIT_AVOID, FIT_MAX_ZOOM);
    return;
  }
  instance.setCenter([props.lng, props.lat]);
  instance.setZoom(props.zoom);
}

async function setup() {
  if (!container.value) return;
  loading.value = true;
  failed.value = null;
  try {
    const ns = await loadAmap();
    amap.value = ns;
    const instance = new ns.Map(container.value, {
      zoom: props.zoom,
      center: [props.lng, props.lat],
      viewMode: "2D",
      resizeEnable: true
    });
    map.value = instance;
    const pin = new ns.Marker({
      position: [props.lng, props.lat],
      title: props.name,
      map: instance
    });
    marker.value = pin;
    pin.on("click", openInfo);
    info.value = createInfoWindow(ns);
    geo.value = new ns.Geolocation({
      timeout: 8000,
      enableHighAccuracy: true
    });
    renderAreas();
    fitInitialView();
    loading.value = false;
  } catch (e) {
    fail(e instanceof Error ? e.message : "地图服务加载失败");
  }
}

/** 定位当前位置；授权被拒是用户选择，只置空起点不报错。 */
function locate() {
  const plugin = geo.value;
  const instance = map.value;
  if (!plugin || !instance) return;
  locating.value = true;
  plugin.getCurrentPosition((status, result) => {
    locating.value = false;
    const position = result.position;
    if (status !== "complete" || !position) {
      located.value = null;
      me.value?.setMap(null);
      return;
    }
    const point: Point = {
      lng: Number(position.getLng().toFixed(6)),
      lat: Number(position.getLat().toFixed(6))
    };
    located.value = point;
    const ns = amap.value;
    if (!ns) return;
    const dot =
      me.value ??
      new ns.Marker({
        position: [point.lng, point.lat],
        content: ME_CONTENT,
        anchor: "center",
        zIndex: 120
      });
    dot.setPosition([point.lng, point.lat]);
    dot.setMap(instance);
    me.value = dot;
    instance.setFitView([marker.value, dot].filter((item) => item != null), true);
  });
}

/** 出行方式需要起点，起点只能来自定位；「在高德地图查看」只标终点。 */
function openNavigation(mode: TravelMode | "marker") {
  const url =
    mode === "marker" ? markerUrl(venue.value) : navigationUrl(venue.value, located.value, mode);
  window.open(url, "_blank", "noopener");
}

/** 无场馆坐标时按钮置灰，链接不生成。 */
const canNavigate = computed(() => Number.isFinite(props.lng) && Number.isFinite(props.lat));

/**
 * 兜底复制：非 HTTPS（内网 http 部署）或用户拒绝剪贴板权限时，
 * navigator.clipboard 直接不存在或 writeText 会 reject，此时退回 textarea + execCommand。
 * 不兜底的话按钮点了没任何反应，用户无法判断是否复制成功。
 */
function legacyCopy(text: string): boolean {
  const area = document.createElement("textarea");
  area.value = text;
  // 定位到可视区外且不可见：留在页面内会被读到，设成 fixed 又避免引起滚动跳动。
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.top = "-9999px";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  area.setSelectionRange(0, area.value.length);
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  } finally {
    document.body.removeChild(area);
  }
  return ok;
}

/** 复制场馆名称与地址，与是否定位无关，始终可用。 */
async function copyAddress() {
  const text = [props.name, props.address].filter(Boolean).join(" ");
  if (!text) {
    ElMessage.warning("该会议没有可复制的名称与地址");
    return;
  }
  let ok = false;
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      ok = false;
    }
  }
  // 剪贴板 API 不可用或被拒时才走降级，避免在正常环境下多插一次 DOM。
  if (!ok) ok = legacyCopy(text);
  if (!ok) {
    ElMessage.warning("复制失败，请手动选中地址复制");
    return;
  }
  copied.value = true;
  window.setTimeout(() => {
    copied.value = false;
  }, 2000);
}

onMounted(setup);

watch(
  () => props.footprints,
  () => {
    renderAreas();
    fitInitialView();
  },
  { deep: true }
);

onBeforeUnmount(() => {
  info.value?.close();
  marker.value?.setMap(null);
  for (const area of areas.value) area.setMap(null);
  for (const label of areaLabels.value) label.setMap(null);
  me.value?.setMap(null);
  map.value?.destroy();
  info.value = null;
  marker.value = null;
  me.value = null;
  areas.value = [];
  areaLabels.value = [];
  map.value = null;
  geo.value = null;
});

defineExpose({ locate, openNavigation });
</script>

<template>
  <div :class="styles.viewer">
    <div :class="styles.canvasWrap">
      <div ref="container" :class="styles.canvas" :style="canvasStyle" />
      <div v-if="loading" :class="styles.mask" :style="canvasStyle">地图加载中…</div>
      <div v-else-if="failed" :class="styles.mask" :style="canvasStyle">
        <p>{{ failed.message }}</p>
        <el-button size="small" type="primary" @click="setup">重试</el-button>
      </div>
    </div>
    <div :class="styles.actions">
      <el-button size="small" :loading="locating" @click="locate">
        {{ located ? "重新定位" : "定位我的位置" }}
      </el-button>
      <template v-if="canNavigate">
        <el-button
          v-for="mode in travelModes"
          :key="mode.key"
          size="small"
          :disabled="!located"
          @click="openNavigation(mode.key)"
        >
          {{ mode.label }}
        </el-button>
      </template>
      <el-button v-else size="small" disabled>该会议未设置会场位置</el-button>
      <el-button v-if="canNavigate" size="small" @click="openNavigation('marker')">
        在高德地图查看
      </el-button>
      <el-button size="small" @click="copyAddress">
        {{ copied ? "已复制" : "复制地址" }}
      </el-button>
    </div>
  </div>
</template>