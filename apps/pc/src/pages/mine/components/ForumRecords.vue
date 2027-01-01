<script setup lang="ts">
import { useSession } from "../../../composables/use-session";
// 个人资料原生记录面板，不嵌套广场页面。
import { computed, ref } from "vue";
import { useRouter } from "vue-router";
import { useMutation } from "@tanstack/vue-query";
import { formatDateTime } from "@/utils/datetime";
import { useImageFallback } from "@/composables/use-image-fallback";
import type { forum as Forum } from "api/types";
import { forumService } from "../../../api";
import { EmptyState, ErrorState } from "shared";
import styles from "./ForumRecords.module.scss";
const props = defineProps<{
  mode: string;
  data: Forum.ForumMine;
  forumRoute?: string;
  error?: Error | null;
}>();
const emit = defineEmits(["changed", "retry"]);
const { user } = useSession();
const router = useRouter();
const { usable: imgOf, onError: onImgError, onLoad: onImgLoad } = useImageFallback();

function showForum(
  postId: number | null = null,
  commentId: number | null = null,
  editId: number | null = null,
) {
  const query: Record<string, string> = {};
  if (postId != null) query.postId = String(postId);
  if (commentId != null) query.commentId = String(commentId);
  if (editId != null) query.editId = String(editId);
  router.push({ name: props.forumRoute ?? "topic", query });
}
const filter = ref("ALL");
const labels: Record<string, string> = {
  OPEN: "已公开",
  PENDING: "待审核",
  REJECTED: "已驳回",
  WITHDRAWN: "已撤回",
};
const titles: Record<string, string> = {
  forumPosts: "我的帖子",
  forumLikes: "我的点赞",
  forumSaves: "我的收藏",
  forumFollows: "我的关注",
  forumFollowers: "我的粉丝",
  forumBlocks: "屏蔽作者",
  forumHidden: "不感兴趣文章",
  comments: "广场评论",
};
const posts = computed(() => {
  let rows: Forum.ForumPost[] = props.data.posts || [];
  if (props.mode === "forumPosts")
    rows = rows.filter((p) => p.user_id === user.value?.id);
  if (props.mode === "forumLikes")
    rows = rows.filter((p) => p.liked && p.status === "OPEN");
  if (props.mode === "forumSaves")
    rows = rows.filter((p) => p.saved && p.status === "OPEN");
  return rows.filter(
    (p) => filter.value === "ALL" || p.status === filter.value,
  );
});
const recordCount = computed(() => {
  if (props.mode === "forumFollows") return props.data.follows?.length ?? 0;
  if (props.mode === "forumFollowers") return props.data.followers?.length ?? 0;
  if (props.mode === "forumBlocks") return props.data.blocks?.length ?? 0;
  if (props.mode === "forumHidden") return props.data.hidden?.length ?? 0;
  return posts.value.length;
});
type ActVars =
  | { kind: "deletePost"; id: number }
  | { kind: "withdrawPost"; id: number }
  | { kind: "postAction"; id: number; action: { kind: string; enabled: boolean } }
  | { kind: "relation"; authorId: number; action: { kind: string; enabled: boolean } };
const { mutate: act, isPending: isActing } = useMutation({
  mutationFn: (v: ActVars) => {
    switch (v.kind) {
      case "deletePost":
        return forumService.DeletePost(v.id);
      case "withdrawPost":
        return forumService.WithdrawPost(v.id);
      case "postAction":
        return forumService.PostAction(v.id, v.action);
      case "relation":
        return forumService.SetRelation(v.authorId, v.action);
    }
  },
  onSuccess: () => emit("changed"),
  onError: (e: Error) => ElMessage.error(e.message),
});
function remove(p: Forum.ForumPost) {
  ElMessageBox.confirm("删除这篇帖子？公开评论和互动记录也会移除。", "删除帖子")
    .then(() => act({ kind: "deletePost", id: p.id }))
    .catch(() => {});
}
</script>
<template>
  <section>
    <div :class="styles.row">
      <h2>{{ titles[mode] }} · {{ recordCount }} 条</h2>
      <el-button @click="emit('changed')">刷新</el-button>
    </div>
    <ErrorState
      v-if="props.error"
      :error="props.error"
      @btn-click="emit('retry')"
    />
    <template v-else>
    <template v-if="['forumPosts', 'forumLikes', 'forumSaves'].includes(mode)">
      <div v-if="mode === 'forumPosts'" :class="styles.recordFilters">
        <el-button
          v-for="[key, label] in [
            ['ALL', '全部'],
            ['OPEN', '已公开'],
            ['PENDING', '待审核'],
            ['REJECTED', '已驳回'],
            ['WITHDRAWN', '已撤回'],
          ]"
          :key="key"
          :class="{ active: filter === key }"
          @click="filter = key"
        >
          {{ label }}
        </el-button>
      </div>
      <article v-for="p in posts" :key="p.id" :class="styles.nativeRecord">
        <div :class="styles.row">
          <h3>{{ p.title }}</h3>
          <span :class="[styles.reviewLabel, styles[p.status.toLowerCase()]]">{{
            p.editing && mode === "forumPosts" ? "修改待审核" : labels[p.status] || p.status
          }}</span>
        </div>
        <div :class="styles.recordAuthor">
          <el-avatar :size="44" :src="p.avatar || '/avatar.svg'" />
          <div>
            <strong>{{ p.nick }}</strong
            ><span v-if="p.author_role === 'EXHIBITOR'" :class="styles.recordRole"
              >展商</span
            ><small v-if="p.topic || p.created">{{ [p.topic, formatDateTime(p.created)].filter(Boolean).join(" · ") }}</small>
          </div>
        </div>
        <p v-if="p.event_title" :class="styles.forumEvent">
          关联会议：{{ p.event_title }}
        </p>
        <p v-if="p.body" :class="styles.forumSnippet">{{ p.body }}</p>
        <div v-if="p.images.length" :class="styles.forumThumbs">
          <template v-for="image in p.images" :key="image">
            <el-image
              v-if="imgOf(image)"
              :src="imgOf(image)"
              fit="contain"
              @error="onImgError(image)"
              @load="onImgLoad($event, image)"
            />
            <div v-else :class="styles.thumbBroken">图片无法显示</div>
          </template>
        </div>
        <div :class="styles.forumCounts">
          <span>{{ p.likes }} 获赞</span><span>{{ p.saves }} 收藏</span
          ><span>{{ p.comments }} 评论</span><span>{{ p.views }} 阅读</span>
        </div>
        <el-alert
          v-if="mode === 'forumPosts' && p.reason"
          type="warning"
          :title="`审核意见：${p.reason}`"
        />
        <div :class="styles.actions">
          <el-button v-if="p.status === 'OPEN'" @click="showForum(p.id)">查看原文</el-button>
          <template v-if="mode === 'forumPosts'">
            <el-button v-if="p.status === 'PENDING' || p.editing" type="danger" plain :disabled="isActing" @click="act({ kind: 'withdrawPost', id: p.id })">撤回审核</el-button>
            <el-button v-else @click="showForum(null, null, p.id)">编辑帖子</el-button>
            <el-button type="danger" plain :disabled="isActing" @click="remove(p)">删除</el-button>
          </template>
          <el-button v-if="mode === 'forumLikes'" type="danger" plain :disabled="isActing" @click="act({ kind: 'postAction', id: p.id, action: { kind: 'LIKE', enabled: false } })">取消点赞</el-button>
          <el-button v-if="mode === 'forumSaves'" type="danger" plain :disabled="isActing" @click="act({ kind: 'postAction', id: p.id, action: { kind: 'SAVE', enabled: false } })">取消收藏</el-button>
        </div>
      </article>
      <EmptyState v-if="!posts.length" description="暂无相关记录" />
    </template>
    <template
      v-else-if="
        ['forumFollows', 'forumFollowers', 'forumBlocks'].includes(mode)
      "
    >
      <article
        v-for="a in data[
          mode === 'forumFollows'
            ? 'follows'
            : mode === 'forumFollowers'
              ? 'followers'
              : 'blocks'
        ] || []"
        :key="a.author_id"
        :class="[styles.row, styles.nativeRecord]"
      >
        <div :class="styles.recordAuthor">
          <el-avatar :size="44" :src="a.avatar || '/avatar.svg'" />
          <div>
            <strong>{{ a.nick }}</strong
            ><span v-if="a.role === 'EXHIBITOR'" :class="styles.recordRole">展商</span
            ><small v-if="mode === 'forumFollowers' && a.following"
              >互相关注</small
            >
          </div>
        </div>
        <el-button
          v-if="mode !== 'forumFollowers'"
          type="danger"
          plain
          :disabled="isActing"
          @click="
            act({
              kind: 'relation',
              authorId: a.author_id,
              action: {
                kind: mode === 'forumFollows' ? 'FOLLOW' : 'BLOCK',
                enabled: false,
              },
            })
          "
        >
          {{ mode === "forumFollows" ? "取消关注" : "取消屏蔽" }}
        </el-button>
        <el-button
          v-else
          :type="a.following ? 'danger' : 'default'"
          :plain="a.following"
          :disabled="isActing"
          @click="
            act({
              kind: 'relation',
              authorId: a.author_id,
              action: {
                kind: 'FOLLOW',
                enabled: !a.following,
              },
            })
          "
        >
          {{ a.following ? "取消关注" : "＋ 回关" }}
        </el-button>
      </article>
      <EmptyState
        v-if="
          !data[
            mode === 'forumFollows'
              ? 'follows'
              : mode === 'forumFollowers'
                ? 'followers'
                : 'blocks'
          ]?.length
        "
        description="暂无记录"
      />
    </template>
    <template v-else-if="mode === 'forumHidden'">
      <article
        v-for="p in data.hidden || []"
        :key="p.id"
        :class="styles.nativeRecord"
      >
        <div :class="styles.row">
          <h3>{{ p.title }}</h3>
        </div>
        <div :class="styles.recordAuthor">
          <el-avatar :size="44" :src="p.avatar || '/avatar.svg'" />
          <div>
            <strong>{{ p.nick }}</strong
            ><span v-if="p.author_role === 'EXHIBITOR'" :class="styles.recordRole"
              >展商</span
            ><small v-if="p.created">{{ formatDateTime(p.created) }}</small>
          </div>
        </div>
        <div :class="styles.actions">
          <el-button
            type="danger"
            plain
            :disabled="isActing"
            @click="
              act({
                kind: 'postAction',
                id: p.id,
                action: { kind: 'HIDE', enabled: false },
              })
            "
          >
            恢复展示
          </el-button>
        </div>
      </article>
      <EmptyState
        v-if="!data.hidden?.length"
        description="暂无不感兴趣的文章"
      />
    </template>
    </template>
  </section>
</template>