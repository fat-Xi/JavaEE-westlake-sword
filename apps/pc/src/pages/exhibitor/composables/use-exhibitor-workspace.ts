import { computed, nextTick, reactive, ref, watch } from "vue";
import { useRouter } from "vue-router";
import QRCode from "qrcode";

import { api } from "../../../api";
import { useAppContext } from "../../../composables/use-app-context";

let workspace: any = null;

function createExhibitorWorkspace() {
  const router = useRouter();
  const { logout, showForum, page: appPage } = useAppContext();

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

  const meetings = ref<any[]>([]);
  const profile = ref<any>({ nick: "", realName: "", avatar: "" });
  // 当前子页面由路由派生：home / editor / detail / interaction / ai。
  const page = computed(() => {
    const name = String(router.currentRoute.value.name || "");
    return name.startsWith("exhibit-") ? name.slice("exhibit-".length) : "home";
  });
  const step = ref(0);
  const selected = ref<any>(null);
  const detailTab = ref(0);
  const filter = ref("全部");
  const query = ref("");
  const editor = ref<any>(null);
  const newId = ref<any>(null);
  const interactionTab = ref(0);
  const materialFilter = ref("展商介绍");
  const editCategory = ref("展商介绍");
  const surveyDraft = ref<any>(null);
  const slideIndex = ref(0);
  const slidePaused = ref(false);
  const aiHistory = ref<any[]>([]);
  const aiBusy = ref(false);
  const aiQuestion = ref("");
  const sending = ref(false);
  const loadError = ref("");
  // 预览是 detail 路由下的一种模式，不再独立成路由。
  const previewing = ref(false);

  const modal = reactive<any>({
    kind: "",
    talkIndex: -1,
    talk: { title: "", starts: "", ends: "", room: "", speaker: "", tags: "" },
    materialIndex: -1,
    materialDraft: null,
    check: null,
  });
  const mapShown = reactive<any>({});
  const checkForm = reactive({ talk: 0, starts: "", ends: "" });

  let aiTimer: any = null;
  let pollTimer: any = null;
  let carouselTimer: any = null;

  const activeMeeting = computed(() => meetings.value.find((m: any) => m.id === selected.value) || null);
  const displayMeeting = computed(() => (previewing.value ? editor.value : activeMeeting.value));
  const slides = computed(() => (displayMeeting.value ? liveSlides(displayMeeting.value) : []));
  const filteredMeetings = computed(() =>
    meetings.value.filter(
      (m: any) => (filter.value === "全部" || m.status === filter.value) && (m.title + m.place).includes(query.value),
    ),
  );
  const checkOptions = computed(() =>
    activeMeeting.value
      ? activeMeeting.value.talks.map((t: any, i: number) => ({ t, i })).filter(({ t }: any) => new Date(t.ends) > new Date())
      : [],
  );
  const normalPolls = computed(() => (activeMeeting.value ? activeMeeting.value.polls.filter((p: any) => !p.surveyId) : []));
  const approvedNormalPolls = computed(() => normalPolls.value.filter((p: any) => p.status === "已通过"));
  const surveyPolls = computed(() => (activeMeeting.value ? activeMeeting.value.polls.filter((p: any) => p.surveyId) : []));
  const releaseIssue = computed(() => (editor.value ? invalid() : null));
  const releaseSteps = computed(() => {
    const e: any = editor.value;
    if (!e) return [];
    return [
      ["基础信息", !!e.title && !!e.cover && !!e.poster],
      ["会议详细信息", !!e.content && e.features.every((x: any) => x.title && x.body)],
      ["会议议程", e.talks.length > 0],
      ["展商资料（选填）", true],
    ].map(([label, ok]: any) => ({ label, ok }));
  });

  function esc(v: any) {
    const map: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
    return String(v ?? "").replace(/[&<>"']/g, (c: string) => map[c] ?? "");
  }
  function clone(x: any) {
    return JSON.parse(JSON.stringify(x));
  }
  function time(v: any) {
    return v ? String(v).replace("T", " ") : "待填写";
  }
  function badgeClass(s: string) {
    return { 进行中: "live", 已通过: "approved", 待审核: "pending", 已结束: "ended", 草稿: "draft", 已驳回: "rejected", 待回答: "pending" }[s] || "";
  }
  function unread(m: any) {
    return (m.questions || []).filter((q: any) => q.status === "待回答").length;
  }
  function meetingType(m: any) {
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
  function posterImages(m: any) {
    return m.posters?.length ? m.posters : m.poster ? [m.poster] : [];
  }
  function liveSlides(m: any) {
    const images = posterImages(m);
    return [
      ...(images.length ? images : [""]).map((p: string) => ({ image: p, target: 0, title: m.title })),
      { target: 1, title: "会议议程" },
      { target: 7, title: "签名墙 · 让相遇留下回响" },
    ];
  }
  function slidePosition(i: number, n: number) {
    return i === slideIndex.value ? "center" : i === (slideIndex.value + 1) % n ? "next" : i === (slideIndex.value + n - 1) % n ? "prev" : "outside";
  }
  function agendaStatus(t: any) {
    const now = new Date();
    return new Date(t.ends) <= now ? "已结束" : new Date(t.starts) > now ? "未开始" : "正在进行";
  }
  function liveMedia(m: any, t: any) {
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
  function signatureText(row: any) {
    const font = ["sans", "serif", "hand", "bold", "round", "brush"].includes(row.font) ? row.font : "sans";
    return `<p class="font-${font}">${esc(row.body)}</p>`;
  }
  function signatureNotes(rows: any) {
    return rows.slice(0, 8).map(signatureText).join("") || "<p>期待第一份祝福</p>";
  }
  function pollValue(p: any, i: number) {
    return p.results?.[i] || 0;
  }
  function pollTotal(p: any) {
    return p.options.reduce((a: number, _: any, i: number) => a + (p.results?.[i] || 0), 0);
  }
  function pollPercent(p: any, i: number) {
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

  async function run(work: any) {
    if (sending.value) return;
    sending.value = true;
    try {
      await work();
    } catch (e: any) {
      ElMessage.error(e.message);
    } finally {
      sending.value = false;
    }
  }

  async function reload() {
    meetings.value = await api("/exhibitor/meetings");
  }

  function go(p: string) {
    if (p !== "ai") {
      clearTimeout(aiTimer);
      aiBusy.value = false;
    }
    if (p === "detail" || p === "preview") slideIndex.value = 0;
    api("/visits", "POST", { page: "exhibitor/" + p }).catch(() => {});
    if (p === "forum") return showForum();
    if (p === "profile") return (appPage.value = "mine");
    if (p === "preview") p = "detail";
    router.push({ name: "exhibit-" + p });
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function backToEditor() {
    step.value = 0;
    previewing.value = false;
    go("editor");
  }
  function openInteraction(tab: number) {
    interactionTab.value = tab;
    go("interaction");
  }
  function newMeeting() {
    editor.value = blank();
    step.value = 0;
    previewing.value = false;
    go("editor");
  }
  function openMeeting(id: any) {
    selected.value = id;
    detailTab.value = 0;
    previewing.value = false;
    go("detail");
  }
  function editMeeting() {
    editor.value = clone(activeMeeting.value);
    step.value = 0;
    previewing.value = false;
    go("editor");
  }
  function stepTo(n: number) {
    if (n === 4) return preview();
    step.value = n;
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  async function imageData(f: any) {
    if (!f || !f.type.startsWith("image/")) throw Error("请选择图片文件");
    if (f.size > 5 * 1024 * 1024) throw Error("图片请小于5MB");
    const b = await createImageBitmap(f);
    const c = document.createElement("canvas");
    const r = Math.min(1, 1400 / Math.max(b.width, b.height));
    c.width = b.width * r;
    c.height = b.height * r;
    c.getContext("2d")!.drawImage(b, 0, 0, c.width, c.height);
    b.close();
    return c.toDataURL("image/jpeg", 0.8);
  }
  async function readImage(e: any, k: string) {
    try {
      editor.value[k] = await imageData(e.target.files[0]);
    } catch (err: any) {
      ElMessage.error(err.message);
    }
  }
  async function readPosters(e: any) {
    try {
      const files = [...e.target.files];
      const existing = posterImages(editor.value);
      if (existing.length + files.length > 8) throw Error("最多上传8张海报，请先移除不需要的图片");
      const added = await Promise.all(files.map(imageData));
      editor.value.posters = [...existing, ...added];
      editor.value.poster = editor.value.posters[0] || "";
    } catch (err: any) {
      ElMessage.error(err.message);
      e.target.value = "";
    }
  }
  function movePoster(i: number, step: number) {
    editor.value.posters = [...posterImages(editor.value)];
    [editor.value.posters[i], editor.value.posters[i + step]] = [editor.value.posters[i + step], editor.value.posters[i]];
    editor.value.poster = editor.value.posters[0];
  }
  function removePoster(i: number) {
    editor.value.posters = posterImages(editor.value).filter((_: any, n: number) => n !== i);
    editor.value.poster = editor.value.posters[0] || "";
  }

  function openTalkDialog(i: number) {
    modal.kind = "talk";
    modal.talkIndex = i;
    modal.talk =
      i < 0
        ? { title: "", starts: editor.value.starts, ends: editor.value.ends, room: "", speaker: "", tags: "" }
        : { ...editor.value.talks[i] };
  }
  function saveTalk() {
    const t = { ...modal.talk };
    const e = editor.value;
    if (t.ends <= t.starts || t.starts < e.starts || t.ends > e.ends) {
      ElMessage.warning("议程开始须早于结束，且位于会议时间内。");
      return;
    }
    if (e.talks.some((x: any, j: number) => j !== modal.talkIndex && x.room === t.room && x.starts < t.ends && x.ends > t.starts)) {
      ElMessage.warning("同一会场在该时间已有议程，请调整时间。");
      return;
    }
    if (modal.talkIndex < 0) e.talks.push(t);
    else e.talks[modal.talkIndex] = { ...e.talks[modal.talkIndex], ...t };
    closeModal();
    ElMessage.success("议程已保存");
  }
  async function removeTalk(i: number) {
    try {
      await ElMessageBox.confirm("删除此议程？", "删除议程");
    } catch {
      return;
    }
    editor.value.talks.splice(i, 1);
  }

  function openMaterialDialog(i: number) {
    modal.kind = "material";
    modal.materialIndex = i;
    modal.materialDraft = clone(
      i < 0
        ? { type: editCategory.value, title: "", product: "", body: "", image: "", files: [] }
        : editor.value.materials[i],
    );
  }
  async function materialImage(e: any) {
    try {
      modal.materialDraft.image = await imageData(e.target.files[0]);
    } catch (err: any) {
      ElMessage.error(err.message);
    }
  }
  async function addFiles(e: any) {
    for (const file of e.target.files) {
      if (file.size > 2 * 1024 * 1024) {
        ElMessage.warning("附件过大，请选择2MB以内文件");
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
    ElMessage.success("资料与附件已保存");
  }
  async function removeMaterial(i: number) {
    try {
      await ElMessageBox.confirm("移除这份资料及附件？", "移除资料");
    } catch {
      return;
    }
    editor.value.materials.splice(i, 1);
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
    ] as any[])
      if (!String(e[k] ?? "").trim()) return [0, k, `请完善${l}`];
    if (e.ends <= e.starts) return [0, "ends", "结束时间须晚于开始时间"];
    if (!Number.isInteger(Number(e.capacity)) || Number(e.capacity) < 1) return [0, "capacity", "预计人数须为正整数"];
    if (!e.content.trim()) return [1, "content", "请填写会议介绍"];
    for (let i = 0; i < 3; i++)
      for (const k of ["title", "body"])
        if (!e.features[i][k].trim()) return [1, `features-${i}-${k}`, `请完善亮点 ${i + 1}`];
    if (!e.talks.length) return [2, "talks", "请至少添加一个议程"];
    if (e.talks.some((t: any) => t.starts < e.starts || t.ends > e.ends || t.ends <= t.starts))
      return [2, "talks", "会议时间已改变，请调整议程时间范围"];
    if (new Date(e.starts) <= new Date()) return [0, "starts", "会议开始时间须晚于当前时间"];
    return null;
  }
  function validate() {
    const issue = invalid();
    if (!issue) return true;
    step.value = issue[0];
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
        (el.querySelector("input,textarea") as HTMLElement | null)?.focus({ preventScroll: true });
      }
      ElMessage.warning(issue[2]);
    });
    return false;
  }
  function preview() {
    if (!validate()) return;
    detailTab.value = 0;
    previewing.value = true;
    go("detail");
  }
  async function publish() {
    if (!validate()) return;
    await run(async () => {
      const r = await api("/exhibitor/meetings", "POST", editor.value);
      await reload();
      newId.value = r.id;
      filter.value = "全部";
      query.value = "";
      previewing.value = false;
      go("home");
      ElMessage.success("会议已提交，等待管理员审核");
      setTimeout(() => (newId.value = null), 1200);
    });
  }
  async function withdrawMeeting() {
    try {
      await ElMessageBox.confirm("撤销审核并进入修改？未重新提交前不会公开展示。", "撤销审核");
    } catch {
      return;
    }
    const m = clone(activeMeeting.value);
    await run(async () => {
      await api(`/exhibitor/meetings/${m.id}/withdraw`, "POST");
      await reload();
      editor.value = m;
      step.value = 0;
      previewing.value = false;
      go("editor");
      ElMessage.success("已撤销审核，可修改后重新提交");
    });
  }

  function moveSlide(step: number) {
    const n = slides.value.length;
    if (!n) return;
    slideIndex.value = (slideIndex.value + step + n) % n;
  }
  function chooseSlide(i: number) {
    if (i !== slideIndex.value) return moveSlide(i - slideIndex.value);
    const s = slides.value[i];
    if (s) selectDetail(s.target);
  }
  function selectDetail(n: number) {
    detailTab.value = n;
    nextTick(() => {
      document.querySelector(".detail-body")?.scrollIntoView({ block: "start", behavior: "smooth" });
    });
  }
  async function toggleAgenda(i: number) {
    if (previewing.value) {
      ElMessage.warning("提交并审核通过后可添加日程");
      return;
    }
    await run(async () => {
      const t = activeMeeting.value.talks[i];
      await api(`/exhibitor/meetings/${selected.value}/plans/${t.id}`, t.saved ? "DELETE" : "POST");
      t.saved = !t.saved;
    });
  }
  function toggleMap(i: number) {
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
    const f: any = { talk: Number(checkForm.talk), starts: checkForm.starts, ends: checkForm.ends };
    f.talkId = m.talks[f.talk].id;
    await run(async () => {
      await api(`/exhibitor/meetings/${m.id}/interactions/CHECK`, "POST", f);
      await reload();
      ElMessage.success("签到已提交审核");
    });
  }
  function showCheck(c: any) {
    modal.kind = "check";
    modal.check = c;
    nextTick(async () => {
      const m = activeMeeting.value;
      const url = `${location.origin}/?event=${m.eventId}&attendance=${c.id}&code=${c.code}`;
      const canvas = document.getElementById("attendance-qr") as HTMLCanvasElement | null;
      if (canvas) {
        await QRCode.toCanvas(canvas, url, { width: 220 });
        const link = document.getElementById("qr-download") as HTMLAnchorElement | null;
        if (link) link.href = canvas.toDataURL();
      }
    });
  }

  function emptyQuestion() {
    return { title: "", type: "SINGLE", required: true, min: 1, max: 1, options: ["", ""] };
  }
  function addQuestion() {
    if (surveyDraft.value.questions.length >= 30) {
      ElMessage.warning("最多30题");
      return;
    }
    surveyDraft.value.questions.push(emptyQuestion());
  }
  function removeQuestion(i: number) {
    if (surveyDraft.value.questions.length <= 1) {
      ElMessage.warning("至少保留一道题");
      return;
    }
    surveyDraft.value.questions.splice(i, 1);
  }
  function addOption(i: number) {
    const q = surveyDraft.value.questions[i];
    if (q.options.length >= 26) {
      ElMessage.warning("最多26个选项");
      return;
    }
    q.options.push("");
  }
  function removeOption(i: number, j: number) {
    const q = surveyDraft.value.questions[i];
    if (q.options.length <= 2) {
      ElMessage.warning("至少两个选项");
      return;
    }
    q.options.splice(j, 1);
    q.max = Math.min(q.max, q.options.length);
    q.min = Math.min(q.min, q.max);
  }
  function updateQuestionType(i: number) {
    const q = surveyDraft.value.questions[i];
    if (q.type === "SINGLE") q.min = q.max = 1;
  }
  async function submitSurvey() {
    const m = activeMeeting.value;
    const d = surveyDraft.value;
    d.starts = m.starts;
    d.releaseMode = "AUTO";
    if (new Date(d.starts) < new Date(m.starts) || new Date(d.ends) > new Date(m.ends) || new Date(d.ends) <= new Date()) {
      ElMessage.warning("投票时间须在会议时间内");
      return;
    }
    await run(async () => {
      d.starts = m.starts;
      d.releaseMode = "AUTO";
      await api(`/exhibitor/meetings/${selected.value}/interactions/POLL`, "POST", d);
      surveyDraft.value = null;
      await reload();
      ElMessage.success("整份问卷已提交审核");
    });
  }
  async function releasePoll(id: any, survey: any) {
    await run(async () => {
      await api(`/exhibitor/meetings/${selected.value}/${survey ? "surveys" : "polls"}/${id}/release`, "POST");
      await reload();
      ElMessage.success("投票已开放");
    });
  }
  async function submitAnswer(qid: any) {
    const answer = (activeMeeting.value.questions.find((q: any) => q.id === qid)?.answer || "").trim();
    if (!answer) return;
    await run(async () => {
      await api(`/exhibitor/meetings/${selected.value}/interactions/ANSWER`, "POST", { questionId: qid, answer });
      await reload();
      ElMessage.success("回答已提交审核，通过前不会公开");
    });
  }
  async function withdrawInteraction(kind: string, id: any) {
    try {
      await ElMessageBox.confirm("撤销这条内容的审核？", "撤销审核");
    } catch {
      return;
    }
    const m = activeMeeting.value;
    const row = m[kind].find((x: any) => x.id === id);
    const reviewId = kind === "questions" ? row.reviewId : id;
    await run(async () => {
      await api(`/exhibitor/interactions/${reviewId}/withdraw`, "POST");
      await reload();
      ElMessage.success("已撤销审核");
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
    } catch (err: any) {
      ElMessage.error(err.message);
      aiBusy.value = false;
      aiQuestion.value = "";
    }
  }

  function signOut() {
    logout();
  }
  const modalTitle = computed(() => {
    if (modal.kind === "talk") return modal.talkIndex < 0 ? "添加议程" : "修改议程";
    if (modal.kind === "material") return modal.materialIndex < 0 ? "添加资料" : "修改资料";
    return "签到入口与结果";
  });
  const modalOpen = computed({
    get: () => modal.kind !== "",
    set: (v: boolean) => {
      if (!v) modal.kind = "";
    },
  });
  function closeModal() {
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

  async function init() {
    try {
      const me = await api("/me");
      if (me.role !== "EXHIBITOR" || me.status !== "APPROVED") throw Error("此页面仅供已审核展商使用");
      const p = await api("/profile");
      profile.value = { nick: p.nick || "", realName: p.realName || "", avatar: p.avatar || "" };
      await reload();
    } catch (e: any) {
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
      if (page.value === "detail" && !slidePaused.value && !document.hidden && window.scrollY < 250) moveSlide(1);
    }, 3500);
  }

  function dispose() {
    clearTimeout(aiTimer);
    clearInterval(pollTimer);
    clearInterval(carouselTimer);
    pollTimer = null;
    carouselTimer = null;
  }

  return {
    steps,
    tabs,
    meetingTypeOptions,
    stepDescriptions,
    aiShortcuts,
    meetings,
    profile,
    page,
    step,
    selected,
    detailTab,
    filter,
    query,
    editor,
    newId,
    interactionTab,
    materialFilter,
    editCategory,
    surveyDraft,
    slideIndex,
    slidePaused,
    aiHistory,
    aiBusy,
    aiQuestion,
    sending,
    loadError,
    previewing,
    modal,
    mapShown,
    checkForm,
    activeMeeting,
    displayMeeting,
    slides,
    filteredMeetings,
    checkOptions,
    normalPolls,
    approvedNormalPolls,
    surveyPolls,
    releaseIssue,
    releaseSteps,
    esc,
    clone,
    time,
    badgeClass,
    unread,
    meetingType,
    posterImages,
    slidePosition,
    agendaStatus,
    liveMedia,
    signatureNotes,
    pollValue,
    pollTotal,
    pollPercent,
    run,
    reload,
    go,
    backToEditor,
    openInteraction,
    newMeeting,
    openMeeting,
    editMeeting,
    stepTo,
    readImage,
    readPosters,
    movePoster,
    removePoster,
    openTalkDialog,
    saveTalk,
    removeTalk,
    openMaterialDialog,
    materialImage,
    addFiles,
    saveMaterial,
    removeMaterial,
    invalid,
    validate,
    preview,
    publish,
    withdrawMeeting,
    moveSlide,
    chooseSlide,
    selectDetail,
    toggleAgenda,
    toggleMap,
    initCheckForm,
    checkTimes,
    submitCheck,
    showCheck,
    addQuestion,
    removeQuestion,
    addOption,
    removeOption,
    updateQuestionType,
    submitSurvey,
    releasePoll,
    submitAnswer,
    withdrawInteraction,
    askExhibitor,
    signOut,
    modalTitle,
    modalOpen,
    closeModal,
    init,
    dispose,
  };
}

export function useExhibitorWorkspace() {
  if (!workspace) workspace = createExhibitorWorkspace();
  return workspace;
}