<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { api } from "../api";
import MediaPlayer from "./MediaPlayer.vue";
import LiveStreamPanel from "./LiveStreamPanel.vue";
import LiveHistory from "./LiveHistory.vue";
import LiveIcon from "./LiveIcon.vue";
import LiveDialog from "./LiveDialog.vue";
import { composeVideo } from "../live/compose-video";
import { useEndNotice } from "../live/use-end-notice";

const qualityPresets = {
  "480p": {
    label: "省流 480p",
    width: 854,
    height: 480,
    frameRate: 15,
    maxBitrate: 600_000,
  },
  "720p": {
    label: "标准 720p",
    width: 1280,
    height: 720,
    frameRate: 20,
    maxBitrate: 1_200_000,
  },
  "1080p": {
    label: "高清 1080p",
    width: 1920,
    height: 1080,
    frameRate: 24,
    maxBitrate: 2_500_000,
  },
};

const props = defineProps({ talkId: Number, organizer: Boolean });
const room = ref(null);
const preview = ref(null);
const phase = ref("idle");
const error = ref("");
const uploadMessage = ref("");
const uploading = ref(false);
const replacement = ref(null);
const startWithMicrophone = ref(false);
const microphoneOn = ref(false);
const microphonePending = ref(false);
const microphoneMessage = ref("");
const qualityKey = ref("720p");
const sourceMode = ref("screen");
const cameraLarge = ref(false);
const cameraCorner = ref("bottom-right");
const cameraAvailable = ref(false);
const cameraMessage = ref("");
const confirmation = ref("");
const backUrl = props.organizer ? "/exhibit/home" : "/admin/live";
const path = `/talks/${props.talkId}`;
let session;
let timer;
let disposed = false;

const statusText = computed(() => {
  if (!room.value) return "正在读取议程";
  if (phase.value === "starting") return "正在连接直播服务";
  if (phase.value === "stopping") return "正在结束直播";
  if (phase.value === "live" || room.value.liveUrl) return "直播中";
  if (!room.value.inProgress) return "议程当前不在直播时段";
  if (!room.value.reachable) return "直播服务暂不可用";
  if (room.value.enabled && room.value.publishing) return "直播画面正在加载";
  if (room.value.enabled) return "等待举办方直播信号";
  return "直播未开启";
});
const broadcasting = computed(
  () => phase.value === "live" || Boolean(room.value?.liveUrl),
);
const localPreview = computed(() => props.organizer && phase.value !== "idle");
const sourceIcon = computed(() =>
  sourceMode.value === "both" ? "layout" : sourceMode.value,
);
const endNotice = useEndNotice(() => ({
  talkId: props.organizer ? null : props.talkId,
  sessionId: room.value?.liveSessionId,
  playing: !props.organizer && Boolean(room.value?.liveUrl),
  ended: room.value?.inProgress === false,
  title: room.value?.title,
}));

async function refresh() {
  try {
    const data = await api(`${path}/live/status`);
    if (disposed) return;
    if (
      !data.liveUrl &&
      data.inProgress &&
      data.enabled &&
      data.liveSessionId &&
      data.liveSessionId === room.value?.liveSessionId
    )
      data.liveUrl = room.value.liveUrl;
    room.value = data;
    if (phase.value === "live" && !data.inProgress) {
      await finish("议程已结束，直播已关闭。");
    }
  } catch (e) {
    if (!room.value && !disposed) error.value = e.message;
  }
}

function gatherCandidates(peer) {
  if (peer.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(finishGathering, 2500);
    function finishGathering() {
      clearTimeout(timer);
      peer.removeEventListener("icegatheringstatechange", handleGathering);
      resolve();
    }
    function handleGathering() {
      if (peer.iceGatheringState === "complete") finishGathering();
    }
    peer.addEventListener("icegatheringstatechange", handleGathering);
  });
}

function waitForConnection(peer) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () =>
        complete(
          new Error("直播媒体连接超时。请用本机桌面浏览器打开直播工作台重试。"),
        ),
      18000,
    );
    const update = () => {
      if (peer.connectionState === "connected") complete();
      if (["failed", "closed"].includes(peer.connectionState)) {
        complete(new Error("直播连接未能建立，请重试。"));
      }
    };
    function complete(failure) {
      clearTimeout(timeout);
      peer.removeEventListener("connectionstatechange", update);
      if (failure) reject(failure);
      else resolve();
    }
    peer.addEventListener("connectionstatechange", update);
    update();
  });
}

function disconnectMicrophone(current) {
  current.microphoneSource?.disconnect();
  current.microphone?.getTracks().forEach((track) => track.stop());
  current.microphoneSource = null;
  current.microphone = null;
}

async function connectMicrophone(current) {
  microphonePending.value = true;
  microphoneMessage.value = "";
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (session !== current) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }

    const source = current.mixer.createMediaStreamSource(stream);
    source.connect(current.audioOutput);
    current.microphone = stream;
    current.microphoneSource = source;
    microphoneOn.value = true;
    stream.getAudioTracks()[0].addEventListener(
      "ended",
      () => {
        if (session !== current || current.microphone !== stream) return;
        disconnectMicrophone(current);
        microphoneOn.value = false;
        microphoneMessage.value = "麦克风已断开，可重新开启。";
      },
      { once: true },
    );
  } catch (e) {
    stream?.getTracks().forEach((track) => track.stop());
    if (session === current) {
      microphoneMessage.value =
        e.name === "NotAllowedError"
          ? "麦克风权限未开启，请在浏览器中授权后重试。"
          : "无法使用麦克风，请检查设备后重试。";
    }
  } finally {
    if (session === current) microphonePending.value = false;
  }
}

function toggleMicrophone() {
  if (phase.value !== "live" || !session || microphonePending.value) return;
  if (microphoneOn.value) {
    disconnectMicrophone(session);
    microphoneOn.value = false;
    microphoneMessage.value = "";
  } else {
    void connectMicrophone(session);
  }
}

function release(current) {
  current.peer?.close();
  current.composition?.stop();
  current.stream?.getTracks().forEach((track) => track.stop());
  current.cameraStream?.getTracks().forEach((track) => track.stop());
  disconnectMicrophone(current);
  current.audioOutput?.stream.getTracks().forEach((track) => track.stop());
  current.mixer?.close().catch(() => {});
  if (preview.value && preview.value.srcObject === current.previewStream) {
    preview.value.srcObject = null;
  }
}

async function stopLease(token) {
  if (token)
    await api(`${path}/live/publish`, "DELETE", { token }, { keepalive: true });
}

async function finish(message = "") {
  const current = session;
  if (!current) return;
  session = null;
  confirmation.value = "";
  phase.value = "stopping";
  release(current);
  microphoneOn.value = false;
  microphonePending.value = false;
  microphoneMessage.value = "";
  cameraAvailable.value = false;
  cameraMessage.value = "";
  try {
    await stopLease(current.token);
    error.value = message;
  } catch (e) {
    error.value = e.message;
  } finally {
    phase.value = "idle";
    await refresh();
  }
}

function requestStop() {
  if (phase.value === "live") confirmation.value = "stop";
  else void finish();
}

function requestLeave(event) {
  if (
    !props.organizer ||
    phase.value !== "live" ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey
  )
    return;
  event.preventDefault();
  confirmation.value = "leave";
}

async function confirmStop() {
  const action = confirmation.value;
  confirmation.value = "";
  await finish();
  if (action === "leave") location.assign(backUrl);
}

function confirmUnload(event) {
  if (phase.value !== "live" || !session) return;
  event.preventDefault();
  event.returnValue = "";
}

async function start() {
  if (phase.value !== "idle") return;
  const camera = sourceMode.value === "camera";
  const combined = sourceMode.value === "both";
  const devices = navigator.mediaDevices;
  if (
    !window.RTCPeerConnection ||
    (!camera && !devices?.getDisplayMedia) ||
    ((camera || combined) && !devices?.getUserMedia)
  ) {
    error.value =
      camera || combined
        ? "请用支持摄像头采集的浏览器，并通过本机地址或 HTTPS 打开。"
        : "请用支持屏幕共享的浏览器，并通过本机地址或 HTTPS 打开。";
    return;
  }
  error.value = "";
  microphoneMessage.value = "";
  cameraMessage.value = "";
  phase.value = "starting";
  const current = {};
  const withMicrophone = startWithMicrophone.value;
  const quality = qualityPresets[qualityKey.value];
  session = current;
  let requesting = camera ? "camera" : "screen";
  try {
    const videoConstraints = {
      width: { ideal: quality.width, max: quality.width },
      height: { ideal: quality.height, max: quality.height },
      frameRate: { ideal: quality.frameRate, max: quality.frameRate },
    };
    const cameraConstraints = {
      video: { ...videoConstraints, facingMode: { ideal: "user" } },
      audio: false,
    };
    current.stream = camera
      ? await devices.getUserMedia(cameraConstraints)
      : await devices.getDisplayMedia({ video: videoConstraints, audio: true });
    requesting = "";
    if (disposed || session !== current) {
      release(current);
      return;
    }
    let videoTrack = current.stream.getVideoTracks()[0];
    if (!videoTrack)
      throw new Error("暂未获取到直播画面，请重新选择画面来源。");
    videoTrack.addEventListener(
      "ended",
      () => {
        if (session === current) {
          finish(camera ? "摄像头已断开，直播已结束。" : "屏幕共享已结束。");
        }
      },
      { once: true },
    );
    current.previewStream = current.stream;
    if (combined) {
      requesting = "camera";
      current.cameraStream = await devices.getUserMedia(cameraConstraints);
      requesting = "";
      if (disposed || session !== current) {
        release(current);
        return;
      }
      const cameraTrack = current.cameraStream.getVideoTracks()[0];
      if (!cameraTrack) throw new Error("暂未获取到摄像头画面。");
      cameraAvailable.value = true;
      cameraTrack.addEventListener(
        "ended",
        () => {
          if (session !== current) return;
          cameraAvailable.value = false;
          cameraMessage.value = "摄像头已断开，屏幕共享继续直播。";
        },
        { once: true },
      );
      current.composition = composeVideo(
        current.stream,
        current.cameraStream,
        quality,
        () => ({
          corner: cameraCorner.value,
          large: cameraLarge.value,
        }),
      );
      current.previewStream = current.composition.stream;
      videoTrack = current.previewStream.getVideoTracks()[0];
      await current.composition.ready;
      if (session !== current) return;
    }
    if (preview.value) preview.value.srcObject = current.previewStream;

    // Keep one outgoing audio track even while the screen and microphone are silent.
    const mixer = new AudioContext();
    current.mixer = mixer;
    const output = mixer.createMediaStreamDestination();
    current.audioOutput = output;
    const silence = mixer.createConstantSource();
    silence.offset.value = 0;
    silence.connect(output);
    silence.start();
    if (current.stream.getAudioTracks().length) {
      mixer.createMediaStreamSource(current.stream).connect(output);
    }
    await mixer.resume();
    if (session !== current) return;
    if (withMicrophone) await connectMicrophone(current);
    if (session !== current) return;
    const audioTrack = output.stream.getAudioTracks()[0];

    const peer = new RTCPeerConnection();
    current.peer = peer;
    const settings = videoTrack.getSettings();
    const video = peer.addTransceiver(videoTrack, {
      direction: "sendonly",
      sendEncodings: [
        {
          maxBitrate: quality.maxBitrate,
          maxFramerate: quality.frameRate,
          scaleResolutionDownBy: Math.max(
            1,
            (settings.width ?? quality.width) / quality.width,
            (settings.height ?? quality.height) / quality.height,
          ),
        },
      ],
    });
    if (video.setCodecPreferences) {
      const codecs = RTCRtpSender.getCapabilities("video")?.codecs.filter(
        (codec) => codec.mimeType.toLowerCase() === "video/h264",
      );
      if (!codecs?.length)
        throw new Error(
          "当前浏览器缺少 H.264 编码，请使用支持该编码的桌面浏览器。",
        );
      video.setCodecPreferences(codecs);
    }
    peer.addTransceiver(audioTrack, { direction: "sendonly" });
    await peer.setLocalDescription(await peer.createOffer());
    await gatherCandidates(peer);
    if (disposed || session !== current) return;
    const { token, answer } = await api(
      `${path}/live/publish`,
      "POST",
      peer.localDescription.sdp,
      {
        contentType: "application/sdp",
      },
    );
    if (disposed || session !== current) {
      await stopLease(token);
      return;
    }
    current.token = token;
    await peer.setRemoteDescription({ type: "answer", sdp: answer });
    await waitForConnection(peer);
    if (session !== current) return;
    await api(`${path}/live/publish`, "PUT", { token });
    if (session !== current) return;
    peer.addEventListener("connectionstatechange", () => {
      if (session === current && peer.connectionState === "failed") {
        finish("直播连接已断开，可以重新开播。");
      }
    });
    phase.value = "live";
    await refresh();
  } catch (e) {
    if (session === current) {
      let message = e.message;
      if (requesting && e.name === "NotAllowedError") {
        message =
          requesting === "camera"
            ? "摄像头权限未开启，请在浏览器中授权后重试。"
            : "已取消屏幕共享。";
      } else if (requesting === "camera" && e.name === "NotFoundError") {
        message = "未检测到摄像头，请连接摄像头或选择共享屏幕。";
      } else if (requesting === "camera" && e.name === "NotReadableError") {
        message = "无法访问摄像头，请检查是否被其他应用占用后重试。";
      }
      await finish(message);
    }
  }
}

function selectReplay(event) {
  const input = event.target;
  const file = input.files[0];
  if (!file) return;
  input.value = "";
  uploadMessage.value = "";
  if (file.size > 20 * 1024 * 1024) {
    uploadMessage.value = "回放文件不能超过 20 MB。";
    return;
  }
  if (room.value.hasReplay) replacement.value = file;
  else void uploadReplay(file);
}

function confirmReplacement() {
  const file = replacement.value;
  replacement.value = null;
  if (file) void uploadReplay(file);
}

async function uploadReplay(file) {
  uploading.value = true;
  try {
    const data = new FormData();
    data.append("file", file);
    await api(`${path}/replay`, "POST", data);
    uploadMessage.value = "回放已上传，议程结束后参会者可以观看。";
    await refresh();
  } catch (e) {
    uploadMessage.value = e.message;
  } finally {
    uploading.value = false;
  }
}

function leave() {
  const current = session;
  session = null;
  if (!current) return;
  release(current);
  stopLease(current.token).catch(() => {});
}

onMounted(() => {
  refresh();
  timer = setInterval(refresh, 4000);
  window.addEventListener("pagehide", leave);
  if (props.organizer) window.addEventListener("beforeunload", confirmUnload);
});
onBeforeUnmount(() => {
  disposed = true;
  clearInterval(timer);
  window.removeEventListener("pagehide", leave);
  window.removeEventListener("beforeunload", confirmUnload);
  leave();
});
</script>

<template>
  <main class="live-room">
    <nav class="studio-nav" aria-label="直播导航">
      <a :href="backUrl" class="studio-brand" @click="requestLeave"
        ><img src="/logo.png" alt="" />会享</a
      >
      <a :href="backUrl" class="studio-back" @click="requestLeave">
        <LiveIcon name="back" :size="16" />返回{{
          organizer ? "举办方工作台" : "管理台"
        }}
      </a>
    </nav>
    <div class="studio-content">
      <div class="studio-heading">
        <div>
          <p>{{ organizer ? "直播工作台" : "直播审查" }}</p>
          <h1>{{ room?.title || "议程直播" }}</h1>
        </div>
        <div v-if="room && organizer" class="live-actions">
          <label v-if="phase === 'idle'" class="source-control">
            <LiveIcon :name="sourceIcon" />
            画面来源
            <select v-model="sourceMode" :disabled="room.publishing">
              <option value="screen">共享屏幕</option>
              <option value="camera">摄像头</option>
              <option value="both">屏幕＋摄像头小窗</option>
            </select>
          </label>
          <label v-if="phase === 'idle'" class="quality-control">
            <LiveIcon name="speed" />
            推流画质
            <select v-model="qualityKey" :disabled="room.publishing">
              <option
                v-for="(quality, key) in qualityPresets"
                :key="key"
                :value="key"
              >
                {{ quality.label }} · {{ quality.frameRate }} fps
              </option>
            </select>
          </label>
          <span v-else class="quality-status">
            <LiveIcon :name="sourceIcon" :size="16" />
            {{ qualityPresets[qualityKey].label }}
          </span>
          <button
            v-if="phase === 'live'"
            type="button"
            class="microphone-switch"
            role="switch"
            aria-label="麦克风"
            :aria-checked="microphoneOn"
            :disabled="microphonePending"
            @click="toggleMicrophone"
          >
            <LiveIcon :name="microphoneOn ? 'mic' : 'micOff'" />
            {{
              microphonePending
                ? "正在打开麦克风…"
                : microphoneOn
                  ? "麦克风已开启"
                  : "麦克风已关闭"
            }}
          </button>
          <label v-else class="microphone-control">
            <input
              v-model="startWithMicrophone"
              type="checkbox"
              :disabled="phase !== 'idle'"
            />
            <LiveIcon name="mic" :size="16" />
            开播时开启麦克风
          </label>
          <button
            v-if="phase === 'idle'"
            type="button"
            class="primary"
            :disabled="!room.inProgress || !room.reachable || room.publishing"
            @click="start"
          >
            <LiveIcon name="broadcast" />
            开始直播
          </button>
          <button
            v-else
            type="button"
            class="stop-broadcast"
            :disabled="phase === 'stopping'"
            @click="requestStop"
          >
            <LiveIcon name="stop" />
            {{ phase === "starting" ? "取消开播" : "结束直播" }}
          </button>
        </div>
      </div>
      <p v-if="error" class="live-error" role="alert">{{ error }}</p>
      <p v-if="microphoneMessage" class="live-error" role="status">
        {{ microphoneMessage }}
      </p>
      <p v-if="cameraMessage" class="studio-tip" role="status">
        <LiveIcon name="info" :size="16" /> {{ cameraMessage }}
      </p>
      <template v-if="room">
        <p
          v-if="organizer && phase === 'idle' && room.publishing"
          class="studio-tip"
        >
          这场议程已有直播信号。
        </p>
        <p
          v-else-if="
            organizer && phase === 'idle' && room.inProgress && room.reachable
          "
          class="studio-tip"
        >
          {{
            sourceMode === "camera"
              ? "开播时浏览器会请求摄像头权限，麦克风可以单独开关。"
              : sourceMode === "both"
                ? "先在浏览器选择要共享的画面，再允许摄像头。开播后可调整小窗大小和位置。"
                : "开播后可选择共享屏幕、窗口或标签页，并在共享窗口选择是否分享系统声音。"
          }}
        </p>
        <LiveStreamPanel
          :talk-id="talkId"
          :live-session-id="room.liveSessionId"
          :title="room.title"
          :src="localPreview ? '' : room.liveUrl"
          :active="broadcasting"
          :can-send="organizer"
          :status="statusText"
          :placeholder="
            !localPreview && !room.liveUrl ? '等待举办方直播画面' : ''
          "
        >
          <template
            v-if="organizer && phase === 'live' && cameraAvailable"
            #tools
          >
            <label class="camera-position">
              <LiveIcon name="layout" :size="16" />
              <select v-model="cameraCorner" aria-label="小窗位置">
                <option value="bottom-right">右下角</option>
                <option value="top-right">右上角</option>
                <option value="bottom-left">左下角</option>
                <option value="top-left">左上角</option>
              </select>
            </label>
            <button
              type="button"
              class="small camera-size"
              @click="cameraLarge = !cameraLarge"
            >
              <LiveIcon :name="cameraLarge ? 'shrink' : 'expand'" :size="16" />
              {{ cameraLarge ? "缩小摄像头" : "放大摄像头" }}
            </button>
          </template>
          <video
            v-if="organizer"
            v-show="localPreview"
            ref="preview"
            muted
            autoplay
            playsinline
            :aria-label="
              sourceMode === 'camera'
                ? '摄像头画面预览'
                : sourceMode === 'both'
                  ? '组合画面预览'
                  : '共享画面预览'
            "
          />
        </LiveStreamPanel>
        <LiveHistory :talk-id="talkId" :live-session-id="room.liveSessionId" />
        <section v-if="organizer || room.replayUrl" class="studio-replay">
          <h2>回放</h2>
          <MediaPlayer
            v-if="room.replayUrl"
            :src="room.replayUrl"
            :title="room.title + '回放'"
          />
          <label v-if="organizer">
            上传本地回放（MP4 / WebM，最多 20 MB）
            <input
              type="file"
              accept=".mp4,.webm,video/mp4,video/webm"
              :disabled="uploading"
              @change="selectReplay"
            />
          </label>
          <p v-if="uploadMessage" role="status">{{ uploadMessage }}</p>
        </section>
      </template>
      <p v-else-if="!error" role="status">{{ statusText }}</p>
    </div>
    <LiveDialog
      v-if="confirmation"
      :title="confirmation === 'leave' ? '离开直播工作台？' : '结束本场直播？'"
      :message="
        confirmation === 'leave'
          ? '离开后直播会结束，现场互动将保存到直播记录。'
          : '结束后观众将收到提醒，本场弹幕和时长会保存到直播记录。'
      "
      cancel-label="继续直播"
      :confirm-label="confirmation === 'leave' ? '离开并结束' : '确认结束'"
      destructive
      @close="confirmation = ''"
      @confirm="confirmStop"
    />
    <LiveDialog
      v-if="endNotice"
      title="直播已结束"
      :message="`「${endNotice}」本场直播已结束，可以在直播记录里查看现场弹幕。`"
      @close="endNotice = ''"
      @confirm="endNotice = ''"
    />
    <LiveDialog
      v-if="replacement"
      title="替换已有回放？"
      :message="`新文件「${replacement.name}」将替换这场议程的已有回放。`"
      cancel-label="保留原回放"
      confirm-label="确认替换"
      destructive
      @close="replacement = null"
      @confirm="confirmReplacement"
    />
  </main>
</template>

<style scoped>
.live-room {
  width: 100%;
  margin: 0;
  min-height: 100vh;
  color: #26364d;
  background: #f2f5fa;
  --stream-accent: #6549d5;
  --stream-tint: #f1eeff;
  --stream-line: #dce3f0;
}
.studio-nav {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  padding: 12px max(16px, calc((100% - 1180px) / 2));
  background: white;
  border-bottom: 1px solid var(--stream-line);
}
.studio-nav a {
  text-decoration: none;
  color: #6549d5;
  font-weight: 700;
}
.studio-brand {
  display: flex;
  gap: 8px;
  align-items: center;
  font-size: 19px;
}
.studio-back {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.studio-brand img {
  width: 32px;
  height: 32px;
  object-fit: contain;
}
.studio-content {
  width: min(1180px, calc(100% - 32px));
  margin: 0 auto;
  padding: clamp(18px, 3vw, 34px) 0;
}
.studio-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: end;
  justify-content: space-between;
  gap: 12px;
}
.studio-heading p,
.studio-tip {
  margin: 0;
  color: #456377;
  font-size: 14px;
}
.studio-heading h1 {
  margin: 6px 0 0;
  font-size: clamp(22px, 4vw, 36px);
}
.studio-tip {
  margin: 10px 0 0;
}
.studio-replay {
  margin-top: 16px;
  padding: 16px;
  background: white;
  border: 1px solid var(--stream-line);
  border-radius: 16px;
}
.studio-replay h2 {
  margin: 0 0 12px;
  font-size: 17px;
}
.studio-replay label {
  display: grid;
  gap: 8px;
  max-width: 430px;
}
.studio-replay :deep(video),
.studio-replay :deep(iframe) {
  width: 100%;
  max-height: 50vh;
}
.live-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.quality-control,
.source-control {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.quality-control select,
.source-control select {
  min-width: 0;
  padding: 8px 10px;
  border-color: var(--stream-line);
  border-radius: 12px;
}
.quality-status {
  padding: 4px 8px;
  border-radius: 8px;
  color: var(--stream-accent);
  background: var(--stream-tint);
  font-size: 13px;
}
.quality-status,
.live-actions > button,
.camera-position,
.camera-size {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.camera-position select {
  min-width: 0;
  padding: 5px 8px;
  font-size: 12px;
  border: 1px solid var(--stream-line);
  border-radius: 8px;
  background: white;
  color: #40536b;
}
.live-actions .stop-broadcast {
  color: #aa2345;
  border-color: #efc4d1;
  background: #fff3f6;
}
.live-room :deep(button.primary) {
  background: #7055e8;
  border-color: #7055e8;
  color: white;
}
.live-error {
  color: #a12429;
}
.live-room .microphone-control {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 6px;
}
.live-actions .microphone-switch[aria-checked="true"] {
  color: var(--stream-accent);
  border-color: #b7a7f0;
  background: var(--stream-tint);
}
</style>
