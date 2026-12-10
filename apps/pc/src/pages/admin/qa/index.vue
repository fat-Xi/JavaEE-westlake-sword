<script setup lang="ts">
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { ADMIN_QUERY_KEY } from "api/query-key";
import dayjs from "dayjs";
import { computed, ref, watch } from "vue";

import { adminService } from "../../../api";
import { REFRESH_INTERVAL } from "../../../constants/refresh-interval";
import { badgeClass, normalizeAdminData, REVIEW_LABELS } from "../utils";
import type { AdminItemView } from "../utils";

const questionStates = [
  ["ALL", "全部处理状态"],
  ["ANSWERED", "已回答"],
  ["UNANSWERED", "待回答"],
  ["FEATURED", "精选"],
  ["CLOSED", "已关闭"],
] as const;

const queryClient = useQueryClient();
const { data: deskData } = useQuery({
  queryKey: [ADMIN_QUERY_KEY.DESK],
  queryFn: async () => {
    const [desk, analytics] = await Promise.all([adminService.Desk(), adminService.Analytics()]);
    return { desk, analytics };
  },
  staleTime: REFRESH_INTERVAL,
  refetchInterval: REFRESH_INTERVAL,
});
const data = computed(() => normalizeAdminData(deskData.value));

const meetingId = ref("");
const tab = ref("待审核");
const roleFilter = ref("全部");
const qaTalkFilter = ref("ALL");
const qaStateFilter = ref("ALL");

const reviewChoices = computed(() => {
  const ids = new Set(
    data.value.items
      .filter((i) => i.kind === "qa")
      .map((i) => i.event),
  );
  return data.value.meetings.filter((m) => ids.has(m.id));
});

const questionTalks = computed(() =>
  data.value.talks.filter((talk) => String(talk.event) === meetingId.value),
);

function matchesQuestionFilter(item: AdminItemView) {
  if (item.source !== "question")
    return qaTalkFilter.value === "ALL" && qaStateFilter.value === "ALL";
  if (qaTalkFilter.value !== "ALL" && String(item.talk || 0) !== qaTalkFilter.value)
    return false;
  if (qaStateFilter.value === "ALL") return true;
  return (
    item.status === "已通过" &&
    ((qaStateFilter.value === "ANSWERED" && !!item.answer) ||
      (qaStateFilter.value === "UNANSWERED" && !item.answer && !item.closed) ||
      (qaStateFilter.value === "FEATURED" && item.featured) ||
      (qaStateFilter.value === "CLOSED" && item.closed))
  );
}

const reviewRows = computed(() =>
  data.value.items.filter(
    (i) =>
      i.kind === "qa" &&
      String(i.event) === meetingId.value &&
      (tab.value === "全部" || i.status === tab.value) &&
      ((roleFilter.value === "全部" || i.role === roleFilter.value) &&
        (roleFilter.value === "展商" || matchesQuestionFilter(i))),
  ),
);

function onMeetingChange() {
  tab.value = "待审核";
}

// 数据刷新后清理失效的筛选状态，避免指向不存在的会议/议程。
watch(data, () => {
  if (!reviewChoices.value.some((m) => String(m.id) === meetingId.value)) meetingId.value = "";
  if (
    qaTalkFilter.value !== "ALL" &&
    qaTalkFilter.value !== "0" &&
    !data.value.talks.some(
      (talk) => String(talk.id) === qaTalkFilter.value && String(talk.event) === meetingId.value,
    )
  )
    qaTalkFilter.value = "ALL";
});

const { mutateAsync: reviewAsync } = useMutation({
  mutationFn: (vars: { item: AdminItemView; pass: boolean; reason: string }) => {
    if (vars.item.source === "interaction")
      return adminService.ReviewInteraction(vars.item.sourceId, { pass: vars.pass, reason: vars.reason });
    if (vars.item.source === "question")
      return adminService.ReviewQuestion(vars.item.sourceId, { pass: vars.pass, reason: vars.reason });
    return adminService.ReviewPost(vars.item.sourceId, { pass: vars.pass, reason: vars.reason });
  },
  onSuccess: async (_: void, vars: { item: AdminItemView; pass: boolean; reason: string }) => {
    await queryClient.invalidateQueries({ queryKey: [ADMIN_QUERY_KEY.DESK] });
    ElMessage.success(vars.pass ? "审核通过，已发送通知" : "已驳回并通知申请人");
  },
  onError: (e: Error) => ElMessage.error(e.message),
});

async function reviewItem(id: string | number, pass: boolean, reason = ""): Promise<boolean> {
  const item = data.value.items.find((i) => i.id === id);
  if (!item) {
    ElMessage.error("申请已改变，请刷新");
    return false;
  }
  try {
    await reviewAsync({ item, pass, reason });
    return true;
  } catch {
    return false;
  }
}

async function rejectItem(id: string | number): Promise<boolean> {
  let value: string;
  try {
    value = (
      await ElMessageBox.prompt("原因将发送给申请人。", "驳回申请", {
        inputType: "textarea",
        inputPlaceholder: "请输入驳回原因",
        inputValidator: (v: string) => {
          if (!v.trim()) return "请填写驳回原因";
          if (v.length > 200) return "最多200字";
          return true;
        },
        confirmButtonText: "确认驳回",
        cancelButtonText: "取消",
      })
    ).value;
  } catch {
    return false;
  }
  return await reviewItem(id, false, value.trim());
}

const { mutate: manageQuestionMutation } = useMutation({
  mutationFn: (vars: { sourceId: number; action: "featured" | "closed"; enabled: boolean }) =>
    adminService.UpdateQuestionState(vars.sourceId, { [vars.action]: vars.enabled }),
  onSuccess: async () => {
    await queryClient.invalidateQueries({ queryKey: [ADMIN_QUERY_KEY.DESK] });
    ElMessage.success("提问状态已更新");
  },
  onError: (e: Error) => ElMessage.error(e.message),
});

function manageQuestion(id: string | number, action: "featured" | "closed") {
  const question = data.value.items.find((item) => item.id === id && item.source === "question");
  if (!question) return;
  manageQuestionMutation({ sourceId: question.sourceId, action, enabled: !question[action] });
}
</script>

<template>
  <div class="heading">
    <div>
      <span class="eyebrow">HUIXIANG · MANAGEMENT</span>
      <h1>{{ REVIEW_LABELS.qa[0] }}</h1>
      <p class="muted">{{ REVIEW_LABELS.qa[1] }}</p>
    </div>
  </div>
  <section class="panel">
    <template v-if="!reviewChoices.length">
      <div class="empty">
        <div class="symbol">◇</div>
        <h3>暂无需要审批的会议</h3>
        <p>新的申请将在对应会议下展示。</p>
      </div>
    </template>
    <template v-else>
      <div class="toolbar">
        <select v-model="meetingId" class="select-meeting" aria-label="选择会议" @change="onMeetingChange">
          <option value="">请选择会议</option>
          <option v-for="m in reviewChoices" :key="m.id" :value="String(m.id)">
            {{ m.title }} · {{ data.items.filter((i) => i.event === m.id && i.kind === "qa" && i.status === "待审核").length }} 条待审核
          </option>
        </select>
        <div v-if="meetingId" class="tabs">
          <button
            v-for="s in ['待审核', '已通过', '已驳回', '全部']"
            :key="s"
            :class="{ active: tab === s }"
            @click="tab = s"
          >
            {{ s }}
          </button>
        </div>
      </div>

      <div v-if="!meetingId" class="empty">
        <div class="symbol">◇</div>
        <h3>请先选择需要审核的会议</h3>
      </div>

      <template v-else>
        <div class="tabs">
          <button
            v-for="r in ['全部', '参会者', '展商']"
            :key="r"
            :class="{ active: roleFilter === r }"
            @click="roleFilter = r"
          >
            {{ r === "参会者" ? "参会者提问" : r === "展商" ? "展商回答" : "全部申请" }}
          </button>
        </div>
        <div v-if="roleFilter !== '展商'" class="toolbar">
          <label>
            提问议程
            <select v-model="qaTalkFilter">
              <option value="ALL">全部议程</option>
              <option value="0">全会提问</option>
              <option v-for="t in questionTalks" :key="t.id" :value="String(t.id)">{{ t.title }}</option>
            </select>
          </label>
          <label>
            处理状态
            <select v-model="qaStateFilter">
              <option v-for="[v, l] in questionStates" :key="v" :value="v">{{ l }}</option>
            </select>
          </label>
        </div>

        <div class="enter">
          <article v-for="i in reviewRows" :key="i.id" class="item">
            <div class="row">
              <div>
                <span class="avatar">{{ (i.author || "?").slice(0, 1) }}</span>
                <strong>{{ i.author }}</strong>
                <span class="badge">
                  {{ i.role }}{{ i.role === "展商" ? "回答" : "提问" }}
                </span>
              </div>
              <span class="badge" :class="badgeClass(i.status)">{{ i.status }}</span>
            </div>
            <p v-if="i.talk" class="muted">
              议程：{{ data.talks.find((t) => t.id === i.talk)?.title }}
            </p>
            <p v-if="i.question" class="note">原问题：{{ i.question }}</p>
            <h3>{{ i.body }}</h3>

            <template v-if="i.source === 'question'">
              <p class="muted">
                {{ i.votes || 0 }} 人赞同{{ i.featured ? " · 精选" : "" }}{{ i.closed ? " · 已关闭" : "" }}
              </p>
              <template v-if="i.status === '已通过'">
                <p v-if="i.answer" class="note">主办方答复：{{ i.answer }}</p>
                <div class="form-actions">
                  <button @click="manageQuestion(i.id, 'featured')">{{ i.featured ? "取消精选" : "设为精选" }}</button>
                  <button @click="manageQuestion(i.id, 'closed')">{{ i.closed ? "重新开放问题" : "关闭问题" }}</button>
                  <button class="reject" @click="rejectItem(i.id)">下架问题</button>
                </div>
              </template>
            </template>

            <template v-if="i.options">
              <div class="grid">
                <div v-for="(o, n) in i.options" :key="n" class="feature">
                  {{ String.fromCharCode(65 + Number(n)) }} · {{ o }}
                </div>
              </div>
              <p class="muted">{{ dayjs(i.starts).format("YYYY/MM/DD HH:mm:ss") }} — {{ dayjs(i.ends).format("YYYY/MM/DD HH:mm:ss") }}</p>
            </template>

            <p v-if="i.reason" class="notice">
              {{ i.status === "已删除" ? "删除理由" : "驳回原因" }}：{{ i.reason }}
            </p>

            <div class="form-actions">
              <template v-if="i.status === '待审核'">
                <button class="reject" @click="rejectItem(i.id)">驳回</button>
                <button class="accept" @click="reviewItem(i.id, true)">通过并公开</button>
              </template>
            </div>
          </article>
          <div v-if="!reviewRows.length" class="empty">
            <div class="symbol">◇</div>
            <h3>当前没有匹配的申请</h3>
          </div>
        </div>
      </template>
    </template>
  </section>
</template>