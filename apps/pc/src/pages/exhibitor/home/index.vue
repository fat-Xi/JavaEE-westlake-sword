<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useQuery } from "@tanstack/vue-query";
import { useRoute, useRouter } from "vue-router";
import { useTimeoutFn } from "@vueuse/core";
import { AUTH_QUERY_KEY, EXHIBITOR_QUERY_KEY } from "api/query-key";

import dayjs from "dayjs";
import { authService, exhibitorService } from "../../../api";
import { blankMeeting, useEditorDraft } from "../composables/use-editor-draft";
import { EXHIBITOR_POLL_INTERVAL, badgeClass, meetingType, profileDisplay, unread } from "../utils";

const router = useRouter();
const route = useRoute();
const { editor } = useEditorDraft();

const { data: meetingsData } = useQuery({
  queryKey: [EXHIBITOR_QUERY_KEY.MEETINGS] as const,
  queryFn: () => exhibitorService.Meetings(),
  staleTime: EXHIBITOR_POLL_INTERVAL,
  refetchInterval: EXHIBITOR_POLL_INTERVAL,
});
const meetings = computed(() => (meetingsData.value ?? []) as any[]);

const { data: profileData } = useQuery({
  queryKey: [AUTH_QUERY_KEY.PROFILE] as const,
  queryFn: () => authService.QueryProfile(),
  staleTime: Infinity,
});
const profile = computed(() => profileDisplay(profileData.value));

function newMeeting() {
  editor.value = blankMeeting();
  router.push({ name: "exhibit-editor" });
}
function openMeeting(id: any) {
  router.push({ name: "exhibit-detail", query: { id: String(id) } });
}

const query = ref("");
const filter = ref("全部");
const newId = ref<any>(null);
const filteredMeetings = computed(() =>
  meetings.value.filter(
    (m: any) => (filter.value === "全部" || m.status === filter.value) && (m.title + m.place).includes(query.value),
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
  <section class="heading">
    <div>
      <span class="eyebrow">YOUR EVENTS · YOUR IMPACT</span>
      <h1>让每一次相聚，产生价值。</h1>
      <p>你好，{{ profile.nick }}。在这里管理你的会议与交流。</p>
    </div>
    <button class="primary" @click="newMeeting()">＋ 发布新的会议</button>
  </section>
  <div class="metrics">
    <div><strong>{{ meetings.length }}</strong>场会议</div>
    <div><strong>{{ meetings.filter((m: any) => m.status === '进行中').length }}</strong>场进行中</div>
    <div><strong>{{ meetings.filter((m: any) => m.status === '待审核').length }}</strong>场待审核</div>
  </div>
  <div class="row">
    <h2>我发布的会议</h2>
    <input class="search" v-model="query" placeholder="搜索会议名称或地点" aria-label="搜索会议" />
  </div>
  <nav class="filters">
    <button v-for="s in ['全部', '进行中', '未开始', '待审核', '已结束']" :key="s" :class="{ active: filter === s }" @click="filter = s">{{ s }}</button>
  </nav>
  <div class="grid">
    <article v-for="(m, i) in filteredMeetings" :key="m.id" class="card" :class="{ 'new-card': newId === m.id }" :style="{ animationDelay: Number(i) * 45 + 'ms' }">
      <div class="cover" :class="'t' + (Number(i) % 3)" @click="openMeeting(m.id)">
        <img v-if="m.cover" :src="m.cover" alt="会议封面" />
        <template v-if="!m.cover || m.coverTitle || m.meetingType">
          <small>{{ meetingType(m) }} / {{ m.starts ? dayjs(m.starts).format("YYYY") : "-" }}</small>
          <span class="cover-caption">{{ m.coverTitle || meetingType(m) + ' · 新视野' }}</span>
        </template>
      </div>
      <div class="card-body">
        <span class="badge" :class="badgeClass(m.status)">{{ m.status }}</span>
        <span v-if="unread(m)" class="badge pending">{{ unread(m) }} 条待回答</span>
        <h3>{{ m.title || '未命名会议' }}</h3>
        <p>{{ m.starts ? dayjs(m.starts).format("YYYY-MM-DD HH:mm") : "-" }} · {{ m.place }}</p>
        <div class="row">
          <small>{{ m.capacity }} 人 · {{ (m.talks || []).length }} 个议程</small>
          <button class="primary" @click="openMeeting(m.id)">查看会议 ↗</button>
        </div>
      </div>
    </article>
    <div v-if="!filteredMeetings.length" class="empty wide">
      <h3>没有匹配的会议</h3>
      <p>试试其他状态，或发布你的第一场会议。</p>
    </div>
  </div>
</template>