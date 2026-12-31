<script setup lang="ts">
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { ADMIN_QUERY_KEY } from "api/query-key";
import dayjs from "dayjs";
import { computed, ref, watch } from "vue";
import { EmptyState } from "shared";

import { adminService } from "../../../api";
import { REFRESH_INTERVAL } from "../../../constants/refresh-interval";
import { useApprovalLabels, badgeClass, normalizeAdminData, REVIEW_LABELS } from "../utils";
import type { AdminItemView } from "../utils";
import styles from "./index.module.scss";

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
    ElMessage.success(vars.pass ? "审核通过" : "已驳回");
  },
  onError: (e: Error) => ElMessage.error(e.message),
});

async function reviewItem(id: string | number, pass: boolean, reason = ""): Promise<boolean> {
  const item = data.value.items.find((i) => i.id === id);
  if (!item) {
    ElMessage.error("申请已不存在");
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
      await ElMessageBox.prompt("请输入驳回原因", "驳回申请", {
        inputType: "textarea",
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
  onSuccess: async (
    _: void,
    vars: { sourceId: number; action: "featured" | "closed"; enabled: boolean },
  ) => {
    await queryClient.invalidateQueries({ queryKey: [ADMIN_QUERY_KEY.DESK] });
    ElMessage.success(
      vars.action === "featured"
        ? vars.enabled ? "已设为精选" : "已取消精选"
        : vars.enabled ? "已重新开放问题" : "已关闭问题",
    );
  },
  onError: (e: Error) => ElMessage.error(e.message),
});

function manageQuestion(id: string | number, action: "featured" | "closed") {
  const question = data.value.items.find((item) => item.id === id && item.source === "question");
  if (!question) return;
  manageQuestionMutation({ sourceId: question.sourceId, action, enabled: !question[action] });
}
const approvalLabel = useApprovalLabels();
</script>

<template>
  <div :class="styles.heading">
    <div>
      <span :class="styles.eyebrow">HUIXIANG · MANAGEMENT</span>
      <h1>{{ REVIEW_LABELS.qa }}</h1>
    </div>
  </div>
  <section :class="styles.panel">
    <template v-if="!reviewChoices.length">
      <EmptyState description="暂无需要审批的会议" />
    </template>
    <template v-else>
      <div :class="styles.toolbar">
        <el-select v-model="meetingId" :class="styles.selectMeeting" aria-label="选择会议" @change="onMeetingChange">
          <el-option value="" label="请选择会议" />
          <el-option
            v-for="m in reviewChoices"
            :key="m.id"
            :value="String(m.id)"
            :label="`${m.title} · ${data.items.filter((i) => i.event === m.id && i.kind === 'qa' && i.status === '待审核').length} 条待审核`"
          />
        </el-select>
        <div v-if="meetingId" :class="styles.tabs">
          <el-segmented v-model="tab" :options="['待审核', '已通过', '已驳回', '全部']" />
        </div>
      </div>

      <EmptyState v-if="!meetingId" description="尚未选择会议" />

      <template v-else>
        <div :class="styles.tabs">
          <el-segmented
            v-model="roleFilter"
            :options="[
              { label: '全部申请', value: '全部' },
              { label: '参会者提问', value: '参会者' },
              { label: '展商回答', value: '展商' },
            ]"
          />
        </div>
        <div v-if="roleFilter !== '展商'" :class="[styles.toolbar, styles.filterBar]">
          <el-form-item label="提问议程">
            <el-select v-model="qaTalkFilter" :class="styles.filterSelect">
              <el-option value="ALL" label="全部议程" />
              <el-option value="0" label="全会提问" />
              <el-option v-for="t in questionTalks" :key="t.id" :value="String(t.id)" :label="t.title" />
            </el-select>
          </el-form-item>
          <el-form-item label="处理状态">
            <el-select v-model="qaStateFilter" :class="styles.filterSelect">
              <el-option v-for="[v, l] in questionStates" :key="v" :value="v" :label="l" />
            </el-select>
          </el-form-item>
        </div>

        <div :class="styles.enter">
          <article v-for="i in reviewRows" :key="i.id" :class="styles.item">
            <div :class="styles.row">
              <div>
                <span v-if="i.author" :class="styles.avatar">{{ i.author.slice(0, 1) }}</span>
                <strong>{{ i.author }}</strong>
                <el-tag round>
                  {{ i.role }}{{ i.role === "展商" ? "回答" : "提问" }}
                </el-tag>
              </div>
              <el-tag round :type="badgeClass(i.status)">{{ approvalLabel("question", i.id, i.status) }}</el-tag>
            </div>
            <p v-if="data.talks.find((t) => t.id === i.talk)?.title" :class="styles.muted">
              议程：{{ data.talks.find((t) => t.id === i.talk)?.title }}
            </p>
            <p v-if="i.question" :class="styles.note">原问题：{{ i.question }}</p>
            <h3>{{ i.body }}</h3>

            <template v-if="i.source === 'question'">
              <p :class="styles.muted">{{ i.votes || 0 }} 人赞同</p>
              <template v-if="i.status === '已通过'">
                <p v-if="i.answer" :class="styles.note">主办方答复：{{ i.answer }}</p>
                <div :class="styles.formActions">
                  <el-button @click="manageQuestion(i.id, 'featured')">{{ i.featured ? "取消精选" : "设为精选" }}</el-button>
                  <el-button @click="manageQuestion(i.id, 'closed')">{{ i.closed ? "重新开放问题" : "关闭问题" }}</el-button>
                  <el-button type="danger" plain @click="rejectItem(i.id)">下架问题</el-button>
                </div>
              </template>
            </template>

            <template v-if="i.options">
              <div :class="styles.grid">
                <div v-for="(o, n) in i.options" :key="n" :class="styles.feature">
                  {{ String.fromCharCode(65 + Number(n)) }} · {{ o }}
                </div>
              </div>
              <p v-if="i.starts || i.ends" :class="styles.muted">{{ [i.starts ? dayjs(i.starts).format("YYYY/MM/DD HH:mm:ss") : "", i.ends ? dayjs(i.ends).format("YYYY/MM/DD HH:mm:ss") : ""].filter(Boolean).join(" — ") }}</p>
            </template>

            <el-alert
              v-if="i.reason"
              type="warning"
              :title="`${i.status === '已删除' ? '删除理由' : '驳回原因'}：${i.reason}`"
            />

            <div :class="styles.formActions">
              <template v-if="i.status === '待审核'">
                <el-button type="danger" plain @click="rejectItem(i.id)">驳回</el-button>
                <el-button type="success" plain @click="reviewItem(i.id, true)">通过并公开</el-button>
              </template>
            </div>
          </article>
          <EmptyState v-if="!reviewRows.length" description="当前没有匹配的申请" />
        </div>
      </template>
    </template>
  </section>
</template>