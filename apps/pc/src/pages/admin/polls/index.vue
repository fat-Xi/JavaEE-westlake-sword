<script setup lang="ts">
import { useMutation, useQueryClient } from "@tanstack/vue-query";
import { ADMIN_QUERY_KEY } from "api/query-key";
import { formatTimeRange } from "@/utils/datetime";
import { computed, ref } from "vue";
import { EmptyState, ErrorState } from "shared";

import { adminService } from "../../../api";
import { useAdminDesk } from "../use-admin-desk";
import { useApprovalLabels, badgeClass, REVIEW_LABELS, showRole } from "../utils";
import styles from "./index.module.scss";

const queryClient = useQueryClient();
const { data, isError, error, refetch } = useAdminDesk();

const meetingId = ref("");
const tab = ref("待审核");

const reviewChoices = computed(() => {
  const ids = new Set(
    data.value.items
      .filter((i) => i.kind === "polls")
      .map((i) => i.event),
  );
  return data.value.meetings.filter((m) => ids.has(m.id));
});

const reviewRows = computed(() =>
  data.value.items.filter(
    (i) =>
      i.kind === "polls" &&
      String(i.event) === meetingId.value &&
      (tab.value === "全部" || i.status === tab.value),
  ),
);

function onMeetingChange() {
  tab.value = "待审核";
}

const { mutateAsync: reviewAsync } = useMutation({
  mutationFn: (vars: { sourceId: number; pass: boolean; reason: string }) =>
    adminService.ReviewInteraction(vars.sourceId, { pass: vars.pass, reason: vars.reason }),
  onSuccess: async (_: void, vars: { sourceId: number; pass: boolean; reason: string }) => {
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
    await reviewAsync({ sourceId: item.sourceId, pass, reason });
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
const approvalLabel = useApprovalLabels();
</script>

<template>
  <div :class="styles.heading">
    <div>
      <span :class="styles.eyebrow">HUIXIANG · MANAGEMENT</span>
      <h1>{{ REVIEW_LABELS.polls }}</h1>
    </div>
  </div>
  <ErrorState v-if="isError" :error="error" @btn-click="refetch()" />
  <section v-else :class="styles.panel">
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
            :label="`${m.title} · ${data.items.filter((i) => i.event === m.id && i.kind === 'polls' && i.status === '待审核').length} 条待审核`"
          />
        </el-select>
        <div v-if="meetingId" :class="styles.tabs">
          <el-segmented v-model="tab" :options="['待审核', '已通过', '已驳回', '全部']" />
        </div>
      </div>

      <EmptyState v-if="!meetingId" description="尚未选择会议" />

      <template v-else>
        <div :class="styles.enter">
          <article v-for="i in reviewRows" :key="i.id" :class="styles.item">
            <div :class="styles.row">
              <div>
                <span v-if="i.author" :class="styles.avatar">{{ i.author.slice(0, 1) }}</span>
                <strong>{{ i.author }}</strong>
                <el-tag v-if="showRole(i.author, i.role)" round>{{ i.role }}</el-tag>
              </div>
              <el-tag round :type="badgeClass(i.status)">{{ approvalLabel("interaction", i.id, i.status) }}</el-tag>
            </div>
            <p v-if="data.talks.find((t) => t.id === i.talk)?.title" :class="styles.muted">
              议程：{{ data.talks.find((t) => t.id === i.talk)?.title }}
            </p>
            <p v-if="i.question && !i.questions?.length" :class="styles.note">投票题目：{{ i.question }}</p>
            <h3>{{ i.body }}</h3>

            <template v-if="i.questions?.length">
              <article v-for="(q, qi) in i.questions" :key="qi" :class="styles.note">
                <p>
                  {{ i.questions.length > 1 ? `${qi + 1}. ` : "" }}{{ q.title }}
                  <span :class="styles.muted">
                    · {{ q.type === "MULTI" ? "多选" : "单选" }} · 最少 {{ q.min ?? 1 }} 项、最多 {{ q.max ?? 1 }} 项
                  </span>
                </p>
                <div :class="styles.grid">
                  <div v-for="(o, n) in q.options" :key="n" :class="styles.feature">
                    {{ String.fromCharCode(65 + Number(n)) }} · {{ o }}
                  </div>
                </div>
              </article>
            </template>
            <div v-else-if="i.options" :class="styles.grid">
              <div v-for="(o, n) in i.options" :key="n" :class="styles.feature">
                {{ String.fromCharCode(65 + Number(n)) }} · {{ o }}
              </div>
            </div>
            <p v-if="i.starts || i.ends" :class="styles.muted">{{ formatTimeRange(i.starts, i.ends, true) }}</p>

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