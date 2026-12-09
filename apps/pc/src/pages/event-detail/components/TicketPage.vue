<script setup lang="ts">
import { ref, computed, watch } from "vue";
import QRCode from "qrcode";
import { useMutation, useQuery } from "@tanstack/vue-query";
import { EVENT_QUERY_KEY } from "api/query-key";
import dayjs from "dayjs";
import { eventService } from "../../../api";
import { REFRESH_INTERVAL } from "../../../constants/refresh-interval";
const props = defineProps({ meetingId: Number });
// 报名列表首拉（不轮询），供会议下拉选择。
const { data: joinsData } = useQuery({
  queryKey: [EVENT_QUERY_KEY.MY_JOINS] as const,
  queryFn: async () =>
    (await eventService.Joins()).filter((j: any) => j.status === "APPROVED"),
  staleTime: Infinity,
});
const events = computed<any[]>(() => joinsData.value ?? []);
const eventId = ref(0);
const qr = ref("");
const token = ref("");
// 选中会议的签到议程：15s 轮询，eventId 变化自动重拉。
const { data: attendanceData } = useQuery({
  queryKey: [EVENT_QUERY_KEY.ATTENDANCE, eventId] as const,
  queryFn: () => eventService.Attendance(eventId.value),
  enabled: () => !!eventId.value,
  staleTime: REFRESH_INTERVAL,
  refetchInterval: REFRESH_INTERVAL,
});
const rows = computed<any[]>(() => attendanceData.value ?? []);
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
        (r: any) =>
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
  onSuccess: async (t: any) => {
    token.value = t.token;
    qr.value = await (QRCode as any).toDataURL(t.token, {
      width: 480,
      margin: 4,
      errorCorrectionLevel: "H",
    });
  },
  onError: (e: any) => ElMessage.error(e.message),
});
function ticket() {
  fetchTicket();
}
</script>
<template>
  <section class="panel">
    <h1>参会签到</h1>
    <p>
      报名通过后，按管理员发布的议程时间出示个人签到码。工作人员核销后，页面会显示已签到。
    </p>
    <label v-if="events.length && !meetingId"
      >已通过报名的会议<select v-model="eventId">
        <option v-for="e in events" :key="e.event_id" :value="e.event_id">
          {{ e.title }}
        </option>
      </select></label
    >
    <p v-if="!events.length" class="empty">
      暂无审核通过的报名，暂不能使用签到服务。
    </p>
    <p
      v-if="events.find((e) => e.event_id === eventId)?.legacy_checked"
      class="status-ok"
    >
      ✓ 历史会议已签到 ·
      {{
        events.find((e) => e.event_id === eventId).legacy_checked ? dayjs(events.find((e) => e.event_id === eventId).legacy_checked).format("YYYY-MM-DD HH:mm") : "-"
      }}。这是旧版会议签到，不代表各议程已签到。
    </p>
    <div v-for="row in rows" :key="row.id" class="section-block">
      <h2>{{ row.title }}</h2>
      <p>{{ row.starts ? dayjs(row.starts).format("YYYY-MM-DD HH:mm") : "-" }} 至 {{ row.ends ? dayjs(row.ends).format("YYYY-MM-DD HH:mm") : "-" }}</p>
      <p v-if="row.checked" class="status-ok">
        ✓ 已签到 · {{ row.checked ? dayjs(row.checked).format("YYYY-MM-DD HH:mm") : "-" }}
      </p>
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
        <button
          v-if="
            row.enabled &&
            new Date(row.starts) <= new Date() &&
            new Date(row.ends) > new Date()
          "
          :disabled="isTicketPending"
          @click="ticket"
        >
          出示个人签到码
        </button></template
      >
    </div>
    <p v-if="eventId && !rows.length">管理员尚未发布该会议的签到活动。</p>
    <div v-if="qr" class="section-block">
      <img :src="qr" class="qr-image" alt="个人签到凭证" />
      <p>
        这是个人身份凭证，工作人员选择对应议程后核销。请勿与管理员的签到入口二维码混淆。
      </p>
      <a :href="qr" download="个人签到码.png">下载个人签到码图片</a>
      <details>
        <summary>备用票据</summary>
        <code>{{ token }}</code>
      </details>
    </div>
  </section>
</template>