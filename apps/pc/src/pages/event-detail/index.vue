<script setup lang="ts">
// 未通过报名者仅加载基本信息；受限资料和视频由后端再次核验。
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import dayjs from "dayjs";
import { useStoredUrlQuery } from "shared";
import { ref, computed, nextTick, watch } from "vue";
import { EVENT_QUERY_KEY } from "api/query-key";
import { eventService, states } from "../../api";
import type { event as Event } from "api/types";
import { useEndNotice } from "../../live/use-end-notice";
import EventCarousel from "../../components/EventCarousel.vue";
import CommunityPage from "./components/CommunityPage.vue";
import TicketPage from "./components/TicketPage.vue";
import AttendeePoll from "./components/AttendeePoll.vue";
import MediaPlayer from "../../components/MediaPlayer.vue";
import LiveStreamPanel from "../../components/LiveStreamPanel.vue";
import LiveIcon from "../../components/LiveIcon.vue";
import LiveDialog from "../../components/LiveDialog.vue";
import RecommendationPanel from "./components/RecommendationPanel.vue";
import QuestionThread from "./components/QuestionThread.vue";
const props = defineProps({ eventId: Number });
const queryClient = useQueryClient();
const planRevision = ref(0);
// 数据层：活动与报名态先行拉取，其余受限内容待审核通过后按需启用。
const { data: eventData } = useQuery({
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
}>({
  defaultValue: {
    tab: "intro",
    kind: "EXHIBIT",
    post: "",
    talk: "",
    attendance: "",
    channel: "",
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
const mapId = ref(0);
const meetingFeatures = computed(() => {
  try {
    return JSON.parse(event.value?.features || "null");
  } catch {
    return null;
  }
});
// 保留浏览器原生滚动，避免滚轮拦截和定时锁定造成停顿。
const mediaOpen = ref<number | null>(null),
  postOpen = ref<number | null>(null);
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
          imageOnly: !!poster,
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
const tabs = computed<[string, string][]>(() => {
  const base: [string, string][] = [["intro", "活动详情"]];
  if (!approved.value) return base;
  return [
    ...base,
    ["talks", "会议议程"],
    ["media", "直播和回放"],
    ["content", "展商内容"],
    ["questions", "会议提问"],
    ["polls", "议程投票"],
    ["comments", "评论区"],
    ["wall", "签名墙"],
  ];
});
watch(tab, async () => {
  await nextTick();
  contentArea.value?.scrollIntoView({ behavior: "smooth", block: "start" });
});
function showContent(slide: { target?: string }) {
  tab.value = slide.target || "intro";
  contentArea.value?.scrollIntoView({ behavior: "smooth", block: "start" });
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
    ElMessage.success("问题已提交，审核通过后展示");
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
  queryFn: async ({ queryKey }) => {
    if (props.eventId == null) throw Error("缺少活动ID");
    const rows = await eventService.EventMedia(props.eventId);
    const previous = queryClient.getQueryData<typeof rows>(queryKey);
    return rows.map(row => {
      if (!row.awaiting_signal || !row.live_session_id) return row;
      const last = previous?.find(item => item.id === row.id && item.live_session_id === row.live_session_id);
      return last?.live_url ? { ...row, live_url: last.live_url, live_on: true } : row;
    });
  },
  enabled: () => !!props.eventId && approved.value && tab.value === "media",
  refetchInterval: 5000,
});
const media = computed(() => mediaData.value ?? []);
const stage = (row: { starts: string; ends: string } | null | undefined) => {
  if (!row) return "未开始";
  const now = Date.now();
  return now < new Date(row.starts).getTime()
    ? "未开始"
    : now >= new Date(row.ends).getTime()
      ? "已结束"
      : "正在进行";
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
    ElMessage.success("操作成功");
  },
  onError: (e: Error) => ElMessage.error(e.message),
});
const { mutate: togglePlan, isPending: isPlanPending } = useMutation({
  mutationFn: ({ talkId, method }: { talkId: number; method: "POST" | "DELETE" }) =>
    eventService.TogglePlan(talkId, method),
  onSuccess: () => {
    queryClient.invalidateQueries({ queryKey: [EVENT_QUERY_KEY.PLANS, props.eventId] });
    planRevision.value++;
    ElMessage.success("操作成功");
  },
  onError: (e: Error) => ElMessage.error(e.message),
});
// 活动与报名态就绪后，执行一次性的 tab 校正与深链定位。
let initialized = false;
watch(
  [eventData, joinsData],
  async ([ev, joins]) => {
    if (ev === undefined || joins === undefined || initialized) return;
    initialized = true;
    if (!tabs.value.some(([key]) => key === tab.value)) tab.value = "intro";
    const postSource = /^#post-(\d+)$/.exec(location.hash);
    if (postSource && tab.value === "content")
      postOpen.value = Number(postSource[1]);
    if (urlQuery.value.talk && approved.value) tab.value = "talks";
    if (urlQuery.value.attendance && approved.value) ticketOpen.value = true;
    await nextTick();
    if (/^#(?:post|question|talk)-[0-9]+$/.test(location.hash))
      document
        .getElementById(location.hash.slice(1))
        ?.scrollIntoView({ block: "center" });
  },
  { immediate: true },
);
// 受限内容（议程/内容/提问）就绪后，补齐哈希深链滚动。
watch([talksData, postsData, questionsData], async () => {
  await nextTick();
  if (/^#(?:post|question|talk)-[0-9]+$/.test(location.hash))
    document
      .getElementById(location.hash.slice(1))
      ?.scrollIntoView({ block: "center" });
});
const endNotice = useEndNotice(() => {
  const item =
    tab.value === "media"
      ? media.value.find((row) => row.id === mediaOpen.value)
      : null;
  return {
    talkId: item?.id,
    sessionId: item?.live_session_id,
    playing: Boolean(item?.live_on && item.live_url),
    ended: Boolean(
      item &&
      (stage(item) === "已结束" ||
        (event.value && stage(event.value) === "已结束")),
    ),
    title: item?.title,
  };
});
</script>
<template>
  <section v-if="event" class="meeting-page">
    <div class="meeting-stage">
      <EventCarousel :slides="slides" @open="showContent" />
    </div>
    <div class="meeting-nav">
      <nav aria-label="会议功能">
        <button
          v-for="[key, label] in tabs"
          :key="key"
          :class="{ active: tab === key }"
          @click="
            tab = key;
            mapId = 0;
          "
        >
          {{ label }}
        </button>
      </nav>
      <div class="meeting-actions">
        <button
          class="primary"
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
                : "立即报名"
          }}</button
        ><button
          class="check-button"
          :disabled="!approved"
          @click="ticketOpen = true"
        >
          签到
        </button>
      </div>
    </div>
    <div ref="contentArea" class="meeting-content">
      <template v-if="tab === 'intro'"
        ><span class="eyebrow">ABOUT THE SUMMIT</span>
        <h2>{{ event.title }}</h2>
        <p>{{ event.starts ? dayjs(event.starts).format("YYYY-MM-DD HH:mm") : "-" }} · {{ event.place }} · {{ stage(event) }}</p>
        <div v-if="meetingFeatures" class="intro-grid">
          <article v-for="f in meetingFeatures" :key="f.title">
            <h3>{{ f.title }}</h3>
            <p>{{ f.body }}</p>
          </article>
        </div>
        <div v-else class="intro-grid">
          <article>
            <h3>聚焦前沿</h3>
            <p>数据安全、AI 治理与云端可信实践。</p>
          </article>
          <article>
            <h3>连接同行</h3>
            <p>与开发者及行业专家交流真实案例。</p>
          </article>
          <article>
            <h3>落地实践</h3>
            <p>议程分享、展商成果和互动体验。</p>
          </article>
        </div>
        <p class="pre">{{ event.content }}</p>
        <p v-if="!approved" class="notice">
          {{
            join?.status === "PENDING" ? "报名正在审核中" : "尚未通过报名"
          }}：当前仅可查看会议详情，其他服务暂未开放。
        </p></template
      >
      <template v-if="tab === 'media' && approved">
        <div class="section-block">
          <h2>直播与回放</h2>
          <article v-for="item in media" :key="item.id" class="media-agenda">
            <button
              class="media-toggle"
              :aria-expanded="mediaOpen === item.id"
              @click="mediaOpen = mediaOpen === item.id ? null : item.id"
            >
              <span v-if="item.live_url" class="live-agenda-badge">
                <LiveIcon name="broadcast" :size="14" /> 直播中
              </span>
              <span v-else class="muted">{{
                stage(item) === "已结束"
                  ? "回放"
                  : stage(item) === "未开始"
                    ? "未开始"
                    : item.awaiting_signal
                      ? "等待信号"
                      : "未开播"
              }}</span>
              <strong>{{ item.title }}</strong>
              <small>{{ dayjs(item.starts).format("HH:mm") }}</small>
              <span aria-hidden="true">{{
                mediaOpen === item.id ? "⌃" : "⌄"
              }}</span>
            </button>
            <div v-if="mediaOpen === item.id">
              <template
                v-if="stage(item) === '正在进行' && stage(event) !== '已结束'"
                ><LiveStreamPanel
                  v-if="item.live_on && item.live_url"
                  :talk-id="item.id"
                  :live-session-id="item.live_session_id"
                  :src="item.live_url"
                  :title="item.title + '直播'"
                  active
                  can-send
                />
                <p v-else-if="item.awaiting_signal">
                  正在连接举办方的直播画面。
                </p>
                <p v-else>直播未开启</p> </template
              ><template v-else-if="stage(item) === '已结束'"
                ><MediaPlayer
                  v-if="item.replay_url"
                  :src="item.replay_url"
                  :title="item.title + '回放'"
                />
                <p v-else>
                  {{
                    item.had_live
                      ? "议程已结束，回放待举办方发布"
                      : "会议未开放直播，暂无回放"
                  }}
                </p></template
              >
              <p v-else>议程未开始，直播未开启。</p>
            </div>
          </article>
          <p v-if="!media.length">尚未安排议程，暂无直播与回放。</p>
        </div>
        <LiveDialog
          v-if="endNotice"
          title="直播已结束"
          :message="`「${endNotice}」本场直播已结束。举办方发布回放后，可在「直播与回放」查看。`"
          @close="endNotice = ''"
          @confirm="endNotice = ''"
        />
      </template>
      <template v-if="tab === 'talks' && approved"
        ><h2>
          {{
            stage(event) === "未开始"
              ? "提前了解议程，安排参会计划。"
              : "把感兴趣的议程，加入日程。"
          }}
        </h2>
        <p v-if="!talks.length" class="empty">
          议程安排尚未发布，发布后将在这里展示时间、嘉宾和会场。
        </p>
        <article
          v-for="talk in talks"
          :key="talk.id"
          :id="'talk-' + talk.id"
          class="prototype-timeline"
        >
          <div>
            <b>{{ dayjs(talk.starts).format("HH:mm") }}</b
            ><br /><small>— {{ dayjs(talk.ends).format("HH:mm") }}</small>
          </div>
          <div>
            <span class="badge">{{ stage(talk) }}</span>
            <h3>{{ talk.title }}</h3>
            <p>{{ talk.room }} · 嘉宾：{{ talk.speaker }} · {{ talk.tags }}</p>
            <div class="actions">
              <button
                :disabled="isPlanPending"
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
                  plans.some((p) => p.id === talk.id)
                    ? "✓ 已加入日程"
                    : "＋ 加入日程"
                }}</button
              ><button @click="mapId = mapId === talk.id ? 0 : talk.id">
                地图导航 ↗
              </button>
            </div>
            <div
              v-if="mapId === talk.id"
              class="blank-feature"
              aria-label="地图导航"
            ></div>
          </div>
        </article>
        <RecommendationPanel
          :event-id="eventId"
          :refresh-key="planRevision"
          @add="togglePlan({ talkId: $event, method: 'POST' })"
        />
      </template>
      <template v-if="tab === 'content' && approved"
        ><h2>从展台，到真实应用。</h2>
        <nav class="tabs">
          <button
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
          </button>
        </nav>
        <div class="intro-grid">
          <article
            v-for="post in posts.filter((p) => p.kind === filter)"
            :key="post.id"
            :id="'post-' + post.id"
            class="vendor-card"
          >
            <h3>{{ post.title }}</h3>
            <p>
              {{ post.product || "展商提交并通过审核的介绍、成果及相关资料。" }}
            </p>
            <button @click="postOpen = postOpen === post.id ? null : post.id">
              {{ postOpen === post.id ? "收起资料 ↑" : "查看资料 ↗" }}
            </button>
            <div v-if="postOpen === post.id">
              <img
                v-if="post.image"
                :src="post.image"
                class="post-image"
                alt="展商资料"
              />
              <p class="pre">{{ post.body }}</p>
              <a v-if="post.url" :href="post.url" target="_blank" rel="noopener"
                >下载资料 ↗</a
              >
            </div>
          </article>
        </div>
        <div v-if="files.length" class="section-block">
          <a
            v-for="file in files"
            :key="file.id"
            :href="`/api/files/${file.id}/download`"
            class="file-link"
            >{{ file.name }} ↗</a
          >
        </div>
        <p v-if="!posts.some((p) => p.kind === filter)" class="empty">
          暂无内容
        </p></template
      >
      <section v-if="tab === 'questions' && approved" class="interaction-panel">
        <div class="interaction-feed">
          <div class="row">
            <div>
              <span class="eyebrow">ASK · SHARE · INSPIRE</span>
              <h2>让好问题，被听见。</h2>
              <p>与参展团队交流，把答案带回实践。</p>
            </div>
          </div>
          <div class="actions">
            <button
              v-for="name in ['全部提问', '我的提问']"
              :key="name"
              :class="{ active: questionFilter === name }"
              @click="questionFilter = name"
            >
              {{ name }}
            </button>
            <button :disabled="isQuestionsFetching" @click="reloadQuestions">
              刷新提问
            </button>
          </div>
          <div class="form-grid">
            <label
              >提问范围<select v-model="questionTalkFilter">
                <option value="ALL">全部议程</option>
                <option :value="0">全会提问</option>
                <option v-for="talk in talks" :key="talk.id" :value="talk.id">
                  {{ talk.title }}
                </option>
              </select></label
            >
            <label
              >处理状态<select v-model="questionState">
                <option value="ALL">全部状态</option>
                <option value="UNANSWERED">待回答</option>
                <option value="ANSWERED">已回答</option>
                <option value="FEATURED">精选</option>
                <option value="CLOSED">已关闭</option>
              </select></label
            >
            <label
              >排序<select v-model="questionSort">
                <option value="hot">精选与赞同优先</option>
                <option value="latest">最新提问</option>
              </select></label
            >
          </div>
          <article
            v-for="q in visibleQuestions"
            :key="q.id"
            class="question-card"
            :id="'question-' + q.id"
          >
            <div class="comment-card">
              <img
                class="avatar"
                :src="q.avatar || '/avatar.svg'"
                alt="提问人头像"
              />
              <h3>{{ q.name || "参会者" }}</h3>
              <small
                >{{ q.created ? dayjs(q.created).format("YYYY/MM/DD HH:mm") : "-" }} ·
                {{ q.talk_title || "全会提问" }}</small
              >
            </div>
            <p>{{ q.body }}</p>
            <small>{{ statusLabel(q.status) }} {{ q.reason }}</small>
            <span v-if="q.featured" class="badge">精选</span>
            <span v-if="q.closed" class="badge">已关闭</span>
            <blockquote v-if="q.answer">主办方答复：{{ q.answer }}</blockquote>
            <QuestionThread
              v-if="q.status === 'APPROVED'"
              :question="q"
              :closed="q.closed || stage(event) === '已结束'"
              :reload="reloadQuestions"
            />
          </article>
          <p v-if="!visibleQuestions.length" class="empty">
            暂无提问，欢迎交流。
          </p>
        </div>
        <p v-if="stage(event) === '已结束'" class="muted">
          会议已结束，仍可查看已公开的问题和答复。
        </p>
        <form
          v-else
          class="community-composer question-composer"
          @submit.prevent="submitQuestion"
        >
          <select v-model="questionTalk" aria-label="提问议程">
            <option :value="0">全会提问</option>
            <option v-for="talk in talks" :key="talk.id" :value="talk.id">
              {{ talk.title }}
            </option>
          </select>
          <div class="compact-composer">
            <textarea
              v-model="question"
              required
              maxlength="500"
              aria-label="会议问题"
              placeholder="写下你的问题，审核通过后公开展示…"
            ></textarea
            ><button class="primary" :disabled="isQuestionPending || !question.trim()">
              提交问题 ↗
            </button>
          </div>
        </form>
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
      width="min(460px, 92vw)"
    >
      <TicketPage :meeting-id="eventId" />
    </el-dialog>
  </section>
</template>