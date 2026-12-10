<script setup lang="ts">
import { computed, reactive, ref, watch } from "vue";
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { useRouter } from "vue-router";
import { useStoredUrlQuery } from "shared";
import { EXHIBITOR_QUERY_KEY } from "api/query-key";
import VueQrcode from "@chenfengyuan/vue-qrcode";

import dayjs from "dayjs";
import { exhibitorService } from "../../../api";
import type { exhibitor as Exhibitor } from "api/types";
import { EXHIBITOR_POLL_INTERVAL, badgeClass, unread } from "../utils";

const router = useRouter();
const queryClient = useQueryClient();

const { data: meetingsData } = useQuery({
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

const checkOptions = computed(() =>
  activeMeeting.value
    ? activeMeeting.value.talks.map((t, i) => ({ t, i })).filter(({ t }) => new Date(t.ends) > new Date())
    : [],
);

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
function onQrReady(canvas: HTMLCanvasElement) {
  qrDownloadUrl.value = canvas.toDataURL();
}

function emptyQuestion(): SurveyQuestion {
  return { title: "", type: "SINGLE", required: true, min: 1, max: 1, options: ["", ""] };
}
function addQuestion() {
  if (!surveyDraft.value) return;
  if (surveyDraft.value.questions.length >= 30) {
    ElMessage.warning("最多30题");
    return;
  }
  surveyDraft.value.questions.push(emptyQuestion());
}
function removeQuestion(i: number) {
  if (!surveyDraft.value) return;
  if (surveyDraft.value.questions.length <= 1) {
    ElMessage.warning("至少保留一道题");
    return;
  }
  surveyDraft.value.questions.splice(i, 1);
}
function addOption(i: number) {
  if (!surveyDraft.value) return;
  const q = surveyDraft.value.questions[i];
  if (!q) return;
  if (q.options.length >= 26) {
    ElMessage.warning("最多26个选项");
    return;
  }
  q.options.push("");
}
function removeOption(i: number, j: number) {
  if (!surveyDraft.value) return;
  const q = surveyDraft.value.questions[i];
  if (!q) return;
  if (q.options.length <= 2) {
    ElMessage.warning("至少两个选项");
    return;
  }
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
function submitSurvey() {
  const m = activeMeeting.value;
  const d = surveyDraft.value;
  if (!m || !d) return;
  if (new Date(d.starts) < new Date(m.starts) || new Date(d.ends) > new Date(m.ends) || new Date(d.ends) <= new Date()) {
    ElMessage.warning("投票时间须在会议时间内");
    return;
  }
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
    ElMessage.success("回答已提交审核，通过前不会公开");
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
  <div v-if="activeMeeting">
    <div class="heading">
      <div>
        <button class="link" @click="router.push({ name: 'exhibit-detail', query: { id: String(activeMeeting.id) } })">← {{ activeMeeting.title }}</button>
        <h1>让互动，成为会议的一部分。</h1>
        <p>所有发布内容须经审核，审核通过后才会同步给参会者。</p>
      </div>
    </div>
    <nav class="tabs">
      <button :class="{ active: interactionTab === 0 }" @click="interactionTab = 0">发布签到</button>
      <button :class="{ active: interactionTab === 1 }" @click="interactionTab = 1">发布投票</button>
      <button :class="{ active: interactionTab === 2, dot: unread(activeMeeting) }" @click="interactionTab = 2">回答问题{{ unread(activeMeeting) ? ' · ' + unread(activeMeeting) : '' }}</button>
    </nav>

    <div v-if="interactionTab === 0" class="interactive-layout">
      <section class="panel">
        <template v-if="!activeMeeting.talks.length">
          <h2>发布议程签到</h2>
          <p class="empty">当前会议没有可发布签到的议程。</p>
        </template>
        <template v-else>
          <div class="section-title">
            <h2>发布议程签到</h2>
            <p>发布签到场次，审核后开放个人签到码，由工作人员扫码核销。</p>
          </div>
          <form v-if="checkOptions.length" @submit.prevent="submitCheck()">
            <label>对应议程
              <select v-model="checkForm.talk" @change="checkTimes()">
                <option v-for="({ t, i }) in checkOptions" :key="i" :value="i">{{ t.title }} · {{ t.starts ? dayjs(t.starts).format("YYYY-MM-DD HH:mm") : "-" }}</option>
              </select>
            </label>
            <div class="hint">{{ activeMeeting.talks[checkForm.talk]?.room }} · {{ activeMeeting.talks[checkForm.talk]?.starts ? dayjs(activeMeeting.talks[checkForm.talk]?.starts).format("YYYY-MM-DD HH:mm") : "-" }} — {{ activeMeeting.talks[checkForm.talk]?.ends ? dayjs(activeMeeting.talks[checkForm.talk]?.ends).format("YYYY-MM-DD HH:mm") : "-" }}</div>
            <div class="form-grid">
              <label>签到开始时间<input type="datetime-local" v-model="checkForm.starts" required /></label>
              <label>签到结束时间<input type="datetime-local" v-model="checkForm.ends" required /></label>
            </div>
            <p class="muted">仅显示未结束议程；时间应在议程开始前2小时至结束之间。</p>
            <div class="footer-actions"><small>审批前不会生成可用入口</small><button class="primary" :disabled="isSubmittingCheck">提交签到审核</button></div>
          </form>
          <p v-else class="empty">所有议程均已结束，暂无可发布的签到。</p>
        </template>
      </section>
      <section class="panel">
        <h2>签到发布记录</h2>
        <article v-for="c in activeMeeting.checks" :key="c.id" class="review-item">
          <div class="row"><h3>{{ activeMeeting.talks[c.talk]?.title }}</h3><span class="badge" :class="badgeClass(c.status)">{{ c.status }}</span></div>
          <p>{{ c.starts ? dayjs(c.starts).format("YYYY-MM-DD HH:mm") : "-" }} — {{ c.ends ? dayjs(c.ends).format("YYYY-MM-DD HH:mm") : "-" }}</p>
          <p v-if="c.status === '已通过'">已签到 {{ c.count || 0 }} 人 · 预计 {{ activeMeeting.capacity }} 人</p>
          <button v-if="c.status === '已通过'" @click="showCheck(c)">签到入口与结果</button>
          <button v-else-if="c.status === '待审核'" :disabled="isWithdrawingInteraction" @click="withdrawInteraction('checks', c.id)">撤销审核</button>
          <small v-else>已退出审核队列，可重新发布</small>
        </article>
        <div v-if="!activeMeeting.checks.length" class="empty">暂无发布记录</div>
      </section>
    </div>

    <div v-else-if="interactionTab === 1 && surveyDraft" class="interactive-layout">
      <section class="panel">
        <h2>发布投票问卷</h2>
        <p class="muted">整份问卷提交管理员审核，通过后立即开放。</p>
        <form @submit.prevent="submitSurvey()">
          <label>投票标题<input v-model="surveyDraft.title" maxlength="120" required /></label>
          <label style="margin-top: 18px">截止时间<input type="datetime-local" v-model="surveyDraft.ends" :max="activeMeeting.ends ? dayjs(activeMeeting.ends).format('YYYY-MM-DDTHH:mm') : ''" required /></label>
          <p class="muted">提交即申请发布，管理员审核通过后自动上线。</p>
          <article v-for="(q, i) in surveyDraft.questions" :key="i" class="review-item">
            <div class="row">
              <h3>问题 {{ Number(i) + 1 }}</h3>
              <button type="button" :disabled="surveyDraft.questions.length === 1" @click="removeQuestion(i)">删除问题</button>
            </div>
            <label>问题标题<input v-model="q.title" required maxlength="120" /></label>
            <div class="form-grid">
              <label>题型
                <select v-model="q.type" @change="updateQuestionType(i)">
                  <option value="SINGLE">单选</option>
                  <option value="MULTI">多选</option>
                </select>
              </label>
              <label>填写要求
                <select v-model="q.required">
                  <option :value="true">必填</option>
                  <option :value="false">选填</option>
                </select>
              </label>
            </div>
            <div v-for="(_, j) in q.options" :key="j" class="row" style="gap: 10px; margin: 10px 0">
              <strong>{{ String.fromCharCode(65 + Number(j)) }}.</strong>
              <input :aria-label="'第' + (Number(i) + 1) + '题选项' + String.fromCharCode(65 + Number(j))" v-model="q.options[j]" required maxlength="120" />
              <button type="button" :disabled="q.options.length <= 2" @click="removeOption(i, j)">删除</button>
            </div>
            <button type="button" @click="addOption(i)">＋ 添加选项</button>
            <template v-if="q.type === 'MULTI'">
              <div class="form-grid">
                <label>至少选择<input type="number" min="1" :max="q.options.length" v-model.number="q.min" required /></label>
                <label>至多选择<input type="number" :min="q.min" :max="q.options.length" v-model.number="q.max" required /></label>
              </div>
              <small>选填题可不作答；作答时仍需满足选择数量。</small>
            </template>
          </article>
          <button type="button" @click="addQuestion()">＋ 添加问题</button>
          <div class="footer-actions"><small>时间必须在会议时间内</small><button class="primary" :disabled="isSubmittingSurvey">提交整份问卷审核</button></div>
        </form>
      </section>
      <section class="panel">
        <h2>投票发布记录</h2>
        <article v-for="p in activeMeeting.polls" :key="p.id" class="review-item">
          <div class="row"><h3>{{ p.title }}</h3><span class="badge" :class="badgeClass(p.status)">{{ p.status }}</span></div>
          <p>{{ p.questions ? p.questions.length + ' 道题' : p.question }}</p>
          <p>{{ p.starts ? dayjs(p.starts).format("YYYY-MM-DD HH:mm") : "-" }} — {{ p.ends ? dayjs(p.ends).format("YYYY-MM-DD HH:mm") : "-" }}</p>
          <p v-if="p.reason" class="notice">{{ p.reason }}</p>
          <button v-if="p.status === '待审核'" :disabled="isWithdrawingInteraction" @click="withdrawInteraction('polls', p.id)">撤销审核</button>
          <button v-else-if="p.status === '已通过' && p.release_mode === 'MANUAL' && !p.enabled" class="primary" :disabled="isReleasingPoll" @click="releasePoll({ id: p.surveyId || p.id, survey: !!p.surveyId })">手动开放</button>
          <details v-if="p.questions">
            <summary>查看问卷内容</summary>
            <template v-for="(q, i) in p.questions" :key="i">
              <h4>{{ q.title }} · {{ q.required ? '必填' : '选填' }} · {{ q.type === 'MULTI' ? '多选' : '单选' }}</h4>
              <p v-for="(o, j) in q.options" :key="j">{{ String.fromCharCode(65 + Number(j)) }}. {{ o }}</p>
            </template>
          </details>
        </article>
        <p v-if="!activeMeeting.polls.length" class="empty">暂无投票记录</p>
      </section>
    </div>

    <section v-else class="panel">
      <div class="section-title row">
        <div>
          <h2>让每个疑问，都得到回应。</h2>
          <p>{{ unread(activeMeeting) }} 条新问题待回答；回复审核通过后公开展示。</p>
        </div>
      </div>
      <article v-for="q in activeMeeting.questions" :key="q.id" class="review-item">
        <div class="row">
          <div>
            <small>{{ q.name }} · {{ q.time }} · {{ activeMeeting.talks[q.talk]?.title }}</small>
            <h3 style="margin-top: 8px">{{ q.body }}</h3>
          </div>
          <span class="badge" :class="badgeClass(q.status)">{{ q.status }}</span>
        </div>
        <form v-if="q.status === '待回答'" @submit.prevent="submitAnswer(q.id)">
          <textarea v-model="q.answer" required placeholder="给参会者一个清晰、具体的回答…" style="margin-top: 18px"></textarea>
          <div class="actions" style="justify-content: flex-end; margin-top: 12px"><button class="primary" :disabled="isSubmittingAnswer">提交回答审核</button></div>
        </form>
        <template v-else>
          <p class="pre">{{ q.answer }}</p>
          <button v-if="q.status === '待审核'" :disabled="isWithdrawingInteraction" @click="withdrawInteraction('questions', q.id)">撤销审核</button>
          <small v-else>该回答已对参会者展示</small>
        </template>
      </article>
    </section>
  </div>

  <el-dialog v-model="checkDialog.open" title="签到入口与结果" width="min(740px, 94vw)">
    <template v-if="checkDialog.check && activeMeeting">
      <h3>{{ activeMeeting.talks[checkDialog.check.talk]?.title }}</h3>
      <p>{{ checkDialog.check.starts ? dayjs(checkDialog.check.starts).format("YYYY-MM-DD HH:mm") : "-" }} — {{ checkDialog.check.ends ? dayjs(checkDialog.check.ends).format("YYYY-MM-DD HH:mm") : "-" }}</p>
      <div class="row">
        <div>
          <VueQrcode :value="qrUrl" :options="{ width: 220 }" @ready="onQrReady" />
          <p><a :href="qrDownloadUrl" download="签到入口.png">下载签到入口码</a></p>
        </div>
        <div>
          <h1>{{ checkDialog.check.count || 0 }}<small> / {{ activeMeeting.capacity }} 人</small></h1>
          <p>各议程签到人数由工作人员核销后统计</p>
        </div>
      </div>
      <p class="hint">展商发布签到，参会者出示个人码，由工作人员核销。</p>
    </template>
  </el-dialog>
</template>