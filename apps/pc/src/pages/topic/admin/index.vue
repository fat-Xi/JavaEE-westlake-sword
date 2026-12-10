<script setup lang="ts">
import { computed, ref } from "vue";
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { useRouter } from "vue-router";

import { FORUM_QUERY_KEY } from "api/query-key";
import { forumService } from "../../../api";
import type { forum as Forum } from "api/types";
import { useSession } from "../../../composables/use-session";
import "../base.css";

interface ReviewVars {
  id: number;
  pass: boolean;
  reason: string;
}

interface ReportVars {
  id: number;
  remove: boolean;
  reason: string;
}

interface TopicVars {
  name: string;
  active: boolean;
}

const router = useRouter();
const queryClient = useQueryClient();
const { user } = useSession();

const view: string = "admin";
const newTopicName = ref("");

// 话题统计 + 广场运营数据现拉现用。
const { data: topicsData } = useQuery({
  queryKey: [FORUM_QUERY_KEY.TOPICS] as const,
  queryFn: () => forumService.Topics(),
});
const topics = computed(() => topicsData.value ?? []);

const { data: adminData } = useQuery({
  queryKey: [FORUM_QUERY_KEY.ADMIN] as const,
  queryFn: () => forumService.Admin(),
});
const admin = computed<Forum.ForumAdmin>(
  () =>
    adminData.value ?? {
      stats: { posts: 0, authors: 0, comments: 0, likes: 0, saves: 0, reports: 0 },
      pending: [],
      reports: [],
      topics: [],
    },
);

const pendingList = computed(() =>
  (admin.value.pending ?? []).map((p) => {
    const d = p.draft || {
      title: p.title,
      body: p.body,
      images: p.images,
      topicId: p.topic_id,
      eventId: p.event_id,
    };
    return { id: p.id, nick: p.nick, isRevision: !!p.draft, draft: d };
  }),
);

async function refresh() {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: [FORUM_QUERY_KEY.TOPICS] }),
    queryClient.invalidateQueries({ queryKey: [FORUM_QUERY_KEY.ADMIN] }),
  ]);
}

function go(v: string) {
  if (v === "admin") router.push({ name: "topic-admin" });
  else router.push({ name: "topic" });
}

function openPost(id: number) {
  router.push({ name: "topic-post", params: { id: String(id) } });
}

const { mutate: reviewPost, isPending: isReviewing } = useMutation({
  mutationFn: (vars: ReviewVars) =>
    forumService.ReviewPost(vars.id, { pass: vars.pass, reason: vars.reason }),
  onSuccess: async () => {
    await refresh();
    ElMessage.success("审核完成，已通知作者");
  },
  onError: (e: Error) => ElMessage.error(e.message),
});
async function review(id: number, pass: boolean) {
  let reason = "";
  if (!pass) {
    try {
      reason = (await ElMessageBox.prompt("请输入驳回原因", "驳回")).value;
    } catch {
      return;
    }
  }
  if (!pass && !reason?.trim()) return;
  reviewPost({ id, pass, reason });
}

const { mutate: settleReport, isPending: isSettlingReport } = useMutation({
  mutationFn: (vars: ReportVars) =>
    forumService.ResolveReport(vars.id, { remove: vars.remove, reason: vars.reason }),
  onSuccess: async () => {
    await refresh();
  },
  onError: (e: Error) => ElMessage.error(e.message),
});
async function handleReport(id: number, remove: boolean) {
  let reason = "";
  try {
    reason = (await ElMessageBox.prompt("填写处理说明，将通知相关用户", "处理举报")).value;
  } catch {
    return;
  }
  if (!reason?.trim()) return;
  settleReport({ id, remove, reason });
}

const { mutate: createTopic, isPending: isCreatingTopic } = useMutation({
  mutationFn: (name: string) => forumService.SaveTopic({ name, active: true }),
  onSuccess: async () => {
    newTopicName.value = "";
    await refresh();
  },
  onError: (e: Error) => ElMessage.error(e.message),
});
function addTopic() {
  createTopic(newTopicName.value);
}

const { mutate: setTopicState, isPending: isSettingTopicState } = useMutation({
  mutationFn: (vars: TopicVars) =>
    forumService.SaveTopic({ name: vars.name, active: vars.active }),
  onSuccess: async () => {
    await refresh();
  },
  onError: (e: Error) => ElMessage.error(e.message),
});
function topicState(name: string, active: boolean) {
  setTopicState({ name, active });
}
</script>

<template>
  <div v-if="user" class="forum">
    <div class="row heading">
      <div>
        <span class="eyebrow">HUIXIANG · COMMUNITY</span>
        <h1>热点广场</h1>
        <p class="muted">分享参会见闻，交流行业观点。</p>
      </div>
    </div>

    <nav class="tabs">
      <button :class="{ active: view === 'feed' }" @click="go('feed')">公开广场</button>
      <button :class="{ active: view === 'admin' }" @click="go('admin')">广场管理</button>
    </nav>

    <section class="panel">
      <h2>广场运营</h2>
      <div class="metrics">
        <div><small>公开帖子</small><strong>{{ admin.stats.posts }}</strong></div>
        <div><small>发帖账号</small><strong>{{ admin.stats.authors }}</strong></div>
        <div><small>评论</small><strong>{{ admin.stats.comments }}</strong></div>
        <div><small>点赞</small><strong>{{ admin.stats.likes }}</strong></div>
        <div><small>收藏</small><strong>{{ admin.stats.saves }}</strong></div>
        <div><small>待处理举报</small><strong>{{ admin.stats.reports }}</strong></div>
      </div>
      <h3>话题互动分布 · 最近7天</h3>
      <p v-for="t in topics" :key="t.id">
        {{ t.name }}：{{ t.posts }} 帖子 / {{ t.likes }} 赞 / {{ t.comments }} 评论
      </p>
    </section>

    <section class="panel">
      <h2>待审帖子 / 修订 · {{ admin.pending.length }}</h2>
      <template v-if="pendingList.length">
        <article v-for="p in pendingList" :key="p.id" class="comment">
          <h3>
            {{ p.draft.title }}
            <span v-if="p.isRevision" class="tag">公开帖修改</span>
          </h3>
          <small>
            {{ p.nick }} · 话题#{{ p.draft.topicId }} ·
            {{ p.draft.eventId ? "关联会议#" + p.draft.eventId : "不关联会议" }}
          </small>
          <p class="body">{{ p.draft.body }}</p>
          <div class="images">
            <img
              v-for="(src, i) in p.draft.images"
              :key="i"
              :src="src"
              alt="待审核配图"
            />
          </div>
          <div class="actions">
            <button class="primary" :disabled="isReviewing" @click="review(p.id, true)">通过并公开</button>
            <button class="danger" :disabled="isReviewing" @click="review(p.id, false)">驳回</button>
          </div>
        </article>
      </template>
      <p v-else class="empty">暂无待审申请</p>
    </section>

    <section class="panel">
      <h2>内容举报</h2>
      <template v-if="admin.reports.length">
        <article v-for="r in admin.reports" :key="r.id" class="comment">
          <strong>{{ r.title }} {{ r.comment_id ? "· 评论#" + r.comment_id : "" }}</strong>
          <p>{{ r.reporter }}：{{ r.reason }}</p>
          <p v-if="r.comment_body" class="body">被举报评论：{{ r.comment_body }}</p>
          <div v-if="r.status === 'PENDING'" class="actions">
            <button @click="openPost(r.post_id)">查看内容</button>
            <button :disabled="isSettlingReport" @click="handleReport(r.id, false)">保留内容</button>
            <button class="danger" :disabled="isSettlingReport" @click="handleReport(r.id, true)">移除内容</button>
          </div>
          <small v-else>已处理：{{ r.decision }}</small>
        </article>
      </template>
      <p v-else class="muted">暂无举报</p>
    </section>

    <section class="panel">
      <h2>话题维护</h2>
      <form class="row" @submit.prevent="addTopic">
        <input
          v-model="newTopicName"
          maxlength="30"
          placeholder="新话题名称"
          required
        />
        <button :disabled="isCreatingTopic">新增话题</button>
      </form>
      <p v-for="t in admin.topics" :key="t.name">
        {{ t.name }} · {{ t.active ? "启用" : "停用" }}
        <button :disabled="isSettingTopicState" @click="topicState(t.name, !t.active)">{{ t.active ? "停用" : "启用" }}</button>
      </p>
    </section>
  </div>
</template>