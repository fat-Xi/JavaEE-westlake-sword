<script setup lang="ts">
import { computed, ref } from "vue";
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { useRouter } from "vue-router";

import { FORUM_QUERY_KEY } from "api/query-key";
import { forumService } from "../../../api";
import type { forum as Forum } from "api/types";
import { useSession } from "../../../composables/use-session";
import { useImageFallback } from "@/composables/use-image-fallback";
import { EmptyState } from "shared";
import styles from "./index.module.scss";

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
const { usable: imgOf, onError: onImgError, onLoad: onImgLoad } = useImageFallback();
const usableImages = (list: string[]) => list.filter((src) => imgOf(src));

const newTopicName = ref("");

// 话题统计 + 广场运营数据现拉现用。
const { data: topicsData } = useQuery({
  queryKey: [FORUM_QUERY_KEY.TOPICS] as const,
  queryFn: () => forumService.Topics(),
});
const topics = computed(() => topicsData.value ?? []);

const { data: eventsData } = useQuery({
  queryKey: [FORUM_QUERY_KEY.EVENTS] as const,
  queryFn: () => forumService.Events(),
});
const events = computed(() => eventsData.value ?? []);

/** 待审行只拼接能解析出名称的话题与会议，解析不出即隐藏该段。 */
const topicName = (id: number) => topics.value.find((t) => t.id === id)?.name ?? "";
const eventTitle = (id: number | null) =>
  id == null ? "" : events.value.find((e) => e.id === id)?.title ?? "";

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

function openPost(id: number) {
  router.push({ name: "admin-topic-post", params: { id: String(id) } });
}

const { mutate: reviewPost, isPending: isReviewing } = useMutation({
  mutationFn: (vars: ReviewVars) =>
    forumService.ReviewPost(vars.id, { pass: vars.pass, reason: vars.reason }),
  onSuccess: async (_: void, vars: ReviewVars) => {
    await refresh();
    ElMessage.success(vars.pass ? "审核通过" : "已驳回");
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
    reason = (await ElMessageBox.prompt("填写处理说明", "处理举报")).value;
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
  if (!newTopicName.value.trim()) {
    ElMessage.error("请输入话题名称");
    return;
  }
  createTopic(newTopicName.value.trim());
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
  <div v-if="user" :class="styles.forum">
    <div :class="[styles.row, styles.heading]">
      <div>
        <span :class="styles.eyebrow">HUIXIANG · COMMUNITY</span>
        <h1>热点广场</h1>
      </div>
    </div>

    <section :class="styles.panel">
      <h2>待审帖子 / 修订 · {{ admin.pending.length }}</h2>
      <template v-if="pendingList.length">
        <article v-for="p in pendingList" :key="p.id" :class="styles.comment">
          <h3>
            {{ p.draft.title }}
            <span v-if="p.isRevision" :class="styles.tag">公开帖修改</span>
          </h3>
          <small v-if="[p.nick, topicName(p.draft.topicId), eventTitle(p.draft.eventId)].filter(Boolean).length">
            {{ [p.nick, topicName(p.draft.topicId), eventTitle(p.draft.eventId)].filter(Boolean).join(" · ") }}
          </small>
          <p :class="styles.body">{{ p.draft.body }}</p>
          <div :class="styles.images">
            <template v-for="src in p.draft.images" :key="src">
              <el-image
                v-if="imgOf(src)"
                :src="imgOf(src)"
                fit="contain"
                :preview-src-list="usableImages(p.draft.images)"
                :initial-index="usableImages(p.draft.images).indexOf(src)"
                preview-teleported
                @error="onImgError(src)"
                @load="onImgLoad($event, src)"
              />
              <div v-else :class="styles.imageBroken">图片无法显示</div>
            </template>
          </div>
          <div :class="styles.actions">
            <el-button type="primary" :disabled="isReviewing" @click="review(p.id, true)">通过并公开</el-button>
            <el-button :class="styles.danger" :disabled="isReviewing" @click="review(p.id, false)">驳回</el-button>
          </div>
        </article>
      </template>
      <EmptyState v-else description="暂无待审申请" />
    </section>

    <section :class="styles.panel">
      <h2>内容举报</h2>
      <template v-if="admin.reports.length">
        <article v-for="r in admin.reports" :key="r.id" :class="styles.comment">
          <strong>{{ r.title }}</strong>
          <p>{{ [r.reporter, r.reason].filter(Boolean).join("：") }}</p>
          <p v-if="r.comment_body" :class="styles.body">被举报评论：{{ r.comment_body }}</p>
          <div v-if="r.status === 'PENDING'" :class="styles.actions">
            <el-button @click="openPost(r.post_id)">查看内容</el-button>
            <el-button :disabled="isSettlingReport" @click="handleReport(r.id, false)">保留内容</el-button>
            <el-button :class="styles.danger" :disabled="isSettlingReport" @click="handleReport(r.id, true)">移除内容</el-button>
          </div>
          <small v-else>已处理：{{ r.decision }}</small>
        </article>
      </template>
      <p v-else :class="styles.muted">暂无举报</p>
    </section>

    <section :class="styles.panel">
      <h2>话题维护</h2>
      <el-form :class="styles.row" @submit.prevent>
        <el-input
          v-model="newTopicName"
          maxlength="30"
          placeholder="新话题名称"
        />
        <el-button type="primary" :disabled="isCreatingTopic" @click="addTopic">新增话题</el-button>
      </el-form>
      <p v-for="t in admin.topics" :key="t.name">
        {{ t.name }} · {{ t.active ? "启用" : "停用" }}
        <el-button :disabled="isSettingTopicState" @click="topicState(t.name, !t.active)">{{ t.active ? "停用" : "启用" }}</el-button>
      </p>
    </section>
  </div>
</template>