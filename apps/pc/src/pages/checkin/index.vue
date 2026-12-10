<script setup lang="ts">
// 个人票据证明参会身份；工作人员选择的场次决定签到记在哪个议程。
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { decodePhoto } from "../../scan-photo";
import { Html5Qrcode } from "html5-qrcode";
import { EVENT_QUERY_KEY } from "api/query-key";
import dayjs from "dayjs";
import { eventService } from "../../api";
import type { event as EventApi } from "api/types";
import { REFRESH_INTERVAL } from "../../constants/refresh-interval";
const queryClient = useQueryClient();
const photoInput = ref<HTMLInputElement | null>(null),
  token = ref("");
const scanning = ref(false),
  starting = ref(false),
  sessionId = ref(0);
const cameras = ref<Awaited<ReturnType<typeof Html5Qrcode.getCameras>>>([]),
  cameraId = ref(""),
  error = ref(""),
  result = ref<(EventApi.ScanResult & { title?: string }) | null>(null);
// 签到场次列表按固定间隔轮询，自动发现新发布或已关闭的场次。
const { data: sessionsData, isPending: sessionsPending } = useQuery({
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
const loading = computed(() => sessionsPending.value);
// 选中场次的签到记录按固定间隔轮询，sessionId 变化自动重拉。
const { data: resultsData } = useQuery({
  queryKey: [EVENT_QUERY_KEY.CHECKIN_RESULTS, sessionId] as const,
  queryFn: () => eventService.AttendanceResults(sessionId.value),
  enabled: () => !!sessionId.value,
  staleTime: REFRESH_INTERVAL,
  refetchInterval: REFRESH_INTERVAL,
});
const rows = computed(() => resultsData.value?.rows ?? []);
const eligible = computed(() => resultsData.value?.eligible ?? 0);
let reader: Html5Qrcode | null = null;
let handling = false;
let disposed = false;
async function stop() {
  if (reader?.isScanning) await reader.stop();
  scanning.value = false;
}
async function change() {
  await stop();
  token.value = "";
  result.value = null;
  error.value = "";
}
function ticket(text: string) {
  const value = text.trim();
  if (/^https?:\/\//i.test(value))
    throw new Error(
      "这是会议入口二维码，不是参会者个人签到码。请让参会者打开会议 → 签到服务 → 出示个人签到码。",
    );
  if (!/^[a-zA-Z0-9_-]{16,64}$/.test(value))
    throw new Error(
      "未识别到个人票据，请选择参会者签到码，不要扫描其他二维码。",
    );
  return value;
}
const { mutate: submitScan, isPending: isSubmittingScan } = useMutation({
  mutationFn: (ticketValue: string) =>
    eventService.Scan({
      sessionId: sessionId.value,
      token: ticketValue,
    }),
  onSuccess: async (data) => {
    result.value = { ...data, title: current.value?.title };
    await queryClient.invalidateQueries({
      queryKey: [EVENT_QUERY_KEY.CHECKIN_RESULTS, sessionId.value],
    });
    token.value = "";
  },
  onError: (e: Error) => {
    result.value = null;
    error.value = e.message;
  },
});
function submit(text: string) {
  error.value = "";
  try {
    if (!canScan.value)
      throw new Error("当前场次未开放签到，请核对下方时间或联系管理员。");
    token.value = ticket(text);
    submitScan(token.value);
  } catch (e) {
    result.value = null;
    error.value = e instanceof Error ? e.message : String(e);
  }
}
function scan() {
  submit(token.value);
}
function cameraError(e: unknown) {
  const err = e instanceof Error ? e : null;
  const name = err?.name || String(e);
  if (/NotAllowed|Permission|denied/i.test(name))
    return "摄像头权限被拒绝。请在浏览器地址栏的站点权限中允许摄像头，再重试；也可直接识别二维码图片。";
  if (/NotFound|DevicesNotFound/i.test(name))
    return "没有检测到摄像头，请连接摄像头，或使用二维码图片识别。";
  if (/NotReadable|TrackStart/i.test(name))
    return "摄像头可能被其他软件占用，请关闭占用摄像头的软件后重试。";
  return (
    "摄像头启动失败：" +
    (err?.message || String(e)) +
    "。可以改用二维码图片识别。"
  );
}
async function camera() {
  error.value = "";
  starting.value = true;
  try {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      photoInput.value?.click();
      error.value =
        "当前手机连接请使用系统相机拍摄个人签到码，拍照后自动识别签到。实时扫码需使用HTTPS。";
      return;
    }
    if (!canScan.value) throw new Error("请先选择正在签到的场次");
    cameras.value = await Html5Qrcode.getCameras();
    if (!cameras.value.length)
      throw new DOMException("No camera", "NotFoundError");
    if (!cameras.value.some((c) => c.id === cameraId.value)) {
      const camera =
        cameras.value.find((c) => /back|rear|后置/i.test(c.label)) ??
        cameras.value[0];
      if (camera) cameraId.value = camera.id;
    }
    if (disposed) return;
    reader ||= new Html5Qrcode("qr-reader");
    await reader.start(
      /Android|iPhone|iPad/i.test(navigator.userAgent)
        ? { facingMode: "environment" }
        : cameraId.value,
      {
        fps: 8,
        qrbox: (width: number, height: number) => {
          const size = Math.min(
            240,
            Math.floor(Math.min(width, height) * 0.7),
          );
          return { width: size, height: size };
        },
      },
      async (text: string) => {
        if (handling || disposed) return;
        handling = true;
        try {
          await stop();
          submit(text);
        } finally {
          handling = false;
        }
      },
      () => {},
    );
    if (disposed) {
      await stop();
      reader.clear();
      return;
    }
    scanning.value = true;
  } catch (e) {
    error.value = e instanceof Error && e.message.includes("HTTPS") ? e.message : cameraError(e);
    await stop().catch(() => {});
  } finally {
    starting.value = false;
  }
}
async function image(event: Event) {
  const input = event.target;
  if (!(input instanceof HTMLInputElement)) return;
  const file = input.files?.[0];
  if (!file) return;
  error.value = "";
  try {
    if (
      (file.type && !file.type.startsWith("image/")) ||
      file.size > 25 * 1024 * 1024
    )
      throw new Error("请选择25MB以内的照片或二维码图片（HEIC请转为JPEG）");
    if (!canScan.value) throw new Error("请先选择正在签到的场次");
    await stop();
    const readerRef = (reader ||= new Html5Qrcode("qr-reader"));
    let text;
    try {
      text = await decodePhoto(file, (photo) =>
        readerRef.scanFile(photo, false),
      );
    } catch {
      throw new Error(
        "未识别到二维码。请对准参会者的个人签到码，让二维码占照片中央一半以上，避免反光和模糊；也可直接选择下载的二维码原图。",
      );
    }
    submit(text);
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  } finally {
    input.value = "";
  }
}
async function refresh() {
  await queryClient.invalidateQueries({ queryKey: [EVENT_QUERY_KEY.CHECKIN_SESSIONS] });
}
async function refreshResults() {
  await queryClient.invalidateQueries({
    queryKey: [EVENT_QUERY_KEY.CHECKIN_RESULTS, sessionId.value],
  });
}
watch(available, async (list) => {
  if (list.some((row) => row.id === sessionId.value)) return;
  await stop().catch(() => {});
  sessionId.value = list[0]?.id || 0;
  result.value = null;
  token.value = "";
});
onBeforeUnmount(() => {
  disposed = true;
  if (!starting.value)
    stop()
      .then(() => reader?.clear())
      .catch(() => {});
});
</script>
<template>
  <div class="staff-desk">
    <div class="staff-heading">
      <span class="eyebrow">HUIXIANG · CHECK IN</span>
      <h1>让每一次到场，都有记录。</h1>
      <p class="muted">选择正在开放签到的议程，核验参会者个人签到码。</p>
    </div>
    <section v-if="loading" class="panel empty">正在加载签到活动…</section>
    <section v-else-if="!available.length" class="panel staff-empty">
      <h2>暂无可签到的议程</h2>
      <p>目前没有开放中的签到活动，新的签到活动发布后会自动显示。</p>
      <button @click="refresh">刷新活动</button>
    </section>
    <template v-else>
      <section class="panel">
        <div class="row">
          <h2>选择签到议程</h2>
          <button :disabled="scanning || starting" @click="refresh">
            刷新活动
          </button>
        </div>
        <label
          >需要签到的议程<select
            v-model="sessionId"
            :disabled="scanning || starting"
            @change="change"
          >
            <option v-for="row in available" :key="row.id" :value="row.id">
              {{ row.meeting }} · {{ row.title }}
            </option>
          </select></label
        >
        <div v-if="current" class="staff-schedule">
          <span class="tag">正在签到</span>
          <h3>{{ current.title }}</h3>
          <p>{{ current.meeting }} · {{ current.room }}</p>
          <p>签到时间：{{ current.starts ? dayjs(current.starts).format("YYYY-MM-DD HH:mm") : "-" }} — {{ current.ends ? dayjs(current.ends).format("YYYY-MM-DD HH:mm") : "-" }}</p>
          <p class="muted">
            议程时间：{{ current.talk_starts ? dayjs(current.talk_starts).format("YYYY-MM-DD HH:mm") : "-" }} —
            {{ current.talk_ends ? dayjs(current.talk_ends).format("YYYY-MM-DD HH:mm") : "-" }}
          </p>
        </div>
        <div class="staff-metrics">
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
        <p class="muted">
          可参会人数按本会议身份和报名均已通过的参会者统计，签到只计入当前议程。
        </p>
      </section>
      <section class="panel">
        <h2>核验参会身份</h2>
        <p class="muted">
          请扫描参会者个人签到码，会议入口二维码不能用于核销。
        </p>
        <p v-if="error" class="notice scan-error" role="alert">{{ error }}</p>
        <div v-if="result" class="status-ok" role="status">
          <strong>{{ result.name }} · {{ result.message }}</strong>
          <p>签到议程：{{ result.title }}</p>
        </div>
        <label v-if="cameras.length > 1"
          >使用摄像头<select
            v-model="cameraId"
            :disabled="scanning || starting"
          >
            <option v-for="item in cameras" :key="item.id" :value="item.id">
              {{ item.label || "摄像头" }}
            </option>
          </select></label
        >
        <div class="actions">
          <button
            v-if="!scanning"
            class="primary"
            :disabled="!canScan || starting"
            @click="camera"
          >
            {{ starting ? "正在打开摄像头…" : "开启摄像头扫码" }}</button
          ><button v-else @click="stop">停止扫码</button>
        </div>
        <button
          :disabled="isSubmittingScan || !canScan || scanning"
          @click="photoInput?.click()"
        >
          手机拍照扫码
        </button>
        <input
          ref="photoInput"
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          @change="image"
        />
        <div id="qr-reader" class="scan-reader"></div>
        <label
          >识别个人签到码图片<input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            :disabled="isSubmittingScan || !canScan"
            @change="image"
        /></label>
        <p class="muted">图片仅在本机识别，不上传服务器。</p>
        <form @submit.prevent="scan">
          <label
            >手动输入签到票据<input
              v-model="token"
              required
              maxlength="64"
              placeholder="输入参会者个人签到码下方的备用票据"
              :disabled="scanning || starting" /></label
          ><button class="primary" :disabled="isSubmittingScan || !canScan || scanning">
            核验并签到
          </button>
        </form>
      </section>
      <section class="panel">
        <div class="row">
          <h2>签到记录 · {{ rows.length }} 人</h2>
          <button @click="refreshResults">
            刷新记录
          </button>
        </div>
        <div class="table-wrap">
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
          <p v-else class="empty">当前议程暂无签到记录。</p>
        </div>
      </section>
    </template>
  </div>
</template>
<style>
.staff-app > header {
  grid-template-columns: 200px 1fr auto;
}
.staff-app > header .account {
  justify-content: flex-end;
}
.staff-app main {
  max-width: 1240px;
}
.staff-heading {
  margin: 20px 0 36px;
}
.staff-heading h1 {
  font-size: clamp(28px, 3vw, 42px);
  margin: 14px 0;
}
.staff-desk .panel {
  padding: 30px;
  margin-bottom: 24px;
  border: 1px solid #dce2f2;
  border-radius: 24px;
  background: #fff;
}
.staff-empty {
  text-align: center;
  padding: 70px 30px !important;
}
.staff-schedule {
  margin: 24px 0;
  padding: 22px;
  background: #f4f3fc;
  border-radius: 16px;
}
.staff-metrics {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 20px;
}
.staff-metrics > div {
  border: 1px solid #e2e5f3;
  border-radius: 16px;
  padding: 22px;
}
.staff-metrics span {
  color: #7b8ba3;
}
.staff-metrics strong {
  display: block;
  color: #7154e8;
  font-size: 34px;
  margin-top: 12px;
}
.staff-desk select,
.staff-desk input {
  width: 100%;
}
.staff-desk form {
  margin-top: 24px;
}
.staff-desk .scan-reader:empty {
  min-height: 0;
}
@media (max-width: 700px) {
  .staff-app > header {
    display: flex;
    flex-wrap: wrap;
  }
  .staff-desk .panel {
    padding: 20px;
  }
  .staff-metrics {
    gap: 8px;
  }
  .staff-metrics > div {
    padding: 12px;
  }
}
</style>