<script setup lang="ts">
import { ElMessage, ElMessageBox } from "element-plus";
import { useSession } from "../../composables/use-session";
import {
  computed,
  watch,
  ref,
  onMounted,
  onBeforeUnmount,
  nextTick,
} from "vue";
import { aiService } from "../../api";
import type { ai as Ai } from "api/types";
import AiVoiceInput from "./components/AiVoiceInput.vue";
import {
  createSpeechPlayer,
  readSpeech,
  type SpeechPlayer,
} from "../../voice/playback";
const { user } = useSession();
type HistoryItem = Ai.AskReply & {
  key: string;
  question: string;
  scope: string;
  scopeId: number | null;
  shown: string;
  typing: boolean;
};
const platformScope = "全平台参会服务";
const chat = ref<HTMLElement | null>(null);
const pendingQuestion = ref<{ text: string; scope: string } | null>(null);
async function scrollChat() {
  await nextTick();
  if (chat.value) chat.value.scrollTop = chat.value.scrollHeight;
}
const events = ref<Ai.AiEvent[]>([]),
  selected = ref(0),
  initialized = ref(false),
  question = ref(""),
  history = ref<HistoryItem[]>([]);
const loading = ref(true),
  asking = ref(false),
  error = ref("");
const voice = ref<{ synthesize?: boolean; transcribe?: boolean }>({});
const voiceInput = ref<InstanceType<typeof AiVoiceInput> | null>(null);
const voiceFeedback = ref<{ message: string; error?: boolean } | null>(null);
const synthesizing = ref("");
const playing = ref<{ id: string; paused: boolean } | null>(null);
const liveSpeech = ref<{ id: string; paused: boolean } | null>(null);
const speechError = ref<{ id: string; message: string } | null>(null);
const playback = computed(() => liveSpeech.value ?? playing.value);
const voiceBusy = computed(
  () => !!voiceFeedback.value && !voiceFeedback.value.error,
);
const showNoSpeech = computed(
  () =>
    voiceFeedback.value?.error &&
    voiceFeedback.value.message === "没有识别到语音，请重新录制",
);
const inputNotice = computed(() => {
  if (voiceBusy.value || showNoSpeech.value) return "";
  if (voiceFeedback.value?.error) return voiceFeedback.value.message;
  return question.value.length > 500
    ? "识别文字超过 500 字，请删减后发送。"
    : "";
});
const audioUrls = new Map<string, string>();
let speechRequest: AbortController | null = null;
let player: HTMLAudioElement | null = null;
let livePlayer: SpeechPlayer | null = null;
const defaults = [
  "推荐适合我的议程",
  "总结会议亮点",
  "我的签到情况",
  "如何报名",
];
const examples = ref([...defaults]);
watch(selected, () => {
  examples.value = [...defaults];
});
const modes: Record<string, string> = {
  model: "AI 回答",
  platform: "参会助手",
  faq: "资料检索结果",
  refused: "暂无法回答",
};
let controller: AbortController | null = null;
let requestId = 0;
let disposed = false;

let typingTimer: ReturnType<typeof setTimeout> | undefined;
let finishTyping: (() => void) | null = null;
function stopTyping() {
  clearTimeout(typingTimer);
  finishTyping?.();
  finishTyping = null;
}

// 对真实接口返回的答案逐字展示；离开页面时取消动画。
function typeAnswer(reply: HistoryItem) {
  const letters = Array.from(reply.answer || "");
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    reply.shown = reply.answer;
    reply.typing = false;
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    finishTyping = resolve;
    let index = 0;
    const step = Math.max(1, Math.ceil(letters.length / 220));
    const tick = () => {
      const follow =
        chat.value &&
        chat.value.scrollHeight -
          chat.value.scrollTop -
          chat.value.clientHeight <
          80;
      reply.shown += letters.slice(index, index + step).join("");
      index += step;
      if (follow) scrollChat();
      if (index < letters.length) typingTimer = setTimeout(tick, 12);
      else {
        reply.typing = false;
        finishTyping = null;
        resolve();
      }
    };
    tick();
  });
}

const conversations = ref<Ai.Conversation[]>([]);
const currentId = ref("");
const preferenceKey = computed(() => "ai:selected:" + user.value?.id);
const autoRead = ref(false);
const voiceFailed = ref(false);
const rate = ref(1);
const localAvailable = "speechSynthesis" in window;
let utterance: SpeechSynthesisUtterance | null = null;
const locked = computed(() => loading.value || asking.value || voiceBusy.value);
function scopeName(id: number | null) {
  return events.value.find((event) => event.id === id)?.title ?? platformScope;
}

function selectChat(id: string) {
  currentId.value = id;
  sessionStorage.setItem(preferenceKey.value, id);
}

async function openChat(id: string) {
  if (asking.value || voiceBusy.value) return;
  loading.value = true;
  try {
    clearVoice();
    const rows = id ? await aiService.messages(id) : [];
    if (disposed) return;
    history.value = rows.map(({ question, eventId, reply }, index) => ({
      ...reply,
      key: reply.replyId ?? "local-" + index,
      question,
      scopeId: eventId,
      scope: scopeName(eventId),
      shown: reply.answer,
      typing: false,
    }));
    selectChat(id);
    selected.value = history.value.at(-1)?.scopeId ?? 0;
    question.value = "";
    error.value = "";
    voiceFeedback.value = null;
    await nextTick();
    examples.value = history.value.at(-1)?.suggestions ?? [...defaults];
    await scrollChat();
  } catch (e) {
    ElMessage.error(e instanceof Error ? e.message : "无法打开会话");
  } finally {
    loading.value = false;
  }
}

const managing = ref(false);
const chosen = ref<string[]>([]);
const deleting = ref(false);
const allChosen = computed({
  get: () => chosen.value.length === conversations.value.length,
  set: (all: boolean) => {
    chosen.value = all ? conversations.value.map(row => row.id) : [];
  },
});

async function deleteSelected() {
  const ids = [...chosen.value];
  if (!ids.length || deleting.value) return;
  try {
    await ElMessageBox.confirm(
      `确定删除选中的 ${ids.length} 段对话及全部问答记录吗？删除后无法恢复。`,
      "删除会话", { confirmButtonText: "确认删除", cancelButtonText: "取消", type: "warning" }
    );
    deleting.value = true;
    const count = await aiService.removeSelected(ids);
    const removed = new Set(ids);
    conversations.value = conversations.value.filter(row => !removed.has(row.id));
    if (removed.has(currentId.value)) await openChat("");
    managing.value = false;
    ElMessage.success(`已删除 ${count} 段对话`);
  } catch (e) {
    if (e instanceof Error) ElMessage.error(e.message);
  } finally {
    deleting.value = false;
  }
}

async function editChat(remove: boolean) {
  const item = conversations.value.find((row) => row.id === currentId.value);
  if (!item || locked.value) return;
  try {
    if (remove) {
      await ElMessageBox.confirm("删除后无法恢复这段对话。", "删除会话", {
        confirmButtonText: "删除",
        cancelButtonText: "取消",
        type: "warning",
      });
      await aiService.remove(item.id);
      conversations.value = conversations.value.filter(
        (row) => row.id !== item.id,
      );
      await openChat("");
    } else {
      const result = await ElMessageBox.prompt("请输入会话名称", "重命名", {
        inputValue: item.title,
        inputValidator: (value) =>
          (!!value?.trim() && value.length <= 100) || "请输入 1 至 100 个字符",
        confirmButtonText: "保存",
        cancelButtonText: "取消",
      });
      const title = result.value.trim();
      await aiService.rename(item.id, title);
      item.title = title;
    }
  } catch (e) {
    if (e instanceof Error) ElMessage.error(e.message);
  }
}

async function copyAnswer(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    ElMessage.success("已复制回答");
  } catch {
    ElMessage.warning("无法访问剪贴板，请选中文字复制");
  }
}

function retry(item: HistoryItem) {
  selected.value = item.scopeId ?? 0;
  question.value = item.question;
  void ask();
}

function reveal() {
  const item = history.value.at(-1);
  if (!item?.typing) return;
  item.shown = item.answer;
  item.typing = false;
  stopTyping();
  void scrollChat();
}

async function refreshVoice() {
  try {
    voice.value = await aiService.VoiceStatus();
    voiceFailed.value = false;
    if (!voice.value.transcribe)
      ElMessage.info("语音输入未配置，仍可使用文字提问");
  } catch {
    voiceFailed.value = true;
    ElMessage.warning("语音服务连接失败，请稍后重试");
  }
}

async function initialize() {
  loading.value = true;
  error.value = "";
  try {
    const [meetings, voiceStatus, chats] = await Promise.all([
      aiService.Events(),
      aiService.VoiceStatus().catch(() => {
        voiceFailed.value = true;
        return {};
      }),
      aiService.conversations(),
    ]);
    if (disposed) return;
    events.value = meetings;
    voice.value = voiceStatus;
    conversations.value = chats;
    const saved = sessionStorage.getItem(preferenceKey.value);
    if (saved && chats.some((row) => row.id === saved)) await openChat(saved);
    initialized.value = true;
  } catch (e) {
    if (!disposed) error.value = e instanceof Error ? e.message : String(e);
  } finally {
    if (!disposed) loading.value = false;
  }
}

async function ask() {
  const text = question.value.trim();
  if (!initialized.value || !text || text.length > 500 || locked.value) return;
  stopPlayback();
  const scopeId = selected.value || null;
  const scope =
    events.value.find((event) => event.id === scopeId)?.title ?? platformScope;
  const current = ++requestId;
  controller = new AbortController();
  asking.value = true;
  pendingQuestion.value = { text, scope };
  scrollChat();
  error.value = "";
  try {
    if (!currentId.value) {
      const chat = await aiService.create(
        Array.from(text).slice(0, 24).join(""),
      );
      if (disposed) return;
      conversations.value.unshift(chat);
      selectChat(chat.id);
    }
    const reply = await aiService.Ask(
      {
        question: text,
        eventId: scopeId,
        conversationId: currentId.value,
      },
      { signal: controller.signal },
    );
    if (current !== requestId || disposed) return;
    const newItem: HistoryItem = {
      ...reply,
      key: reply.replyId ?? "new-" + current,
      question: text,
      scope,
      scopeId,
      shown: "",
      typing: true,
    };
    history.value = [...history.value, newItem].slice(-50);
    const item = history.value[history.value.length - 1]!;
    for (const older of history.value.slice(0, -10)) older.replyId = null;
    if (autoRead.value) void readReply(item);
    const activeReply = playback.value?.id ?? synthesizing.value;
    if (activeReply && !history.value.some((item) => item.key === activeReply))
      stopPlayback();
    for (const [id, url] of audioUrls) {
      if (history.value.some((item) => item.replyId === id)) continue;
      URL.revokeObjectURL(url);
      audioUrls.delete(id);
    }
    question.value = "";
    pendingQuestion.value = null;
    await scrollChat();
    if (current === requestId && !disposed) await typeAnswer(item);
    if (
      current === requestId &&
      !disposed &&
      (selected.value || null) === scopeId
    )
      examples.value = reply.suggestions?.length
        ? reply.suggestions.slice(0, 3)
        : [...defaults];
  } catch (e) {
    const err = e instanceof Error ? e : new Error(String(e));
    if (current === requestId && !disposed && err.name !== "AbortError")
      error.value = err.message;
  } finally {
    if (current === requestId && !disposed) {
      asking.value = false;
      pendingQuestion.value = null;
    }
  }
}

function readReply(item: HistoryItem) {
  stopPlayback();
  if (item.replyId && voice.value.synthesize) return listen(item.replyId);
  const lang =
    /[\u3040-\u30ff]/.test(item.question) ? "ja" :
    /[\uac00-\ud7af]/.test(item.question) ? "ko" :
    /[a-z]{3}/i.test(item.question) && !/\p{Script=Han}/u.test(item.question)
      ? "en"
      : "zh";
  const local =
    localAvailable &&
    speechSynthesis
      .getVoices()
      .find((v) => v.localService && v.lang.toLowerCase().startsWith(lang));
  if (!local) {
    ElMessage.info("设备缺少对应语言的本地语音包，无法在本机朗读该回答");
    return;
  }
  const speech = new SpeechSynthesisUtterance(item.answer);
  speech.voice = local;
  speech.lang = local.lang;
  speech.rate = rate.value;
  speech.onend = speech.onerror = () => {
    if (utterance === speech) stopPlayback();
  };
  utterance = speech;
  playing.value = { id: item.key, paused: false };
  speechSynthesis.speak(speech);
}

function stopPlayback() {
  if (utterance) {
    utterance = null;
    speechSynthesis.cancel();
  }
  speechRequest?.abort();
  speechRequest = null;
  synthesizing.value = "";
  livePlayer?.close();
  livePlayer = null;
  liveSpeech.value = null;
  player?.pause();
  player = null;
  playing.value = null;
}

function clearVoice() {
  speechError.value = null;
  stopPlayback();
  for (const url of audioUrls.values()) URL.revokeObjectURL(url);
  audioUrls.clear();
}

async function toggleSpeech() {
  const speech = playback.value;
  if (!speech) return;
  try {
    if (utterance) {
      if (speech.paused) speechSynthesis.resume();
      else speechSynthesis.pause();
    } else if (livePlayer) {
      if (speech.paused) await livePlayer.resume();
      else await livePlayer.pause();
    } else if (speech.paused) await player?.play();
    else player?.pause();
    speech.paused = !speech.paused;
  } catch {
    // The user can close the player or choose another reply while it changes state.
  }
}

async function listen(id: string | null) {
  if (!id || synthesizing.value || voiceBusy.value) return;
  speechError.value = null;
  stopPlayback();
  let url = audioUrls.get(id);
  if (!url) {
    const current = new AbortController();
    speechRequest = current;
    synthesizing.value = id;
    try {
      const streamPlayer =
        window.AudioContext && window.ReadableStream
          ? createSpeechPlayer(rate.value)
          : null;
      livePlayer = streamPlayer;
      const audio = streamPlayer
        ? await readSpeech(id, current.signal, (pcm) => {
            if (speechRequest !== current || disposed) return;
            liveSpeech.value ??= { id, paused: false };
            streamPlayer.append(pcm);
          })
        : await aiService.Synthesize(
            { replyId: id },
            {
              signal: current.signal,
              responseType: "blob",
            },
          );
      if (speechRequest !== current || disposed) return;
      if (!history.value.some((reply) => reply.replyId === id)) return;
      url = URL.createObjectURL(audio);
      audioUrls.set(id, url);
      if (streamPlayer) {
        synthesizing.value = "";
        await streamPlayer.finish();
        return;
      }
    } catch (e) {
      const err = e instanceof Error ? e : new Error(String(e));
      if (speechRequest === current && err.name !== "AbortError") {
        speechError.value = { id, message: err.message };
      }
      return;
    } finally {
      if (speechRequest === current) {
        speechRequest = null;
        synthesizing.value = "";
        livePlayer?.close();
        livePlayer = null;
        liveSpeech.value = null;
      }
    }
  }
  const audio = new Audio(url);
  audio.playbackRate = rate.value;
  player = audio;
  playing.value = { id, paused: false };
  audio.onended = () => {
    if (player === audio) stopPlayback();
  };
  const playbackFailed = () => {
    if (player !== audio) return;
    stopPlayback();
    speechError.value = { id, message: "播放失败，请点击朗读重试" };
  };
  audio.onerror = playbackFailed;
  await audio.play().catch(playbackFailed);
}

onMounted(() => {
  if (localAvailable) speechSynthesis.getVoices();
  void initialize();
});
onBeforeUnmount(() => {
  disposed = true;
  stopTyping();
  requestId++;
  controller?.abort();
  clearVoice();
});
</script>

<template>
  <div class="assistant-page">
    <div class="ai-heading">
      <h1>智能参会助手</h1>
      <p>查询报名与日程、了解会议和嘉宾，支持多语言提问。</p>
    </div>
    <section class="assistant-box" aria-label="AI 会议问答">
      <div class="history-bar">
        <select
          aria-label="历史会话"
          :value="currentId"
          :disabled="locked"
          @change="openChat(($event.target as HTMLSelectElement).value)"
        >
          <option value="">新对话</option>
          <option v-for="row in conversations" :key="row.id" :value="row.id">
            {{ row.title }}
          </option>
        </select>
        <button :disabled="locked || !conversations.length" @click="chosen = []; managing = true">管理会话</button>
        <el-dialog v-model="managing" title="管理会话" width="min(480px, 92vw)" append-to-body
          :close-on-click-modal="false" :show-close="!deleting" :close-on-press-escape="!deleting">
          <el-checkbox v-model="allChosen" :indeterminate="chosen.length > 0 && !allChosen" :disabled="deleting">
            全选（已选 {{ chosen.length }} / {{ conversations.length }}）
          </el-checkbox>
          <el-checkbox-group v-model="chosen" class="conversation-list" :disabled="deleting">
            <el-checkbox v-for="row in conversations" :key="row.id" :value="row.id">
              {{ row.title }}{{ currentId === row.id ? '（当前会话）' : '' }}
            </el-checkbox>
          </el-checkbox-group>
          <template #footer>
            <el-button :disabled="deleting" @click="managing = false">取消</el-button>
            <el-button type="danger" :disabled="!chosen.length" :loading="deleting" @click="deleteSelected">删除所选</el-button>
          </template>
        </el-dialog>
        <button :disabled="locked" @click="openChat('')">＋ 新对话</button>
        <button v-if="currentId" :disabled="locked" @click="editChat(false)">
          重命名
        </button>
        <button v-if="currentId" :disabled="locked" @click="editChat(true)">
          删除
        </button>
        <div class="speech-settings">
          <button v-if="!voice.transcribe" @click="refreshVoice">
            {{ voiceFailed ? "语音连接失败" : "语音输入未配置" }} · 重试
          </button>
          <label><input type="checkbox" v-model="autoRead" />自动朗读</label>
          <select
            v-model="rate"
            aria-label="朗读速度"
            :disabled="!!playback || !!synthesizing"
          >
            <option
              v-for="speed in [0.8, 1, 1.25, 1.5]"
              :key="speed"
              :value="speed"
            >
              {{ speed }}×
            </option>
          </select>
        </div>
      </div>
      <div
        ref="chat"
        class="chat-feed"
        aria-label="问答记录"
        aria-live="polite"
      >
        <p v-if="!history.length" class="chat-bubble">
          你好，{{
            user?.nick
          }}。我可以帮你了解会议、查找议程和整理参会资料。想先了解什么？
        </p>
        <template v-for="reply in history" :key="reply.key"
          ><p class="chat-bubble mine">
            <small class="question-scope">{{ reply.scope }}</small>
            {{ reply.question }}
          </p>
          <article class="chat-bubble">
            <small>{{ modes[reply.mode] }}</small>
            <p class="ai-answer" :class="{ typing: reply.typing }">
              {{ reply.shown }}
            </p>
            <small v-if="!reply.typing && reply.notice">{{
              reply.notice
            }}</small>
            <button v-if="reply.typing" class="skip" @click="reveal">
              立即显示全文
            </button>
            <div
              v-if="!reply.typing && reply.mode === 'platform'"
              class="result-links"
            >
              <a
                v-for="src in reply.sources
                  .filter((s) =>
                    [
                      'catalog',
                      'talk',
                      'personal',
                      'materials',
                      'poll',
                    ].includes(s.kind),
                  )
                  .slice(0, 3)"
                :key="src.id"
                :href="src.url"
                target="_blank"
                rel="noopener"
              >
                <strong>{{ src.title }} ↗</strong>
                <span v-if="src.kind !== 'personal'">{{ src.excerpt }}</span>
              </a>
            </div>
            <details v-if="!reply.typing && reply.sources?.length">
              <summary>回答来源 · {{ reply.sources.length }}</summary>
              <div v-for="source in reply.sources" :key="source.id">
                <a :href="source.url" target="_blank" rel="noopener"
                  >{{ source.title }} ↗</a
                >
                <p>{{ source.excerpt }}</p>
              </div>
            </details>
            <div v-if="!reply.typing" class="ai-reply-actions">
              <button type="button" @click="copyAnswer(reply.answer)">
                复制
              </button>
              <button type="button" :disabled="locked" @click="retry(reply)">
                重新生成
              </button>
              <template
                v-if="playback?.id === reply.key || synthesizing === reply.key"
              >
                <button
                  v-if="playback && playback.id === reply.key"
                  class="ai-reply-action"
                  type="button"
                  :aria-label="playback.paused ? '继续朗读' : '暂停朗读'"
                  :title="playback.paused ? '继续朗读' : '暂停朗读'"
                  @click="toggleSpeech"
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="currentColor"
                    aria-hidden="true"
                  >
                    <path v-if="playback.paused" d="M8 5v14l11-7z" />
                    <path v-else d="M7 5h3v14H7zm7 0h3v14h-3z" />
                  </svg>
                </button>
                <span
                  v-else
                  class="ai-speech-loading"
                  role="status"
                  aria-label="正在生成语音"
                ></span>
                <button
                  class="ai-reply-action"
                  type="button"
                  aria-label="停止朗读"
                  title="停止朗读"
                  @click="stopPlayback"
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="currentColor"
                    aria-hidden="true"
                  >
                    <rect x="6" y="6" width="12" height="12" rx="2" />
                  </svg>
                </button>
              </template>
              <button
                v-else
                class="ai-reply-action"
                type="button"
                aria-label="朗读回答"
                title="朗读回答"
                :disabled="!!synthesizing || voiceBusy"
                @click="readReply(reply)"
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.7"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path
                    d="M3 9h4l5-4v14l-5-4H3zM16 9a4 4 0 0 1 0 6m2.6-8.6a8 8 0 0 1 0 11.2"
                  />
                </svg>
              </button>
              <small
                v-if="speechError && speechError.id === reply.key"
                role="alert"
                class="ai-error"
              >
                {{ speechError.message }}
              </small>
            </div>
          </article></template
        >
        <template v-if="asking && pendingQuestion"
          ><p class="chat-bubble mine">
            <small class="question-scope">{{ pendingQuestion.scope }}</small>
            {{ pendingQuestion.text }}
          </p>
          <p class="chat-bubble" role="status">
            正在查阅资料并生成回答…
          </p></template
        >
        <p v-if="error" role="alert" class="notice">
          {{ error
          }}<button v-if="!initialized" @click="initialize">重试</button
          ><button v-else-if="question" :disabled="locked" @click="ask">
            重试
          </button>
        </p>
      </div>
      <form class="ai-composer" @submit.prevent="ask">
        <div class="actions ai-controls">
          <label
            >咨询会议<select
              v-model="selected"
              :disabled="locked || !initialized"
            >
              <option :value="0">{{ platformScope }}</option>
              <option v-for="event in events" :key="event.id" :value="event.id">
                {{ event.title }}
              </option>
            </select></label
          >
          <div class="ai-shortcuts">
            <button
              v-for="example in examples"
              :key="example"
              type="button"
              :disabled="locked || !initialized"
              @click="question = example"
            >
              {{ example }}
            </button>
          </div>
        </div>
        <div class="compact-composer">
          <AiVoiceInput
            v-if="voice.transcribe"
            ref="voiceInput"
            :disabled="asking || loading || !initialized"
            @feedback="voiceFeedback = $event"
            @start="stopPlayback"
            @transcript="question = $event"
          />
          <div
            class="ai-input"
            :class="{
              'show-voice-hint': voiceBusy || showNoSpeech,
              'has-notice': inputNotice,
            }"
          >
            <textarea
              v-model="question"
              :disabled="locked || !initialized"
              required
              maxlength="500"
              :placeholder="voiceBusy || showNoSpeech ? '' : '输入问题…'"
              aria-label="你的问题"
              @focus="showNoSpeech && (voiceFeedback = null)"
              @input="voiceFeedback = null"
              @keydown.ctrl.enter.prevent="ask"
            ></textarea>
            <div v-if="voiceBusy" class="ai-voice-status">
              <span role="status">{{ voiceFeedback?.message }}</span>
              <button
                class="ai-voice-cancel"
                type="button"
                @click="voiceInput?.cancel()"
              >
                取消
              </button>
            </div>
            <span
              v-else-if="showNoSpeech"
              class="ai-voice-placeholder"
              role="alert"
            >
              {{ voiceFeedback?.message }}
            </span>
            <span v-else-if="inputNotice" class="ai-input-notice" role="alert">
              {{ inputNotice }}
            </span>
          </div>
          <button
            class="primary"
            :disabled="
              locked ||
              !initialized ||
              !question.trim() ||
              question.length > 500
            "
          >
            {{ asking ? "回答中…" : "发送 ↑" }}
          </button>
        </div>
      </form>
    </section>
  </div>
</template>

<style scoped>
.conversation-list {
  border-block: 1px solid #e6e9f4;
  max-height: 48vh;
  overflow: auto;
  padding: 8px 0;
}
.conversation-list .el-checkbox {
  display: flex;
  height: auto;
  min-height: 38px;
  margin: 0;
  white-space: normal;
  overflow-wrap: anywhere;
}

.history-bar,
.speech-settings,
.speech-settings label {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.history-bar {
  padding: 12px 18px;
  border-bottom: 1px solid #e6e9f4;
  color: #54627c;
  font-size: 13px;
}
.history-bar select,
.history-bar button,
.ai-reply-actions button,
.skip {
  width: auto;
  min-height: 30px;
  font-size: 12px;
  padding: 4px 9px;
  border-radius: 9px;
}
.history-bar select {
  padding-right: 34px;
  background-position: right 10px center;
  text-overflow: ellipsis;
}
.history-bar > select {
  min-width: 104px;
  max-width: min(240px, 60vw);
}
.speech-settings select {
  min-width: 84px;
}
.speech-settings {
  margin-left: auto;
}
.speech-settings label {
  margin: 0;
  font-size: 12px;
}
.speech-settings input {
  width: auto;
  min-height: 0;
  accent-color: #6650d8;
}
.result-links {
  display: grid;
  gap: 7px;
}
.result-links a {
  display: grid;
  gap: 4px;
  padding: 11px 14px;
  background: white;
  border: 1px solid #dcdff7;
  border-radius: 12px;
  color: #5245ba;
  text-decoration: none;
  white-space: normal;
}
.result-links span {
  font-size: 12px;
  color: #52637a;
}
.result-links a:hover {
  border-color: #7868df;
}
@media (max-width: 700px) {
  .speech-settings {
    margin-left: 0;
  }
  .attendee-app .assistant-box {
    min-height: 560px;
  }
}

.chat-bubble .question-scope {
  display: block;
  margin-bottom: 3px;
  color: #eee9ff;
  line-height: 1.4;
}
/* 会议选择靠左，快捷问题从右侧排列；窄屏自动换行。 */
.ai-composer .ai-controls {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px 24px;
  margin-bottom: 10px;
}
.ai-controls label {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 0;
  flex: 0 1 auto;
  white-space: nowrap;
}
.ai-controls .ai-shortcuts {
  display: flex;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 6px;
  margin: 0 0 0 auto;
}
@media (max-width: 640px) {
  .ai-controls label {
    width: 100%;
  }
  .ai-controls .ai-shortcuts {
    justify-content: flex-start;
    margin-left: 0;
  }
}
.ai-composer .compact-composer {
  align-items: center;
}
.ai-controls label,
.ai-input {
  min-width: 0;
}
.ai-controls select {
  width: min(19rem, 100%);
  min-width: 0;
  flex: 1 1 auto;
}
.ai-input {
  position: relative;
  display: grid;
  flex: 1;
}
.ai-input.show-voice-hint textarea {
  color: transparent;
}
.ai-voice-status,
.ai-voice-placeholder,
.ai-input-notice {
  font-size: 13px;
  overflow-wrap: anywhere;
}
.ai-voice-status,
.ai-voice-placeholder {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  padding: 4px 8px 4px 12px;
}
.ai-voice-status {
  gap: 4px;
  color: #68798f;
}
.ai-voice-placeholder {
  line-height: 1.3;
  color: #895b54;
  pointer-events: none;
}
.ai-voice-status .ai-voice-cancel {
  flex-shrink: 0;
  min-height: 32px;
  padding: 4px 6px;
  border: 0;
  background: transparent;
  color: #6049d8;
}
.ai-input.has-notice {
  border: 1px solid #dce2f2;
  border-radius: 12px;
  background: white;
}
.ai-input.has-notice textarea {
  border: 0;
}
.ai-input-notice {
  padding: 0 14px 8px;
  color: #895b54;
}
.ai-reply-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 4px;
}
.ai-reply-actions .ai-reply-action {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: #64758f;
}
.ai-reply-actions .ai-reply-action:hover:not(:disabled) {
  background: #e3e9f8;
  color: #5142a4;
}
.ai-reply-action svg {
  width: 18px;
  height: 18px;
}
.ai-speech-loading {
  width: 14px;
  height: 14px;
  margin: 0 9px;
  border: 2px solid #aab6c9;
  border-top-color: #5142a4;
  border-radius: 50%;
  animation: ai-speech-spin 0.8s linear infinite;
}
@keyframes ai-speech-spin {
  to {
    transform: rotate(360deg);
  }
}
@media (prefers-reduced-motion: reduce) {
  .ai-speech-loading {
    animation: none;
  }
}
.ai-reply-actions .ai-error {
  color: #914737;
}
</style>
