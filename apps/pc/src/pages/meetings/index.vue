<script setup lang="ts">
import { useSession } from "../../composables/use-session";
// 工作人员只读执行信息。
import { computed, ref, watch } from "vue";
import { useQuery } from "@tanstack/vue-query";
import { EVENT_QUERY_KEY, MAP_QUERY_KEY } from "api/query-key";
import dayjs from "dayjs";
import { eventService, mapService } from "../../api";
import { EmptyState, ErrorState, LoadingContainer } from "shared";
import VenueNavPanel from "../../components/venue-nav-panel/index.vue";
import styles from "./index.module.scss";
const props = defineProps({ id: Number });
const { user } = useSession();

// 会议列表仅在无 id 直连时拉取；列表就绪后默认选中第一场。
const {
  data: eventsData,
  error: eventsError,
  refetch: refetchEvents,
} = useQuery({
  queryKey: [EVENT_QUERY_KEY.MEETINGS] as const,
  queryFn: () => eventService.Meetings(),
  enabled: () => !props.id,
});
const events = computed(() => eventsData.value ?? []);
const selected = ref(props.id || 0);
watch(
  events,
  (list) => {
    if (props.id || selected.value || !list.length) return;
    selected.value = list[0]?.id || 0;
  },
  { immediate: true },
);

// 会议详情随 selected 变化自动重拉，无需手写 load。
const {
  data: detailData,
  isLoading: detailLoading,
  error: detailError,
  refetch: refetchDetail,
} = useQuery({
  queryKey: [EVENT_QUERY_KEY.MEETING, selected] as const,
  queryFn: () => eventService.MeetingDetail(selected.value),
  enabled: () => !!selected.value,
});
const detail = computed(() => detailData.value ?? null);

// 场馆详情仅在会议绑定了 venue_id 时拉取，避免对未设会场的会议发无效请求。
const venueId = computed(() => detail.value?.venue_id ?? null);
const { data: venueData } = useQuery({
  queryKey: [MAP_QUERY_KEY.VENUE, venueId] as const,
  queryFn: () => {
    if (venueId.value == null) throw Error("缺少场馆ID");
    return mapService.Venue(venueId.value);
  },
  enabled: () => venueId.value != null,
});
const venue = computed(() => venueData.value ?? null);
function timeRange(starts?: string, ends?: string) {
  const start = starts ? dayjs(starts).format("YYYY-MM-DD HH:mm") : "";
  const end = ends ? dayjs(ends).format("YYYY-MM-DD HH:mm") : "";
  if (start && end) return `${start} 至 ${end}`;
  return start || end;
}
</script>
<template>
  <section v-if="user" :class="styles.panel">
    <span :class="styles.eyebrow">MEETING BRIEF</span>
    <h2>会议执行信息</h2>
    <ErrorState :error="eventsError" @btn-click="refetchEvents()">
    <el-form-item v-if="!id" label="选择会议">
      <el-select v-model="selected">
        <el-option
          v-for="item in events"
          :key="item.id"
          :label="item.title"
          :value="item.id"
        >
          <span :class="styles.option">
            <span>{{ item.title }}</span>
            <span :class="[styles.optionState, item.status === 'OPEN' ? styles.optionOpen : '']">
              {{ item.status === "OPEN" ? "开放" : "已关闭" }}
            </span>
          </span>
        </el-option>
      </el-select>
    </el-form-item>
    <LoadingContainer :loading="detailLoading" text="正在加载会议信息…">
    <ErrorState :error="detailError" @btn-click="refetchDetail()">
    <template v-if="detail"
      ><h2>{{ detail.title }}</h2>
      <el-descriptions :column="1" :class="styles.infoGrid">
        <el-descriptions-item v-if="detail.place" label="地点">{{ detail.place }}</el-descriptions-item>
        <el-descriptions-item v-if="detail.starts || detail.ends" label="时间">{{ timeRange(detail.starts, detail.ends) }}</el-descriptions-item>
        <el-descriptions-item v-if="detail.capacity" label="容量">{{ detail.capacity }} 人</el-descriptions-item>
        <el-descriptions-item label="状态">{{ detail.status === "OPEN" ? "开放" : "关闭" }}</el-descriptions-item>
      </el-descriptions>
      <VenueNavPanel
        v-if="venue"
        :lng="Number(venue.lng ?? 0)"
        :lat="Number(venue.lat ?? 0)"
        :name="venue.name"
        :address="venue.address"
        :city="venue.city"
        title="会场位置"
        height="280px"
      />
      <p v-if="detail.content" :class="styles.pre">{{ detail.content }}</p>
      <h3>完整议程</h3>
      <div v-for="talk in detail.talks ?? []" :key="talk.id" :class="styles.row">
        <div>
          <strong>{{ talk.title }}</strong>
          <p v-if="talk.speaker || talk.room">{{ [talk.speaker, talk.room].filter(Boolean).join(" · ") }}</p>
        </div>
        <span v-if="talk.starts || talk.ends">{{ timeRange(talk.starts, talk.ends) }}</span>
      </div>
      <p v-if="!detail.talks?.length">尚未安排议程</p>
    </template>
      <EmptyState v-else description="暂无会议信息" />
    </ErrorState>
    </LoadingContainer>
    </ErrorState>
  </section>
</template>
