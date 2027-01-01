<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useQuery } from "@tanstack/vue-query";
import { useRoute, useRouter } from "vue-router";
import { useTimeoutFn } from "@vueuse/core";
import { AUTH_QUERY_KEY, EXHIBITOR_QUERY_KEY } from "api/query-key";

import { formatDateTime, formatYear } from "@/utils/datetime";
import { useImageFallback } from "@/composables/use-image-fallback";
import { authService, exhibitorService } from "../../../api";
import { EmptyState, ErrorState, LoadingContainer } from "shared";
import { blankMeeting, useEditorDraft } from "../composables/use-editor-draft";
import { EXHIBITOR_POLL_INTERVAL, badgeClass, profileDisplay, unread } from "../utils";
import styles from "./index.module.scss";

const coverTones = ["", styles.tone1, styles.tone2];
const { usable: coverOf, onError: onCoverError, onLoad: onCoverLoad } = useImageFallback();

const router = useRouter();
const route = useRoute();
const { editor } = useEditorDraft();

const {
  data: meetingsData,
  isPending: meetingsPending,
  error: meetingsError,
  refetch: refetchMeetings,
} = useQuery({
  queryKey: [EXHIBITOR_QUERY_KEY.MEETINGS] as const,
  queryFn: () => exhibitorService.Meetings(),
  staleTime: EXHIBITOR_POLL_INTERVAL,
  refetchInterval: EXHIBITOR_POLL_INTERVAL,
});
const meetings = computed(() => meetingsData.value ?? []);

const {
  data: profileData,
  error: profileError,
  refetch: refetchProfile,
} = useQuery({
  queryKey: [AUTH_QUERY_KEY.PROFILE] as const,
  queryFn: () => authService.QueryProfile(),
  staleTime: Infinity,
});
const profile = computed(() => profileDisplay(profileData.value));

function newMeeting() {
  editor.value = blankMeeting();
  router.push({ name: "exhibit-editor" });
}
function openMeeting(id: number) {
  router.push({ name: "exhibit-detail", query: { id: String(id) } });
}

const query = ref("");
const filter = ref("全部");
const newId = ref<number | null>(null);
const filteredMeetings = computed(() =>
  meetings.value.filter(
    (m) => (filter.value === "全部" || m.status === filter.value) && (m.title + m.place).includes(query.value),
  ),
);

const { start: startNewHighlight } = useTimeoutFn(() => (newId.value = null), 1200, { immediate: false });
onMounted(() => {
  const n = Number(route.query.new);
  if (Number.isInteger(n) && n > 0) {
    newId.value = n;
    startNewHighlight();
  }
});
</script>

<template>
  <div :class="styles.page">
    <section :class="styles.heading">
      <div>
        <span :class="styles.eyebrow">YOUR EVENTS · YOUR IMPACT</span>
        <h1>让每一次相聚，产生价值。</h1>
        <p v-if="profileError">账号信息读取失败，<el-button link type="primary" @click="refetchProfile()">重试</el-button></p>
        <p v-else>你好，{{ profile.nick }}。在这里管理你的会议与交流。</p>
      </div>
      <el-button type="primary" @click="newMeeting()">＋ 发布新的会议</el-button>
    </section>
    <LoadingContainer :loading="meetingsPending" text="正在加载会议…">
    <ErrorState :error="meetingsError" @btn-click="refetchMeetings()">
    <div :class="styles.metrics">
      <div><strong>{{ meetings.length }}</strong>场会议</div>
      <div><strong>{{ meetings.filter((m) => m.status === '进行中').length }}</strong>场进行中</div>
      <div><strong>{{ meetings.filter((m) => m.status === '待审核').length }}</strong>场待审核</div>
    </div>
    <div :class="styles.row">
      <h2>我发布的会议</h2>
      <el-input :class="styles.search" v-model="query" placeholder="搜索会议名称或地点" aria-label="搜索会议" />
    </div>
    <nav :class="styles.filters">
      <el-button v-for="s in ['全部', '进行中', '未开始', '待审核', '已结束']" :key="s" :class="filter === s ? styles.active : ''" @click="filter = s">{{ s }}</el-button>
    </nav>
    <div :class="styles.grid">
      <article v-for="(m, i) in filteredMeetings" :key="m.id" :class="[styles.card, newId === m.id ? styles.newCard : '']" :style="{ animationDelay: Number(i) * 45 + 'ms' }">
        <div :class="[styles.cover, coverTones[Number(i) % 3]]" @click="openMeeting(m.id)">
          <el-image
            v-if="coverOf(m.cover)"
            :src="coverOf(m.cover)"
            fit="cover"
            @error="onCoverError(m.cover)"
            @load="onCoverLoad($event, m.cover)"
          />
          <template v-if="!coverOf(m.cover) || m.coverTitle">
            <small v-if="m.meetingType || m.starts">{{ [m.meetingType, formatYear(m.starts)].filter(Boolean).join(" · ") }}</small>
            <span :class="styles.coverCaption">{{ m.coverTitle || m.title }}</span>
          </template>
        </div>
        <div :class="styles.cardBody">
          <el-tag round :type="badgeClass(m.status)">{{ m.status }}</el-tag>
          <el-tag v-if="unread(m)" round type="warning">{{ unread(m) }} 条待回答</el-tag>
          <h3 v-if="m.title">{{ m.title }}</h3>
          <p v-if="m.starts || m.place">{{ [formatDateTime(m.starts), m.place].filter(Boolean).join(" · ") }}</p>
          <div :class="styles.row">
            <small>{{ [m.capacity ? m.capacity + ' 人' : '', (m.talks || []).length + ' 个议程'].filter(Boolean).join(' · ') }}</small>
            <el-button type="primary" @click="openMeeting(m.id)">查看会议</el-button>
          </div>
        </div>
      </article>
      <EmptyState
        v-if="!filteredMeetings.length"
        :class="styles.empty"
        description="没有匹配的会议"
      />
    </div>
    </ErrorState>
    </LoadingContainer>
  </div>
</template>