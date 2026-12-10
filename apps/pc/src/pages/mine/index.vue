<script setup lang="ts">
import { useSession } from "../../composables/use-session";
import { ref, computed, watch } from "vue";
import { useRouter } from "vue-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { AUTH_QUERY_KEY, USER_QUERY_KEY } from "api/query-key";
import dayjs from "dayjs";
import { authService, eventService, forumService, userService, roles, states } from "../../api";
import { useAuthStore } from "shared";
import type { auth as Auth, forum as Forum } from "api/types";
import ForumRecords from "./components/ForumRecords.vue";
import ProfileFields from "../../components/ProfileFields.vue";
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
const isUserOrExhibitor = computed(() =>
  ["USER", "EXHIBITOR"].includes(user.value?.role ?? ""),
);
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
  enabled: computed(() => isUserOrExhibitor.value && isApproved.value),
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
  enabled: computed(() => user.value?.role === "USER" && isApproved.value),
});
const joins = computed(() => myData.value?.joins ?? []);
const subs = computed(() => myData.value?.subs ?? []);
const plans = computed(() => myData.value?.plans ?? []);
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
  mutationFn: (p: Auth.Profile) => authService.UpdateProfile(p),
  onSuccess: async () => {
    await refresh();
    queryClient.invalidateQueries({ queryKey: [AUTH_QUERY_KEY.PROFILE] });
    ElMessage.success("个人资料已保存");
  },
  onError: (e: Error) => ElMessage.error(e.message),
});
function save() {
  if (profile.value) saveProfile(profile.value);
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
      : "确定删除这条记录？删除后会议页面也会同步移除。",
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
  ElMessageBox.confirm(
    "撤销后该内容将退出审核并移除，需要时可重新发布。确定撤销？",
    "撤销",
  )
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
    ElMessage.success("密码已修改，请重新登录");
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
  <div
    v-if="profile && user"
    :class="{ 'prototype-profile': ['USER', 'EXHIBITOR'].includes(user.role) }"
  >
    <div
      v-if="['USER', 'EXHIBITOR'].includes(user.role)"
      class="profile-welcome"
    >
      <span class="eyebrow">MY CONFERENCE SPACE</span>
      <h1>你好，{{ user.nick }}。</h1>
      <p>管理参会安排，也留住每一次交流。</p>
    </div>
    <section class="panel personal-page">
      <div v-if="user.role === 'ADMIN'" class="profile-photo">
        <img
          class="avatar large"
          :src="profile.avatar || '/avatar.svg'"
          alt="个人头像"
        />
        <div>
          <h1>{{ roles[user.role] }}个人主页</h1>
          <p>{{ user.nick }} · {{ states[user.status] }}</p>
        </div>
      </div>
      <!-- 审核提示直接绑定用户状态，避免异步加载清空全局消息后消失。 -->
      <p v-if="user.status === 'PENDING'" class="notice" role="status">
        账号已注册，身份资料正在等待管理员审核。审核通过前仅能查看和完善个人资料，暂不能报名或进入会议服务。
      </p>
      <p v-else-if="user.status === 'REJECTED'" class="notice" role="status">
        身份审核未通过：{{
          user.reason || "请补充资料"
        }}。修改个人资料并保存后可重新提交审核。
      </p>
      <button @click="refreshProfileAndAll">刷新资料与审核状态</button>
      <div class="tabs">
        <div v-if="user.status === 'APPROVED'" class="profile-social">
          <div>
            <strong>{{ forum.summary?.likes || 0 }}</strong
            ><span>累计获赞</span>
          </div>
          <div>
            <strong>{{ forum.summary?.followers || 0 }}</strong
            ><span>粉丝</span>
          </div>
        </div>
        <button
          v-for="[key, label] in [
            ['profile', user.role === 'USER' ? '个人资料' : '个人信息'],
            ...(user.role === 'USER' ? [] : [['notes', '消息通知']]),
            ...(user.role === 'USER' && user.status === 'APPROVED'
              ? [
                  ['approved', '我的会议'],
                  ['joins', '我的报名'],
                  ['plans', '我的日程'],
                  ['comments', '我的评论'],
                  ['wall', '我的签名'],
                ]
              : []),
            ...(user.status === 'APPROVED' &&
            ['USER', 'EXHIBITOR'].includes(user.role)
              ? [
                  ...(user.role === 'EXHIBITOR'
                    ? [['comments', '我的评论']]
                    : []),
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
        </button>
      </div>
      <div class="profile-body">
        <ForumRecords
          v-if="tab.startsWith('forum')"
          :key="tab"
          :mode="tab"
          :data="forum"
          @changed="refreshRecords"
        />
        <template v-if="tab === 'profile'">
          <h2 v-if="user.role === 'USER'">个人资料</h2>
          <p v-if="user.role === 'USER'">
            账号与身份由系统管理，其余资料可按需更新。
          </p>
          <p v-else>
            账号：{{ user.name }} · 身份：{{
              roles[user.role]
            }}。账号不可修改，身份及审核状态由管理员维护。
          </p>
          <form @submit.prevent="save">
            <div v-if="user.role === 'USER'" class="form-grid locked-fields">
              <label
                >账号（不可修改）<input :value="user.name" disabled /></label
              ><label>角色（不可修改）<input value="参会者" disabled /></label>
            </div>
            <ProfileFields :model="profile" /><button
              class="primary"
              :disabled="isSaving"
            >
              保存个人信息
            </button>
          </form>
          <div class="section-block">
            <h2>修改密码</h2>
            <form @submit.prevent="changePassword()">
              <div class="form-grid">
                <label
                  >原密码<input
                    v-model="password.oldPassword"
                    type="password"
                    required
                    autocomplete="current-password" /></label
                ><label
                  >新密码<input
                    v-model="password.password"
                    type="password"
                    required
                    minlength="8"
                    maxlength="50"
                    autocomplete="new-password"
                /></label>
              </div>
              <button :disabled="isChangingPassword">修改并重新登录</button>
            </form>
          </div>
        </template>
        <template v-if="tab === 'notes'"
          ><button :disabled="isMarkingRead" @click="markAllRead()">全部已读</button>
          <div v-for="note in notes" :key="note.id" class="row">
            <span>{{ note.seen ? "已读" : "未读" }} · {{ note.body }}</span
            ><small>{{ note.created ? dayjs(note.created).format("YYYY-MM-DD HH:mm") : "-" }}</small>
          </div>
          <p v-if="!notes.length" class="empty">暂无消息</p></template
        >
        <template v-if="tab === 'joins' || tab === 'approved'"
          ><div
            v-for="row in joins.filter((j) =>
              tab === 'approved'
                ? j.status === 'APPROVED'
                : j.status !== 'APPROVED',
            )"
            :key="row.id"
            class="row"
          >
            <div>
              <h3>{{ row.title }}</h3>
              <p>{{ states[row.status] }} {{ row.reason }}</p>
            </div>
            <div class="actions">
              <button @click="open(row.event_id)">查看会议</button
              ><button
                v-if="['PENDING', 'APPROVED'].includes(row.status)"
                @click="cancelJoin(row.event_id)"
              >
                取消报名
              </button>
            </div>
          </div>
          <p
            v-if="
              !joins.some((j) =>
                tab === 'approved'
                  ? j.status === 'APPROVED'
                  : j.status !== 'APPROVED',
              )
            "
            class="empty"
          >
            暂无报名
          </p></template
        >
        <template v-if="tab === 'subs'"
          ><div v-for="row in subs" :key="row.id" class="row">
            <div>
              <h3>{{ row.title }}</h3>
              <p>
                {{ row.starts ? dayjs(row.starts).format("YYYY-MM-DD HH:mm") : "-" }} ·
                {{ row.status === "OPEN" ? "已开放" : "会议已关闭" }}
              </p>
            </div>
            <div class="actions">
              <button v-if="row.status === 'OPEN'" @click="open(row.id)">
                查看会议</button
              ><button @click="cancelSub(row.id)">
                取消订阅
              </button>
            </div>
          </div>
          <p v-if="!subs.length" class="empty">暂无订阅记录</p></template
        >
        <template v-if="tab === 'plans'"
          ><p>跨会议日程自动检测时间冲突；前往会议议程添加安排。</p>
          <div v-for="row in plans" :key="row.id" class="row">
            <div>
              <h3>{{ row.title }}</h3>
              <p>
                {{ row.event_title }} · {{ row.room }} · {{ row.starts ? dayjs(row.starts).format("YYYY-MM-DD HH:mm") : "-" }}
              </p>
            </div>
            <button @click="removePlan(row.id)">
              移除日程
            </button>
          </div>
          <p v-if="!plans.length" class="empty">尚未添加个人日程</p></template
        >
        <template v-if="tab === 'comments' || tab === 'wall'">
          <div class="row">
            <h2>
              {{ tab === "comments" ? "我的评论" : "我的签名" }} ·
              {{ records.length }}
              条
            </h2>
            <button @click="refreshRecords">刷新发表记录</button>
          </div>
          <div v-if="tab === 'comments'" class="comment-sources">
            <button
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
            </button>
          </div>
          <p class="muted">
            {{
              tab === "comments"
                ? "按来源查看会议评论与广场评论。"
                : "查看会议签名及其审核状态。"
            }}
          </p>
          <article
            v-for="record in records"
            :key="(record.source || 'meeting') + record.id"
            class="row personal-record"
          >
            <div>
              <div v-if="tab === 'comments'" class="record-author">
                <img
                  :src="record.author_avatar || '/avatar.svg'"
                  alt="发布者头像"
                />
                <div>
                  <strong>{{ record.author_nick }}</strong
                  ><span
                    v-if="record.author_role === 'EXHIBITOR'"
                    class="record-role"
                    >展商</span
                  ><small>{{
                    record.source === "forum"
                      ? "原帖发布者 · 热点广场"
                      : "会议评论发布者"
                  }}</small>
                </div>
              </div>
              <h3>{{ record.event_title }}</h3>
              <small v-if="tab === 'comments'">{{
                record.source === "forum" ? "广场评论" : "会议评论"
              }}</small>
              <span class="review-label" :class="record.status.toLowerCase()">{{
                states[record.status]
              }}</span>
              <p
                class="pre"
                :class="
                  record.kind === 'WALL' ? 'font-' + (record.font ?? '') : undefined
                "
              >
                {{ record.body }}
              </p>
              <small
                >{{ record.created ? dayjs(record.created).format("YYYY/MM/DD HH:mm") : "-" }} {{ record.reason }}</small
              >
            </div>
            <div class="actions">
              <button
                v-if="
                  record.event_status === 'OPEN' && record.status === 'APPROVED'
                "
                @click="openRecord(record)"
              >
                查看原文
              </button>
              <button
                v-if="record.status === 'PENDING'"
                :disabled="isWithdrawing"
                @click="withdraw(record)"
              >
                撤销审核
              </button>
              <button
                v-else
                class="soft-danger"
                :disabled="isActing"
                @click="removeRecord(record)"
              >
                删除
              </button>
            </div>
          </article>
          <p v-if="!records.length" class="empty">
            尚无发表记录，请在已通过报名的会议内提交。
          </p>
        </template>
      </div>
    </section>
  </div>
</template>