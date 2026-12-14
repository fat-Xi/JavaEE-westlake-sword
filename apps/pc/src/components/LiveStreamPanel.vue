<script setup>
import { nextTick, ref, watch } from "vue";
import { api } from "../api";
import MediaPlayer from "./MediaPlayer.vue";
import LiveIcon from "./LiveIcon.vue";

const props = defineProps({
  talkId: Number,
  liveSessionId: Number,
  title: String,
  src: String,
  active: Boolean,
  canSend: Boolean,
  status: String,
  placeholder: String,
});
const messages = ref([]);
const flying = ref([]);
const showOverlay = ref(
  !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
);
const feed = ref(null);
const draft = ref("");
const sending = ref(false);
const loadError = ref("");
const sendError = ref("");
let poll;
let lane = 0;

watch(
  [() => props.talkId, () => props.liveSessionId],
  ([id, sessionId], _, onCleanup) => {
    messages.value = [];
    flying.value = [];
    draft.value = "";
    sendError.value = "";
    loadError.value = "";
    sending.value = false;
    poll = undefined;
    if (!sessionId) return;
    let cursor = null;
    let pending = false;
    const request = new AbortController();
    poll = async () => {
      if (pending || request.signal.aborted) return;
      pending = true;
      try {
        const path = `/talks/${id}/live/messages?sessionId=${sessionId}`;
        const rows = await api(
          cursor === null ? path : `${path}&after=${cursor}`,
          "GET",
          undefined,
          { signal: request.signal },
        );
        if (request.signal.aborted) return;
        const initial = cursor === null;
        cursor = rows.at(-1)?.id ?? cursor ?? 0;
        loadError.value = "";
        if (!rows.length) return;

        const list = feed.value;
        const atLatest =
          !list || list.scrollHeight - list.scrollTop - list.clientHeight < 48;
        messages.value = [...messages.value, ...rows].slice(-60);
        const available = Math.min(3, 12 - flying.value.length);
        if (!initial && props.active && showOverlay.value && available > 0) {
          flying.value.push(
            ...rows.slice(-available).map((row, i) => ({
              id: row.id,
              body: row.body,
              organizer: row.organizer,
              lane: lane++ % 4,
              delay: i * 0.18,
            })),
          );
        }
        if (atLatest) {
          await nextTick();
          if (list) list.scrollTop = list.scrollHeight;
        }
      } catch {
        if (!request.signal.aborted) loadError.value = "互动暂时无法刷新";
      } finally {
        pending = false;
      }
    };
    void poll();
    const timer = setInterval(() => {
      if (props.active) void poll();
    }, 2000);
    onCleanup(() => {
      request.abort();
      clearInterval(timer);
    });
  },
  { immediate: true },
);

watch(
  () => props.active,
  (active) => {
    flying.value = [];
    if (active) void poll?.();
  },
);

function toggleOverlay() {
  showOverlay.value = !showOverlay.value;
  if (!showOverlay.value) flying.value = [];
}

function endOverlay(id) {
  flying.value = flying.value.filter((message) => message.id !== id);
}

async function send() {
  const body = draft.value.trim();
  const sessionId = props.liveSessionId;
  if (!body || !sessionId || sending.value || !props.active || !props.canSend)
    return;
  const id = props.talkId;
  sending.value = true;
  sendError.value = "";
  try {
    await api(`/talks/${id}/live/messages`, "POST", { body, sessionId });
    if (props.talkId !== id || props.liveSessionId !== sessionId) return;
    if (draft.value.trim() === body) draft.value = "";
    void poll?.();
  } catch (error) {
    if (props.talkId === id && props.liveSessionId === sessionId)
      sendError.value = error.message;
  } finally {
    if (props.talkId === id && props.liveSessionId === sessionId)
      sending.value = false;
  }
}

function messageTime(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleTimeString("zh-CN", {
        hour: "2-digit",
        minute: "2-digit",
      });
}
</script>

<template>
  <div class="stream-layout">
    <section class="stream-video" :aria-label="title">
      <div class="stream-heading">
        <span
          class="stream-status"
          :class="{ 'is-live': active }"
          role="status"
        >
          <span aria-hidden="true"></span
          >{{ active ? "直播中" : status || "未开播" }}
        </span>
        <div v-if="active" class="stream-tools">
          <slot name="tools" />
          <button
            type="button"
            class="stream-switch"
            :aria-pressed="showOverlay"
            aria-label="屏幕弹幕"
            @click="toggleOverlay"
          >
            <LiveIcon name="chat" :size="16" /> 弹幕{{
              showOverlay ? "开" : "关"
            }}
          </button>
        </div>
      </div>
      <div class="stream-stage">
        <MediaPlayer
          v-if="src"
          :key="liveSessionId"
          :src="src"
          :title="title"
          live
        />
        <slot />
        <div v-if="placeholder && !src" class="stream-placeholder">
          <LiveIcon name="screen" :size="35" />
          <span>{{ placeholder }}</span>
        </div>
        <div
          v-if="active && showOverlay"
          class="stream-overlay"
          aria-hidden="true"
        >
          <span
            v-for="message in flying"
            :key="message.id"
            class="flying-message"
            :class="{ 'from-organizer': message.organizer }"
            :style="{ '--lane': message.lane, '--delay': message.delay + 's' }"
            @animationend="endOverlay(message.id)"
            >{{ message.body }}</span
          >
        </div>
      </div>
    </section>

    <section class="stream-chat" aria-label="现场互动">
      <div class="chat-heading">
        <h3><LiveIcon name="chat" :size="17" /> 现场互动</h3>
        <small v-if="!canSend">仅查看</small>
      </div>
      <div
        ref="feed"
        class="stream-message-list"
        role="log"
        aria-label="弹幕消息"
        tabindex="0"
      >
        <p v-if="!messages.length && !loadError" class="chat-empty">
          暂时还没有弹幕
        </p>
        <div v-for="message in messages" :key="message.id" class="chat-message">
          <div class="chat-author">
            <strong>{{ message.nick }}</strong>
            <span v-if="message.organizer" class="organizer-label">举办方</span>
            <time :datetime="message.created">{{
              messageTime(message.created)
            }}</time>
          </div>
          <p>{{ message.body }}</p>
        </div>
      </div>
      <p v-if="loadError" class="chat-error" role="status">{{ loadError }}</p>
      <form
        v-if="canSend && active && liveSessionId"
        class="chat-form"
        @submit.prevent="send"
      >
        <input
          v-model="draft"
          maxlength="120"
          type="text"
          aria-label="弹幕内容"
          placeholder="发送一条弹幕…"
        />
        <button
          type="submit"
          class="primary"
          :disabled="sending || !draft.trim()"
        >
          <LiveIcon name="send" :size="16" /> 发送
        </button>
      </form>
      <p v-else-if="canSend" class="chat-note">开播后可发送弹幕</p>
      <p v-if="sendError && active" class="chat-error" role="alert">
        {{ sendError }}
      </p>
    </section>
  </div>
</template>

<style scoped>
.stream-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(220px, 30%);
  gap: 14px;
  align-items: start;
  margin-top: 12px;
}
.stream-video,
.stream-chat {
  min-width: 0;
  border: 1px solid var(--stream-line, #e0e5f2);
  border-radius: 16px;
  background: white;
  overflow: hidden;
}
.stream-heading,
.chat-heading {
  min-height: 48px;
  padding: 8px 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  border-bottom: 1px solid var(--stream-line, #e0e5f2);
}
.stream-status {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 13px;
  font-weight: 700;
  color: #53647b;
}
.stream-status span {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #8998a9;
}
.stream-status.is-live {
  color: #b51e44;
}
.stream-status.is-live span {
  background: #db2853;
  box-shadow: 0 0 0 3px #fce4ec;
}
.stream-heading .stream-switch {
  font-size: 12px;
  padding: 5px 9px;
  scroll-margin-top: 96px;
}
.stream-tools {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  align-items: center;
  gap: 6px;
}
.stream-tools button,
.chat-form button {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.stream-switch[aria-pressed="true"],
.organizer-label {
  color: var(--stream-accent, #6551e8);
  background: var(--stream-tint, #f1eeff);
}
.stream-stage {
  position: relative;
  container-type: inline-size;
  background: #142039;
  color: white;
}
.stream-stage :deep(video),
.stream-stage :deep(iframe),
.stream-placeholder {
  width: 100%;
  aspect-ratio: 16 / 9;
  max-height: 65vh;
  display: block;
  object-fit: contain;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: #142039;
}
.stream-stage :deep(.media-feedback),
.stream-stage :deep(.muted) {
  padding: 8px 14px;
  color: #fff;
}
.stream-placeholder {
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 12px;
  padding: 16px;
  color: #d7dfef;
  text-align: center;
  font-size: 14px;
}
.stream-overlay {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
}
.flying-message {
  position: absolute;
  left: 0;
  top: calc(3% + var(--lane) * 11%);
  max-width: 85%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  transform: translateX(100cqw);
  padding: 2px 8px;
  border-radius: 20px;
  color: white;
  background: #111a2ce6;
  font-size: clamp(11px, 2.4cqw, 17px);
  animation: stream-cross 8s linear var(--delay) both;
}
.flying-message.from-organizer {
  background: #5540c3f5;
}
@keyframes stream-cross {
  to {
    transform: translateX(-100%);
  }
}
.chat-heading h3 {
  margin: 0;
  font-size: 15px;
}
.chat-heading small,
.chat-note,
.chat-empty,
.chat-author time {
  color: #596c83;
}
.stream-message-list {
  height: clamp(152px, 20vw, 270px);
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 10px 14px;
  font-size: 13px;
}
.chat-empty,
.chat-note {
  margin: 0;
  font-size: 13px;
}
.chat-empty {
  padding-top: 8px;
}
.chat-message {
  padding: 7px 0;
}
.chat-author {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
.chat-author strong,
.chat-message p {
  overflow-wrap: anywhere;
}
.chat-author time,
.organizer-label {
  font-size: 11px;
}
.organizer-label {
  padding: 2px 5px;
  border-radius: 5px;
}
.chat-message p {
  margin: 4px 0 0;
  white-space: pre-wrap;
  color: #30465d;
}
.chat-form {
  display: flex;
  gap: 6px;
  padding: 9px;
  border-top: 1px solid var(--stream-line, #e0e5f2);
}
.chat-form input {
  flex: 1 1 0;
  width: 0;
  min-width: 0;
  font-size: 13px;
}
.chat-form button {
  padding: 7px 12px;
  font-size: 13px;
  white-space: nowrap;
}
.chat-note,
.chat-error {
  padding: 9px 14px;
  border-top: 1px solid var(--stream-line, #e0e5f2);
}
.chat-error {
  color: #a12429;
  margin: 0;
  font-size: 13px;
}
@media (max-width: 740px) {
  .stream-layout {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
