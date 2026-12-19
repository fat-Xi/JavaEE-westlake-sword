<script setup lang="ts">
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
import styles from "./index.module.scss";
import {
  createSpeechPlayer,
  readSpeech,
  type SpeechPlayer,
} from "../../voice/playback";
const { user } = useSession();
type HistoryItem = Ai.AskReply & {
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
    const tick = () => {
      const follow =
        chat.value &&
        chat.value.scrollHeight -
          chat.value.scrollTop -
          chat.value.clientHeight <
          80;
      reply.shown += letters[index++] || "";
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

async function initialize() {
  loading.value = true;
  error.value = "";
  try {
    const [meetings, voiceStatus] = await Promise.all([
      aiService.Events(),
      aiService.VoiceStatus().catch(() => ({})),
    ]);
    if (disposed) return;
    events.value = meetings;
    voice.value = voiceStatus;
    initialized.value = true;
  } catch (e) {
    if (!disposed) error.value = e instanceof Error ? e.message : String(e);
  } finally {
    if (!disposed) loading.value = false;
  }
}

async function ask() {
  const text = question.value.trim();
  if (!text || text.length > 500 || asking.value || voiceBusy.value) return;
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
    const reply = await aiService.Ask(
      {
        question: text,
        eventId: scopeId,
        history: history.value
          .filter((item) => item.scopeId === scopeId)
          .slice(-3)
          .map((item) => ({ question: item.question, answer: item.answer })),
      },
      { signal: controller.signal },
    );
    if (current !== requestId || disposed) return;
    const item: HistoryItem = {
      ...reply,
      question: text,
      scope,
      scopeId,
      shown: "",
      typing: true,
    };
    history.value = [...history.value, item].slice(-10);
    const activeReply = playback.value?.id ?? synthesizing.value;
    if (
      activeReply &&
      !history.value.some((item) => item.replyId === activeReply)
    )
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

function stopPlayback() {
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
    if (livePlayer) {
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
          ? createSpeechPlayer()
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

onMounted(initialize);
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
      <div
        ref="chat"
        :class="styles.feed"
        aria-label="问答记录"
        aria-live="polite"
      >
        <p :class="styles.bubble">
          你好，{{
            user?.nick
          }}。我可以帮你了解会议、查找议程和整理参会资料。想先了解什么？
        </p>
        <template
          v-for="(reply, index) in history"
          :key="reply.replyId || index"
          ><p :class="[styles.bubble, styles.mine]">
            <small :class="styles.questionScope">{{ reply.scope }}</small>
            {{ reply.question }}
          </p>
          <article :class="styles.bubble">
            <small>{{ modes[reply.mode] }}</small>
            <p
              :class="[styles.answer, reply.typing ? styles.typing : '']"
            >
              {{ reply.shown }}
            </p>
            <small v-if="!reply.typing && reply.notice">{{
              reply.notice
            }}</small>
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
            <div
              v-if="voice.synthesize && reply.replyId"
              :class="styles.replyActions"
            >
              <template
                v-if="
                  playback?.id === reply.replyId ||
                  synthesizing === reply.replyId
                "
              >
                <el-button
                  v-if="playback && playback.id === reply.replyId"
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
                @click="listen(reply.replyId)"
              >
                <i-mdi-volume-high aria-hidden="true" />
              </el-button>
              <small
                v-if="speechError && speechError.id === reply.replyId"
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
        <el-alert v-if="error" type="error" :title="error">
          <el-button v-if="!initialized" @click="initialize">重试</el-button>
        </el-alert>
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
              <el-button
                :class="styles.voiceCancel"
                @click="voiceInput?.cancel()"
              >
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
    </section>
  </div>
</template>