<script setup>
import { ref, watch } from "vue";
import { api } from "../api";
import LiveIcon from "./LiveIcon.vue";

const props = defineProps({ talkId: Number, liveSessionId: Number });
const rows = ref([]);
const selected = ref(null);
const messages = ref([]);
const expanded = ref(false);
const loading = ref(false);
const loadingMessages = ref(false);
const more = ref(false);
const moreMessages = ref(false);
const error = ref("");
const messageError = ref("");
let messageRequest = 0;
let recordsRequest = 0;
const path = () => `/talks/${props.talkId}/live/records`;

async function loadRecords(append = false) {
  if (append && loading.value) return;
  const request = ++recordsRequest;
  loading.value = true;
  error.value = "";
  try {
    const before = append ? `?before=${rows.value.at(-1).id}` : "";
    const page = await api(path() + before);
    if (request !== recordsRequest) return;
    rows.value = append ? [...rows.value, ...page] : page;
    more.value = page.length === 20 && page.at(-1).id > 0;
  } catch (e) {
    if (request === recordsRequest) error.value = e.message;
  } finally {
    if (request === recordsRequest) loading.value = false;
  }
}

function toggle(event) {
  expanded.value = event.target.open;
  if (expanded.value) void loadRecords();
}

watch(
  () => props.liveSessionId,
  (id, previous) => {
    if (expanded.value && previous && id !== previous) void loadRecords();
  },
);

function select(id) {
  selected.value = selected.value === id ? null : id;
  messages.value = [];
  moreMessages.value = false;
  loadingMessages.value = false;
  messageError.value = "";
  messageRequest++;
  if (selected.value !== null) void loadMessages();
}

async function loadMessages() {
  if (loadingMessages.value) return;
  const request = ++messageRequest;
  loadingMessages.value = true;
  messageError.value = "";
  try {
    const after = messages.value.at(-1)?.id ?? 0;
    const page = await api(
      `${path()}/${selected.value}/messages?after=${after}`,
    );
    if (request !== messageRequest) return;
    messages.value = [...messages.value, ...page];
    moreMessages.value = page.length === 50;
  } catch (e) {
    if (request === messageRequest) messageError.value = e.message;
  } finally {
    if (request === messageRequest) loadingMessages.value = false;
  }
}

const dateTime = (value) => value.replace("T", " ").slice(0, 19);
function duration(total) {
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total / 60) % 60;
  const seconds = total % 60;
  return `${hours ? hours + " 小时 " : ""}${minutes ? minutes + " 分 " : ""}${seconds} 秒`;
}
</script>

<template>
  <details class="studio-history" @toggle="toggle">
    <summary><LiveIcon name="history" /> 直播记录</summary>
    <p v-if="error" role="status">
      {{ error }}
      <button type="button" class="small" @click="loadRecords()">重试</button>
    </p>
    <p v-else-if="!rows.length">{{ loading ? "正在读取…" : "暂无直播记录" }}</p>
    <article v-for="row in rows" :key="row.id" class="history-record">
      <div class="history-heading">
        <div v-if="row.id">
          <strong>{{ dateTime(row.started_at) }}</strong>
          <p>
            结束于 {{ row.end_estimated ? "约 " : ""
            }}{{ dateTime(row.ended_at) }} ·
            {{ duration(row.duration_seconds) }}
          </p>
        </div>
        <div v-else>
          <strong>旧版弹幕</strong>
          <p>早期消息按议程保存，未记录场次时间和时长。</p>
        </div>
        <button
          type="button"
          class="small"
          :aria-expanded="selected === row.id"
          @click="select(row.id)"
        >
          查看弹幕 · {{ row.message_count }}
        </button>
      </div>
      <div v-if="selected === row.id" class="history-messages">
        <p v-if="messageError" role="status">
          {{ messageError }}
          <button type="button" class="small" @click="loadMessages">
            重试
          </button>
        </p>
        <p v-else-if="!messages.length">
          {{ loadingMessages ? "正在读取…" : "这段记录暂无弹幕" }}
        </p>
        <div
          v-for="message in messages"
          :key="message.id"
          class="history-message"
        >
          <small>{{ dateTime(message.created) }} · {{ message.nick }}</small>
          <p>{{ message.body }}</p>
        </div>
        <button
          v-if="moreMessages"
          type="button"
          class="small"
          :disabled="loadingMessages"
          @click="loadMessages"
        >
          加载更多弹幕
        </button>
      </div>
    </article>
    <button
      v-if="more"
      type="button"
      class="small"
      :disabled="loading"
      @click="loadRecords(true)"
    >
      加载更早的直播记录
    </button>
  </details>
</template>

<style scoped>
.studio-history {
  margin-top: 16px;
  padding: 16px;
  background: white;
  border: 1px solid var(--stream-line);
  border-radius: 16px;
}
.studio-history summary {
  cursor: pointer;
  font-size: 17px;
  font-weight: 700;
}
.history-record {
  border-top: 1px solid var(--stream-line);
  margin-top: 12px;
  padding-top: 12px;
}
.history-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.history-heading p,
.history-message small {
  color: #546882;
  font-size: 13px;
}
.history-heading p,
.history-message p {
  margin: 4px 0;
}
.history-messages {
  max-height: 320px;
  overflow: auto;
  overscroll-behavior: contain;
  margin-top: 8px;
  padding: 8px 12px;
  border-radius: 10px;
  background: #f5f7fb;
}
.history-message {
  padding: 3px 0;
  overflow-wrap: anywhere;
}
.studio-history > button {
  margin-top: 12px;
}
</style>
