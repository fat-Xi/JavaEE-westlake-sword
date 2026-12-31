<script setup lang="ts">
import { LIVE_QUERY_KEY } from "api/query-key";
import type { live as Live } from "api/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import dayjs from "dayjs";
import { computed, nextTick, ref, watch } from "vue";

import { liveService } from "../../api";
import MediaPlayer from "../media-player/index.vue";

import styles from "./index.module.scss";

const props = withDefaults(
  defineProps<{
    /** 议程 id */
    talkId: number;
    /** 当前直播场次 id，为空表示未开播 */
    liveSessionId?: number | null;
    /** 直播播放地址（HLS） */
    src?: string;
    /** 议程标题 */
    title?: string;
    /** 直播画面是否已就绪，决定「直播中」标识 */
    active?: boolean;
    /** 当前角色是否允许发送弹幕 */
    canSend?: boolean;
    /** 当前时段是否允许发送弹幕，需与后端校验一致 */
    chatEnabled?: boolean;
    /** 顶部状态文案 */
    status?: string;
    /** 无画面时的占位文案 */
    placeholder?: string;
  }>(),
  {
    liveSessionId: null,
    src: "",
    title: "",
    active: false,
    canSend: false,
    chatEnabled: false,
    status: "",
    placeholder: "",
  },
);

/** 弹幕轮询间隔（毫秒），需比页面数据轮询更频繁。 */
const MESSAGE_INTERVAL = 2000;
/** 弹幕保留条数上限，避免长时间观看后列表无限增长。 */
const MESSAGE_LIMIT = 60;

const queryClient = useQueryClient();
const feed = ref<HTMLElement | null>(null);
const draft = ref("");
const sendError = ref("");

const sessionId = computed(() => props.liveSessionId ?? 0);

const messagesKey = computed(() => [LIVE_QUERY_KEY.MESSAGES, props.talkId, sessionId.value] as const);

const { data: messagesData, error: loadError, isLoading: messagesLoading } = useQuery({
  queryKey: messagesKey,
  queryFn: () => liveService.Messages(props.talkId, { sessionId: sessionId.value }),
  enabled: () => sessionId.value > 0,
  staleTime: MESSAGE_INTERVAL,
  refetchInterval: MESSAGE_INTERVAL,
});

const messages = computed<Live.LiveMessage[]>(() =>
  (messagesData.value ?? []).slice(-MESSAGE_LIMIT),
);

/** 新弹幕到达时，若用户已在底部则自动滚动到底部。 */
watch(messages, async () => {
  const list = feed.value;
  if (!list) return;
  const atLatest = list.scrollHeight - list.scrollTop - list.clientHeight < 48;
  if (!atLatest) return;
  await nextTick();
  if (feed.value) feed.value.scrollTop = feed.value.scrollHeight;
});

watch(
  () => props.talkId,
  () => {
    draft.value = "";
    sendError.value = "";
  },
);

/** 发送通道关闭（议程结束或直播未开）时清空草稿与残留错误，避免恢复后显示陈旧状态。 */
watch(
  () => props.chatEnabled,
  (enabled) => {
    if (enabled) return;
    draft.value = "";
    sendError.value = "";
  },
);

const { mutate: sendMutation, isPending: sending } = useMutation({
  mutationFn: (body: string) =>
    liveService.SendMessage(props.talkId, { body, sessionId: sessionId.value }),
  onSuccess: async (_: void, body: string) => {
    if (draft.value.trim() === body) draft.value = "";
    await queryClient.invalidateQueries({ queryKey: messagesKey.value });
  },
  onError: (e: Error) => {
    sendError.value = e.message;
  },
});

function send() {
  const body = draft.value.trim();
  if (!body || !sessionId.value || sending.value || !props.canSend || !props.chatEnabled) return;
  sendError.value = "";
  sendMutation(body);
}

function messageTime(value: string) {
  return value ? dayjs(value).format("HH:mm") : "";
}

/** 弹幕是否属于举办方（后端 SQL 比较结果为 1/0）。 */
function fromOrganizer(row: Live.LiveMessage) {
  return Boolean(row.organizer);
}
</script>

<template>
  <div :class="styles.layout">
    <section :class="styles.video" :aria-label="title">
      <div :class="styles.videoHeading">
        <span
          v-if="active || status"
          :class="[styles.status, active ? styles.isLive : '']"
          role="status"
        >
          <span aria-hidden="true"></span>{{ active ? "直播中" : status }}
        </span>
        <slot name="tools" />
      </div>
      <div :class="styles.stage">
        <MediaPlayer v-if="src" :key="sessionId" :src="src" :title="title" live />
        <div v-else-if="placeholder || !$slots.default" :class="styles.placeholder">
          <i-mdi-monitor aria-hidden="true" />
          <span v-if="placeholder">{{ placeholder }}</span>
        </div>
        <slot />
      </div>
    </section>

    <section :class="styles.chat" aria-label="现场互动">
      <div :class="styles.chatHeading">
        <h3><i-mdi-chat-outline aria-hidden="true" /> 现场互动</h3>
        <small v-if="!canSend">仅查看</small>
      </div>
      <div ref="feed" :class="styles.feed" role="log" aria-label="弹幕消息" tabindex="0">
        <p v-if="messagesLoading" :class="styles.empty">正在读取弹幕…</p>
        <p v-else-if="!messages.length && !loadError" :class="styles.empty">暂时还没有弹幕</p>
        <div v-for="message in messages" :key="message.id" :class="styles.message">
          <div :class="styles.author">
            <strong>{{ message.nick }}</strong>
            <span v-if="fromOrganizer(message)" :class="styles.organizer">举办方</span>
            <time :datetime="message.created">{{ messageTime(message.created) }}</time>
          </div>
          <p>{{ message.body }}</p>
        </div>
      </div>
      <p v-if="loadError" :class="styles.error" role="status">{{ loadError.message }}</p>
      <div v-if="canSend" :class="styles.form">
        <el-input
          v-model="draft"
          maxlength="120"
          placeholder="发送一条弹幕…"
          aria-label="弹幕内容"
          :disabled="!chatEnabled || !sessionId"
          @keyup.enter="send"
        />
        <el-button
          type="primary"
          :disabled="!chatEnabled || !sessionId || sending || !draft.trim()"
          @click="send()"
        >
          <i-mdi-send-outline aria-hidden="true" /> 发送
        </el-button>
      </div>
      <p v-if="sendError && chatEnabled" :class="styles.error" role="alert">{{ sendError }}</p>
    </section>
  </div>
</template>