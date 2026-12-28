<script setup lang="ts">
import { locateAndHighlight } from "@/utils/location-highlight";
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { useIntervalFn } from "@vueuse/core";
import dayjs from "dayjs";
import { computed, nextTick, reactive, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { EmptyState, ErrorState, LoadingContainer, useStoredUrlQuery } from "shared";
import { AUTH_QUERY_KEY, EXHIBITOR_QUERY_KEY } from "api/query-key";
import type { exhibitor as Exhibitor } from "api/types";

import { authService, exhibitorService } from "../../../api";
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
  "直播和回放",
  "展商内容",
  "会议提问",
  "议程投票",
  "评论区",
  "签名墙",
];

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
  return rows.slice(0, 8).map(signatureText).join("") || "<p>期待第一份祝福</p>";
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
    ElMessage.success("已撤销审核，可修改后重新提交");
  },
  onError: (e: Error) => ElMessage.error(e.message),
});
function requestWithdraw() {
  ElMessageBox.confirm("撤销审核并进入修改？未重新提交前不会公开展示。", "撤销审核")
    .then(() => {
      const m = activeMeeting.value;
      if (!m) return;
      withdrawMeeting(cloneMeeting(m));
    })
    .catch(() => {});
}

const displayMeeting = computed(() => (previewing.value ? editor.value : activeMeeting.value));

const detailTab = ref(0);
const materialFilter = ref("展商介绍");
const mapShown = reactive<Record<number, boolean>>({});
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
function toggleMap(i: number) {
  mapShown[i] = !mapShown[i];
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
  if (previewing.value) {
    ElMessage.warning("提交并审核通过后可添加日程");
    return;
  }
  const m = activeMeeting.value;
  if (!m) return;
  const t = m.talks[i];
  if (!t) return;
  toggleAgendaPlan(t);
}
const slides = computed(() => (displayMeeting.value ? liveSlides(displayMeeting.value) : []));

function liveSlides(m: Pick<Exhibitor.MeetingView, "title" | "posters" | "poster">): { image?: string; target: number; title: string }[] {
  const images = posterImages(m);
  return [
    ...(images.length ? images : [""]).map((p) => ({ image: p, target: 0, title: m.title })),
    { target: 1, title: "会议议程" },
    { target: 7, title: "签名墙 · 让相遇留下回响" },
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
      <span>效果预览 · 与参会者会议页面同步</span>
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
          <el-image v-if="s.image" :class="styles.slideImage" :src="s.image" fit="cover" />
          <template v-else-if="s.target === 7">
            <h2>{{ displayMeeting.status === '未开始' ? '期待与你相聚' : s.title }}</h2>
            <div :class="styles.wallBoard" v-html="signatureNotes(displayMeeting.signatures || [])"></div>
          </template>
          <template v-else>
            <div :class="styles.slideOrbit"></div>
            <div :class="styles.slideCopy">
              <span :class="styles.eyebrow">WESTLAKE SUMMIT / {{ displayMeeting.starts ? dayjs(displayMeeting.starts).format("YYYY") : "-" }}</span>
              <h1>{{ s.title }}</h1>
              <p>{{ s.target === 1 ? '安排你的参会之旅' : displayMeeting.place }}</p>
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
      <el-button v-for="(t, i) in tabs" :key="t" :class="detailTab === i ? styles.tabActive : ''" @click="selectDetail(i)">{{ t }}</el-button>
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
      <template v-if="detailTab === 0">
        <span :class="styles.eyebrow">ABOUT THE SUMMIT</span>
        <h2>{{ displayMeeting.title }}</h2>
        <p :class="styles.muted">{{ displayMeeting.starts ? dayjs(displayMeeting.starts).format("YYYY-MM-DD HH:mm") : "-" }} · {{ displayMeeting.place }} · 预计 {{ displayMeeting.capacity }} 人</p>
        <div :class="styles.featureGrid">
          <el-card v-for="f in displayMeeting.features" :key="f.title" shadow="never"><h3>{{ f.title }}</h3><p>{{ f.body }}</p></el-card>
        </div>
        <p :class="styles.pre">{{ displayMeeting.content }}</p>
      </template>

      <template v-else-if="detailTab === 1">
        <h2>{{ displayMeeting.status === '未开始' ? '提前了解议程，安排参会计划。' : '把感兴趣的议程，加入日程。' }}</h2>
        <article v-for="(t, i) in displayMeeting.talks" :key="t.id || i" :class="styles.prototypeTimeline">
          <div :class="styles.agendaTime"><b>{{ dayjs(t.starts).format("HH:mm") }}</b><br /><small>— {{ dayjs(t.ends).format("HH:mm") }}</small></div>
          <div>
            <el-tag round>{{ agendaStatus(t) }}</el-tag>
            <h3>{{ t.title }}</h3>
            <p>{{ t.room }} · 嘉宾：{{ t.speaker }} · {{ t.tags }}</p>
            <div :class="styles.actions">
              <el-button @click="toggleAgenda(Number(i))">{{ t.saved ? '✓ 已加入日程' : '＋ 加入日程' }}</el-button>
              <el-button @click="toggleMap(Number(i))">{{ mapShown[Number(i)] ? '收起地图' : '地图导航' }}</el-button>
            </div>
            <div :class="styles.agendaMap" v-show="mapShown[Number(i)]"></div>
          </div>
        </article>
        <EmptyState v-if="!displayMeeting.talks.length" description="暂无议程安排" detail="在编辑器中添加会议议程，审核通过后展示" />
      </template>

      <template v-else-if="detailTab === 2">
        <span :class="styles.eyebrow">LIVE &amp; REPLAY</span>
        <h2>不错过每一个精彩瞬间。</h2>
        <el-collapse :class="styles.mediaList">
          <el-collapse-item v-for="t in displayMeeting.talks" :key="t.id" :name="t.id">
            <template #title>{{ t.title }} · {{ dayjs(t.starts).format("HH:mm") }}</template>
            <div v-if="t.id" :class="styles.liveEntry">
              <p :class="styles.muted">作为举办方，可直接进入该议程的直播工作台开播、推流与上传回放。</p>
              <el-button type="primary" @click="openLive(t.id)">进入直播工作台</el-button>
            </div>
            <video v-if="liveMedia(displayMeeting, t).kind === 'video'" controls preload="none" style="width: 100%; max-height: 500px" :src="liveMedia(displayMeeting, t).url"></video>
            <iframe v-else-if="liveMedia(displayMeeting, t).kind === 'iframe'" :src="liveMedia(displayMeeting, t).url" :title="t.title" style="width: 100%; height: 460px; border: 0" sandbox="allow-scripts allow-same-origin allow-presentation" allowfullscreen referrerpolicy="no-referrer"></iframe>
            <EmptyState
              v-else
              :description="liveMedia(displayMeeting, t).ended ? (t.had_live ? '回放待管理员发布' : '会议未开放直播，暂无回放') : liveMedia(displayMeeting, t).live ? '直播未开启' : '议程未开始，直播未开启'"
            />
          </el-collapse-item>
        </el-collapse>
        <EmptyState v-if="!displayMeeting.talks.length" description="暂无直播和回放" detail="议程开放直播后，可在此查看直播与回放" />
      </template>

      <template v-else-if="detailTab === 3">
        <h2>从展台，到真实应用。</h2>
        <nav :class="styles.filters">
          <el-button v-for="s in ['展商介绍', '会议资讯', '成果展示']" :key="s" :class="materialFilter === s ? styles.filterActive : ''" @click="materialFilter = s">{{ s }}</el-button>
        </nav>
        <template v-for="(x, i) in (displayMeeting.materials || []).filter((m: Exhibitor.MeetingMaterial) => m.type === materialFilter)" :key="i">
          <article :class="styles.reviewItem">
            <h3>{{ x.title }}</h3>
            <p>{{ x.product }}</p>
            <el-collapse>
              <el-collapse-item title="查看资料">
                <el-image v-if="x.image" :class="styles.previewAttachment" :src="x.image" fit="contain" />
                <p :class="styles.pre">{{ x.body }}</p>
                <div v-for="(f, j) in x.files" :key="j" :class="styles.fileItem">
                  <span>▤ {{ f.name }} · {{ f.size }}</span>
                  <a v-if="f.data" :download="f.name" :href="f.data">下载</a>
                </div>
              </el-collapse-item>
            </el-collapse>
          </article>
        </template>
        <EmptyState v-if="!(displayMeeting.materials || []).some((m: Exhibitor.MeetingMaterial) => m.type === materialFilter)" description="暂无这类资料" />
      </template>

      <template v-else-if="detailTab === 4">
        <div :class="styles.interactionFeed">
          <div :class="styles.row">
            <h2>每个问题，都值得认真回答。</h2>
            <el-button v-if="displayMeeting.status === '进行中' && !previewing" :class="[styles.teal, unread(displayMeeting) ? styles.dot : '']" @click="openInteraction(2)">回答问题 · {{ unread(displayMeeting) }}</el-button>
          </div>
          <article v-for="q in displayMeeting.questions" :key="q.id" :class="styles.commentCard">
            <el-avatar :class="styles.avatar" :size="36">{{ q.name.slice(0, 1) }}</el-avatar>
            <div>
              <strong>{{ q.name }}</strong>
              <small>　{{ q.time }} · {{ (displayMeeting.talks || [])[q.talk]?.title }}</small>
              <p>{{ q.body }}</p>
              <el-tag round :type="badgeClass(q.status)">{{ q.status }}</el-tag>
              <p v-if="q.answer" :class="styles.reply">展商回复：{{ q.answer }}{{ q.status === '待审核' ? '（审核通过后公开）' : '' }}</p>
            </div>
          </article>
          <EmptyState v-if="!displayMeeting.questions.length" description="暂无会议提问" />
        </div>
      </template>

      <template v-else-if="detailTab === 5">
        <template v-if="normalPolls.length">
          <template v-if="approvedNormalPolls.length">
            <template v-for="p in approvedNormalPolls" :key="p.id">
              <h2 :class="styles.pollTitle">{{ p.title }}</h2>
              <small>{{ profile.nick }} · {{ p.ends ? dayjs(p.ends).format("YYYY-MM-DD HH:mm") : "-" }} 截止 · {{ pollTotal(p) }} 人参与</small>
              <h3 style="margin-top: 25px">{{ p.question }}</h3>
              <div v-for="(o, i) in p.options" :key="i" :class="styles.resultOption">
                <div :class="styles.row"><span>{{ o }}</span><strong>{{ pollValue(p, Number(i)) }} 票 · {{ pollPercent(p, Number(i)) }}%</strong></div>
                <el-progress :percentage="pollPercent(p, Number(i))" :stroke-width="9" :show-text="false" color="#8871dc" />
              </div>
              <p :class="styles.muted">展商查看统计结果，不参与投票。</p>
            </template>
          </template>
          <EmptyState v-else description="暂无投票结果" detail="投票审核通过后将在这里展示选项与实时统计" />
        </template>
        <section v-for="v in surveyPolls" :key="v.id" :class="styles.sectionBlock">
          <h2>{{ v.title }}</h2>
          <small>{{ v.people || 0 }} 人已提交</small>
          <article v-for="(q, i) in v.questions" :key="i" :class="styles.reviewItem">
            <h3>{{ Number(i) + 1 }}. {{ q.title }}</h3>
            <small>{{ q.type === 'MULTI' ? '多选' : '单选' }} · {{ q.required ? '必填' : '选填' }} · 选择 {{ q.min }} 至 {{ q.max }} 项</small>
            <div v-for="(o, j) in q.options" :key="j" :class="styles.row"><span>{{ String.fromCharCode(65 + Number(j)) }}. {{ o }}</span><strong>{{ q.totals?.[j] || 0 }} 票</strong></div>
          </article>
        </section>
        <EmptyState v-if="!normalPolls.length && !surveyPolls.length" description="暂无已发布投票" />
      </template>

      <template v-else-if="detailTab === 6 || detailTab === 7">
        <div :class="styles.interactionFeed">
          <h2>{{ detailTab === 7 ? '让相遇，留下回响。' : '在交流中，让观点碰撞。' }}</h2>
          <div v-if="detailTab === 7" :class="styles.wallBoard" v-html="signatureNotes(displayMeeting.signatures || [])"></div>
          <article v-for="r in (detailTab === 7 ? displayMeeting.signatures : displayMeeting.comments) || []" :key="r.id" :class="styles.commentCard">
            <el-avatar :class="styles.avatar" :size="36" :src="r.avatar || '/avatar.svg'" />
            <div>
              <strong>{{ r.nick }}</strong>
              <small>　{{ r.created ? dayjs(r.created).format("YYYY-MM-DD HH:mm") : "-" }}</small>
              <p v-if="detailTab === 7" :class="'font-' + (r.font && ['sans', 'serif', 'hand', 'bold', 'round', 'brush'].includes(r.font) ? r.font : 'sans')">{{ r.body }}</p>
              <p v-else>{{ r.body }}</p>
              <el-tag v-if="r.product" round>{{ r.product }}</el-tag>
            </div>
          </article>
          <EmptyState v-if="detailTab === 6 && !(displayMeeting.comments || []).length" description="暂无公开记录" />
        </div>
      </template>
    </section>

    <el-collapse v-if="!previewing" style="margin-top: 20px">
      <el-collapse-item :title="`操作记录 · ${(displayMeeting.log || []).length} 条`">
        <p v-for="(l, i) in displayMeeting.log || []" :key="i" :class="styles.muted">{{ l.time }}　{{ l.text }}</p>
      </el-collapse-item>
    </el-collapse>
  </div>
  <EmptyState v-else-if="!previewing" description="暂无会议" detail="发布会议后，可在此查看活动详情" />
  </ErrorState>
  </LoadingContainer>
</template>