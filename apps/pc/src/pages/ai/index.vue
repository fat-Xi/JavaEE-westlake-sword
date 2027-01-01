<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";

import type { ai as Ai } from "api/types";
import { LoadingContainer, ErrorState, EmptyState } from "shared";

import { aiService } from "../../api";
import { useSession } from "../../composables/use-session";
import {
  createSpeechPlayer,
  readSpeech,
  type SpeechPlayer,
} from "../../voice/playback";
import AiVoiceInput from "./components/AiVoiceInput.vue";
import styles from "./index.module.scss";

const { user } = useSession();
const queryClient = useQueryClient();

const CONVERSATIONS_KEY = ["ai-conversations"] as const;
const MESSAGES_KEY = ["ai-conversation-messages"] as const;
const EVENTS_KEY = ["ai-events"] as const;
const VOICE_KEY = ["ai-voice-status"] as const;

type HistoryItem = Ai.AskReply & {
  key: string;
  question: string;
  scope: string;
  scopeId: number | null;
  shown: string;
  typing: boolean;
};

const platformScope = "全平台参会服务";
const defaults = [
  "推荐适合我的议程",
  "总结会议亮点",
  "我的签到情况",
  "如何报名",
];

const chat = ref<HTMLElement | null>(null);
const pendingQuestion = ref<{ text: string; scope: string } | null>(null);
const selected = ref(0);
const question = ref("");
const history = ref<HistoryItem[]>([]);
const asking = ref(false);
const error = ref("");
const voiceFeedback = ref<{ message: string; error?: boolean } | null>(null);
const synthesizing = ref("");
const playing = ref<{ id: string; paused: boolean } | null>(null);
const liveSpeech = ref<{ id: string; paused: boolean } | null>(null);
const speechError = ref<{ id: string; message: string } | null>(null);
const currentId = ref("");
const autoRead = ref(false);
const rate = ref(1);
const managing = ref(false);
const manageError = ref("");
const chosen = ref<string[]>([]);
const voiceInput = ref<InstanceType<typeof AiVoiceInput> | null>(null);
const examples = ref([...defaults]);

const { data: eventsData, isLoading: eventsLoading, error: eventsError, refetch: refetchEvents } = useQuery({
  queryKey: EVENTS_KEY,
  queryFn: () => aiService.Events(),
});

const { data: voiceData, isLoading: voiceLoading, refetch: refetchVoice } = useQuery({
  queryKey: VOICE_KEY,
  queryFn: () => aiService.VoiceStatus(),
});

const {
  data: conversationsData,
  isLoading: conversationsLoading,
  error: conversationsError,
  refetch: refetchConversations,
} = useQuery({
  queryKey: CONVERSATIONS_KEY,
  queryFn: () => aiService.conversations(),
});

const { data: messagesData, isLoading: messagesLoading, error: messagesError, refetch: refetchMessages } = useQuery({
  queryKey: [...MESSAGES_KEY, currentId] as const,
  queryFn: () => aiService.messages(currentId.value),
  enabled: computed(() => !!currentId.value),
});

const events = computed<Ai.AiEvent[]>(() => eventsData.value ?? []);
const voice = computed<{ synthesize?: boolean; transcribe?: boolean }>(
  () => voiceData.value ?? {},
);
const conversations = computed<Ai.Conversation[]>(() => conversationsData.value ?? []);
const initialized = computed(
  () => !!eventsData.value && !!voiceData.value && !!conversationsData.value,
);
const loading = computed(
  () => eventsLoading.value || voiceLoading.value || conversationsLoading.value,
);
const requestError = computed(() => {
  const err = eventsError.value ?? conversationsError.value ?? messagesError.value;
  return err instanceof Error ? err.message : "";
});

const playback = computed(() => liveSpeech.value ?? playing.value);
const voiceBusy = computed(
  () => !!voiceFeedback.value && !voiceFeedback.value.error,
);
const showNoSpeech = computed(
  () =>
    voiceFeedback.value?.error &&
    voiceFeedback.value.message === "没有识别到语音",
);
const inputNotice = computed(() => {
  if (voiceBusy.value || showNoSpeech.value) return "";
  if (voiceFeedback.value?.error) return voiceFeedback.value.message;
  return question.value.length > 500
    ? "识别文字超过 500 字。"
    : "";
});
const locked = computed(() => loading.value || asking.value || voiceBusy.value);
const allChosen = computed({
  get: () => conversations.value.length > 0 && chosen.value.length === conversations.value.length,
  set: (all: boolean) => {
    chosen.value = all ? conversations.value.map((row) => row.id) : [];
  },
});

const modes: Record<string, string> = {
  model: "AI 回答",
  platform: "参会助手",
  faq: "资料检索结果",
  refused: "暂无法回答",
};
const linkKinds = ["catalog", "talk", "personal", "materials", "poll"];

const audioUrls = new Map<string, string>();
let speechRequest: AbortController | null = null;
let player: HTMLAudioElement | null = null;
let livePlayer: SpeechPlayer | null = null;
let utterance: SpeechSynthesisUtterance | null = null;
const localAvailable = "speechSynthesis" in window;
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

function scopeName(id: number | null) {
  return events.value.find((event) => event.id === id)?.title ?? platformScope;
}

async function scrollChat() {
  await nextTick();
  if (chat.value) chat.value.scrollTop = chat.value.scrollHeight;
}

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
        chat.value.scrollHeight - chat.value.scrollTop - chat.value.clientHeight < 80;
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

function reveal() {
  const item = history.value.at(-1);
  if (!item?.typing) return;
  item.shown = item.answer;
  item.typing = false;
  stopTyping();
  void scrollChat();
}

function selectChat(id: string) {
  currentId.value = id;
  sessionStorage.setItem("ai:selected:" + (user.value?.id ?? ""), id);
}

const { mutateAsync: createChat } = useMutation({
  mutationFn: (title: string) => aiService.create(title),
  onSuccess: async (conversation) => {
    await queryClient.invalidateQueries({ queryKey: CONVERSATIONS_KEY });
    selectChat(conversation.id);
  },
  onError: (e: Error) => ElMessage.error(e.message),
});

const { mutateAsync: renameChat } = useMutation({
  mutationFn: (payload: { id: string; title: string }) =>
    aiService.rename(payload.id, payload.title),
  onSuccess: async () => {
    await queryClient.invalidateQueries({ queryKey: CONVERSATIONS_KEY });
  },
  onError: (e: Error) => ElMessage.error(e.message),
});

const { mutateAsync: removeChat } = useMutation({
  mutationFn: (id: string) => aiService.remove(id),
  onSuccess: async () => {
    await queryClient.invalidateQueries({ queryKey: CONVERSATIONS_KEY });
  },
  onError: (e: Error) => ElMessage.error(e.message),
});

const { mutateAsync: removeChats, isPending: removingChats } = useMutation({
  mutationFn: (ids: string[]) => aiService.removeSelected(ids),
  onSuccess: async (count) => {
    await queryClient.invalidateQueries({ queryKey: CONVERSATIONS_KEY });
    managing.value = false;
    ElMessage.success(`已删除 ${count} 段对话`);
  },
  onError: (e: Error) => ElMessage.error(e.message),
});

async function openChat(id: string) {
  if (asking.value || voiceBusy.value) return;
  selectChat(id);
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
      await removeChat(item.id);
      openChat("");
    } else {
      const result = await ElMessageBox.prompt("请输入会话名称", "重命名", {
        inputValue: item.title,
        inputValidator: (value) =>
          (!!value?.trim() && value.length <= 100) || "请输入 1 至 100 个字符",
        confirmButtonText: "保存",
        cancelButtonText: "取消",
      });
      await renameChat({ id: item.id, title: result.value.trim() });
    }
  } catch (e) {
    if (e instanceof Error) ElMessage.error(e.message);
  }
}

async function deleteSelected() {
  const ids = [...chosen.value];
  if (!ids.length || removingChats.value) return;
  try {
    await ElMessageBox.confirm(
      `确定删除选中的 ${ids.length} 段对话及全部问答记录吗？删除后无法恢复。`,
      "删除会话",
      { confirmButtonText: "确认删除", cancelButtonText: "取消", type: "warning" },
    );
    const removedCurrent = ids.includes(currentId.value);
    await removeChats(ids);
    chosen.value = [];
    if (removedCurrent) openChat("");
  } catch (e) {
    if (e instanceof Error) manageError.value = e.message;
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

async function ask() {
  const text = question.value.trim();
  if (!initialized.value || !text || text.length > 500 || locked.value) return;
  stopPlayback();
  const scopeId = selected.value || null;
  const scope = scopeName(scopeId);
  const current = ++requestId;
  controller = new AbortController();
  asking.value = true;
  pendingQuestion.value = { text, scope };
  scrollChat();
  error.value = "";
  try {
    if (!currentId.value) {
      const conversation = await createChat(
        Array.from(text).slice(0, 24).join(""),
      );
      if (disposed) return;
      currentId.value = conversation.id;
    }
    const reply = await aiService.Ask(
      {
        question: text,
        eventId: scopeId,
        history: history.value
          .filter((row) => row.scopeId === scopeId)
          .slice(-3)
          .map((row) => ({ question: row.question, answer: row.answer })),
        conversationId: currentId.value || null,
      },
      { signal: controller.signal },
    );
    if (current !== requestId || disposed) return;
    const item: HistoryItem = {
      ...reply,
      key: reply.replyId ?? "new-" + current,
      question: text,
      scope,
      scopeId,
      shown: "",
      typing: true,
    };
    history.value = [...history.value, item].slice(-50);
    const activeReply = playback.value?.id ?? synthesizing.value;
    if (activeReply && !history.value.some((row) => row.key === activeReply))
      stopPlayback();
    for (const [id, url] of audioUrls) {
      if (history.value.some((row) => row.replyId === id)) continue;
      URL.revokeObjectURL(url);
      audioUrls.delete(id);
    }
    question.value = "";
    pendingQuestion.value = null;
    await scrollChat();
    if (current === requestId && !disposed) await typeAnswer(item);
    if (current === requestId && !disposed && (selected.value || null) === scopeId)
      examples.value = reply.suggestions?.length
        ? reply.suggestions.slice(0, 3)
        : [...defaults];
    if (autoRead.value && current === requestId && !disposed) readReply(item);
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
    // 播放器可能已被关闭或切换到其他回答。
  }
}

function readReply(item: HistoryItem) {
  stopPlayback();
  if (item.replyId && voice.value.synthesize) {
    void listen(item.replyId, item.key);
    return;
  }
  const lang = /[\u3040-\u30ff]/.test(item.question)
    ? "ja"
    : /[\uac00-\ud7af]/.test(item.question)
      ? "ko"
      : /[a-z]{3}/i.test(item.question) && !/\p{Script=Han}/u.test(item.question)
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

async function listen(replyId: string, key: string) {
  if (!replyId || synthesizing.value || voiceBusy.value) return;
  speechError.value = null;
  stopPlayback();
  let url = audioUrls.get(replyId);
  if (!url) {
    const current = new AbortController();
    speechRequest = current;
    synthesizing.value = key;
    try {
      const streamPlayer =
        window.AudioContext && window.ReadableStream
          ? createSpeechPlayer(rate.value)
          : null;
      livePlayer = streamPlayer;
      const audio = streamPlayer
        ? await readSpeech(replyId, current.signal, (pcm) => {
            if (speechRequest !== current || disposed) return;
            liveSpeech.value ??= { id: key, paused: false };
            streamPlayer.append(pcm);
          })
        : await aiService.Synthesize(
            { replyId },
            { signal: current.signal, responseType: "blob" },
          );
      if (speechRequest !== current || disposed) return;
      if (!history.value.some((reply) => reply.replyId === replyId)) return;
      url = URL.createObjectURL(audio);
      audioUrls.set(replyId, url);
      if (streamPlayer) {
        synthesizing.value = "";
        await streamPlayer.finish();
        return;
      }
    } catch (e) {
      const err = e instanceof Error ? e : new Error(String(e));
      if (speechRequest === current && err.name !== "AbortError") {
        speechError.value = { id: key, message: err.message };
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
  playing.value = { id: key, paused: false };
  audio.onended = () => {
    if (player === audio) stopPlayback();
  };
  const playbackFailed = () => {
    if (player !== audio) return;
    stopPlayback();
    speechError.value = { id: key, message: "播放失败" };
  };
  audio.onerror = playbackFailed;
  await audio.play().catch(playbackFailed);
}

function retryLoad() {
  void refetchEvents();
  void refetchVoice();
  void refetchConversations();
  void refetchMessages();
}

watch(selected, () => {
  examples.value = [...defaults];
});

watch(currentId, (id) => {
  sessionStorage.setItem("ai:selected:" + (user.value?.id ?? ""), id);
  clearVoice();
  question.value = "";
  voiceFeedback.value = null;
  error.value = "";
  if (!id) {
    history.value = [];
    examples.value = [...defaults];
    return;
  }
  void scrollChat();
});

watch(
  messagesData,
  (rows) => {
    if (!rows) return;
    history.value = rows.map(({ question, eventId, reply }, index) => ({
      ...reply,
      key: reply.replyId ?? "saved-" + index,
      question,
      scopeId: eventId,
      scope: scopeName(eventId),
      shown: reply.answer,
      typing: false,
    }));
    const last = history.value.at(-1);
    if (last) {
      selected.value = last.scopeId ?? 0;
      examples.value = last.suggestions?.length
        ? last.suggestions.slice(0, 3)
        : [...defaults];
    }
    void scrollChat();
  },
  { immediate: true },
);

watch(
  conversationsData,
  (rows) => {
    if (!rows) return;
    const saved = sessionStorage.getItem("ai:selected:" + (user.value?.id ?? ""));
    if (!currentId.value && saved && rows.some((row) => row.id === saved)) {
      currentId.value = saved;
    }
  },
  { immediate: true },
);

onMounted(() => {
  if (localAvailable) speechSynthesis.getVoices();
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
  <div :class="styles.page">
    <div :class="styles.heading">
      <span :class="styles.eyebrow">HUIXIANG INTELLIGENCE</span>
      <h1>你的参会灵感助手 ✦</h1>
      <p>从了解会议，到规划日程，让每一次提问都有方向。</p>
    </div>
    <section :class="styles.box" aria-label="AI 会议问答">
      <LoadingContainer :loading="loading" :class="styles.loader" text="正在初始化助手…">
        <div :class="styles.historyBar">
          <el-select
            :model-value="currentId"
            :class="styles.historySelect"
            aria-label="历史会话"
            placeholder="新对话"
            :disabled="locked"
            @change="openChat"
          >
            <el-option label="新对话" value="" />
            <el-option
              v-for="row in conversations"
              :key="row.id"
              :label="row.title"
              :value="row.id"
            />
          </el-select>
          <el-button
            :disabled="locked || !conversations.length"
            @click="chosen = []; manageError = ''; managing = true"
          >
            管理会话
          </el-button>
          <el-button :disabled="locked" @click="openChat('')">＋ 新对话</el-button>
          <el-button v-if="currentId" :disabled="locked" @click="editChat(false)">
            重命名
          </el-button>
          <el-button v-if="currentId" :disabled="locked" @click="editChat(true)">
            删除
          </el-button>
          <div :class="styles.speechSettings">
            <el-button
              v-if="!voice.transcribe"
              :class="styles.speechLink"
              @click="refetchVoice()"
            >
              语音输入未配置 · 重试
            </el-button>
            <el-checkbox v-model="autoRead" :disabled="locked">自动朗读</el-checkbox>
            <el-select
              v-model="rate"
              :class="styles.rateSelect"
              aria-label="朗读速度"
              :disabled="!!playback || !!synthesizing"
            >
              <el-option
                v-for="speed in [0.8, 1, 1.25, 1.5]"
                :key="speed"
                :label="`${speed}×`"
                :value="speed"
              />
            </el-select>
          </div>
        </div>
        <el-dialog
          v-model="managing"
          title="管理会话"
          width="min(480px, 92vw)"
          append-to-body
          :close-on-click-modal="false"
          :show-close="!removingChats"
          :close-on-press-escape="!removingChats"
        >
          <el-alert
            v-if="manageError"
            type="error"
            :title="manageError"
            show-icon
            closable
            @close="manageError = ''"
          />
          <el-checkbox
            v-model="allChosen"
            :indeterminate="chosen.length > 0 && !allChosen"
            :disabled="removingChats"
          >
            全选（已选 {{ chosen.length }} / {{ conversations.length }}）
          </el-checkbox>
          <el-checkbox-group
            v-model="chosen"
            :class="styles.conversationList"
            :disabled="removingChats"
          >
            <el-checkbox v-for="row in conversations" :key="row.id" :value="row.id">
              {{ row.title }}
            </el-checkbox>
          </el-checkbox-group>
          <EmptyState
            v-if="!conversations.length"
            description="还没有历史会话"
            :image-size="32"
          />
          <template #footer>
            <el-button :disabled="removingChats" @click="managing = false">
              取消
            </el-button>
            <el-button
              type="danger"
              :disabled="!chosen.length || removingChats"
              :loading="removingChats"
              @click="deleteSelected"
            >
              删除所选
            </el-button>
          </template>
        </el-dialog>
        <div
          ref="chat"
          :class="styles.feed"
          aria-label="问答记录"
          aria-live="polite"
        >
          <LoadingContainer :loading="messagesLoading" text="正在载入会话…">
            <p v-if="!history.length" :class="styles.bubble">
              你好，{{
                user?.nick
              }}。我可以帮你了解会议、查找议程和整理参会资料。想先了解什么？
            </p>
            <template
              v-for="reply in history"
              :key="reply.key"
            ><p :class="[styles.bubble, styles.mine]">
              <small :class="styles.questionScope">{{ reply.scope }}</small>
              {{ reply.question }}
            </p>
            <article :class="styles.bubble">
              <small>{{ modes[reply.mode] }}</small>
              <p :class="[styles.answer, reply.typing ? styles.typing : '']">
                {{ reply.shown }}
              </p>
              <small v-if="!reply.typing && reply.notice">{{ reply.notice }}</small>
              <el-button
                v-if="reply.typing"
                :class="styles.skip"
                @click="reveal"
              >
                立即显示全文
              </el-button>
              <div
                v-if="!reply.typing && reply.mode === 'platform'"
                :class="styles.resultLinks"
              >
                <a
                  v-for="src in reply.sources
                    .filter((s) => linkKinds.includes(s.kind))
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
              <el-collapse
                v-if="!reply.typing && reply.sources?.length"
                :class="styles.sources"
              >
                <el-collapse-item :title="`回答来源 · ${reply.sources.length}`">
                  <div v-for="source in reply.sources" :key="source.id">
                    <a :href="source.url" target="_blank" rel="noopener"
                      >{{ source.title }}</a
                    >
                    <p>{{ source.excerpt }}</p>
                  </div>
                </el-collapse-item>
              </el-collapse>
              <div v-if="!reply.typing" :class="styles.replyActions">
                <el-button :class="styles.replyText" @click="copyAnswer(reply.answer)">
                  复制
                </el-button>
                <el-button
                  :class="styles.replyText"
                  :disabled="locked"
                  @click="retry(reply)"
                >
                  重新生成
                </el-button>
                <template
                  v-if="playback?.id === reply.key || synthesizing === reply.key"
                >
                  <el-button
                    v-if="playback && playback.id === reply.key"
                    :class="styles.replyAction"
                    :aria-label="playback.paused ? '继续朗读' : '暂停朗读'"
                    :title="playback.paused ? '继续朗读' : '暂停朗读'"
                    @click="toggleSpeech"
                  >
                    <i-mdi-play v-if="playback.paused" aria-hidden="true" />
                    <i-mdi-pause v-else aria-hidden="true" />
                  </el-button>
                  <span
                    v-else
                    :class="styles.speechLoading"
                    role="status"
                    aria-label="正在生成语音"
                  ></span>
                  <el-button
                    :class="styles.replyAction"
                    aria-label="停止朗读"
                    title="停止朗读"
                    @click="stopPlayback"
                  >
                    <i-mdi-stop aria-hidden="true" />
                  </el-button>
                </template>
                <el-button
                  v-else
                  :class="styles.replyAction"
                  aria-label="朗读回答"
                  title="朗读回答"
                  :disabled="!!synthesizing || voiceBusy"
                  @click="readReply(reply)"
                >
                  <i-mdi-volume-high aria-hidden="true" />
                </el-button>
                <small
                  v-if="speechError && speechError.id === reply.key"
                  role="alert"
                  :class="styles.error"
                >
                  {{ speechError.message }}
                </small>
              </div>
            </article></template
            >
            <template v-if="asking && pendingQuestion"
              ><p :class="[styles.bubble, styles.mine]">
                <small :class="styles.questionScope">{{ pendingQuestion.scope }}</small>
                {{ pendingQuestion.text }}
              </p>
              <p :class="styles.bubble" role="status">
                正在查阅资料并生成回答…
              </p></template
            >
            <ErrorState
              v-if="requestError || error"
              :error="requestError || error"
              @btn-click="error ? ask() : retryLoad()"
            />
          </LoadingContainer>
        </div>
        <el-form :class="styles.composer" @submit.prevent>
          <div :class="styles.controls">
            <el-form-item label="咨询会议">
              <el-select
                v-model="selected"
                :disabled="asking || voiceBusy || !initialized"
              >
                <el-option :label="platformScope" :value="0" />
                <el-option
                  v-for="event in events"
                  :key="event.id"
                  :label="event.title"
                  :value="event.id"
                />
              </el-select>
            </el-form-item>
            <div :class="styles.shortcuts">
              <el-button
                v-for="example in examples"
                :key="example"
                :disabled="asking || voiceBusy || !initialized"
                @click="question = example"
              >
                {{ example }}
              </el-button>
            </div>
          </div>
          <div :class="styles.compactComposer">
            <AiVoiceInput
              v-if="voice.transcribe"
              ref="voiceInput"
              :disabled="asking || !initialized || !!synthesizing"
              @feedback="voiceFeedback = $event"
              @start="stopPlayback"
              @transcript="question = $event"
            />
            <div
              :class="[
                styles.input,
                voiceBusy || showNoSpeech ? styles.showVoiceHint : '',
                inputNotice ? styles.hasNotice : '',
              ]"
            >
              <el-input
                v-model="question"
                type="textarea"
                :disabled="asking || voiceBusy || !initialized"
                required
                maxlength="500"
                :placeholder="voiceBusy || showNoSpeech ? '' : '输入问题…'"
                aria-label="你的问题"
                @focus="showNoSpeech && (voiceFeedback = null)"
                @input="voiceFeedback = null"
                @keydown.ctrl.enter.prevent="ask"
              />
              <div v-if="voiceBusy" :class="styles.voiceStatus">
                <span role="status">{{ voiceFeedback?.message }}</span>
                <el-button :class="styles.voiceCancel" @click="voiceInput?.cancel()">
                  取消
                </el-button>
              </div>
              <span
                v-else-if="showNoSpeech"
                :class="styles.voicePlaceholder"
                role="alert"
              >
                {{ voiceFeedback?.message }}
              </span>
              <span v-else-if="inputNotice" :class="styles.inputNotice" role="alert">
                {{ inputNotice }}
              </span>
            </div>
            <el-button
              type="primary"
              :disabled="
                asking ||
                voiceBusy ||
                !initialized ||
                !question.trim() ||
                question.length > 500
              "
              @click="ask"
            >
              {{ asking ? "回答中…" : "发送" }}
            </el-button>
          </div>
        </el-form>
      </LoadingContainer>
    </section>
  </div>
</template>