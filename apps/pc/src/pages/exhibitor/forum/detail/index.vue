<script setup lang="ts">
import { locateAndHighlight } from "@/utils/location-highlight";
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { formatDateTime } from "@/utils/datetime";
import type { FormInstance, FormRules } from "element-plus";
import { computed, nextTick, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { EmptyState, ErrorState, LoadingContainer, useStoredUrlQuery } from "shared";

import { FORUM_QUERY_KEY } from "api/query-key";
import { forumService } from "../../../../api";
import { useImageFallback } from "@/composables/use-image-fallback";
import { useSession } from "../../../../composables/use-session";
import styles from "./index.module.scss";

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

interface CommentVars {
  body: string;
  parentId: number | null;
}

const router = useRouter();
const route = useRoute();
const queryClient = useQueryClient();
const { user } = useSession();
const { usable: imgOf, onError: onImgError, onLoad: onImgLoad } = useImageFallback();

const postId = Number(route.params.id);
const commentPage = ref(1);
const replyTo = ref<number | null>(null);
const commentBody = ref("");
const commentFormRef = ref<FormInstance>();
const commentRules: FormRules = {
  body: [{ required: true, message: "请填写评论内容", trigger: "blur" }],
};

// 帖子详情现拉现用；错误态交给局部 loadError。
const {
  data: detail,
  isPending: detailPending,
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
const usableImages = computed(() => (detail.value?.images ?? []).filter((src) => imgOf(src)));

// 评论列表：commentPage 变化即触发 refetch 翻页，详情加载成功后才拉取。
const {
  data: commentsData,
  isLoading: commentsLoading,
  error: commentsError,
  refetch: refetchComments,
} = useQuery({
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
      router.push({ name: "exhibit-forum" });
    } else {
      queryClient.invalidateQueries({ queryKey: [FORUM_QUERY_KEY.POST, postId] });
    }
  },
  onError: (e: Error) => ElMessage.error(e.message),
});
function relation(id: number, kind: string, enabled: boolean) {
  if (kind === "BLOCK") {
    ElMessageBox.confirm("屏蔽后广场信息流不再显示该作者，可在我的记录中恢复。", "屏蔽作者")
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
      router.push({ name: "exhibit-forum" });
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
  onSuccess: () => ElMessage.success("举报已提交"),
  onError: (e: Error) => ElMessage.error(e.message),
});
async function report(id: number, commentId: number | null = null) {
  let reason = "";
  try {
    reason = (
      await ElMessageBox.prompt("请说明举报原因", "举报", {
        inputType: "textarea",
        inputValidator: (v: string) => {
          if (!v.trim()) return "请填写举报原因";
          if (v.length > 200) return "最多200字";
          return true;
        },
      })
    ).value;
  } catch {
    return;
  }
  if (!reason?.trim()) return;
  submitReport({ id, commentId, reason });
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
async function sendComment() {
  const valid = await commentFormRef.value?.validate().catch(() => false);
  if (!valid) return;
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
      locateAndHighlight(node);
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
  router.push({ name: "exhibit-forum" });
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
  <div v-if="user" :class="styles.forum">
    <LoadingContainer :loading="detailPending" text="正在加载帖子…">
    <template v-if="loadError">
      <ErrorState
        :error="loadError"
        btn-text="返回广场"
        @btn-click="closeDetail"
      />
    </template>

    <template v-else-if="detail">
      <el-button @click="closeDetail">← 返回广场</el-button>
      <article :class="styles.panel">
        <div :class="styles.row">
          <div :class="styles.author">
            <el-avatar :class="styles.avatar" :size="38" :src="detail.avatar || '/avatar.svg'" />
            <div>
              <strong>{{ detail.nick }}</strong>
              <span v-if="detail.author_role === 'EXHIBITOR'" :class="styles.badge">认证展商</span>
              <br v-if="detail.created" /><small v-if="detail.created">{{ formatDateTime(detail.created, true) }}</small>
            </div>
          </div>
          <div v-if="detail.user_id !== user.id" :class="styles.actions">
            <el-button
              :disabled="isRelating"
              @click="relation(detail.user_id, 'FOLLOW', !detail.following)"
            >
              {{ detail.following ? "已关注" : "＋ 关注" }}
            </el-button>
            <el-button :disabled="isRelating" @click="relation(detail.user_id, 'BLOCK', true)">
              屏蔽作者
            </el-button>
          </div>
        </div>
        <h1>{{ detail.title }}</h1>
        <span :class="styles.tag">{{ detail.topic }}</span>
        <span v-if="detail.featured" :class="styles.tag">精选</span>
        <p :class="styles.body">{{ detail.body }}</p>
        <div v-if="detail.images.length" :class="styles.images">
          <template v-for="src in detail.images" :key="src">
            <el-image
              v-if="imgOf(src)"
              :src="imgOf(src)"
              fit="contain"
              :preview-src-list="usableImages"
              :initial-index="usableImages.indexOf(src)"
              preview-teleported
              @error="onImgError(src)"
              @load="onImgLoad($event, src)"
            />
            <div v-else :class="styles.imageBroken">图片无法显示</div>
          </template>
        </div>
        <section v-if="detail.event_title" :class="styles.panel">
          <strong>关联会议：{{ detail.event_title }}</strong>
        </section>
        <div :class="styles.actions">
          <el-button :disabled="isToggling" @click="toggle(detail.id, 'LIKE', !detail.liked)">
            {{ detail.liked ? "♥ 已点赞" : "♡ 点赞" }} {{ detail.likes }}
          </el-button>
          <el-button :disabled="isToggling" @click="toggle(detail.id, 'SAVE', !detail.saved)">
            {{ detail.saved ? "已收藏" : "收藏" }}
          </el-button>
          <el-button @click="share(detail.id)">分享</el-button>
          <el-button :disabled="isReporting" @click="report(detail.id)">举报</el-button>
          <el-button :disabled="isToggling" @click="toggle(detail.id, 'HIDE', true)">不感兴趣</el-button>
        </div>
      </article>

      <section :class="styles.panel">
        <div :class="styles.row">
          <h2>评论 · {{ comments.total }}</h2>
          <el-button v-if="replyTo" @click="replyTo = null">取消回复</el-button>
        </div>
        <el-form
          ref="commentFormRef"
          :model="{ body: commentBody }"
          :rules="commentRules"
          :class="styles.form"
          label-position="top"
          @submit.prevent
        >
          <el-form-item :label="replyTo ? '回复评论' : '发表观点'" prop="body">
            <el-input
              v-model="commentBody"
              type="textarea"
              :rows="3"
              maxlength="500"
            />
          </el-form-item>
          <el-button type="primary" :disabled="isPostingComment" @click="sendComment">发布评论</el-button>
        </el-form>
        <LoadingContainer :loading="commentsLoading" text="正在加载评论…">
        <ErrorState :error="commentsError" @btn-click="refetchComments()">
        <template v-if="comments.rows.length">
          <article
            v-for="c in comments.rows"
            :key="c.id"
            :class="styles.comment"
            :id="'comment-' + c.id"
          >
            <div :class="styles.author">
              <el-avatar :class="styles.avatar" :size="38" :src="c.avatar || '/avatar.svg'" />
              <div>
                <strong>{{ c.nick }}</strong><br v-if="c.created" /><small v-if="c.created">{{ formatDateTime(c.created, true) }}</small>
              </div>
            </div>
            <small v-if="c.reply_to">回复 {{ c.reply_to }}</small>
            <p :class="styles.body">{{ c.body }}</p>
            <div :class="styles.actions">
              <el-button @click="replyTo = c.id">回复</el-button>
              <el-button @click="report(detail.id, c.id)">举报</el-button>
              <el-button v-if="c.user_id === user.id" :disabled="isRemovingComment" @click="deleteComment(c.id)">删除</el-button>
            </div>
          </article>
        </template>
        <EmptyState v-else description="暂无评论" />
        </ErrorState>
        </LoadingContainer>
        <div :class="styles.row">
          <el-button :disabled="commentPage === 1" @click="commentPage--">上一页</el-button>
          <small>第 {{ commentPage }} 页</small>
          <el-button :disabled="commentPage * 20 >= comments.total" @click="commentPage++">
            下一页
          </el-button>
        </div>
      </section>
    </template>
    <EmptyState v-else description="帖子不存在或已删除" />
    </LoadingContainer>
  </div>
</template>