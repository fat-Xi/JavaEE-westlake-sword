import { computed, reactive, ref } from "vue";
import { useRouter } from "vue-router";

import { api } from "../../../api";
import { useAppContext } from "../../../composables/use-app-context";

let workspace: any = null;

function createAdminWorkspace() {
  const router = useRouter();
  const { user, logout } = useAppContext();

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

  const roles: Record<string, string> = { ADMIN: "管理员", USER: "参会者", EXHIBITOR: "展商", STAFF: "工作人员" };
  const statusLabels: Record<string, string> = {
    PENDING: "待审核",
    APPROVED: "已通过",
    REJECTED: "已驳回",
    WITHDRAWN: "已撤销",
    REMOVED: "已删除",
    CLOSED: "已关闭",
  };
  function state(s: any) {
    return statusLabels[s] || s;
  }

  const reportLabels = { PENDING: "待审核", KEPT: "保留评论", REMOVED: "已删除" };

  const db = reactive({
    users: [] as any[],
    meetings: [] as any[],
    items: [] as any[],
    commentReports: [] as any[],
    talks: [] as any[],
    sessions: [] as any[],
    logs: [] as any[],
    traffic: [] as any[],
    siteViews: 0,
  });

  const raw = reactive({
    joins: [] as any[],
    events: [] as any[],
    analytics: null as any,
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

  let pollTimer: any = null;

  const modal = reactive({ kind: "", user: null as any, talk: null as any, starts: "", ends: "", result: null as any });

  async function run(work: any) {
    busy.value = true;
    try {
      await work();
    } catch (e: any) {
      ElMessage.error(e.message);
    } finally {
      busy.value = false;
    }
  }

  function fmt(s: any) {
    if (!s) return "—";
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? s : d.toLocaleString("zh-CN", { hour12: false });
  }

  function stage(m: any) {
    return new Date(m.ends) < new Date()
      ? "已结束"
      : new Date(m.starts) > new Date()
        ? "未开始"
        : "进行中";
  }

  function badgeClass(s: any) {
    if (s === "待审核") return "pending";
    if (s === "已通过" || s === "进行中") return "ok";
    if (s === "已驳回") return "no";
    return "";
  }

  function pending(key: any) {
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
    db.users = (desk.users || []).map((u: any) => ({
      ...u,
      nick: u.nick || u.name,
      real: u.real_name,
      role: roles[u.role],
      status: state(u.status),
    }));
    db.meetings = (desk.meetings || []).map((m: any) => {
      const p = JSON.parse(m.payload || "{}");
      const e = (desk.events || []).find((e: any) => e.id === m.event_id);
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
          talks: [] as any[],
          features: [],
          materials: [],
        });
    db.talks = (desk.talks || []).map((t: any) => ({ ...t, event: t.event_id }));
    db.sessions = (desk.sessions || []).map((s: any) => ({ ...s, talk: s.talk_id }));
    db.items = [
      ...(desk.questions || [])
        .filter((r: any) => r.status !== "WITHDRAWN")
        .map((r: any) => ({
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
        .filter((r: any) => r.status !== "WITHDRAWN")
        .map((r: any) => ({
          ...r,
          id: "p" + r.id,
          source: "post",
          sourceId: r.id,
          event: r.event_id,
          kind: r.kind === "COMMENT" ? "comments" : "wall",
          role: "参会者",
          status: state(r.status),
        })),
      ...(desk.interactions || []).map((r: any) => {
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
    db.logs = (desk.logs || []).map((l: any) => ({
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
      return (desk.traffic || []).find((r: any) => r.day === key)?.views || 0;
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

  function applyPage(key: any) {
    page.value = key;
    tab.value = key === "comments" ? "全部" : "待审核";
    meetingId.value = "";
    query.value = "";
    roleFilter.value = "全部";
    qaTalkFilter.value = "ALL";
    qaStateFilter.value = "ALL";
    detailId.value = null;
    logPage.value = 1;
  }

  function go(key: any) {
    if (key === "forum") {
      router.push({ name: "topic", query: { view: "admin" } });
      return;
    }
    applyPage(key);
    router.push({ name: "admin-" + key });
    api("/visits", "POST", { page: "admin/" + key }).catch(() => {});
    run(load);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function signOut() {
    logout();
  }

  function openModal(kind: any) {
    modal.kind = kind;
  }

  const modalTitle = computed(() => {
    if (modal.kind === "user") return "注册资料";
    if (modal.kind === "publishCheck") return "发布议程签到";
    if (modal.kind === "checkResult") return `签到结果 · ${modal.result.t.title}`;
    return "";
  });

  const modalOpen = computed({
    get: () => modal.kind !== "",
    set: (v) => {
      if (!v) modal.kind = "";
    },
  });

  function closeModal() {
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

  function userDetail(id: any) {
    modal.user = db.users.find((u) => u.id === id);
    openModal("user");
  }

  async function removeUser(id: any) {
    const u = db.users.find((u) => u.id === id);
    if (id === user.value?.id || u.role === "管理员") return;
    try {
      const { value } = await ElMessageBox.prompt(
        `撤销 ${u.nick} 的访问资格，保留历史业务数据。输入账号 ${u.name} 确认。`,
        "删除账户",
        {
          inputPlaceholder: "请输入账号确认",
          inputValidator: (v) => v === u.name || "输入的账号不一致",
          confirmButtonText: "确认删除",
          cancelButtonText: "取消",
        },
      );
      await run(async () => {
        await api(`/admin/users/${u.id}/delete`, "POST", { name: value });
        await load();
        ElMessage.success("账户已删除，历史业务记录保留");
      });
    } catch {
      return;
    }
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

  function openMeetingDetail(id: any) {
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

  function matchesQuestionFilter(item: any) {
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

  async function review(kind: any, id: any, pass: any, reason = "") {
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
      ElMessage.success(pass ? "审核通过，已发送通知" : "已驳回并通知申请人");
    });
  }

  async function reject(kind: any, id: any) {
    try {
      const { value } = await ElMessageBox.prompt(
        "原因将发送给申请人。",
        "驳回申请",
        {
          inputType: "textarea",
          inputPlaceholder: "请输入驳回原因",
          inputValidator: (v) => {
            if (!v.trim()) return "请填写驳回原因";
            if (v.length > 200) return "最多200字";
            return true;
          },
          confirmButtonText: "确认驳回",
          cancelButtonText: "取消",
        },
      );
      await review(kind, id, false, value.trim());
    } catch {
      return;
    }
  }
  const reportRows = computed(() =>
    db.commentReports.filter(
      (report) =>
        tab.value === "全部" || (tab.value === "待审核") === (report.status === "PENDING"),
    ),
  );

  async function removePublishedComment(id: any, reportId: any = null) {
    try {
      const { value } = await ElMessageBox.prompt(
        "这条评论及其所有回复将一并移除，作者会收到删除理由。",
        "删除评论",
        {
          inputType: "textarea",
          inputPlaceholder: "请输入删除理由",
          inputValidator: (v) => {
            if (!v.trim()) return "请填写删除理由";
            if (v.length > 200) return "最多200字";
            return true;
          },
          confirmButtonText: "确认删除",
          cancelButtonText: "取消",
        },
      );
      await run(async () => {
        if (reportId) {
          await api(`/review/comment-reports/${reportId}`, "PUT", { remove: true, reason: value.trim() });
        } else {
          await api(`/review/posts/${id}`, "DELETE", { reason: value.trim() });
        }
        await load();
        ElMessage.success("评论及其回复已删除");
      });
    } catch {
      return;
    }
  }

  async function keepReportedComment(id: any) {
    await run(async () => {
      await api(`/review/comment-reports/${id}`, "PUT", { remove: false });
      await load();
      ElMessage.success("举报已处理，评论已保留");
    });
  }

  async function manageQuestion(id: any, action: any) {
    const question = db.items.find((item) => item.id === id && item.source === "question");
    if (!question) return;
    await run(async () => {
      await api(`/review/questions/${question.sourceId}/state`, "PUT", {
        [action]: !question[action],
      });
      await load();
      ElMessage.success("提问状态已更新");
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

  function date(offset: any) {
    const d = new Date(Date.now() + offset * 3600000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }

  function publishCheck(id: any) {
    const t = db.talks.find((t) => t.id === id);
    if (stage(t) !== "进行中") {
      ElMessage.warning("仅可为进行中的议程发布签到");
      return;
    }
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
      ElMessage.success("签到场次已发布");
    });
  }

  async function checkResult(id: any) {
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

  async function joinReview(id: any, pass: any) {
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
      await api(`/admin/joins/${id}`, "POST", { pass, reason });
      await load();
      ElMessage.success("报名审核完成");
    });
  }
  const logCategories = ["全部", "报名", "会议", "问答", "账户", "权限", "系统"];
  function category(l: any) {
    if (l.action.includes("报名")) return "报名";
    if (l.action.includes("会议")) return "会议";
    if (l.action.includes("问答") || l.action.includes("提问")) return "问答";
    if (l.action.includes("账户") || l.action.includes("登录") || l.action.includes("签到")) return "账户";
    if (l.action.includes("权限") || l.action.includes("审核")) return "权限";
    return "系统";
  }
  const logActors = ["全部", "管理员", "参会者", "展商", "工作人员", "历史账户"];
  const logRows = computed(() =>
    db.logs.filter(
      (l) =>
        (logCategory.value === "全部" || category(l) === logCategory.value) &&
        (logActor.value === "全部" || l.role === logActor.value) &&
        (!logDay.value || new Date(l.time).toLocaleDateString("sv-SE") === logDay.value) &&
        `${l.actor} ${l.action} ${l.target}`.includes(query.value),
    ),
  );
  const logPages = computed(() => Math.max(1, Math.ceil(logRows.value.length / 20)));
  const logPageRows = computed(() =>
    logRows.value.slice((logPage.value - 1) * 20, logPage.value * 20),
  );

  const approvedMeetings = computed(() => db.meetings.filter((m) => m.status === "已通过"));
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

  function roleCount(r: any) {
    return db.users.filter((u) => u.role === r).length;
  }

  function duration(n: any) {
    const seconds = Math.round(Number(n) || 0);
    return Math.floor(seconds / 60) + "分" + (seconds % 60) + "秒";
  }
  function growth(value: any, previous: any, since: any, kind: any) {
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

  function startPolling() {
    if (pollTimer) return;
    pollTimer = setInterval(async () => {
      if (busy.value || document.hidden) return;
      try {
        await load();
      } catch {
        /* 静默轮询失败，等待下一轮。 */
      }
    }, 15000);
  }

  function stopPolling() {
    clearInterval(pollTimer);
    pollTimer = null;
  }

  return {
    user,
    modules,
    roles,
    db,
    raw,
    page,
    tab,
    meetingId,
    roleFilter,
    query,
    detailId,
    detailTab,
    qaTalkFilter,
    qaStateFilter,
    logCategory,
    logActor,
    logDay,
    logPage,
    busy,
    modal,
    modalTitle,
    modalOpen,
    fmt,
    stage,
    badgeClass,
    pending,
    applyPage,
    go,
    signOut,
    openModal,
    closeModal,
    state,
    reportLabels,
    accountRows,
    userDetail,
    removeUser,
    meetingRows,
    currentMeeting,
    posterImages,
    openMeetingDetail,
    reviewChoices,
    questionTalks,
    questionStates,
    matchesQuestionFilter,
    reviewRows,
    reviewLabels,
    onMeetingChange,
    review,
    reject,
    reportRows,
    removePublishedComment,
    keepReportedComment,
    manageQuestion,
    checkinTalks,
    checkRequests,
    date,
    publishCheck,
    saveCheck,
    checkResult,
    joinRows,
    joinReview,
    logCategories,
    category,
    logActors,
    logRows,
    logPages,
    logPageRows,
    approvedMeetings,
    pendingAll,
    signTotal,
    chartPoints,
    chartPolyline,
    maxMeetingViews,
    maxUserCount,
    roleCount,
    duration,
    growth,
    init,
    startPolling,
    stopPolling,
  };
}

export function useAdminWorkspace() {
  if (!workspace) workspace = createAdminWorkspace();
  return workspace;
}