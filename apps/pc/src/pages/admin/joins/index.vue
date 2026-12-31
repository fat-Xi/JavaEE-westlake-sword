<script setup lang="ts">
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { ADMIN_QUERY_KEY } from "api/query-key";
import dayjs from "dayjs";
import { computed, onMounted, ref } from "vue";
import { EmptyState } from "shared";

import { adminService } from "../../../api";
import { REFRESH_INTERVAL } from "../../../constants/refresh-interval";
import { useApprovalLabels, badgeClass, normalizeAdminData, state } from "../utils";
import styles from "./index.module.scss";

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

const tab = ref("待审核");

const { mutate: trackVisit } = useMutation({
  mutationFn: (page: string) => adminService.Visit({ page }),
  onError: () => {},
});
onMounted(() => {
  trackVisit("admin/joins");
});

const { mutate: joinReviewMutation } = useMutation({
  mutationFn: (vars: { id: number; pass: boolean; reason: string }) =>
    adminService.ReviewJoin(vars.id, { pass: vars.pass, reason: vars.reason }),
  onSuccess: async (_: void, vars: { id: number; pass: boolean; reason: string }) => {
    await queryClient.invalidateQueries({ queryKey: [ADMIN_QUERY_KEY.DESK] });
    ElMessage.success(vars.pass ? "审核通过" : "已驳回");
  },
  onError: (e: Error) => ElMessage.error(e.message),
});

async function joinReview(id: string | number, pass: boolean) {
  let reason = "";
  if (!pass) {
    try {
      reason = (await ElMessageBox.prompt("请输入驳回原因", "驳回")).value;
    } catch {
      return;
    }
  }
  if (!pass && !reason?.trim()) return;
  joinReviewMutation({ id: Number(id), pass, reason });
}

const joinRows = computed(() =>
  data.value.joins.filter((j) => tab.value === "全部" || state(j.status) === tab.value),
);
const approvalLabel = useApprovalLabels();
/** 报名所属会议名称；会议已不在列表中时返回空串，由模板隐藏该行。 */
const eventTitle = (id: number) =>
  data.value.events.find((e) => e.id === id)?.title ?? "";
</script>

<template>
  <div :class="styles.heading">
    <div>
      <span :class="styles.eyebrow">HUIXIANG · MANAGEMENT</span>
      <h1>参会报名，有序处理。</h1>
    </div>
  </div>
  <section :class="styles.panel">
    <div :class="styles.toolbar">
      <div :class="styles.tabs">
        <el-segmented v-model="tab" :options="['待审核', '已通过', '已驳回', '全部']" />
      </div>
    </div>
    <article v-for="j in joinRows" :key="j.id" :class="[styles.item, styles.row]">
      <div>
        <strong>{{ j.name }}</strong>
        <el-tag round :type="badgeClass(state(j.status))">{{ approvalLabel("join", j.id, state(j.status)) }}</el-tag>
        <p v-if="eventTitle(j.event_id)">{{ eventTitle(j.event_id) }}</p>
        <small v-if="j.created">申请时间：{{ dayjs(j.created).format("YYYY/MM/DD HH:mm:ss") }}</small>
        <el-alert v-if="j.reason" type="warning" :title="j.reason" />
      </div>
      <div v-if="j.status === 'PENDING'" :class="styles.actions">
        <el-button type="danger" plain @click="joinReview(j.id, false)">驳回报名</el-button>
        <el-button type="success" plain @click="joinReview(j.id, true)">通过报名</el-button>
      </div>
    </article>
    <EmptyState v-if="!joinRows.length" description="暂无符合条件的报名申请" />
  </section>
</template>