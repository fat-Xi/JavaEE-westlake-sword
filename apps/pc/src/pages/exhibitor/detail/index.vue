<script setup lang="ts">
import { locateAndHighlight } from "@/utils/location-highlight";
import { formatDateTime, formatTime, formatTimeRange, formatYear } from "@/utils/datetime";
import { useImageFallback } from "@/composables/use-image-fallback";
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { useIntervalFn } from "@vueuse/core";
import { computed, nextTick, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { EmptyState, ErrorState, LoadingContainer, useStoredUrlQuery } from "shared";
import { AUTH_QUERY_KEY, EXHIBITOR_QUERY_KEY } from "api/query-key";
import type { exhibitor as Exhibitor } from "api/types";

import { authService, exhibitorService } from "../../../api";
import MapNavigator from "../../../components/map-navigator/index.vue";
import type { MapNavTalk } from "../../../components/map-navigator/types";
import { cloneMeeting, useEditorDraft } from "../composables/use-editor-draft";
import { EXHIBITOR_POLL_INTERVAL, badgeClass, posterImages, profileDisplay, unread } from "../utils";
import styles from "./index.module.scss";

const slidePositions = { center: styles.center, next: styles.next, prev: styles.prev, outside: styles.outside };
const slideTones = ["", styles.tone1, styles.tone2];

const router = useRouter();
const queryClient = useQueryClient();

// 详情页展示对象：预览模式显示编辑器草稿，否则显示已发布会议。
const { editor } = useEditorDraft();

const {
  data: meetingsData,
  isPending: meetingsPending,
  error: meetingsError,
  refetch: refetchMeetings,
} = useQuery({
  queryKey: [EXHIBITOR_QUERY_KEY.MEETINGS] as const,
  queryFn: () => exhibitorService.Meetings(),
  staleTime: EXHIBITOR_POLL_INTERVAL,
  refetchInterval: EXHIBITOR_POLL_INTERVAL,
});
const meetings = computed(() => meetingsData.value ?? []);

const { data: profileData } = useQuery({
  queryKey: [AUTH_QUERY_KEY.PROFILE] as const,
  queryFn: () => authService.QueryProfile(),
  staleTime: Infinity,
});
const profile = computed(() => profileDisplay(profileData.value));

// 当前查看的会议 id 与预览模式由 walk 的 useStoredUrlQuery 统一管理：类型化 + 默认值 + 地址栏双向同步。
const { urlQuery } = useStoredUrlQuery<{ id: number; preview: boolean }>({
  defaultValue: { id: 0, preview: false },
});
const selected = computed(() => (urlQuery.value.id > 0 ? urlQuery.value.id : null));
const previewing = computed(() => urlQuery.value.preview);
const activeMeeting = computed(() => meetings.value.find((m) => m.id === selected.value) || null);
// 直接进入本路由且地址栏未指定会议时，自动落到第一个会议，避免空白页。
watch(meetings, (list) => {
  const first = list[0];
  if (selected.value == null && first) urlQuery.value.id = first.id;
});

const tabs = [
  "活动详情",
  "会议议程",
  "地图导航",
  "直播和回放",
  "展商内容",
  "会议提问",
  "议程投票",
  "评论区",
  "签名墙",
];
/** tab 下标即 tabs 的序号，用具名常量替代散落的魔法数字。 */
const TAB = {
  intro: 0,
  talks: 1,
  map: 2,
  media: 3,
  content: 4,
  questions: 5,
  polls: 6,
  comments: 7,
  wall: 8,
} as const;

function esc(v: unknown) {
  const map: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return String(v ?? "").replace(/[&<>"']/g, (c: string) => map[c] ?? "");
}
type SignatureRow = { body: string; font?: string };
function signatureText(row: SignatureRow) {
  const font = row.font && ["sans", "serif", "hand", "bold", "round", "brush"].includes(row.font) ? row.font : "sans";
  return `<p class="font-${font}">${esc(row.body)}</p>`;
}
function signatureNotes(rows: SignatureRow[]) {
  return rows.slice(0, 8).map(signatureText).join("");
}
function agendaStatus(t: Exhibitor.MeetingTalk) {
  const now = new Date();
  return new Date(t.ends) <= now ? "已结束" : new Date(t.starts) > now ? "未开始" : "正在进行";
}
function liveMedia(m: { id: number | null }, t: Exhibitor.MeetingTalk) {
  const ended = new Date(t.ends) <= new Date();
  const live = new Date(t.starts) <= new Date() && !ended;
  let url = ended ? t.replay_url : live && t.live_on ? t.live_url : "";
  if (url && m.id != null && /^\/api\/talks\/\d+\/replay$/.test(url)) url = `/api/exhibitor/meetings/${m.id}/replays/${t.id}`;
  const kind =
    url && /^(https?:\/\/|\/api\/)/.test(url)
      ? /\.(mp4|webm)(\?.*)?$/i.test(url) || url.startsWith("/api/")
        ? "video"
        : "iframe"
      : "";
  return { url, kind, ended, live };
}

function backToEditor() {
  router.push({ name: "exhibit-editor" });
}
function openLive(talkId?: number) {
  if (talkId == null) return;
  router.push({ name: "exhibit-live", query: { live: String(talkId) } });
}
function openInteraction(tab: number) {
  router.push({
    name: "exhibit-interaction",
    query: { ...(selected.value != null ? { id: String(selected.value) } : {}), tab: String(tab) },
  });
}
function editMeeting() {
  const m = activeMeeting.value;
  if (!m) return;
  editor.value = cloneMeeting(m);
  router.push({ name: "exhibit-editor" });
}
const { mutate: withdrawMeeting, isPending: isWithdrawing } = useMutation({
  mutationFn: (m: Exhibitor.MeetingView) => exhibitorService.WithdrawMeeting(m.id),
  onSuccess: async (_, m: Exhibitor.MeetingView) => {
    await queryClient.invalidateQueries({ queryKey: [EXHIBITOR_QUERY_KEY.MEETINGS] });
    editor.value = m;
    router.push({ name: "exhibit-editor" });
    ElMessage.success("已撤销审核");
  },
  onError: (e: Error) => ElMessage.error(e.message),
});
function requestWithdraw() {
  ElMessageBox.confirm("撤销后会议退出公开展示，重新提交并通过审核前不会公开。", "撤销审核")
    .then(() => {
      const m = activeMeeting.value;
      if (!m) return;
      withdrawMeeting(cloneMeeting(m));
    })
    .catch(() => {});
}

const displayMeeting = computed(() => (previewing.value ? editor.value : activeMeeting.value));
const introMeta = computed(() => {
  const m = displayMeeting.value;
  if (!m) return "";
  return [
    formatTimeRange(m.starts, m.ends),
    m.place,
    m.capacity ? `预计 ${m.capacity} 人` : "",
  ]
    .filter(Boolean)
    .join(" · ");
});

const detailTab = ref(0);
/** 会议亮点：草稿默认带三条空亮点，只渲染真正填了内容的，空白卡片不占版面。 */
const displayFeatures = computed(() =>
  (displayMeeting.value?.features ?? []).filter((f) => f.title || f.body),
);
const materialFilter = ref("展商介绍");
/** 地图 tab 的目的地议程：存议程 id（0 表示未选），用于从议程卡片跳转后自动定位。 */
const mapTalkId = ref(0);
/** 会议议程 → 地图导航目的地行：字段名各域不同，在此统一成组件契约。 */
const mapTalks = computed<MapNavTalk[]>(() =>
  (displayMeeting.value?.talks ?? []).map((talk, index) => ({
    id: talk.id ?? -index - 1,
    title: talk.title,
    room: talk.room,
    starts: talk.starts,
    ends: talk.ends,
    shapeId: Number(talk.mapShapeId ?? 0),
  }))
);
const slideIndex = ref(0);
const slidePaused = ref(false);
const detailPanel = ref<HTMLElement | null>(null);

const normalPolls = computed(() => (activeMeeting.value ? activeMeeting.value.polls.filter((p) => !p.surveyId) : []));
const approvedNormalPolls = computed(() => normalPolls.value.filter((p) => p.status === "已通过"));
const surveyPolls = computed(() => (activeMeeting.value ? activeMeeting.value.polls.filter((p) => p.surveyId) : []));

function pollValue(p: Exhibitor.MeetingPoll, i: number) {
  return p.results?.[i] || 0;
}
function pollTotal(p: Exhibitor.MeetingPoll) {
  return p.options.reduce((a: number, _: unknown, i: number) => a + (p.results?.[i] || 0), 0);
}
function pollPercent(p: Exhibitor.MeetingPoll, i: number) {
  const total = pollTotal(p);
  return total ? Math.round((pollValue(p, i) / total) * 100) : 0;
}
function selectDetail(n: number) {
  detailTab.value = n;
  nextTick(() => {
    locateAndHighlight(detailPanel.value, { block: "start", behavior: "smooth" });
  });
}
/** 点 tab 即重新进入该视图：清掉上一次的目的地，先看整体会场。 */
function selectTab(n: number) {
  mapTalkId.value = 0;
  selectDetail(n);
}
function toggleMap(i: number) {
  const talk = mapTalks.value[i];
  if (!talk) return;
  mapTalkId.value = talk.shapeId > 0 ? talk.id : 0;
  selectDetail(TAB.map);
}

const { mutate: toggleAgendaPlan } = useMutation({
  mutationFn: (t: Exhibitor.MeetingTalk) => {
    if (selected.value == null) throw Error("请先选择会议");
    if (t.id == null) throw Error("议程不存在");
    return exhibitorService.TogglePlan(selected.value, t.id, !t.saved);
  },
  onSuccess: (_, t: Exhibitor.MeetingTalk) => {
    t.saved = !t.saved;
  },
  onError: (e: Error) => ElMessage.error(e.message),
});
function toggleAgenda(i: number) {
  if (previewing.value) return;
  const m = activeMeeting.value;
  if (!m) return;
  const t = m.talks[i];
  if (!t) return;
  toggleAgendaPlan(t);
}
const slides = computed(() => (displayMeeting.value ? liveSlides(displayMeeting.value) : []));
const { usable: imageOf, onError: onImageError, onLoad: onImageLoad } = useImageFallback();

function liveSlides(m: Pick<Exhibitor.MeetingView, "title" | "posters" | "poster">): { image?: string; target: number; title: string }[] {
  const images = posterImages(m);
  return [
    ...(images.length ? images : [""]).map((p) => ({ image: p, target: TAB.intro, title: m.title })),
    { target: TAB.talks, title: "会议议程" },
    { target: TAB.wall, title: "签名墙 · 让相遇留下回响" },
  ];
}
function slidePosition(i: number, n: number) {
  return i === slideIndex.value ? "center" : i === (slideIndex.value + 1) % n ? "next" : i === (slideIndex.value + n - 1) % n ? "prev" : "outside";
}
function moveSlide(step: number) {
  const n = slides.value.length;
  if (!n) return;
  slideIndex.value = (slideIndex.value + step + n) % n;
}
function chooseSlide(i: number) {
  if (i !== slideIndex.value) return moveSlide(i - slideIndex.value);
  const s = slides.value[i];
  if (s) selectDetail(s.target);
}

useIntervalFn(() => {
  if (!slidePaused.value && !document.hidden && window.scrollY < 250) moveSlide(1);
}, 3500);
</script>

<template>
  <LoadingContainer :loading="meetingsPending && !previewing" text="正在加载会议…">
  <ErrorState :error="!previewing ? meetingsError : null" @btn-click="refetchMeetings()">
  <div v-if="displayMeeting" :class="styles.page">
    <div v-if="previewing" :class="styles.previewBand">
      <span>效果预览</span>
      <el-button @click="backToEditor()">← 返回修改</el-button>
    </div>
    <el-button v-else link @click="router.push({ name: 'exhibit-home' })">← 我发布的会议</el-button>

    <div :class="styles.meetingStage">
      <section :class="styles.eventCarousel" aria-label="会议轮播" @mouseenter="slidePaused = true" @mouseleave="slidePaused = false" @focusin="slidePaused = true" @focusout="slidePaused = false">
        <article
          v-for="(s, i) in slides"
          :key="i"
          tabindex="0"
          role="button"
          :aria-label="s.title"
          @click="chooseSlide(i)"
          @keydown.enter="chooseSlide(i)"
          :class="[styles.featureSlide, slidePositions[slidePosition(i, slides.length)], slideTones[s.target === 7 ? 2 : s.target]]"
        >
          <el-image
            v-if="imageOf(s.image)"
            :class="styles.slideImage"
            :src="imageOf(s.image)"
            fit="cover"
            @error="onImageError(s.image)"
            @load="onImageLoad($event, s.image)"
          />
          <template v-if="s.target === 7">
            <h2>{{ displayMeeting.status === '未开始' ? '期待与你相聚' : s.title }}</h2>
            <div v-if="(displayMeeting.signatures || []).length" :class="styles.wallBoard" v-html="signatureNotes(displayMeeting.signatures || [])"></div>
          </template>
          <template v-else>
            <div v-if="!imageOf(s.image)" :class="styles.slideOrbit"></div>
            <div :class="styles.slideCopy">
              <span :class="styles.eyebrow">WESTLAKE SUMMIT{{ displayMeeting.starts ? " / " + formatYear(displayMeeting.starts) : "" }}</span>
              <h1>{{ s.title }}</h1>
              <p v-if="s.target === 1 || displayMeeting.place">{{ s.target === 1 ? '安排你的参会之旅' : displayMeeting.place }}</p>
              <el-tag v-if="s.target === 0" round :type="badgeClass(displayMeeting.status)">{{ displayMeeting.status }}</el-tag>
              <p>{{ s.target === 1 ? '查看议程 ↓' : '查看活动详情 ↓' }}</p>
            </div>
          </template>
        </article>
        <el-button :class="[styles.carouselArrow, styles.arrowLeft]" aria-label="上一张" @click="moveSlide(-1)">‹</el-button>
        <el-button :class="[styles.carouselArrow, styles.arrowRight]" aria-label="下一张" @click="moveSlide(1)">›</el-button>
      </section>
    </div>

    <div :class="styles.meetingNav">
      <el-button v-for="(t, i) in tabs" :key="t" :class="detailTab === i ? styles.tabActive : ''" @click="selectTab(i)">{{ t }}</el-button>
      <div :class="styles.actions">
        <template v-if="!previewing">
          <el-button v-if="displayMeeting.status === '已驳回'" type="primary" @click="editMeeting()">修改会议</el-button>
          <template v-else-if="displayMeeting.status !== '已结束'">
            <template v-if="['未开始', '待审核'].includes(displayMeeting.status)">
              <el-button type="primary" @click="editMeeting()">修改会议</el-button>
              <el-button v-if="displayMeeting.status === '待审核'" :disabled="isWithdrawing" @click="requestWithdraw()">撤销审核</el-button>
            </template>
            <el-button v-else :class="[styles.teal, unread(displayMeeting) ? styles.dot : '']" @click="openInteraction(0)">互动{{ unread(displayMeeting) ? ' · ' + unread(displayMeeting) : '' }}</el-button>
          </template>
        </template>
      </div>
    </div>

    <section :key="detailTab" ref="detailPanel" :class="[styles.panel, styles.detailBody, styles.screenEnter]">
      <template v-if="detailTab === TAB.intro">
        <span :class="styles.eyebrow">ABOUT THE SUMMIT</span>
        <h2>{{ displayMeeting.title }}</h2>
        <p v-if="introMeta" :class="styles.muted">{{ introMeta }}</p>
        <div v-if="displayFeatures.length" :class="styles.featureGrid">
          <el-card v-for="f in displayFeatures" :key="f.title" shadow="never"><h3 v-if="f.title">{{ f.title }}</h3><p v-if="f.body">{{ f.body }}</p></el-card>
        </div>
        <p v-if="displayMeeting.content" :class="styles.pre">{{ displayMeeting.content }}</p>
      </template>

      <template v-else-if="detailTab === TAB.talks">
        <h2>{{ displayMeeting.status === '未开始' ? '提前了解议程，安排参会计划。' : '把感兴趣的议程，加入日程。' }}</h2>
        <article v-for="(t, i) in displayMeeting.talks" :key="t.id || i" :class="styles.prototypeTimeline">
          <div v-if="t.starts || t.ends" :class="styles.agendaTime"><b v-if="t.starts">{{ formatTime(t.starts) }}</b><br v-if="t.starts && t.ends" /><small v-if="t.ends">{{ t.starts ? "— " : "" }}{{ formatTime(t.ends) }}</small></div>
          <div>
            <el-tag round>{{ agendaStatus(t) }}</el-tag>
            <h3>{{ t.title }}</h3>
            <p v-if="t.room || t.speaker || t.tags">{{ [t.room, t.speaker ? `嘉宾：${t.speaker}` : "", t.tags].filter(Boolean).join(" · ") }}</p>
            <div :class="styles.actions">
              <el-button :disabled="previewing" @click="toggleAgenda(Number(i))">{{ t.saved ? '✓ 已加入日程' : '＋ 加入日程' }}</el-button>
              <el-button @click="toggleMap(Number(i))">地图导航</el-button>
            </div>
          </div>
        </article>
        <EmptyState v-if="!displayMeeting.talks.length" description="暂无议程安排" />
      </template>

      <template v-else-if="detailTab === TAB.map">
        <h2>先到场，再进馆，一步找到议程。</h2>
        <MapNavigator
          :venue-id="Number(displayMeeting.venueId ?? 0)"
          :talks="mapTalks"
          v-model:target-talk-id="mapTalkId"
          height="440px"
        />
      </template>

      <template v-else-if="detailTab === TAB.media">
        <span :class="styles.eyebrow">LIVE &amp; REPLAY</span>
        <h2>不错过每一个精彩瞬间。</h2>
        <el-collapse :class="styles.mediaList">
          <el-collapse-item v-for="t in displayMeeting.talks" :key="t.id" :name="t.id">
            <template #title>{{ [t.title, formatTime(t.starts)].filter(Boolean).join(" · ") }}</template>
            <div v-if="t.id" :class="styles.liveEntry">
              <el-button type="primary" @click="openLive(t.id)">进入直播工作台</el-button>
            </div>
            <video v-if="liveMedia(displayMeeting, t).kind === 'video'" controls preload="none" style="width: 100%; max-height: 500px" :src="liveMedia(displayMeeting, t).url"></video>
            <iframe v-else-if="liveMedia(displayMeeting, t).kind === 'iframe'" :src="liveMedia(displayMeeting, t).url" :title="t.title" style="width: 100%; height: 460px; border: 0" sandbox="allow-scripts allow-same-origin allow-presentation" allowfullscreen referrerpolicy="no-referrer"></iframe>
            <EmptyState
              v-else
              :description="liveMedia(displayMeeting, t).ended ? (t.had_live ? '暂无回放' : '本场未开放直播') : '直播尚未开始'"
            />
          </el-collapse-item>
        </el-collapse>
        <EmptyState v-if="!displayMeeting.talks.length" description="暂无直播和回放" />
      </template>

      <template v-else-if="detailTab === TAB.content">
        <h2>从展台，到真实应用。</h2>
        <nav :class="styles.filters">
          <el-button v-for="s in ['展商介绍', '会议资讯', '成果展示']" :key="s" :class="materialFilter === s ? styles.filterActive : ''" @click="materialFilter = s">{{ s }}</el-button>
        </nav>
        <template v-for="(x, i) in (displayMeeting.materials || []).filter((m: Exhibitor.MeetingMaterial) => m.type === materialFilter)" :key="i">
          <article :class="styles.reviewItem">
            <h3>{{ x.title }}</h3>
            <p v-if="x.product">{{ x.product }}</p>
            <el-collapse>
              <el-collapse-item title="查看资料">
                <el-image
                  v-if="imageOf(x.image)"
                  :class="styles.previewAttachment"
                  :src="imageOf(x.image)"
                  fit="contain"
                  @error="onImageError(x.image)"
                  @load="onImageLoad($event, x.image)"
                />
                <div v-else-if="x.image" :class="styles.previewBroken">图片无法显示</div>
                <p v-if="x.body" :class="styles.pre">{{ x.body }}</p>
                <div v-for="(f, j) in x.files" :key="j" :class="styles.fileItem">
                  <span v-if="f.name || f.size">▤ {{ [f.name, f.size].filter(Boolean).join(" · ") }}</span>
                  <a v-if="f.data" :download="f.name" :href="f.data">下载</a>
                </div>
              </el-collapse-item>
            </el-collapse>
          </article>
        </template>
        <EmptyState v-if="!(displayMeeting.materials || []).some((m: Exhibitor.MeetingMaterial) => m.type === materialFilter)" description="暂无这类资料" />
      </template>

      <template v-else-if="detailTab === TAB.questions">
        <div :class="styles.interactionFeed">
          <div :class="styles.row">
            <h2>每个问题，都值得认真回答。</h2>
            <el-button v-if="displayMeeting.status === '进行中' && !previewing" :class="[styles.teal, unread(displayMeeting) ? styles.dot : '']" @click="openInteraction(2)">回答问题 · {{ unread(displayMeeting) }}</el-button>
          </div>
          <article v-for="q in displayMeeting.questions" :key="q.id" :class="styles.commentCard">
            <el-avatar :class="styles.avatar" :size="36">{{ q.name.slice(0, 1) }}</el-avatar>
            <div>
              <strong>{{ q.name }}</strong>
              <small v-if="q.time || (displayMeeting.talks || [])[q.talk]?.title">　{{ [q.time, (displayMeeting.talks || [])[q.talk]?.title].filter(Boolean).join(" · ") }}</small>
              <p>{{ q.body }}</p>
              <el-tag round :type="badgeClass(q.status)">{{ q.status }}</el-tag>
              <p v-if="q.answer" :class="styles.reply">展商回复：{{ q.answer }}</p>
            </div>
          </article>
          <EmptyState v-if="!displayMeeting.questions.length" description="暂无会议提问" />
        </div>
      </template>

      <template v-else-if="detailTab === TAB.polls">
        <template v-if="normalPolls.length">
          <template v-if="approvedNormalPolls.length">
            <template v-for="p in approvedNormalPolls" :key="p.id">
              <h2 :class="styles.pollTitle">{{ p.title }}</h2>
              <small>{{ [profile.nick, p.ends ? formatDateTime(p.ends) + " 截止" : "", pollTotal(p) + " 人参与"].filter(Boolean).join(" · ") }}</small>
              <h3 style="margin-top: 25px">{{ p.question }}</h3>
              <div v-for="(o, i) in p.options" :key="i" :class="styles.resultOption">
                <div :class="styles.row"><span>{{ o }}</span><strong>{{ pollValue(p, Number(i)) }} 票 · {{ pollPercent(p, Number(i)) }}%</strong></div>
                <el-progress :percentage="pollPercent(p, Number(i))" :stroke-width="9" :show-text="false" color="#8871dc" />
              </div>
            </template>
          </template>
          <EmptyState v-else description="暂无投票结果" />
        </template>
        <section v-for="v in surveyPolls" :key="v.id" :class="styles.sectionBlock">
          <h2>{{ v.title }}</h2>
          <small>{{ v.people || 0 }} 人已提交</small>
          <article v-for="(q, i) in v.questions" :key="i" :class="styles.reviewItem">
            <h3>{{ [Number(i) + 1, q.title].filter(Boolean).join(". ") }}</h3>
            <small>{{ [q.type === 'MULTI' ? '多选' : '单选', q.required ? '必填' : '选填', q.type === 'MULTI' ? `选择 ${q.min} 至 ${q.max} 项` : ''].filter(Boolean).join(' · ') }}</small>
            <div v-for="(o, j) in q.options" :key="j" :class="styles.row"><span>{{ String.fromCharCode(65 + Number(j)) }}. {{ o }}</span><strong>{{ q.totals?.[j] || 0 }} 票</strong></div>
          </article>
        </section>
        <EmptyState v-if="!normalPolls.length && !surveyPolls.length" description="暂无已发布投票" />
      </template>

      <template v-else-if="detailTab === TAB.comments || detailTab === TAB.wall">
        <div :class="styles.interactionFeed">
          <h2>{{ detailTab === TAB.wall ? '让相遇，留下回响。' : '在交流中，让观点碰撞。' }}</h2>
          <div v-if="detailTab === TAB.wall && (displayMeeting.signatures || []).length" :class="styles.wallBoard" v-html="signatureNotes(displayMeeting.signatures || [])"></div>
          <article v-for="r in (detailTab === TAB.wall ? displayMeeting.signatures : displayMeeting.comments) || []" :key="r.id" :class="styles.commentCard">
            <el-avatar :class="styles.avatar" :size="36" :src="r.avatar || '/avatar.svg'" />
            <div>
              <strong>{{ r.nick }}</strong>
              <small v-if="r.created">　{{ formatDateTime(r.created) }}</small>
              <p v-if="detailTab === TAB.wall && r.body" :class="'font-' + (r.font && ['sans', 'serif', 'hand', 'bold', 'round', 'brush'].includes(r.font) ? r.font : 'sans')">{{ r.body }}</p>
              <p v-else-if="r.body">{{ r.body }}</p>
              <el-tag v-if="r.product" round>{{ r.product }}</el-tag>
            </div>
          </article>
          <EmptyState v-if="detailTab === TAB.comments && !(displayMeeting.comments || []).length" description="暂无公开记录" />
        </div>
      </template>
    </section>

    <el-collapse v-if="!previewing" style="margin-top: 20px">
      <el-collapse-item :title="`操作记录 · ${(displayMeeting.log || []).length} 条`">
        <template v-for="(l, i) in displayMeeting.log || []" :key="i">
          <p v-if="l.time || l.text" :class="styles.muted">{{ [l.time, l.text].filter(Boolean).join("　") }}</p>
        </template>
      </el-collapse-item>
    </el-collapse>
  </div>
  <EmptyState v-else-if="!previewing" description="暂无会议" />
  </ErrorState>
  </LoadingContainer>
</template>