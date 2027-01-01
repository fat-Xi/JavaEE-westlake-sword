<script setup lang="ts">
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { formatDateTime, formatMonthDay } from "@/utils/datetime";
import dayjs from "dayjs";
import { computed, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { EmptyState, ErrorState } from "shared";

import { FORUM_QUERY_KEY } from "api/query-key";
import { forumService } from "../../../../api";
import { useImageFallback } from "@/composables/use-image-fallback";
import { useSession } from "../../../../composables/use-session";
import styles from "./index.module.scss";

interface ModerateVars {
  id: number;
  data: {
    remove: boolean;
    reason: string;
    featured: boolean;
    pinUntil: string | null;
  };
  result: string;
}

const router = useRouter();
const route = useRoute();
const queryClient = useQueryClient();
const { user } = useSession();
const { usable: imgOf, onError: onImgError, onLoad: onImgLoad } = useImageFallback();

const postId = Number(route.params.id);
const commentPage = ref(1);

const {
  data: detail,
  isError: detailIsError,
  error: detailError,
} = useQuery({
  queryKey: [FORUM_QUERY_KEY.POST, postId] as const,
  queryFn: () => forumService.Post(postId),
});
const loadError = computed(() =>
  detailIsError.value ? detailError.value?.message ?? "帖子暂不可查看" : "",
);
const usableImages = computed(() => (detail.value?.images ?? []).filter((src) => imgOf(src)));

const { data: commentsData } = useQuery({
  queryKey: [FORUM_QUERY_KEY.COMMENTS, postId, commentPage] as const,
  queryFn: () => forumService.Comments(postId, commentPage.value),
  enabled: computed(() => !!detail.value),
});
const comments = computed(() => commentsData.value ?? { rows: [], total: 0 });

const { mutate: moderatePost, isPending: isModerating } = useMutation({
  mutationFn: (vars: ModerateVars) =>
    forumService.ModeratePost(vars.id, vars.data),
  onSuccess: async (_data, vars) => {
    await queryClient.invalidateQueries({ queryKey: [FORUM_QUERY_KEY.ADMIN] });
    await queryClient.invalidateQueries({ queryKey: [FORUM_QUERY_KEY.POST, postId] });
    ElMessage.success(vars.result);
    if (vars.data.remove) router.push({ name: "admin-topic" });
  },
  onError: (e: Error) => ElMessage.error(e.message),
});
function moderate(data: ModerateVars["data"], result: string) {
  if (!detail.value) return;
  moderatePost({ id: detail.value.id, data, result });
}
function toggleFeatured() {
  if (!detail.value) return;
  moderate(
    {
      remove: false,
      reason: "",
      featured: !detail.value.featured,
      pinUntil: detail.value.pin_until,
    },
    detail.value.featured ? "已取消精选" : "已设为精选",
  );
}
async function togglePin() {
  if (!detail.value) return;
  if (detail.value.pin_until) {
    moderate(
      { remove: false, reason: "", featured: detail.value.featured, pinUntil: null },
      "已取消置顶",
    );
    return;
  }
  let days: string;
  try {
    days = (
      await ElMessageBox.prompt("请输入置顶天数", "置顶", {
        inputValue: "7",
        inputValidator: (v: string) => {
          const n = Number(v);
          return (
            (Number.isInteger(n) && n >= 1 && n <= 30) || "请输入 1 至 30 天"
          );
        },
      })
    ).value;
  } catch {
    return;
  }
  moderate(
    {
      remove: false,
      reason: "",
      featured: detail.value.featured,
      pinUntil: dayjs(Date.now() + Number(days) * 86400000).format(
        "YYYY-MM-DDTHH:mm:ss",
      ),
    },
    `已置顶 ${days} 天`,
  );
}
async function removePost() {
  if (!detail.value) return;
  let reason: string;
  try {
    reason = (await ElMessageBox.prompt("请输入移除原因", "移除帖子")).value;
  } catch {
    return;
  }
  if (!reason?.trim()) return;
  moderate(
    {
      remove: true,
      reason,
      featured: detail.value.featured,
      pinUntil: detail.value.pin_until,
    },
    "帖子已移除",
  );
}

function closeDetail() {
  router.push({ name: "admin-topic" });
}
</script>

<template>
  <div v-if="user" :class="styles.forum">
    <template v-if="loadError">
      <ErrorState :error="loadError" btn-text="返回广场管理" @btn-click="closeDetail" />
    </template>

    <template v-else-if="detail">
      <el-button @click="closeDetail">← 返回广场管理</el-button>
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
          <div :class="styles.actions">
            <el-button :disabled="isModerating" @click="toggleFeatured()">
              {{ detail.featured ? "取消精选" : "设为精选" }}
            </el-button>
            <el-button :disabled="isModerating" @click="togglePin()">
              {{ detail.pin_until ? "取消置顶" : "置顶" }}
            </el-button>
            <el-button :class="styles.danger" :disabled="isModerating" @click="removePost()">移除帖子</el-button>
          </div>
        </div>
        <h1>{{ detail.title }}</h1>
        <span :class="styles.tag">{{ detail.topic }}</span>
        <span v-if="detail.featured" :class="styles.tag">精选</span>
        <span v-if="detail.pin_until" :class="styles.tag">置顶至 {{ formatMonthDay(detail.pin_until) }}</span>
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
      </article>

      <section :class="styles.panel">
        <div :class="styles.row">
          <h2>评论 · {{ comments.total }}</h2>
        </div>
        <template v-if="comments.rows.length">
          <article
            v-for="c in comments.rows"
            :key="c.id"
            :class="styles.comment"
          >
            <div :class="styles.author">
              <el-avatar :class="styles.avatar" :size="38" :src="c.avatar || '/avatar.svg'" />
              <div>
                <strong>{{ c.nick }}</strong><br v-if="c.created" /><small v-if="c.created">{{ formatDateTime(c.created, true) }}</small>
              </div>
            </div>
            <small v-if="c.reply_to">回复 {{ c.reply_to }}</small>
            <p :class="styles.body">{{ c.body }}</p>
          </article>
        </template>
        <EmptyState v-else description="暂无评论" />
        <div :class="styles.row">
          <el-button :disabled="commentPage === 1" @click="commentPage--">上一页</el-button>
          <small>第 {{ commentPage }} 页</small>
          <el-button :disabled="commentPage * 20 >= comments.total" @click="commentPage++">
            下一页
          </el-button>
        </div>
      </section>
    </template>
  </div>
</template>