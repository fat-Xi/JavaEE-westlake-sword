<script setup>
// 展商工作台原生页面：弃用 iframe，原样迁入 public/exhibitor 的业务逻辑与样式。
import { computed, inject, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import QRCode from "qrcode";

import { api } from "../../api";

const { logout, showForum, page: appPage } = inject("app");

const steps = [
  "会议基础信息",
  "会议详细信息",
  "会议议程",
  "展商资料",
  "效果预览",
  "发布会议",
];
const tabs = [
  "活动详情",
  "会议议程",
  "直播和回放",
  "展商内容",
  "会议提问",
  "议程投票",
  "评论区",
  "签名墙",
];
const meetingTypeOptions = ["", "数据安全", "人工智能", "云安全", "现场体验", "行业交流", "技术论坛", "成果发布", "其他"];
const stepDescriptions = [
  "封面用于会议列表，海报用于活动详情顶部。",
  "以下内容将原样呈现在参会者的活动详情中。",
  "时间、会场、嘉宾与标签同步呈现在会议议程中。",
  "统一管理展商介绍、会议资讯、成果与附件。",
  "",
  "提交后进入待审核，审核通过后公开展示。",
];
const aiShortcuts = ["我的会议审核进度", "会议发布需要哪些资料", "有哪些问题待回答", "整理我的签到和投票结果"];

const meetings = ref([]);
const profile = ref({ nick: "", realName: "", avatar: "" });
const page = ref("home");
const step = ref(0);
const selected = ref(null);
const detailTab = ref(0);
const filter = ref("全部");
const query = ref("");
const editor = ref(null);
const newId = ref(null);
const interactionTab = ref(0);
const materialFilter = ref("展商介绍");
const editCategory = ref("展商介绍");
const surveyDraft = ref(null);
const slideIndex = ref(0);
const slidePaused = ref(false);
const aiHistory = ref([]);
const aiBusy = ref(false);
const aiQuestion = ref("");
const toastMsg = ref("");
const sending = ref(false);
const loadError = ref("");
const modalEl = ref(null);

const modal = reactive({
  kind: "",
  talkIndex: -1,
  talk: { title: "", starts: "", ends: "", room: "", speaker: "", tags: "" },
  materialIndex: -1,
  materialDraft: null,
  check: null,
});
const mapShown = reactive({});
const checkForm = reactive({ talk: 0, starts: "", ends: "" });

let toastTimer = null;
let aiTimer = null;
let pollTimer = null;
let carouselTimer = null;

const activeMeeting = computed(() => meetings.value.find((m) => m.id === selected.value) || null);
const displayMeeting = computed(() => (page.value === "preview" ? editor.value : activeMeeting.value));
const previewing = computed(() => page.value === "preview");
const slides = computed(() => (displayMeeting.value ? liveSlides(displayMeeting.value) : []));
const filteredMeetings = computed(() =>
  meetings.value.filter(
    (m) => (filter.value === "全部" || m.status === filter.value) && (m.title + m.place).includes(query.value),
  ),
);
const checkOptions = computed(() =>
  activeMeeting.value
    ? activeMeeting.value.talks.map((t, i) => ({ t, i })).filter(({ t }) => new Date(t.ends) > new Date())
    : [],
);
const normalPolls = computed(() => (activeMeeting.value ? activeMeeting.value.polls.filter((p) => !p.surveyId) : []));
const approvedNormalPolls = computed(() => normalPolls.value.filter((p) => p.status === "已通过"));
const surveyPolls = computed(() => (activeMeeting.value ? activeMeeting.value.polls.filter((p) => p.surveyId) : []));
const releaseIssue = computed(() => (editor.value ? invalid() : null));
const releaseSteps = computed(() => {
  const e = editor.value;
  if (!e) return [];
  return [
    ["基础信息", !!e.title && !!e.cover && !!e.poster],
    ["会议详细信息", !!e.content && e.features.every((x) => x.title && x.body)],
    ["会议议程", e.talks.length > 0],
    ["展商资料（选填）", true],
  ].map(([label, ok]) => ({ label, ok }));
});

function esc(v) {
  return String(v ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
}
function clone(x) {
  return JSON.parse(JSON.stringify(x));
}
function time(v) {
  return v ? String(v).replace("T", " ") : "待填写";
}
function toast(s) {
  toastMsg.value = s;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toastMsg.value = ""), 3300);
}
function badgeClass(s) {
  return { 进行中: "live", 已通过: "approved", 待审核: "pending", 已结束: "ended", 草稿: "draft", 已驳回: "rejected", 待回答: "pending" }[s] || "";
}
function unread(m) {
  return (m.questions || []).filter((q) => q.status === "待回答").length;
}
function meetingType(m) {
  return (
    m.meetingType ||
    (m.title.includes("AI")
      ? "人工智能"
      : m.title.includes("云")
        ? "云安全"
        : m.title.includes("签到")
          ? "现场体验"
          : m.title.includes("交流")
            ? "行业交流"
            : "数据安全")
  );
}
function posterImages(m) {
  return m.posters?.length ? m.posters : m.poster ? [m.poster] : [];
}
function liveSlides(m) {
  const images = posterImages(m);
  return [
    ...(images.length ? images : [""]).map((p) => ({ image: p, target: 0, title: m.title })),
    { target: 1, title: "会议议程" },
    { target: 7, title: "签名墙 · 让相遇留下回响" },
  ];
}
function slidePosition(i, n) {
  return i === slideIndex.value ? "center" : i === (slideIndex.value + 1) % n ? "next" : i === (slideIndex.value + n - 1) % n ? "prev" : "outside";
}
function agendaStatus(t) {
  const now = new Date();
  return new Date(t.ends) <= now ? "已结束" : new Date(t.starts) > now ? "未开始" : "正在进行";
}
function liveMedia(m, t) {
  const ended = new Date(t.ends) <= new Date();
  const live = new Date(t.starts) <= new Date() && !ended;
  let url = ended ? t.replay_url : live && t.live_on ? t.live_url : "";
  if (url && /^\/api\/talks\/\d+\/replay$/.test(url)) url = `/api/exhibitor/meetings/${m.id}/replays/${t.id}`;
  const kind =
    url && /^(https?:\/\/|\/api\/)/.test(url)
      ? /\.(mp4|webm)(\?.*)?$/i.test(url) || url.startsWith("/api/")
        ? "video"
        : "iframe"
      : "";
  return { url, kind, ended, live };
}
function signatureText(row) {
  const font = ["sans", "serif", "hand", "bold", "round", "brush"].includes(row.font) ? row.font : "sans";
  return `<p class="font-${font}">${esc(row.body)}</p>`;
}
function signatureNotes(rows) {
  return rows.slice(0, 8).map(signatureText).join("") || "<p>期待第一份祝福</p>";
}
function pollValue(p, i) {
  return p.results?.[i] || 0;
}
function pollTotal(p) {
  return p.options.reduce((a, _, i) => a + (p.results?.[i] || 0), 0);
}
function pollPercent(p, i) {
  const total = pollTotal(p);
  return total ? Math.round((pollValue(p, i) / total) * 100) : 0;
}
function blank() {
  return {
    id: null,
    status: "预览",
    title: "",
    place: "",
    starts: "",
    ends: "",
    capacity: "",
    cover: "",
    poster: "",
    posters: [],
    coverTitle: "",
    meetingType: "",
    content: "",
    features: [
      { title: "", body: "" },
      { title: "", body: "" },
      { title: "", body: "" },
    ],
    talks: [],
    materials: [],
    checks: [],
    polls: [],
    questions: [],
    log: [],
  };
}

async function run(work) {
  if (sending.value) return;
  sending.value = true;
  try {
    await work();
  } catch (e) {
    toast(e.message);
  } finally {
    sending.value = false;
  }
}

async function reload() {
  meetings.value = await api("/exhibitor/meetings");
}

function go(p) {
  if (p !== "ai") {
    clearTimeout(aiTimer);
    aiBusy.value = false;
  }
  if (p === "detail" || p === "preview") slideIndex.value = 0;
  api("/visits", "POST", { page: "exhibitor/" + p }).catch(() => {});
  if (p === "forum") return showForum();
  if (p === "profile") return (appPage.value = "mine");
  page.value = p;
  window.scrollTo({ top: 0, behavior: "instant" });
}

function newMeeting() {
  editor.value = blank();
  step.value = 0;
  go("editor");
}
function openMeeting(id) {
  selected.value = id;
  detailTab.value = 0;
  go("detail");
}
function editMeeting() {
  editor.value = clone(activeMeeting.value);
  step.value = 0;
  go("editor");
}
function stepTo(n) {
  if (n === 4) return preview();
  step.value = n;
  window.scrollTo({ top: 0, behavior: "instant" });
}

async function imageData(f) {
  if (!f || !f.type.startsWith("image/")) throw Error("请选择图片文件");
  if (f.size > 5 * 1024 * 1024) throw Error("图片请小于5MB");
  const b = await createImageBitmap(f);
  const c = document.createElement("canvas");
  const r = Math.min(1, 1400 / Math.max(b.width, b.height));
  c.width = b.width * r;
  c.height = b.height * r;
  c.getContext("2d").drawImage(b, 0, 0, c.width, c.height);
  b.close();
  return c.toDataURL("image/jpeg", 0.8);
}
async function readImage(e, k) {
  try {
    editor.value[k] = await imageData(e.target.files[0]);
  } catch (err) {
    toast(err.message);
  }
}
async function readPosters(e) {
  try {
    const files = [...e.target.files];
    const existing = posterImages(editor.value);
    if (existing.length + files.length > 8) throw Error("最多上传8张海报，请先移除不需要的图片");
    const added = await Promise.all(files.map(imageData));
    editor.value.posters = [...existing, ...added];
    editor.value.poster = editor.value.posters[0] || "";
  } catch (err) {
    toast(err.message);
    e.target.value = "";
  }
}
function movePoster(i, step) {
  editor.value.posters = [...posterImages(editor.value)];
  [editor.value.posters[i], editor.value.posters[i + step]] = [editor.value.posters[i + step], editor.value.posters[i]];
  editor.value.poster = editor.value.posters[0];
}
function removePoster(i) {
  editor.value.posters = posterImages(editor.value).filter((_, n) => n !== i);
  editor.value.poster = editor.value.posters[0] || "";
}

function openTalkDialog(i) {
  modal.kind = "talk";
  modal.talkIndex = i;
  modal.talk =
    i < 0
      ? { title: "", starts: editor.value.starts, ends: editor.value.ends, room: "", speaker: "", tags: "" }
      : { ...editor.value.talks[i] };
  openModal();
}
function saveTalk() {
  const t = { ...modal.talk };
  const e = editor.value;
  if (t.ends <= t.starts || t.starts < e.starts || t.ends > e.ends) return toast("议程开始须早于结束，且位于会议时间内。");
  if (e.talks.some((x, j) => j !== modal.talkIndex && x.room === t.room && x.starts < t.ends && x.ends > t.starts))
    return toast("同一会场在该时间已有议程，请调整时间。");
  if (modal.talkIndex < 0) e.talks.push(t);
  else e.talks[modal.talkIndex] = { ...e.talks[modal.talkIndex], ...t };
  closeModal();
  toast("议程已保存");
}
function removeTalk(i) {
  if (confirm("删除此议程？")) editor.value.talks.splice(i, 1);
}

function openMaterialDialog(i) {
  modal.kind = "material";
  modal.materialIndex = i;
  modal.materialDraft = clone(
    i < 0
      ? { type: editCategory.value, title: "", product: "", body: "", image: "", files: [] }
      : editor.value.materials[i],
  );
  openModal();
}
async function materialImage(e) {
  try {
    modal.materialDraft.image = await imageData(e.target.files[0]);
  } catch (err) {
    toast(err.message);
  }
}
async function addFiles(e) {
  for (const file of e.target.files) {
    if (file.size > 2 * 1024 * 1024) {
      toast("附件过大，请选择2MB以内文件");
      continue;
    }
    const data = await new Promise((r) => {
      const rd = new FileReader();
      rd.onload = () => r(rd.result);
      rd.readAsDataURL(file);
    });
    modal.materialDraft.files.push({ name: file.name, size: Math.ceil(file.size / 1024) + " KB", data });
  }
}
function saveMaterial() {
  const d = modal.materialDraft;
  if (modal.materialIndex < 0) editor.value.materials.push(d);
  else editor.value.materials[modal.materialIndex] = d;
  closeModal();
  toast("资料与附件已保存");
}
function removeMaterial(i) {
  if (confirm("移除这份资料及附件？")) editor.value.materials.splice(i, 1);
}

function invalid() {
  const e = editor.value;
  for (const [k, l] of [
    ["cover", "封面图片"],
    ["poster", "海报图片"],
    ["title", "会议标题"],
    ["place", "会议地点"],
    ["starts", "开始时间"],
    ["ends", "结束时间"],
    ["capacity", "预计人数"],
  ])
    if (!String(e[k] ?? "").trim()) return [0, k, `请完善${l}`];
  if (e.ends <= e.starts) return [0, "ends", "结束时间须晚于开始时间"];
  if (!Number.isInteger(Number(e.capacity)) || Number(e.capacity) < 1) return [0, "capacity", "预计人数须为正整数"];
  if (!e.content.trim()) return [1, "content", "请填写会议介绍"];
  for (let i = 0; i < 3; i++)
    for (const k of ["title", "body"])
      if (!e.features[i][k].trim()) return [1, `features-${i}-${k}`, `请完善亮点 ${i + 1}`];
  if (!e.talks.length) return [2, "talks", "请至少添加一个议程"];
  if (e.talks.some((t) => t.starts < e.starts || t.ends > e.ends || t.ends <= t.starts))
    return [2, "talks", "会议时间已改变，请调整议程时间范围"];
  if (new Date(e.starts) <= new Date()) return [0, "starts", "会议开始时间须晚于当前时间"];
  return null;
}
function validate() {
  const issue = invalid();
  if (!issue) return true;
  step.value = issue[0];
  page.value = "editor";
  nextTick(() => {
    const el = document.getElementById("field-" + issue[1]);
    if (el) {
      el.scrollIntoView({ block: "center", behavior: "instant" });
      el.classList.add("flash");
      const note = document.createElement("p");
      note.className = "error-note";
      note.textContent = issue[2];
      el.append(note);
      setTimeout(() => {
        el.classList.remove("flash");
        note.remove();
      }, 2800);
      el.querySelector("input,textarea")?.focus({ preventScroll: true });
    }
    toast(issue[2]);
  });
  return false;
}
function preview() {
  if (!validate()) return;
  detailTab.value = 0;
  go("preview");
}
async function publish() {
  if (!validate()) return;
  await run(async () => {
    const r = await api("/exhibitor/meetings", "POST", editor.value);
    await reload();
    newId.value = r.id;
    filter.value = "全部";
    query.value = "";
    go("home");
    toast("会议已提交，等待管理员审核");
    setTimeout(() => (newId.value = null), 1200);
  });
}
async function withdrawMeeting() {
  if (!confirm("撤销审核并进入修改？未重新提交前不会公开展示。")) return;
  const m = clone(activeMeeting.value);
  await run(async () => {
    await api(`/exhibitor/meetings/${m.id}/withdraw`, "POST");
    await reload();
    editor.value = m;
    step.value = 0;
    go("editor");
    toast("已撤销审核，可修改后重新提交");
  });
}

function moveSlide(step) {
  const n = slides.value.length;
  if (!n) return;
  slideIndex.value = (slideIndex.value + step + n) % n;
}
function chooseSlide(i) {
  if (i !== slideIndex.value) return moveSlide(i - slideIndex.value);
  const s = slides.value[i];
  if (s) selectDetail(s.target);
}
function selectDetail(n) {
  detailTab.value = n;
  nextTick(() => {
    document.querySelector(".detail-body")?.scrollIntoView({ block: "start", behavior: "smooth" });
  });
}
async function toggleAgenda(i) {
  if (page.value === "preview") return toast("提交并审核通过后可添加日程");
  await run(async () => {
    const t = activeMeeting.value.talks[i];
    await api(`/exhibitor/meetings/${selected.value}/plans/${t.id}`, t.saved ? "DELETE" : "POST");
    t.saved = !t.saved;
  });
}
function toggleMap(i) {
  mapShown[i] = !mapShown[i];
}

function initCheckForm() {
  const opts = checkOptions.value;
  if (!opts.length) return;
  checkForm.talk = opts[0].i;
  checkForm.starts = opts[0].t.starts.slice(0, 16);
  checkForm.ends = opts[0].t.ends.slice(0, 16);
}
function checkTimes() {
  const t = activeMeeting.value.talks[checkForm.talk];
  if (!t) return;
  checkForm.starts = t.starts.slice(0, 16);
  checkForm.ends = t.ends.slice(0, 16);
}
async function submitCheck() {
  const m = activeMeeting.value;
  const f = { talk: Number(checkForm.talk), starts: checkForm.starts, ends: checkForm.ends };
  f.talkId = m.talks[f.talk].id;
  await run(async () => {
    await api(`/exhibitor/meetings/${m.id}/interactions/CHECK`, "POST", f);
    await reload();
    toast("签到已提交审核");
  });
}
function showCheck(c) {
  modal.kind = "check";
  modal.check = c;
  openModal();
  nextTick(async () => {
    const m = activeMeeting.value;
    const url = `${location.origin}/?event=${m.eventId}&attendance=${c.id}&code=${c.code}`;
    const canvas = document.getElementById("attendance-qr");
    if (canvas) {
      await QRCode.toCanvas(canvas, url, { width: 220 });
      const link = document.getElementById("qr-download");
      if (link) link.href = canvas.toDataURL();
    }
  });
}

function emptyQuestion() {
  return { title: "", type: "SINGLE", required: true, min: 1, max: 1, options: ["", ""] };
}
function addQuestion() {
  if (surveyDraft.value.questions.length >= 30) return toast("最多30题");
  surveyDraft.value.questions.push(emptyQuestion());
}
function removeQuestion(i) {
  if (surveyDraft.value.questions.length <= 1) return toast("至少保留一道题");
  surveyDraft.value.questions.splice(i, 1);
}
function addOption(i) {
  const q = surveyDraft.value.questions[i];
  if (q.options.length >= 26) return toast("最多26个选项");
  q.options.push("");
}
function removeOption(i, j) {
  const q = surveyDraft.value.questions[i];
  if (q.options.length <= 2) return toast("至少两个选项");
  q.options.splice(j, 1);
  q.max = Math.min(q.max, q.options.length);
  q.min = Math.min(q.min, q.max);
}
function updateQuestionType(i) {
  const q = surveyDraft.value.questions[i];
  if (q.type === "SINGLE") q.min = q.max = 1;
}
async function submitSurvey() {
  const m = activeMeeting.value;
  const d = surveyDraft.value;
  d.starts = m.starts;
  d.releaseMode = "AUTO";
  if (new Date(d.starts) < new Date(m.starts) || new Date(d.ends) > new Date(m.ends) || new Date(d.ends) <= new Date())
    return toast("投票时间须在会议时间内");
  await run(async () => {
    d.starts = m.starts;
    d.releaseMode = "AUTO";
    await api(`/exhibitor/meetings/${selected.value}/interactions/POLL`, "POST", d);
    surveyDraft.value = null;
    await reload();
    toast("整份问卷已提交审核");
  });
}
async function releasePoll(id, survey) {
  await run(async () => {
    await api(`/exhibitor/meetings/${selected.value}/${survey ? "surveys" : "polls"}/${id}/release`, "POST");
    await reload();
    toast("投票已开放");
  });
}
async function submitAnswer(qid) {
  const answer = (activeMeeting.value.questions.find((q) => q.id === qid)?.answer || "").trim();
  if (!answer) return;
  await run(async () => {
    await api(`/exhibitor/meetings/${selected.value}/interactions/ANSWER`, "POST", { questionId: qid, answer });
    await reload();
    toast("回答已提交审核，通过前不会公开");
  });
}
async function withdrawInteraction(kind, id) {
  if (!confirm("撤销这条内容的审核？")) return;
  const m = activeMeeting.value;
  const row = m[kind].find((x) => x.id === id);
  const reviewId = kind === "questions" ? row.reviewId : id;
  await run(async () => {
    await api(`/exhibitor/interactions/${reviewId}/withdraw`, "POST");
    await reload();
    toast("已撤销审核");
  });
}

function scrollChat() {
  nextTick(() => {
    const feed = document.querySelector(".chat-feed");
    if (feed) feed.scrollTop = feed.scrollHeight;
  });
}
async function askExhibitor() {
  if (aiBusy.value) return;
  const q = aiQuestion.value.trim();
  if (!q) return;
  aiBusy.value = true;
  aiHistory.value.push({ q, shown: "正在查阅会议资料…" });
  scrollChat();
  try {
    const result = await api("/exhibitor/ai", "POST", { question: q });
    if (page.value !== "ai") return;
    const r = aiHistory.value[aiHistory.value.length - 1];
    const letters = Array.from(result.answer);
    let i = 0;
    function tick() {
      if (page.value !== "ai") return;
      r.shown = letters.slice(0, ++i).join("");
      scrollChat();
      if (i < letters.length) aiTimer = setTimeout(tick, 12);
      else {
        aiBusy.value = false;
        aiQuestion.value = "";
        scrollChat();
      }
    }
    tick();
  } catch (err) {
    toast(err.message);
    aiBusy.value = false;
    aiQuestion.value = "";
  }
}

function signOut() {
  logout();
}
function openModal() {
  nextTick(() => modalEl.value?.showModal());
}
function closeModal() {
  modalEl.value?.close();
  modal.kind = "";
}

watch([interactionTab, () => activeMeeting.value?.id, page], () => {
  if (page.value !== "interaction") return;
  const m = activeMeeting.value;
  if (!m) return;
  if (interactionTab.value === 0) initCheckForm();
  if (interactionTab.value === 1 && (!surveyDraft.value || surveyDraft.value.meeting !== m.id))
    surveyDraft.value = {
      meeting: m.id,
      title: "",
      starts: m.starts.slice(0, 16),
      ends: "",
      releaseMode: "AUTO",
      questions: [emptyQuestion()],
    };
});

onMounted(async () => {
  try {
    const me = await api("/me");
    if (me.role !== "EXHIBITOR" || me.status !== "APPROVED") throw Error("此页面仅供已审核展商使用");
    const p = await api("/profile");
    profile.value = { nick: p.nick || "", realName: p.realName || "", avatar: p.avatar || "" };
    await reload();
  } catch (e) {
    loadError.value = e.message || "加载失败";
  }
  api("/visits", "POST", { page: "exhibitor/home" }).catch(() => {});
  pollTimer = setInterval(async () => {
    if (!["home", "detail", "interaction"].includes(page.value) || sending.value) return;
    try {
      meetings.value = await api("/exhibitor/meetings");
    } catch {}
  }, 15000);
  carouselTimer = setInterval(() => {
    if (["detail", "preview"].includes(page.value) && !slidePaused.value && !document.hidden && window.scrollY < 250) moveSlide(1);
  }, 3500);
});
onBeforeUnmount(() => {
  clearTimeout(toastTimer);
  clearTimeout(aiTimer);
  clearInterval(pollTimer);
  clearInterval(carouselTimer);
});
</script>

<template>
  <div class="exhibitor-app">
    <header>
      <a class="brand" href="#home"><img src="/logo.png" alt="会享" />会享<span>展商工作台</span></a>
      <nav>
        <button :class="{ active: ['home', 'detail', 'interaction'].includes(page) }" @click="go('home')">我发布的会议</button>
        <button :class="{ active: ['editor', 'preview'].includes(page) }" @click="newMeeting()">发布新的会议</button>
        <button :class="{ active: page === 'ai' }" @click="go('ai')">AI 助手</button>
        <button :class="{ active: page === 'forum' }" @click="go('forum')">热点广场</button>
      </nav>
      <div class="account-group">
        <button class="account" @click="go('profile')">
          <span class="avatar">
            <img v-if="profile.avatar" :src="profile.avatar" alt="头像" />
            <template v-else>{{ profile.realName.slice(0, 1) }}</template>
          </span>
          <span>{{ profile.nick }}</span>
        </button>
        <button class="logout" @click="signOut()">退出</button>
      </div>
    </header>

    <main v-if="loadError" class="empty">{{ loadError }}</main>
    <main v-else>
      <template v-if="page === 'home'">
        <section class="heading">
          <div>
            <span class="eyebrow">YOUR EVENTS · YOUR IMPACT</span>
            <h1>让每一次相聚，产生价值。</h1>
            <p>你好，{{ profile.nick }}。在这里管理你的会议与交流。</p>
          </div>
          <button class="primary" @click="newMeeting()">＋ 发布新的会议</button>
        </section>
        <div class="metrics">
          <div><strong>{{ meetings.length }}</strong>场会议</div>
          <div><strong>{{ meetings.filter((m) => m.status === '进行中').length }}</strong>场进行中</div>
          <div><strong>{{ meetings.filter((m) => m.status === '待审核').length }}</strong>场待审核</div>
        </div>
        <div class="row">
          <h2>我发布的会议</h2>
          <input class="search" v-model="query" placeholder="搜索会议名称或地点" aria-label="搜索会议" />
        </div>
        <nav class="filters">
          <button v-for="s in ['全部', '进行中', '未开始', '待审核', '已结束']" :key="s" :class="{ active: filter === s }" @click="filter = s">{{ s }}</button>
        </nav>
        <div class="grid">
          <article v-for="(m, i) in filteredMeetings" :key="m.id" class="card" :class="{ 'new-card': newId === m.id }" :style="{ animationDelay: i * 45 + 'ms' }">
            <div class="cover" :class="'t' + (i % 3)" @click="openMeeting(m.id)">
              <img v-if="m.cover" :src="m.cover" alt="会议封面" />
              <template v-if="!m.cover || m.coverTitle || m.meetingType">
                <small>{{ meetingType(m) }} / {{ new Date(m.starts).getFullYear() }}</small>
                <span class="cover-caption">{{ m.coverTitle || meetingType(m) + ' · 新视野' }}</span>
              </template>
            </div>
            <div class="card-body">
              <span class="badge" :class="badgeClass(m.status)">{{ m.status }}</span>
              <span v-if="unread(m)" class="badge pending">{{ unread(m) }} 条待回答</span>
              <h3>{{ m.title || '未命名会议' }}</h3>
              <p>{{ time(m.starts).slice(0, 16) }} · {{ m.place }}</p>
              <div class="row">
                <small>{{ m.capacity }} 人 · {{ (m.talks || []).length }} 个议程</small>
                <button class="primary" @click="openMeeting(m.id)">查看会议 ↗</button>
              </div>
            </div>
          </article>
          <div v-if="!filteredMeetings.length" class="empty wide">
            <h3>没有匹配的会议</h3>
            <p>试试其他状态，或发布你的第一场会议。</p>
          </div>
        </div>
      </template>

      <template v-else-if="page === 'editor' && editor">
        <div class="heading">
          <div>
            <span class="eyebrow">CREATE SOMETHING MEANINGFUL</span>
            <h1>{{ editor.id ? '修改会议' : '发布新的会议' }}</h1>
            <p>从一份想法，到一场值得参与的相聚。</p>
          </div>
        </div>
        <div class="editor">
          <aside class="sidebar">
            <button v-for="(s, i) in steps" :key="s" :class="{ active: step === i, 'preview-step': i === 4, 'publish-step': i === 5 }" @click="stepTo(i)">
              <span class="num">0{{ i + 1 }}</span>{{ s }}
            </button>
            <small>基础与详细信息必填<br />至少安排一个完整议程<br />审核通过后公开展示</small>
          </aside>
          <section class="panel screen-enter">
            <div class="section-title">
              <span class="eyebrow">STEP 0{{ step + 1 }}</span>
              <h2>{{ steps[step] }}</h2>
              <p>{{ stepDescriptions[step] }}</p>
            </div>

            <div v-if="step === 0" class="form-grid">
              <div class="upload" id="field-cover">
                <strong>封面图片 *</strong>
                <img v-if="editor.cover" :src="editor.cover" alt="封面预览" />
                <span v-else class="muted">＋ 选择本地图片</span>
                <input type="file" aria-label="封面图片" accept="image/png,image/jpeg,image/webp" @change="readImage($event, 'cover')" />
                <small>用于参会者首页卡片，建议横向图片。</small>
              </div>
              <div class="upload" id="field-poster">
                <strong>会议轮播海报 *</strong>
                <input type="file" multiple accept="image/png,image/jpeg,image/webp" aria-label="海报图片" @change="readPosters($event)" />
                <small>可分批添加1—8张，每张不超过5MB；按下列顺序展示在会议轮播中。</small>
                <div class="poster-list">
                  <div v-for="(p, i) in posterImages(editor)" :key="i">
                    <img :src="p" :alt="'海报' + (i + 1)" />
                    <div class="actions">
                      <button type="button" :aria-label="'海报' + (i + 1) + '前移'" :disabled="i === 0" @click="movePoster(i, -1)">←</button>
                      <button type="button" :aria-label="'海报' + (i + 1) + '后移'" :disabled="i === posterImages(editor).length - 1" @click="movePoster(i, 1)">→</button>
                      <button type="button" @click="removePoster(i)">移除</button>
                    </div>
                  </div>
                </div>
              </div>
              <label id="field-coverTitle">封面标题（选填）<input maxlength="120" v-model="editor.coverTitle" placeholder="留空时显示：会议类型 · 新视野" /></label>
              <label>会议类型
                <select aria-label="会议类型" v-model="editor.meetingType">
                  <option v-for="t in meetingTypeOptions" :key="t" :value="t">{{ t || '自动识别' }}</option>
                </select>
              </label>
              <label class="wide" id="field-title">会议标题 *<input v-model="editor.title" /></label>
              <label class="wide" id="field-place">会议地点 *<input v-model="editor.place" /></label>
              <label id="field-starts">开始时间 *<input type="datetime-local" v-model="editor.starts" /></label>
              <label id="field-ends">结束时间 *<input type="datetime-local" v-model="editor.ends" /></label>
              <label id="field-capacity">预计人数 *<input type="number" min="1" v-model="editor.capacity" /></label>
            </div>

            <div v-else-if="step === 1" class="form-grid">
              <label class="wide" id="field-content">会议介绍 *<textarea v-model="editor.content"></textarea></label>
              <div v-for="(f, i) in editor.features" :key="i" class="wide">
                <h3 style="margin: 15px 0">亮点 0{{ i + 1 }}</h3>
                <div class="form-grid">
                  <label :id="'field-features-' + i + '-title'">亮点标题 *<input v-model="editor.features[i].title" /></label>
                  <label :id="'field-features-' + i + '-body'">亮点说明 *<input v-model="editor.features[i].body" /></label>
                </div>
              </div>
            </div>

            <template v-else-if="step === 2">
              <div class="row">
                <h3>已添加 {{ editor.talks.length }} 个议程</h3>
                <button class="primary" @click="openTalkDialog(-1)">＋ 添加议程</button>
              </div>
              <div id="field-talks">
                <article v-for="(t, i) in editor.talks" :key="i" class="list-row">
                  <span class="time">{{ t.starts.slice(11) }}</span>
                  <div>
                    <h3>{{ t.title }}</h3>
                    <p>{{ time(t.starts) }} — {{ time(t.ends) }}<br />{{ t.room }} · 嘉宾：{{ t.speaker }}<br />{{ t.tags }}</p>
                  </div>
                  <div class="actions">
                    <button @click="openTalkDialog(i)">修改</button>
                    <button class="danger" @click="removeTalk(i)">删除</button>
                  </div>
                </article>
                <div v-if="!editor.talks.length" class="empty">
                  <h3>还没有安排议程</h3>
                  <p>至少添加一个完整议程，才能预览和提交会议。</p>
                </div>
              </div>
            </template>

            <template v-else-if="step === 3">
              <nav class="tabs material-tabs">
                <button v-for="t in ['展商介绍', '会议资讯', '成果展示']" :key="t" :class="{ active: editCategory === t }" @click="editCategory = t">{{ t }} · {{ editor.materials.filter((m) => m.type === t).length }}</button>
              </nav>
              <div class="row">
                <h3>{{ editCategory }}</h3>
                <button class="primary" @click="openMaterialDialog(-1)">＋ 添加{{ editCategory }}</button>
              </div>
              <p class="muted">资料按所选分类展示在参会者的“展商内容”栏目，随会议一起审核。</p>
              <template v-for="(m, i) in editor.materials" :key="i">
                <article v-if="m.type === editCategory" class="list-row">
                  <div>
                    <span class="badge">{{ m.type }}</span>
                    <h3>{{ m.title }}</h3>
                    <p>{{ m.product }} · {{ m.files.length }} 个附件</p>
                  </div>
                  <div class="actions">
                    <button @click="openMaterialDialog(i)">修改</button>
                    <button @click="removeMaterial(i)">删除</button>
                  </div>
                </article>
              </template>
              <div v-if="!editor.materials.some((m) => m.type === editCategory)" class="empty">该分类暂无资料，点击右侧按钮添加。</div>
            </template>

            <div v-else-if="step === 4" class="release">
              <div class="success-mark">{{ releaseIssue ? '…' : '✓' }}</div>
              <h2>{{ releaseIssue ? '还有信息需要完善' : '准备好让这场相聚发生了吗？' }}</h2>
              <p class="muted">会议与议程、资料将一并送审。</p>
              <div class="steps">
                <p v-for="(item, i) in releaseSteps" :key="i">
                  <span class="check">{{ item.ok ? '✓' : '○' }}</span>{{ item.label }}<template v-if="item.label === '会议议程'"> · {{ editor.talks.length }} 个</template>
                </p>
              </div>
              <div v-if="editor.id && editor.status === '未开始'" class="notice">提交修改后会议将重新进入待审核，审核通过前不对参会者展示新版本。</div>
              <div class="actions" style="justify-content: center">
                <button @click="preview()">查看效果预览</button>
                <button class="primary" @click="publish()">{{ editor.id ? '提交修改并送审' : '发布会议并送审' }} →</button>
              </div>
              <p><small>待审核期间可以撤销审核；未提交修改不会保存。</small></p>
            </div>

            <div v-if="step < 4" class="footer-actions">
              <small>* 为必填项</small>
              <div class="actions">
                <button v-if="step > 0" @click="stepTo(step - 1)">上一步</button>
                <button class="primary" @click="stepTo(step + 1)">{{ step === 3 ? '效果预览 ↗' : '下一步 →' }}</button>
              </div>
            </div>
          </section>
        </div>
      </template>

      <template v-else-if="(page === 'detail' || page === 'preview') && displayMeeting">
        <div v-if="previewing" class="preview-band">
          <span>效果预览 · 与参会者会议页面同步</span>
          <button @click="page = 'editor'; step = 0">← 返回修改</button>
        </div>
        <button v-else class="link" @click="go('home')">← 我发布的会议</button>

        <div class="meeting-stage">
          <section class="event-carousel" aria-label="会议轮播" @mouseenter="slidePaused = true" @mouseleave="slidePaused = false" @focusin="slidePaused = true" @focusout="slidePaused = false">
            <article
              v-for="(s, i) in slides"
              :key="i"
              tabindex="0"
              role="button"
              :aria-label="s.title"
              @click="chooseSlide(i)"
              @keydown.enter="chooseSlide(i)"
              :class="['feature-slide', slidePosition(i, slides.length), 'tone-' + (s.target === 7 ? 2 : s.target)]"
            >
              <img v-if="s.image" class="slide-image" :src="s.image" :alt="'会议海报' + (i + 1)" />
              <template v-else-if="s.target === 7">
                <h2>{{ displayMeeting.status === '未开始' ? '期待与你相聚' : s.title }}</h2>
                <div class="wall-board" v-html="signatureNotes(displayMeeting.signatures || [])"></div>
              </template>
              <template v-else>
                <div class="slide-orbit"></div>
                <div class="slide-copy">
                  <span class="eyebrow">WESTLAKE SUMMIT / {{ new Date(displayMeeting.starts).getFullYear() }}</span>
                  <h1>{{ s.title }}</h1>
                  <p>{{ s.target === 1 ? '安排你的参会之旅' : displayMeeting.place }}</p>
                  <span v-if="s.target === 0" class="badge" :class="badgeClass(displayMeeting.status)">{{ displayMeeting.status }}</span>
                  <p>{{ s.target === 1 ? '查看议程 ↓' : '查看活动详情 ↓' }}</p>
                </div>
              </template>
            </article>
            <button class="carousel-arrow left" aria-label="上一张" @click="moveSlide(-1)">‹</button>
            <button class="carousel-arrow right" aria-label="下一张" @click="moveSlide(1)">›</button>
          </section>
        </div>

        <div class="meeting-nav">
          <button v-for="(t, i) in tabs" :key="t" class="tab-button" :class="{ active: detailTab === i }" @click="selectDetail(i)">{{ t }}</button>
          <div class="actions">
            <template v-if="!previewing">
              <button v-if="displayMeeting.status === '已驳回'" class="primary" @click="editMeeting()">修改会议</button>
              <template v-else-if="displayMeeting.status !== '已结束'">
                <template v-if="['未开始', '待审核'].includes(displayMeeting.status)">
                  <button class="primary" @click="editMeeting()">修改会议</button>
                  <button v-if="displayMeeting.status === '待审核'" @click="withdrawMeeting()">撤销审核</button>
                </template>
                <button v-else class="teal" :class="{ dot: unread(displayMeeting) }" @click="interactionTab = 0; go('interaction')">互动{{ unread(displayMeeting) ? ' · ' + unread(displayMeeting) : '' }}</button>
              </template>
            </template>
          </div>
        </div>

        <section :key="detailTab" class="panel detail-body screen-enter">
          <template v-if="detailTab === 0">
            <span class="eyebrow">ABOUT THE SUMMIT</span>
            <h2>{{ displayMeeting.title }}</h2>
            <p class="muted">{{ time(displayMeeting.starts) }} · {{ displayMeeting.place }} · 预计 {{ displayMeeting.capacity }} 人</p>
            <div class="feature-grid">
              <article v-for="f in displayMeeting.features" :key="f.title" class="feature"><h3>{{ f.title }}</h3><p>{{ f.body }}</p></article>
            </div>
            <p class="pre">{{ displayMeeting.content }}</p>
          </template>

          <template v-else-if="detailTab === 1">
            <h2>{{ displayMeeting.status === '未开始' ? '提前了解议程，安排参会计划。' : '把感兴趣的议程，加入日程。' }}</h2>
            <article v-for="(t, i) in displayMeeting.talks" :key="t.id || i" class="prototype-timeline">
              <div class="agenda-time"><b>{{ t.starts.slice(11, 16) }}</b><br /><small>— {{ t.ends.slice(11, 16) }}</small></div>
              <div>
                <span class="badge">{{ agendaStatus(t) }}</span>
                <h3>{{ t.title }}</h3>
                <p>{{ t.room }} · 嘉宾：{{ t.speaker }} · {{ t.tags }}</p>
                <div class="actions">
                  <button @click="toggleAgenda(i)">{{ t.saved ? '✓ 已加入日程' : '＋ 加入日程' }}</button>
                  <button @click="toggleMap(i)">{{ mapShown[i] ? '收起地图 ↑' : '地图导航 ↗' }}</button>
                </div>
                <div class="agenda-map" v-show="mapShown[i]"></div>
              </div>
            </article>
          </template>

          <template v-else-if="detailTab === 2">
            <span class="eyebrow">LIVE &amp; REPLAY</span>
            <h2>不错过每一个精彩瞬间。</h2>
            <details v-for="t in displayMeeting.talks" :key="t.id" class="review-item">
              <summary>{{ t.title }} · {{ t.starts.slice(11, 16) }}</summary>
              <video v-if="liveMedia(displayMeeting, t).kind === 'video'" controls preload="none" style="width: 100%; max-height: 500px" :src="liveMedia(displayMeeting, t).url"></video>
              <iframe v-else-if="liveMedia(displayMeeting, t).kind === 'iframe'" :src="liveMedia(displayMeeting, t).url" :title="t.title" style="width: 100%; height: 460px; border: 0" sandbox="allow-scripts allow-same-origin allow-presentation" allowfullscreen referrerpolicy="no-referrer"></iframe>
              <div v-else class="empty">
                <h3>{{ liveMedia(displayMeeting, t).ended ? (t.had_live ? '回放待管理员发布' : '会议未开放直播，暂无回放') : liveMedia(displayMeeting, t).live ? '直播未开启' : '议程未开始，直播未开启' }}</h3>
              </div>
            </details>
          </template>

          <template v-else-if="detailTab === 3">
            <h2>从展台，到真实应用。</h2>
            <nav class="filters">
              <button v-for="s in ['展商介绍', '会议资讯', '成果展示']" :key="s" :class="{ active: materialFilter === s }" @click="materialFilter = s">{{ s }}</button>
            </nav>
            <template v-for="(x, i) in (displayMeeting.materials || []).filter((m) => m.type === materialFilter)" :key="i">
              <article class="review-item">
                <h3>{{ x.title }}</h3>
                <p>{{ x.product }}</p>
                <details>
                  <summary>查看资料 ↗</summary>
                  <img v-if="x.image" class="preview-attachment" :src="x.image" alt="资料图片" />
                  <p class="pre">{{ x.body }}</p>
                  <div v-for="(f, j) in x.files" :key="j" class="file-item">
                    <span>▤ {{ f.name }} · {{ f.size }}</span>
                    <a v-if="f.data" :download="f.name" :href="f.data">下载</a>
                    <button v-else class="link" @click="toast('演示附件名称；实际上传的本地文件可下载预览。')">演示附件</button>
                  </div>
                </details>
              </article>
            </template>
            <div v-if="!(displayMeeting.materials || []).some((m) => m.type === materialFilter)" class="empty">暂无这类资料。</div>
          </template>

          <template v-else-if="detailTab === 4">
            <div class="interaction-feed">
              <div class="row">
                <h2>每个问题，都值得认真回答。</h2>
                <button v-if="displayMeeting.status === '进行中' && !previewing" class="teal" :class="{ dot: unread(displayMeeting) }" @click="interactionTab = 2; go('interaction')">回答问题 · {{ unread(displayMeeting) }}</button>
              </div>
              <article v-for="q in displayMeeting.questions" :key="q.id" class="comment-card">
                <span class="avatar">{{ q.name.slice(0, 1) }}</span>
                <div>
                  <strong>{{ q.name }}</strong>
                  <small>　{{ q.time }} · {{ (displayMeeting.talks || [])[q.talk]?.title }}</small>
                  <p>{{ q.body }}</p>
                  <span class="badge" :class="badgeClass(q.status)">{{ q.status }}</span>
                  <p v-if="q.answer" class="reply">展商回复：{{ q.answer }}{{ q.status === '待审核' ? '（审核通过后公开）' : '' }}</p>
                </div>
              </article>
              <div v-if="!displayMeeting.questions.length" class="empty">暂无会议提问。</div>
            </div>
          </template>

          <template v-else-if="detailTab === 5">
            <template v-if="normalPolls.length">
              <template v-if="approvedNormalPolls.length">
                <template v-for="p in approvedNormalPolls" :key="p.id">
                  <h2 class="poll-title">{{ p.title }}</h2>
                  <small>{{ profile.nick }} · {{ time(p.ends) }} 截止 · {{ pollTotal(p) }} 人参与</small>
                  <h3 style="margin-top: 25px">{{ p.question }}</h3>
                  <div v-for="(o, i) in p.options" :key="i" class="result-option">
                    <div class="row"><span>{{ o }}</span><strong>{{ pollValue(p, i) }} 票 · {{ pollPercent(p, i) }}%</strong></div>
                    <progress :max="pollTotal(p) || 1" :value="pollValue(p, i)"></progress>
                  </div>
                  <p class="muted">展商查看统计结果，不参与投票。</p>
                </template>
              </template>
              <div v-else class="empty"><h3>暂无投票结果</h3><p>投票审核通过后将在这里展示选项与实时统计。</p></div>
            </template>
            <section v-for="v in surveyPolls" :key="v.id" class="section-block">
              <h2>{{ v.title }}</h2>
              <small>{{ v.people || 0 }} 人已提交</small>
              <article v-for="(q, i) in v.questions" :key="i" class="review-item">
                <h3>{{ i + 1 }}. {{ q.title }}</h3>
                <small>{{ q.type === 'MULTI' ? '多选' : '单选' }} · {{ q.required ? '必填' : '选填' }} · 选择 {{ q.min }} 至 {{ q.max }} 项</small>
                <div v-for="(o, j) in q.options" :key="j" class="row"><span>{{ String.fromCharCode(65 + j) }}. {{ o }}</span><strong>{{ q.totals?.[j] || 0 }} 票</strong></div>
              </article>
            </section>
            <div v-if="!normalPolls.length && !surveyPolls.length" class="empty">暂无已发布投票</div>
          </template>

          <template v-else-if="detailTab === 6 || detailTab === 7">
            <div class="interaction-feed">
              <h2>{{ detailTab === 7 ? '让相遇，留下回响。' : '在交流中，让观点碰撞。' }}</h2>
              <div v-if="detailTab === 7" class="wall-board" v-html="signatureNotes(displayMeeting.signatures || [])"></div>
              <article v-for="r in (detailTab === 7 ? displayMeeting.signatures : displayMeeting.comments) || []" :key="r.id" class="comment-card">
                <img class="avatar" :src="r.avatar || '/avatar.svg'" alt="头像" />
                <div>
                  <strong>{{ r.nick }}</strong>
                  <small>　{{ time(r.created) }}</small>
                  <p v-if="detailTab === 7" :class="'font-' + (['sans', 'serif', 'hand', 'bold', 'round', 'brush'].includes(r.font) ? r.font : 'sans')">{{ r.body }}</p>
                  <p v-else>{{ r.body }}</p>
                  <span v-if="r.product" class="badge">{{ r.product }}</span>
                </div>
              </article>
              <div v-if="!((detailTab === 7 ? displayMeeting.signatures : displayMeeting.comments) || []).length" class="empty">暂无公开记录</div>
            </div>
          </template>
        </section>

        <details v-if="!previewing" style="margin-top: 20px">
          <summary class="muted">操作记录 · {{ (displayMeeting.log || []).length }} 条</summary>
          <p v-for="(l, i) in displayMeeting.log || []" :key="i" class="muted">{{ l.time }}　{{ l.text }}</p>
        </details>
      </template>

      <template v-else-if="page === 'interaction' && activeMeeting">
        <div class="heading">
          <div>
            <button class="link" @click="go('detail')">← {{ activeMeeting.title }}</button>
            <h1>让互动，成为会议的一部分。</h1>
            <p>所有发布内容须经审核，审核通过后才会同步给参会者。</p>
          </div>
        </div>
        <nav class="tabs">
          <button :class="{ active: interactionTab === 0 }" @click="interactionTab = 0">发布签到</button>
          <button :class="{ active: interactionTab === 1 }" @click="interactionTab = 1">发布投票</button>
          <button :class="{ active: interactionTab === 2, dot: unread(activeMeeting) }" @click="interactionTab = 2">回答问题{{ unread(activeMeeting) ? ' · ' + unread(activeMeeting) : '' }}</button>
        </nav>

        <div v-if="interactionTab === 0" class="interactive-layout">
          <section class="panel">
            <template v-if="!activeMeeting.talks.length">
              <h2>发布议程签到</h2>
              <p class="empty">当前会议没有可发布签到的议程。</p>
            </template>
            <template v-else>
              <div class="section-title">
                <h2>发布议程签到</h2>
                <p>发布签到场次，审核后开放个人签到码，由工作人员扫码核销。</p>
              </div>
              <form v-if="checkOptions.length" @submit.prevent="submitCheck()">
                <label>对应议程
                  <select v-model="checkForm.talk" @change="checkTimes()">
                    <option v-for="({ t, i }) in checkOptions" :key="i" :value="i">{{ t.title }} · {{ time(t.starts) }}</option>
                  </select>
                </label>
                <div class="hint">{{ activeMeeting.talks[checkForm.talk]?.room }} · {{ time(activeMeeting.talks[checkForm.talk]?.starts) }} — {{ time(activeMeeting.talks[checkForm.talk]?.ends) }}</div>
                <div class="form-grid">
                  <label>签到开始时间<input type="datetime-local" v-model="checkForm.starts" required /></label>
                  <label>签到结束时间<input type="datetime-local" v-model="checkForm.ends" required /></label>
                </div>
                <p class="muted">仅显示未结束议程；时间应在议程开始前2小时至结束之间。</p>
                <div class="footer-actions"><small>审批前不会生成可用入口</small><button class="primary">提交签到审核</button></div>
              </form>
              <p v-else class="empty">所有议程均已结束，暂无可发布的签到。</p>
            </template>
          </section>
          <section class="panel">
            <h2>签到发布记录</h2>
            <article v-for="c in activeMeeting.checks" :key="c.id" class="review-item">
              <div class="row"><h3>{{ activeMeeting.talks[c.talk]?.title }}</h3><span class="badge" :class="badgeClass(c.status)">{{ c.status }}</span></div>
              <p>{{ time(c.starts) }} — {{ time(c.ends) }}</p>
              <p v-if="c.status === '已通过'">已签到 {{ c.count || 0 }} 人 · 预计 {{ activeMeeting.capacity }} 人</p>
              <button v-if="c.status === '已通过'" @click="showCheck(c)">签到入口与结果</button>
              <button v-else-if="c.status === '待审核'" @click="withdrawInteraction('checks', c.id)">撤销审核</button>
              <small v-else>已退出审核队列，可重新发布</small>
            </article>
            <div v-if="!activeMeeting.checks.length" class="empty">暂无发布记录</div>
          </section>
        </div>

        <div v-else-if="interactionTab === 1" class="interactive-layout">
          <section class="panel">
            <h2>发布投票问卷</h2>
            <p class="muted">整份问卷提交管理员审核，通过后立即开放。</p>
            <form @submit.prevent="submitSurvey()">
              <label>投票标题<input v-model="surveyDraft.title" maxlength="120" required /></label>
              <label style="margin-top: 18px">截止时间<input type="datetime-local" v-model="surveyDraft.ends" :max="activeMeeting.ends.slice(0, 16)" required /></label>
              <p class="muted">提交即申请发布，管理员审核通过后自动上线。</p>
              <article v-for="(q, i) in surveyDraft.questions" :key="i" class="review-item">
                <div class="row">
                  <h3>问题 {{ i + 1 }}</h3>
                  <button type="button" :disabled="surveyDraft.questions.length === 1" @click="removeQuestion(i)">删除问题</button>
                </div>
                <label>问题标题<input v-model="q.title" required maxlength="120" /></label>
                <div class="form-grid">
                  <label>题型
                    <select v-model="q.type" @change="updateQuestionType(i)">
                      <option value="SINGLE">单选</option>
                      <option value="MULTI">多选</option>
                    </select>
                  </label>
                  <label>填写要求
                    <select v-model="q.required">
                      <option :value="true">必填</option>
                      <option :value="false">选填</option>
                    </select>
                  </label>
                </div>
                <div v-for="(o, j) in q.options" :key="j" class="row" style="gap: 10px; margin: 10px 0">
                  <strong>{{ String.fromCharCode(65 + j) }}.</strong>
                  <input :aria-label="'第' + (i + 1) + '题选项' + String.fromCharCode(65 + j)" v-model="q.options[j]" required maxlength="120" />
                  <button type="button" :disabled="q.options.length <= 2" @click="removeOption(i, j)">删除</button>
                </div>
                <button type="button" @click="addOption(i)">＋ 添加选项</button>
                <template v-if="q.type === 'MULTI'">
                  <div class="form-grid">
                    <label>至少选择<input type="number" min="1" :max="q.options.length" v-model.number="q.min" required /></label>
                    <label>至多选择<input type="number" :min="q.min" :max="q.options.length" v-model.number="q.max" required /></label>
                  </div>
                  <small>选填题可不作答；作答时仍需满足选择数量。</small>
                </template>
              </article>
              <button type="button" @click="addQuestion()">＋ 添加问题</button>
              <div class="footer-actions"><small>时间必须在会议时间内</small><button class="primary">提交整份问卷审核</button></div>
            </form>
          </section>
          <section class="panel">
            <h2>投票发布记录</h2>
            <article v-for="p in activeMeeting.polls" :key="p.id" class="review-item">
              <div class="row"><h3>{{ p.title }}</h3><span class="badge" :class="badgeClass(p.status)">{{ p.status }}</span></div>
              <p>{{ p.questions ? p.questions.length + ' 道题' : p.question }}</p>
              <p>{{ time(p.starts) }} — {{ time(p.ends) }}</p>
              <p v-if="p.reason" class="notice">{{ p.reason }}</p>
              <button v-if="p.status === '待审核'" @click="withdrawInteraction('polls', p.id)">撤销审核</button>
              <button v-else-if="p.status === '已通过' && p.release_mode === 'MANUAL' && !p.enabled" class="primary" @click="releasePoll(p.surveyId || p.id, !!p.surveyId)">手动开放</button>
              <details v-if="p.questions">
                <summary>查看问卷内容</summary>
                <template v-for="(q, i) in p.questions" :key="i">
                  <h4>{{ q.title }} · {{ q.required ? '必填' : '选填' }} · {{ q.type === 'MULTI' ? '多选' : '单选' }}</h4>
                  <p v-for="(o, j) in q.options" :key="j">{{ String.fromCharCode(65 + j) }}. {{ o }}</p>
                </template>
              </details>
            </article>
            <p v-if="!activeMeeting.polls.length" class="empty">暂无投票记录</p>
          </section>
        </div>

        <section v-else class="panel">
          <div class="section-title row">
            <div>
              <h2>让每个疑问，都得到回应。</h2>
              <p>{{ unread(activeMeeting) }} 条新问题待回答；回复审核通过后公开展示。</p>
            </div>
          </div>
          <article v-for="q in activeMeeting.questions" :key="q.id" class="review-item">
            <div class="row">
              <div>
                <small>{{ q.name }} · {{ q.time }} · {{ activeMeeting.talks[q.talk]?.title }}</small>
                <h3 style="margin-top: 8px">{{ q.body }}</h3>
              </div>
              <span class="badge" :class="badgeClass(q.status)">{{ q.status }}</span>
            </div>
            <form v-if="q.status === '待回答'" @submit.prevent="submitAnswer(q.id)">
              <textarea v-model="q.answer" required placeholder="给参会者一个清晰、具体的回答…" style="margin-top: 18px"></textarea>
              <div class="actions" style="justify-content: flex-end; margin-top: 12px"><button class="primary">提交回答审核</button></div>
            </form>
            <template v-else>
              <p class="pre">{{ q.answer }}</p>
              <button v-if="q.status === '待审核'" @click="withdrawInteraction('questions', q.id)">撤销审核</button>
              <small v-else>该回答已对参会者展示</small>
            </template>
          </article>
        </section>
      </template>

      <template v-else-if="page === 'ai'">
        <div class="assistant-page">
          <div class="ai-heading">
            <span class="eyebrow">HUIXIANG INTELLIGENCE</span>
            <h1>你的办会灵感助手 ✦</h1>
            <p>从筹备会议，到回应现场，让每一次交流更从容。</p>
          </div>
          <section class="assistant-box">
            <div class="chat-feed" aria-label="问答记录">
              <p class="chat-bubble">你好，{{ profile.nick }}。我可以帮助你检查会议资料、查看审核进度、整理互动结果。想先了解什么？</p>
              <template v-for="(r, i) in aiHistory" :key="i">
                <p class="chat-bubble mine">{{ r.q }}</p>
                <article class="chat-bubble"><small>展商助手</small><p class="ai-answer">{{ r.shown }}</p></article>
              </template>
            </div>
            <form class="ai-composer" @submit.prevent="askExhibitor()">
              <div class="ai-shortcuts">
                <button v-for="q in aiShortcuts" :key="q" type="button" @click="aiQuestion = q">{{ q }}</button>
              </div>
              <div class="compact-composer">
                <textarea v-model="aiQuestion" required maxlength="500" placeholder="输入办会相关问题…" aria-label="你的问题" :disabled="aiBusy"></textarea>
                <button class="primary" :disabled="aiBusy">{{ aiBusy ? '回答中…' : '发送 ↑' }}</button>
              </div>
            </form>
          </section>
        </div>
      </template>
    </main>

    <div id="toast" :class="{ show: toastMsg }" role="status">{{ toastMsg }}</div>
    <dialog ref="modalEl">
      <template v-if="modal.kind === 'talk'">
        <div class="heading">
          <h2>{{ modal.talkIndex < 0 ? '添加' : '修改' }}议程</h2>
          <button type="button" @click="closeModal()">✕</button>
        </div>
        <form @submit.prevent="saveTalk()">
          <div class="form-grid">
            <label>议程标题 *<input v-model="modal.talk.title" required /></label>
            <label>会场 *<input v-model="modal.talk.room" required /></label>
            <label>开始时间 *<input type="datetime-local" v-model="modal.talk.starts" required /></label>
            <label>结束时间 *<input type="datetime-local" v-model="modal.talk.ends" required /></label>
            <label>嘉宾 *<input v-model="modal.talk.speaker" required /></label>
            <label>兴趣标签 *<input v-model="modal.talk.tags" required /></label>
          </div>
          <p class="muted">议程时间须在会议时间范围内；标签以顿号或逗号分隔。</p>
          <div class="footer-actions">
            <button type="button" @click="closeModal()">取消</button>
            <button class="primary">保存议程</button>
          </div>
        </form>
      </template>

      <template v-else-if="modal.kind === 'material' && modal.materialDraft">
        <div class="heading">
          <h2>{{ modal.materialIndex < 0 ? '添加' : '修改' }}资料</h2>
          <button type="button" @click="closeModal()">✕</button>
        </div>
        <form @submit.prevent="saveMaterial()">
          <div class="form-grid">
            <label>内容类型
              <select v-model="modal.materialDraft.type">
                <option v-for="x in ['展商介绍', '会议资讯', '成果展示']" :key="x" :value="x">{{ x }}</option>
              </select>
            </label>
            <label>标题 *<input v-model="modal.materialDraft.title" required /></label>
            <label class="wide">简介 / 产品说明<input v-model="modal.materialDraft.product" /></label>
            <label class="wide">正文 *<textarea v-model="modal.materialDraft.body" required></textarea></label>
            <label>配图<input type="file" accept="image/*" @change="materialImage($event)" />
              <span v-if="modal.materialDraft.image"><small>已选择图片，可重新上传替换</small></span>
            </label>
            <label>附件<input type="file" multiple @change="addFiles($event)" /><small>支持PDF、PPT、PPTX、DOCX、TXT，单个附件不超过2MB。</small></label>
          </div>
          <div v-for="(f, i) in modal.materialDraft.files" :key="i" class="file-item">
            <span>▤ {{ f.name }} <small>{{ f.size }}</small></span>
            <button type="button" class="link" @click="modal.materialDraft.files.splice(i, 1)">移除</button>
          </div>
          <div class="footer-actions">
            <button type="button" @click="closeModal()">取消</button>
            <button class="primary">保存资料</button>
          </div>
        </form>
      </template>

      <template v-else-if="modal.kind === 'check' && modal.check">
        <div class="heading">
          <h2>签到入口与结果</h2>
          <button type="button" @click="closeModal()">✕</button>
        </div>
        <h3>{{ activeMeeting.talks[modal.check.talk]?.title }}</h3>
        <p>{{ time(modal.check.starts) }} — {{ time(modal.check.ends) }}</p>
        <div class="row">
          <div>
            <canvas id="attendance-qr"></canvas>
            <p><a id="qr-download" download="签到入口.png">下载签到入口码</a></p>
          </div>
          <div>
            <h1>{{ modal.check.count || 0 }}<small> / {{ activeMeeting.capacity }} 人</small></h1>
            <p>各议程签到人数由工作人员核销后统计</p>
          </div>
        </div>
        <p class="hint">展商发布签到，参会者出示个人码，由工作人员核销。</p>
      </template>
    </dialog>
  </div>
</template>

<style scoped>
.exhibitor-app,
.exhibitor-app * {
  box-sizing: border-box;
}
.exhibitor-app {
  display: flow-root;
  --ink: #26364d;
  --muted: #8290a6;
  --purple: #7055e8;
  --line: #dce3f0;
  --teal: #438d97;
  --bg: #f2f5fa;
  margin: 0;
  min-height: 100vh;
  background: var(--bg);
  color: var(--ink);
  font:
    15px/1.65 "Microsoft YaHei",
    sans-serif;
}
button,
input,
select,
textarea {
  font: inherit;
}
button,
a {
  touch-action: manipulation;
}
button {
  cursor: pointer;
  background: white;
  color: var(--ink);
  border: 1px solid var(--line);
  border-radius: 13px;
  padding: 10px 19px;
  transition:
    background 0.2s,
    transform 0.2s;
}
button:hover {
  background: #f0edff;
  border-color: #bdb0f5;
}
button:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
button.primary {
  background: var(--purple);
  color: white;
  border-color: var(--purple);
}
button.teal {
  background: var(--teal);
  color: white;
  border: 0;
}
button.link {
  border: 0;
  background: none;
  color: var(--purple);
  padding: 5px 0;
}
button.danger {
  color: #a64a5b;
}
button:focus-visible,
a:focus-visible {
  outline: 3px solid #bcadff;
  outline-offset: 3px;
}
input,
select,
textarea {
  width: 100%;
  padding: 12px 14px;
  border: 1px solid var(--line);
  border-radius: 12px;
  color: var(--ink);
  background: #fff;
  outline: none;
}
input:focus,
textarea:focus,
select:focus {
  border-color: #9683ef;
  box-shadow: 0 0 0 3px #eeeaff;
}
textarea {
  resize: vertical;
  min-height: 125px;
}
input[type="file"] {
  padding: 7px;
  font-size: 12px;
}
input[readonly] {
  background: #f3f5f9;
  color: var(--muted);
}
label {
  display: block;
  font-size: 14px;
  font-weight: 500;
}
label input,
label textarea,
label select {
  margin-top: 8px;
}
h1,
h2,
h3,
p {
  margin: 0;
}
h1 {
  font-size: 34px;
  line-height: 1.5;
  font-weight: 650;
}
h2 {
  font-size: 24px;
}
h3 {
  font-size: 18px;
}
p {
  margin: 10px 0;
}
small,
.muted {
  color: var(--muted);
}
small {
  font-size: 13px;
}
a {
  color: var(--purple);
  text-decoration: none;
}
header {
  height: 82px;
  padding: 0 max(30px, 5vw);
  display: flex;
  align-items: center;
  justify-content: space-between;
  background: #ffffffed;
  position: sticky;
  top: 0;
  z-index: 20;
  border-bottom: 1px solid #edf0f6;
  backdrop-filter: blur(14px);
}
.brand {
  display: flex;
  gap: 10px;
  align-items: center;
  font-size: 27px;
  font-weight: bold;
  white-space: nowrap;
}
.brand img {
  width: 45px;
  height: 45px;
  object-fit: contain;
}
.brand span {
  font-size: 12px;
  font-weight: normal;
  letter-spacing: 2px;
  color: var(--muted);
  margin-left: 12px;
}
header nav {
  display: flex;
  gap: 26px;
}
header nav button {
  border: 0;
  background: none;
  font-weight: bold;
  padding: 24px 2px;
  border-radius: 0;
}
header nav button.active {
  color: var(--purple);
  box-shadow: 0 3px var(--purple);
}
.account {
  display: flex;
  align-items: center;
  gap: 10px;
  border: 0;
  background: none;
}
.avatar {
  background: #dfecf0;
  border-radius: 50%;
  width: 37px;
  height: 37px;
  display: inline-grid;
  place-items: center;
  color: #547e91;
  overflow: hidden;
}
.avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
main {
  max-width: 1260px;
  margin: 35px auto 70px;
}
.eyebrow {
  font-size: 11px;
  letter-spacing: 3px;
  color: #9782ec;
  font-weight: bold;
}
.heading {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 30px;
}
.heading p {
  color: var(--muted);
}
.heading .actions {
  align-self: center;
}
.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
}
.actions {
  display: flex;
  gap: 10px;
  align-items: center;
  flex-wrap: wrap;
}
.metrics {
  display: flex;
  gap: 45px;
  margin: 24px 0;
}
.metrics strong {
  font-size: 27px;
  color: var(--purple);
  margin-right: 10px;
}
.filters {
  display: flex;
  gap: 10px;
  margin: 22px 0;
  flex-wrap: wrap;
}
.filters button {
  border-color: transparent;
  background: transparent;
  padding: 8px 20px;
}
.filters button.active,
.tabs button.active {
  color: var(--purple);
  background: #ece8ff;
  border-color: #c6bbff;
}
.search {
  width: 280px;
}
.grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 24px;
}
.card {
  border: 1px solid var(--line);
  background: white;
  border-radius: 22px;
  overflow: hidden;
  animation: enter 0.5s both;
}
.card:hover {
  box-shadow: 0 12px 35px #293e6510;
}
.cover {
  position: relative;
  height: 168px;
  background: linear-gradient(125deg, #24264f, #8268cf);
  color: white;
  padding: 26px;
  overflow: hidden;
}
.cover.t1 {
  background: linear-gradient(125deg, #326674, #88bac1);
}
.cover.t2 {
  background: linear-gradient(125deg, #dcd6f2, #a7bdd2);
  color: #43516c;
}
.cover img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.cover:after {
  content: "";
  position: absolute;
  right: -30px;
  top: -60px;
  width: 220px;
  height: 220px;
  border: 1px solid #ffffff40;
  border-radius: 50%;
  box-shadow:
    0 0 0 25px #ffffff09,
    0 0 0 55px #ffffff08;
  pointer-events: none;
}
.cover small {
  position: relative;
  color: inherit;
  font-size: 10px;
  letter-spacing: 3px;
}
.card-body {
  padding: 24px;
}
.card-body h3 {
  margin: 13px 0;
  min-height: 55px;
}
.card-body p {
  font-size: 13px;
  color: var(--muted);
}
.card-body .row {
  margin-top: 24px;
}
.badge {
  display: inline-block;
  border-radius: 20px;
  padding: 4px 12px;
  font-size: 12px;
  background: #eeeaff;
  color: #8064c7;
  white-space: nowrap;
}
.badge.live,
.badge.approved {
  background: #e4f5ed;
  color: #38886a;
}
.badge.pending {
  background: #fff1d7;
  color: #a87822;
}
.badge.ended,
.badge.draft {
  background: #edf0f5;
  color: #8793a6;
}
.badge.rejected {
  background: #fce8ed;
  color: #ad5368;
}
.dot {
  position: relative;
}
.dot:after {
  content: "";
  position: absolute;
  right: 6px;
  top: 6px;
  width: 7px;
  height: 7px;
  border: 2px solid white;
  border-radius: 50%;
  background: #ea657d;
  box-sizing: content-box;
}
.panel {
  background: white;
  border: 1px solid var(--line);
  border-radius: 22px;
  padding: 30px;
}
.editor {
  display: grid;
  grid-template-columns: 208px minmax(0, 1fr);
  gap: 26px;
  align-items: start;
}
.sidebar {
  position: sticky;
  top: 105px;
  padding: 15px;
  background: #fff;
  border: 1px solid var(--line);
  border-radius: 20px;
}
.sidebar button {
  display: block;
  text-align: left;
  width: 100%;
  padding: 14px 12px;
  margin: 4px 0;
  border: 0;
  background: none;
  font-size: 14px;
}
.sidebar button.active {
  background: #eeebff;
  color: var(--purple);
}
.sidebar .num {
  display: inline-block;
  width: 25px;
  opacity: 0.55;
  font-size: 12px;
}
.sidebar small {
  display: block;
  margin: 22px 10px 10px;
  line-height: 1.9;
}
.section-title {
  border-bottom: 1px solid #edf0f7;
  padding-bottom: 20px;
  margin-bottom: 25px;
}
.section-title p {
  font-size: 13px;
  color: var(--muted);
}
.form-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 22px;
}
.wide {
  grid-column: 1/-1;
}
.upload {
  background: #f7f8fd;
  border: 1px dashed #c4cce0;
  border-radius: 15px;
  padding: 20px;
  min-height: 150px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 12px;
  position: relative;
}
.upload img {
  height: 115px;
  width: 100%;
  object-fit: cover;
  border-radius: 9px;
}
.upload strong {
  color: #7562ba;
  font-size: 14px;
}
.upload small {
  font-size: 11px;
}
.footer-actions {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: 30px;
  padding-top: 22px;
  border-top: 1px solid #edf0f7;
}
.hint {
  border-radius: 12px;
  padding: 14px 18px;
  background: #f3f1fc;
  color: #7e729e;
  font-size: 13px;
  margin: 20px 0;
}
.list-row {
  padding: 22px 0;
  border-bottom: 1px solid #edf0f7;
  display: flex;
  gap: 25px;
  align-items: center;
  justify-content: space-between;
}
.list-row > div:first-child {
  min-width: 0;
  flex: 1;
}
.list-row p {
  font-size: 13px;
  color: var(--muted);
}
.list-row .actions {
  flex-shrink: 0;
}
.time {
  font-size: 24px;
  color: #8b78cb;
  min-width: 80px;
}
.empty {
  text-align: center;
  padding: 70px 25px;
  color: var(--muted);
  background: #fafaff;
  border-radius: 15px;
}
.empty h3 {
  color: #53617a;
  margin-bottom: 10px;
}
.meeting-nav {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 9px;
  flex-wrap: wrap;
  margin: 20px 0;
}
.meeting-nav button {
  font-size: 13px;
  padding: 10px 13px;
  background: transparent;
  border-color: transparent;
}
.meeting-nav button.active {
  background: #e9e4ff;
  color: var(--purple);
  border-color: #c5b8ff;
}
.meeting-nav .actions {
  margin-left: 30px;
}
.detail-body {
  min-height: 330px;
}
.feature-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 18px;
  margin: 24px 0;
}
.feature {
  padding: 22px;
  background: #f6f7fc;
  border-radius: 16px;
}
.feature h3 {
  font-size: 17px;
}
.feature p {
  font-size: 13px;
  color: var(--muted);
}
.pre {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  line-height: 1.9;
}
.tabs {
  display: flex;
  gap: 10px;
  margin-bottom: 25px;
  flex-wrap: wrap;
}
.tabs button {
  background: #fff;
}
.interactive-layout {
  display: grid;
  grid-template-columns: 1.1fr 1fr;
  gap: 24px;
}
.review-item {
  padding: 18px;
  background: #f8f9fc;
  border-radius: 14px;
  margin-top: 15px;
}
.review-item h3 {
  font-size: 16px;
}
.review-item p {
  font-size: 13px;
}
.review-item .actions {
  margin-top: 15px;
}
.notice {
  background: #fff4df;
  color: #96712e;
  padding: 14px 18px;
  border-radius: 12px;
  font-size: 13px;
  margin: 16px 0;
}
.preview-band {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 15px 20px;
  background: #eae5fb;
  border-radius: 16px;
  margin-bottom: 20px;
  color: #7964b5;
}
.poll-title {
  font-size: 26px;
  margin: 8px 0 16px;
}
.flash {
  animation: flash 0.6s 3;
}
.new-card {
  animation: new-card 0.65s ease both;
}
.error {
  border-color: #d98592 !important;
}
.error-note {
  color: #b35968;
  font-size: 13px;
  margin-top: 8px;
}
.file-item {
  padding: 14px 16px;
  background: #f5f7fc;
  border-radius: 12px;
  margin: 10px 0;
  display: flex;
  justify-content: space-between;
  gap: 15px;
}
.success-mark {
  background: #e5f5ef;
  border-radius: 50%;
  color: #478876;
  font-size: 36px;
  display: grid;
  place-items: center;
  width: 72px;
  height: 72px;
  margin: 20px auto;
}
.release {
  text-align: center;
  padding: 25px;
}
.release .steps {
  max-width: 480px;
  text-align: left;
  margin: 25px auto;
}
.check {
  color: #438c77;
  margin-right: 10px;
}
dialog {
  border: 1px solid var(--line);
  border-radius: 22px;
  padding: 30px;
  width: min(740px, 94vw);
  max-height: 90vh;
  color: var(--ink);
}
dialog::backdrop {
  background: #202b4455;
  backdrop-filter: blur(4px);
}
dialog .heading {
  margin-bottom: 22px;
}
#toast {
  position: fixed;
  bottom: 30px;
  left: 50%;
  transform: translate(-50%, 20px);
  background: #2f3854;
  color: #fff;
  border-radius: 12px;
  padding: 13px 24px;
  z-index: 100;
  opacity: 0;
  pointer-events: none;
  transition: 0.2s;
  max-width: 90vw;
}
#toast.show {
  opacity: 1;
  transform: translate(-50%, 0);
}
.screen-enter {
  animation: enter 0.35s both;
}
.preview-attachment {
  max-height: 160px;
  max-width: 100%;
  object-fit: contain;
}
.wall-board {
  min-height: 300px;
  border-radius: 20px;
  background: linear-gradient(125deg, #eee7fb, #e4f0f1);
  padding: 50px;
  display: flex;
  gap: 40px;
  justify-content: space-around;
  align-items: center;
  color: #8c73c7;
  font-size: 23px;
}
.wall-board p {
  transform: rotate(-6deg);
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
@keyframes flash {
  50% {
    background-color: #e9dcff;
  }
}
@keyframes new-card {
  from {
    opacity: 0;
    transform: translateY(30px) scale(0.96);
  }
  to {
    opacity: 1;
    transform: none;
  }
}
@media (max-width: 900px) {
  main {
    margin-left: 20px;
    margin-right: 20px;
  }
  .grid {
    grid-template-columns: repeat(2, 1fr);
  }
  .interactive-layout {
    grid-template-columns: 1fr;
  }
  .brand span {
    display: none;
  }
  .editor {
    grid-template-columns: 170px 1fr;
  }
  .panel {
    padding: 22px;
  }
  .feature-grid {
    gap: 10px;
  }
  .account span:last-child {
    display: none;
  }
}
@media (max-width: 600px) {
  header {
    padding: 0 16px;
    height: 70px;
  }
  .brand {
    font-size: 22px;
  }
  .brand img {
    width: 32px;
  }
  header nav {
    gap: 14px;
  }
  header nav button {
    font-size: 12px;
  }
  .grid,
  .form-grid,
  .feature-grid {
    grid-template-columns: 1fr;
  }
  .editor {
    display: block;
  }
  .sidebar {
    position: static;
    display: flex;
    overflow: auto;
    margin-bottom: 15px;
  }
  .sidebar button {
    width: auto;
    white-space: nowrap;
  }
  .sidebar small {
    display: none;
  }
  .heading {
    align-items: start;
    gap: 15px;
  }
  h1 {
    font-size: 26px;
  }
  .metrics {
    gap: 20px;
  }
  .metrics strong {
    font-size: 22px;
  }
  .row {
    flex-wrap: wrap;
  }
  .meeting-nav .actions {
    margin-left: 0;
  }
  .list-row {
    flex-wrap: wrap;
  }
  .search {
    width: 100%;
  }
  .wide {
    grid-column: auto;
  }
  .preview-band {
    gap: 15px;
  }
  .wall-board {
    padding: 25px;
    font-size: 18px;
  }
  .actions {
    gap: 8px;
  }
  button {
    padding: 9px 14px;
  }
}
@media (prefers-reduced-motion: reduce) {
  * {
    animation: none !important;
    scroll-behavior: auto !important;
  }
}
.meeting-stage {
  height: clamp(350px, 58vh, 560px);
  padding-top: 12px;
}
.event-carousel {
  position: relative;
  height: calc(100% - 24px);
  overflow: hidden;
  max-width: 1320px;
  margin: auto;
}
.feature-slide {
  position: absolute;
  width: 78%;
  left: 11%;
  height: 100%;
  border-radius: 26px;
  padding: 38px;
  background: linear-gradient(120deg, #20234e, #7460bd);
  color: white;
  overflow: hidden;
  transition:
    transform 0.65s cubic-bezier(0.22, 0.8, 0.25, 1),
    opacity 0.65s;
  display: flex;
  flex-direction: column;
  justify-content: center;
  cursor: pointer;
}
.feature-slide.center {
  transform: translateX(0);
  z-index: 3;
  opacity: 1;
}
.feature-slide.prev {
  transform: translateX(-94%) scale(0.88);
  z-index: 1;
  opacity: 0.55;
}
.feature-slide.next {
  transform: translateX(94%) scale(0.88);
  z-index: 1;
  opacity: 0.55;
}
.feature-slide.outside {
  opacity: 0;
  pointer-events: none;
  transform: translateX(180%) scale(0.7);
}
.feature-slide.tone-1 {
  background: linear-gradient(120deg, #245365, #76a5ac);
}
.feature-slide.tone-2 {
  background: linear-gradient(130deg, #eee7fa, #ddecef);
  color: #586c80;
}
.slide-image {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.slide-copy {
  position: relative;
  z-index: 2;
  max-width: 85%;
  text-shadow: 0 2px 15px #20264666;
}
.slide-copy h1 {
  font-size: clamp(28px, 3vw, 45px);
  margin: 22px 0;
}
.slide-copy p {
  color: #e1e7f7;
}
.slide-orbit {
  position: absolute;
  right: 30px;
  width: 280px;
  height: 280px;
  border: 1px solid #b7d5e977;
  border-radius: 50%;
  transform: rotate(-25deg);
}
.slide-orbit:before,
.slide-orbit:after {
  content: "";
  position: absolute;
  inset: 35px -25px;
  border: 2px solid #b5d9ee77;
  border-radius: 50%;
  transform: rotate(40deg);
}
.slide-orbit:after {
  inset: -25px 65px;
}
.carousel-arrow {
  position: absolute;
  top: 45%;
  z-index: 5;
  border: 0;
  background: #ffffff28;
  color: white;
  font-size: 32px;
  padding: 0 14px;
}
.carousel-arrow.left {
  left: 2%;
}
.carousel-arrow.right {
  right: 2%;
}
.feature-slide .wall-board {
  min-height: 0;
  height: 75%;
  padding: 20px;
  font-size: 23px;
}
.meeting-nav {
  position: sticky;
  top: 82px;
  z-index: 10;
  background: #f2f5faf5;
  padding: 10px 0;
  margin: 0 0 12px;
  min-height: 76px;
  gap: 5px;
}
.meeting-nav .actions {
  margin-left: 24px;
  flex-wrap: nowrap;
}
.meeting-nav .actions .primary {
  background: #7055e8 !important;
  color: white !important;
  border-color: #7055e8 !important;
}
.meeting-nav .actions .teal {
  background: #34858f !important;
  color: white !important;
  border-color: #34858f !important;
}
.detail-body {
  scroll-margin-top: 170px;
}
.sidebar .preview-step {
  background: #e4f3f2;
  color: #318381;
}
.sidebar .publish-step {
  background: #ece5fc;
  color: #7549bd;
}
.sidebar .publish-step.active {
  background: #7650c4;
  color: white;
}
.interaction-feed {
  max-height: 620px;
  overflow: auto;
  padding: 20px 6px;
}
.comment-card {
  display: flex;
  gap: 15px;
  padding: 25px 4px;
  border-bottom: 1px solid #e7ebf3;
}
.comment-card > div {
  flex: 1;
}
.comment-card small {
  font-size: 12px;
}
.comment-card .reply {
  background: #f4f2fc;
  padding: 15px;
  border-radius: 13px;
}
.wall-board {
  min-height: 400px;
  margin: 25px 0;
}
.result-option {
  padding: 16px;
  border: 1px solid #dce3f0;
  border-radius: 13px;
  margin: 15px 0;
}
.result-option progress {
  width: 100%;
  height: 9px;
  accent-color: #8871dc;
}
.ai-heading {
  text-align: center;
  margin: 48px 0 32px;
  animation: ai-title 0.65s cubic-bezier(0.2, 0.8, 0.2, 1) both;
}
.ai-heading h1 {
  margin: 14px 0;
}
.ai-heading p {
  color: #8391a5;
}
.assistant-box {
  max-width: 1120px;
  margin: auto;
  background: white;
  border: 1px solid #e1e6f1;
  border-radius: 24px;
  overflow: hidden;
  animation: ai-body 0.65s both;
}
.chat-feed {
  height: 440px;
  padding: 38px 28px 20px;
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.chat-bubble {
  background: #eef2fa;
  border-radius: 18px;
  padding: 12px 18px;
  margin: 0;
  max-width: 83%;
  width: fit-content;
  line-height: 1.75;
  font-size: 14px;
}
.chat-bubble.mine {
  align-self: flex-end;
  background: #7055e8;
  color: white;
}
.ai-answer {
  white-space: pre-wrap;
  margin: 6px 0;
}
.ai-composer {
  margin: 0 20px 18px;
  border: 1px solid #e3e8f2;
  border-radius: 16px;
  padding: 12px;
}
.ai-shortcuts {
  display: flex;
  gap: 8px;
  margin-bottom: 10px;
  flex-wrap: wrap;
}
.ai-shortcuts button {
  padding: 5px 10px;
  font-size: 12px;
  border-radius: 9px;
}
.compact-composer textarea {
  min-height: 52px;
  height: 52px;
  margin-bottom: 8px;
}
.card {
  animation: enter 0.55s cubic-bezier(0.22, 0.8, 0.25, 1) both;
}
.detail-body.screen-enter {
  animation: enter 0.45s both;
}
@keyframes ai-title {
  from {
    opacity: 0;
    transform: translateY(170px) scale(1.45);
  }
  to {
    opacity: 1;
    transform: none;
  }
}
@keyframes ai-body {
  from {
    opacity: 0;
    transform: translateY(80px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}
@media (max-width: 600px) {
  header nav {
    gap: 10px;
  }
  .meeting-stage {
    height: 340px;
  }
  .feature-slide {
    padding: 22px;
    width: 84%;
    left: 8%;
  }
  .slide-copy h1 {
    font-size: 26px;
  }
  .meeting-nav {
    top: 70px;
    position: relative;
  }
  .meeting-nav .actions {
    margin-left: 0;
  }
  .detail-body {
    scroll-margin-top: 90px;
  }
  .chat-feed {
    height: 420px;
    padding: 24px 15px;
  }
  .feature-slide .wall-board {
    font-size: 16px;
  }
  .wall-board {
    min-height: 360px;
  }
  .ai-heading h1 {
    font-size: 27px;
  }
}
@media (prefers-reduced-motion: reduce) {
  * {
    animation: none !important;
    transition: none !important;
  }
}
.sidebar .publish-step,
.sidebar .publish-step.active,
button.publish-button {
  background: #327e79 !important;
  border-color: #327e79 !important;
  color: white !important;
}
button.withdraw-button {
  background: #fff0dc !important;
  border: 1px solid #e5bb7f !important;
  color: #935b1c !important;
}
button.withdraw-button:hover {
  background: #ffe3bb !important;
}
.assistant-page {
  max-width: 1120px;
  margin: auto;
}
.ai-heading {
  margin: 0;
  padding: 6px 0 16px;
  text-align: center;
}
.ai-heading h1 {
  font-size: 38px;
  margin: 10px 0;
}
.ai-heading p {
  margin: 10px 0;
}
.assistant-box {
  height: calc(100dvh - 280px);
  min-height: 420px;
  display: flex;
  flex-direction: column;
}
.chat-feed {
  height: auto;
  flex: 1;
  min-height: 0;
  overflow: auto;
  display: block;
  padding: 32px 24px 16px;
  overscroll-behavior: contain;
}
.chat-bubble {
  width: fit-content;
  max-width: 80%;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  padding: 10px 14px;
  margin: 0 0 10px;
  border-radius: 15px 15px 15px 5px;
  font-size: 14px;
  color: #31475e;
  background: #eef2fb;
}
.chat-bubble.mine {
  margin-left: auto;
  border-radius: 15px 15px 5px 15px;
  background: #6854e7;
  color: white;
}
.chat-bubble p {
  margin: 6px 0;
  color: inherit;
}
.chat-bubble small {
  font-size: 11px;
  color: #7c87a4;
}
.ai-composer {
  flex-shrink: 0;
  margin: 0;
  padding: 10px 18px 12px;
  border: 0;
  border-top: 1px solid #e4e8f1;
  border-radius: 0;
}
.ai-shortcuts {
  gap: 6px;
  margin-bottom: 8px;
}
.ai-shortcuts button {
  font-size: 12px;
  padding: 3px 10px;
}
.compact-composer {
  display: flex;
  align-items: flex-end;
  gap: 10px;
  margin: 0;
}
.ai-composer .compact-composer textarea {
  flex: 1;
  min-width: 0;
  height: 52px;
  min-height: 52px;
  max-height: 120px;
  margin: 0;
  padding: 12px 14px;
  resize: vertical;
}
.compact-composer button {
  white-space: nowrap;
  min-height: 44px;
}
@media (max-width: 650px) {
  .ai-heading h1 {
    font-size: 27px;
  }
  .assistant-box {
    height: calc(100dvh - 300px);
    min-height: 350px;
  }
}
.sidebar .preview-step,
.sidebar .preview-step.active {
  background: #e5efff !important;
  border: 1px solid #bfd3ef !important;
  color: #3b659c !important;
}
.sidebar .publish-step,
.sidebar .publish-step.active,
button.publish-button {
  background: #e1f2e9 !important;
  border: 1px solid #b5dbc7 !important;
  color: #357354 !important;
}
.release .actions > button:first-child {
  background: #e5efff;
  border-color: #bfd3ef;
  color: #3b659c;
}
.prototype-timeline {
  display: grid;
  grid-template-columns: 110px minmax(0, 1fr);
  gap: 30px;
  margin: 25px 0;
  padding: 25px 0;
  border-bottom: 1px solid #e7edf3;
  align-items: start;
}
.prototype-timeline b {
  color: #6454db;
  font-size: 17px;
}
.prototype-timeline .agenda-time small {
  display: inline-block;
  margin-top: 5px;
  font-size: 14px;
  color: #7d919a;
}
.prototype-timeline h3 {
  font-size: 22px;
  margin: 10px 0;
}
.prototype-timeline p {
  color: #61778d;
  font-size: 16px;
  margin: 12px 0 18px;
}
.prototype-timeline .badge {
  background: #ede8ff;
  color: #7864d3;
  font-size: 13px;
  padding: 4px 12px;
}
.prototype-timeline .actions {
  gap: 10px;
}
.prototype-timeline .actions button {
  padding: 12px 19px;
  border-radius: 14px;
  font-size: 15px;
}
.agenda-map {
  height: 180px;
  margin-top: 18px;
  background: #f7f8fc;
  border-radius: 14px;
}
.agenda-map[hidden] {
  display: none;
}
@media (max-width: 650px) {
  .prototype-timeline {
    grid-template-columns: 70px minmax(0, 1fr);
    gap: 15px;
  }
  .prototype-timeline h3 {
    font-size: 19px;
  }
  .prototype-timeline .actions button {
    padding: 10px 12px;
  }
}
.account-group {
  display: flex;
  align-items: center;
  gap: 8px;
  white-space: nowrap;
  margin-left: 22px;
}
.account-group .account {
  padding: 3px;
  gap: 8px;
  font-size: 13px;
}
.account-group .avatar {
  width: 32px;
  height: 32px;
}
.account-group .logout {
  font-size: 11px;
  padding: 4px 7px;
}
header nav {
  gap: 4px;
  margin-left: auto;
  margin-right: auto;
}
header nav button {
  padding: 10px 12px;
  border-radius: 13px;
  box-shadow: none;
  transition:
    background 0.15s,
    transform 0.15s;
  color: #40536b;
}
header nav button.active {
  background: transparent;
  color: #40536b;
  box-shadow: none;
}
header nav button:hover:not(:disabled),
.account-group button:hover {
  background: #f1efff;
  transform: none;
  border-color: #b2a8f6;
}
.cover {
  height: 160px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 10px;
  background: linear-gradient(120deg, #394698, #877be4);
  color: white;
  padding: 26px;
}
.card:nth-child(2n) .cover {
  background: linear-gradient(120deg, #075667, #4bbdb3);
}
.cover:after {
  display: none;
}
.cover small {
  font-size: 12px;
  letter-spacing: 2px;
  color: #dce5f7;
}
.cover .cover-caption {
  font-size: 23px;
  font-weight: 700;
}
.poster-list {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  width: 100%;
}
.poster-list img {
  width: 100%;
  height: 95px;
  object-fit: cover;
}
.poster-list .actions {
  gap: 4px;
  justify-content: center;
}
.poster-list button {
  font-size: 12px;
  padding: 3px 9px;
}
@media (max-width: 650px) {
  .account-group {
    margin-left: 0;
    gap: 4px;
  }
  .account-group .account {
    font-size: 12px;
  }
  .poster-list {
    grid-template-columns: 1fr;
  }
}
.cover small,
.cover .cover-caption {
  position: relative;
  z-index: 1;
  text-shadow: 0 1px 8px #20334955;
}
.card .cover {
  background: linear-gradient(120deg, #394698, #877be4);
  color: white;
  padding: 22px;
}
.card .cover.t1 {
  background: linear-gradient(120deg, #245d70, #6bbcb2);
}
.card .cover.t2 {
  background: linear-gradient(120deg, #574978, #b294c7);
  color: white;
}
.card:nth-child(2n) .cover {
  background: linear-gradient(120deg, #075667, #4bbdb3);
}
.card .cover small {
  color: #ffffffaa;
}
</style>