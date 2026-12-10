<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, reactive, ref } from "vue";
import { useMutation, useQuery } from "@tanstack/vue-query";
import { useIntervalFn } from "@vueuse/core";
import { AUTH_QUERY_KEY } from "api/query-key";

import { authService, exhibitorService } from "../../../api";
import { profileDisplay } from "../utils";

const { data: profileData } = useQuery({
  queryKey: [AUTH_QUERY_KEY.PROFILE] as const,
  queryFn: () => authService.QueryProfile(),
  staleTime: Infinity,
});
const profile = computed(() => profileDisplay(profileData.value));

const aiShortcuts = ["我的会议审核进度", "会议发布需要哪些资料", "有哪些问题待回答", "整理我的签到和投票结果"];
type AiHistoryItem = { q: string; shown: string };
const aiHistory = ref<AiHistoryItem[]>([]);
const aiQuestion = ref("");

let disposed = false;
onBeforeUnmount(() => {
  disposed = true;
});

function scrollChat() {
  nextTick(() => {
    const feed = document.querySelector(".chat-feed");
    if (feed) feed.scrollTop = feed.scrollHeight;
  });
}

const typing = reactive<{ letters: string[]; i: number; target: AiHistoryItem | null }>({ letters: [], i: 0, target: null });
const { pause: stopTyping, resume: startTyping } = useIntervalFn(
  () => {
    const t = typing.target;
    if (!t) return;
    typing.i += 1;
    t.shown = typing.letters.slice(0, typing.i).join("");
    scrollChat();
    if (typing.i >= typing.letters.length) {
      stopTyping();
      typing.target = null;
      aiQuestion.value = "";
      scrollChat();
    }
  },
  12,
  { immediate: false },
);

const { mutate: askExhibitorAi, isPending: isAiPending } = useMutation({
  mutationFn: (q: string) => exhibitorService.Ai({ question: q }),
  onSuccess: (result) => {
    if (disposed) return;
    const r = aiHistory.value[aiHistory.value.length - 1];
    typing.letters = Array.from(result.answer);
    typing.i = 0;
    typing.target = r ?? null;
    startTyping();
  },
  onError: (err: Error) => {
    if (disposed) return;
    ElMessage.error(err.message);
    aiQuestion.value = "";
  },
});
const aiBusy = computed(() => isAiPending.value || typing.target !== null);
function askExhibitor() {
  if (aiBusy.value) return;
  const q = aiQuestion.value.trim();
  if (!q) return;
  aiHistory.value.push({ q, shown: "正在查阅会议资料…" });
  scrollChat();
  askExhibitorAi(q);
}
</script>

<template>
  <div class="assistant-page">
    <div class="ai-heading">
      <span class="eyebrow">HUIXIANG INTELLIGENCE</span>
      <h1>你的办会灵感助手 ✦</h1>
      <p>从筹备会议，到回应现场，让每一次交流更从容。</p>
    </div>
    <section class="assistant-box">
      <div class="chat-feed" aria-label="问答记录">
        <p class="chat-bubble">你好，{{ profile.nick }}。我可以帮助你检查会议资料、查看审核进度、整理互动结果。想先了解什么？</p>
        <template v-for="(r, i) in aiHistory" :key="i">
          <p class="chat-bubble mine">{{ r.q }}</p>
          <article class="chat-bubble"><small>展商助手</small><p class="ai-answer">{{ r.shown }}</p></article>
        </template>
      </div>
      <form class="ai-composer" @submit.prevent="askExhibitor()">
        <div class="ai-shortcuts">
          <button v-for="q in aiShortcuts" :key="q" type="button" @click="aiQuestion = q">{{ q }}</button>
        </div>
        <div class="compact-composer">
          <textarea v-model="aiQuestion" required maxlength="500" placeholder="输入办会相关问题…" aria-label="你的问题" :disabled="aiBusy"></textarea>
          <button class="primary" :disabled="aiBusy">{{ aiBusy ? '回答中…' : '发送 ↑' }}</button>
        </div>
      </form>
    </section>
  </div>
</template>