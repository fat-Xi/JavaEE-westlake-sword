<script setup>
import { computed, ref, watch } from "vue";
import LiveIcon from "./LiveIcon.vue";

const props = defineProps({ src: String, title: String, live: Boolean });
const video = ref(null);
const failure = ref("");
const attempt = ref(0);
let hls;
const isHls = computed(() => /\.m3u8(?:[?#]|$)/i.test(props.src));
const isVideo = computed(
  () =>
    isHls.value ||
    /\.(mp4|webm)(?:[?#]|$)/i.test(props.src) ||
    /^\/api\/talks\/\d+\/replay$/.test(props.src),
);

watch(
  [video, () => props.src, attempt],
  async ([element, source], _, onCleanup) => {
    failure.value = "";
    if (!element || !isHls.value) return;

    let active = true;
    let player;
    let retryTimer;
    let networkRetries = 0;
    let mediaRecovered = false;
    let startedPlaying = !element.paused;
    let resumeWhenVisible = false;
    const rememberPlayback = () => (startedPlaying = true);
    function handleVisibility() {
      if (document.hidden) {
        resumeWhenVisible = !element.paused;
      } else {
        if (!startedPlaying || resumeWhenVisible) {
          void element.play().catch(() => {});
        }
        resumeWhenVisible = false;
      }
    }
    if (props.live) {
      element.addEventListener("playing", rememberPlayback);
      document.addEventListener("visibilitychange", handleVisibility);
    }
    onCleanup(() => {
      active = false;
      clearTimeout(retryTimer);
      element.removeEventListener("playing", rememberPlayback);
      document.removeEventListener("visibilitychange", handleVisibility);
      player?.destroy();
      if (hls === player) hls = undefined;
      if (element.getAttribute("src") === source) {
        element.removeAttribute("src");
        element.load();
      }
    });

    try {
      const { default: Hls } = await import("hls.js/light");
      if (!active) return;
      if (!Hls.isSupported()) {
        if (element.canPlayType("application/vnd.apple.mpegurl")) {
          element.src = source;
        } else {
          failure.value = "当前浏览器不支持 HLS 播放。";
        }
        return;
      }
      player = new Hls();
      hls = player;
      player.on(Hls.Events.FRAG_BUFFERED, () => {
        networkRetries = 0;
      });
      player.on(Hls.Events.ERROR, (_, detail) => {
        if (detail.fatal) {
          if (detail.type === Hls.ErrorTypes.MEDIA_ERROR && !mediaRecovered) {
            mediaRecovered = true;
            player?.recoverMediaError();
            return;
          }
          if (
            detail.type === Hls.ErrorTypes.NETWORK_ERROR &&
            networkRetries < 4
          ) {
            networkRetries++;
            clearTimeout(retryTimer);
            retryTimer = setTimeout(() => player?.loadSource(source), 2000);
            return;
          }
          player?.destroy();
          player = undefined;
          hls = undefined;
          failure.value = "暂时无法播放直播，请确认推流状态后重试。";
        }
      });
      player.loadSource(source);
      player.attachMedia(element);
    } catch {
      if (active) failure.value = "播放器加载失败，请重试。";
    }
  },
  { flush: "post" },
);

function goLive() {
  const element = video.value;
  if (!element) return;
  const ranges = element.seekable;
  const sync = hls?.liveSyncPosition;
  if (Number.isFinite(sync)) element.currentTime = sync;
  else if (ranges.length) {
    const last = ranges.length - 1;
    element.currentTime = Math.max(ranges.start(last), ranges.end(last) - 1);
  }
  void element.play().catch(() => {});
}
</script>
<template>
  <video
    v-if="isVideo"
    :key="src + ':' + attempt"
    ref="video"
    :src="isHls ? undefined : src"
    controls
    playsinline
    :autoplay="live"
    :muted="live"
    :preload="isHls ? 'metadata' : 'none'"
    @error="failure = '视频加载失败，请检查播放源后重试。'"
  ></video>
  <iframe
    v-else
    :src="src"
    :title="title || '会议视频'"
    class="media-frame"
    sandbox="allow-scripts allow-same-origin allow-presentation"
    allow="fullscreen; autoplay; encrypted-media"
    allowfullscreen
    referrerpolicy="no-referrer"
  ></iframe>
  <div v-if="failure" class="media-feedback" role="status">
    <span>{{ failure }}</span>
    <button type="button" class="small" @click="attempt++">重试播放</button>
  </div>
  <div v-else-if="live && isHls" class="live-position">
    <button type="button" class="small" @click="goLive">
      <LiveIcon name="broadcast" :size="15" /> 回到直播
    </button>
  </div>
  <p v-else-if="!isVideo" class="muted">
    如无法播放，请联系管理员检查播放源及嵌入授权。
  </p>
</template>

<style scoped>
.media-feedback {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.6rem;
  margin-top: 0.5rem;
}
.live-position {
  padding: 6px 12px;
  display: flex;
  justify-content: flex-end;
  background: #1b2944;
}
.live-position button {
  padding: 4px 9px;
  font-size: 12px;
}
</style>
