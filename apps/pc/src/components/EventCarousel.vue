<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, watch } from "vue";

import dayjs from "dayjs";
import type { event as Event } from "api/types";
import { EmptyState } from "shared";
import styles from "./EventCarousel.module.scss";

interface CarouselSlide {
  id?: string | number;
  title?: string;
  poster?: string | null;
  subtitle?: string;
  place?: string;
  target?: string;
  action?: string;
  imageOnly?: boolean;
  starts?: string;
  ends?: string;
  signatures?: Event.EventPostRow[];
}

const props = withDefaults(defineProps<{ slides?: CarouselSlide[] }>(), {
  slides: () => [],
});
const emit = defineEmits(["open"]);
const index = ref(0),
  paused = ref(false);
function move(step: number) {
  index.value =
    (index.value + step + props.slides.length) % props.slides.length;
}
function position(i: number) {
  const n = props.slides.length;
  if (i === index.value) return "center";
  if (i === (index.value + 1) % n) return "next";
  if (i === (index.value + n - 1) % n) return "prev";
  return "outside";
}
function choose(i: number) {
  if (i === index.value) emit("open", props.slides[i]);
  else index.value = i;
}
watch(
  () => props.slides.length,
  () => {
    index.value = 0;
  },
);
let timer: ReturnType<typeof setInterval>;
onMounted(() => {
  timer = setInterval(() => {
    if (
      !paused.value &&
      !document.hidden &&
      window.scrollY < 250 &&
      props.slides.length > 1
    )
      move(1);
  }, 3500);
});
onBeforeUnmount(() => clearInterval(timer));
</script>
<template>
  <section
    v-if="slides.length"
    :class="styles.eventCarousel"
    aria-label="精选会议"
    @mouseenter="paused = true"
    @mouseleave="paused = false"
    @focusin="paused = true"
    @focusout="paused = false"
  >
    <article
      v-for="(slide, i) in slides"
      :key="slide.id || i"
      :class="[
        styles.featureSlide,
        position(i) === 'prev' ? styles.prev : '',
        position(i) === 'next' ? styles.next : '',
        position(i) === 'outside' ? styles.outside : '',
        i % 3 === 1 ? styles.slideTone1 : '',
        i % 3 === 2 ? styles.slideTone2 : '',
        slide.signatures ? styles.signatureSlide : '',
      ]"
      role="button"
      :tabindex="position(i) === 'outside' ? -1 : 0"
      :aria-label="slide.title"
      :aria-hidden="position(i) === 'outside'"
      @click="choose(i)"
      @keydown.enter="choose(i)"
      @keydown.space.prevent="choose(i)"
    >
      <el-image
        v-if="slide.poster"
        :class="styles.livePoster"
        :src="slide.poster"
        fit="cover"
      />
      <template v-if="slide.signatures"
        ><h2>签名墙 · 让相遇留下回响</h2>
        <div :class="styles.signatureBoard">
          <article
            v-for="s in slide.signatures.slice(0, 8)"
            :key="s.id"
            :class="styles.signatureNote"
          >
            <p :class="'font-' + s.font">{{ s.body }}</p>
            <small>{{ s.nick }}</small>
          </article>
          <p v-if="!slide.signatures.length">期待你的第一份祝福</p>
        </div></template
      >
      <template v-else-if="!slide.imageOnly"
        ><div :class="styles.slideOrbit" aria-hidden="true"></div>
        <div :class="styles.slideCopy">
          <span :class="styles.eyebrow"
            >WESTLAKE SUMMIT / {{ dayjs().format("YYYY") }}</span
          >
          <h1>
            {{
              slide.action
                ? slide.title
                : [
                    "数字向新\n安全共生",
                    "让 AI 与信任\n在这里相遇",
                    "云上共生\n连接无限可能",
                  ][i % 3]
            }}
          </h1>
          <p>
            {{ slide.action ? slide.subtitle || slide.place : slide.title }}
          </p>
          <span :class="styles.badge">{{
            new Date(slide.ends ?? "") <= new Date()
              ? "已结束"
              : new Date(slide.starts ?? "") > new Date()
                ? "未开始"
                : "进行中"
          }}</span>
          <p>{{ slide.action || "点击中央海报，探索活动 →" }}</p>
        </div></template
      >
    </article>
    <el-button
      v-if="slides.length > 1"
      :class="[styles.carouselArrow, styles.left]"
      aria-label="上一张"
      @click="move(-1)"
    >
      ‹</el-button
    ><el-button
      v-if="slides.length > 1"
      :class="[styles.carouselArrow, styles.right]"
      aria-label="下一张"
      @click="move(1)"
    >
      ›
    </el-button>
  </section>
  <EmptyState v-else description="暂无已发布的会议" />
</template>