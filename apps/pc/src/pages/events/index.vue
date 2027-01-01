<script setup lang="ts">
import { useRoute, useRouter } from "vue-router";
import { EmptyState, ErrorState, useStoredUrlQuery } from "shared";
import { useSession } from "../../composables/use-session";
import { ref, computed, watch } from "vue";
import { useQuery } from "@tanstack/vue-query";
import { AUTH_QUERY_KEY, EVENT_QUERY_KEY } from "api/query-key";
import { formatMonthDay, formatYear } from "@/utils/datetime";
import { useImageFallback } from "@/composables/use-image-fallback";
import { authService, eventService } from "../../api";
import type { event as Event } from "api/types";
import EventCarousel from "../../components/EventCarousel.vue";
import styles from "./index.module.scss";
const route = useRoute();
const router = useRouter();
const { user } = useSession();

// 仅参会者可进入活动详情，路由守卫兜底，非 USER 点击无效。
function open(id: number) {
  const u = user.value;
  if (!u || u.role !== "USER" || u.status !== "APPROVED") return;
  router.push({ name: "event-detail", params: { id: String(id) } });
}
// 搜索词真相由本页维护（walk useStoredUrlQuery），layout 搜索框仅负责导航到本页。
const { urlQuery } = useStoredUrlQuery<{ q: string }>({
  defaultValue: { q: "" },
});
// layout 搜索框导航改 ?q= 时，桥接回本页 urlQuery 真相。
watch(
  () => route.query.q,
  (q) => {
    const next = typeof q === "string" ? q : "";
    if (urlQuery.value.q !== next) urlQuery.value.q = next;
  },
);
const search = computed(() => urlQuery.value.q);
const { usable: coverOf, onError: onCoverError, onLoad: onCoverLoad } = useImageFallback();
const { data: liveEvents } = useQuery({
  queryKey: ["live-events"],
  queryFn: () => eventService.LiveEvents(),
  refetchInterval: 8000,
  select: ids => new Set(ids),
});
const {
  data: eventsData,
  isError: eventsFailed,
  error: eventsError,
  refetch: refetchEvents,
} = useQuery({
  queryKey: [EVENT_QUERY_KEY.LIST] as const,
  queryFn: () => eventService.Events(),
});
const { data: summaryData, isError: summaryFailed } = useQuery({
  queryKey: [EVENT_QUERY_KEY.SUMMARY] as const,
  queryFn: () => eventService.EventsSummary(),
});
const { data: profileData } = useQuery({
  queryKey: [AUTH_QUERY_KEY.PROFILE] as const,
  queryFn: () => authService.QueryProfile(),
});
const names = [
  "西湖论剑 · 数字安全未来峰会",
  "AI 原生应用与可信计算论坛",
  "云上共生 · 企业安全实践",
  "行业交流会",
  "现场签到体验日",
];
const summary = computed<Event.EventSummary>(
  () => summaryData.value ?? { talks: 0, speakers: 0 },
);
const rows = computed(() =>
  [...(eventsData.value ?? [])].sort(
    (a, b) =>
      (names.includes(a.title) ? names.indexOf(a.title) : 99) -
      (names.includes(b.title) ? names.indexOf(b.title) : 99),
  ),
);
const status = ref("全部"),
  sort = ref("推荐优先");
function stage(row: Event.Event) {
  const now = Date.now();
  return new Date(row.ends).getTime() <= now
    ? "已结束"
    : new Date(row.starts).getTime() > now
      ? "未开始"
      : "进行中";
}
function score(row: Event.Event) {
  return (profileData.value?.tags || "")
    .split(/[,，\s]+/)
    .filter(Boolean)
    .filter((t) => (row.title + row.content).includes(t)).length;
}
const filtered = computed(() => {
  const result = rows.value.filter(
    (r) =>
      (r.title + r.place + r.content)
        .toLowerCase()
        .includes(search.value.trim().toLowerCase()) &&
      (status.value === "全部" || stage(r) === status.value),
  );
  if (sort.value === "热度最高")
    result.sort((a, b) => (b.views ?? 0) - (a.views ?? 0) || a.id - b.id);
  else if (sort.value === "时间最近")
    result.sort(
      (a, b) =>
        Math.abs(new Date(a.starts).getTime() - Date.now()) -
        Math.abs(new Date(b.starts).getTime() - Date.now()),
    );
  else result.sort((a, b) => score(b) - score(a) || (b.views ?? 0) - (a.views ?? 0));
  return result;
});
// 仅重建列表播放入场动画，轮播与统计保持原位。
const listKey = computed(() =>
  [search.value, status.value, sort.value].join("|"),
);
// 首屏 hero（轮播 + 统计卡）必须与列表吃同一个筛选条件，否则一屏内自相矛盾：
// 搜索/状态筛选生效时轮播只放命中会议（无命中则整块隐藏），统计卡只报命中场次；
// 嘉宾/议程是服务端全站汇总、无法随本页筛选收窄，筛选态下不再展示以免口径打架。
const filtering = computed(
  () => Boolean(search.value.trim()) || status.value !== "全部",
);
</script>
<template>
  <div>
    <section v-reveal :class="styles.copy">
      <span :class="styles.eyebrow">EXPLORE · CONNECT · INSPIRE</span>
      <h1>下一次灵感，在这里发生。</h1>
      <p>你好，{{ user?.nick }}。开启你的参会之旅</p>
    </section>
    <EventCarousel
      v-if="!eventsFailed && (!filtering || filtered.length)"
      :slides="(filtering ? filtered : rows).slice(0, 3)"
      @open="(r) => open(r.id)"
    />
    <div v-reveal :class="styles.stats">
      <div>
        <strong>{{ eventsFailed ? "—" : String(filtering ? filtered.length : rows.length).padStart(2, "0") }}</strong
        ><span>{{ filtering ? "场匹配会议" : "场精选会议" }}</span>
      </div>
      <div v-if="!filtering">
        <strong>{{ summaryData ? String(summary.speakers).padStart(2, "0") : summaryFailed ? "—" : "…" }}</strong
        ><span>位行业嘉宾</span>
      </div>
      <div v-if="!filtering">
        <strong>{{ summaryData ? String(summary.talks).padStart(2, "0") : summaryFailed ? "—" : "…" }}</strong
        ><span>个专题议程</span>
      </div>
    </div>
    <div v-reveal :class="styles.toolbar">
      <h2>发现值得参与的活动</h2>
      <el-select v-model="sort" aria-label="活动排序">
        <el-option label="推荐优先" value="推荐优先" />
        <el-option label="热度最高" value="热度最高" />
        <el-option label="时间最近" value="时间最近" />
      </el-select>
    </div>
    <nav :class="styles.filters" aria-label="活动状态">
      <el-button
        v-for="name in ['全部', '未开始', '进行中', '已结束']"
        :key="name"
        :class="status === name ? styles.active : ''"
        @click="status = name"
      >
        {{ name }}
      </el-button>
    </nav>
    <div :key="listKey" :class="styles.grid">
      <ErrorState
        v-if="eventsFailed"
        :class="styles.empty"
        :error="eventsError"
        @btn-click="refetchEvents()"
      />
      <article
        v-for="(event, index) in eventsFailed ? [] : filtered"
        :key="event.id"
        v-reveal
        :class="[styles.card, styles.listEnter]"
        :style="{ animationDelay: Math.floor(index / 3) * 75 + 'ms' }"
      >
        <el-button
          :class="[styles.cover, styles['cover' + (event.id % 3)]]"
          @click="open(event.id)"
        >
          <el-image
            v-if="coverOf(event.cover)"
            :class="styles.liveCover"
            :src="coverOf(event.cover)"
            fit="cover"
            @error="onCoverError(event.cover)"
            @load="onCoverLoad($event, event.cover)"
          />
          <span v-if="liveEvents?.has(event.id)" class="activity-live-label">正在直播</span>
          <small v-if="event.meeting_type || event.starts"
            >{{ [event.meeting_type, formatYear(event.starts)].filter(Boolean).join(" / ") }}</small
          ><span
            v-if="event.cover_title"
            :class="styles.caption"
            >{{ event.cover_title }}</span
          >
        </el-button>
        <div :class="styles.body">
          <span
            :class="[
              styles.badge,
              stage(event) === '进行中' ? styles.live : '',
              stage(event) === '已结束' ? styles.ended : '',
            ]"
            >{{ stage(event) }}</span
          >
          <h3>{{ event.title }}</h3>
          <p v-if="event.starts || event.place">{{ [event.starts ? formatMonthDay(event.starts) : "", event.place].filter(Boolean).join(" · ") }}</p>
          <div :class="styles.row">
            <small>◉ {{ event.views || 0 }} 次浏览</small
            ><el-button type="primary" @click="open(event.id)">查看活动</el-button>
          </div>
        </div>
      </article>
      <EmptyState
        v-if="!eventsFailed && !filtered.length"
        :class="styles.empty"
        description="没有匹配的会议"
      />
    </div>
  </div>
</template>
<style scoped>
.activity-live-label {
  position: absolute;
  z-index: 2;
  top: 12px;
  right: 12px;
  padding: 4px 10px;
  border-radius: 999px;
  background: #c82143;
  color: #fff;
  font-size: 13px;
  font-weight: 700;
  line-height: 1.4;
  box-shadow: 0 2px 6px #41061533;
}
</style>