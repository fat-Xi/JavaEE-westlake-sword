<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { useRouter } from "vue-router";
import { useStoredUrlQuery } from "shared";

import { FORUM_QUERY_KEY } from "api/query-key";
import dayjs from "dayjs";
import { forumService } from "../../api";
import type { forum as Forum } from "api/types";
import { useSession } from "../../composables/use-session";
import "./base.css";

interface TopicRow {
  id: number;
  name: string;
  posts: number;
  likes: number;
  comments: number;
}

interface EventRow {
  id: number;
  title: string;
}

interface FeedPost {
  id: number;
  avatar: string;
  nick: string;
  author_role: string;
  created: string;
  featured: boolean;
  pin_until: string | null;
  topic: string;
  title: string;
  body: string;
  event_id: number | null;
  event_title: string | null;
  images: string[];
  views: number;
  likes: number;
  comments: number;
  status: string;
  user_id: number;
  editing: boolean;
}

interface PostDraft {
  id?: number;
  title: string;
  body: string;
  images: string[];
  topicId: number | null;
  eventId: string | number;
}

const router = useRouter();
const queryClient = useQueryClient();
const { user } = useSession();

// 仅参会者可进入活动详情，路由守卫兜底，非 USER 点击无效。
function open(id: number) {
  const u = user.value;
  if (!u || u.role !== "USER" || u.status !== "APPROVED") return;
  router.push({ name: "event-detail", params: { id: String(id) } });
}

const view: string = "feed";

// 信息流筛选状态（变化即触发 feed refetch）。
const page = ref(1);
const sort = ref("latest");
const scope = ref("");
const topic = ref(0);
const query = ref("");
const queryInput = ref("");

// 话题列表（与 admin 页共享 queryKey 缓存）。
const { data: topicsData } = useQuery({
  queryKey: [FORUM_QUERY_KEY.TOPICS] as const,
  queryFn: () => forumService.Topics(),
});
const topics = computed<TopicRow[]>(() => topicsData.value ?? []);

const { data: feedData } = useQuery({
  queryKey: [FORUM_QUERY_KEY.FEED, page, sort, scope, topic, query] as const,
  queryFn: () =>
    forumService.Posts({
      page: page.value,
      sort: sort.value,
      scope: scope.value,
      topic: topic.value,
      q: query.value
    }),
});
const feed = computed<{ rows: FeedPost[]; total: number }>(
  () => feedData.value ?? { rows: [], total: 0 },
);
const totalPages = computed(() => Math.max(1, Math.ceil(feed.value.total / 12)));
const hotTopics = computed(() =>
  topics.value
    .filter((t) => Number(t.posts) + Number(t.likes) + Number(t.comments) > 0)
    .slice(0, 8),
);

// 编辑器状态。
const editing = ref<PostDraft>({ title: "", body: "", images: [], topicId: null, eventId: "" });
const editorOpen = ref(false);

const { data: eventsData, refetch: refetchEvents } = useQuery({
  queryKey: [FORUM_QUERY_KEY.EVENTS] as const,
  queryFn: () => forumService.Events(),
  enabled: false,
});
const events = computed<EventRow[]>(() => eventsData.value ?? []);

function go(v: string) {
  if (v === "admin") router.push({ name: "topic-admin" });
  else router.push({ name: "topic" });
}

function openPost(id: number) {
  router.push({ name: "topic-post", params: { id: String(id) } });
}

function openComment(postId: number, commentId: number) {
  router.push({
    name: "topic-post",
    params: { id: String(postId) },
    query: { comment: String(commentId) },
  });
}

function searchFeed() {
  query.value = queryInput.value.trim();
  page.value = 1;
}

function filterTopic(id: number) {
  topic.value = id;
  page.value = 1;
}

function onSortChange() {
  page.value = 1;
}

function toggleScope() {
  scope.value = scope.value ? "" : "following";
  page.value = 1;
}

async function edit(id?: number) {
  try {
    if (id) {
      const data = await queryClient.fetchQuery<Forum.ForumMine>({
        queryKey: [FORUM_QUERY_KEY.MINE] as const,
        queryFn: () => forumService.Mine(),
      });
      const p = data.posts.find((x) => x.id === id);
      if (!p) return;
      editing.value = {
        id,
        title: p.title,
        body: p.body,
        images: p.images,
        topicId: p.topic_id,
        eventId: p.event_id ?? "",
      };
    } else {
      editing.value = {
        title: "",
        body: "",
        images: [],
        topicId: topics.value[0]?.id ?? null,
        eventId: "",
      };
    }
    await refetchEvents();
    editorOpen.value = true;
  } catch (e: unknown) {
    ElMessage.error(e instanceof Error ? e.message : String(e));
  }
}

function removeImage(i: number) {
  editing.value.images.splice(i, 1);
}

async function uploadImages(e: Event) {
  const input = e.target;
  if (!(input instanceof HTMLInputElement)) return;
  const files = input.files ? [...input.files] : [];
  try {
    if (files.length + editing.value.images.length > 6) throw Error("最多6张图片");
    for (const file of files) {
      if (
        !["image/png", "image/jpeg"].includes(file.type) ||
        file.size > 5 * 1024 * 1024
      )
        throw Error("请选择5MB以内的PNG/JPEG");
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) throw Error("Canvas 2D 不可用");
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      editing.value.images.push(canvas.toDataURL("image/jpeg", 0.85));
    }
  } catch (e: unknown) {
    ElMessage.error(e instanceof Error ? e.message : String(e));
  } finally {
    input.value = "";
  }
}

const { mutate: submitPost, isPending: isSavingPost } = useMutation({
  mutationFn: () =>
    forumService.SavePost(editing.value.id ?? null, {
      title: editing.value.title,
      body: editing.value.body,
      images: editing.value.images,
      topicId: Number(editing.value.topicId),
      eventId: editing.value.eventId ? Number(editing.value.eventId) : null
    }),
  onSuccess: async () => {
    editorOpen.value = false;
    await queryClient.invalidateQueries({ queryKey: [FORUM_QUERY_KEY.FEED] });
    ElMessage.success("已提交审核");
  },
  onError: (e: Error) => ElMessage.error(e.message),
});
function savePost() {
  submitPost();
}

const { mutate: withdrawPost, isPending: isWithdrawing } = useMutation({
  mutationFn: (id: number) => forumService.WithdrawPost(id),
  onSuccess: async () => {
    await queryClient.invalidateQueries({ queryKey: [FORUM_QUERY_KEY.FEED] });
    ElMessage.success("已撤回，可修改后重新提交");
  },
  onError: (e: Error) => ElMessage.error(e.message),
});
function withdraw(id: number) {
  withdrawPost(id);
}

const { mutate: removePost, isPending: isDeleting } = useMutation({
  mutationFn: (id: number) => forumService.DeletePost(id),
  onSuccess: async () => {
    await queryClient.invalidateQueries({ queryKey: [FORUM_QUERY_KEY.FEED] });
    ElMessage.success("已删除");
  },
  onError: (e: Error) => ElMessage.error(e.message),
});
function deletePost(id: number) {
  ElMessageBox.confirm("删除帖子及其评论、收藏等关联展示？", "删除帖子")
    .then(() => removePost(id))
    .catch(() => {});
}

const { urlQuery } = useStoredUrlQuery<{
  editId: string;
  postId: string;
  commentId: string;
  forumPost: string;
}>({
  defaultValue: { editId: "", postId: "", commentId: "", forumPost: "" },
});

onMounted(() => {
  const { editId, postId, commentId, forumPost } = urlQuery.value;
  const eid = Number(editId);
  const pid = Number(postId);
  const cid = Number(commentId);
  if (eid) {
    edit(eid);
  } else if (pid) {
    if (cid) openComment(pid, cid);
    else openPost(pid);
  } else if (forumPost) {
    const id = Number(forumPost);
    if (Number.isInteger(id) && id > 0) openPost(id);
  }
});
</script>

<template>
  <div v-if="user" class="forum">
    <div class="row heading">
      <div>
        <span class="eyebrow">HUIXIANG · COMMUNITY</span>
        <h1>热点广场</h1>
        <p class="muted">分享参会见闻，交流行业观点。</p>
      </div>
      <button v-if="user.role !== 'ADMIN'" class="primary" @click="edit()">＋ 发布帖子</button>
    </div>

    <nav v-if="user.role === 'ADMIN'" class="tabs">
      <button :class="{ active: view === 'feed' }" @click="go('feed')">公开广场</button>
      <button :class="{ active: view === 'admin' }" @click="go('admin')">广场管理</button>
    </nav>

    <div class="layout">
      <div>
        <section class="panel">
          <form class="row" @submit.prevent="searchFeed">
            <input
              v-model="queryInput"
              name="q"
              style="flex: 1; min-width: 140px"
              placeholder="搜索标题或正文"
            />
            <button>搜索</button>
          </form>
          <div class="feed-filter">
            <div class="topic-buttons">
              <button :class="{ active: !topic }" @click="filterTopic(0)">全部话题</button>
              <button
                v-for="t in topics"
                :key="t.id"
                :class="{ active: topic === t.id }"
                @click="filterTopic(t.id)"
              >
                {{ t.name }}
              </button>
            </div>
            <div class="sort-buttons">
              <select aria-label="排序" v-model="sort" @change="onSortChange">
                <option value="latest">最新发布</option>
                <option value="hot">互动热度</option>
                <option value="recommend">为我推荐</option>
              </select>
              <button :class="{ active: scope === 'following' }" @click="toggleScope">
                只看关注
              </button>
            </div>
          </div>
          <small v-if="sort === 'recommend'"
            >根据兴趣标签与已读话题排序；没有记录时按最新发布展示。</small
          >
        </section>

        <article v-for="p in feed.rows" :key="p.id" class="post">
          <div class="row">
            <div class="author">
              <img class="avatar" :src="p.avatar || '/avatar.svg'" alt="头像" />
              <div>
                <strong>{{ p.nick }}</strong>
                <span v-if="p.author_role === 'EXHIBITOR'" class="badge">认证展商</span>
                <br /><small>{{ p.created ? dayjs(p.created).format("YYYY/MM/DD HH:mm:ss") : "-" }}</small>
              </div>
            </div>
            <div>
              <span v-if="p.featured" class="tag">精选</span>
              <span
                v-if="p.pin_until && new Date(p.pin_until) > new Date()"
                class="tag"
                >置顶</span
              >
              <span class="tag">{{ p.topic }}</span>
            </div>
          </div>
          <h2>{{ p.title }}</h2>
          <p class="snippet">{{ p.body }}</p>
          <p v-if="p.event_id" class="linked-meeting">
            <span class="badge">关联会议</span>
            <button class="text" @click="open(p.event_id)">{{ p.event_title }} ↗</button>
          </p>
          <div class="images">
            <img
              v-for="(src, i) in p.images.slice(0, 3)"
              :key="i"
              :src="src"
              alt="帖子图片"
              loading="lazy"
            />
          </div>
          <div class="row">
            <small>{{ p.views }} 阅读账号 · {{ p.likes }} 点赞 · {{ p.comments }} 评论</small>
            <div class="actions">
              <button v-if="p.status === 'OPEN'" @click="openPost(p.id)">查看原文</button>
              <template v-if="Number(p.user_id) === user.id">
                <button
                  v-if="p.status === 'PENDING' || p.editing"
                  :disabled="isWithdrawing"
                  @click="withdraw(p.id)"
                >
                  撤回审核
                </button>
                <button v-else @click="edit(p.id)">编辑</button>
                <button class="danger" :disabled="isDeleting" @click="deletePost(p.id)">删除</button>
              </template>
            </div>
          </div>
        </article>

        <section v-if="!feed.rows.length" class="panel empty">
          暂无匹配内容，试试其他话题或关键词。
        </section>

        <div class="row">
          <button :disabled="page <= 1" @click="page--">上一页</button>
          <small>{{ page }} / {{ totalPages }} · {{ feed.total }} 条</small>
          <button :disabled="page * 12 >= feed.total" @click="page++">下一页</button>
        </div>
      </div>

      <aside class="sidebar">
        <section class="panel">
          <h3>近7天热门话题</h3>
          <template v-if="hotTopics.length">
            <p v-for="(t, i) in hotTopics" :key="t.id">
              <button class="text" @click="filterTopic(t.id)">{{ Number(i) + 1 }}. {{ t.name }}</button>
              <br /><small>{{ t.posts }} 帖子 · {{ t.likes }} 点赞 · {{ t.comments }} 评论</small>
            </p>
          </template>
          <p v-else class="muted">暂无热门话题，欢迎分享第一条内容。</p>
        </section>
      </aside>
    </div>

    <el-dialog
      v-model="editorOpen"
      :title="editing?.id ? '修改帖子' : '发布帖子'"
      width="min(760px, 95vw)"
    >
      <p class="muted">请勿发布未获授权的会议资料；内容将由管理员审核。</p>
      <form @submit.prevent="savePost">
        <label>
          标题
          <input v-model="editing.title" maxlength="120" required />
        </label>
        <label>
          正文
          <textarea v-model="editing.body" maxlength="10000" required></textarea>
        </label>
        <label>
          话题
          <select v-model="editing.topicId" required>
            <option v-for="t in topics" :key="t.id" :value="t.id">{{ t.name }}</option>
          </select>
        </label>
        <label>
          关联会议（可选）
          <select v-model="editing.eventId">
            <option value="">不关联会议</option>
            <option v-for="e in events" :key="e.id" :value="e.id">{{ e.title }}</option>
          </select>
        </label>
        <label>
          配图（最多6张，每张5MB以内）
          <input
            type="file"
            accept="image/png,image/jpeg"
            multiple
            @change="uploadImages"
          />
        </label>
        <div class="images form-images">
          <div v-for="(src, i) in editing.images" :key="i">
            <img :src="src" alt="已选配图" />
            <button type="button" @click="removeImage(i)">移除</button>
          </div>
        </div>
        <div class="row">
          <button type="button" @click="editorOpen = false">取消</button>
          <button class="primary" :disabled="isSavingPost">提交审核</button>
        </div>
      </form>
    </el-dialog>
  </div>
</template>