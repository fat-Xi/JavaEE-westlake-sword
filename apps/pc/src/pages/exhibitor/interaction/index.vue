<script setup lang="ts">
import { computed, reactive, ref, watch } from "vue";
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { useRouter } from "vue-router";
import { EmptyState, ErrorState, LoadingContainer, useStoredUrlQuery } from "shared";
import { EXHIBITOR_QUERY_KEY } from "api/query-key";
import VueQrcode from "@chenfengyuan/vue-qrcode";

import dayjs from "dayjs";
import { exhibitorService } from "../../../api";
import type { exhibitor as Exhibitor } from "api/types";
import { EXHIBITOR_POLL_INTERVAL, badgeClass, unread } from "../utils";
import styles from "./index.module.scss";

const router = useRouter();
const queryClient = useQueryClient();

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

// 当前会议 id 与标签选中态由 walk 的 useStoredUrlQuery 统一管理（类型化 + 默认值 + 地址栏双向同步）；表单草稿为页面级局部状态。
const { urlQuery } = useStoredUrlQuery<{ id: number; tab: number }>({
  defaultValue: { id: 0, tab: 0 },
});
const selected = computed(() => (urlQuery.value.id > 0 ? urlQuery.value.id : null));
const activeMeeting = computed(() => meetings.value.find((m) => m.id === selected.value) || null);
// 直接进入本路由且地址栏未指定会议时，自动落到第一个会议，避免空白页。
watch(meetings, (list) => {
  const first = list[0];
  if (selected.value == null && first) urlQuery.value.id = first.id;
});

const interactionTab = computed({
  get: () => urlQuery.value.tab,
  set: (value: number) => {
    urlQuery.value.tab = value;
  },
});
const checkForm = reactive({ talk: 0, starts: "", ends: "" });
type SurveyQuestion = {
  title: string;
  type: "SINGLE" | "MULTI";
  required: boolean;
  min: number;
  max: number;
  options: string[];
};
type SurveyDraft = {
  meeting: number;
  title: string;
  starts: string;
  ends: string;
  releaseMode: string;
  questions: SurveyQuestion[];
};
const surveyDraft = ref<SurveyDraft | null>(null);
const checkDialog = reactive<{ open: boolean; check: Exhibitor.MeetingCheck | null }>({
  open: false,
  check: null,
});
const qrUrl = ref("");
const qrDownloadUrl = ref("");

const checkEndsInvalid = computed(() => {
  const t = activeMeeting.value?.talks[Number(checkForm.talk)];
  if (!t || !checkForm.starts || !checkForm.ends) return true;
  const starts = dayjs(checkForm.starts);
  const ends = dayjs(checkForm.ends);
  if (!ends.isAfter(starts)) return true;
  return starts.isBefore(dayjs(t.starts).subtract(2, "hour")) || ends.isAfter(dayjs(t.ends));
});
function disabledCheckDate(value: Date) {
  const t = activeMeeting.value?.talks[Number(checkForm.talk)];
  if (!t) return true;
  const day = dayjs(value);
  return day.isBefore(dayjs(t.starts).subtract(2, "hour").startOf("day")) || day.isAfter(dayjs(t.ends).endOf("day"));
}

const checkOptions = computed(() =>
  activeMeeting.value
    ? activeMeeting.value.talks.map((t, i) => ({ t, i })).filter(({ t }) => new Date(t.ends) > new Date())
    : [],
);
const checkHint = computed(() => {
  const t = activeMeeting.value?.talks[Number(checkForm.talk)];
  if (!t) return "";
  return [
    t.room,
    [t.starts ? dayjs(t.starts).format("YYYY-MM-DD HH:mm") : "", t.ends ? dayjs(t.ends).format("YYYY-MM-DD HH:mm") : ""].filter(Boolean).join(" — "),
  ]
    .filter(Boolean)
    .join(" · ");
});

function initCheckForm() {
  const opts = checkOptions.value;
  const first = opts[0];
  if (!first) return;
  checkForm.talk = first.i;
  checkForm.starts = first.t.starts ? dayjs(first.t.starts).format("YYYY-MM-DDTHH:mm") : "";
  checkForm.ends = first.t.ends ? dayjs(first.t.ends).format("YYYY-MM-DDTHH:mm") : "";
}
function checkTimes() {
  const m = activeMeeting.value;
  if (!m) return;
  const t = m.talks[checkForm.talk];
  if (!t) return;
  checkForm.starts = t.starts ? dayjs(t.starts).format("YYYY-MM-DDTHH:mm") : "";
  checkForm.ends = t.ends ? dayjs(t.ends).format("YYYY-MM-DDTHH:mm") : "";
}
const { mutate: submitCheck, isPending: isSubmittingCheck } = useMutation({
  mutationFn: () => {
    const m = activeMeeting.value;
    if (!m) throw new Error("请先选择会议");
    const talk = m.talks[Number(checkForm.talk)];
    if (!talk || talk.id == null) throw new Error("议程不存在");
    const f: Exhibitor.InteractionCheckRequest = {
      talk: Number(checkForm.talk),
      starts: checkForm.starts,
      ends: checkForm.ends,
      talkId: talk.id,
    };
    return exhibitorService.CreateInteraction(m.id, "CHECK", f);
  },
  onSuccess: async () => {
    await queryClient.invalidateQueries({ queryKey: [EXHIBITOR_QUERY_KEY.MEETINGS] });
    ElMessage.success("签到已提交审核");
  },
  onError: (e: Error) => ElMessage.error(e.message),
});
function showCheck(c: Exhibitor.MeetingCheck) {
  checkDialog.check = c;
  const m = activeMeeting.value;
  if (!m) return;
  qrUrl.value = `${location.origin}/?event=${m.eventId}&attendance=${c.id}&code=${c.code}`;
  checkDialog.open = true;
}
// 签到记录标题：已通过的签到由后端补 talk 下标，送审记录可能只有 talkId/talkTitle，
// 故按「下标命中 → 送审标题」逐级取值，都没有时不渲染标题。
function checkTitle(c: Exhibitor.MeetingCheck) {
  const talks = activeMeeting.value?.talks;
  const t = Number.isInteger(c.talk) ? talks?.[c.talk] : undefined;
  return t?.title || c.talkTitle || "";
}
function onQrReady(canvas: HTMLCanvasElement) {
  qrDownloadUrl.value = canvas.toDataURL();
}

function emptyQuestion(): SurveyQuestion {
  return { title: "", type: "SINGLE", required: true, min: 1, max: 1, options: ["", ""] };
}
function addQuestion() {
  if (!surveyDraft.value) return;
  if (surveyDraft.value.questions.length >= 30) return;
  surveyDraft.value.questions.push(emptyQuestion());
}
function removeQuestion(i: number) {
  if (!surveyDraft.value) return;
  if (surveyDraft.value.questions.length <= 1) return;
  surveyDraft.value.questions.splice(i, 1);
}
function addOption(i: number) {
  if (!surveyDraft.value) return;
  const q = surveyDraft.value.questions[i];
  if (!q) return;
  if (q.options.length >= 26) return;
  q.options.push("");
}
function removeOption(i: number, j: number) {
  if (!surveyDraft.value) return;
  const q = surveyDraft.value.questions[i];
  if (!q) return;
  if (q.options.length <= 2) return;
  q.options.splice(j, 1);
  q.max = Math.min(q.max, q.options.length);
  q.min = Math.min(q.min, q.max);
}
function updateQuestionType(i: number) {
  if (!surveyDraft.value) return;
  const q = surveyDraft.value.questions[i];
  if (!q) return;
  if (q.type === "SINGLE") q.min = q.max = 1;
}
const { mutate: submitSurveyMutation, isPending: isSubmittingSurvey } = useMutation({
  mutationFn: () => {
    const m = activeMeeting.value;
    if (!m) throw new Error("请先选择会议");
    const d = surveyDraft.value;
    if (!d) throw new Error("问卷草稿未初始化");
    d.starts = m.starts;
    d.releaseMode = "AUTO";
    return exhibitorService.CreateInteraction(m.id, "POLL", d);
  },
  onSuccess: async () => {
    surveyDraft.value = null;
    await queryClient.invalidateQueries({ queryKey: [EXHIBITOR_QUERY_KEY.MEETINGS] });
    ElMessage.success("整份问卷已提交审核");
  },
  onError: (e: Error) => ElMessage.error(e.message),
});
const surveyEndsInvalid = computed(() => {
  const m = activeMeeting.value;
  const d = surveyDraft.value;
  if (!m || !d || !d.ends) return true;
  const ends = dayjs(d.ends);
  return ends.isBefore(dayjs()) || ends.isAfter(dayjs(m.ends));
});
function disabledSurveyDate(date: Date) {
  const m = activeMeeting.value;
  if (!m) return true;
  const day = dayjs(date);
  return day.isBefore(dayjs(m.starts).startOf("day")) || day.isAfter(dayjs(m.ends).endOf("day"));
}
function submitSurvey() {
  if (surveyEndsInvalid.value) return;
  submitSurveyMutation();
}
const { mutate: releasePoll, isPending: isReleasingPoll } = useMutation({
  mutationFn: ({ id, survey }: { id: number; survey: boolean }) => {
    const m = activeMeeting.value;
    if (!m) throw new Error("请先选择会议");
    return survey
      ? exhibitorService.ReleaseSurvey(m.id, id)
      : exhibitorService.ReleasePoll(m.id, id);
  },
  onSuccess: async () => {
    await queryClient.invalidateQueries({ queryKey: [EXHIBITOR_QUERY_KEY.MEETINGS] });
    ElMessage.success("投票已开放");
  },
  onError: (e: Error) => ElMessage.error(e.message),
});
const { mutate: submitAnswerMutation, isPending: isSubmittingAnswer } = useMutation({
  mutationFn: ({ qid, answer }: { qid: number; answer: string }) => {
    const m = activeMeeting.value;
    if (!m) throw new Error("请先选择会议");
    return exhibitorService.CreateInteraction(m.id, "ANSWER", { questionId: qid, answer });
  },
  onSuccess: async () => {
    await queryClient.invalidateQueries({ queryKey: [EXHIBITOR_QUERY_KEY.MEETINGS] });
    ElMessage.success("回答已提交");
  },
  onError: (e: Error) => ElMessage.error(e.message),
});
function submitAnswer(qid: number) {
  const m = activeMeeting.value;
  if (!m) return;
  const answer = (m.questions.find((q) => q.id === qid)?.answer || "").trim();
  if (!answer) return;
  submitAnswerMutation({ qid, answer });
}
const { mutate: withdrawInteractionMutation, isPending: isWithdrawingInteraction } = useMutation({
  mutationFn: ({ kind, id }: { kind: "checks" | "polls" | "questions"; id: number }) => {
    const m = activeMeeting.value;
    if (!m) throw new Error("请先选择会议");
    const reviewId = kind === "questions"
      ? m.questions.find((q) => q.id === id)?.reviewId
      : id;
    if (reviewId == null) throw new Error("未找到审核记录");
    return exhibitorService.WithdrawInteraction(reviewId);
  },
  onSuccess: async () => {
    await queryClient.invalidateQueries({ queryKey: [EXHIBITOR_QUERY_KEY.MEETINGS] });
    ElMessage.success("已撤销审核");
  },
  onError: (e: Error) => ElMessage.error(e.message),
});
function withdrawInteraction(kind: "checks" | "polls" | "questions", id: number) {
  ElMessageBox.confirm("撤销这条内容的审核？", "撤销审核")
    .then(() => withdrawInteractionMutation({ kind, id }))
    .catch(() => {});
}

watch([interactionTab, () => activeMeeting.value?.id], () => {
  const m = activeMeeting.value;
  if (!m) return;
  if (interactionTab.value === 0) initCheckForm();
  if (interactionTab.value === 1 && (!surveyDraft.value || surveyDraft.value.meeting !== m.id))
    surveyDraft.value = {
      meeting: m.id,
      title: "",
      starts: m.starts ? dayjs(m.starts).format("YYYY-MM-DDTHH:mm") : "",
      ends: "",
      releaseMode: "AUTO",
      questions: [emptyQuestion()],
    };
});
</script>

<template>
  <LoadingContainer :loading="meetingsPending" text="正在加载会议…">
  <ErrorState :error="meetingsError" @btn-click="refetchMeetings()">
  <div v-if="activeMeeting" :class="styles.page">
    <div :class="styles.heading">
      <div>
        <el-button link @click="router.push({ name: 'exhibit-detail', query: { id: String(activeMeeting.id) } })">← {{ activeMeeting.title }}</el-button>
        <h1>让互动，成为会议的一部分。</h1>
      </div>
    </div>
    <nav :class="styles.tabs">
      <el-button :class="[interactionTab === 0 ? styles.active : '']" @click="interactionTab = 0">发布签到</el-button>
      <el-button :class="[interactionTab === 1 ? styles.active : '']" @click="interactionTab = 1">发布投票</el-button>
      <el-button :class="[interactionTab === 2 ? styles.active : '', unread(activeMeeting) ? styles.dot : '']" @click="interactionTab = 2">回答问题{{ unread(activeMeeting) ? ' · ' + unread(activeMeeting) : '' }}</el-button>
    </nav>

    <div v-if="interactionTab === 0" :class="styles.interactiveLayout">
      <section :class="styles.panel">
        <template v-if="!activeMeeting.talks.length">
          <h2>发布议程签到</h2>
          <EmptyState description="当前会议没有可发布签到的议程" />
        </template>
        <template v-else>
          <div :class="styles.sectionTitle">
            <h2>发布议程签到</h2>
          </div>
          <el-form v-if="checkOptions.length" :class="styles.form" label-position="top" @submit.prevent>
            <el-form-item label="对应议程">
              <el-select v-model="checkForm.talk" @change="checkTimes()">
                <el-option v-for="({ t, i }) in checkOptions" :key="i" :value="i" :label="[t.title, t.starts ? dayjs(t.starts).format('YYYY-MM-DD HH:mm') : ''].filter(Boolean).join(' · ')" />
              </el-select>
            </el-form-item>
            <div v-if="checkHint" :class="styles.hint">{{ checkHint }}</div>
            <div :class="styles.formGrid">
              <el-form-item label="签到开始时间">
                <el-date-picker v-model="checkForm.starts" type="datetime" value-format="YYYY-MM-DDTHH:mm" placeholder="选择开始时间" :disabled-date="disabledCheckDate" />
              </el-form-item>
              <el-form-item label="签到结束时间">
                <el-date-picker v-model="checkForm.ends" type="datetime" value-format="YYYY-MM-DDTHH:mm" placeholder="选择结束时间" :disabled-date="disabledCheckDate" />
              </el-form-item>
            </div>
            <div :class="styles.footerActions"><el-button type="primary" :loading="isSubmittingCheck" :disabled="checkEndsInvalid" @click="submitCheck()">提交签到审核</el-button></div>
          </el-form>
          <EmptyState v-else description="所有议程均已结束，暂无可发布的签到" />
        </template>
      </section>
      <section :class="styles.panel">
        <h2>签到发布记录</h2>
        <article v-for="c in activeMeeting.checks" :key="c.id" :class="styles.reviewItem">
          <div :class="styles.row"><h3 v-if="checkTitle(c)">{{ checkTitle(c) }}</h3><el-tag round :type="badgeClass(c.status)">{{ c.status }}</el-tag></div>
          <p v-if="c.starts || c.ends">{{ [c.starts ? dayjs(c.starts).format("YYYY-MM-DD HH:mm") : "", c.ends ? dayjs(c.ends).format("YYYY-MM-DD HH:mm") : ""].filter(Boolean).join(" — ") }}</p>
          <p v-if="c.status === '已通过'">{{ [ '已签到 ' + (c.count || 0) + ' 人', activeMeeting.capacity ? '预计 ' + activeMeeting.capacity + ' 人' : '' ].filter(Boolean).join(' · ') }}</p>
          <el-alert v-if="c.reason" type="warning" :title="c.reason" :closable="false" />
          <el-button v-if="c.status === '已通过'" @click="showCheck(c)">签到入口与结果</el-button>
          <el-button v-else-if="c.status === '待审核'" :disabled="isWithdrawingInteraction" @click="withdrawInteraction('checks', c.id)">撤销审核</el-button>
        </article>
        <EmptyState v-if="!activeMeeting.checks.length" description="暂无发布记录" />
      </section>
    </div>

    <div v-else-if="interactionTab === 1 && surveyDraft" :class="styles.interactiveLayout">
      <section :class="styles.panel">
        <h2>发布投票问卷</h2>
        <el-form :class="styles.form" label-position="top" @submit.prevent>
          <el-form-item label="投票标题">
            <el-input v-model="surveyDraft.title" maxlength="120" show-word-limit />
          </el-form-item>
          <el-form-item label="截止时间">
            <el-date-picker v-model="surveyDraft.ends" type="datetime" value-format="YYYY-MM-DDTHH:mm" placeholder="选择截止时间" :disabled-date="disabledSurveyDate" />
          </el-form-item>
          <article v-for="(q, i) in surveyDraft.questions" :key="i" :class="styles.reviewItem">
            <div :class="styles.row">
              <h3>问题 {{ Number(i) + 1 }}</h3>
              <el-button :disabled="surveyDraft.questions.length === 1" @click="removeQuestion(i)">删除问题</el-button>
            </div>
            <el-form-item label="问题标题">
              <el-input v-model="q.title" maxlength="120" show-word-limit />
            </el-form-item>
            <div :class="styles.formGrid">
              <el-form-item label="题型">
                <el-select v-model="q.type" @change="updateQuestionType(i)">
                  <el-option label="单选" value="SINGLE" />
                  <el-option label="多选" value="MULTI" />
                </el-select>
              </el-form-item>
              <el-form-item label="填写要求">
                <el-select v-model="q.required">
                  <el-option label="必填" :value="true" />
                  <el-option label="选填" :value="false" />
                </el-select>
              </el-form-item>
            </div>
            <div v-for="(_, j) in q.options" :key="j" :class="styles.row" style="gap: 10px; margin: 10px 0">
              <strong>{{ String.fromCharCode(65 + Number(j)) }}.</strong>
              <el-input :aria-label="'第' + (Number(i) + 1) + '题选项' + String.fromCharCode(65 + Number(j))" v-model="q.options[j]" maxlength="120" />
              <el-button :disabled="q.options.length <= 2" @click="removeOption(i, j)">删除</el-button>
            </div>
            <el-button :disabled="q.options.length >= 26" @click="addOption(i)">＋ 添加选项</el-button>
            <template v-if="q.type === 'MULTI'">
              <div :class="styles.formGrid">
                <el-form-item label="至少选择">
                  <el-input-number v-model="q.min" :min="1" :max="q.options.length" />
                </el-form-item>
                <el-form-item label="至多选择">
                  <el-input-number v-model="q.max" :min="q.min" :max="q.options.length" />
                </el-form-item>
              </div>
            </template>
          </article>
          <el-button :disabled="surveyDraft.questions.length >= 30" @click="addQuestion()">＋ 添加问题</el-button>
          <div :class="styles.footerActions"><el-button type="primary" :loading="isSubmittingSurvey" :disabled="surveyEndsInvalid" @click="submitSurvey()">提交整份问卷审核</el-button></div>
        </el-form>
      </section>
      <section :class="styles.panel">
        <h2>投票发布记录</h2>
        <article v-for="p in activeMeeting.polls" :key="p.id" :class="styles.reviewItem">
          <div :class="styles.row"><h3>{{ p.title }}</h3><el-tag round :type="badgeClass(p.status)">{{ p.status }}</el-tag></div>
          <p v-if="p.questions?.length || p.question">{{ p.questions?.length ? p.questions.length + ' 道题' : p.question }}</p>
          <p v-if="p.starts || p.ends">{{ [p.starts ? dayjs(p.starts).format("YYYY-MM-DD HH:mm") : "", p.ends ? dayjs(p.ends).format("YYYY-MM-DD HH:mm") : ""].filter(Boolean).join(" — ") }}</p>
          <el-alert v-if="p.reason" type="warning" :title="p.reason" />
          <el-button v-if="p.status === '待审核'" :disabled="isWithdrawingInteraction" @click="withdrawInteraction('polls', p.id)">撤销审核</el-button>
          <el-button v-else-if="p.status === '已通过' && p.release_mode === 'MANUAL' && !p.enabled" type="primary" :disabled="isReleasingPoll" @click="releasePoll({ id: p.surveyId || p.id, survey: !!p.surveyId })">手动开放</el-button>
          <el-collapse v-if="p.questions" :class="styles.surveyDetail">
            <el-collapse-item title="查看问卷内容">
              <template v-for="(q, i) in p.questions" :key="i">
                <h4>{{ [q.title, q.required ? '必填' : '选填', q.type === 'MULTI' ? '多选' : '单选'].filter(Boolean).join(' · ') }}</h4>
                <p v-for="(o, j) in q.options" :key="j">{{ String.fromCharCode(65 + Number(j)) }}. {{ o }}</p>
              </template>
            </el-collapse-item>
          </el-collapse>
        </article>
        <EmptyState v-if="!activeMeeting.polls.length" description="暂无投票记录" />
      </section>
    </div>

    <section v-else :class="styles.panel">
      <div :class="[styles.sectionTitle, styles.row]">
        <div>
          <h2>让每个疑问，都得到回应。</h2>
          <p>{{ unread(activeMeeting) }} 条新问题待回答</p>
        </div>
      </div>
      <article v-for="q in activeMeeting.questions" :key="q.id" :class="styles.reviewItem">
        <div :class="styles.row">
          <div>
            <small v-if="q.name || q.time || activeMeeting.talks[q.talk]?.title">{{ [q.name, q.time, activeMeeting.talks[q.talk]?.title].filter(Boolean).join(" · ") }}</small>
            <h3 style="margin-top: 8px">{{ q.body }}</h3>
          </div>
          <el-tag round :type="badgeClass(q.status)">{{ q.status }}</el-tag>
        </div>
        <el-form v-if="q.status === '待回答'" :class="styles.form" @submit.prevent>
          <el-form-item>
            <el-input v-model="q.answer" type="textarea" :autosize="{ minRows: 4 }" placeholder="填写回答…" />
          </el-form-item>
          <div :class="styles.actions" style="justify-content: flex-end; margin-top: 12px"><el-button type="primary" :loading="isSubmittingAnswer" @click="submitAnswer(q.id)">提交回答审核</el-button></div>
        </el-form>
        <template v-else>
          <p v-if="q.answer" :class="styles.pre">{{ q.answer }}</p>
          <el-button v-if="q.status === '待审核'" :disabled="isWithdrawingInteraction" @click="withdrawInteraction('questions', q.id)">撤销审核</el-button>
        </template>
      </article>
      <EmptyState v-if="!activeMeeting.questions.length" description="暂无参会者提问" />
    </section>
  </div>
  <EmptyState v-else description="暂无会议" />
  </ErrorState>
  </LoadingContainer>

  <el-dialog v-model="checkDialog.open" title="签到入口与结果" width="min(740px, 94vw)">
    <template v-if="checkDialog.check && activeMeeting">
      <h3 v-if="checkTitle(checkDialog.check)">{{ checkTitle(checkDialog.check) }}</h3>
      <p v-if="checkDialog.check.starts || checkDialog.check.ends">{{ [checkDialog.check.starts ? dayjs(checkDialog.check.starts).format("YYYY-MM-DD HH:mm") : "", checkDialog.check.ends ? dayjs(checkDialog.check.ends).format("YYYY-MM-DD HH:mm") : ""].filter(Boolean).join(" — ") }}</p>
      <div :class="styles.row">
        <div>
          <VueQrcode :value="qrUrl" :options="{ width: 220 }" @ready="onQrReady" />
          <p><a :href="qrDownloadUrl" download="签到入口.png">下载签到入口码</a></p>
        </div>
        <div>
          <h1>{{ checkDialog.check.count || 0 }}<small v-if="activeMeeting.capacity"> / {{ activeMeeting.capacity }} 人</small></h1>
        </div>
      </div>
    </template>
  </el-dialog>
</template>
