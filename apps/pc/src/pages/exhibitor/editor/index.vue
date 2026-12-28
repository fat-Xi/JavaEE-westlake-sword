<script setup lang="ts">
import { locateAndHighlight } from "@/utils/location-highlight";
import { useMutation } from "@tanstack/vue-query";
import dayjs from "dayjs";
import type { UploadFile } from "element-plus";
import { computed, nextTick, reactive, ref } from "vue";
import { useRouter } from "vue-router";

import { exhibitorService } from "../../../api";
import type { exhibitor as Exhibitor } from "api/types";
import { cloneMeeting, useEditorDraft } from "../composables/use-editor-draft";
import { posterImages } from "../utils";
import { EmptyState } from "shared";
import styles from "./index.module.scss";

const router = useRouter();
const { editor, storeEditorDraft, deleteEditorDraft } = useEditorDraft();

const steps = [
  "会议基础信息",
  "会议详细信息",
  "会议议程",
  "展商资料",
  "确认提交",
];
const stepDescriptions = [
  "封面用于会议列表，海报用于活动详情顶部。",
  "以下内容将原样呈现在参会者的活动详情中。",
  "时间、会场、嘉宾与标签同步呈现在会议议程中。",
  "统一管理展商介绍、会议资讯、成果与附件。",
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
async function onCoverChange(uploadFile: UploadFile) {
  const file = uploadFile.raw;
  if (!file) return;
  try {
    editor.value.cover = await imageData(file);
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : String(err));
  }
}
async function onPosterChange(uploadFile: UploadFile) {
  const file = uploadFile.raw;
  if (!file) return;
  try {
    const existing = posterImages(editor.value);
    if (existing.length >= 8) throw Error("最多上传8张海报，请先移除不需要的图片");
    const added = await imageData(file);
    editor.value.posters = [...existing, added];
    editor.value.poster = editor.value.posters[0] || "";
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : String(err));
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
async function onMaterialImageChange(uploadFile: UploadFile) {
  const file = uploadFile.raw;
  if (!file) return;
  const d = modal.materialDraft;
  if (!d) return;
  try {
    d.image = await imageData(file);
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : String(err));
  }
}
async function onFileChange(uploadFile: UploadFile) {
  const file = uploadFile.raw;
  const d = modal.materialDraft;
  if (!file || !d) return;
  if (file.size > 2 * 1024 * 1024) {
    ElMessage.warning("附件过大，请选择2MB以内文件");
    return;
  }
  const data = await new Promise<string>((resolve) => {
    const rd = new FileReader();
    rd.onload = () => resolve(String(rd.result));
    rd.readAsDataURL(file);
  });
  d.files.push({ name: file.name, size: Math.ceil(file.size / 1024) + " KB", data });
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

type ValidationIssue = { step: number; field: string; label: string; text: string };

function issues(): ValidationIssue[] {
  const e = editor.value;
  if (!e) return [];
  const list: ValidationIssue[] = [];
  for (const [k, l] of [
    ["cover", "封面图片"],
    ["poster", "海报图片"],
    ["title", "会议标题"],
    ["place", "会议地点"],
    ["starts", "开始时间"],
    ["ends", "结束时间"],
    ["capacity", "预计人数"],
  ] as const)
    if (!String(e[k] ?? "").trim()) list.push({ step: 0, field: k, label: l, text: `请完善${l}` });
  if (String(e.starts).trim() && String(e.ends).trim() && e.ends <= e.starts) list.push({ step: 0, field: "ends", label: "结束时间顺序", text: "结束时间须晚于开始时间" });
  if (String(e.capacity).trim() && (!Number.isInteger(Number(e.capacity)) || Number(e.capacity) < 1)) list.push({ step: 0, field: "capacity", label: "预计人数格式", text: "预计人数须为正整数" });
  if (!e.content.trim()) list.push({ step: 1, field: "content", label: "会议介绍", text: "请填写会议介绍" });
  for (let i = 0; i < 3; i++) {
    const feature = e.features[i];
    if (!feature) {
      list.push({ step: 1, field: `features-${i}-title`, label: `亮点 ${i + 1}`, text: `请完善亮点 ${i + 1}` });
      continue;
    }
    for (const k of ["title", "body"] as const)
      if (!feature[k].trim()) list.push({ step: 1, field: `features-${i}-${k}`, label: `亮点 ${i + 1}`, text: `请完善亮点 ${i + 1}` });
  }
  if (!e.talks.length) list.push({ step: 2, field: "talks", label: "议程", text: "请至少添加一个议程" });
  else if (e.talks.some((t: Exhibitor.MeetingTalk) => t.starts < e.starts || t.ends > e.ends || t.ends <= t.starts))
    list.push({ step: 2, field: "talks", label: "议程时间范围", text: "会议时间已改变，请调整议程时间范围" });
  if (new Date(e.starts) <= new Date()) list.push({ step: 0, field: "starts", label: "开始时间", text: "会议开始时间须晚于当前时间" });
  return list;
}
function invalid(): ValidationIssue | null {
  return issues()[0] ?? null;
}
function validate() {
  const issue = invalid();
  if (!issue) return true;
  step.value = issue.step;
  nextTick(() => {
    const el = document.getElementById("field-" + issue.field);
    if (el) {
      locateAndHighlight(el);
      const note = document.createElement("p");
      note.className = styles.errorNote ?? "";
      note.textContent = issue.text;
      el.append(note);
      setTimeout(() => {
        note.remove();
      }, 2800);
      const first = el.querySelector("input,textarea");
      if (first instanceof HTMLElement) first.focus({ preventScroll: true });
    }
    ElMessage.warning(issue.text);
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

const releaseProblems = computed(() => (editor.value ? issues() : []));
const releaseIssue = computed(() => releaseProblems.value[0] ?? null);
const releaseSteps = computed(() => {
  const e = editor.value;
  if (!e) return [];
  const pending = releaseProblems.value;
  const gaps = (s: number) => {
    const labels = pending.filter((p) => p.step === s).map((p) => p.label);
    return labels.filter((label, i) => labels.indexOf(label) === i);
  };
  return [
    ["基础信息", !!e.title && !!e.cover && !!e.poster, gaps(0)],
    ["会议详细信息", !!e.content && e.features.every((x: Exhibitor.MeetingFeature) => x.title && x.body), gaps(1)],
    ["会议议程", e.talks.length > 0 && !pending.some((p) => p.step === 2), gaps(2)],
    ["展商资料（选填）", true, [] as string[]],
  ].map(([label, ok, gap]) => ({ label: label as string, ok: ok as boolean, gap: gap as string[] }));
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
  <div v-if="editor" :class="styles.page">
    <div :class="styles.heading">
      <div>
        <span :class="styles.eyebrow">CREATE SOMETHING MEANINGFUL</span>
        <h1>{{ editor.id ? '修改会议' : '发布新的会议' }}</h1>
        <p>从一份想法，到一场值得参与的相聚。</p>
      </div>
    </div>
    <div :class="styles.editor">
      <aside :class="styles.sidebar">
        <el-button v-for="(s, i) in steps" :key="s" :class="[step === i ? styles.active : '']" @click="stepTo(i)">
          <span :class="styles.num">0{{ Number(i) + 1 }}</span>{{ s }}
        </el-button>
        <small>基础与详细信息必填<br />至少安排一个完整议程<br />审核通过后公开展示</small>
      </aside>
      <section :class="[styles.panel, styles.screenEnter]">
        <div :class="styles.sectionTitle">
          <span :class="styles.eyebrow">STEP 0{{ step + 1 }}</span>
          <h2>{{ steps[step] }}</h2>
          <p>{{ stepDescriptions[step] }}</p>
        </div>

        <div v-if="step === 0" :class="[styles.formGrid, styles.form]">
          <div :class="styles.upload" id="field-cover">
            <strong>封面图片 *</strong>
            <el-image v-if="editor.cover" :src="editor.cover" fit="cover" />
            <span v-else :class="styles.muted">＋ 选择本地图片</span>
            <el-upload :auto-upload="false" :show-file-list="false" accept="image/png,image/jpeg,image/webp" :on-change="onCoverChange">
              <el-button>选择封面图片</el-button>
            </el-upload>
            <small>用于参会者首页卡片，建议横向图片。</small>
          </div>
          <div :class="styles.upload" id="field-poster">
            <strong>会议轮播海报 *</strong>
            <el-image v-if="posterImages(editor).length" :src="posterImages(editor)[0]" fit="cover" />
            <span v-else :class="styles.muted">＋ 选择本地图片</span>
            <el-upload :auto-upload="false" :show-file-list="false" multiple accept="image/png,image/jpeg,image/webp" :on-change="onPosterChange">
              <el-button>选择海报图片</el-button>
            </el-upload>
            <small>可分批添加1—8张，每张不超过5MB；按下列顺序展示在会议轮播中。</small>
            <div :class="styles.posterList">
              <div v-for="(p, i) in posterImages(editor)" :key="i">
                <el-image :src="p" fit="cover" />
                <div :class="styles.actions">
                  <el-button :aria-label="'海报' + (Number(i) + 1) + '前移'" :disabled="i === 0" @click="movePoster(i, -1)">←</el-button>
                  <el-button :aria-label="'海报' + (Number(i) + 1) + '后移'" :disabled="i === posterImages(editor).length - 1" @click="movePoster(i, 1)">→</el-button>
                  <el-button @click="removePoster(i)">移除</el-button>
                </div>
              </div>
            </div>
          </div>
          <el-form-item id="field-coverTitle" label="封面标题（选填）">
            <el-input v-model="editor.coverTitle" maxlength="120" placeholder="留空时显示：会议类型 · 新视野" />
          </el-form-item>
          <el-form-item label="会议类型">
            <el-select v-model="editor.meetingType" placeholder="自动识别">
              <el-option v-for="t in meetingTypeOptions" :key="t" :value="t" :label="t || '自动识别'" />
            </el-select>
          </el-form-item>
          <el-form-item :class="styles.wide" id="field-title" label="会议标题 *">
            <el-input v-model="editor.title" />
          </el-form-item>
          <el-form-item :class="styles.wide" id="field-place" label="会议地点 *">
            <el-input v-model="editor.place" />
          </el-form-item>
          <el-form-item id="field-starts" label="开始时间 *">
            <el-date-picker v-model="editor.starts" type="datetime" value-format="YYYY-MM-DDTHH:mm" placeholder="选择开始时间" />
          </el-form-item>
          <el-form-item id="field-ends" label="结束时间 *">
            <el-date-picker v-model="editor.ends" type="datetime" value-format="YYYY-MM-DDTHH:mm" placeholder="选择结束时间" />
          </el-form-item>
          <el-form-item id="field-capacity" label="预计人数 *">
            <el-input v-model="editor.capacity" type="number" min="1" />
          </el-form-item>
        </div>

        <div v-else-if="step === 1" :class="[styles.formGrid, styles.form]">
          <el-form-item :class="styles.wide" id="field-content" label="会议介绍 *">
            <el-input v-model="editor.content" type="textarea" :autosize="{ minRows: 5 }" />
          </el-form-item>
          <div v-for="(feature, i) in editor.features" :key="i" :class="styles.wide">
            <h3 style="margin: 15px 0">亮点 0{{ Number(i) + 1 }}</h3>
            <div :class="styles.formGrid">
              <el-form-item :id="'field-features-' + i + '-title'" label="亮点标题 *">
                <el-input v-model="feature.title" />
              </el-form-item>
              <el-form-item :id="'field-features-' + i + '-body'" label="亮点说明 *">
                <el-input v-model="feature.body" />
              </el-form-item>
            </div>
          </div>
        </div>

        <template v-else-if="step === 2">
          <div :class="styles.row">
            <h3>已添加 {{ editor.talks.length }} 个议程</h3>
            <el-button type="primary" @click="openTalkDialog(-1)">＋ 添加议程</el-button>
          </div>
          <div id="field-talks">
            <article v-for="(t, i) in editor.talks" :key="i" :class="styles.listRow">
              <span :class="styles.time">{{ dayjs(t.starts).format("HH:mm") }}</span>
              <div>
                <h3>{{ t.title }}</h3>
                <p>{{ t.starts ? dayjs(t.starts).format("YYYY-MM-DD HH:mm") : "-" }} — {{ t.ends ? dayjs(t.ends).format("YYYY-MM-DD HH:mm") : "-" }}<br />{{ t.room }} · 嘉宾：{{ t.speaker }}<br />{{ t.tags }}</p>
              </div>
              <div :class="styles.actions">
                <el-button @click="openTalkDialog(Number(i))">修改</el-button>
                <el-button type="danger" plain @click="removeTalk(Number(i))">删除</el-button>
              </div>
            </article>
            <EmptyState
              v-if="!editor.talks.length"
              description="还没有安排议程"
              detail="至少添加一个完整议程，才能预览和提交会议"
            />
          </div>
        </template>

        <template v-else-if="step === 3">
          <nav :class="styles.tabs">
            <el-button v-for="t in ['展商介绍', '会议资讯', '成果展示']" :key="t" :class="[editCategory === t ? styles.active : '']" @click="editCategory = t">{{ t }} · {{ editor.materials.filter((m: Exhibitor.MeetingMaterial) => m.type === t).length }}</el-button>
          </nav>
          <div :class="styles.row">
            <h3>{{ editCategory }}</h3>
            <el-button type="primary" @click="openMaterialDialog(-1)">＋ 添加{{ editCategory }}</el-button>
          </div>
          <p :class="styles.muted">资料按所选分类展示在参会者的“展商内容”栏目，随会议一起审核。</p>
          <template v-for="(m, i) in editor.materials" :key="i">
            <article v-if="m.type === editCategory" :class="styles.listRow">
              <div>
                <el-tag round>{{ m.type }}</el-tag>
                <h3>{{ m.title }}</h3>
                <p>{{ m.product }} · {{ m.files.length }} 个附件</p>
              </div>
              <div :class="styles.actions">
                <el-button @click="openMaterialDialog(Number(i))">修改</el-button>
                <el-button type="danger" plain @click="removeMaterial(Number(i))">删除</el-button>
              </div>
            </article>
          </template>
          <EmptyState v-if="!editor.materials.some((m: Exhibitor.MeetingMaterial) => m.type === editCategory)" description="该分类暂无资料，点击右侧按钮添加" />
        </template>

        <div v-else-if="step === 4" :class="styles.release">
          <div :class="styles.successMark">
            <i-mdi-dots-horizontal v-if="releaseIssue" :class="styles.mark" aria-hidden="true" />
            <i-mdi-check v-else :class="styles.mark" aria-hidden="true" />
          </div>
          <h2>{{ releaseIssue ? '还有信息需要完善' : '准备好让这场相聚发生了吗？' }}</h2>
          <p :class="styles.muted">会议与议程、资料将一并送审。</p>
          <div :class="styles.steps">
            <p v-for="(item, i) in releaseSteps" :key="i">
              <span :class="styles.check">{{ item.ok ? '✓' : '○' }}</span>{{ item.label }}<template v-if="item.label === '会议议程'"> · {{ editor.talks.length }} 个</template>
              <small v-if="item.gap.length" :class="styles.gap">缺 {{ item.gap.join('、') }}</small>
            </p>
          </div>
          <el-alert
            v-if="editor.id && editor.status === '未开始'"
            type="info"
            title="提交修改后会议将重新进入待审核，审核通过前不对参会者展示新版本。"
          />
          <div :class="styles.actions" style="justify-content: center">
            <el-button @click="preview()">查看效果预览</el-button>
            <el-button v-if="releaseIssue" type="primary" @click="validate()">去完善缺失项 →</el-button>
            <el-button v-else type="primary" :loading="isPublishing" @click="publish()">{{ editor.id ? '提交修改并送审' : '发布会议并送审' }} →</el-button>
          </div>
          <p v-if="releaseIssue"><small>补齐上方标注的缺失项后即可提交送审。</small></p>
          <p v-else><small>待审核期间可以撤销审核；未提交修改不会保存。</small></p>
        </div>

        <div v-if="step < 4" :class="styles.footerActions">
          <small>* 为必填项</small>
          <div :class="styles.actions">
            <el-button v-if="step > 0" @click="stepTo(step - 1)">上一步</el-button>
            <el-button type="primary" @click="stepTo(step + 1)">下一步 →</el-button>
          </div>
        </div>
      </section>
    </div>
  </div>

  <el-dialog v-model="modalOpen" :title="modalTitle" width="min(740px, 94vw)">
    <template v-if="modal.kind === 'talk'">
      <el-form :class="styles.form" label-position="top" @submit.prevent>
        <div :class="styles.formGrid">
          <el-form-item label="议程标题 *">
            <el-input v-model="modal.talk.title" />
          </el-form-item>
          <el-form-item label="会场 *">
            <el-input v-model="modal.talk.room" />
          </el-form-item>
          <el-form-item label="开始时间 *">
            <el-date-picker v-model="modal.talk.starts" type="datetime" value-format="YYYY-MM-DDTHH:mm" placeholder="选择开始时间" />
          </el-form-item>
          <el-form-item label="结束时间 *">
            <el-date-picker v-model="modal.talk.ends" type="datetime" value-format="YYYY-MM-DDTHH:mm" placeholder="选择结束时间" />
          </el-form-item>
          <el-form-item label="嘉宾 *">
            <el-input v-model="modal.talk.speaker" />
          </el-form-item>
          <el-form-item label="兴趣标签 *">
            <el-input v-model="modal.talk.tags" />
          </el-form-item>
        </div>
        <p :class="styles.muted">议程时间须在会议时间范围内；标签以顿号或逗号分隔。</p>
        <div :class="styles.footerActions">
          <el-button @click="closeModal()">取消</el-button>
          <el-button type="primary" @click="saveTalk()">保存议程</el-button>
        </div>
      </el-form>
    </template>

    <template v-else-if="modal.kind === 'material' && modal.materialDraft">
      <el-form :class="styles.form" label-position="top" @submit.prevent>
        <div :class="styles.formGrid">
          <el-form-item label="内容类型">
            <el-select v-model="modal.materialDraft.type">
              <el-option v-for="x in ['展商介绍', '会议资讯', '成果展示']" :key="x" :value="x" :label="x" />
            </el-select>
          </el-form-item>
          <el-form-item label="标题 *">
            <el-input v-model="modal.materialDraft.title" />
          </el-form-item>
          <el-form-item :class="styles.wide" label="简介 / 产品说明">
            <el-input v-model="modal.materialDraft.product" />
          </el-form-item>
          <el-form-item :class="styles.wide" label="正文 *">
            <el-input v-model="modal.materialDraft.body" type="textarea" :autosize="{ minRows: 4 }" />
          </el-form-item>
          <el-form-item label="配图">
            <el-upload :auto-upload="false" :show-file-list="false" accept="image/*" :on-change="onMaterialImageChange">
              <el-button>选择配图</el-button>
            </el-upload>
            <span v-if="modal.materialDraft.image"><small>已选择图片，可重新上传替换</small></span>
          </el-form-item>
          <el-form-item label="附件">
            <el-upload :auto-upload="false" :show-file-list="false" multiple :on-change="onFileChange">
              <el-button>选择附件</el-button>
            </el-upload>
            <small>支持PDF、PPT、PPTX、DOCX、TXT，单个附件不超过2MB。</small>
          </el-form-item>
        </div>
        <div v-for="(f, i) in modal.materialDraft.files" :key="i" :class="styles.fileItem">
          <span>▤ {{ f.name }} <small>{{ f.size }}</small></span>
          <el-button text @click="modal.materialDraft.files.splice(i, 1)">移除</el-button>
        </div>
        <div :class="styles.footerActions">
          <el-button @click="closeModal()">取消</el-button>
          <el-button type="primary" @click="saveMaterial()">保存资料</el-button>
        </div>
      </el-form>
    </template>
  </el-dialog>
</template>
<style scoped>
/* 发布/修改会议与全站使用同一浅灰背景，不叠加绿色底。 */
.editor, .heading { background: transparent; }
.editor .panel { background: #fff; }
</style>
