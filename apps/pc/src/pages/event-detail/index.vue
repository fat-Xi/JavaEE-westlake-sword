<script setup lang="ts">
import { locateAndHighlight } from "@/utils/location-highlight";
import { formatDateTime, formatTimeRange, formatTimeRangeParts } from "@/utils/datetime";
import { useImageFallback } from "@/composables/use-image-fallback";
// 未通过报名者仅加载基本信息；受限资料和视频由后端再次核验。
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { EmptyState, ErrorState, LoadingContainer, useStoredUrlQuery } from "shared";
import { ref, computed, nextTick, watch } from "vue";
import { EVENT_QUERY_KEY } from "api/query-key";
import { eventService, states } from "../../api";
import type { event as Event } from "api/types";
import { REFRESH_INTERVAL } from "../../constants/refresh-interval";
import EventCarousel from "../../components/EventCarousel.vue";
import CommunityPage from "./components/CommunityPage.vue";
import TicketPage from "./components/TicketPage.vue";
import AttendeePoll from "./components/AttendeePoll.vue";
import MediaPlayer from "../../components/media-player/index.vue";
import LiveStreamPanel from "../../components/live-stream-panel/index.vue";
import RecommendationPanel from "./components/RecommendationPanel.vue";
import QuestionThread from "./components/QuestionThread.vue";
import MapNavigator from "../../components/map-navigator/index.vue";
import type { MapNavTalk } from "../../components/map-navigator/types";
import styles from "./index.module.scss";
const props = defineProps({ eventId: Number });
const queryClient = useQueryClient();
const { usable: imgOf, onError: onImgError, onLoad: onImgLoad } = useImageFallback();
const planRevision = ref(0);
// 数据层：活动与报名态先行拉取，其余受限内容待审核通过后按需启用。
const {
  data: eventData,
  isError: eventFailed,
  error: eventError,
  isLoading: eventLoading,
  refetch: refetchEvent,
} = useQuery({
  queryKey: [EVENT_QUERY_KEY.DETAIL, props.eventId] as const,
  queryFn: () => {
    if (props.eventId == null) throw Error("缺少活动ID");
    return eventService.EventDetail(props.eventId);
  },
  enabled: () => !!props.eventId,
});
const event = computed(() => eventData.value ?? null);
const { data: joinsData } = useQuery({
  queryKey: [EVENT_QUERY_KEY.JOINS] as const,
  queryFn: () => eventService.Joins(),
});
const join = computed(() =>
  joinsData.value?.find((j) => j.event_id === props.eventId),
);
const approved = computed(() => join.value?.status === "APPROVED");
const { data: talksData } = useQuery({
  queryKey: [EVENT_QUERY_KEY.TALKS, props.eventId] as const,
  queryFn: () => {
    if (props.eventId == null) throw Error("缺少活动ID");
    return eventService.EventTalks(props.eventId);
  },
  enabled: () => approved.value,
});
const talks = computed(() => talksData.value ?? []);
const { data: plansData } = useQuery({
  queryKey: [EVENT_QUERY_KEY.PLANS, props.eventId] as const,
  queryFn: () => {
    if (props.eventId == null) throw Error("缺少活动ID");
    return eventService.EventPlans(props.eventId);
  },
  enabled: () => approved.value,
});
const plans = computed(() => plansData.value ?? []);
const { data: postsData } = useQuery({
  queryKey: [EVENT_QUERY_KEY.POSTS, props.eventId] as const,
  queryFn: () => {
    if (props.eventId == null) throw Error("缺少活动ID");
    return eventService.EventPosts(props.eventId);
  },
  enabled: () => approved.value,
});
const posts = computed(() => postsData.value ?? []);
const { data: filesData } = useQuery({
  queryKey: [EVENT_QUERY_KEY.FILES, props.eventId] as const,
  queryFn: () => {
    if (props.eventId == null) throw Error("缺少活动ID");
    return eventService.EventFiles(props.eventId);
  },
  enabled: () => approved.value,
});
const files = computed(() => filesData.value ?? []);
const { data: questionsData, isFetching: isQuestionsFetching } = useQuery({
  queryKey: [EVENT_QUERY_KEY.QUESTIONS, props.eventId] as const,
  queryFn: () => {
    if (props.eventId == null) throw Error("缺少活动ID");
    return eventService.EventQuestions(props.eventId);
  },
  enabled: () => approved.value,
});
const questions = computed(() => questionsData.value ?? []);
// 详情页标签与展商内容筛选为页面内状态，由 walk 的 useStoredUrlQuery 管理并同步到地址栏。
// post/talk/attendance/channel 为跨页定位/触发标记，同样由 urlQuery 统一管理。
const { urlQuery } = useStoredUrlQuery<{
  tab: string;
  kind: string;
  post: string;
  talk: string;
  attendance: string;
  channel: string;
  map: number;
}>({
  defaultValue: {
    tab: "intro",
    kind: "EXHIBIT",
    post: "",
    talk: "",
    attendance: "",
    channel: "",
    map: 0,
  },
});
const tab = computed({
  get: () => urlQuery.value.tab,
  set: (value: string) => {
    urlQuery.value.tab = value;
  },
});
const filter = computed({
  get: () => urlQuery.value.kind,
  set: (value: string) => {
    urlQuery.value.kind = value;
  },
});
const question = ref("");
/** 地图导航 tab 的目的地议程：由地址栏 map 参数承载，刷新与分享都能复现同一视图。 */
const mapTalkId = computed({
  get: () => urlQuery.value.map,
  set: (value: number) => {
    urlQuery.value.map = value;
  },
});
const mapTalks = computed<MapNavTalk[]>(() =>
  talks.value.map((talk) => ({
    id: talk.id,
    title: talk.title,
    room: talk.room,
    starts: talk.starts,
    ends: talk.ends,
    shapeId: Number(talk.map_shape_id ?? 0),
  }))
);
/** 议程卡片点「地图导航」即切到地图 tab 并把目的地带过去，省掉用户再选一遍。 */
function navigateToTalk(talkId: number, shapeId: number) {
  mapTalkId.value = shapeId > 0 ? talkId : 0;
  tab.value = "map";
}
/** 点 tab 即重新进入该视图：清掉上一次的目的地，先看整体会场。 */
function selectTab(key: string) {
  mapTalkId.value = 0;
  tab.value = key;
}
/** 会议亮点：仅在会议自己配置了亮点时渲染，未配置时整块隐藏，不用默认卡片顶替。 */
const meetingFeatures = computed(() => {
  try {
    const list = JSON.parse(event.value?.features || "null");
    if (!Array.isArray(list)) return null;
    const filled = list.filter((f) => f && (f.title || f.body));
    return filled.length ? filled : null;
  } catch {
    return null;
  }
});
// 保留浏览器原生滚动，避免滚轮拦截和定时锁定造成停顿。
const mediaOpen = ref<number[]>([]);
const postOpen = ref<number | null>(null);
const questionTalk = ref(0);
const questionFilter = ref("全部提问");
const questionTalkFilter = ref<string | number>("ALL");
const questionState = ref("ALL");
const questionSort = ref("hot");
const visibleQuestions = computed(() => {
  const rows = questions.value.filter(
    (q) =>
      (questionFilter.value === "我的提问"
        ? q.mine
        : q.status === "APPROVED") &&
      (questionTalkFilter.value === "ALL" ||
        (q.talk_id ?? 0) === questionTalkFilter.value) &&
      (questionState.value === "ALL" ||
        (questionState.value === "FEATURED" && q.featured) ||
        (questionState.value === "ANSWERED" && !!q.answer) ||
        (questionState.value === "UNANSWERED" && !q.answer && !q.closed) ||
        (questionState.value === "CLOSED" && q.closed)),
  );
  return questionSort.value === "latest"
    ? rows.sort((a, b) => b.id - a.id)
    : rows;
});
const ticketOpen = ref(false),
  contentArea = ref<HTMLElement | null>(null);
const statusLabel = (s: string) => states[s];
const questionsEmptyText = computed(() => {
  if (questionFilter.value === "我的提问") {
    return questionState.value === "ALL"
      ? "你还没有提交过提问"
      : "当前筛选条件下没有你的提问";
  }
  return questionState.value === "ALL"
    ? stage(event.value) === "已结束"
      ? "本场会议没有留下提问记录"
      : "暂无提问，来提出第一个问题"
    : "当前筛选条件下暂无提问";
});
function meetingPosters(row: Event.Event) {
  try {
    const images = JSON.parse(row.posters || "[]");
    if (Array.isArray(images) && images.length) return images;
  } catch {}
  return [row.poster || ""];
}
const slides = computed(() =>
  event.value
    ? [
        ...meetingPosters(event.value).map((poster, i) => ({
          ...event.value,
          id: "poster-" + i,
          poster,
          action: "查看活动详情 ↓",
        })),
        ...(approved.value
          ? [
              {
                title: "会议议程",
                subtitle: "安排你的参会之旅",
                target: "talks",
                action: "查看议程 ↓",
              },
              {
                subtitle: "把相聚的心意留在这里",
                signatures:
                  stage(event.value) === "未开始"
                    ? undefined
                    : posts.value.filter((p) => p.kind === "WALL"),
                title:
                  stage(event.value) === "未开始"
                    ? "期待与你相聚"
                    : "会享签名墙",
              },
            ]
          : []),
      ]
    : [],
);
const tabs = computed<[string, string][]>(() => [
  ["intro", "活动详情"],
  ["talks", "会议议程"],
  ["map", "地图导航"],
  ["media", "直播和回放"],
  ["content", "展商内容"],
  ["questions", "会议提问"],
  ["polls", "议程投票"],
  ["comments", "评论区"],
  ["wall", "签名墙"],
]);
// tab 的可用性由「报名是否通过」决定，但禁用态本身说不出原因，原因必须由文案承载。
const tabsHint = computed(() => {
  if (approved.value || !event.value) return "";
  if (stage(event.value) === "已结束") return "会议已结束，互动内容仅供已报名参会者查阅";
  return join.value?.status === "PENDING"
    ? "报名审核中，通过后即可参与提问、投票、评论与签名"
    : "报名通过后可参与提问、投票、评论与签名";
});
watch(tab, async () => {
  await nextTick();
  locateAndHighlight(contentArea.value, { behavior: "smooth", block: "start" });
});
function showContent(slide: { target?: string }) {
  tab.value = slide.target || "intro";
}
const { mutate: askQuestion, isPending: isQuestionPending } = useMutation({
  mutationFn: () => {
    if (props.eventId == null) throw Error("缺少活动ID");
    return eventService.CreateQuestion({
      eventId: props.eventId,
      body: question.value.trim(),
      talkId: questionTalk.value || null,
    });
  },
  onSuccess: () => {
    question.value = "";
    questionFilter.value = "我的提问";
    questionTalkFilter.value = "ALL";
    questionState.value = "ALL";
    queryClient.invalidateQueries({ queryKey: [EVENT_QUERY_KEY.QUESTIONS, props.eventId] });
    ElMessage.success("问题已提交");
  },
  onError: (e: Error) => ElMessage.error(e.message),
});
function submitQuestion() {
  if (!question.value.trim() || stage(event.value) === "已结束") return;
  askQuestion();
}
function reloadQuestions() {
  return queryClient.invalidateQueries({ queryKey: [EVENT_QUERY_KEY.QUESTIONS, props.eventId] });
}
// 直播开关与回放地址定期刷新，观众无需手动刷新页面。
const { data: mediaData } = useQuery({
  queryKey: [EVENT_QUERY_KEY.MEDIA, props.eventId] as const,
  queryFn: () => {
    if (props.eventId == null) throw Error("缺少活动ID");
    return eventService.EventMedia(props.eventId);
  },
  enabled: () => !!props.eventId && approved.value,
  staleTime: REFRESH_INTERVAL,
  refetchInterval: REFRESH_INTERVAL,
});
const media = computed(() => mediaData.value ?? []);
/**
 * 弹幕准入：与后端 LiveMessages.send 一致，要求直播已开启、会议开放且在议程时段内，并存在未结束场次。
 * media 接口已按该条件算出 live_url；awaiting_signal 是同条件下 SRS 未就绪的标记。
 */
const canChat = (row: {
  live_on?: boolean;
  live_url?: string;
  awaiting_signal?: boolean;
  live_session_id?: number | null;
}) =>
  Boolean(row.live_on) &&
  row.live_session_id != null &&
  (Boolean(row.live_url) || Boolean(row.awaiting_signal));
const stage = (row: { starts: string; ends: string } | null | undefined) => {
  if (!row) return "未开始";
  const now = Date.now();
  return now < new Date(row.starts).getTime()
    ? "未开始"
    : now >= new Date(row.ends).getTime()
      ? "已结束"
      : "正在进行";
};
/**
 * 签到入口的可用性：是否存在可签到议程、以及议程是否处于签到时间窗，
 * 都必须在按钮上直接表达，不能等用户点开弹层才告知「暂无签到议程」。
 */
const { data: attendanceData } = useQuery({
  queryKey: [EVENT_QUERY_KEY.ATTENDANCE, props.eventId] as const,
  queryFn: () => {
    if (props.eventId == null) throw Error("缺少活动ID");
    return eventService.Attendance(props.eventId);
  },
  enabled: () => !!props.eventId && approved.value,
  staleTime: REFRESH_INTERVAL,
});
const checkinState = computed<"加载中" | "无议程" | "未开始" | "已结束" | "可签到">(() => {
  const rows = attendanceData.value;
  if (!rows) return "加载中";
  const now = Date.now();
  const usable = rows.filter((r) => r.enabled);
  if (!usable.length) return "无议程";
  if (usable.some((r) => new Date(r.starts).getTime() <= now && new Date(r.ends).getTime() > now))
    return "可签到";
  return usable.every((r) => new Date(r.starts).getTime() > now) ? "未开始" : "已结束";
});
/** 议程时间轴窄列上下两行：跨天议程两端带月日，避免被压成看似零时长的「14:08 — 14:08」。 */
const talkTimeParts = computed(() =>
  new Map(talks.value.map((t) => [t.id, formatTimeRangeParts(t.starts, t.ends)])),
);
const talkTime = (talk: { id: number }) =>
  talkTimeParts.value.get(talk.id) ?? { head: "", tail: "" };
/** 活动信息行：只拼接实际存在的字段，缺省的一律不出现。 */
const eventMeta = computed(() => {
  const row = event.value;
  if (!row) return "";
  return [
    formatTimeRange(row.starts, row.ends),
    row.place,
    stage(row),
  ]
    .filter(Boolean)
    .join(" · ");
});
/** 折叠标题与展开后的正文保持一致，避免「标题写直播中、正文写未开启」的矛盾。 */
const mediaLabel = (row: Event.MediaRow) => {
  const phase = stage(row);
  if (phase === "已结束") return row.replay_url ? "回放" : "已结束";
  if (phase === "正在进行") {
    if (canChat(row)) return "● 直播";
    return row.had_live ? "直播已结束" : "未开播";
  }
  return "未开始";
};
const { mutate: joinEvent, isPending: isJoinPending } = useMutation({
  mutationFn: () => {
    if (props.eventId == null) throw Error("缺少活动ID");
    return eventService.JoinEvent(props.eventId, {
      channel: urlQuery.value.channel === "share" ? "share" : "direct",
    });
  },
  onSuccess: () => {
    queryClient.invalidateQueries({ queryKey: [EVENT_QUERY_KEY.JOINS] });
    ElMessage.success("报名已提交");
  },
  onError: (e: Error) => ElMessage.error(e.message),
});
const { mutate: togglePlan, isPending: isPlanPending } = useMutation({
  mutationFn: ({ talkId, method }: { talkId: number; method: "POST" | "DELETE" }) =>
    eventService.TogglePlan(talkId, method),
  onSuccess: (_data, vars) => {
    queryClient.invalidateQueries({ queryKey: [EVENT_QUERY_KEY.PLANS, props.eventId] });
    planRevision.value++;
    ElMessage.success(vars.method === "POST" ? "已加入日程" : "已移出日程");
  },
  onError: (e: Error) => ElMessage.error(e.message),
});
function locateLinkedContent() {
  const hash = location.hash;
  const id = /^#(?:post|question|talk)-[0-9]+$/.test(hash) ? hash.slice(1) : "";
  if (id) locateAndHighlight(document.getElementById(id));
}

// ?talk= 深链：目标存在才切到议程 tab 并定位；不存在时保留用户原本请求的 tab 并明确告知，
// 避免「既丢掉原 tab、又给出一屏不含目标的列表」的静默劫持。
watch(
  talksData,
  async (rows) => {
    if (!rows || !urlQuery.value.talk) return;
    const target = "talk-" + urlQuery.value.talk;
    if (!rows.some((talk) => String(talk.id) === String(urlQuery.value.talk))) {
      ElMessage.warning("该议程已不存在");
      return;
    }
    tab.value = "talks";
    await nextTick();
    locateAndHighlight(document.getElementById(target));
  },
  { immediate: true },
);

// 活动与报名态就绪后，执行一次性的 tab 校正与深链定位。
let initialized = false;
watch(
  [eventData, joinsData],
  async ([ev, joins]) => {
    if (ev === undefined || joins === undefined || initialized) return;
    initialized = true;
    if (!tabs.value.some(([key]) => key === tab.value)) tab.value = "intro";
    if (!approved.value) tab.value = "intro";
    const postSource = /^#post-(\d+)$/.exec(location.hash);
    if (postSource && tab.value === "content")
      postOpen.value = Number(postSource[1]);
    if (urlQuery.value.attendance && approved.value) ticketOpen.value = true;
    await nextTick();
    locateLinkedContent();
  },
  { immediate: true },
);
// 受限内容（议程/内容/提问）就绪后，补齐哈希深链滚动。
watch([talksData, postsData, questionsData], async () => {
  await nextTick();
  locateLinkedContent();
});
</script>
<template>
  <ErrorState
    v-if="eventFailed"
    :error="eventError?.message || '活动读取失败，请稍后重试'"
    @btn-click="refetchEvent()"
  />
  <LoadingContainer v-else :loading="eventLoading">
    <ErrorState
      v-if="!event"
      error="活动不存在或已下线"
      btn-text="返回活动列表"
      @btn-click="$router.push('/events')"
    />
    <section v-else :class="styles.meetingPage">
    <div :class="styles.meetingStage">
      <EventCarousel :slides="slides" @open="showContent" />
    </div>
    <div :class="styles.meetingNav" data-meeting-nav>
      <nav aria-label="会议功能">
        <el-button
          v-for="[key, label] in tabs"
          :key="key"
          :class="{ active: tab === key }"
          :disabled="key !== 'intro' && !approved"
          @click="selectTab(key)"
        >
          {{ label }}
        </el-button>
      </nav>
      <div :class="styles.meetingActions">
        <el-button
          type="primary"
          :disabled="
            isJoinPending ||
            ['PENDING', 'APPROVED'].includes(join?.status ?? '') ||
            stage(event) === '已结束'
          "
          @click="joinEvent()"
        >
          {{
            join?.status === "APPROVED"
              ? "✓ 已报名"
              : join?.status === "PENDING"
                ? "审核中"
                : stage(event) === "已结束"
                  ? "报名已截止"
                  : "立即报名"
          }}</el-button
        ><el-button
          :class="styles.checkButton"
          :disabled="!approved || checkinState !== '可签到'"
          @click="ticketOpen = true"
        >
          {{
            !approved
              ? "签到"
              : checkinState === "无议程"
                ? "暂无签到"
                : checkinState === "未开始"
                  ? "签到未开始"
                  : checkinState === "已结束"
                    ? "签到已结束"
                    : "签到"
          }}
        </el-button>
      </div>
    </div>
    <p v-if="tabsHint" :class="styles.tabsHint">{{ tabsHint }}</p>
    <div ref="contentArea" :class="styles.meetingContent">
      <template v-if="tab === 'intro'"
        ><span :class="styles.eyebrow">ABOUT THE SUMMIT</span>
        <h2>{{ event.title }}</h2>
        <p v-if="eventMeta">{{ eventMeta }}</p>
        <div v-if="meetingFeatures" :class="styles.introGrid">
          <el-card v-for="f in meetingFeatures" :key="f.title" shadow="never">
            <h3 v-if="f.title">{{ f.title }}</h3>
            <p v-if="f.body">{{ f.body }}</p>
          </el-card>
        </div>
        <p v-if="event.content" :class="styles.preBlock">{{ event.content }}</p></template
      >
      <template v-if="tab === 'media' && approved">
        <div :class="styles.mediaBlock">
          <span :class="styles.eyebrow">LIVE &amp; REPLAY</span>
          <h2>不错过每一个精彩瞬间。</h2>
          <el-collapse v-model="mediaOpen" :class="styles.mediaList" accordion>
            <el-collapse-item
              v-for="item in media"
              :key="item.id"
              :name="item.id"
            >
              <template #title>
                <span :class="styles.mediaToggleTitle">
                  {{ [mediaLabel(item), item.title, formatTimeRange(item.starts, item.ends)].filter(Boolean).join("　") }}
                </span>
              </template>
              <template
                v-if="stage(item) === '正在进行' && stage(event) !== '已结束'"
              >
                <LiveStreamPanel
                  v-if="canChat(item)"
                  :talk-id="item.id"
                  :live-session-id="item.live_session_id"
                  :src="item.live_url"
                  :title="item.title"
                  :active="Boolean(item.live_url)"
                  :can-send="true"
                  :chat-enabled="canChat(item)"
                  :status="item.awaiting_signal ? '等待信号' : '未开播'"
                  :placeholder="'等待直播画面'"
                />
                <p v-else>
                  {{ item.had_live ? "本场直播已结束" : "本场未开播" }}
                </p>
              </template>
              <template v-else-if="stage(item) === '已结束'">
                <MediaPlayer
                  v-if="item.replay_url"
                  :src="item.replay_url"
                  :title="item.title + '回放'"
                />
                <p v-else>
                  {{ item.had_live ? "暂无回放" : "本场未开放直播" }}
                </p>
              </template>
              <p v-else>直播尚未开始</p>
            </el-collapse-item>
          </el-collapse>
          <EmptyState v-if="!media.length" description="暂无直播与回放" />
        </div>
      </template>
      <template v-if="tab === 'talks' && approved"
        ><h2>
          {{
            stage(event) === "未开始"
              ? "提前了解议程，安排参会计划。"
              : "把感兴趣的议程，加入日程。"
          }}
        </h2>
        <EmptyState
          v-if="!talks.length"
          description="暂无议程安排"
        />
        <article
          v-for="talk in talks"
          :key="talk.id"
          :id="'talk-' + talk.id"
          :class="styles.prototypeTimeline"
        >
          <div v-if="talk.starts || talk.ends">
            <b v-if="talkTime(talk).head">{{ talkTime(talk).head }}</b
            ><br v-if="talkTime(talk).head && talkTime(talk).tail" /><small v-if="talkTime(talk).tail">{{ talkTime(talk).head ? "— " : "" }}{{ talkTime(talk).tail }}</small>
          </div>
          <div>
            <el-tag type="primary" round>{{ stage(talk) }}</el-tag>
            <h3>{{ talk.title }}</h3>
            <p v-if="talk.room || talk.speaker || talk.tags">{{ [talk.room, talk.speaker ? `嘉宾：${talk.speaker}` : "", talk.tags].filter(Boolean).join(" · ") }}</p>
            <div :class="styles.actionRow">
              <el-button
                :disabled="isPlanPending || stage(talk) === '已结束'"
                @click="
                  togglePlan({
                    talkId: talk.id,
                    method: plans.some((p) => p.id === talk.id)
                      ? 'DELETE'
                      : 'POST',
                  })
                "
              >
                {{
                  stage(talk) === "已结束"
                    ? "议程已结束"
                    : plans.some((p) => p.id === talk.id)
                      ? "✓ 已加入日程"
                      : "＋ 加入日程"
                }}</el-button
              ><el-button @click="navigateToTalk(talk.id, Number(talk.map_shape_id ?? 0))">
                地图导航
              </el-button>
            </div>
          </div>
        </article>
        <RecommendationPanel
          :event-id="eventId"
          :refresh-key="planRevision"
          @add="togglePlan({ talkId: $event, method: 'POST' })"
        />
      </template>
      <template v-if="tab === 'map' && approved">
        <h2>先到场，再进馆，一步找到议程。</h2>
        <MapNavigator
          :venue-id="Number(event?.venue_id ?? 0)"
          :talks="mapTalks"
          v-model:target-talk-id="mapTalkId"
          height="440px"
        />
      </template>
      <template v-if="tab === 'content' && approved"
        ><h2>从展台，到真实应用。</h2>
        <nav :class="styles.contentTabs">
          <el-button
            v-for="[key, label] in [
              ['EXHIBIT', '展商介绍'],
              ['NEWS', '会议资讯'],
              ['RESULT', '成果展示'],
            ]"
            :key="key"
            :class="{ active: filter === key }"
            @click="
              filter = key;
              postOpen = null;
            "
          >
            {{ label }}
          </el-button>
        </nav>
        <div :class="styles.introGrid">
          <el-card
            v-for="post in posts.filter((p) => p.kind === filter)"
            :key="post.id"
            :id="'post-' + post.id"
            shadow="never"
          >
            <h3>{{ post.title }}</h3>
            <p v-if="post.product">{{ post.product }}</p>
            <el-button
              @click="postOpen = postOpen === post.id ? null : post.id"
            >
              {{ postOpen === post.id ? "收起资料" : "查看资料" }}
            </el-button>
            <div v-if="postOpen === post.id">
              <el-image
                v-if="imgOf(post.image)"
                :src="imgOf(post.image)"
                :class="styles.postImage"
                fit="contain"
                :preview-src-list="[post.image]"
                preview-teleported
                @error="onImgError(post.image)"
                @load="onImgLoad($event, post.image)"
              />
              <div v-else-if="post.image" :class="styles.postBroken">图片无法显示</div>
              <p v-if="post.body" :class="styles.preBlock">{{ post.body }}</p>
              <a v-if="post.url" :href="post.url" target="_blank" rel="noopener"
                >下载资料</a
              >
            </div>
          </el-card>
        </div>
        <div v-if="files.length" :class="styles.filesSection">
          <a
            v-for="file in files"
            :key="file.id"
            :href="`/api/files/${file.id}/download`"
            :class="styles.fileLink"
            >{{ file.name }}</a
          >
        </div>
        <EmptyState
          v-if="!posts.some((p) => p.kind === filter)"
          description="暂无内容"
        /></template
      >
      <section
        v-if="tab === 'questions' && approved"
        :class="styles.interactionPanel"
        data-interaction-panel
      >
        <div :class="styles.interactionFeed">
          <div :class="styles.interactionHeader">
            <div>
              <span :class="styles.eyebrow">ASK · SHARE · INSPIRE</span>
              <h2>让好问题，被听见。</h2>
              <p>与参展团队交流，把答案带回实践。</p>
            </div>
          </div>
          <div :class="styles.actionRow">
            <el-button
              v-for="name in ['全部提问', '我的提问']"
              :key="name"
              :class="[styles.questionTab, { active: questionFilter === name }]"
              @click="questionFilter = name"
            >
              {{ name }}
            </el-button>
            <el-button
              :disabled="isQuestionsFetching"
              @click="reloadQuestions"
            >
              刷新提问
            </el-button>
          </div>
          <div :class="styles.questionFilters">
            <el-form-item label="提问范围" label-position="top">
              <el-select v-model="questionTalkFilter">
                <el-option label="全部议程" value="ALL" />
                <el-option label="全会提问" :value="0" />
                <el-option
                  v-for="talk in talks"
                  :key="talk.id"
                  :label="talk.title"
                  :value="talk.id"
                />
              </el-select>
            </el-form-item>
            <el-form-item label="处理状态" label-position="top">
              <el-select v-model="questionState">
                <el-option label="全部状态" value="ALL" />
                <el-option label="待回答" value="UNANSWERED" />
                <el-option label="已回答" value="ANSWERED" />
                <el-option label="精选" value="FEATURED" />
                <el-option label="已关闭" value="CLOSED" />
              </el-select>
            </el-form-item>
            <el-form-item label="排序" label-position="top">
              <el-select v-model="questionSort">
                <el-option label="精选与赞同优先" value="hot" />
                <el-option label="最新提问" value="latest" />
              </el-select>
            </el-form-item>
          </div>
          <article
            v-for="q in visibleQuestions"
            :key="q.id"
            :class="styles.questionCard"
            :id="'question-' + q.id"
          >
            <div :class="styles.commentCard">
              <el-avatar
                :src="q.avatar || '/avatar.svg'"
                :size="36"
                :class="styles.avatar"
              />
              <h3>{{ q.name }}</h3>
              <small v-if="q.created || q.talk_title"
                >{{ [formatDateTime(q.created), q.talk_title].filter(Boolean).join(" · ") }}</small
              >
            </div>
            <p>{{ q.body }}</p>
            <el-tag v-if="q.status !== 'APPROVED'" :type="q.status === 'REJECTED' ? 'danger' : 'info'" round>{{ statusLabel(q.status) }}</el-tag>
            <el-tag v-if="q.featured" type="warning" round>精选</el-tag>
            <el-tag v-if="q.closed" type="info" round>已关闭</el-tag>
            <small v-if="q.status === 'PENDING'" :class="styles.questionHint">
              审核通过后才会展示给展商与其他参会者；审核期间仅你本人可见。
            </small>
            <small v-if="q.status === 'REJECTED' && q.reason">驳回原因：{{ q.reason }}</small>
            <small v-if="q.status === 'REJECTED' && !q.reason" :class="styles.questionHint">
              该提问未通过审核，未对外展示；可调整表述后重新提交。
            </small>
            <blockquote v-if="q.answer">主办方答复：{{ q.answer }}</blockquote>
            <QuestionThread
              v-if="q.status === 'APPROVED'"
              :question="q"
              :closed="q.closed || stage(event) === '已结束'"
              :reload="reloadQuestions"
            />
          </article>
          <EmptyState
            v-if="!visibleQuestions.length"
            :description="questionsEmptyText"
          />
        </div>
        <div
          v-if="stage(event) === '已结束'"
          :class="[styles.communityComposer, styles.questionComposer, styles.composerClosed]"
        >
          <p>会议已结束，提问征集已关闭；已发布的提问与主办方答复仍可查阅。</p>
        </div>
        <el-form
          v-else
          :class="[styles.communityComposer, styles.questionComposer]"
          @submit.prevent
        >
          <el-select v-model="questionTalk" aria-label="提问议程">
            <el-option label="全会提问" :value="0" />
            <el-option
              v-for="talk in talks"
              :key="talk.id"
              :label="talk.title"
              :value="talk.id"
            />
          </el-select>
          <div :class="styles.compactComposer">
            <el-input
              v-model="question"
              type="textarea"
              required
              maxlength="500"
              aria-label="会议问题"
              placeholder="写下你的问题…"
            /><el-button
              type="primary"
              :disabled="isQuestionPending || !question.trim()"
              @click="submitQuestion"
            >
              提交问题
            </el-button>
          </div>
        </el-form>
      </section>
      <AttendeePoll v-if="tab === 'polls' && approved" :event-id="eventId" />
      <CommunityPage
        v-if="tab === 'comments' && approved"
        :meeting-id="eventId"
        type="COMMENT"
        :post="Number(urlQuery.post) || null"
      />
      <CommunityPage
        v-if="tab === 'wall' && approved"
        :meeting-id="eventId"
        type="WALL"
        :post="Number(urlQuery.post) || null"
      />
    </div>
    <el-dialog
      :model-value="ticketOpen && approved"
      @update:model-value="ticketOpen = $event"
      title="会议签到"
      width="min(560px, 92vw)"
    >
      <TicketPage :meeting-id="eventId" />
    </el-dialog>
    </section>
  </LoadingContainer>
</template>