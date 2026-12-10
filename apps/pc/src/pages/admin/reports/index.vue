<script setup lang="ts">
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { ADMIN_QUERY_KEY } from "api/query-key";
import dayjs from "dayjs";
import { computed, onMounted, ref } from "vue";

import { adminService } from "../../../api";
import { REFRESH_INTERVAL } from "../../../constants/refresh-interval";
import { badgeClass, normalizeAdminData, REPORT_LABELS as reportLabels } from "../utils";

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
    "这条评论及其所有回复将一并移除，作者会收到删除理由。",
    "删除评论",
    {
      inputType: "textarea",
      inputPlaceholder: "请输入删除理由",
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
</script>

<template>
  <div class="heading">
    <div>
      <span class="eyebrow">HUIXIANG · MANAGEMENT</span>
      <h1>评论举报</h1>
      <p class="muted">审核收到的举报，决定保留或删除评论。</p>
    </div>
  </div>
  <section class="panel">
    <div class="tabs">
      <button
        v-for="s in ['待审核', '已处理', '全部']"
        :key="s"
        :class="{ active: tab === s }"
        @click="tab = s"
      >
        {{ s }}
      </button>
    </div>
    <article v-for="report in reportRows" :key="report.id" class="item">
      <div class="row">
        <strong>{{ report.event_title }}</strong>
        <span class="badge" :class="badgeClass(reportLabels[report.status])">{{ reportLabels[report.status] }}</span>
      </div>
      <p class="muted">
        评论作者 {{ report.author }} · 举报人 {{ report.reporter }} · {{ dayjs(report.created).format("YYYY/MM/DD HH:mm:ss") }}
      </p>
      <h3>{{ report.body }}</h3>
      <p class="note">举报理由：{{ report.reason }}</p>
      <p v-if="report.resolution" class="notice">删除理由：{{ report.resolution }}</p>
      <div v-if="report.status === 'PENDING'" class="form-actions">
        <button @click="keepReportedComment(report.id)">保留评论</button>
        <button class="reject" @click="removeReportedComment(report.id)">删除评论</button>
      </div>
      <p v-else class="muted">处理时间 {{ report.reviewed_at ? dayjs(report.reviewed_at).format("YYYY/MM/DD HH:mm:ss") : "—" }}</p>
    </article>
    <p v-if="!reportRows.length" class="muted">暂无对应的举报记录。</p>
  </section>
</template>