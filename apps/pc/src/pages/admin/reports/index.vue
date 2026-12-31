<script setup lang="ts">
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { ADMIN_QUERY_KEY } from "api/query-key";
import dayjs from "dayjs";
import { computed, onMounted, ref } from "vue";

import { adminService } from "../../../api";
import { REFRESH_INTERVAL } from "../../../constants/refresh-interval";
import { useApprovalLabels, badgeClass, normalizeAdminData, REPORT_LABELS as reportLabels } from "../utils";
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
  trackVisit("admin/reports");
});

const { mutate: keepCommentMutation } = useMutation({
  mutationFn: (id: number) => adminService.ResolveCommentReport(id, { remove: false }),
  onSuccess: async () => {
    await queryClient.invalidateQueries({ queryKey: [ADMIN_QUERY_KEY.DESK] });
    ElMessage.success("举报已处理，评论已保留");
  },
  onError: (e: Error) => ElMessage.error(e.message),
});

function keepReportedComment(id: string | number) {
  keepCommentMutation(Number(id));
}

const { mutate: removeCommentMutation } = useMutation({
  mutationFn: (vars: { reportId: number; reason: string }) =>
    adminService.ResolveCommentReport(vars.reportId, { remove: true, reason: vars.reason }),
  onSuccess: async () => {
    await queryClient.invalidateQueries({ queryKey: [ADMIN_QUERY_KEY.DESK] });
    ElMessage.success("评论及其回复已删除");
  },
  onError: (e: Error) => ElMessage.error(e.message),
});

function removeReportedComment(reportId: string | number) {
  ElMessageBox.prompt(
    "请输入删除理由",
    "删除评论",
    {
      inputType: "textarea",
      inputValidator: (v: string) => {
        if (!v.trim()) return "请填写删除理由";
        if (v.length > 200) return "最多200字";
        return true;
      },
      confirmButtonText: "确认删除",
      cancelButtonText: "取消",
    },
  )
    .then(({ value }) => removeCommentMutation({ reportId: Number(reportId), reason: value.trim() }))
    .catch(() => {});
}

const reportRows = computed(() =>
  data.value.commentReports.filter(
    (report) =>
      tab.value === "全部" || (tab.value === "待审核") === (report.status === "PENDING"),
  ),
);
const approvalLabel = useApprovalLabels();
</script>

<template>
  <div :class="styles.heading">
    <div>
      <span :class="styles.eyebrow">HUIXIANG · MANAGEMENT</span>
      <h1>评论举报</h1>
    </div>
  </div>
  <section :class="styles.panel">
    <div :class="styles.tabs">
      <el-segmented v-model="tab" :options="['待审核', '已处理', '全部']" />
    </div>
    <article v-for="report in reportRows" :key="report.id" :class="styles.item">
      <div :class="styles.row">
        <strong>{{ report.event_title }}</strong>
        <el-tag round :type="badgeClass(reportLabels[report.status])">{{ approvalLabel("comment-report", report.id, reportLabels[report.status]) }}</el-tag>
      </div>
      <p v-if="report.author || report.reporter || report.created" :class="styles.muted">
        {{ [report.author ? "评论作者 " + report.author : "", report.reporter ? "举报人 " + report.reporter : "", report.created ? dayjs(report.created).format("YYYY/MM/DD HH:mm:ss") : ""].filter(Boolean).join(" · ") }}
      </p>
      <h3>{{ report.body }}</h3>
      <p v-if="report.reason" :class="styles.note">举报理由：{{ report.reason }}</p>
      <el-alert
        v-if="report.resolution"
        type="warning"
        :title="`删除理由：${report.resolution}`"
      />
      <div v-if="report.status === 'PENDING'" :class="styles.formActions">
        <el-button @click="keepReportedComment(report.id)">保留评论</el-button>
        <el-button type="danger" plain @click="removeReportedComment(report.id)">删除评论</el-button>
      </div>
      <p v-else-if="report.reviewed_at" :class="styles.muted">处理时间 {{ dayjs(report.reviewed_at).format("YYYY/MM/DD HH:mm:ss") }}</p>
    </article>
    <p v-if="!reportRows.length" :class="styles.muted">暂无对应的举报记录。</p>
  </section>
</template>