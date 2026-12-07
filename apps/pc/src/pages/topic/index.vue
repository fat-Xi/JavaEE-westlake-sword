<script setup>
import { useAppContext } from "../../composables/use-app-context";
// 热点广场原生页面：弃用 iframe，原样迁入 public/forum 的业务逻辑与样式。
import { computed, nextTick, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";

import { api } from "../../api";
import { forumTarget } from "../../composables/use-session";

const route = useRoute();
const router = useRouter();
const { user, open } = useAppContext();

const when = (v) =>
  v ? new Date(v).toLocaleString("zh-CN", { hour12: false }) : "";

const topics = ref([]);
const events = ref([]);
const feed = ref({ rows: [], total: 0 });
const detail = ref(null);
const comments = ref({ rows: [], total: 0 });
const loadError = ref("");

const page = ref(1);
const commentPage = ref(1);
const sort = ref("latest");
const scope = ref("");
const topic = ref(0);
const query = ref("");
const queryInput = ref("");
const replyTo = ref(null);
const busy = ref(false);

const editing = ref({ title: "", body: "", images: [], topicId: null, eventId: "" });
const editorOpen = ref(false);
const commentBody = ref("");

const view = ref("feed");
const admin = ref({ stats: {}, pending: [], reports: [], topics: [] });
const newTopicName = ref("");

const hotTopics = computed(() =>
  topics.value
    .filter((t) => Number(t.posts) + Number(t.likes) + Number(t.comments) > 0)
    .slice(0, 8),
);
const totalPages = computed(() =>
  Math.max(1, Math.ceil(feed.value.total / 12)),
);
const pendingList = computed(() =>
  admin.value.pending.map((p) => {
    const d = p.draft || {
      title: p.title,
      body: p.body,
      images: p.images,
      topicId: p.topic_id,
      eventId: p.event_id,
    };
    return { id: p.id, nick: p.nick, isRevision: !!p.draft, draft: d };
  }),
);

async function run(work) {
  if (busy.value) return;
  busy.value = true;
  try {
    await work();
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    busy.value = false;
  }
}

async function load() {
  topics.value = await api("/forum/topics");
  if (view.value === "admin") {
    admin.value = await api("/forum/admin");
  } else {
    feed.value = await api(
      `/forum/posts?page=${page.value}&sort=${sort.value}&scope=${scope.value}&topic=${topic.value}&q=${encodeURIComponent(query.value)}`,
    );
  }
}

async function openPost(id) {
  await run(async () => {
    try {
      detail.value = await api("/forum/posts/" + id);
    } catch (e) {
      detail.value = null;
      loadError.value = e.message;
      return;
    }
    commentPage.value = 1;
    comments.value = await api(`/forum/posts/${id}/comments?page=1`);
    replyTo.value = null;
    window.scrollTo(0, 0);
  });
}

async function openComment(postId, commentId) {
  await openPost(postId);
  if (!detail.value) return;
  await run(async () => {
    let pageNo = 1;
    while (pageNo <= Math.ceil(detail.value.comments / 20) + 1) {
      const data = await api(`/forum/posts/${postId}/comments?page=${pageNo}`);
      if (data.rows.some((c) => c.id === commentId)) {
        comments.value = data;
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
  });
}

async function reloadComments() {
  await run(async () => {
    comments.value = await api(
      `/forum/posts/${detail.value.id}/comments?page=${commentPage.value}`,
    );
  });
}

async function sendComment() {
  const body = commentBody.value;
  await run(async () => {
    await api(`/forum/posts/${detail.value.id}/comments`, "POST", {
      body,
      parentId: replyTo.value,
    });
    replyTo.value = null;
    commentPage.value = 1;
    comments.value = await api(`/forum/posts/${detail.value.id}/comments`);
    commentBody.value = "";
    ElMessage.success("评论已发布");
  });
}

async function toggle(id, kind, enabled) {
  await run(async () => {
    await api(`/forum/posts/${id}/action`, "POST", { kind, enabled });
    if (kind === "HIDE") {
      detail.value = null;
      await load();
    } else if (detail.value) {
      detail.value = await api("/forum/posts/" + id);
    } else {
      await load();
    }
  });
}

async function relation(id, kind, enabled) {
  await run(async () => {
    if (kind === "BLOCK") {
      try {
        await ElMessageBox.confirm(
          "屏蔽后广场信息流不再显示该作者，可在我的记录中恢复。",
          "屏蔽作者",
        );
      } catch {
        return;
      }
    }
    await api(`/forum/authors/${id}/relation`, "POST", { kind, enabled });
    if (kind === "BLOCK") {
      detail.value = null;
      await load();
    } else if (detail.value) {
      detail.value.following = enabled;
    } else {
      await load();
    }
  });
}

async function share(id) {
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

async function report(id, commentId = null) {
  let reason = "";
  try {
    reason = (await ElMessageBox.prompt("请说明举报原因（最多200字）", "举报")).value;
  } catch {
    return;
  }
  if (!reason?.trim()) return;
  await run(async () => {
    await api(`/forum/posts/${id}/report`, "POST", { reason, commentId });
    ElMessage.success("举报已提交，等待管理员处理");
  });
}

async function deleteComment(id) {
  try {
    await ElMessageBox.confirm("删除自己的这条评论？", "删除评论");
  } catch {
    return;
  }
  await run(async () => {
    await api("/forum/comments/" + id, "DELETE");
    comments.value = await api(
      `/forum/posts/${detail.value.id}/comments?page=${commentPage.value}`,
    );
  });
}

async function withdraw(id) {
  await run(async () => {
    await api(`/forum/posts/${id}/withdraw`, "POST");
    await load();
    ElMessage.success("已撤回，可修改后重新提交");
  });
}

async function deletePost(id) {
  try {
    await ElMessageBox.confirm("删除帖子及其评论、收藏等关联展示？", "删除帖子");
  } catch {
    return;
  }
  await run(async () => {
    await api("/forum/posts/" + id, "DELETE");
    detail.value = null;
    await load();
  });
}

async function edit(id) {
  await run(async () => {
    if (id) {
      const data = await api("/forum/mine");
      const p = data.posts.find((p) => p.id === id);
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
        topicId: topics.value[0]?.id,
        eventId: "",
      };
    }
    events.value = await api("/forum/events");
    editorOpen.value = true;
  });
}

function removeImage(i) {
  editing.value.images.splice(i, 1);
}

async function uploadImages(input) {
  const files = [...input.files];
  try {
    if (files.length + editing.value.images.length > 6) throw Error("最多6张图片");
    for (const file of files) {
      if (
        !["image/png", "image/jpeg"].includes(file.type) ||
        file.size > 5 * 1024 * 1024
      )
        throw Error("请选择5MB以内的PNG/JPEG");
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      editing.value.images.push(canvas.toDataURL("image/jpeg", 0.85));
    }
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    input.value = "";
  }
}

async function savePost() {
  const data = {
    title: editing.value.title,
    body: editing.value.body,
    images: editing.value.images,
    topicId: Number(editing.value.topicId),
    eventId: editing.value.eventId ? Number(editing.value.eventId) : null,
  };
  await run(async () => {
    await api(
      "/forum/posts" + (editing.value.id ? "/" + editing.value.id : ""),
      editing.value.id ? "PUT" : "POST",
      data,
    );
    editorOpen.value = false;
    detail.value = null;
    await load();
    ElMessage.success("已提交审核");
  });
}

function searchFeed() {
  query.value = queryInput.value.trim();
  page.value = 1;
  run(load);
}

function filterTopic(id) {
  view.value = "feed";
  topic.value = id;
  page.value = 1;
  detail.value = null;
  run(load);
}

function onSortChange() {
  page.value = 1;
  run(load);
}

function toggleScope() {
  scope.value = scope.value ? "" : "following";
  page.value = 1;
  run(load);
}

function go(v) {
  view.value = v;
  detail.value = null;
  replyTo.value = null;
  page.value = 1;
  run(load);
}

async function review(id, pass) {
  let reason = "";
  if (!pass) {
    try {
      reason = (await ElMessageBox.prompt("请输入驳回原因", "驳回")).value;
    } catch {
      return;
    }
  }
  if (!pass && !reason?.trim()) return;
  await run(async () => {
    await api(`/forum/admin/posts/${id}/review`, "POST", { pass, reason });
    await load();
    ElMessage.success("审核完成，已通知作者");
  });
}

async function moderate(id, remove) {
  const data = { remove, reason: "", featured: false, pinUntil: null };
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
      const d = new Date(Date.now() + n * 86400000);
      data.pinUntil = new Date(d - d.getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 19);
    }
  }
  await run(async () => {
    await api(`/forum/admin/posts/${id}/moderate`, "POST", data);
    detail.value = null;
    view.value = "admin";
    await load();
  });
}

async function handleReport(id, remove) {
  let reason = "";
  try {
    reason = (await ElMessageBox.prompt("填写处理说明，将通知相关用户", "处理举报")).value;
  } catch {
    return;
  }
  if (!reason?.trim()) return;
  await run(async () => {
    await api(`/forum/admin/reports/${id}`, "POST", { remove, reason });
    await load();
  });
}

async function addTopic() {
  const name = newTopicName.value;
  await run(async () => {
    await api("/forum/admin/topics", "POST", { name, active: true });
    newTopicName.value = "";
    await load();
  });
}

async function topicState(name, active) {
  await run(async () => {
    await api("/forum/admin/topics", "POST", { name, active });
    await load();
  });
}

function closeDetail() {
  detail.value = null;
  loadError.value = "";
  replyTo.value = null;
  run(load);
}

function resetToFeed() {
  view.value = "feed";
  detail.value = null;
  loadError.value = "";
  replyTo.value = null;
  page.value = 1;
  commentPage.value = 1;
  sort.value = "latest";
  scope.value = "";
  topic.value = 0;
  query.value = "";
  queryInput.value = "";
  run(load);
}

async function init() {
  try {
    if (route.query.view === "admin") view.value = "admin";
    const t = forumTarget.value;
    if (t.editId) {
      await load();
      await edit(t.editId);
    } else if (t.postId) {
      if (t.commentId) await openComment(t.postId, t.commentId);
      else await openPost(t.postId);
    } else if (typeof route.query.forumPost === "string") {
      const id = Number(route.query.forumPost);
      if (Number.isInteger(id) && id > 0) {
        await openPost(id);
        router.replace({ name: "topic" });
      } else {
        await load();
      }
    } else {
      await load();
    }
  } catch (e) {
    loadError.value = e instanceof Error ? e.message : "加载失败";
  }
}

// showForum() 每次写入新对象：非空目标定位帖子/编辑，清空目标则回到默认信息流。
watch(forumTarget, (t) => {
  if (t.postId || t.editId) init();
  else resetToFeed();
});

onMounted(init);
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
              <br /><small>{{ when(detail.created) }}</small>
            </div>
          </div>
          <div v-if="detail.user_id !== user.id" class="actions">
            <button @click="relation(detail.user_id, 'FOLLOW', !detail.following)">
              {{ detail.following ? "已关注" : "＋ 关注" }}
            </button>
            <button @click="relation(detail.user_id, 'BLOCK', true)">屏蔽作者</button>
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
          <button @click="toggle(detail.id, 'LIKE', !detail.liked)">
            {{ detail.liked ? "♥ 已点赞" : "♡ 点赞" }} {{ detail.likes }}
          </button>
          <button @click="toggle(detail.id, 'SAVE', !detail.saved)">
            {{ detail.saved ? "已收藏" : "收藏" }}
          </button>
          <button @click="share(detail.id)">分享</button>
          <button @click="report(detail.id)">举报</button>
          <button @click="toggle(detail.id, 'HIDE', true)">不感兴趣</button>
          <template v-if="user.role === 'ADMIN'">
            <button @click="moderate(detail.id, false)">精选 / 置顶</button>
            <button class="danger" @click="moderate(detail.id, true)">移除帖子</button>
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
          <button class="primary">发布评论</button>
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
                <strong>{{ c.nick }}</strong><br /><small>{{ when(c.created) }}</small>
              </div>
            </div>
            <small v-if="c.reply_to">回复 {{ c.reply_to }}</small>
            <p class="body">{{ c.body }}</p>
            <div class="actions">
              <button @click="replyTo = c.id">回复</button>
              <button @click="report(detail.id, c.id)">举报</button>
              <button v-if="c.user_id === user.id" @click="deleteComment(c.id)">删除</button>
            </div>
          </article>
        </template>
        <p v-else class="empty">还没有评论，来分享你的观点。</p>
        <div class="row">
          <button :disabled="commentPage === 1" @click="commentPage--; reloadComments()">上一页</button>
          <small>第 {{ commentPage }} 页</small>
          <button
            :disabled="commentPage * 20 >= comments.total"
            @click="commentPage++; reloadComments()"
          >
            下一页
          </button>
        </div>
      </section>
    </template>

    <template v-else>
      <div class="row heading">
        <div>
          <span class="eyebrow">HUIXIANG · COMMUNITY</span>
          <h1>热点广场</h1>
          <p class="muted">分享参会见闻，交流行业观点。</p>
        </div>
        <button v-if="user.role !== 'ADMIN'" class="primary" @click="edit()">＋ 发布帖子</button>
      </div>

      <nav v-if="user.role === 'ADMIN'" class="tabs">
        <button :class="{ active: view === 'feed' }" @click="go('feed')">公开广场</button>
        <button :class="{ active: view === 'admin' }" @click="go('admin')">广场管理</button>
      </nav>

      <template v-if="view === 'admin'">
        <section class="panel">
          <h2>广场运营</h2>
          <div class="metrics">
            <div><small>公开帖子</small><strong>{{ admin.stats.posts }}</strong></div>
            <div><small>发帖账号</small><strong>{{ admin.stats.authors }}</strong></div>
            <div><small>评论</small><strong>{{ admin.stats.comments }}</strong></div>
            <div><small>点赞</small><strong>{{ admin.stats.likes }}</strong></div>
            <div><small>收藏</small><strong>{{ admin.stats.saves }}</strong></div>
            <div><small>待处理举报</small><strong>{{ admin.stats.reports }}</strong></div>
          </div>
          <h3>话题互动分布 · 最近7天</h3>
          <p v-for="t in topics" :key="t.id">
            {{ t.name }}：{{ t.posts }} 帖子 / {{ t.likes }} 赞 / {{ t.comments }} 评论
          </p>
        </section>

        <section class="panel">
          <h2>待审帖子 / 修订 · {{ admin.pending.length }}</h2>
          <template v-if="pendingList.length">
            <article v-for="p in pendingList" :key="p.id" class="comment">
              <h3>
                {{ p.draft.title }}
                <span v-if="p.isRevision" class="tag">公开帖修改</span>
              </h3>
              <small>
                {{ p.nick }} · 话题#{{ p.draft.topicId }} ·
                {{ p.draft.eventId ? "关联会议#" + p.draft.eventId : "不关联会议" }}
              </small>
              <p class="body">{{ p.draft.body }}</p>
              <div class="images">
                <img
                  v-for="(src, i) in p.draft.images"
                  :key="i"
                  :src="src"
                  alt="待审核配图"
                />
              </div>
              <div class="actions">
                <button class="primary" @click="review(p.id, true)">通过并公开</button>
                <button class="danger" @click="review(p.id, false)">驳回</button>
              </div>
            </article>
          </template>
          <p v-else class="empty">暂无待审申请</p>
        </section>

        <section class="panel">
          <h2>内容举报</h2>
          <template v-if="admin.reports.length">
            <article v-for="r in admin.reports" :key="r.id" class="comment">
              <strong>{{ r.title }} {{ r.comment_id ? "· 评论#" + r.comment_id : "" }}</strong>
              <p>{{ r.reporter }}：{{ r.reason }}</p>
              <p v-if="r.comment_body" class="body">被举报评论：{{ r.comment_body }}</p>
              <div v-if="r.status === 'PENDING'" class="actions">
                <button @click="openPost(r.post_id)">查看内容</button>
                <button @click="handleReport(r.id, false)">保留内容</button>
                <button class="danger" @click="handleReport(r.id, true)">移除内容</button>
              </div>
              <small v-else>已处理：{{ r.decision }}</small>
            </article>
          </template>
          <p v-else class="muted">暂无举报</p>
        </section>

        <section class="panel">
          <h2>话题维护</h2>
          <form class="row" @submit.prevent="addTopic">
            <input
              v-model="newTopicName"
              maxlength="30"
              placeholder="新话题名称"
              required
            />
            <button>新增话题</button>
          </form>
          <p v-for="t in admin.topics" :key="t.name">
            {{ t.name }} · {{ t.active ? "启用" : "停用" }}
            <button @click="topicState(t.name, !t.active)">{{ t.active ? "停用" : "启用" }}</button>
          </p>
        </section>
      </template>

      <div v-else class="layout">
        <div>
          <section class="panel">
            <form class="row" @submit.prevent="searchFeed">
              <input
                v-model="queryInput"
                name="q"
                style="flex: 1; min-width: 140px"
                placeholder="搜索标题或正文"
              />
              <button>搜索</button>
            </form>
            <div class="feed-filter">
              <div class="topic-buttons">
                <button :class="{ active: !topic }" @click="filterTopic(0)">全部话题</button>
                <button
                  v-for="t in topics"
                  :key="t.id"
                  :class="{ active: topic === t.id }"
                  @click="filterTopic(t.id)"
                >
                  {{ t.name }}
                </button>
              </div>
              <div class="sort-buttons">
                <select aria-label="排序" v-model="sort" @change="onSortChange">
                  <option value="latest">最新发布</option>
                  <option value="hot">互动热度</option>
                  <option value="recommend">为我推荐</option>
                </select>
                <button :class="{ active: scope === 'following' }" @click="toggleScope">
                  只看关注
                </button>
              </div>
            </div>
            <small v-if="sort === 'recommend'"
              >根据兴趣标签与已读话题排序；没有记录时按最新发布展示。</small
            >
          </section>

          <article v-for="p in feed.rows" :key="p.id" class="post">
            <div class="row">
              <div class="author">
                <img class="avatar" :src="p.avatar || '/avatar.svg'" alt="头像" />
                <div>
                  <strong>{{ p.nick }}</strong>
                  <span v-if="p.author_role === 'EXHIBITOR'" class="badge">认证展商</span>
                  <br /><small>{{ when(p.created) }}</small>
                </div>
              </div>
              <div>
                <span v-if="p.featured" class="tag">精选</span>
                <span
                  v-if="p.pin_until && new Date(p.pin_until) > new Date()"
                  class="tag"
                  >置顶</span
                >
                <span class="tag">{{ p.topic }}</span>
              </div>
            </div>
            <h2>{{ p.title }}</h2>
            <p class="snippet">{{ p.body }}</p>
            <p v-if="p.event_id" class="linked-meeting">
              <span class="badge">关联会议</span>
              <button class="text" @click="open(p.event_id)">{{ p.event_title }} ↗</button>
            </p>
            <div class="images">
              <img
                v-for="(src, i) in p.images.slice(0, 3)"
                :key="i"
                :src="src"
                alt="帖子图片"
                loading="lazy"
              />
            </div>
            <div class="row">
              <small>{{ p.views }} 阅读账号 · {{ p.likes }} 点赞 · {{ p.comments }} 评论</small>
              <div class="actions">
                <button v-if="p.status === 'OPEN'" @click="openPost(p.id)">查看原文</button>
                <template v-if="Number(p.user_id) === user.id">
                  <button v-if="p.status === 'PENDING' || p.editing" @click="withdraw(p.id)">
                    撤回审核
                  </button>
                  <button v-else @click="edit(p.id)">编辑</button>
                  <button class="danger" @click="deletePost(p.id)">删除</button>
                </template>
              </div>
            </div>
          </article>

          <section v-if="!feed.rows.length" class="panel empty">
            暂无匹配内容，试试其他话题或关键词。
          </section>

          <div class="row">
            <button :disabled="page <= 1" @click="page--; run(load)">上一页</button>
            <small>{{ page }} / {{ totalPages }} · {{ feed.total }} 条</small>
            <button :disabled="page * 12 >= feed.total" @click="page++; run(load)">下一页</button>
          </div>
        </div>

        <aside class="sidebar">
          <section class="panel">
            <h3>近7天热门话题</h3>
            <template v-if="hotTopics.length">
              <p v-for="(t, i) in hotTopics" :key="t.id">
                <button class="text" @click="filterTopic(t.id)">{{ i + 1 }}. {{ t.name }}</button>
                <br /><small>{{ t.posts }} 帖子 · {{ t.likes }} 点赞 · {{ t.comments }} 评论</small>
              </p>
            </template>
            <p v-else class="muted">暂无热门话题，欢迎分享第一条内容。</p>
          </section>
        </aside>
      </div>
    </template>

    <el-dialog
      v-model="editorOpen"
      :title="editing?.id ? '修改帖子' : '发布帖子'"
      width="min(760px, 95vw)"
    >
      <p class="muted">请勿发布未获授权的会议资料；内容将由管理员审核。</p>
      <form @submit.prevent="savePost">
        <label>
          标题
          <input v-model="editing.title" maxlength="120" required />
        </label>
        <label>
          正文
          <textarea v-model="editing.body" maxlength="10000" required></textarea>
        </label>
        <label>
          话题
          <select v-model="editing.topicId" required>
            <option v-for="t in topics" :key="t.id" :value="t.id">{{ t.name }}</option>
          </select>
        </label>
        <label>
          关联会议（可选）
          <select v-model="editing.eventId">
            <option value="">不关联会议</option>
            <option v-for="e in events" :key="e.id" :value="e.id">{{ e.title }}</option>
          </select>
        </label>
        <label>
          配图（最多6张，每张5MB以内）
          <input
            type="file"
            accept="image/png,image/jpeg"
            multiple
            @change="uploadImages"
          />
        </label>
        <div class="images form-images">
          <div v-for="(src, i) in editing.images" :key="i">
            <img :src="src" alt="已选配图" />
            <button type="button" @click="removeImage(i)">移除</button>
          </div>
        </div>
        <div class="row">
          <button type="button" @click="editorOpen = false">取消</button>
          <button class="primary">提交审核</button>
        </div>
      </form>
    </el-dialog>
  </div>
</template>

<style scoped>
* {
  box-sizing: border-box;
}
.forum {
  max-width: 1240px;
  margin: auto;
  padding: 0 0 60px;
  color: #24374d;
}
h1 {
  font-size: 36px;
  margin: 8px 0;
}
h2 {
  font-size: 23px;
}
h3 {
  margin: 10px 0;
}
p {
  overflow-wrap: anywhere;
}
button,
select,
input,
textarea {
  font: inherit;
  border: 1px solid #dce2f2;
  border-radius: 12px;
  background: white;
  color: #40536b;
  padding: 10px 14px;
}
button {
  cursor: pointer;
}
button:hover:not(:disabled) {
  background: #efedff;
  border-color: #b5a6fa;
}
button:disabled {
  opacity: 0.5;
  cursor: default;
}
.primary {
  background: #7052e9;
  color: white;
  border-color: #7052e9;
}
.primary:hover:not(:disabled) {
  background: #6042d6;
}
.danger {
  color: #a34253;
  background: #fff1f2;
}
.active {
  background: #ebe7ff;
  color: #7052e9;
  border-color: #bdadfa;
}
.muted,
small {
  color: #7b8ba3;
}
.eyebrow {
  letter-spacing: 3px;
  color: #9a82ef;
  font-size: 12px;
  font-weight: bold;
}
.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.actions,
.tabs {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  align-items: center;
}
.tabs {
  margin: 22px 0;
}
.layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 280px;
  gap: 24px;
  align-items: start;
}
.panel,
.post {
  padding: 24px;
  border-radius: 22px;
  border: 1px solid #dce2f2;
  background: white;
  margin-bottom: 20px;
}
.post {
  cursor: default;
}
.avatar {
  width: 38px;
  height: 38px;
  object-fit: cover;
  border-radius: 50%;
  background: #e5e1fa;
}
.author {
  display: flex;
  align-items: center;
  gap: 10px;
}
.tag {
  display: inline-block;
  background: #efebff;
  color: #7154d6;
  padding: 3px 10px;
  border-radius: 20px;
  font-size: 12px;
}
.badge {
  display: inline-block;
  background: #e0f2ef;
  color: #397d80;
  padding: 2px 8px;
  border-radius: 8px;
  font-size: 12px;
}
.snippet {
  white-space: pre-wrap;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.body {
  white-space: pre-wrap;
}
.images {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
  margin: 16px 0;
}
.images img {
  max-width: 100%;
  width: calc(33% - 7px);
  height: 160px;
  object-fit: cover;
  border-radius: 14px;
}
.detail .images img {
  height: auto;
  max-height: 700px;
  width: auto;
  max-width: 100%;
}
.comment {
  padding: 18px 0;
  border-top: 1px solid #e7eaf3;
}
.empty {
  text-align: center;
  padding: 50px 16px;
  color: #8b95aa;
}
.metrics {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 14px;
}
.metrics strong {
  display: block;
  font-size: 28px;
  color: #7052e9;
}
label {
  display: block;
  margin: 14px 0;
}
input,
textarea {
  width: 100%;
}
textarea {
  min-height: 130px;
  resize: vertical;
}
select {
  max-width: 100%;
}
a {
  color: #7052e9;
}
.heading {
  margin-bottom: 24px;
}
.form-images img {
  width: 80px;
  height: 70px;
  object-fit: cover;
}
.notice {
  padding: 12px 16px;
  background: #fff3e8;
  border-radius: 12px;
  color: #956947;
}
button.text {
  border: 0;
  background: none;
  padding: 2px 0;
  color: #7052e9;
}
.feed-filter {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  margin-top: 18px;
  flex-wrap: wrap;
}
.topic-buttons {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  flex: 1;
}
.sort-buttons {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-left: auto;
  padding-left: 18px;
  border-left: 1px solid #e3e5f1;
}
.topic-buttons button,
.sort-buttons button {
  white-space: nowrap;
  padding: 9px 12px;
}
@media (max-width: 800px) {
  .layout {
    grid-template-columns: 1fr;
  }
  .sidebar {
    order: 2;
  }
  .metrics {
    grid-template-columns: repeat(2, 1fr);
  }
  .forum {
    padding: 0 0 40px;
  }
  .panel,
  .post {
    padding: 18px;
  }
  h1 {
    font-size: 28px;
  }
  .images img {
    width: calc(50% - 5px);
    height: 130px;
  }
}
@media (max-width: 650px) {
  .sort-buttons {
    padding-left: 0;
    border-left: 0;
    width: 100%;
    justify-content: space-between;
  }
  .topic-buttons {
    width: 100%;
  }
}
</style>