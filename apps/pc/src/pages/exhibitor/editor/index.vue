<script setup lang="ts">
import { useMutation } from "@tanstack/vue-query";
import dayjs from "dayjs";
import { computed, nextTick, reactive, ref } from "vue";
import { useRouter } from "vue-router";

import { exhibitorService } from "../../../api";
import type { exhibitor as Exhibitor } from "api/types";
import { cloneMeeting, useEditorDraft } from "../composables/use-editor-draft";
import { posterImages } from "../utils";

const router = useRouter();
const { editor, storeEditorDraft, deleteEditorDraft } = useEditorDraft();

const steps = [
  "会议基础信息",
  "会议详细信息",
  "会议议程",
  "展商资料",
  "效果预览",
  "发布会议",
];
const stepDescriptions = [
  "封面用于会议列表，海报用于活动详情顶部。",
  "以下内容将原样呈现在参会者的活动详情中。",
  "时间、会场、嘉宾与标签同步呈现在会议议程中。",
  "统一管理展商介绍、会议资讯、成果与附件。",
  "",
  "提交后进入待审核，审核通过后公开展示。",
];
const meetingTypeOptions = ["", "数据安全", "人工智能", "云安全", "现场体验", "行业交流", "技术论坛", "成果发布", "其他"];

const step = ref(0);
const editCategory = ref("展商介绍");

type MaterialDraft = {
  type: string;
  title: string;
  product: string;
  body: string;
  image: string;
  files: Array<{ name: string; data: string; size?: string }>;
};
const modal = reactive<{
  kind: string;
  talkIndex: number;
  talk: Exhibitor.MeetingTalk;
  materialIndex: number;
  materialDraft: MaterialDraft | null;
}>({
  kind: "",
  talkIndex: -1,
  talk: { title: "", starts: "", ends: "", room: "", speaker: "", tags: "" },
  materialIndex: -1,
  materialDraft: null,
});

function stepTo(n: number) {
  if (n === 4) return preview();
  step.value = n;
  window.scrollTo({ top: 0, behavior: "instant" });
}

async function imageData(f: File | undefined) {
  if (!f || !f.type.startsWith("image/")) throw Error("请选择图片文件");
  if (f.size > 5 * 1024 * 1024) throw Error("图片请小于5MB");
  const b = await createImageBitmap(f);
  const c = document.createElement("canvas");
  const r = Math.min(1, 1400 / Math.max(b.width, b.height));
  c.width = b.width * r;
  c.height = b.height * r;
  const ctx = c.getContext("2d");
  if (!ctx) throw Error("Canvas 2D 不可用");
  ctx.drawImage(b, 0, 0, c.width, c.height);
  b.close();
  return c.toDataURL("image/jpeg", 0.8);
}
async function readImage(e: Event, k: "cover") {
  const input = e.target;
  if (!(input instanceof HTMLInputElement)) return;
  try {
    editor.value[k] = await imageData(input.files?.[0]);
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : String(err));
  }
}
async function readPosters(e: Event) {
  const input = e.target;
  if (!(input instanceof HTMLInputElement)) return;
  try {
    const files = [...(input.files ?? [])];
    const existing = posterImages(editor.value);
    if (existing.length + files.length > 8) throw Error("最多上传8张海报，请先移除不需要的图片");
    const added = await Promise.all(files.map(imageData));
    editor.value.posters = [...existing, ...added];
    editor.value.poster = editor.value.posters[0] || "";
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : String(err));
    input.value = "";
  }
}
function movePoster(i: number, step: number) {
  const posters = [...posterImages(editor.value)];
  const a = posters[i];
  const b = posters[i + step];
  if (a === undefined || b === undefined) return;
  posters[i] = b;
  posters[i + step] = a;
  editor.value.posters = posters;
  editor.value.poster = posters[0] || "";
}
function removePoster(i: number) {
  editor.value.posters = posterImages(editor.value).filter((_, n: number) => n !== i);
  editor.value.poster = editor.value.posters[0] || "";
}

function openTalkDialog(i: number) {
  modal.kind = "talk";
  modal.talkIndex = i;
  const existing = i >= 0 ? editor.value.talks[i] : undefined;
  modal.talk = existing
    ? { ...existing }
    : { title: "", starts: editor.value.starts, ends: editor.value.ends, room: "", speaker: "", tags: "" };
}
function saveTalk() {
  const t = { ...modal.talk };
  const e = editor.value;
  if (t.ends <= t.starts || t.starts < e.starts || t.ends > e.ends) {
    ElMessage.warning("议程开始须早于结束，且位于会议时间内。");
    return;
  }
  if (e.talks.some((x: Exhibitor.MeetingTalk, j: number) => j !== modal.talkIndex && x.room === t.room && x.starts < t.ends && x.ends > t.starts)) {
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
  const existing = i >= 0 ? editor.value.materials[i] : undefined;
  modal.materialDraft = existing
    ? cloneMeeting(existing)
    : { type: editCategory.value, title: "", product: "", body: "", image: "", files: [] };
}
async function materialImage(e: Event) {
  const input = e.target;
  if (!(input instanceof HTMLInputElement)) return;
  try {
    const d = modal.materialDraft;
    if (!d) return;
    d.image = await imageData(input.files?.[0]);
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : String(err));
  }
}
async function addFiles(e: Event) {
  const input = e.target;
  if (!(input instanceof HTMLInputElement)) return;
  const d = modal.materialDraft;
  if (!d) return;
  for (const file of input.files ?? []) {
    if (file.size > 2 * 1024 * 1024) {
      ElMessage.warning("附件过大，请选择2MB以内文件");
      continue;
    }
    const data = await new Promise<string>((resolve) => {
      const rd = new FileReader();
      rd.onload = () => resolve(String(rd.result));
      rd.readAsDataURL(file);
    });
    d.files.push({ name: file.name, size: Math.ceil(file.size / 1024) + " KB", data });
  }
}
function saveMaterial() {
  const d = modal.materialDraft;
  if (!d) return;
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

function invalid(): [number, string, string] | null {
  const e = editor.value;
  for (const [k, l] of [
    ["cover", "封面图片"],
    ["poster", "海报图片"],
    ["title", "会议标题"],
    ["place", "会议地点"],
    ["starts", "开始时间"],
    ["ends", "结束时间"],
    ["capacity", "预计人数"],
  ] as const)
    if (!String(e[k] ?? "").trim()) return [0, k, `请完善${l}`];
  if (e.ends <= e.starts) return [0, "ends", "结束时间须晚于开始时间"];
  if (!Number.isInteger(Number(e.capacity)) || Number(e.capacity) < 1) return [0, "capacity", "预计人数须为正整数"];
  if (!e.content.trim()) return [1, "content", "请填写会议介绍"];
  for (let i = 0; i < 3; i++) {
    const feature = e.features[i];
    if (!feature) return [1, `features-${i}-title`, `请完善亮点 ${i + 1}`];
    for (const k of ["title", "body"] as const)
      if (!feature[k].trim()) return [1, `features-${i}-${k}`, `请完善亮点 ${i + 1}`];
  }
  if (!e.talks.length) return [2, "talks", "请至少添加一个议程"];
  if (e.talks.some((t: Exhibitor.MeetingTalk) => t.starts < e.starts || t.ends > e.ends || t.ends <= t.starts))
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
      const first = el.querySelector("input,textarea");
      if (first instanceof HTMLElement) first.focus({ preventScroll: true });
    }
    ElMessage.warning(issue[2]);
  });
  return false;
}
function preview() {
  if (!validate()) return;
  storeEditorDraft();
  router.push({ name: "exhibit-detail", query: { preview: "1" } });
}
const { mutate: publishMeeting, isPending: isPublishing } = useMutation({
  mutationFn: () => exhibitorService.SaveMeeting(editor.value),
  onSuccess: (r) => {
    deleteEditorDraft();
    router.push({ name: "exhibit-home", query: { new: String(r.id) } });
    ElMessage.success("会议已提交，等待管理员审核");
  },
  onError: (e: Error) => ElMessage.error(e.message),
});
function publish() {
  if (!validate()) return;
  publishMeeting();
}

const releaseIssue = computed(() => (editor.value ? invalid() : null));
const releaseSteps = computed(() => {
  const e = editor.value;
  if (!e) return [];
  return [
    ["基础信息", !!e.title && !!e.cover && !!e.poster],
    ["会议详细信息", !!e.content && e.features.every((x: Exhibitor.MeetingFeature) => x.title && x.body)],
    ["会议议程", e.talks.length > 0],
    ["展商资料（选填）", true],
  ].map(([label, ok]) => ({ label, ok }));
});

const modalTitle = computed(() => {
  if (modal.kind === "talk") return modal.talkIndex < 0 ? "添加议程" : "修改议程";
  return modal.materialIndex < 0 ? "添加资料" : "修改资料";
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
</script>

<template>
  <div v-if="editor">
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
          <span class="num">0{{ Number(i) + 1 }}</span>{{ s }}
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
                <img :src="p" :alt="'海报' + (Number(i) + 1)" />
                <div class="actions">
                  <button type="button" :aria-label="'海报' + (Number(i) + 1) + '前移'" :disabled="i === 0" @click="movePoster(i, -1)">←</button>
                  <button type="button" :aria-label="'海报' + (Number(i) + 1) + '后移'" :disabled="i === posterImages(editor).length - 1" @click="movePoster(i, 1)">→</button>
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
          <div v-for="(feature, i) in editor.features" :key="i" class="wide">
            <h3 style="margin: 15px 0">亮点 0{{ Number(i) + 1 }}</h3>
            <div class="form-grid">
              <label :id="'field-features-' + i + '-title'">亮点标题 *<input v-model="feature.title" /></label>
              <label :id="'field-features-' + i + '-body'">亮点说明 *<input v-model="feature.body" /></label>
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
              <span class="time">{{ dayjs(t.starts).format("HH:mm") }}</span>
              <div>
                <h3>{{ t.title }}</h3>
                <p>{{ t.starts ? dayjs(t.starts).format("YYYY-MM-DD HH:mm") : "-" }} — {{ t.ends ? dayjs(t.ends).format("YYYY-MM-DD HH:mm") : "-" }}<br />{{ t.room }} · 嘉宾：{{ t.speaker }}<br />{{ t.tags }}</p>
              </div>
              <div class="actions">
                <button @click="openTalkDialog(Number(i))">修改</button>
                <button class="danger" @click="removeTalk(Number(i))">删除</button>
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
            <button v-for="t in ['展商介绍', '会议资讯', '成果展示']" :key="t" :class="{ active: editCategory === t }" @click="editCategory = t">{{ t }} · {{ editor.materials.filter((m: Exhibitor.MeetingMaterial) => m.type === t).length }}</button>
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
                <button @click="openMaterialDialog(Number(i))">修改</button>
                <button @click="removeMaterial(Number(i))">删除</button>
              </div>
            </article>
          </template>
          <div v-if="!editor.materials.some((m: Exhibitor.MeetingMaterial) => m.type === editCategory)" class="empty">该分类暂无资料，点击右侧按钮添加。</div>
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
            <button class="primary" :disabled="isPublishing" @click="publish()">{{ editor.id ? '提交修改并送审' : '发布会议并送审' }} →</button>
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
  </div>

  <el-dialog v-model="modalOpen" :title="modalTitle" width="min(740px, 94vw)">
    <template v-if="modal.kind === 'talk'">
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
  </el-dialog>
</template>