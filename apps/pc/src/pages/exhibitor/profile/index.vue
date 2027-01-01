<script setup lang="ts">
import { useSession } from "../../../composables/use-session";
import { ref, computed, watch } from "vue";
import { useRouter } from "vue-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { AUTH_QUERY_KEY, USER_QUERY_KEY } from "api/query-key";
import { formatDateTime } from "@/utils/datetime";
import { authService, forumService, userService, roles, states } from "../../../api";
import { EmptyState, ErrorState, LoadingContainer, useAuthStore } from "shared";
import type { auth as Auth, forum as Forum } from "api/types";
import type { FormInstance, FormRules } from "element-plus";
import ForumRecords from "../../mine/components/ForumRecords.vue";
import ProfileFields, { profileRules } from "../../../components/ProfileFields.vue";
import styles from "./index.module.scss";

const { user } = useSession();
const router = useRouter();
const queryClient = useQueryClient();

function showForum(
  postId: number | null = null,
  commentId: number | null = null,
) {
  const query: Record<string, string> = {};
  if (postId != null) query.postId = String(postId);
  if (commentId != null) query.commentId = String(commentId);
  router.push({ name: "exhibit-forum", query });
}

async function refresh() {
  try {
    useAuthStore().setUser(await authService.Me());
  } catch (e) {
    ElMessage.error(e instanceof Error ? e.message : String(e));
  }
}

const tab = ref("profile");
const isApproved = computed(() => user.value?.status === "APPROVED");

const {
  data: profileData,
  isPending: profilePending,
  error: profileError,
  refetch: refetchProfile,
} = useQuery({
  queryKey: [AUTH_QUERY_KEY.PROFILE] as const,
  queryFn: () => authService.QueryProfile(),
  staleTime: Infinity,
});
const profile = ref<Auth.ProfileDetail | null>(null);
watch(
  profileData,
  (v) => {
    if (v) profile.value = { ...v, avatar: v.avatar || "" };
  },
  { immediate: true },
);

const {
  data: notesData,
  isPending: notesPending,
  error: notesError,
  refetch: refetchNotes,
} = useQuery({
  queryKey: [USER_QUERY_KEY.NOTES] as const,
  queryFn: () => userService.Notes(),
});
const notes = computed(() => notesData.value ?? []);

const { mutate: markAllRead, isPending: isMarkingRead } = useMutation({
  mutationFn: () => userService.NotesRead(),
  onSuccess: async () => {
    await queryClient.invalidateQueries({ queryKey: [USER_QUERY_KEY.NOTES] });
  },
  onError: (e: Error) => ElMessage.error(e.message),
});

const {
  data: forumData,
  isLoading: forumLoading,
  error: forumError,
  refetch: refetchForum,
} = useQuery({
  queryKey: [USER_QUERY_KEY.FORUM] as const,
  queryFn: () => forumService.Mine(),
  enabled: computed(() => isApproved.value),
});
const forum = computed<Forum.ForumMine>(() =>
  forumData.value ?? {
    posts: [],
    summary: { likes: 0, followers: 0, posts: 0 },
    comments: [],
    follows: [],
    followers: [],
    blocks: [],
    hidden: [],
  },
);

const { mutate: removeComment, isPending: isRemovingComment } = useMutation({
  mutationFn: (id: number) => forumService.DeleteComment(id),
  onSuccess: async () => {
    await queryClient.invalidateQueries({ queryKey: [USER_QUERY_KEY.FORUM] });
  },
  onError: (e: Error) => ElMessage.error(e.message),
});
function deleteComment(id: number) {
  ElMessageBox.confirm("删除这条广场评论？", "删除评论")
    .then(() => removeComment(id))
    .catch(() => {});
}

const password = ref({ oldPassword: "", password: "", confirm: "" });
const profileFormRef = ref<FormInstance>();
const passwordFormRef = ref<FormInstance>();
const passwordRules: FormRules = {
  oldPassword: [{ required: true, message: "请输入原密码", trigger: "blur" }],
  password: [
    { required: true, message: "请输入新密码", trigger: "blur" },
    { min: 8, max: 50, message: "密码长度 8~50 位", trigger: "blur" },
    {
      validator: (_r: unknown, v: string, cb: (e?: Error) => void) =>
        v && v === password.value.oldPassword
          ? cb(new Error("新密码不能与原密码相同"))
          : cb(),
      trigger: "blur",
    },
  ],
  confirm: [
    { required: true, message: "请再次输入新密码", trigger: "blur" },
    {
      validator: (_r: unknown, v: string, cb: (e?: Error) => void) =>
        v === password.value.password ? cb() : cb(new Error("两次输入的新密码不一致")),
      trigger: "blur",
    },
  ],
};
function submitPassword() {
  passwordFormRef.value?.validate((ok) => {
    if (!ok) return;
    const { oldPassword, password: next } = password.value;
    changePassword({ oldPassword, password: next });
  });
}
const { mutate: saveProfile, isPending: isSaving } = useMutation({
  mutationFn: ({ p }: { p: Auth.Profile; resubmit: boolean }) =>
    authService.UpdateProfile(p),
  onSuccess: async (_, { resubmit }) => {
    await refresh();
    queryClient.invalidateQueries({ queryKey: [AUTH_QUERY_KEY.PROFILE] });
    ElMessage.success(resubmit ? "已保存并重新提交审核" : "个人资料已保存");
  },
  onError: (e: Error) => ElMessage.error(e.message),
});
function save() {
  profileFormRef.value?.validate((ok) => {
    if (!ok || !profile.value) return;
    saveProfile({
      p: profile.value,
      resubmit: user.value?.status === "REJECTED",
    });
  });
}

const { mutate: changePassword, isPending: isChangingPassword } = useMutation({
  mutationFn: (p: Auth.ChangePasswordRequest) => authService.ChangePassword(p),
  onSuccess: () => {
    window.dispatchEvent(new Event("session-ended"));
    ElMessage.success("密码已修改，已退出登录");
  },
  onError: (e: Error) => ElMessage.error(e.message),
});

async function refreshProfileAndAll() {
  await refresh();
  await queryClient.invalidateQueries({ queryKey: [AUTH_QUERY_KEY.PROFILE] });
  await queryClient.invalidateQueries({ queryKey: [USER_QUERY_KEY.NOTES] });
  await queryClient.invalidateQueries({ queryKey: [USER_QUERY_KEY.FORUM] });
}

async function refreshRecords() {
  await queryClient.invalidateQueries({ queryKey: [USER_QUERY_KEY.FORUM] });
}
</script>

<template>
  <LoadingContainer :loading="profilePending" text="正在加载个人资料…">
  <ErrorState :error="profileError" @btn-click="refetchProfile()">
  <div v-if="profile && user" :class="styles.root">
    <div :class="styles.welcome">
      <span :class="styles.eyebrow">MY CONFERENCE SPACE</span>
      <h1>你好，{{ user.nick }}。</h1>
      <p>管理展商资料，也留住每一次交流。</p>
    </div>

    <section :class="styles.panel">
      <el-alert
        v-if="user.status === 'PENDING'"
        type="info"
        title="账号正在等待身份审核。"
      />
      <el-alert
        v-else-if="user.status === 'REJECTED'"
        type="warning"
        :title="user.reason ? `身份审核未通过：${user.reason}` : '身份审核未通过'"
      />
      <el-button @click="refreshProfileAndAll">刷新资料与审核状态</el-button>

      <div :class="styles.tabs">
        <div v-if="user.status === 'APPROVED'" :class="styles.social">
          <div>
            <strong>{{ forum.summary?.likes || 0 }}</strong><span>累计获赞</span>
          </div>
          <div>
            <strong>{{ forum.summary?.followers || 0 }}</strong><span>粉丝</span>
          </div>
        </div>
        <el-button
          v-for="[key, label] in [
            ['profile', '个人信息'],
            ['notes', '消息通知'],
            ...(user.status === 'APPROVED'
              ? [
                  ['comments', '我的评论'],
                  ['forumPosts', '我的帖子'],
                  ['forumLikes', '我的点赞'],
                  ['forumSaves', '我的收藏'],
                  ['forumFollows', '我的关注'],
                  ['forumFollowers', '我的粉丝'],
                  ['forumBlocks', '屏蔽作者'],
                  ['forumHidden', '不感兴趣文章'],
                ]
              : []),
          ]"
          :key="key"
          :class="tab === key ? styles.tabActive : ''"
          @click="tab = key"
        >
          {{ label }}
        </el-button>
      </div>

      <div :class="styles.body">
        <LoadingContainer
          v-if="tab.startsWith('forum')"
          :loading="forumLoading"
          text="正在加载广场记录…"
        >
          <ErrorState :error="forumError" @btn-click="refetchForum()">
            <ForumRecords
              :key="tab"
              :mode="tab"
              :data="forum"
              forum-route="exhibit-forum"
              @changed="refreshRecords"
            />
          </ErrorState>
        </LoadingContainer>

        <template v-if="tab === 'profile'">
          <p>{{ [user.name ? `账号：${user.name}` : "", roles[user.role] ? `身份：${roles[user.role]}` : ""].filter(Boolean).join(" · ") }}</p>
          <el-form
            ref="profileFormRef"
            :model="profile ?? {}"
            :rules="profileRules"
            label-position="top"
            @submit.prevent
          >
            <ProfileFields :model="profile" /><el-button
              type="primary"
              :disabled="isSaving"
              @click="save"
            >
              {{ user.status === "REJECTED" ? "保存并重新提交审核" : "保存个人信息" }}
            </el-button>
          </el-form>
          <div :class="styles.sectionBlock">
            <h2>修改密码</h2>
            <el-form
              ref="passwordFormRef"
              :model="password"
              :rules="passwordRules"
              label-position="top"
              @submit.prevent
            >
              <div :class="styles.formGrid">
                <el-form-item label="原密码" prop="oldPassword">
                  <el-input
                    v-model="password.oldPassword"
                    type="password"
                    maxlength="50"
                    autocomplete="current-password"
                  />
                </el-form-item>
                <el-form-item label="新密码" prop="password">
                  <el-input
                    v-model="password.password"
                    type="password"
                    maxlength="50"
                    show-word-limit
                    autocomplete="new-password"
                  />
                </el-form-item>
                <el-form-item label="确认新密码" prop="confirm">
                  <el-input
                    v-model="password.confirm"
                    type="password"
                    maxlength="50"
                    autocomplete="new-password"
                  />
                </el-form-item>
              </div>
              <el-button :disabled="isChangingPassword" @click="submitPassword()"
                >修改并重新登录</el-button
              >
            </el-form>
          </div>
        </template>

        <template v-if="tab === 'notes'">
          <el-button :disabled="isMarkingRead" @click="markAllRead()">全部已读</el-button>
          <LoadingContainer :loading="notesPending" text="正在加载消息…">
          <ErrorState :error="notesError" @btn-click="refetchNotes()">
          <div v-for="note in notes" :key="note.id" :class="styles.row">
            <span>{{ note.seen ? "已读" : "未读" }} · {{ note.body }}</span
            ><small v-if="note.created">{{ formatDateTime(note.created) }}</small>
          </div>
          <EmptyState v-if="!notes.length" description="暂无消息" />
          </ErrorState>
          </LoadingContainer>
        </template>

        <template v-if="tab === 'comments'">
          <div :class="styles.row">
            <h2>我的广场评论 · {{ forum.comments.length }} 条</h2>
            <el-button @click="refreshRecords">刷新评论记录</el-button>
          </div>
          <LoadingContainer :loading="forumLoading" text="正在加载评论…">
          <ErrorState :error="forumError" @btn-click="refetchForum()">
          <article
            v-for="c in forum.comments"
            :key="c.id"
            :class="[styles.row, styles.personalRecord]"
          >
            <div>
              <div :class="styles.recordAuthor">
                <el-avatar :size="44" :src="c.author_avatar || '/avatar.svg'" />
                <div>
                  <strong>{{ c.author_nick }}</strong
                  ><span v-if="c.author_role === 'EXHIBITOR'" :class="styles.recordRole">展商</span
                  >
                </div>
              </div>
              <h3>{{ c.title }}</h3>
              <span :class="[styles.reviewLabel, styles.approved]">{{ states.APPROVED }}</span>
              <p v-if="c.body" :class="styles.pre">{{ c.body }}</p>
              <small v-if="c.created">{{ formatDateTime(c.created) }}</small>
            </div>
            <div :class="styles.actions">
              <el-button @click="showForum(c.post_id, c.id)">查看原文</el-button>
              <el-button
                type="danger"
                plain
                :disabled="isRemovingComment"
                @click="deleteComment(c.id)"
              >
                删除
              </el-button>
            </div>
          </article>
          <EmptyState v-if="!forum.comments.length" description="尚无广场评论" />
          </ErrorState>
          </LoadingContainer>
        </template>
      </div>
    </section>
  </div>
  <EmptyState v-else description="暂无个人资料" />
  </ErrorState>
  </LoadingContainer>
</template>