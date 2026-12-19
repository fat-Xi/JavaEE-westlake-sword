<script setup lang="ts">
// 个人票据证明参会身份；工作人员选择的场次决定签到记在哪个议程。
import { computed, ref, watch } from "vue";
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { EVENT_QUERY_KEY } from "api/query-key";
import dayjs from "dayjs";
import { eventService } from "../../api";
import type { event as EventApi } from "api/types";
import { REFRESH_INTERVAL } from "../../constants/refresh-interval";
import { EmptyState, ErrorState, LoadingContainer, type QrCodeParser } from "shared";
import QrScanPopup from "../../components/qr-scan-popup/index.vue";
import styles from "./index.module.scss";
const queryClient = useQueryClient();
const token = ref("");
const sessionId = ref(0);
const error = ref("");
const result = ref<(EventApi.ScanResult & { title?: string }) | null>(null);
// 签到场次列表按固定间隔轮询，自动发现新发布或已关闭的场次。
const {
  data: sessionsData,
  isPending: sessionsPending,
  error: sessionsError,
  refetch: refetchSessions,
} = useQuery({
  queryKey: [EVENT_QUERY_KEY.CHECKIN_SESSIONS] as const,
  queryFn: async () => {
    const events = await eventService.Events();
    const all = await Promise.all(
      events
        .filter((e) => e.status === "OPEN")
        .map(async (e) =>
          (await eventService.Attendance(e.id)).map((row) => ({
            ...row,
            meeting: e.title,
          })),
        ),
    );
    return all.flat();
  },
  staleTime: REFRESH_INTERVAL,
  refetchInterval: REFRESH_INTERVAL,
});
const sessions = computed(() => sessionsData.value ?? []);
const available = computed(() => {
  const now = Date.now();
  return sessions.value.filter(
    (row) =>
      row.enabled &&
      new Date(row.starts).getTime() <= now &&
      now < new Date(row.ends).getTime(),
  );
});
const current = computed(() =>
  sessions.value.find((row) => row.id === sessionId.value),
);
const canScan = computed(() => {
  const now = Date.now();
  return (
    current.value &&
    current.value.enabled &&
    new Date(current.value.starts).getTime() <= now &&
    now < new Date(current.value.ends).getTime()
  );
});
// 选中场次的签到记录按固定间隔轮询，sessionId 变化自动重拉。
const {
  data: resultsData,
  isLoading: resultsLoading,
  error: resultsError,
  refetch: refetchResults,
} = useQuery({
  queryKey: [EVENT_QUERY_KEY.CHECKIN_RESULTS, sessionId] as const,
  queryFn: () => eventService.AttendanceResults(sessionId.value),
  enabled: () => !!sessionId.value,
  staleTime: REFRESH_INTERVAL,
  refetchInterval: REFRESH_INTERVAL,
});
const rows = computed(() => resultsData.value?.rows ?? []);
const eligible = computed(() => resultsData.value?.eligible ?? 0);

/** 扫码弹层是否可见 */
const isScanPopupOpen = ref(false);

/** 扫码成功 */
const handleScanPopupSuccess = (data: unknown) => {
  if (typeof data !== "string") return;
  submit(data);
};

function change() {
  token.value = "";
  result.value = null;
  error.value = "";
}

/** 个人签到码解析器 */
const ticketParser: QrCodeParser<string> = (rawText) => {
  const value = rawText.trim();
  if (/^https?:\/\//i.test(value))
    throw new Error(
      "这是会议入口二维码，不是参会者个人签到码。请让参会者打开会议 → 签到服务 → 出示个人签到码。",
    );
  if (!/^[a-zA-Z0-9_-]{16,64}$/.test(value))
    throw new Error(
      "未识别到个人票据，请选择参会者签到码，不要扫描其他二维码。",
    );
  return value;
};
const { mutate: submitScan, isPending: isSubmittingScan } = useMutation({
  mutationFn: (ticketValue: string) =>
    eventService.Scan({
      sessionId: sessionId.value,
      token: ticketValue,
    }),
  onSuccess: async (data) => {
    result.value = { ...data, title: current.value?.title };
    ElMessage.success(data.message || "签到成功");
    await queryClient.invalidateQueries({
      queryKey: [EVENT_QUERY_KEY.CHECKIN_RESULTS, sessionId.value],
    });
    token.value = "";
  },
  onError: (e: Error) => {
    result.value = null;
    error.value = e.message;
    ElMessage.error(e.message);
  },
});
function submit(text: string) {
  error.value = "";
  result.value = null;
  try {
    if (!canScan.value)
      throw new Error("当前场次未开放签到，请核对下方时间或联系管理员。");
    token.value = ticketParser(text);
    submitScan(token.value);
  } catch (e) {
    result.value = null;
    error.value = e instanceof Error ? e.message : String(e);
    ElMessage.error(error.value);
  }
}
function scan() {
  submit(token.value);
}
function openScanner() {
  error.value = "";
  result.value = null;
  if (!canScan.value) {
    error.value = "请先选择正在签到的场次";
    ElMessage.warning(error.value);
    return;
  }
  isScanPopupOpen.value = true;
}
async function refresh() {
  await queryClient.invalidateQueries({ queryKey: [EVENT_QUERY_KEY.CHECKIN_SESSIONS] });
}
async function refreshResults() {
  await queryClient.invalidateQueries({
    queryKey: [EVENT_QUERY_KEY.CHECKIN_RESULTS, sessionId.value],
  });
}
watch(
  available,
  (list) => {
    if (list.some((row) => row.id === sessionId.value)) return;
    sessionId.value = list[0]?.id || 0;
    result.value = null;
    token.value = "";
  },
  { immediate: true },
);
</script>
<template>
  <div :class="styles.page">
    <div :class="styles.heading">
      <span :class="styles.eyebrow">HUIXIANG · CHECK IN</span>
      <h1>让每一次到场，都有记录。</h1>
      <p :class="styles.muted">选择正在开放签到的议程，核验参会者个人签到码。</p>
    </div>
    <LoadingContainer :loading="sessionsPending" text="正在加载签到活动…">
      <ErrorState :error="sessionsError" @btn-click="refetchSessions()">
        <EmptyState
          v-if="!available.length"
          description="暂无可签到的议程"
          detail="目前没有开放中的签到活动，新的签到活动发布后会自动显示"
        >
          <template #extra>
            <el-button @click="refresh">刷新活动</el-button>
          </template>
        </EmptyState>
        <template v-else>
          <section :class="styles.panel">
            <div :class="styles.row">
              <h2>选择签到议程</h2>
              <el-button @click="refresh">
                刷新活动
              </el-button>
            </div>
            <el-form-item label="需要签到的议程">
              <el-select
                v-model="sessionId"
                @change="change"
              >
                <el-option
                  v-for="row in available"
                  :key="row.id"
                  :label="`${row.meeting} · ${row.title}`"
                  :value="row.id"
                />
              </el-select>
            </el-form-item>
            <div v-if="current" :class="styles.schedule">
              <span :class="styles.tag">正在签到</span>
              <h3>{{ current.title }}</h3>
              <p>{{ current.meeting }} · {{ current.room }}</p>
              <p>签到时间：{{ current.starts ? dayjs(current.starts).format("YYYY-MM-DD HH:mm") : "-" }} — {{ current.ends ? dayjs(current.ends).format("YYYY-MM-DD HH:mm") : "-" }}</p>
              <p :class="styles.muted">
                议程时间：{{ current.talk_starts ? dayjs(current.talk_starts).format("YYYY-MM-DD HH:mm") : "-" }} —
                {{ current.talk_ends ? dayjs(current.talk_ends).format("YYYY-MM-DD HH:mm") : "-" }}
              </p>
            </div>
            <div :class="styles.metrics">
              <div>
                <span>已签到人数</span><strong>{{ rows.length }}</strong>
              </div>
              <div>
                <span>可参会人数</span><strong>{{ eligible }}</strong>
              </div>
              <div>
                <span>未签到人数</span
                ><strong>{{ Math.max(0, eligible - rows.length) }}</strong>
              </div>
            </div>
            <p :class="styles.muted">
              可参会人数按本会议身份和报名均已通过的参会者统计，签到只计入当前议程。
            </p>
          </section>
          <section :class="styles.panel">
            <h2>核验参会身份</h2>
            <p :class="styles.muted">
              请扫描参会者个人签到码，会议入口二维码不能用于核销。
            </p>
            <el-alert v-if="error" type="error" :title="error" />
            <el-alert
              v-if="result"
              type="success"
              :title="`${result.name} · ${result.message}`"
              :description="result.title ? `签到议程：${result.title}` : undefined"
            />
            <div :class="styles.actions">
              <el-button type="primary" :disabled="!canScan" @click="openScanner">
                扫码签到
              </el-button>
            </div>
            <p :class="styles.muted">支持摄像头扫码、拍照识别与上传签到码图片。</p>
            <el-form @submit.prevent>
              <el-form-item label="手动输入签到票据">
                <el-input
                  v-model="token"
                  required
                  maxlength="64"
                  placeholder="输入参会者个人签到码下方的备用票据"
                />
              </el-form-item>
              <el-button
                type="primary"
                :disabled="isSubmittingScan || !canScan"
                @click="scan"
              >
                核验并签到
              </el-button>
            </el-form>
          </section>
          <section :class="styles.panel">
            <div :class="styles.row">
              <h2>签到记录 · {{ rows.length }} 人</h2>
              <el-button @click="refreshResults">
                刷新记录
              </el-button>
            </div>
            <div :class="styles.tableWrap">
              <LoadingContainer :loading="resultsLoading" text="正在加载签到记录…">
                <ErrorState :error="resultsError" @btn-click="refetchResults()">
                  <table v-if="rows.length">
                    <thead>
                      <tr>
                        <th>参会者</th>
                        <th>姓名</th>
                        <th>签到时间</th>
                        <th>核销人员</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr v-for="row in rows" :key="row.name">
                        <td>{{ row.nick }}</td>
                        <td>{{ row.real_name || "未填写" }}</td>
                        <td>{{ row.checked ? dayjs(row.checked).format("YYYY-MM-DD HH:mm") : "-" }}</td>
                        <td>{{ row.staff }}</td>
                      </tr>
                    </tbody>
                  </table>
                  <EmptyState v-else description="当前议程暂无签到记录" />
                </ErrorState>
              </LoadingContainer>
            </div>
          </section>
        </template>
      </ErrorState>
    </LoadingContainer>
    <QrScanPopup
      v-model:show="isScanPopupOpen"
      :parser="ticketParser"
      :loading="isSubmittingScan"
      capture
      @success="handleScanPopupSuccess"
    />
  </div>
</template>