<script setup lang="ts">
import { useSession } from "../../composables/use-session";
import { ref, computed, watch } from "vue";
import { useRouter } from "vue-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { AUTH_QUERY_KEY, USER_QUERY_KEY } from "api/query-key";
import dayjs from "dayjs";
import { authService, eventService, forumService, userService, states } from "../../api";
import { EmptyState, useAuthStore } from "shared";
import type { auth as Auth, forum as Forum } from "api/types";
import ForumRecords from "./components/ForumRecords.vue";
import ProfileFields from "../../components/ProfileFields.vue";
import styles from "./index.module.scss";
const { user } = useSession();
const router = useRouter();
const queryClient = useQueryClient();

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

function open(id: number, tab = "intro", post: number | null = null) {
  const u = user.value;
  if (!u || u.role !== "USER" || u.status !== "APPROVED") return;
  const query: Record<string, string> = {};
  if (tab !== "intro") query.tab = tab;
  if (post != null) query.post = String(post);
  router.push({ name: "event-detail", params: { id: String(id) }, query });
}
// 个人资料/审核状态变化后重新拉取 /me 写登录态。
async function refresh() {
  try {
    useAuthStore().setUser(await authService.Me());
  } catch (e) {
    ElMessage.error(e instanceof Error ? e.message : String(e));
  }
}
const tab = ref("profile");
const commentSource = ref("all");
const isApproved = computed(() => user.value?.status === "APPROVED");
// 个人资料走 useQuery（与 exhibitor-layout 共享 authProfile 缓存），编辑副本承接表单双向绑定。
const { data: profileData } = useQuery({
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
const { data: notesData } = useQuery({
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
const { data: forumData } = useQuery({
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
const { data: myData } = useQuery({
  queryKey: [USER_QUERY_KEY.MY_DATA] as const,
  queryFn: async () => {
    const [joins, subs, plans, posts] = await Promise.all([
      eventService.Joins(),
      userService.MySubs(),
      userService.MyPlans(),
      userService.MyPosts(),
    ]);
    return { joins, subs, plans, posts };
  },
  enabled: computed(() => isApproved.value),
});
const joins = computed(() => myData.value?.joins ?? []);
const subs = computed(() => myData.value?.subs ?? []);
const plans = computed(() => myData.value?.plans ?? []);
const planConflicts = computed(() => {
  const conflict = new Set<number>();
  const rows = plans.value
    .map((row) => ({
      id: row.id,
      from: dayjs(row.starts).valueOf(),
      to: dayjs(row.ends).valueOf(),
    }))
    .filter((row) => Number.isFinite(row.from) && Number.isFinite(row.to));
  for (let i = 0; i < rows.length; i += 1) {
    const a = rows[i];
    if (!a) continue;
    for (let j = i + 1; j < rows.length; j += 1) {
      const b = rows[j];
      if (!b) continue;
      if (a.from < b.to && b.from < a.to) {
        conflict.add(a.id);
        conflict.add(b.id);
      }
    }
  }
  return conflict;
});
const posts = computed(() => myData.value?.posts ?? []);
type RecordItem = {
  id: number;
  source?: "meeting" | "forum";
  event_id?: number;
  post_id?: number;
  kind?: string;
  font?: string;
  reason?: string;
  body?: string;
  created?: string;
  status: string;
  event_status?: string;
  event_title?: string;
  author_nick?: string;
  author_avatar?: string | null;
  author_role?: string;
};
const records = computed<RecordItem[]>(() => {
  if (tab.value === "wall") return posts.value.filter((p) => p.kind === "WALL");
  const meeting = posts.value
    .filter((p) => p.kind === "COMMENT")
    .map((p) => ({
      ...p,
      source: "meeting" as const,
      author_nick: user.value?.nick,
      author_avatar: user.value?.avatar,
      author_role: user.value?.role,
    }));
  const square = (forum.value.comments || []).map((c) => ({
    ...c,
    source: "forum" as const,
    event_title: c.title,
    status: "APPROVED",
    event_status: "OPEN",
  }));
  return [
    ...(commentSource.value === "forum" ? [] : meeting),
    ...(commentSource.value === "meeting" ? [] : square),
  ].sort((a, b) => new Date(b.created).getTime() - new Date(a.created).getTime());
});
function removeRecord(record: RecordItem) {
  if (record.source === "forum") {
    ElMessageBox.confirm("删除这条广场评论？", "删除评论")
      .then(() => act({ kind: "forum", id: record.id }))
      .catch(() => {});
  } else remove(record);
}
function openRecord(record: RecordItem) {
  if (record.source === "forum") showForum(record.post_id ?? null, record.id);
  else
    open(
      record.event_id ?? 0,
      tab.value === "comments" ? "comments" : "wall",
      record.id,
    );
}
const password = ref({ oldPassword: "", password: "" });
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
  if (profile.value)
    saveProfile({
      p: profile.value,
      resubmit: user.value?.status === "REJECTED",
    });
}
type ActVars = { kind: "forum" | "community"; id: number };
const { mutate: act, isPending: isActing } = useMutation({
  mutationFn: ({ kind, id }: ActVars) =>
    kind === "forum"
      ? forumService.DeleteComment(id)
      : userService.DeleteCommunity(id),
  onSuccess: (_, { kind }: ActVars) => {
    queryClient.invalidateQueries({
      queryKey: [kind === "forum" ? USER_QUERY_KEY.FORUM : USER_QUERY_KEY.MY_DATA],
    });
  },
  onError: (e: Error) => ElMessage.error(e.message),
});
function remove(record: RecordItem) {
  ElMessageBox.confirm(
    record.kind === "COMMENT"
      ? "删除这条评论及它下面的所有回复？"
      : "确定删除这条记录？",
    "删除",
  )
    .then(() => act({ kind: "community", id: record.id }))
    .catch(() => {});
}
// 仅待审核内容可撤销；服务端再次核验归属及当前状态。
const { mutate: withdrawRecord, isPending: isWithdrawing } = useMutation({
  mutationFn: (record: RecordItem) => userService.WithdrawCommunity(record.id),
  onSuccess: async () => {
    await queryClient.invalidateQueries({ queryKey: [USER_QUERY_KEY.MY_DATA] });
    ElMessage.success("已撤销审核");
  },
  onError: (e: Error) => ElMessage.error(e.message),
});
function withdraw(record: RecordItem) {
  ElMessageBox.confirm("撤销后该内容将退出审核并移除，需要时可重新发布。", "撤销审核")
    .then(() => withdrawRecord(record))
    .catch(() => {});
}
// 我的报名/订阅/日程三项移除操作均为 DELETE + 刷新「我的数据」缓存，就地定义各 mutation。
const { mutate: cancelJoin } = useMutation({
  mutationFn: (id: number) => eventService.DeleteJoin(id),
  onSuccess: () => queryClient.invalidateQueries({ queryKey: [USER_QUERY_KEY.MY_DATA] }),
  onError: (e: Error) => ElMessage.error(e.message),
});
const { mutate: cancelSub } = useMutation({
  mutationFn: (id: number) => eventService.DeleteSub(id),
  onSuccess: () => queryClient.invalidateQueries({ queryKey: [USER_QUERY_KEY.MY_DATA] }),
  onError: (e: Error) => ElMessage.error(e.message),
});
const { mutate: removePlan } = useMutation({
  mutationFn: (id: number) => eventService.TogglePlan(id, "DELETE"),
  onSuccess: () => queryClient.invalidateQueries({ queryKey: [USER_QUERY_KEY.MY_DATA] }),
  onError: (e: Error) => ElMessage.error(e.message),
});
const { mutate: changePassword, isPending: isChangingPassword } = useMutation({
  mutationFn: () => authService.ChangePassword(password.value),
  onSuccess: () => {
    window.dispatchEvent(new Event("session-ended"));
    ElMessage.success("密码已修改，已退出登录");
  },
  onError: (e: Error) => ElMessage.error(e.message),
});
async function refreshAll() {
  await queryClient.invalidateQueries({ queryKey: [AUTH_QUERY_KEY.PROFILE] });
  await queryClient.invalidateQueries({ queryKey: [USER_QUERY_KEY.NOTES] });
  await queryClient.invalidateQueries({ queryKey: [USER_QUERY_KEY.FORUM] });
  await queryClient.invalidateQueries({ queryKey: [USER_QUERY_KEY.MY_DATA] });
}
async function refreshProfileAndAll() {
  await refresh();
  await refreshAll();
}
async function refreshRecords() {
  await queryClient.invalidateQueries({ queryKey: [USER_QUERY_KEY.FORUM] });
  await queryClient.invalidateQueries({ queryKey: [USER_QUERY_KEY.MY_DATA] });
}
</script>
<template>
  <div v-if="profile && user" :class="styles.root">
    <div :class="styles.welcome">
      <span :class="styles.eyebrow">MY CONFERENCE SPACE</span>
      <h1>你好，{{ user.nick }}。</h1>
      <p>管理参会安排，也留住每一次交流。</p>
    </div>
    <section :class="styles.panel">
      <!-- 审核提示直接绑定用户状态，避免异步加载清空全局消息后消失。 -->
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
            <strong>{{ forum.summary?.likes || 0 }}</strong
            ><span>累计获赞</span>
          </div>
          <div>
            <strong>{{ forum.summary?.followers || 0 }}</strong
            ><span>粉丝</span>
          </div>
        </div>
        <el-button
          v-for="[key, label] in [
            ['profile', '个人资料'],
            ...(user.status === 'APPROVED'
              ? [
                  ['approved', '我的会议'],
                  ['joins', '我的报名'],
                  ['plans', '我的日程'],
                  ['comments', '我的评论'],
                  ['wall', '我的签名'],
                ]
              : []),
            ...(user.status === 'APPROVED'
              ? [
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
          :class="{ active: tab === key }"
          @click="tab = key"
        >
          {{ label }}
        </el-button>
      </div>
      <div :class="styles.body">
        <ForumRecords
          v-if="tab.startsWith('forum')"
          :key="tab"
          :mode="tab"
          :data="forum"
          @changed="refreshRecords"
        />
        <template v-if="tab === 'profile'">
          <h2>个人资料</h2>
          <el-form label-position="top" @submit.prevent>
            <div :class="[styles.formGrid, styles.lockedFields]">
              <el-form-item label="账号">
                <el-input :model-value="user.name" disabled />
              </el-form-item>
              <el-form-item label="角色">
                <el-input model-value="参会者" disabled />
              </el-form-item>
            </div>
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
            <el-form label-position="top" @submit.prevent>
              <div :class="styles.formGrid">
                <el-form-item label="原密码">
                  <el-input
                    v-model="password.oldPassword"
                    type="password"
                    required
                    autocomplete="current-password"
                  />
                </el-form-item>
                <el-form-item label="新密码">
                  <el-input
                    v-model="password.password"
                    type="password"
                    required
                    minlength="8"
                    maxlength="50"
                    autocomplete="new-password"
                  />
                </el-form-item>
              </div>
              <el-button :disabled="isChangingPassword" @click="changePassword()">修改并重新登录</el-button>
            </el-form>
          </div>
        </template>
        <template v-if="tab === 'notes'"
          ><el-button :disabled="isMarkingRead" @click="markAllRead()">全部已读</el-button>
          <div v-for="note in notes" :key="note.id" :class="styles.row">
            <span>{{ note.seen ? "已读" : "未读" }} · {{ note.body }}</span
            ><small v-if="note.created">{{ dayjs(note.created).format("YYYY-MM-DD HH:mm") }}</small>
          </div>
          <EmptyState v-if="!notes.length" description="暂无消息" /></template
        >
        <template v-if="tab === 'joins' || tab === 'approved'"
          ><div
            v-for="row in joins.filter((j) =>
              tab === 'approved'
                ? j.status === 'APPROVED'
                : j.status !== 'APPROVED',
            )"
            :key="row.id"
            :class="styles.row"
          >
            <div>
              <h3>{{ row.title }}</h3>
              <p>
                {{ states[row.status]
                }}<template v-if="row.status === 'REJECTED' && row.reason">
                  · 驳回原因：{{ row.reason }}</template>
              </p>
            </div>
            <div :class="styles.actions">
              <el-button @click="open(row.event_id)">查看会议</el-button
              ><el-button
                v-if="['PENDING', 'APPROVED'].includes(row.status)"
                @click="cancelJoin(row.event_id)"
              >
                取消报名
              </el-button>
            </div>
          </div>
          <EmptyState
            v-if="
              !joins.some((j) =>
                tab === 'approved'
                  ? j.status === 'APPROVED'
                  : j.status !== 'APPROVED',
              )
            "
            description="暂无报名"
          /></template
        >
        <template v-if="tab === 'subs'"
          ><div v-for="row in subs" :key="row.id" :class="styles.row">
            <div>
              <h3>{{ row.title }}</h3>
              <p v-if="row.starts || row.status">
                {{ [row.starts ? dayjs(row.starts).format("YYYY-MM-DD HH:mm") : "", row.status === "OPEN" ? "已开放" : "会议已关闭"].filter(Boolean).join(" · ") }}
              </p>
            </div>
            <div :class="styles.actions">
              <el-button v-if="row.status === 'OPEN'" @click="open(row.id)">
                查看会议</el-button
              ><el-button @click="cancelSub(row.id)">
                取消订阅
              </el-button>
            </div>
          </div>
          <EmptyState v-if="!subs.length" description="暂无订阅记录" /></template
        >
        <template v-if="tab === 'plans'"
          ><div
            v-for="row in plans"
            :key="row.id"
            :class="[styles.row, planConflicts.has(row.id) ? styles.conflict : '']"
          >
            <div>
              <h3>{{ row.title }}</h3>
              <p v-if="row.event_title || row.room || row.starts">
                {{ [row.event_title, row.room, row.starts ? dayjs(row.starts).format("YYYY-MM-DD HH:mm") : ""].filter(Boolean).join(" · ") }}
              </p>
            </div>
            <div :class="styles.actions">
              <el-tag v-if="planConflicts.has(row.id)" type="warning" round>时间冲突</el-tag>
              <el-button @click="removePlan(row.id)">
                移除日程
              </el-button>
            </div>
          </div>
          <EmptyState v-if="!plans.length" description="尚未添加个人日程" /></template
        >
        <template v-if="tab === 'comments' || tab === 'wall'">
          <div :class="styles.row">
            <h2>
              {{ tab === "comments" ? "我的评论" : "我的签名" }} ·
              {{ records.length }}
              条
            </h2>
            <el-button @click="refreshRecords">刷新发表记录</el-button>
          </div>
          <div v-if="tab === 'comments'" :class="styles.commentSources">
            <el-button
              v-for="[key, label] in [
                ['all', '全部评论'],
                ['meeting', '会议评论'],
                ['forum', '广场评论'],
              ]"
              :key="key"
              :class="{ active: commentSource === key }"
              @click="commentSource = key"
            >
              {{ label }}
            </el-button>
          </div>
          <article
            v-for="record in records"
            :key="(record.source || 'meeting') + record.id"
            :class="[styles.row, styles.personalRecord]"
          >
            <div>
              <div v-if="tab === 'comments'" :class="styles.recordAuthor">
                <el-avatar
                  :size="44"
                  :src="record.author_avatar || '/avatar.svg'"
                />
                <div>
                  <strong>{{ record.author_nick }}</strong
                  ><span
                    v-if="record.author_role === 'EXHIBITOR'"
                    :class="styles.recordRole"
                    >展商</span
                  >
                </div>
              </div>
              <h3>{{ record.event_title }}</h3>
              <small v-if="tab === 'comments'">{{
                record.source === "forum" ? "广场评论" : "会议评论"
              }}</small>
              <span
                :class="[styles.reviewLabel, styles[record.status.toLowerCase()]]"
                >{{ states[record.status] }}</span
              >
              <p
                :class="[
                  styles.pre,
                  record.kind === 'WALL'
                    ? 'font-' + (record.font ?? '')
                    : undefined,
                ]"
              >
                {{ record.body }}
              </p>
              <small v-if="record.created">{{ dayjs(record.created).format("YYYY/MM/DD HH:mm") }}</small>
              <small v-if="record.status === 'REJECTED' && record.reason">驳回原因：{{ record.reason }}</small>
            </div>
            <div :class="styles.actions">
              <el-button
                v-if="
                  record.event_status === 'OPEN' && record.status === 'APPROVED'
                "
                @click="openRecord(record)"
              >
                查看原文
              </el-button>
              <el-button
                v-if="record.status === 'PENDING'"
                :disabled="isWithdrawing"
                @click="withdraw(record)"
              >
                撤销审核
              </el-button>
              <el-button
                v-else
                type="danger"
                plain
                :disabled="isActing"
                @click="removeRecord(record)"
              >
                删除
              </el-button>
            </div>
          </article>
          <EmptyState
            v-if="!records.length"
            description="尚无发表记录"
          />
        </template>
      </div>
    </section>
  </div>
</template>