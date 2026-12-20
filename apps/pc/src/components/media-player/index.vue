<script setup lang="ts">
import Hls from "hls.js";
import { computed, onBeforeUnmount, ref, watch } from "vue";

import styles from "./index.module.scss";

const props = withDefaults(
  defineProps<{
    /** 播放源：HLS 播放列表、MP4/WebM 直链或后端回放接口 */
    src: string;
    /** 播放器标题（iframe 无障碍描述） */
    title?: string;
    /** 直播模式：静音自动播放并保持追帧 */
    live?: boolean;
  }>(),
  { title: "", live: false },
);

const video = ref<HTMLVideoElement | null>(null);
const failure = ref("");
const attempt = ref(0);

const isHls = computed(() => /\.m3u8(?:[?#]|$)/i.test(props.src));
const isVideo = computed(
  () =>
    isHls.value ||
    /\.(mp4|webm)(?:[?#]|$)/i.test(props.src) ||
    /^\/api\/talks\/\d+\/replay$/.test(props.src),
);

let player: Hls | null = null;
let retryTimer: number | undefined;
let playingHandler: (() => void) | undefined;
let visibilityHandler: (() => void) | undefined;

function teardown() {
  if (retryTimer !== undefined) window.clearTimeout(retryTimer);
  retryTimer = undefined;
  if (playingHandler && video.value) {
    video.value.removeEventListener("playing", playingHandler);
  }
  playingHandler = undefined;
  if (visibilityHandler) {
    document.removeEventListener("visibilitychange", visibilityHandler);
  }
  visibilityHandler = undefined;
  player?.destroy();
  player = null;
}

function setup(element: HTMLVideoElement | null, source: string) {
  teardown();
  failure.value = "";
  if (!element || !isHls.value) return;

  if (!Hls.isSupported()) {
    if (element.canPlayType("application/vnd.apple.mpegurl")) element.src = source;
    else failure.value = "当前浏览器不支持 HLS 播放。";
    return;
  }

  const instance = new Hls();
  player = instance;
  let networkRetries = 0;
  let mediaRecovered = false;
  let started = false;
  let resumeWhenVisible = false;

  if (props.live) {
    playingHandler = () => {
      started = true;
    };
    element.addEventListener("playing", playingHandler);
    visibilityHandler = () => {
      if (document.hidden) {
        resumeWhenVisible = !element.paused;
        return;
      }
      if (!started || resumeWhenVisible) void element.play().catch(() => {});
      resumeWhenVisible = false;
    };
    document.addEventListener("visibilitychange", visibilityHandler);
  }

  instance.on(Hls.Events.FRAG_BUFFERED, () => {
    networkRetries = 0;
  });
  instance.on(Hls.Events.ERROR, (_, data) => {
    if (!data.fatal) return;
    if (data.type === Hls.ErrorTypes.MEDIA_ERROR && !mediaRecovered) {
      mediaRecovered = true;
      instance.recoverMediaError();
      return;
    }
    if (data.type === Hls.ErrorTypes.NETWORK_ERROR && networkRetries < 4) {
      networkRetries++;
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
      retryTimer = window.setTimeout(() => instance.loadSource(source), 2000);
      return;
    }
    instance.destroy();
    if (player === instance) player = null;
    failure.value = props.live
      ? "暂时无法播放直播，请确认推流状态后重试。"
      : "视频加载失败，请检查播放源后重试。";
  });
  instance.loadSource(source);
  instance.attachMedia(element);
}

watch([video, () => props.src, attempt], ([element, source]) => setup(element, source), {
  flush: "post",
});

onBeforeUnmount(teardown);

/** 追到直播最新画面。 */
function goLive() {
  const element = video.value;
  if (!element) return;
  const ranges = element.seekable;
  const sync = player?.liveSyncPosition;
  if (sync != null && Number.isFinite(sync)) element.currentTime = sync;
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
    :key="`${src}:${attempt}`"
    ref="video"
    :src="isHls ? undefined : src"
    :class="styles.video"
    controls
    playsinline
    :autoplay="live"
    :muted="live"
    :preload="isHls ? 'metadata' : 'none'"
    @error="failure = '视频加载失败，请检查播放源后重试。'"
  />
  <iframe
    v-else
    :src="src"
    :title="title || '会议视频'"
    :class="styles.frame"
    sandbox="allow-scripts allow-same-origin allow-presentation"
    allow="fullscreen; autoplay; encrypted-media"
    allowfullscreen
    referrerpolicy="no-referrer"
  />
  <div v-if="failure" :class="styles.feedback" role="status">
    <span>{{ failure }}</span>
    <el-button size="small" @click="attempt++">重试播放</el-button>
  </div>
  <div v-else-if="live && isHls" :class="styles.liveBar">
    <el-button size="small" @click="goLive">
      <i-mdi-broadcast aria-hidden="true" /> 回到直播
    </el-button>
  </div>
  <p v-else-if="!isVideo" :class="styles.muted">如无法播放，请联系管理员检查播放源及嵌入授权。</p>
</template>