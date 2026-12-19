<script setup lang="ts">
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import dayjs from "dayjs";
import { computed, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { EmptyState, ErrorState } from "shared";

import { FORUM_QUERY_KEY } from "api/query-key";
import { forumService } from "../../../../api";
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
}

const router = useRouter();
const route = useRoute();
const queryClient = useQueryClient();
const { user } = useSession();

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

const { data: commentsData } = useQuery({
  queryKey: [FORUM_QUERY_KEY.COMMENTS, postId, commentPage] as const,
  queryFn: () => forumService.Comments(postId, commentPage.value),
  enabled: computed(() => !!detail.value),
});
const comments = computed(() => commentsData.value ?? { rows: [], total: 0 });

const { mutate: moderatePost, isPending: isModerating } = useMutation({
  mutationFn: (vars: ModerateVars) =>
    forumService.ModeratePost(vars.id, vars.data),
  onSuccess: async () => {
    await queryClient.invalidateQueries({ queryKey: [FORUM_QUERY_KEY.ADMIN] });
    await queryClient.invalidateQueries({ queryKey: [FORUM_QUERY_KEY.POST, postId] });
    router.push({ name: "admin-topic" });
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
              <br /><small>{{ detail.created ? dayjs(detail.created).format("YYYY/MM/DD HH:mm:ss") : "-" }}</small>
            </div>
          </div>
          <div :class="styles.actions">
            <el-button :disabled="isModerating" @click="moderate(detail.id, false)">精选 / 置顶</el-button>
            <el-button :class="styles.danger" :disabled="isModerating" @click="moderate(detail.id, true)">移除帖子</el-button>
          </div>
        </div>
        <h1>{{ detail.title }}</h1>
        <span :class="styles.tag">{{ detail.topic }}</span>
        <span v-if="detail.featured" :class="styles.tag">精选</span>
        <p :class="styles.body">{{ detail.body }}</p>
        <div :class="styles.images">
          <el-image
            v-for="(src, i) in detail.images"
            :key="i"
            :src="src"
            fit="contain"
            :preview-src-list="detail.images"
            :initial-index="i"
            preview-teleported
          />
        </div>
        <section v-if="detail.event_id" :class="styles.panel">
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
                <strong>{{ c.nick }}</strong><br /><small>{{ c.created ? dayjs(c.created).format("YYYY/MM/DD HH:mm:ss") : "-" }}</small>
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