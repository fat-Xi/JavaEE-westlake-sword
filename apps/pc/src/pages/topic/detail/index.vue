<script setup lang="ts">
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import dayjs from "dayjs";
import { computed, nextTick, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useStoredUrlQuery } from "shared";

import { FORUM_QUERY_KEY } from "api/query-key";
import { forumService } from "../../../api";
import { useSession } from "../../../composables/use-session";
import "../base.css";

interface RelationVars {
  id: number;
  kind: string;
  enabled: boolean;
}

interface ReportVars {
  id: number;
  commentId: number | null;
  reason: string;
}

interface ModerateVars {
  id: number;
  data: {
    remove: boolean;
    reason: string;
    featured: boolean;
    pinUntil: string | null;
  };
}

interface CommentVars {
  body: string;
  parentId: number | null;
}

const router = useRouter();
const route = useRoute();
const queryClient = useQueryClient();
const { user } = useSession();

// 仅参会者可进入活动详情，路由守卫兜底，非 USER 点击无效。
function open(id: number) {
  const u = user.value;
  if (!u || u.role !== "USER" || u.status !== "APPROVED") return;
  router.push({ name: "event-detail", params: { id: String(id) } });
}

const postId = Number(route.params.id);
const commentPage = ref(1);
const replyTo = ref<number | null>(null);
const commentBody = ref("");

// 帖子详情现拉现用；错误态交给局部 loadError。
const {
  data: detail,
  isError: detailIsError,
  error: detailError,
} = useQuery({
  queryKey: [FORUM_QUERY_KEY.POST, postId] as const,
  queryFn: () => forumService.Post(postId),
});
const loadError = computed(() =>
  detailIsError.value
    ? detailError.value?.message ?? "帖子暂不可查看"
    : "",
);

// 评论列表：commentPage 变化即触发 refetch 翻页，详情加载成功后才拉取。
const { data: commentsData } = useQuery({
  queryKey: [FORUM_QUERY_KEY.COMMENTS, postId, commentPage] as const,
  queryFn: () => forumService.Comments(postId, commentPage.value),
  enabled: computed(() => !!detail.value),
});
const comments = computed(() => commentsData.value ?? { rows: [], total: 0 });

const { mutate: setRelation, isPending: isRelating } = useMutation({
  mutationFn: (vars: RelationVars) =>
    forumService.SetRelation(vars.id, { kind: vars.kind, enabled: vars.enabled }),
  onSuccess: (_, vars) => {
    if (vars.kind === "BLOCK") {
      router.push({ name: "topic" });
    } else {
      queryClient.invalidateQueries({ queryKey: [FORUM_QUERY_KEY.POST, postId] });
    }
  },
  onError: (e: Error) => ElMessage.error(e.message),
});
function relation(id: number, kind: string, enabled: boolean) {
  if (kind === "BLOCK") {
    ElMessageBox.confirm(
      "屏蔽后广场信息流不再显示该作者，可在我的记录中恢复。",
      "屏蔽作者",
    )
      .then(() => setRelation({ id, kind, enabled }))
      .catch(() => {});
  } else {
    setRelation({ id, kind, enabled });
  }
}

const { mutate: toggleAction, isPending: isToggling } = useMutation({
  mutationFn: (vars: RelationVars) =>
    forumService.PostAction(vars.id, { kind: vars.kind, enabled: vars.enabled }),
  onSuccess: (_, vars) => {
    if (vars.kind === "HIDE") {
      router.push({ name: "topic" });
    } else {
      queryClient.invalidateQueries({ queryKey: [FORUM_QUERY_KEY.POST, postId] });
    }
  },
  onError: (e: Error) => ElMessage.error(e.message),
});
function toggle(id: number, kind: string, enabled: boolean) {
  toggleAction({ id, kind, enabled });
}

async function share(id: number) {
  const url = location.origin + "/?forumPost=" + id;
  try {
    await navigator.clipboard.writeText(url);
    ElMessage.success("帖子链接已复制");
  } catch {
    await ElMessageBox.prompt("复制失败，请手动复制链接", "复制帖子链接", {
      inputValue: url,
    }).catch(() => {});
  }
}

const { mutate: submitReport, isPending: isReporting } = useMutation({
  mutationFn: (vars: ReportVars) =>
    forumService.ReportPost(vars.id, {
      reason: vars.reason,
      commentId: vars.commentId
    }),
  onSuccess: () => ElMessage.success("举报已提交，等待管理员处理"),
  onError: (e: Error) => ElMessage.error(e.message),
});
async function report(id: number, commentId: number | null = null) {
  let reason = "";
  try {
    reason = (await ElMessageBox.prompt("请说明举报原因（最多200字）", "举报")).value;
  } catch {
    return;
  }
  if (!reason?.trim()) return;
  submitReport({ id, commentId, reason });
}

const { mutate: moderatePost, isPending: isModerating } = useMutation({
  mutationFn: (vars: ModerateVars) => forumService.ModeratePost(vars.id, vars.data),
  onSuccess: async () => {
    await queryClient.invalidateQueries({ queryKey: [FORUM_QUERY_KEY.ADMIN] });
    await queryClient.invalidateQueries({ queryKey: [FORUM_QUERY_KEY.POST, postId] });
    router.push({ name: "topic-admin" });
  },
  onError: (e: Error) => ElMessage.error(e.message),
});
async function moderate(id: number, remove: boolean) {
  const data: ModerateVars["data"] = { remove, reason: "", featured: false, pinUntil: null };
  if (remove) {
    try {
      data.reason = (await ElMessageBox.prompt("移除原因", "移除帖子")).value;
    } catch {
      return;
    }
    if (!data.reason?.trim()) return;
  } else {
    try {
      await ElMessageBox.confirm("设为精选？取消则为普通内容", "设为精选");
      data.featured = true;
    } catch {
      data.featured = false;
    }
    let days;
    try {
      days = (
        await ElMessageBox.prompt("置顶天数：0取消置顶，1至30天", "置顶", {
          inputValue: "0",
        })
      ).value;
    } catch {
      return;
    }
    const n = Number(days);
    if (!Number.isInteger(n) || n < 0 || n > 30) {
      ElMessage.error("请输入0至30");
      return;
    }
    if (n) {
      data.pinUntil = dayjs(Date.now() + n * 86400000).format("YYYY-MM-DDTHH:mm:ss");
    }
  }
  moderatePost({ id, data });
}

const { mutate: postComment, isPending: isPostingComment } = useMutation({
  mutationFn: (vars: CommentVars) =>
    forumService.AddComment(postId, { body: vars.body, parentId: vars.parentId }),
  onSuccess: async () => {
    replyTo.value = null;
    commentPage.value = 1;
    commentBody.value = "";
    await queryClient.invalidateQueries({ queryKey: [FORUM_QUERY_KEY.COMMENTS, postId] });
    await queryClient.invalidateQueries({ queryKey: [FORUM_QUERY_KEY.POST, postId] });
    ElMessage.success("评论已发布");
  },
  onError: (e: Error) => ElMessage.error(e.message),
});
function sendComment() {
  postComment({ body: commentBody.value, parentId: replyTo.value });
}

const { mutate: removeComment, isPending: isRemovingComment } = useMutation({
  mutationFn: (id: number) => forumService.DeleteComment(id),
  onSuccess: async () => {
    await queryClient.invalidateQueries({ queryKey: [FORUM_QUERY_KEY.COMMENTS, postId] });
  },
  onError: (e: Error) => ElMessage.error(e.message),
});
function deleteComment(id: number) {
  ElMessageBox.confirm("删除自己的这条评论？", "删除评论")
    .then(() => removeComment(id))
    .catch(() => {});
}

async function locateComment(postId: number, commentId: number) {
  let pageNo = 1;
  while (pageNo <= 50) {
    const data = await queryClient.fetchQuery({
      queryKey: [FORUM_QUERY_KEY.COMMENTS, postId, pageNo],
      queryFn: () => forumService.Comments(postId, pageNo),
    });
    if (!data.rows?.length) break;
    if (data.rows.some((c) => c.id === commentId)) {
      queryClient.setQueryData([FORUM_QUERY_KEY.COMMENTS, postId, pageNo], data);
      commentPage.value = pageNo;
      await nextTick();
      const node = document.getElementById("comment-" + commentId);
      node?.scrollIntoView({ block: "center" });
      node?.animate(
        [{ background: "#ece4ff" }, { background: "transparent" }],
        { duration: 1800, iterations: 2 },
      );
      break;
    }
    pageNo++;
  }
}

function closeDetail() {
  router.push({ name: "topic" });
}

const { urlQuery } = useStoredUrlQuery<{ comment: string }>({
  defaultValue: { comment: "" },
});

onMounted(() => {
  const cid = Number(urlQuery.value.comment);
  if (cid) locateComment(postId, cid);
});
</script>

<template>
  <div v-if="user" class="forum">
    <template v-if="loadError">
      <section class="panel empty">
        <h2>帖子暂不可查看</h2>
        <p>{{ loadError }}</p>
        <button @click="closeDetail">返回广场</button>
      </section>
    </template>

    <template v-else-if="detail">
      <button @click="closeDetail">← 返回广场</button>
      <article class="panel detail">
        <div class="row">
          <div class="author">
            <img class="avatar" :src="detail.avatar || '/avatar.svg'" alt="头像" />
            <div>
              <strong>{{ detail.nick }}</strong>
              <span v-if="detail.author_role === 'EXHIBITOR'" class="badge">认证展商</span>
              <br /><small>{{ detail.created ? dayjs(detail.created).format("YYYY/MM/DD HH:mm:ss") : "-" }}</small>
            </div>
          </div>
          <div v-if="detail.user_id !== user.id" class="actions">
            <button
              :disabled="isRelating"
              @click="relation(detail.user_id, 'FOLLOW', !detail.following)"
            >
              {{ detail.following ? "已关注" : "＋ 关注" }}
            </button>
            <button :disabled="isRelating" @click="relation(detail.user_id, 'BLOCK', true)">
              屏蔽作者
            </button>
          </div>
        </div>
        <h1>{{ detail.title }}</h1>
        <span class="tag">{{ detail.topic }}</span>
        <span v-if="detail.featured" class="tag">精选</span>
        <p class="body">{{ detail.body }}</p>
        <div class="images">
          <a
            v-for="(src, i) in detail.images"
            :key="i"
            :href="src"
            target="_blank"
            rel="noopener"
          >
            <img :src="src" alt="帖子配图" />
          </a>
        </div>
        <section v-if="detail.event_id" class="panel">
          <strong>关联会议：{{ detail.event_title }}</strong>
          <p class="muted">会议服务仍受原报名审核限制。</p>
          <button @click="open(detail.event_id)">查看会议 →</button>
        </section>
        <div class="actions">
          <button :disabled="isToggling" @click="toggle(detail.id, 'LIKE', !detail.liked)">
            {{ detail.liked ? "♥ 已点赞" : "♡ 点赞" }} {{ detail.likes }}
          </button>
          <button :disabled="isToggling" @click="toggle(detail.id, 'SAVE', !detail.saved)">
            {{ detail.saved ? "已收藏" : "收藏" }}
          </button>
          <button @click="share(detail.id)">分享</button>
          <button :disabled="isReporting" @click="report(detail.id)">举报</button>
          <button :disabled="isToggling" @click="toggle(detail.id, 'HIDE', true)">不感兴趣</button>
          <template v-if="user.role === 'ADMIN'">
            <button :disabled="isModerating" @click="moderate(detail.id, false)">精选 / 置顶</button>
            <button class="danger" :disabled="isModerating" @click="moderate(detail.id, true)">移除帖子</button>
          </template>
        </div>
      </article>

      <section class="panel">
        <div class="row">
          <h2>评论 · {{ comments.total }}</h2>
          <button v-if="replyTo" @click="replyTo = null">取消回复</button>
        </div>
        <form v-if="user.role !== 'ADMIN'" @submit.prevent="sendComment">
          <label>
            {{ replyTo ? "回复评论#" + replyTo : "发表观点" }}
            <textarea
              v-model="commentBody"
              maxlength="500"
              required
              placeholder="友善交流，尊重不同观点"
            ></textarea>
          </label>
          <button class="primary" :disabled="isPostingComment">发布评论</button>
        </form>
        <template v-if="comments.rows.length">
          <article
            v-for="c in comments.rows"
            :key="c.id"
            class="comment"
            :id="'comment-' + c.id"
          >
            <div class="author">
              <img class="avatar" :src="c.avatar || '/avatar.svg'" alt="头像" />
              <div>
                <strong>{{ c.nick }}</strong><br /><small>{{ c.created ? dayjs(c.created).format("YYYY/MM/DD HH:mm:ss") : "-" }}</small>
              </div>
            </div>
            <small v-if="c.reply_to">回复 {{ c.reply_to }}</small>
            <p class="body">{{ c.body }}</p>
            <div class="actions">
              <button @click="replyTo = c.id">回复</button>
              <button @click="report(detail.id, c.id)">举报</button>
              <button v-if="c.user_id === user.id" :disabled="isRemovingComment" @click="deleteComment(c.id)">删除</button>
            </div>
          </article>
        </template>
        <p v-else class="empty">还没有评论，来分享你的观点。</p>
        <div class="row">
          <button :disabled="commentPage === 1" @click="commentPage--">上一页</button>
          <small>第 {{ commentPage }} 页</small>
          <button :disabled="commentPage * 20 >= comments.total" @click="commentPage++">
            下一页
          </button>
        </div>
      </section>
    </template>
  </div>
</template>