<script setup>
// 管理工作台原生页面：弃用 iframe，原样迁入 public/admin 的业务逻辑与样式。
import { computed, inject, nextTick, onBeforeUnmount, onMounted, reactive, ref } from "vue";
import { useRouter } from "vue-router";

import { api } from "../../api";

const router = useRouter();
const { user, logout } = inject("app");

const modules = [
  ["accounts", "账户管理"],
  ["joins", "报名审批"],
  ["meetings", "会议审批"],
  ["qa", "问答审批"],
  ["polls", "投票审批"],
  ["comments", "评论管理"],
  ["reports", "评论举报"],
  ["wall", "签名墙审批"],
  ["check", "发布签到"],
  ["live", "启动直播"],
  ["forum", "广场管理"],
  ["logs", "日志管理"],
  ["stats", "运营看板"],
];

const roles = {
  ADMIN: "管理员",
  USER: "参会者",
  EXHIBITOR: "展商",
  STAFF: "工作人员",
};

const statusLabels = {
  PENDING: "待审核",
  APPROVED: "已通过",
  REJECTED: "已驳回",
  WITHDRAWN: "已撤销",
  REMOVED: "已删除",
  CLOSED: "已关闭",
};
function state(s) {
  return statusLabels[s] || s;
}

const reportLabels = { PENDING: "待审核", KEPT: "保留评论", REMOVED: "已删除" };

const db = reactive({
  users: [],
  meetings: [],
  items: [],
  commentReports: [],
  talks: [],
  sessions: [],
  logs: [],
  traffic: [],
  siteViews: 0,
});

const raw = reactive({
  joins: [],
  events: [],
  analytics: null,
  trackingSince: "",
  forumPending: 0,
});

const page = ref("accounts");
const tab = ref("待审核");
const meetingId = ref("");
const roleFilter = ref("全部");
const query = ref("");
const detailId = ref(null);
const detailTab = ref(0);
const qaTalkFilter = ref("ALL");
const qaStateFilter = ref("ALL");
const logCategory = ref("全部");
const logActor = ref("全部");
const logDay = ref("");
const logPage = ref(1);
const busy = ref(false);

const toastMsg = ref("");
let toastTimer = null;
let pollTimer = null;

const modalEl = ref(null);
const modal = reactive({
  kind: "",
  user: null,
  deleteUser: null,
  confirm: "",
  rejectKind: "",
  rejectId: null,
  reason: "",
  commentId: null,
  reportId: null,
  talk: null,
  starts: "",
  ends: "",
  result: null,
});

function toast(s) {
  toastMsg.value = s;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toastMsg.value = ""), 2600);
}

async function run(work) {
  if (busy.value) return toast("正在处理，请稍候");
  busy.value = true;
  try {
    await work();
  } catch (e) {
    toast(e.message);
  } finally {
    busy.value = false;
  }
}

function fmt(s) {
  if (!s) return "—";
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? s : d.toLocaleString("zh-CN", { hour12: false });
}

function stage(m) {
  return new Date(m.ends) < new Date()
    ? "已结束"
    : new Date(m.starts) > new Date()
      ? "未开始"
      : "进行中";
}

function badgeClass(s) {
  if (s === "待审核") return "pending";
  if (s === "已通过" || s === "进行中") return "ok";
  if (s === "已驳回") return "no";
  return "";
}

function pending(key) {
  if (key === "forum") return raw.forumPending || 0;
  const base =
    key === "accounts"
      ? db.users.filter((u) => u.status === "待审核").length
      : key === "meetings"
        ? db.meetings.filter((m) => m.status === "待审核").length
        : key === "reports"
          ? db.commentReports.filter((r) => r.status === "PENDING").length
          : db.items.filter((i) => i.kind === key && i.status === "待审核").length;
  if (key === "joins")
    return base + (raw.joins || []).filter((j) => j.status === "PENDING").length;
  return base;
}

async function load() {
  const desk = await api("/admin/desk");
  const analytics = await api("/admin/analytics");
  Object.assign(raw, desk, { analytics });

  db.commentReports = desk.commentReports ?? [];
  db.users = (desk.users || []).map((u) => ({
    ...u,
    nick: u.nick || u.name,
    real: u.real_name,
    role: roles[u.role],
    status: state(u.status),
  }));
  db.meetings = (desk.meetings || []).map((m) => {
    const p = JSON.parse(m.payload || "{}");
    const e = (desk.events || []).find((e) => e.id === m.event_id);
    return {
      ...p,
      id: m.event_id || -m.id,
      requestId: m.id,
      owner: m.owner,
      status:
        m.status === "APPROVED" && e?.status === "CLOSED" ? "已关闭" : state(m.status),
      reason: m.reason,
      type: p.meetingType || "会议",
      coverTitle: p.coverTitle || p.title,
      body: p.content,
      views: e?.views || 0,
    };
  });
  for (const e of desk.events || [])
    if (!db.meetings.some((m) => m.id === e.id))
      db.meetings.push({
        ...e,
        body: e.content,
        type: e.meeting_type || "会议",
        coverTitle: e.cover_title || e.title,
        owner: "管理员",
        status: e.status === "OPEN" ? "已通过" : "已关闭",
        talks: [],
        features: [],
        materials: [],
      });
  db.talks = (desk.talks || []).map((t) => ({ ...t, event: t.event_id }));
  db.sessions = (desk.sessions || []).map((s) => ({ ...s, talk: s.talk_id }));
  db.items = [
    ...(desk.questions || [])
      .filter((r) => r.status !== "WITHDRAWN")
      .map((r) => ({
        ...r,
        id: "q" + r.id,
        source: "question",
        sourceId: r.id,
        event: r.event_id,
        kind: "qa",
        role: "参会者",
        status: state(r.status),
        talk: r.talk_id,
      })),
    ...(desk.posts || [])
      .filter((r) => r.status !== "WITHDRAWN")
      .map((r) => ({
        ...r,
        id: "p" + r.id,
        source: "post",
        sourceId: r.id,
        event: r.event_id,
        kind: r.kind === "COMMENT" ? "comments" : "wall",
        role: "参会者",
        status: state(r.status),
      })),
    ...(desk.interactions || []).map((r) => {
      const p = JSON.parse(r.payload || "{}");
      return {
        ...p,
        id: "i" + r.id,
        source: "interaction",
        sourceId: r.id,
        event: r.event_id,
        kind: r.kind === "ANSWER" ? "qa" : r.kind === "POLL" ? "polls" : "check",
        role: "展商",
        author: r.author,
        status: state(r.status),
        reason: r.reason,
        body: p.answer || p.title || p.talkTitle,
        question: p.questionText || p.question,
        talk: p.talkId,
      };
    }),
  ];
  db.logs = (desk.logs || []).map((l) => ({
    id: l.id,
    role: roles[l.actor_role] || "历史账户",
    time: l.created,
    actor: l.actor || "历史账户",
    action: l.action,
    target: l.detail,
    result: "已记录",
  }));
  db.siteViews = desk.siteViews;
  db.traffic = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - 6 + i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    return (desk.traffic || []).find((r) => r.day === key)?.views || 0;
  });
  normalizeFilters();
}

// 数据刷新后清理失效的筛选状态，避免指向不存在的会议/议程。
function normalizeFilters() {
  if (detailId.value && !db.meetings.some((m) => m.id === detailId.value)) detailId.value = null;
  if (["qa", "polls", "comments", "wall"].includes(page.value)) {
    if (!reviewChoices.value.some((m) => String(m.id) === meetingId.value)) meetingId.value = "";
    if (
      qaTalkFilter.value !== "ALL" &&
      qaTalkFilter.value !== "0" &&
      !db.talks.some(
        (talk) => String(talk.id) === qaTalkFilter.value && String(talk.event) === meetingId.value,
      )
    )
      qaTalkFilter.value = "ALL";
  }
  logPage.value = Math.min(logPage.value, logPages.value);
}

function go(key) {
  if (key === "forum") {
    router.push({ name: "topic", query: { view: "admin" } });
    return;
  }
  page.value = key;
  tab.value = key === "comments" ? "全部" : "待审核";
  meetingId.value = "";
  query.value = "";
  roleFilter.value = "全部";
  qaTalkFilter.value = "ALL";
  qaStateFilter.value = "ALL";
  detailId.value = null;
  logPage.value = 1;
  api("/visits", "POST", { page: "admin/" + key }).catch(() => {});
  run(load);
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function signOut() {
  logout();
}

async function openModal(kind) {
  modal.kind = kind;
  await nextTick();
  modalEl.value.showModal();
}

function closeModal() {
  modalEl.value.close();
  modal.kind = "";
}

const accountRows = computed(() =>
  db.users.filter(
    (u) =>
      (tab.value === "全部" || u.status === tab.value) &&
      (roleFilter.value === "全部" || u.role === roleFilter.value) &&
      `${u.name}${u.nick}`.includes(query.value),
  ),
);

function userDetail(id) {
  modal.user = db.users.find((u) => u.id === id);
  openModal("user");
}

function removeUser(id) {
  const u = db.users.find((u) => u.id === id);
  if (id === user.value?.id || u.role === "管理员") return;
  modal.deleteUser = u;
  modal.confirm = "";
  openModal("deleteUser");
}

async function submitDeleteUser() {
  const u = modal.deleteUser;
  if (modal.confirm !== u.name) return toast("输入的账号不一致");
  await run(async () => {
    await api(`/admin/users/${u.id}/delete`, "POST", { name: modal.confirm });
    closeModal();
    await load();
    toast("账户已删除，历史业务记录保留");
  });
}

const meetingRows = computed(() =>
  db.meetings.filter((m) => tab.value === "全部" || m.status === tab.value),
);

const currentMeeting = computed(() =>
  db.meetings.find((m) => m.id === detailId.value),
);

const posterImages = computed(() => {
  const m = currentMeeting.value;
  if (!m) return [];
  return m.posters?.length ? m.posters : m.poster ? [m.poster] : [];
});

function openMeetingDetail(id) {
  detailId.value = id;
  detailTab.value = 0;
}

const reviewChoices = computed(() => {
  const ids = new Set(
    db.items
      .filter(
        (i) =>
          i.kind === page.value &&
          (["qa", "comments"].includes(page.value) || i.status === "待审核"),
      )
      .map((i) => i.event),
  );
  return db.meetings.filter((m) => ids.has(m.id));
});

const questionTalks = computed(() =>
  db.talks.filter((talk) => String(talk.event) === meetingId.value),
);

const questionStates = [
  ["ALL", "全部处理状态"],
  ["ANSWERED", "已回答"],
  ["UNANSWERED", "待回答"],
  ["FEATURED", "精选"],
  ["CLOSED", "已关闭"],
];

function matchesQuestionFilter(item) {
  if (item.source !== "question")
    return qaTalkFilter.value === "ALL" && qaStateFilter.value === "ALL";
  if (qaTalkFilter.value !== "ALL" && String(item.talk || 0) !== qaTalkFilter.value)
    return false;
  if (qaStateFilter.value === "ALL") return true;
  return (
    item.status === "已通过" &&
    ((qaStateFilter.value === "ANSWERED" && !!item.answer) ||
      (qaStateFilter.value === "UNANSWERED" && !item.answer && !item.closed) ||
      (qaStateFilter.value === "FEATURED" && item.featured) ||
      (qaStateFilter.value === "CLOSED" && item.closed))
  );
}

const reviewRows = computed(() =>
  db.items.filter(
    (i) =>
      i.kind === page.value &&
      String(i.event) === meetingId.value &&
      (tab.value === "全部" || i.status === tab.value) &&
      (page.value !== "qa" ||
        ((roleFilter.value === "全部" || i.role === roleFilter.value) &&
          (roleFilter.value === "展商" || matchesQuestionFilter(i)))),
  ),
);

const reviewLabels = {
  qa: ["让问题与解答，有序连接。", "审核参会者提问和主办方提交的答复。"],
  polls: ["倾听观点，让选择更透明。", "审核展商提交的投票题目、选项与有效时间。"],
  comments: ["让讨论，保有温度。", "参会者评论直接公开。可在这里删除违规评论及其回复。"],
  wall: ["让相遇，留下真诚回响。", "审核参会者提交的签名，通过后进入公开签名墙。"],
};

function onMeetingChange() {
  tab.value = page.value === "comments" ? "全部" : "待审核";
}

async function review(kind, id, pass, reason = "") {
  await run(async () => {
    let path;
    if (kind === "accounts") path = `/admin/users/${id}/review`;
    else if (kind === "meetings") {
      const m = db.meetings.find((m) => m.id === id);
      path = `/exhibit-review/meetings/${m.requestId}`;
    } else {
      const r = db.items.find((r) => r.id === id);
      if (!r) throw Error("申请已改变，请刷新");
      path =
        r.source === "interaction"
          ? `/exhibit-review/interactions/${r.sourceId}`
          : r.source === "question"
            ? `/review/questions/${r.sourceId}`
            : `/review/posts/${r.sourceId}`;
    }
    await api(path, "POST", { pass, reason });
    if (kind === "meetings") detailId.value = null;
    await load();
    toast(pass ? "审核通过，已发送通知" : "已驳回并通知申请人");
  });
}

function reject(kind, id) {
  modal.rejectKind = kind;
  modal.rejectId = id;
  modal.reason = "";
  openModal("reject");
}

async function submitReject() {
  const reason = modal.reason.trim();
  if (!reason) return toast("请填写驳回原因");
  const { rejectKind, rejectId } = modal;
  closeModal();
  await review(rejectKind, rejectId, false, reason);
}

const reportRows = computed(() =>
  db.commentReports.filter(
    (report) =>
      tab.value === "全部" || (tab.value === "待审核") === (report.status === "PENDING"),
  ),
);

function removePublishedComment(id, reportId = null) {
  modal.commentId = id;
  modal.reportId = reportId;
  modal.reason = "";
  openModal("removeComment");
}

async function submitRemoveComment() {
  const reason = modal.reason.trim();
  if (!reason) return toast("请填写删除理由");
  const { commentId, reportId } = modal;
  await run(async () => {
    if (reportId) {
      await api(`/review/comment-reports/${reportId}`, "PUT", { remove: true, reason });
    } else {
      await api(`/review/posts/${commentId}`, "DELETE", { reason });
    }
    closeModal();
    await load();
    toast("评论及其回复已删除");
  });
}

async function keepReportedComment(id) {
  await run(async () => {
    await api(`/review/comment-reports/${id}`, "PUT", { remove: false });
    await load();
    toast("举报已处理，评论已保留");
  });
}

async function manageQuestion(id, action) {
  const question = db.items.find((item) => item.id === id && item.source === "question");
  if (!question) return;
  await run(async () => {
    await api(`/review/questions/${question.sourceId}/state`, "PUT", {
      [action]: !question[action],
    });
    await load();
    toast("提问状态已更新");
  });
}

const checkinTalks = computed(() =>
  db.talks.filter(
    (t) => db.meetings.find((m) => m.id === t.event)?.status === "已通过",
  ),
);

const checkRequests = computed(() =>
  db.items.filter((r) => r.kind === "check" && r.status === "待审核"),
);

function date(offset) {
  const d = new Date(Date.now() + offset * 3600000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function publishCheck(id) {
  const t = db.talks.find((t) => t.id === id);
  if (stage(t) !== "进行中") return toast("仅可为进行中的议程发布签到");
  modal.talk = t;
  modal.starts = date(0);
  modal.ends = t.ends;
  openModal("publishCheck");
}

async function saveCheck() {
  const { talk, starts, ends } = modal;
  await run(async () => {
    await api("/attendance", "POST", { talkId: talk.id, starts, ends, enabled: true });
    closeModal();
    await load();
    toast("签到场次已发布");
  });
}

async function checkResult(id) {
  await run(async () => {
    const r = await api(`/attendance/${id}/results`);
    const s = db.sessions.find((s) => s.id === id);
    const t = db.talks.find((t) => t.id === s.talk);
    modal.result = { rows: r.rows, eligible: r.eligible, s, t };
    openModal("checkResult");
  });
}

const joinRows = computed(() =>
  (raw.joins || []).filter((j) => tab.value === "全部" || state(j.status) === tab.value),
);

async function joinReview(id, pass) {
  const reason = pass ? "" : prompt("请输入驳回原因");
  if (!pass && !reason?.trim()) return;
  await run(async () => {
    await api(`/admin/joins/${id}`, "POST", { pass, reason });
    await load();
    toast("报名审核完成");
  });
}

const logCategories = [
  "全部",
  "热点广场",
  "账户权限",
  "会议管理",
  "参会报名",
  "签到服务",
  "投票问卷",
  "内容互动",
  "其他操作",
];

function category(action) {
  if (/广场/.test(action)) return "热点广场";
  if (/签到|核销/.test(action)) return "签到服务";
  if (/问卷|投票/.test(action)) return "投票问卷";
  if (/报名/.test(action)) return "参会报名";
  if (/评论|签名|提问|回答|问题|举报/.test(action)) return "内容互动";
  if (/会议|活动|议程|直播|资料|附件/.test(action)) return "会议管理";
  if (/登录|注册|密码|账户|账号|权限|个人/.test(action)) return "账户权限";
  return "其他操作";
}

const logActors = computed(() => ["全部", ...new Set(db.logs.map((r) => r.actor))]);

const logRows = computed(() =>
  db.logs.filter(
    (r) =>
      (logCategory.value === "全部" || category(r.action) === logCategory.value) &&
      (logActor.value === "全部" || r.actor === logActor.value) &&
      (!logDay.value || new Date(r.time).toLocaleDateString("sv-SE") === logDay.value) &&
      `${r.actor} ${r.action} ${r.target}`.includes(query.value),
  ),
);

const logPages = computed(() => Math.max(1, Math.ceil(logRows.value.length / 20)));
const logPageRows = computed(() =>
  logRows.value.slice((logPage.value - 1) * 20, logPage.value * 20),
);

const approvedMeetings = computed(() =>
  db.meetings.filter((m) => m.status === "已通过"),
);
const pendingAll = computed(() => modules.reduce((s, [k]) => s + pending(k), 0));
const signTotal = computed(() => db.sessions.reduce((s, c) => s + c.count, 0));

const chartPoints = computed(() => {
  const max = Math.max(...db.traffic, 1);
  return db.traffic.map((v, i) => ({
    x: 40 + i * 68,
    y: 170 - (v / max) * 130,
    labelY: 155 - (v / max) * 130,
    v,
    day: i === 6 ? "今天" : 6 - i + "天前",
  }));
});
const chartPolyline = computed(() =>
  chartPoints.value.map((p) => `${p.x},${p.y}`).join(" "),
);

const maxMeetingViews = computed(() =>
  Math.max(...approvedMeetings.value.map((m) => m.views), 1),
);
const maxUserCount = computed(() => Math.max(db.users.length, 1));

function roleCount(r) {
  return db.users.filter((u) => u.role === r).length;
}

function duration(n) {
  const seconds = Math.round(Number(n) || 0);
  return Math.floor(seconds / 60) + "分" + (seconds % 60) + "秒";
}

function growth(value, previous, since, kind) {
  if (!since) return "暂无完整基期";
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  if (kind === "yearly") {
    start.setFullYear(start.getFullYear() - 1);
    start.setDate(start.getDate() - 7);
  } else {
    start.setDate(start.getDate() - 14);
  }
  if (new Date(since) > start) return "暂无完整基期";
  if (Number(previous) === 0)
    return Number(value) === 0 ? "持平" : "基期为0，无法计算";
  return (((Number(value) - Number(previous)) / Number(previous)) * 100).toFixed(1) + "%";
}

function init() {
  api("/visits", "POST", { page: "admin/accounts" }).catch(() => {});
  run(load);
}

onMounted(() => {
  init();
  pollTimer = setInterval(async () => {
    if (busy.value || document.hidden) return;
    try {
      await load();
    } catch {
      /* 静默轮询失败，等待下一轮。 */
    }
  }, 15000);
});

onBeforeUnmount(() => {
  clearTimeout(toastTimer);
  clearInterval(pollTimer);
});
</script>

<template>
  <div class="admin">
    <header>
      <a class="brand" href="#" @click.prevent="go('accounts')">
        <img src="/logo.png" alt="会享" />会享 <small>管理工作台</small>
      </a>
      <button class="logout" @click="signOut">退出</button>
    </header>

    <nav class="nav">
      <button
        v-for="[k, n] in modules"
        :key="k"
        :class="{ active: page === k }"
        @click="go(k)"
      >
        {{ n }}
        <span v-if="pending(k)" class="count">
          {{ pending(k) > 99 ? "99+" : pending(k) }}
        </span>
      </button>
    </nav>

    <main>
      <!-- 账户管理 -->
      <template v-if="page === 'accounts'">
        <div class="heading">
          <div>
            <span class="eyebrow">HUIXIANG · MANAGEMENT</span>
            <h1>让每个身份，都清晰可信。</h1>
            <p class="muted">审核注册资料，查看账户类型，管理平台访问。</p>
          </div>
        </div>
        <div class="metrics">
          <div class="metric"><small>平台账户</small><strong>{{ db.users.length }}</strong></div>
          <div class="metric"><small>待审核</small><strong>{{ pending("accounts") }}</strong></div>
          <div class="metric"><small>展商</small><strong>{{ roleCount("展商") }}</strong></div>
          <div class="metric"><small>参会者</small><strong>{{ roleCount("参会者") }}</strong></div>
        </div>
        <section class="panel">
          <div class="toolbar">
            <div class="tabs">
              <button
                v-for="s in ['待审核', '已通过', '已驳回', '全部']"
                :key="s"
                :class="{ active: tab === s }"
                @click="tab = s"
              >
                {{ s }}
              </button>
            </div>
            <div class="actions">
              <select v-model="roleFilter" aria-label="账户类型">
                <option v-for="r in ['全部', '管理员', '展商', '参会者', '工作人员']" :key="r" :value="r">
                  {{ r }}
                </option>
              </select>
              <input v-model="query" placeholder="搜索账号或网名" aria-label="搜索账号" />
            </div>
          </div>
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>账号 / 网名</th>
                  <th>账户类型</th>
                  <th>审核状态</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="u in accountRows" :key="u.id">
                  <td><strong>{{ u.nick }}</strong><br /><small>{{ u.name }}</small></td>
                  <td>{{ u.role }}</td>
                  <td><span class="badge" :class="badgeClass(u.status)">{{ u.status }}</span></td>
                  <td>
                    <div class="actions">
                      <button @click="userDetail(u.id)">查看资料</button>
                      <template v-if="u.status === '待审核'">
                        <button class="accept" @click="review('accounts', u.id, true)">通过</button>
                        <button class="reject" @click="reject('accounts', u.id)">驳回</button>
                      </template>
                      <button
                        class="link"
                        :disabled="u.id === user?.id || u.role === '管理员'"
                        @click="removeUser(u.id)"
                      >
                        删除账户
                      </button>
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
            <div v-if="!accountRows.length" class="empty">
              <div class="symbol">◇</div>
              <h3>没有匹配的账户</h3>
              <p>新的申请将在对应会议下展示。</p>
            </div>
          </div>
        </section>
      </template>

      <!-- 报名审批 -->
      <template v-else-if="page === 'joins'">
        <div class="heading">
          <div>
            <span class="eyebrow">HUIXIANG · MANAGEMENT</span>
            <h1>参会报名，有序处理。</h1>
            <p class="muted">审核用户的参会申请，通过或驳回后会发送消息通知。</p>
          </div>
        </div>
        <section class="panel">
          <div class="toolbar">
            <div class="tabs">
              <button
                v-for="s in ['待审核', '已通过', '已驳回', '全部']"
                :key="s"
                :class="{ active: tab === s }"
                @click="tab = s"
              >
                {{ s }}
              </button>
            </div>
          </div>
          <article v-for="j in joinRows" :key="j.id" class="item row">
            <div>
              <strong>{{ j.name }}</strong>
              <span class="badge" :class="badgeClass(state(j.status))">{{ state(j.status) }}</span>
              <p>{{ raw.events.find((e) => e.id === j.event_id)?.title || "会议已移除" }}</p>
              <small>申请时间：{{ fmt(j.created) }}</small>
              <p v-if="j.reason" class="notice">{{ j.reason }}</p>
            </div>
            <div v-if="j.status === 'PENDING'" class="actions">
              <button class="reject" @click="joinReview(j.id, false)">驳回报名</button>
              <button class="accept" @click="joinReview(j.id, true)">通过报名</button>
            </div>
          </article>
          <div v-if="!joinRows.length" class="empty">
            <div class="symbol">◇</div>
            <h3>暂无符合条件的报名申请</h3>
          </div>
        </section>
      </template>

      <!-- 会议审批 -->
      <template v-else-if="page === 'meetings'">
        <template v-if="detailId && currentMeeting">
          <button class="link" @click="detailId = null">← 返回会议审批</button>
          <div class="heading">
            <div>
              <span class="eyebrow">HUIXIANG · MANAGEMENT</span>
              <h1>{{ currentMeeting.title }}</h1>
              <p class="muted">{{ currentMeeting.owner }} 提交 · 全部资料随会议一起审核</p>
            </div>
            <span class="badge" :class="badgeClass(currentMeeting.status)">{{ currentMeeting.status }}</span>
          </div>
          <section class="panel">
            <div class="tabs" style="margin-bottom: 25px">
              <button
                v-for="(n, i) in ['基础信息', '详细信息', '会议议程', '展商资料']"
                :key="n"
                :class="{ active: detailTab === i }"
                @click="detailTab = i"
              >
                {{ n }}
              </button>
            </div>

            <template v-if="detailTab === 0">
              <img
                v-if="currentMeeting.cover"
                :src="currentMeeting.cover"
                alt="会议封面"
                style="width: 100%; max-height: 240px; object-fit: cover; border-radius: 18px"
              />
              <div
                v-for="[k, v] in [
                  ['会议标题', currentMeeting.title],
                  ['展商', currentMeeting.owner],
                  ['会议类型', currentMeeting.meetingType || '自动识别'],
                  ['封面标题', currentMeeting.coverTitle],
                  ['地点', currentMeeting.place],
                  ['开始时间', fmt(currentMeeting.starts)],
                  ['结束时间', fmt(currentMeeting.ends)],
                  ['预计人数', currentMeeting.capacity + ' 人'],
                ]"
                :key="k"
                class="info"
              >
                <span>{{ k }}</span><strong>{{ v }}</strong>
              </div>
              <template v-if="posterImages.length">
                <h3>轮播海报 · {{ posterImages.length }} 张</h3>
                <div class="grid">
                  <img
                    v-for="(v, i) in posterImages"
                    :key="i"
                    :src="v"
                    :alt="'海报' + (i + 1)"
                    style="width: 100%; border-radius: 16px"
                  />
                </div>
              </template>
            </template>

            <template v-else-if="detailTab === 1">
              <h2>会议介绍</h2>
              <p class="pre">{{ currentMeeting.body }}</p>
              <div class="grid">
                <article v-for="(f, i) in currentMeeting.features || []" :key="i" class="feature">
                  <h3>{{ f.title }}</h3>
                  <p>{{ f.body }}</p>
                </article>
              </div>
            </template>

            <template v-else-if="detailTab === 2">
              <div v-for="(t, i) in currentMeeting.talks || []" :key="i" class="agenda">
                <b>{{ t.starts.slice(11, 16) }}<br /><small>— {{ t.ends.slice(11, 16) }}</small></b>
                <div>
                  <h3>{{ t.title }}</h3>
                  <p>{{ t.room }} · {{ t.speaker }} · {{ t.tags }}</p>
                  <small>{{ fmt(t.starts) }} — {{ fmt(t.ends) }}</small>
                </div>
              </div>
              <div v-if="!(currentMeeting.talks || []).length" class="empty">
                <div class="symbol">◇</div>
                <h3>尚未填写议程</h3>
              </div>
            </template>

            <template v-else-if="detailTab === 3">
              <article
                v-for="(r, i) in currentMeeting.materials || []"
                :key="i"
                class="item"
              >
                <span class="badge">{{ r.type }}</span>
                <h3>{{ r.title }}</h3>
                <p>{{ r.product }}</p>
                <p class="pre">{{ r.body }}</p>
                <img
                  v-if="r.image"
                  :src="r.image"
                  style="max-width: 100%; max-height: 240px"
                  alt="资料配图"
                />
                <p v-for="(f, j) in r.files || []" :key="j">
                  <a :href="f.data" :download="f.name">↓ {{ f.name }}</a>
                </p>
              </article>
              <div v-if="!(currentMeeting.materials || []).length" class="empty">
                <div class="symbol">◇</div>
                <h3>暂无展商资料</h3>
              </div>
            </template>
          </section>

          <section class="panel row">
            <div>
              <strong>审核结论</strong>
              <p>{{ currentMeeting.reason || "通过后同步发布会议、议程和资料。" }}</p>
            </div>
            <div v-if="currentMeeting.status === '待审核'" class="actions">
              <button class="reject" @click="reject('meetings', currentMeeting.id)">驳回并说明原因</button>
              <button class="accept" @click="review('meetings', currentMeeting.id, true)">审核通过并发布</button>
            </div>
            <span v-else class="badge" :class="badgeClass(currentMeeting.status)">{{ currentMeeting.status }}</span>
          </section>
        </template>

        <template v-else>
          <div class="heading">
            <div>
              <span class="eyebrow">HUIXIANG · MANAGEMENT</span>
              <h1>从完整资料，到安心发布。</h1>
              <p class="muted">查看展商提交的全部会议内容，通过后同步公开。</p>
            </div>
          </div>
          <div class="toolbar">
            <div class="tabs">
              <button
                v-for="s in ['待审核', '已通过', '已驳回', '全部']"
                :key="s"
                :class="{ active: tab === s }"
                @click="tab = s"
              >
                {{ s }}
              </button>
            </div>
          </div>
          <div class="grid enter">
            <article v-for="m in meetingRows" :key="m.id" class="card">
              <div class="cover">
                <small>{{ m.type }} / {{ new Date(m.starts).getFullYear() }}</small>
                <h2>{{ m.coverTitle }}</h2>
              </div>
              <div class="card-body">
                <span class="badge" :class="badgeClass(m.status)">{{ m.status }}</span>
                <h3>{{ m.title }}</h3>
                <p>{{ m.owner }} · {{ m.place }}</p>
                <p>{{ fmt(m.starts) }} — {{ fmt(m.ends) }}</p>
                <div class="row">
                  <small>{{ m.capacity }} 人 · {{ db.talks.filter((t) => t.event === m.id).length }} 个议程</small>
                  <button @click="openMeetingDetail(m.id)">查看全部资料 ↗</button>
                </div>
              </div>
            </article>
          </div>
          <div v-if="!meetingRows.length" class="empty">
            <div class="symbol">◇</div>
            <h3>暂无此状态的会议</h3>
            <p>新的申请将在对应会议下展示。</p>
          </div>
        </template>
      </template>

      <!-- 问答/投票/评论/签名墙审批 -->
      <template v-else-if="['qa', 'polls', 'comments', 'wall'].includes(page)">
        <div class="heading">
          <div>
            <span class="eyebrow">HUIXIANG · MANAGEMENT</span>
            <h1>{{ reviewLabels[page][0] }}</h1>
            <p class="muted">{{ reviewLabels[page][1] }}</p>
          </div>
        </div>
        <section class="panel">
          <template v-if="!reviewChoices.length">
            <div class="empty">
              <div class="symbol">◇</div>
              <h3>暂无需要审批的会议</h3>
              <p>新的申请将在对应会议下展示。</p>
            </div>
          </template>
          <template v-else>
            <div class="toolbar">
              <select v-model="meetingId" class="select-meeting" aria-label="选择会议" @change="onMeetingChange">
                <option value="">请选择会议</option>
                <option v-for="m in reviewChoices" :key="m.id" :value="String(m.id)">
                  {{ m.title }} · {{ db.items.filter((i) => i.event === m.id && i.kind === page && i.status === "待审核").length }} 条待审核
                </option>
              </select>
              <div v-if="meetingId" class="tabs">
                <button
                  v-for="s in ['待审核', '已通过', '已驳回', '全部']"
                  :key="s"
                  :class="{ active: tab === s }"
                  @click="tab = s"
                >
                  {{ s }}
                </button>
              </div>
            </div>

            <div v-if="!meetingId" class="empty">
              <div class="symbol">◇</div>
              <h3>请先选择需要审核的会议</h3>
            </div>

            <template v-else>
              <template v-if="page === 'qa'">
                <div class="tabs">
                  <button
                    v-for="r in ['全部', '参会者', '展商']"
                    :key="r"
                    :class="{ active: roleFilter === r }"
                    @click="roleFilter = r"
                  >
                    {{ r === "参会者" ? "参会者提问" : r === "展商" ? "展商回答" : "全部申请" }}
                  </button>
                </div>
                <div v-if="roleFilter !== '展商'" class="toolbar">
                  <label>
                    提问议程
                    <select v-model="qaTalkFilter">
                      <option value="ALL">全部议程</option>
                      <option value="0">全会提问</option>
                      <option v-for="t in questionTalks" :key="t.id" :value="String(t.id)">{{ t.title }}</option>
                    </select>
                  </label>
                  <label>
                    处理状态
                    <select v-model="qaStateFilter">
                      <option v-for="[v, l] in questionStates" :key="v" :value="v">{{ l }}</option>
                    </select>
                  </label>
                </div>
              </template>

              <div class="enter">
                <article v-for="i in reviewRows" :key="i.id" class="item">
                  <div class="row">
                    <div>
                      <span class="avatar">{{ (i.author || "?").slice(0, 1) }}</span>
                      <strong>{{ i.author }}</strong>
                      <span class="badge">
                        {{ i.role }}{{ page === "qa" ? (i.role === "展商" ? "回答" : "提问") : "" }}
                      </span>
                    </div>
                    <span class="badge" :class="badgeClass(i.status)">{{ i.status }}</span>
                  </div>
                  <p v-if="i.talk" class="muted">
                    议程：{{ db.talks.find((t) => t.id === i.talk)?.title }}
                  </p>
                  <p v-if="i.question" class="note">
                    {{ page === "qa" ? "原问题" : "投票题目" }}：{{ i.question }}
                  </p>
                  <h3>{{ i.body }}</h3>

                  <template v-if="page === 'qa' && i.source === 'question'">
                    <p class="muted">
                      {{ i.votes || 0 }} 人赞同{{ i.featured ? " · 精选" : "" }}{{ i.closed ? " · 已关闭" : "" }}
                    </p>
                    <template v-if="i.status === '已通过'">
                      <p v-if="i.answer" class="note">主办方答复：{{ i.answer }}</p>
                      <div class="form-actions">
                        <button @click="manageQuestion(i.id, 'featured')">{{ i.featured ? "取消精选" : "设为精选" }}</button>
                        <button @click="manageQuestion(i.id, 'closed')">{{ i.closed ? "重新开放问题" : "关闭问题" }}</button>
                        <button class="reject" @click="reject('qa', i.id)">下架问题</button>
                      </div>
                    </template>
                  </template>

                  <template v-if="i.options">
                    <div class="grid">
                      <div v-for="(o, n) in i.options" :key="n" class="feature">
                        {{ String.fromCharCode(65 + n) }} · {{ o }}
                      </div>
                    </div>
                    <p class="muted">{{ fmt(i.starts) }} — {{ fmt(i.ends) }}</p>
                  </template>

                  <p v-if="i.reason" class="notice">
                    {{ i.status === "已删除" ? "删除理由" : "驳回原因" }}：{{ i.reason }}
                  </p>

                  <div class="form-actions">
                    <template v-if="i.status === '待审核'">
                      <button class="reject" @click="reject(page, i.id)">驳回</button>
                      <button class="accept" @click="review(page, i.id, true)">通过并公开</button>
                    </template>
                    <button
                      v-if="page === 'comments' && i.status === '已通过'"
                      class="reject"
                      @click="removePublishedComment(Number(i.sourceId))"
                    >
                      删除评论
                    </button>
                  </div>
                </article>
                <div v-if="!reviewRows.length" class="empty">
                  <div class="symbol">◇</div>
                  <h3>当前没有匹配的申请</h3>
                </div>
              </div>
            </template>
          </template>
        </section>
      </template>

      <!-- 评论举报 -->
      <template v-else-if="page === 'reports'">
        <div class="heading">
          <div>
            <span class="eyebrow">HUIXIANG · MANAGEMENT</span>
            <h1>评论举报</h1>
            <p class="muted">审核收到的举报，决定保留或删除评论。</p>
          </div>
        </div>
        <section class="panel">
          <div class="tabs">
            <button
              v-for="s in ['待审核', '已处理', '全部']"
              :key="s"
              :class="{ active: tab === s }"
              @click="tab = s"
            >
              {{ s }}
            </button>
          </div>
          <article v-for="report in reportRows" :key="report.id" class="item">
            <div class="row">
              <strong>{{ report.event_title }}</strong>
              <span class="badge" :class="badgeClass(reportLabels[report.status])">{{ reportLabels[report.status] }}</span>
            </div>
            <p class="muted">
              评论作者 {{ report.author }} · 举报人 {{ report.reporter }} · {{ fmt(report.created) }}
            </p>
            <h3>{{ report.body }}</h3>
            <p class="note">举报理由：{{ report.reason }}</p>
            <p v-if="report.resolution" class="notice">删除理由：{{ report.resolution }}</p>
            <div v-if="report.status === 'PENDING'" class="form-actions">
              <button @click="keepReportedComment(report.id)">保留评论</button>
              <button class="reject" @click="removePublishedComment(Number(report.post_id), report.id)">删除评论</button>
            </div>
            <p v-else class="muted">处理时间 {{ fmt(report.reviewed_at) }}</p>
          </article>
          <p v-if="!reportRows.length" class="muted">暂无对应的举报记录。</p>
        </section>
      </template>

      <!-- 发布签到 -->
      <template v-else-if="page === 'check'">
        <div class="heading">
          <div>
            <span class="eyebrow">HUIXIANG · MANAGEMENT</span>
            <h1>签到有序，现场从容。</h1>
            <p class="muted">仅能为当前正在进行的议程发布签到；管理员发布，工作人员核销。</p>
          </div>
        </div>
        <section class="panel">
          <h2>会议议程</h2>
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>会议 / 议程</th>
                  <th>时间 / 会场</th>
                  <th>进行情况</th>
                  <th>签到服务</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="t in checkinTalks" :key="t.id">
                  <td>
                    <small>{{ db.meetings.find((m) => m.id === t.event).title }}</small>
                    <br /><strong>{{ t.title }}</strong>
                  </td>
                  <td>
                    {{ fmt(t.starts) }} — {{ fmt(t.ends) }}<br /><small>{{ t.room }}</small>
                  </td>
                  <td><span class="badge" :class="badgeClass(stage(t))">{{ stage(t) }}</span></td>
                  <td>
                    <button
                      v-if="db.sessions.find((s) => s.talk === t.id)"
                      @click="checkResult(db.sessions.find((s) => s.talk === t.id).id)"
                    >
                      查看签到结果
                    </button>
                    <button
                      v-else
                      class="primary"
                      :disabled="stage(t) !== '进行中'"
                      @click="publishCheck(t.id)"
                    >
                      {{ stage(t) === "进行中" ? "发布签到" : stage(t) === "未开始" ? "议程尚未开始" : "议程已结束" }}
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
        <section class="panel">
          <h2>展商签到申请</h2>
          <div v-for="r in checkRequests" :key="r.id" class="item">
            <h3>{{ r.body }}</h3>
            <p>{{ fmt(r.starts) }} — {{ fmt(r.ends) }} · {{ r.author }}</p>
            <button class="reject" @click="reject('check', r.id)">驳回</button>
            <button class="accept" @click="review('check', r.id, true)">审核通过并发布</button>
          </div>
          <div v-if="!checkRequests.length" class="empty">
            <div class="symbol">◇</div>
            <h3>暂无待审核签到申请</h3>
          </div>
        </section>
      </template>

      <!-- 启动直播 -->
      <template v-else-if="page === 'live'">
        <section class="live-blank" aria-label="启动直播预留区域"></section>
      </template>

      <!-- 日志管理 -->
      <template v-else-if="page === 'logs'">
        <div class="heading">
          <div>
            <span class="eyebrow">HUIXIANG · MANAGEMENT</span>
            <h1>每一次操作，都有迹可循。</h1>
            <p class="muted">按业务分类、操作人和日期筛选，保留原始业务编号与真实操作时间。</p>
          </div>
        </div>
        <section class="panel">
          <div class="toolbar">
            <select v-model="logCategory" @change="logPage = 1" aria-label="日志分类">
              <option v-for="c in logCategories" :key="c" :value="c">{{ c }}</option>
            </select>
            <select v-model="logActor" @change="logPage = 1" aria-label="操作人">
              <option v-for="c in logActors" :key="c" :value="c">{{ c }}</option>
            </select>
            <input v-model="logDay" type="date" aria-label="日志日期" @change="logPage = 1" />
            <input v-model="query" placeholder="搜索动作、对象或账号" aria-label="搜索日志" @change="logPage = 1" />
          </div>
          <p class="muted">匹配 {{ logRows.length }} 条 · 每页20条 · 历史日志缺失的细节不会补造</p>
          <article v-for="r in logPageRows" :key="r.id" class="item">
            <div class="row">
              <strong>{{ r.action }}</strong>
              <span class="badge">{{ category(r.action) }}</span>
            </div>
            <p>{{ r.actor }} · {{ r.role }} · {{ fmt(r.time) }} · 日志#{{ r.id }}</p>
            <p class="muted">{{ r.target || "无附加业务信息" }}</p>
          </article>
          <div v-if="!logPageRows.length" class="empty">
            <div class="symbol">◇</div>
            <h3>暂无符合条件的日志</h3>
          </div>
          <div class="row">
            <button :disabled="logPage === 1" @click="logPage--">上一页</button>
            <span>{{ logPage }} / {{ logPages }}</span>
            <button :disabled="logPage === logPages" @click="logPage++">下一页</button>
          </div>
        </section>
      </template>

      <!-- 运营看板 -->
      <template v-else-if="page === 'stats'">
        <div class="heading">
          <div>
            <span class="eyebrow">HUIXIANG · MANAGEMENT</span>
            <h1>用数据，看见每一次连接。</h1>
            <p class="muted">实时业务统计 · 来源于会议、账户、内容、签到和浏览记录。</p>
          </div>
        </div>
        <div class="metrics">
          <div class="metric"><small>公开会议</small><strong>{{ approvedMeetings.length }}</strong><small>共 {{ db.meetings.length }} 场会议记录</small></div>
          <div class="metric"><small>平台账户</small><strong>{{ db.users.length }}</strong><small>当前未删除账户</small></div>
          <div class="metric"><small>全站累计浏览</small><strong>{{ db.siteViews.toLocaleString() }}</strong><small>从 {{ raw.trackingSince || "本次启用" }} 开始记录</small></div>
          <div class="metric"><small>待处理审批</small><strong>{{ pendingAll }}</strong><small>全部待处理审批合计</small></div>
        </div>

        <div class="grid">
          <section class="panel">
            <div class="row">
              <h2>近7天网站浏览趋势</h2>
              <span class="badge">PV</span>
            </div>
            <svg class="chart" viewBox="0 0 500 220" role="img" aria-label="近7天网站浏览量">
              <polyline :points="chartPolyline" fill="none" stroke="#8a73e3" stroke-width="3" />
              <template v-for="p in chartPoints" :key="p.x">
                <circle :cx="p.x" :cy="p.y" r="4" fill="#8a73e3" />
                <text :x="p.x" :y="p.labelY" text-anchor="middle">{{ p.v }}</text>
                <text :x="p.x" y="200" text-anchor="middle">{{ p.day }}</text>
              </template>
            </svg>
            <small>访问次数，非去重人数；不等于下方会议浏览量之和。</small>
          </section>

          <section class="panel">
            <h2>各会议累计浏览量</h2>
            <div v-for="m in approvedMeetings" :key="m.id" class="bar-row">
              <span>{{ m.title.split(" · ")[0] }}</span>
              <div class="track"><div class="fill" :style="{ width: (m.views / maxMeetingViews) * 100 + '%' }"></div></div>
              <strong>{{ m.views }}</strong>
            </div>
            <small>会议浏览量来自会议详情访问记录。</small>
          </section>

          <section class="panel">
            <h2>账户类型分布</h2>
            <div v-for="r in ['参会者', '展商', '工作人员', '管理员']" :key="r" class="bar-row">
              <span>{{ r }}</span>
              <div class="track"><div class="fill" :style="{ width: (roleCount(r) / maxUserCount) * 100 + '%' }"></div></div>
              <strong>{{ roleCount(r) }} 人</strong>
            </div>
          </section>

          <section class="panel">
            <h2>现场与内容概览</h2>
            <div class="metrics" style="grid-template-columns: 1fr 1fr; margin: 15px 0">
              <div class="metric"><small>签到场次</small><strong>{{ db.sessions.length }}</strong></div>
              <div class="metric"><small>已核销人次</small><strong>{{ signTotal }}</strong></div>
              <div class="metric"><small>公开评论</small><strong>{{ db.items.filter((i) => i.kind === "comments" && i.status === "已通过").length }}</strong></div>
              <div class="metric"><small>公开签名</small><strong>{{ db.items.filter((i) => i.kind === "wall" && i.status === "已通过").length }}</strong></div>
            </div>
            <small>核销按场次累计，跨议程不作去重人数。</small>
          </section>
        </div>

        <template v-if="raw.analytics">
          <section class="panel">
            <h2>访问与参与概览</h2>
            <p class="muted">
              访问会话及活跃时长从 {{ raw.analytics.engagement?.since || "本次启用" }} 开始采集；页面可见且最近60秒有操作才计时，每15秒采样。会话超过30分钟无采样后重新计算，多标签页分别计算。
            </p>
            <div class="metrics">
              <div class="metric"><small>今日访问会话</small><strong>{{ raw.analytics.today.visits }}</strong><small>今日去重账号 {{ raw.analytics.today.visitors }}</small></div>
              <div class="metric"><small>近期活跃账号</small><strong>{{ raw.analytics.online }}</strong><small>最近45秒采样，非精确在线人数</small></div>
              <div class="metric"><small>平均活跃访问时长</small><strong>{{ duration(raw.analytics.engagement.average) }}</strong><small>共 {{ raw.analytics.engagement.visits }} 个实测会话</small></div>
              <div class="metric"><small>累计活跃时长</small><strong>{{ duration(raw.analytics.engagement.seconds) }}</strong><small>不含隐藏及长时间无操作</small></div>
            </div>
          </section>

          <section class="panel">
            <h2>完整7天浏览对比</h2>
            <p>统计截至昨日，避免拿今日未完成的数据比较。</p>
            <div class="metrics">
              <div class="metric"><small>最近7天PV</small><strong>{{ raw.analytics.pvPeriods.current }}</strong><small>上一周期 {{ raw.analytics.pvPeriods.previous }}</small></div>
              <div class="metric"><small>较前7天环比</small><strong>{{ growth(raw.analytics.pvPeriods.current, raw.analytics.pvPeriods.previous, raw.analytics.pvPeriods.since, "prev") }}</strong><small>相邻两个完整7天</small></div>
              <div class="metric"><small>去年同期同比</small><strong>{{ growth(raw.analytics.pvPeriods.current, raw.analytics.pvPeriods.yearly, raw.analytics.pvPeriods.since, "yearly") }}</strong><small>去年对应7个自然日</small></div>
            </div>
          </section>

          <div class="grid">
            <section class="panel">
              <h2>参会报名</h2>
              <div class="metrics">
                <div class="metric"><small>申请记录</small><strong>{{ raw.analytics.joins.total }}</strong></div>
                <div class="metric"><small>已通过</small><strong>{{ raw.analytics.joins.approved }}</strong></div>
                <div class="metric"><small>待审核</small><strong>{{ raw.analytics.joins.pending }}</strong></div>
                <div class="metric"><small>已驳回</small><strong>{{ raw.analytics.joins.rejected }}</strong></div>
              </div>
            </section>
            <section class="panel">
              <h2>签到与问卷</h2>
              <div class="metrics">
                <div class="metric"><small>核销人次</small><strong>{{ raw.analytics.attendance.marks }}</strong></div>
                <div class="metric"><small>签到去重账号</small><strong>{{ raw.analytics.attendance.people }}</strong></div>
                <div class="metric"><small>已审核问卷</small><strong>{{ raw.analytics.surveys.questionnaires }}</strong></div>
                <div class="metric"><small>问卷提交份数</small><strong>{{ raw.analytics.surveys.submissions }}</strong></div>
              </div>
            </section>
            <section class="panel">
              <h2>角色访问分布</h2>
              <div v-for="r in raw.analytics.roles" :key="r.role" class="row">
                <strong>{{ roles[r.role] || r.role }}</strong>
                <span>{{ r.visits }} 会话 · {{ r.visitors }} 账号 · 平均{{ duration(r.average) }}</span>
              </div>
              <div v-if="!raw.analytics.roles.length" class="empty">
                <div class="symbol">◇</div>
                <h3>尚无访问采样</h3>
              </div>
            </section>
            <section class="panel">
              <h2>近7天实测访问</h2>
              <div v-for="r in raw.analytics.recentVisits" :key="r.day" class="row">
                <strong>{{ r.day }}</strong>
                <span>{{ r.visits }} 会话 · {{ r.visitors }} 账号 · 平均{{ duration(r.average) }}</span>
              </div>
              <div v-if="!raw.analytics.recentVisits.length" class="empty">
                <div class="symbol">◇</div>
                <h3>尚无访问采样</h3>
              </div>
            </section>
          </div>
        </template>

        <section v-if="raw.analytics?.forum" class="panel">
          <h2>热点广场</h2>
          <div class="metrics">
            <div class="metric"><small>公开帖子</small><strong>{{ raw.analytics.forum.posts }}</strong></div>
            <div class="metric"><small>发帖账号</small><strong>{{ raw.analytics.forum.authors }}</strong></div>
            <div class="metric"><small>公开评论</small><strong>{{ raw.analytics.forum.comments }}</strong></div>
            <div class="metric"><small>点赞</small><strong>{{ raw.analytics.forum.likes }}</strong></div>
            <div class="metric"><small>待处理举报</small><strong>{{ raw.analytics.forum.pending_reports }}</strong></div>
          </div>
          <button @click="go('forum')">进入广场管理</button>
        </section>
      </template>
    </main>

    <dialog ref="modalEl" @close="modal.kind = ''">
      <button class="close" aria-label="关闭弹窗" @click="closeModal">✕</button>

      <template v-if="modal.kind === 'user' && modal.user">
        <h2>注册资料</h2>
        <div
          v-for="[k, v] in [
            ['网名', modal.user.nick],
            ['账号', modal.user.name],
            ['真实姓名', modal.user.real],
            ['类型', modal.user.role],
            ['邮箱', modal.user.email],
            ['电话', modal.user.phone],
            ['审核状态', modal.user.status],
            ['审核备注', modal.user.reason || '无'],
          ]"
          :key="k"
          class="info"
        >
          <span>{{ k }}</span><strong>{{ v }}</strong>
        </div>
      </template>

      <template v-else-if="modal.kind === 'deleteUser' && modal.deleteUser">
        <h2>删除账户</h2>
        <p>撤销 {{ modal.deleteUser.nick }} 的访问资格，保留历史业务数据。</p>
        <form @submit.prevent="submitDeleteUser">
          <label>
            输入账号 {{ modal.deleteUser.name }} 确认
            <input v-model="modal.confirm" required />
          </label>
          <div class="form-actions">
            <button type="button" @click="closeModal">取消</button>
            <button class="reject">确认删除</button>
          </div>
        </form>
      </template>

      <template v-else-if="modal.kind === 'reject'">
        <h2>驳回申请</h2>
        <p class="muted">原因将发送给申请人。</p>
        <form @submit.prevent="submitReject">
          <label>
            驳回原因
            <textarea v-model="modal.reason" required maxlength="200"></textarea>
          </label>
          <div class="form-actions">
            <button type="button" @click="closeModal">取消</button>
            <button class="reject">确认驳回</button>
          </div>
        </form>
      </template>

      <template v-else-if="modal.kind === 'removeComment'">
        <h2>删除评论</h2>
        <p class="muted">这条评论及其所有回复将一并移除，作者会收到删除理由。</p>
        <form @submit.prevent="submitRemoveComment">
          <label>
            删除理由
            <textarea v-model="modal.reason" required maxlength="200"></textarea>
          </label>
          <div class="form-actions">
            <button type="button" @click="closeModal">取消</button>
            <button class="reject">确认删除</button>
          </div>
        </form>
      </template>

      <template v-else-if="modal.kind === 'publishCheck' && modal.talk">
        <h2>发布议程签到</h2>
        <h3>{{ modal.talk.title }}</h3>
        <p class="muted">{{ modal.talk.room }} · {{ fmt(modal.talk.starts) }} — {{ fmt(modal.talk.ends) }}</p>
        <form @submit.prevent="saveCheck">
          <div class="form-grid">
            <label>
              开始时间
              <input v-model="modal.starts" type="datetime-local" required />
            </label>
            <label>
              结束时间
              <input v-model="modal.ends" type="datetime-local" required />
            </label>
          </div>
          <p class="notice">签到时间须在议程时间范围内，不能重复发布同一议程。</p>
          <div class="form-actions">
            <button type="button" @click="closeModal">取消</button>
            <button class="accept">确认发布</button>
          </div>
        </form>
      </template>

      <template v-else-if="modal.kind === 'checkResult' && modal.result">
        <h2>签到结果 · {{ modal.result.t.title }}</h2>
        <p>{{ fmt(modal.result.s.starts) }} — {{ fmt(modal.result.s.ends) }}</p>
        <div class="metrics" style="grid-template-columns: 1fr 1fr">
          <div class="metric"><small>实际核销</small><strong>{{ modal.result.rows.length }}</strong></div>
          <div class="metric"><small>已通过报名</small><strong>{{ modal.result.eligible }}</strong></div>
        </div>
        <div class="table-wrap">
          <table>
            <tr><th>参会者</th><th>核销时间</th><th>工作人员</th></tr>
            <tr v-for="(x, i) in modal.result.rows" :key="i">
              <td>{{ x.nick }}</td>
              <td>{{ fmt(x.checked) }}</td>
              <td>{{ x.staff }}</td>
            </tr>
          </table>
        </div>
      </template>
    </dialog>

    <div class="toast" role="status" :class="{ show: !!toastMsg }">{{ toastMsg }}</div>
  </div>
</template>

<style scoped>
.admin {
  font:
    15px/1.65 "Microsoft YaHei",
    sans-serif;
  color: #26384e;
  background: #f2f6fb;
  min-height: 100vh;
  --purple: #7055e8;
  --muted: #8291a8;
  --line: #dce3f0;
}
button {
  border: 1px solid var(--line);
  border-radius: 13px;
  padding: 10px 18px;
  background: white;
  color: #40536b;
  cursor: pointer;
  transition:
    background 0.15s,
    transform 0.15s;
}
button:hover:not(:disabled) {
  background: #f1efff;
  border-color: #b2a8f6;
}
button:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
button.primary {
  background: #7055e8;
  color: white;
  border-color: #7055e8;
}
button.accept {
  background: #e2f4ec;
  color: #267053;
  border-color: #b6ddcc;
}
button.reject {
  background: #fff0eb;
  color: #a75740;
  border-color: #efc7b9;
}
button.link {
  border: 0;
  background: transparent;
  color: var(--purple);
  padding: 4px 0;
}
input,
select,
textarea {
  padding: 11px 14px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: white;
  color: #40536b;
  max-width: 100%;
  width: auto;
  min-width: 0;
  outline: none;
}
input:focus,
textarea:focus,
select:focus {
  border-color: #9c8be6;
  box-shadow: 0 0 0 3px #eeeaff;
}
textarea {
  width: 100%;
  min-height: 90px;
}
header {
  height: 82px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 0 5%;
  background: #ffffffef;
  border-bottom: 1px solid #e8edf5;
}
.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  color: var(--purple);
  font-size: 27px;
  font-weight: bold;
  text-decoration: none;
}
.brand img {
  width: 43px;
  height: 43px;
  object-fit: contain;
}
.brand small {
  font-size: 12px;
  color: var(--muted);
  font-weight: normal;
  margin-left: 12px;
}
.avatar {
  display: inline-grid;
  place-items: center;
  border-radius: 50%;
  width: 32px;
  height: 32px;
  background: #dcecef;
  color: #508591;
}
.nav {
  position: sticky;
  top: 0;
  z-index: 10;
  background: #ffffffed;
  backdrop-filter: blur(12px);
  display: flex;
  justify-content: center;
  gap: 5px;
  padding: 17px 20px;
  border-bottom: 1px solid #e8edf5;
}
.nav button {
  border-color: transparent;
  background: transparent;
  position: relative;
  padding: 10px 17px;
  white-space: nowrap;
}
.nav button.active {
  background: #ebe7ff;
  color: #6952d9;
}
.nav button:hover {
  background: #f1efff;
}
.count {
  position: absolute;
  right: -2px;
  top: -7px;
  min-width: 20px;
  height: 20px;
  padding: 0 5px;
  border: 2px solid white;
  background: #e36574;
  border-radius: 20px;
  color: white;
  font-size: 10px;
  line-height: 16px;
  font-weight: bold;
}
main {
  max-width: 1320px;
  margin: auto;
  padding: 40px 35px;
  min-height: calc(100vh - 230px);
}
h1 {
  font-size: 32px;
  line-height: 1.4;
  margin: 10px 0;
}
h2 {
  font-size: 23px;
  margin: 0 0 12px;
}
h3 {
  font-size: 18px;
  margin: 8px 0;
}
p {
  margin: 8px 0;
}
.muted,
small {
  color: var(--muted);
}
.eyebrow {
  font-size: 11px;
  letter-spacing: 3px;
  color: #9c87ef;
  font-weight: bold;
}
.heading,
.row,
.actions,
.toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 15px;
}
.heading {
  margin-bottom: 28px;
}
.actions {
  justify-content: flex-start;
  flex-wrap: wrap;
}
.metrics {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 20px;
  margin: 25px 0;
}
.metric {
  padding: 24px;
  border-radius: 20px;
  background: white;
  border: 1px solid var(--line);
}
.metric strong {
  display: block;
  font-size: 32px;
  color: #7055e8;
}
.panel {
  background: white;
  border: 1px solid var(--line);
  border-radius: 22px;
  padding: 28px;
  margin-bottom: 22px;
}
.toolbar {
  margin: 20px 0;
  flex-wrap: wrap;
}
.tabs {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.tabs button {
  background: transparent;
  border-color: transparent;
}
.tabs button.active {
  background: #ebe7ff;
  color: #6952d9;
  border-color: #d1c5ff;
}
.table-wrap {
  overflow: auto;
}
table {
  width: 100%;
  border-collapse: collapse;
  text-align: left;
}
th {
  font-size: 12px;
  color: var(--muted);
  font-weight: normal;
  padding: 14px 12px;
  background: #f7f9fc;
}
td {
  padding: 19px 12px;
  border-bottom: 1px solid #e9edf6;
}
tr:last-child td {
  border-bottom: 0;
}
.badge {
  font-size: 12px;
  display: inline-block;
  border-radius: 20px;
  padding: 4px 11px;
  background: #eee9ff;
  color: #7764c1;
  white-space: nowrap;
}
.badge.pending {
  background: #fff1d7;
  color: #ab7a29;
}
.badge.ok {
  background: #e3f6ee;
  color: #29856e;
}
.badge.no {
  background: #ffebe9;
  color: #b66358;
}
.empty {
  text-align: center;
  padding: 65px 20px;
  color: #8592a8;
}
.empty .symbol {
  font-size: 35px;
  color: #b1a2e1;
}
.select-meeting {
  width: 340px;
}
.item {
  padding: 23px 0;
  border-bottom: 1px solid #e7edf5;
}
.item:last-child {
  border: 0;
}
.grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 20px;
}
.card {
  background: white;
  border: 1px solid var(--line);
  border-radius: 20px;
  overflow: hidden;
}
.cover {
  padding: 25px;
  color: white;
  background: linear-gradient(120deg, #394698, #877be4);
  height: 145px;
  display: flex;
  flex-direction: column;
  justify-content: center;
}
.card:nth-child(even) .cover {
  background: linear-gradient(120deg, #245d70, #6bbcb2);
}
.cover small {
  color: #ffffffaa;
}
.card-body {
  padding: 24px;
}
.card-body p {
  color: #8291a8;
}
.info {
  display: grid;
  grid-template-columns: 130px 1fr;
  gap: 12px;
  padding: 17px 0;
  border-bottom: 1px solid #edf0f5;
}
.info span:first-child {
  color: #8291a8;
}
.feature {
  padding: 20px;
  background: #f6f5fd;
  border-radius: 16px;
}
.agenda {
  display: grid;
  grid-template-columns: 100px 1fr;
  gap: 20px;
  padding: 22px 0;
  border-bottom: 1px solid #edf0f5;
}
.agenda > b {
  color: #7055e8;
}
.notice {
  border-radius: 14px;
  background: #f3f0ff;
  color: #7763b0;
  padding: 14px 18px;
  margin: 15px 0;
}
.chart {
  width: 100%;
  height: 220px;
}
.chart text {
  font: 12px "Microsoft YaHei";
  fill: #8390a4;
}
.bar-row {
  display: grid;
  grid-template-columns: 155px 1fr 65px;
  gap: 12px;
  align-items: center;
  margin: 18px 0;
}
.track {
  height: 13px;
  border-radius: 20px;
  background: #f0edf9;
  overflow: hidden;
}
.fill {
  height: 100%;
  background: linear-gradient(90deg, #8b74e8, #65b4b6);
  border-radius: 20px;
}
.note {
  padding: 16px;
  background: #f7f9fc;
  border-radius: 13px;
}
.form-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 18px;
}
label {
  display: flex;
  flex-direction: column;
  gap: 7px;
  color: #65788d;
  font-size: 13px;
}
.wide {
  grid-column: 1/-1;
}
.form-actions {
  margin-top: 25px;
  display: flex;
  justify-content: flex-end;
  gap: 12px;
}
dialog {
  border: 1px solid var(--line);
  border-radius: 23px;
  padding: 28px;
  width: min(700px, 92vw);
  max-height: 85vh;
  color: #26384e;
}
dialog::backdrop {
  background: #26364d50;
  backdrop-filter: blur(4px);
}
.close {
  float: right;
}
.enter {
  animation: enter 0.4s both;
}
@keyframes enter {
  from {
    opacity: 0;
    transform: translateY(15px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}
.toast {
  position: fixed;
  bottom: 32px;
  left: 50%;
  transform: translateX(-50%);
  padding: 12px 25px;
  background: #303e59;
  color: white;
  border-radius: 12px;
  opacity: 0;
  pointer-events: none;
  z-index: 100;
}
.toast.show {
  opacity: 1;
}
.live-blank {
  min-height: 560px;
}
button:focus-visible {
  outline: 3px solid #c9bafa;
  outline-offset: 3px;
}
@media (max-width: 1000px) {
  .nav {
    justify-content: flex-start;
    overflow: auto;
  }
  .metrics {
    grid-template-columns: repeat(2, 1fr);
  }
  .grid {
    grid-template-columns: 1fr;
  }
}
@media (max-width: 600px) {
  main {
    padding: 24px 16px;
  }
  .brand small {
    display: none;
  }
  .heading {
    align-items: flex-start;
  }
  .heading h1 {
    font-size: 26px;
  }
  .metrics {
    gap: 10px;
  }
  .metric {
    padding: 17px;
  }
  .panel {
    padding: 18px;
  }
  .form-grid {
    grid-template-columns: 1fr;
  }
  .select-meeting {
    width: 100%;
  }
  .bar-row {
    grid-template-columns: 100px 1fr 45px;
  }
}
@media (prefers-reduced-motion: reduce) {
  * {
    animation: none !important;
    transition: none !important;
  }
}
</style>