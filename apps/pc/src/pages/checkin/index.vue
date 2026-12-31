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
    throw new Error("这是会议入口二维码，请扫描参会者的个人签到码。");
  if (!/^[a-zA-Z0-9_-]{16,64}$/.test(value))
    throw new Error("未识别到签到码");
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
    token.value = ticketParser(text);
    submitScan(token.value);
  } catch (e) {
    result.value = null;
    error.value = e instanceof Error ? e.message : String(e);
  }
}
function scan() {
  submit(token.value);
}
function openScanner() {
  error.value = "";
  result.value = null;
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
    </div>
    <LoadingContainer :loading="sessionsPending" text="正在加载签到活动…">
      <ErrorState :error="sessionsError" @btn-click="refetchSessions()">
        <EmptyState
          v-if="!available.length"
          description="暂无可签到的议程"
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
                  :label="[row.meeting, row.title].filter(Boolean).join(' · ')"
                  :value="row.id"
                />
              </el-select>
            </el-form-item>
            <div v-if="current" :class="styles.schedule">
              <span :class="styles.tag">正在签到</span>
              <h3>{{ current.title }}</h3>
              <p v-if="current.meeting || current.room">{{ [current.meeting, current.room].filter(Boolean).join(" · ") }}</p>
              <p v-if="current.starts || current.ends">签到时间：{{ [current.starts ? dayjs(current.starts).format("YYYY-MM-DD HH:mm") : "", current.ends ? dayjs(current.ends).format("YYYY-MM-DD HH:mm") : ""].filter(Boolean).join(" — ") }}</p>
              <p v-if="current.talk_starts || current.talk_ends" :class="styles.muted">
                议程时间：{{ [current.talk_starts ? dayjs(current.talk_starts).format("YYYY-MM-DD HH:mm") : "", current.talk_ends ? dayjs(current.talk_ends).format("YYYY-MM-DD HH:mm") : ""].filter(Boolean).join(" — ") }}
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
          </section>
          <section :class="styles.panel">
            <h2>核验参会身份</h2>
            <el-alert v-if="error" type="error" :title="error" />
            <el-alert
              v-if="result"
              type="success"
              :title="[result.name, result.message].filter(Boolean).join(' · ')"
              :description="result.title ? `签到议程：${result.title}` : undefined"
            />
            <div :class="styles.actions">
              <el-button type="primary" :disabled="!canScan" @click="openScanner">
                扫码签到
              </el-button>
            </div>
            <el-form @submit.prevent>
              <el-form-item label="手动输入签到票据">
                <el-input
                  v-model="token"
                  required
                  maxlength="64"
                  placeholder="输入参会者的备用票据"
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
                        <td>{{ row.real_name }}</td>
                        <td>{{ row.checked ? dayjs(row.checked).format("YYYY-MM-DD HH:mm") : "" }}</td>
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
