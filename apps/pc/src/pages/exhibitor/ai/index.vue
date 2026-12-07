<script setup>
import { useExhibitorWorkspace } from "../composables/use-exhibitor-workspace";

const {
  profile,
  aiHistory,
  aiBusy,
  aiQuestion,
  aiShortcuts,
  askExhibitor,
} = useExhibitorWorkspace();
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