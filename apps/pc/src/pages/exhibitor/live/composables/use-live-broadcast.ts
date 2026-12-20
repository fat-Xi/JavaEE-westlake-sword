import { LIVE_QUERY_KEY } from "api/query-key";
import type { live as Live } from "api/types";
import { useQuery } from "@tanstack/vue-query";
import { computed, onBeforeUnmount, ref, watch } from "vue";
import type { Ref } from "vue";

import { liveService } from "../../../../api";
import { composeVideo, type CameraLayout, type Composition, type VideoQuality } from "../compose-video";

/** 推流画质预设（分辨率 / 帧率 / 码率上限）。 */
export const QUALITY_PRESETS = {
  "480p": { label: "省流 480p", width: 854, height: 480, frameRate: 15, maxBitrate: 600_000 },
  "720p": { label: "标准 720p", width: 1280, height: 720, frameRate: 20, maxBitrate: 1_200_000 },
  "1080p": { label: "高清 1080p", width: 1920, height: 1080, frameRate: 24, maxBitrate: 2_500_000 },
} satisfies Record<string, VideoQuality>;

export type QualityKey = keyof typeof QUALITY_PRESETS;

/** 直播画面来源：仅屏幕、仅摄像头、屏幕加摄像头小窗。 */
export type SourceMode = "screen" | "camera" | "both";

/** 直播状态轮询间隔（毫秒）：推流连通与场次变更需较快反馈。 */
export const LIVE_STATUS_INTERVAL = 4000;

/** 推流阶段。 */
export type LivePhase = "idle" | "starting" | "live" | "stopping";

interface BroadcastSession {
  peer?: RTCPeerConnection;
  stream?: MediaStream;
  cameraStream?: MediaStream;
  composition?: Composition;
  previewStream?: MediaStream;
  mixer?: AudioContext;
  audioOutput?: MediaStreamAudioDestinationNode;
  microphone?: MediaStream;
  microphoneSource?: MediaStreamAudioSourceNode;
  token?: string;
}

function errorText(e: unknown) {
  return e instanceof Error ? e.message : String(e);
}

/** 组合画面用的帧率时钟，只在组合模式下启用。 */
export function useLiveBroadcast(talkId: Ref<number>, preview: Ref<HTMLVideoElement | null>) {
  const phase = ref<LivePhase>("idle");
  const error = ref("");
  const qualityKey = ref<QualityKey>("720p");
  const sourceMode = ref<SourceMode>("screen");
  const cameraLarge = ref(false);
  const cameraCorner = ref<CameraLayout["corner"]>("bottom-right");
  const cameraAvailable = ref(false);
  const cameraMessage = ref("");
  const startWithMicrophone = ref(false);
  const microphoneOn = ref(false);
  const microphonePending = ref(false);
  const microphoneMessage = ref("");

  const statusKey = computed(() => [LIVE_QUERY_KEY.STATUS, talkId.value] as const);

  const { data: statusData, error: statusError, refetch: refetchStatus } = useQuery({
    queryKey: statusKey,
    queryFn: () => liveService.Status(talkId.value),
    enabled: () => talkId.value > 0,
    staleTime: LIVE_STATUS_INTERVAL,
    refetchInterval: LIVE_STATUS_INTERVAL,
  });

  /** 后端在推流就绪前会清空 liveUrl，同一场次内保留上一次可用地址避免画面闪烁。 */
  const cachedLive = ref<{ sessionId: number; url: string } | null>(null);

  watch(statusData, (data) => {
    if (data?.liveUrl && data.liveSessionId != null)
      cachedLive.value = { sessionId: data.liveSessionId, url: data.liveUrl };
  });

  const room = computed<Live.LiveStatus | null>(() => {
    const data = statusData.value;
    if (!data) return null;
    const cache = cachedLive.value;
    if (!data.liveUrl && data.inProgress && data.enabled && cache && cache.sessionId === data.liveSessionId)
      return { ...data, liveUrl: cache.url };
    return data;
  });

  const broadcasting = computed(() => phase.value === "live" || Boolean(room.value?.liveUrl));
  const localPreview = computed(() => phase.value !== "idle");

  const statusText = computed(() => {
    const data = room.value;
    if (!data) return "正在读取议程";
    if (phase.value === "starting") return "正在连接直播服务";
    if (phase.value === "stopping") return "正在结束直播";
    if (phase.value === "live" || data.liveUrl) return "直播中";
    if (!data.inProgress) return "议程当前不在直播时段";
    if (!data.reachable) return "直播服务暂不可用";
    if (data.enabled && data.publishing) return "直播画面正在加载";
    if (data.enabled) return "等待举办方直播信号";
    return "直播未开启";
  });

  let session: BroadcastSession | null = null;
  let disposed = false;

  async function refresh() {
    await refetchStatus();
  }

  function gatherCandidates(peer: RTCPeerConnection) {
    if (peer.iceGatheringState === "complete") return Promise.resolve();
    return new Promise<void>((resolve) => {
      const timeout = setTimeout(finishGathering, 2500);
      function finishGathering() {
        clearTimeout(timeout);
        peer.removeEventListener("icegatheringstatechange", handleGathering);
        resolve();
      }
      function handleGathering() {
        if (peer.iceGatheringState === "complete") finishGathering();
      }
      peer.addEventListener("icegatheringstatechange", handleGathering);
    });
  }

  function waitForConnection(peer: RTCPeerConnection) {
    return new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(
        () => complete(new Error("直播媒体连接超时。请用本机桌面浏览器打开直播工作台重试。")),
        18000,
      );
      function complete(failure?: Error) {
        clearTimeout(timeout);
        peer.removeEventListener("connectionstatechange", update);
        if (failure) reject(failure);
        else resolve();
      }
      function update() {
        if (peer.connectionState === "connected") complete();
        if (peer.connectionState === "failed" || peer.connectionState === "closed")
          complete(new Error("直播连接未能建立，请重试。"));
      }
      peer.addEventListener("connectionstatechange", update);
      update();
    });
  }

  function disconnectMicrophone(current: BroadcastSession) {
    current.microphoneSource?.disconnect();
    current.microphone?.getTracks().forEach((track) => track.stop());
    current.microphoneSource = undefined;
    current.microphone = undefined;
  }

  async function connectMicrophone(current: BroadcastSession) {
    const mixer = current.mixer;
    const output = current.audioOutput;
    if (!mixer || !output) return;
    microphonePending.value = true;
    microphoneMessage.value = "";
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (session !== current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      const source = mixer.createMediaStreamSource(stream);
      source.connect(output);
      current.microphone = stream;
      current.microphoneSource = source;
      microphoneOn.value = true;
      stream.getAudioTracks()[0]?.addEventListener(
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
      if (session === current)
        microphoneMessage.value =
          e instanceof Error && e.name === "NotAllowedError"
            ? "麦克风权限未开启，请在浏览器中授权后重试。"
            : "无法使用麦克风，请检查设备后重试。";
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

  function release(current: BroadcastSession) {
    current.peer?.close();
    current.composition?.stop();
    current.stream?.getTracks().forEach((track) => track.stop());
    current.cameraStream?.getTracks().forEach((track) => track.stop());
    disconnectMicrophone(current);
    current.audioOutput?.stream.getTracks().forEach((track) => track.stop());
    current.mixer?.close().catch(() => {});
    if (preview.value && preview.value.srcObject === current.previewStream) preview.value.srcObject = null;
  }

  async function stopLease(token?: string) {
    if (token) await liveService.Stop(talkId.value, { token });
  }

  async function finish(message = "") {
    const current = session;
    if (!current) return;
    session = null;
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
      error.value = errorText(e);
    } finally {
      phase.value = "idle";
      await refresh();
    }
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
      error.value = camera || combined
        ? "请用支持摄像头采集的浏览器，并通过本机地址或 HTTPS 打开。"
        : "请用支持屏幕共享的浏览器，并通过本机地址或 HTTPS 打开。";
      return;
    }
    error.value = "";
    microphoneMessage.value = "";
    cameraMessage.value = "";
    phase.value = "starting";
    const current: BroadcastSession = {};
    const withMicrophone = startWithMicrophone.value;
    const quality = QUALITY_PRESETS[qualityKey.value];
    session = current;
    let requesting: "" | "camera" | "screen" = camera ? "camera" : "screen";
    try {
      const videoConstraints: MediaTrackConstraints = {
        width: { ideal: quality.width, max: quality.width },
        height: { ideal: quality.height, max: quality.height },
        frameRate: { ideal: quality.frameRate, max: quality.frameRate },
      };
      const cameraConstraints: MediaStreamConstraints = {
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
      if (!videoTrack) throw new Error("暂未获取到直播画面，请重新选择画面来源。");
      videoTrack.addEventListener(
        "ended",
        () => {
          if (session === current) void finish(camera ? "摄像头已断开，直播已结束。" : "屏幕共享已结束。");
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
        current.composition = composeVideo(current.stream, current.cameraStream, quality, () => ({
          corner: cameraCorner.value,
          large: cameraLarge.value,
        }));
        current.previewStream = current.composition.stream;
        videoTrack = current.previewStream.getVideoTracks()[0];
        if (!videoTrack) throw new Error("组合画面未能生成，请重试。");
        await current.composition.ready;
        if (session !== current) return;
      }
      const previewStream = current.previewStream;
      if (!previewStream) throw new Error("暂未获取到直播画面，请重新选择画面来源。");
      if (preview.value) preview.value.srcObject = previewStream;

      // 即使屏幕与麦克风都无声，也保留一条静音音轨，避免接收端音频通道反复重建。
      const mixer = new AudioContext();
      current.mixer = mixer;
      const output = mixer.createMediaStreamDestination();
      current.audioOutput = output;
      const silence = mixer.createConstantSource();
      silence.offset.value = 0;
      silence.connect(output);
      silence.start();
      if (current.stream.getAudioTracks().length) mixer.createMediaStreamSource(current.stream).connect(output);
      await mixer.resume();
      if (session !== current) return;
      if (withMicrophone) await connectMicrophone(current);
      if (session !== current) return;
      const audioTrack = output.stream.getAudioTracks()[0];
      if (!audioTrack) throw new Error("无法创建直播音频通道，请重试。");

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
      if (typeof video.setCodecPreferences === "function") {
        const codecs = RTCRtpSender.getCapabilities("video")?.codecs.filter(
          (codec) => codec.mimeType.toLowerCase() === "video/h264",
        );
        if (!codecs?.length) throw new Error("当前浏览器缺少 H.264 编码，请使用支持该编码的桌面浏览器。");
        video.setCodecPreferences(codecs);
      }
      peer.addTransceiver(audioTrack, { direction: "sendonly" });
      await peer.setLocalDescription(await peer.createOffer());
      await gatherCandidates(peer);
      if (disposed || session !== current) return;
      const { token, answer } = await liveService.Publish(talkId.value, peer.localDescription?.sdp ?? "");
      if (disposed || session !== current) {
        await stopLease(token);
        return;
      }
      current.token = token;
      await peer.setRemoteDescription({ type: "answer", sdp: answer });
      await waitForConnection(peer);
      if (session !== current) return;
      await liveService.Confirm(talkId.value, { token });
      if (session !== current) return;
      peer.addEventListener("connectionstatechange", () => {
        if (session === current && peer.connectionState === "failed")
          void finish("直播连接已断开，可以重新开播。");
      });
      phase.value = "live";
      await refresh();
    } catch (e) {
      if (session === current) {
        let message = errorText(e);
        const name = e instanceof Error ? e.name : "";
        if (requesting && name === "NotAllowedError")
          message = requesting === "camera" ? "摄像头权限未开启，请在浏览器中授权后重试。" : "已取消屏幕共享。";
        else if (requesting === "camera" && name === "NotFoundError")
          message = "未检测到摄像头，请连接摄像头或选择共享屏幕。";
        else if (requesting === "camera" && name === "NotReadableError")
          message = "无法访问摄像头，请检查是否被其他应用占用后重试。";
        await finish(message);
      }
    }
  }

  /** 议程已结束时自动收尾，避免推流残留。 */
  watch(
    () => room.value?.inProgress,
    (inProgress) => {
      if (phase.value === "live" && inProgress === false) void finish("议程已结束，直播已关闭。");
    },
  );

  function confirmUnload(event: BeforeUnloadEvent) {
    if (phase.value !== "live" || !session) return;
    event.preventDefault();
    event.returnValue = "";
  }

  /** 离开页面时释放媒体资源并作废推流租约。 */
  function leave() {
    const current = session;
    session = null;
    if (!current) return;
    release(current);
    void stopLease(current.token).catch(() => {});
  }

  window.addEventListener("pagehide", leave);
  window.addEventListener("beforeunload", confirmUnload);

  onBeforeUnmount(() => {
    disposed = true;
    window.removeEventListener("pagehide", leave);
    window.removeEventListener("beforeunload", confirmUnload);
    leave();
  });

  return {
    room,
    phase,
    error,
    statusError,
    statusText,
    broadcasting,
    localPreview,
    qualityKey,
    sourceMode,
    cameraLarge,
    cameraCorner,
    cameraAvailable,
    cameraMessage,
    startWithMicrophone,
    microphoneOn,
    microphonePending,
    microphoneMessage,
    toggleMicrophone,
    start,
    finish,
    refresh,
  };
}