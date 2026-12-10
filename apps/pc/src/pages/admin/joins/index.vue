<script setup lang="ts">
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { ADMIN_QUERY_KEY } from "api/query-key";
import dayjs from "dayjs";
import { computed, onMounted, ref } from "vue";

import { adminService } from "../../../api";
import { REFRESH_INTERVAL } from "../../../constants/refresh-interval";
import { badgeClass, normalizeAdminData, state } from "../utils";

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
  onSuccess: async () => {
    await queryClient.invalidateQueries({ queryKey: [ADMIN_QUERY_KEY.DESK] });
    ElMessage.success("报名审核完成");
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
</script>

<template>
  <div class="heading">
    <div>
      <span class="eyebrow">HUIXIANG · MANAGEMENT</span>
      <h1>参会报名，有序处理。</h1>
      <p class="muted">审核用户的参会申请，通过或驳回后会发送消息通知。</p>
    </div>
  </div>
  <section class="panel">
    <div class="toolbar">
      <div class="tabs">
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
    <article v-for="j in joinRows" :key="j.id" class="item row">
      <div>
        <strong>{{ j.name }}</strong>
        <span class="badge" :class="badgeClass(state(j.status))">{{ state(j.status) }}</span>
        <p>{{ data.events.find((e) => e.id === j.event_id)?.title || "会议已移除" }}</p>
        <small>申请时间：{{ dayjs(j.created).format("YYYY/MM/DD HH:mm:ss") }}</small>
        <p v-if="j.reason" class="notice">{{ j.reason }}</p>
      </div>
      <div v-if="j.status === 'PENDING'" class="actions">
        <button class="reject" @click="joinReview(j.id, false)">驳回报名</button>
        <button class="accept" @click="joinReview(j.id, true)">通过报名</button>
      </div>
    </article>
    <div v-if="!joinRows.length" class="empty">
      <div class="symbol">◇</div>
      <h3>暂无符合条件的报名申请</h3>
    </div>
  </section>
</template>