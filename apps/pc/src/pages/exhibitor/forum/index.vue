<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { useRouter } from "vue-router";
import { EmptyState, ErrorState, LoadingContainer, useStoredUrlQuery } from "shared";

import { FORUM_QUERY_KEY } from "api/query-key";
import { formatDateTime } from "@/utils/datetime";
import type { FormInstance, FormRules, UploadFile } from "element-plus";
import { forumService } from "../../../api";
import type { forum as Forum } from "api/types";
import { useSession } from "../../../composables/use-session";
import { useImageFallback } from "@/composables/use-image-fallback";
import styles from "./index.module.scss";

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

const { usable: imgOf, onError: onImgError, onLoad: onImgLoad } = useImageFallback();

function visibleImages(images: string[]) {
  return images.filter((src) => imgOf(src));
}

// 信息流筛选状态（变化即触发 feed refetch）。
const page = ref(1);
const sort = ref("latest");
const scope = ref("");
const topic = ref(0);
const query = ref("");
const queryInput = ref("");

// 话题列表（与 admin 页共享 queryKey 缓存）。
const {
  data: topicsData,
  isPending: topicsPending,
  error: topicsError,
  refetch: refetchTopics,
} = useQuery({
  queryKey: [FORUM_QUERY_KEY.TOPICS] as const,
  queryFn: () => forumService.Topics(),
});
const topics = computed<TopicRow[]>(() => topicsData.value ?? []);

const {
  data: feedData,
  isPending: feedPending,
  error: feedError,
  refetch: refetchFeed,
} = useQuery({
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
const hotTopics = computed(() =>
  topics.value
    .filter((t) => Number(t.posts) + Number(t.likes) + Number(t.comments) > 0)
    .slice(0, 8),
);

// 编辑器状态。
const editing = ref<PostDraft>({ title: "", body: "", images: [], topicId: null, eventId: "" });
const editorOpen = ref(false);
// 弹层内写失败的错误位：弹层不关闭时用户视线仍在弹层内，不能只靠页面顶部 toast。
const postError = ref("");
const postFormRef = ref<FormInstance>();
const postRules: FormRules = {
  title: [{ required: true, message: "请填写标题", trigger: "blur" }],
  body: [{ required: true, message: "请填写正文", trigger: "blur" }],
  topicId: [{ required: true, message: "请选择话题", trigger: "change" }],
};

const { data: eventsData, refetch: refetchEvents } = useQuery({
  queryKey: [FORUM_QUERY_KEY.EVENTS] as const,
  queryFn: () => forumService.Events(),
  enabled: false,
});
const events = computed<EventRow[]>(() => eventsData.value ?? []);

function openPost(id: number) {
  router.push({ name: "exhibit-forum-post", params: { id: String(id) } });
}

function openComment(postId: number, commentId: number) {
  router.push({
    name: "exhibit-forum-post",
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

async function onImagesChange(uploadFile: UploadFile) {
  const file = uploadFile.raw;
  if (!file) return;
  try {
    if (editing.value.images.length >= 6) throw Error("最多6张图片");
    if (
      !["image/png", "image/jpeg"].includes(file.type) ||
      file.size > 5 * 1024 * 1024
    )
      throw Error("请选择5MB以内的PNG/JPEG");
    const bitmap = await createImageBitmap(file);
    if (bitmap.width < 64 || bitmap.height < 64) {
      bitmap.close();
      throw Error("图片尺寸过小，请选择不小于 64×64 的图片");
    }
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error("Canvas 2D 不可用");
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    editing.value.images.push(canvas.toDataURL("image/jpeg", 0.85));
  } catch (e: unknown) {
    ElMessage.error(e instanceof Error ? e.message : String(e));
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
  onError: (e: Error) => {
    postError.value = e.message;
  },
});
async function savePost() {
  const valid = await postFormRef.value?.validate().catch(() => false);
  if (!valid) return;
  postError.value = "";
  submitPost();
}

const { mutate: withdrawPost, isPending: isWithdrawing } = useMutation({
  mutationFn: (id: number) => forumService.WithdrawPost(id),
  onSuccess: async () => {
    await queryClient.invalidateQueries({ queryKey: [FORUM_QUERY_KEY.FEED] });
    ElMessage.success("已撤回");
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
  <div v-if="user" :class="styles.forum">
    <div :class="[styles.row, styles.heading]">
      <div>
        <span :class="styles.eyebrow">HUIXIANG · COMMUNITY</span>
        <h1>热点广场</h1>
        <p :class="styles.muted">分享参会见闻，交流行业观点。</p>
      </div>
      <el-button type="primary" @click="edit()">＋ 发布帖子</el-button>
    </div>

    <div :class="styles.layout">
      <div>
        <section :class="styles.panel">
          <el-form :class="styles.row" @submit.prevent>
            <el-input
              v-model="queryInput"
              name="q"
              placeholder="搜索标题或正文"
              clearable
              @keyup.enter="searchFeed"
            >
              <template #append>
                <el-button @click="searchFeed">搜索</el-button>
              </template>
            </el-input>
          </el-form>
          <div :class="styles.feedFilter">
            <div :class="styles.topicButtons">
              <el-button :class="!topic ? styles.active : ''" @click="filterTopic(0)">全部话题</el-button>
              <template v-if="!topicsPending && !topicsError">
                <el-button
                  v-for="t in topics"
                  :key="t.id"
                  :class="topic === t.id ? styles.active : ''"
                  @click="filterTopic(t.id)"
                >
                  {{ t.name }}
                </el-button>
              </template>
              <el-text v-else-if="topicsPending" type="info">话题加载中…</el-text>
              <el-text v-else type="danger">话题加载失败，<el-button link type="primary" @click="refetchTopics()">重试</el-button></el-text>
            </div>
            <div :class="styles.sortButtons">
              <el-select aria-label="排序" v-model="sort" @change="onSortChange">
                <el-option label="最新发布" value="latest" />
                <el-option label="互动热度" value="hot" />
                <el-option label="为我推荐" value="recommend" />
              </el-select>
              <el-button :class="scope === 'following' ? styles.active : ''" @click="toggleScope">
                只看关注
              </el-button>
            </div>
          </div>
        </section>

        <LoadingContainer :loading="feedPending" text="正在加载帖子…">
        <ErrorState :error="feedError" @btn-click="refetchFeed()">
        <article v-for="p in feed.rows" :key="p.id" :class="styles.post">
          <div :class="styles.row">
            <div :class="styles.author">
              <el-avatar :class="styles.avatar" :size="38" :src="p.avatar || '/avatar.svg'" />
              <div>
                <strong>{{ p.nick }}</strong>
                <span v-if="p.author_role === 'EXHIBITOR'" :class="styles.badge">认证展商</span>
                <br v-if="p.created" /><small v-if="p.created">{{ formatDateTime(p.created, true) }}</small>
              </div>
            </div>
            <div>
              <span v-if="p.featured" :class="styles.tag">精选</span>
              <span
                v-if="p.pin_until && new Date(p.pin_until) > new Date()"
                :class="styles.tag"
                >置顶</span
              >
              <span :class="styles.tag">{{ p.topic }}</span>
            </div>
          </div>
          <h2>{{ p.title }}</h2>
          <p :class="styles.snippet">{{ p.body }}</p>
          <p v-if="p.event_title">
            <span :class="styles.badge">关联会议</span>
            <span>{{ p.event_title }}</span>
          </p>
          <div v-if="visibleImages(p.images).length" :class="styles.images">
            <el-image
              v-for="(src, i) in visibleImages(p.images).slice(0, 3)"
              :key="src"
              :src="src"
              fit="cover"
              loading="lazy"
              :preview-src-list="visibleImages(p.images)"
              :initial-index="i"
              preview-teleported
              @error="onImgError(src)"
              @load="onImgLoad($event, src)"
            />
          </div>
          <div :class="styles.row">
            <small>{{ p.views }} 阅读 · {{ p.likes }} 点赞 · {{ p.comments }} 评论</small>
            <div :class="styles.actions">
              <el-button v-if="p.status === 'OPEN'" @click="openPost(p.id)">查看原文</el-button>
              <template v-if="Number(p.user_id) === user.id">
                <el-button
                  v-if="p.status === 'PENDING' || p.editing"
                  :disabled="isWithdrawing"
                  @click="withdraw(p.id)"
                >
                  撤回审核
                </el-button>
                <el-button v-else @click="edit(p.id)">编辑</el-button>
                <el-button :class="styles.danger" :disabled="isDeleting" @click="deletePost(p.id)">删除</el-button>
              </template>
            </div>
          </div>
        </article>

        <EmptyState
          v-if="!feed.rows.length"
          description="暂无匹配内容"
        />

        <div :class="styles.row">
          <el-pagination
            v-model:current-page="page"
            :page-size="12"
            :total="feed.total"
            layout="prev, pager, next"
          />
          <small>{{ feed.total }} 条</small>
        </div>
        </ErrorState>
        </LoadingContainer>
      </div>

      <aside :class="styles.sidebar">
        <section :class="styles.panel">
          <h3>近7天热门话题</h3>
          <template v-if="topicsError">
            <p :class="styles.muted">热门话题加载失败，<el-button link type="primary" @click="refetchTopics()">重试</el-button></p>
          </template>
          <template v-else-if="hotTopics.length">
            <p v-for="(t, i) in hotTopics" :key="t.id">
              <el-button :class="styles.text" @click="filterTopic(t.id)">{{ Number(i) + 1 }}. {{ t.name }}</el-button>
              <br /><small>{{ t.posts }} 帖子 · {{ t.likes }} 点赞 · {{ t.comments }} 评论</small>
            </p>
          </template>
          <p v-else :class="styles.muted">暂无热门话题</p>
        </section>
      </aside>
    </div>

    <el-dialog
      v-model="editorOpen"
      :title="editing?.id ? '修改帖子' : '发布帖子'"
      width="min(760px, 95vw)"
    >
      <el-alert
        v-if="postError"
        type="error"
        :title="postError"
        show-icon
        closable
        @close="postError = ''"
      />
      <el-form
        ref="postFormRef"
        :model="editing"
        :rules="postRules"
        :class="styles.form"
        label-position="top"
        @submit.prevent
      >
        <el-form-item label="标题" prop="title">
          <el-input v-model="editing.title" maxlength="120" />
        </el-form-item>
        <el-form-item label="正文" prop="body">
          <el-input
            v-model="editing.body"
            type="textarea"
            maxlength="10000"
            :autosize="{ minRows: 5 }"
          />
        </el-form-item>
        <el-form-item label="话题" prop="topicId">
          <el-select v-model="editing.topicId" placeholder="请选择话题">
            <el-option v-for="t in topics" :key="t.id" :value="t.id" :label="t.name" />
          </el-select>
        </el-form-item>
        <el-form-item label="关联会议">
          <el-select v-model="editing.eventId" placeholder="不关联会议">
            <el-option value="" label="不关联会议" />
            <el-option v-for="e in events" :key="e.id" :value="e.id" :label="e.title" />
          </el-select>
        </el-form-item>
        <el-form-item label="配图">
          <el-upload
            :auto-upload="false"
            :show-file-list="false"
            multiple
            accept="image/png,image/jpeg"
            :on-change="onImagesChange"
          >
            <el-button>选择图片</el-button>
            <template #tip>
              <div>最多 6 张，每张不超过 5MB</div>
            </template>
          </el-upload>
        </el-form-item>
        <div :class="[styles.images, styles.formImages]">
          <div v-for="(src, i) in editing.images" :key="src">
            <el-image
              v-if="imgOf(src)"
              :src="src"
              fit="cover"
              @error="onImgError(src)"
              @load="onImgLoad($event, src)"
            />
            <div v-else :class="styles.imageBroken">图片无法显示</div>
            <el-button text type="danger" @click="removeImage(i)">移除</el-button>
          </div>
        </div>
        <div :class="styles.row">
          <el-button @click="editorOpen = false">取消</el-button>
          <el-button type="primary" :disabled="isSavingPost" @click="savePost">提交审核</el-button>
        </div>
      </el-form>
    </el-dialog>
  </div>
</template>