<script setup lang="ts">
import { useQuery } from "@tanstack/vue-query";
import { MAP_QUERY_KEY } from "api/query-key";
import type { map as MapModel } from "api/types";
import { computed, ref, watch } from "vue";
import { EmptyState, ErrorState, LoadingContainer } from "shared";

import { mapService } from "../../api";
import AmapView from "../amap-view/index.vue";
import type { FootprintArea } from "../amap-view/footprint";
import { footprintPointsOf, poiPointOf } from "../amap-view/footprint";
import IndoorMapPanel from "../indoor-map-panel/index.vue";
import type { MapNavTalk } from "./types";

import styles from "./index.module.scss";

const props = withDefaults(
  defineProps<{
    /** 会场绑定的场馆 id；0 表示会议只填了文本地点 */
    venueId?: number;
    /** 会议议程，作为「去哪儿」的目的地索引 */
    talks?: MapNavTalk[];
    /** 深链指定的议程 id（议程卡片「地图导航」跳转而来） */
    targetTalkId?: number;
    /** 画布高度 */
    height?: string;
  }>(),
  { venueId: 0, talks: () => [], targetTalkId: 0, height: "440px" }
);

/** 选中态回写宿主：承载页把 targetTalkId 绑在地址栏 map 参数上，不回写则 URL 与选中态脱钩。 */
const emit = defineEmits<{
  "update:targetTalkId": [id: number];
}>();

/** 场馆详情由本组件统一拉取：会场名与地址和底图同源，页面无需再各查一次。 */
const venueQuery = useQuery({
  queryKey: computed(() => [MAP_QUERY_KEY.VENUE, props.venueId] as const),
  queryFn: () => mapService.Venue(props.venueId),
  enabled: computed(() => props.venueId > 0),
  staleTime: Infinity,
});

const venue = computed<MapModel.Venue | null>(() => venueQuery.data.value ?? null);

/** 场馆是否有可看的馆内数据：决定默认尺度与「馆内导览」是否可选。 */
const buildingsQuery = useQuery({
  queryKey: computed(() => [MAP_QUERY_KEY.BUILDINGS, props.venueId] as const),
  queryFn: () => mapService.Buildings(props.venueId),
  enabled: computed(() => props.venueId > 0),
  staleTime: Infinity,
});

const buildings = computed<MapModel.Building[]>(() => buildingsQuery.data.value ?? []);

const hasIndoor = computed(() => buildings.value.length > 0);

/** 建筑轮廓在地图上高亮范围；POI 只给出建筑在哪，范围只能来自手工描点。 */
const footprints = computed<FootprintArea[]>(() =>
  buildings.value
    .map((item) => ({
      id: item.id,
      name: item.name,
      points: footprintPointsOf(item.footprint),
      poi: poiPointOf(item.poi_lng, item.poi_lat)
    }))
    .filter((item) => item.points.length >= 3)
);

const error = computed<Error | null>(() => {
  const raw = venueQuery.error.value ?? buildingsQuery.error.value;
  return raw instanceof Error ? raw : null;
});

/** 两个尺度同属「到达」这一件事：先到场，再进馆找位置。 */
const scale = ref<"venue" | "indoor">("indoor");

/** 场馆建过图才默认进馆；纯文本地点直接落在场馆位置，不让人先撞一次空态。 */
watch(
  () => !buildingsQuery.isLoading.value && !hasIndoor.value,
  (noIndoor) => {
    if (noIndoor) scale.value = "venue";
  },
  { immediate: true }
);

const activeTalkId = ref(0);

const activeTalk = computed(() => props.talks.find((talk) => talk.id === activeTalkId.value) ?? null);

/** 目的地图元：只有选中已绑定馆内位置的议程才定位。 */
const focusShapeId = computed(() => activeTalk.value?.shapeId ?? 0);

/** 馆内无图时把「馆内导览」标为不可用，而不是让人切过去看到空态。 */
const scaleOptions = computed(() => [
  { label: "馆内导览", value: "indoor", disabled: !hasIndoor.value },
  { label: "场馆位置", value: "venue" }
]);

/** 深链落地：议程卡片点「地图导航」即直接进入馆内并定位，省掉一次手动切换。 */
watch(
  [() => props.targetTalkId, hasIndoor],
  () => {
    const id = props.targetTalkId;
    if (id <= 0) return;
    activeTalkId.value = id;
    scale.value = hasIndoor.value ? "indoor" : "venue";
  },
  { immediate: true }
);

/** 再点同一行即取消目的地，回到楼层漫游；同时把选中态回写地址栏，刷新与分享才对得上。 */
function choose(talk: MapNavTalk) {
  activeTalkId.value = activeTalkId.value === talk.id ? 0 : talk.id;
  emit("update:targetTalkId", activeTalkId.value);
  scale.value = hasIndoor.value ? "indoor" : "venue";
}

const hasTalks = computed(() => props.talks.length > 0);

/** 只列能定位的议程：没绑馆内位置的点了也没反应，不该出现在列表里。 */
const boundTalks = computed(() => props.talks.filter((talk) => talk.shapeId > 0));

const bound = computed(() => Boolean(venue.value));

const loading = computed(() => venueQuery.isLoading.value || buildingsQuery.isLoading.value);
</script>

<template>
  <section :class="styles.root">
    <LoadingContainer :loading="loading" text="正在加载会场信息">
      <ErrorState v-if="error" :error="error" @btn-click="venueQuery.refetch()" />
      <EmptyState v-else-if="!bound" description="该会议未设置会场位置" />
      <div v-else :class="styles.body">
        <div :class="styles.mapColumn">
          <header :class="styles.head">
            <div :class="styles.headline">
              <span :class="styles.eyebrow">LOCATION &amp; WAYFINDING</span>
              <h3 :class="styles.title">{{ venue?.name }}</h3>
              <p v-if="venue?.address" :class="styles.place">{{ venue.address }}</p>
            </div>
            <el-segmented v-model="scale" :class="styles.scale" size="small" :options="scaleOptions" />
          </header>

          <AmapView
            v-if="scale === 'venue'"
            mode="viewer"
            :lng="Number(venue?.lng ?? 0)"
            :lat="Number(venue?.lat ?? 0)"
            :name="venue?.name ?? ''"
            :address="venue?.address ?? ''"
            :city="venue?.city ?? ''"
            :height="height"
            :footprints="footprints"
          />
          <IndoorMapPanel
            v-else
            :venue-id="props.venueId"
            :shape-id="focusShapeId"
            :from="activeTalk?.starts ?? ''"
            :to="activeTalk?.ends ?? ''"
            :height="height"
            title="馆内导览"
          />
        </div>

        <aside v-if="hasTalks" :class="styles.destinations">
          <div :class="styles.destHead">
            <span :class="styles.destTitle">去哪儿</span>
          </div>
          <ul v-if="boundTalks.length > 0" :class="styles.destList">
            <li v-for="talk in boundTalks" :key="talk.id">
              <button
                type="button"
                :class="[styles.destRow, talk.id === activeTalkId ? styles.destActive : '']"
                @click="choose(talk)"
              >
                <span v-if="talk.starts || talk.ends" :class="styles.destTime">{{ [talk.starts ? talk.starts.slice(11, 16) : "", talk.ends ? talk.ends.slice(11, 16) : ""].filter(Boolean).join("–") }}</span>
                <strong :class="styles.destName">{{ talk.title }}</strong>
                <small v-if="talk.room" :class="styles.destRoom">{{ talk.room }}</small>
              </button>
            </li>
          </ul>
          <EmptyState v-else description="议程尚未标注馆内位置" />
        </aside>
      </div>
    </LoadingContainer>
  </section>
</template>