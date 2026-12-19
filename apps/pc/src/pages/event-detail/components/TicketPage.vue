<script setup lang="ts">
import { ref, computed, watch } from "vue";
import VueQrcode from "@chenfengyuan/vue-qrcode";
import { useMutation, useQuery } from "@tanstack/vue-query";
import { EVENT_QUERY_KEY } from "api/query-key";
import dayjs from "dayjs";
import { eventService } from "../../../api";
import { REFRESH_INTERVAL } from "../../../constants/refresh-interval";
import type { event as Event } from "api/types";
import { EmptyState, ErrorState, LoadingContainer } from "shared";
import styles from "./TicketPage.module.scss";
const props = defineProps({ meetingId: Number });
// 报名列表首拉（不轮询），供会议下拉选择。
const { data: joinsData, isLoading: joinsLoading, error: joinsError, refetch: refetchJoins } = useQuery({
  queryKey: [EVENT_QUERY_KEY.MY_JOINS] as const,
  queryFn: async () =>
    (await eventService.Joins()).filter((j) => j.status === "APPROVED"),
  staleTime: Infinity,
});
const events = computed<Event.JoinRow[]>(() => joinsData.value ?? []);
const eventId = ref(0);
const legacyChecked = computed(() => {
  const e = events.value.find((item) => item.event_id === eventId.value);
  const t = e?.legacy_checked;
  return t ? dayjs(t).format("YYYY-MM-DD HH:mm") : null;
});
const qr = ref("");
const qrDownloadUrl = ref("");
const token = ref("");
// 选中会议的签到议程：15s 轮询，eventId 变化自动重拉。
const { data: attendanceData, isLoading: attLoading, error: attError, refetch: refetchAtt } = useQuery({
  queryKey: [EVENT_QUERY_KEY.ATTENDANCE, eventId] as const,
  queryFn: () => eventService.Attendance(eventId.value),
  enabled: () => !!eventId.value,
  staleTime: REFRESH_INTERVAL,
  refetchInterval: REFRESH_INTERVAL,
});
const rows = computed<Event.AttendanceRow[]>(() => attendanceData.value ?? []);
// 报名列表就绪后确定默认会议。
watch(
  events,
  (list) => {
    if (eventId.value || !list.length) return;
    const shared = Number(new URLSearchParams(location.search).get("event"));
    eventId.value =
      props.meetingId ||
      (list.some((j) => j.event_id === shared)
        ? shared
        : list[0]?.event_id || 0);
  },
  { immediate: true },
);
// 切换会议清空旧凭证，避免残留上一个会议的二维码。
watch(eventId, () => {
  qr.value = "";
  token.value = "";
});
// 首次拉取到议程后，若存在可签到议程则自动出示签到码。
let autoTicket = false;
watch(
  attendanceData,
  (list) => {
    if (autoTicket || list === undefined) return;
    autoTicket = true;
    if (
      list.some(
        (r) =>
          !r.checked &&
          r.enabled &&
          new Date(r.starts) <= new Date() &&
          new Date(r.ends) > new Date(),
      )
    )
      ticket();
  },
  { immediate: true },
);
const { mutate: fetchTicket, isPending: isTicketPending } = useMutation({
  mutationFn: () => eventService.Ticket(eventId.value),
  onSuccess: (t) => {
    token.value = t.token;
    qr.value = t.token;
  },
  onError: (e: Error) => ElMessage.error(e.message),
});
function ticket() {
  fetchTicket();
}
function onQrReady(canvas: HTMLCanvasElement) {
  qrDownloadUrl.value = canvas.toDataURL();
}
</script>
<template>
  <section :class="styles.ticketPanel">
    <h1>参会签到</h1>
    <p>
      报名通过后，按管理员发布的议程时间出示个人签到码。工作人员核销后，页面会显示已签到。
    </p>
      <LoadingContainer :loading="joinsLoading" text="正在加载报名信息…">
      <ErrorState :error="joinsError" @btn-click="refetchJoins()">
      <el-form-item v-if="events.length && !meetingId" label="已通过报名的会议">
      <el-select v-model="eventId">
        <el-option
          v-for="e in events"
          :key="e.event_id"
          :label="e.title"
          :value="e.event_id"
        />
      </el-select>
    </el-form-item>
    <EmptyState
      v-if="!events.length"
      description="暂无审核通过的报名，暂不能使用签到服务"
    />
    <el-alert
      v-if="legacyChecked"
      type="success"
      :title="`历史会议已签到 · ${legacyChecked}。这是旧版会议签到，不代表各议程已签到。`"
    />
      </ErrorState>
      </LoadingContainer>
      <LoadingContainer :loading="attLoading" text="正在加载签到议程…">
      <ErrorState :error="attError" @btn-click="refetchAtt()">
      <div v-for="row in rows" :key="row.id" :class="styles.ticketSection">
      <h2>{{ row.title }}</h2>
      <p>{{ row.starts ? dayjs(row.starts).format("YYYY-MM-DD HH:mm") : "-" }} 至 {{ row.ends ? dayjs(row.ends).format("YYYY-MM-DD HH:mm") : "-" }}</p>
      <el-alert
        v-if="row.checked"
        type="success"
        :title="`已签到 · ${row.checked ? dayjs(row.checked).format('YYYY-MM-DD HH:mm') : '-'}`"
      />
      <template v-else
        ><p>
          {{
            !row.enabled
              ? "签到已关闭"
              : new Date(row.starts) > new Date()
                ? "签到未开始"
                : new Date(row.ends) <= new Date()
                  ? "签到已结束"
                  : "签到进行中"
          }}
        </p>
        <el-button
          v-if="
            row.enabled &&
            new Date(row.starts) <= new Date() &&
            new Date(row.ends) > new Date()
          "
          type="primary"
          :disabled="isTicketPending"
          @click="ticket"
        >
          出示个人签到码
        </el-button></template
      >
    </div>
    <EmptyState
      v-if="eventId && !rows.length"
      description="管理员尚未发布该会议的签到活动"
    />
    <div v-if="qr" :class="styles.ticketSection">
      <VueQrcode
        :value="qr"
        :options="{ width: 220, margin: 4, errorCorrectionLevel: 'H' }"
        :class="styles.ticketQr"
        @ready="onQrReady"
      />
      <p>
        这是个人身份凭证，工作人员选择对应议程后核销。请勿与管理员的签到入口二维码混淆。
      </p>
      <a :href="qrDownloadUrl" download="个人签到码.png">下载个人签到码图片</a>
      <el-collapse :class="styles.ticketBackup">
        <el-collapse-item title="备用票据" name="token">
          <code>{{ token }}</code>
        </el-collapse-item>
      </el-collapse>
    </div>
      </ErrorState>
      </LoadingContainer>
  </section>
</template>