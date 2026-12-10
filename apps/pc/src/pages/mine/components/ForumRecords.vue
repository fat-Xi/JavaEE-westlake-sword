<script setup lang="ts">
import { useSession } from "../../../composables/use-session";
// 个人资料原生记录面板，不嵌套广场页面。
import { computed, ref } from "vue";
import { useRouter } from "vue-router";
import { useMutation } from "@tanstack/vue-query";
import dayjs from "dayjs";
import type { forum as Forum } from "api/types";
import { forumService } from "../../../api";
const props = defineProps<{ mode: string; data: Forum.ForumMine }>();
const emit = defineEmits(["changed"]);
const { user } = useSession();
const router = useRouter();

function showForum(
  postId: number | null = null,
  commentId: number | null = null,
  editId: number | null = null,
) {
  const query: Record<string, string> = {};
  if (postId != null) query.postId = String(postId);
  if (commentId != null) query.commentId = String(commentId);
  if (editId != null) query.editId = String(editId);
  router.push({ name: "topic", query });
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
  <section class="forum-records">
    <div class="row">
      <h2>{{ titles[mode] }}</h2>
      <button @click="emit('changed')">刷新记录</button>
    </div>
    <template v-if="['forumPosts', 'forumLikes', 'forumSaves'].includes(mode)">
      <div v-if="mode === 'forumPosts'" class="record-filters">
        <button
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
        </button>
      </div>
      <article v-for="p in posts" :key="p.id" class="forum-native-record">
        <div class="row">
          <h3>{{ p.title }}</h3>
          <span class="review-label" :class="p.status.toLowerCase()">{{
            labels[p.status] || p.status
          }}</span>
        </div>
        <div class="record-author">
          <img :src="p.avatar || '/avatar.svg'" alt="发布者头像" />
          <div>
            <strong>{{ p.nick }}</strong
            ><span v-if="p.author_role === 'EXHIBITOR'" class="record-role"
              >展商</span
            ><small>{{ p.topic }} · {{ p.created ? dayjs(p.created).format("YYYY-MM-DD HH:mm") : "-" }}</small>
          </div>
        </div>
        <p v-if="p.event_title" class="forum-event">
          关联会议：{{ p.event_title }}
        </p>
        <p class="forum-snippet">{{ p.body }}</p>
        <div class="forum-thumbs">
          <img
            v-for="(image, i) in p.images.slice(0, 3)"
            :key="i"
            :src="image"
            alt="帖子配图"
          />
        </div>
        <div class="forum-counts">
          <span>{{ p.likes }} 获赞</span><span>{{ p.saves }} 收藏</span
          ><span>{{ p.comments }} 评论</span><span>{{ p.views }} 阅读账号</span>
        </div>
        <p v-if="mode === 'forumPosts' && p.editing" class="notice">
          修改正在审核，原文继续公开。
        </p>
        <p v-if="mode === 'forumPosts' && p.reason" class="notice">
          审核意见：{{ p.reason }}
        </p>
        <div class="actions">
          <button v-if="p.status === 'OPEN'" @click="showForum(p.id)">
            查看原文</button
          ><template v-if="mode === 'forumPosts'"
            ><button
              v-if="p.status === 'PENDING' || p.editing"
              class="soft-danger"
              :disabled="isActing"
              @click="act({ kind: 'withdrawPost', id: p.id })"
            >
              撤回审核</button
            ><button v-else @click="showForum(null, null, p.id)">
              编辑帖子</button
            ><button class="soft-danger" :disabled="isActing" @click="remove(p)">
              删除
            </button></template
          ><button
            v-if="mode === 'forumLikes'"
            class="soft-danger"
            :disabled="isActing"
            @click="
              act({
                kind: 'postAction',
                id: p.id,
                action: { kind: 'LIKE', enabled: false },
              })
            "
          >
            取消点赞</button
          ><button
            v-if="mode === 'forumSaves'"
            class="soft-danger"
            :disabled="isActing"
            @click="
              act({
                kind: 'postAction',
                id: p.id,
                action: { kind: 'SAVE', enabled: false },
              })
            "
          >
            取消收藏
          </button>
        </div>
      </article>
      <p v-if="!posts.length" class="empty">暂无相关记录。</p>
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
        class="row forum-native-record"
      >
        <div class="record-author">
          <img :src="a.avatar || '/avatar.svg'" alt="用户头像" />
          <div>
            <strong>{{ a.nick }}</strong
            ><span v-if="a.role === 'EXHIBITOR'" class="record-role">展商</span
            ><small
              >{{ a.role === "EXHIBITOR" ? "展商" : "参会者"
              }}{{
                mode === "forumFollowers" && a.following ? " · 互相关注" : ""
              }}</small
            >
          </div>
        </div>
        <button
          v-if="mode !== 'forumFollowers'"
          class="soft-danger"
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
        </button>
        <button
          v-else
          :class="{ 'soft-danger': a.following }"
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
        </button>
      </article>
      <p
        v-if="
          !data[
            mode === 'forumFollows'
              ? 'follows'
              : mode === 'forumFollowers'
                ? 'followers'
                : 'blocks'
          ]?.length
        "
        class="empty"
      >
        暂无记录。
      </p>
    </template>
    <template v-else-if="mode === 'forumHidden'">
      <article
        v-for="p in data.hidden || []"
        :key="p.id"
        class="forum-native-record"
      >
        <div class="record-author">
          <img :src="p.avatar || '/avatar.svg'" alt="发布者头像" />
          <div>
            <strong>{{ p.nick }}</strong
            ><span v-if="p.author_role === 'EXHIBITOR'" class="record-role"
              >展商</span
            ><small>{{ p.created ? dayjs(p.created).format("YYYY-MM-DD HH:mm") : "-" }}</small>
          </div>
        </div>
        <div class="row">
          <h3>{{ p.title }}</h3>
          <button
            class="soft-danger"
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
          </button>
        </div>
      </article>
      <p v-if="!data.hidden?.length" class="empty">暂无不感兴趣的文章。</p>
    </template>
  </section>
</template>
<style>
.forum-native-record {
  padding: 24px 0;
  border-bottom: 1px solid #e3e8f2;
}
.forum-native-record h3 {
  margin: 0;
  overflow-wrap: anywhere;
}
.forum-counts,
.record-filters {
  display: flex;
  gap: 14px;
  flex-wrap: wrap;
  margin: 16px 0;
}
.forum-counts {
  font-size: 13px;
  color: #7c8da5;
}
.forum-thumbs {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}
.forum-thumbs img {
  width: 100px;
  height: 80px;
  object-fit: cover;
  border-radius: 12px;
}
.forum-snippet {
  white-space: pre-wrap;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.forum-event {
  color: #5b8395;
  font-size: 13px;
}
.forum-native-record .actions {
  margin-top: 14px;
}
.profile-social {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  padding: 0 0 20px;
  margin-bottom: 14px;
  border-bottom: 1px solid #e5e9f3;
  text-align: center;
}
.profile-social strong {
  display: block;
  font-size: 25px;
  color: #7054d9;
}
.profile-social span {
  font-size: 12px;
  color: #8291a6;
}
.comment-sources {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 20px 0;
}
.forum-records .row {
  align-items: center;
}
</style>

<style>
.record-author {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 16px 0;
}
.record-author img {
  width: 44px;
  height: 44px;
  border-radius: 50%;
  object-fit: cover;
  flex-shrink: 0;
}
.record-author strong {
  font-size: 16px;
  color: #2b3e56;
}
.record-author small {
  display: block;
  margin-top: 3px;
  font-size: 12px;
  color: #8291a6;
}
.record-role {
  display: inline-block;
  font-size: 11px;
  color: #4d8290;
  background: #e7f3f3;
  border-radius: 6px;
  margin-left: 8px;
  padding: 1px 7px;
}
.attendee-app button.soft-danger {
  background: #fff0f2;
  color: #ab5262;
  border: 1px solid #f0ced5;
}
.attendee-app button.soft-danger:hover:not(:disabled) {
  background: #ffe5e9;
  border-color: #e9b6c1;
  color: #913e50;
}
</style>