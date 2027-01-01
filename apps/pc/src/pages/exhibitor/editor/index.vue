<script setup lang="ts">
import { locateAndHighlight } from "@/utils/location-highlight";
import { useMutation, useQuery } from "@tanstack/vue-query";
import { MAP_QUERY_KEY } from "api/query-key";
import dayjs from "dayjs";
import { formatTime, formatTimeRange } from "@/utils/datetime";
import { useImageFallback } from "@/composables/use-image-fallback";
import type { UploadFile } from "element-plus";
import { computed, nextTick, reactive, ref } from "vue";
import { useRouter } from "vue-router";

import { exhibitorService, mapService } from "../../../api";
import type { exhibitor as Exhibitor, map as MapModel } from "api/types";
import { useBuildingFloors, useFloorData } from "../../../components/indoor-map/use-floor-data";
import BoothPicker from "./components/booth-picker/index.vue";
import { cloneMeeting, useEditorDraft } from "../composables/use-editor-draft";
import { posterImages } from "../utils";
import { EmptyState } from "shared";
import styles from "./index.module.scss";

const router = useRouter();
const { editor, storeEditorDraft, deleteEditorDraft } = useEditorDraft();
const { usable: coverOf, onError: onCoverError, onLoad: onCoverLoad } = useImageFallback();
const { usable: posterOf, onError: onPosterError, onLoad: onPosterLoad } = useImageFallback();
const { usable: materialOf, onError: onMaterialError, onLoad: onMaterialLoad } = useImageFallback();

const steps = [
  "基础信息",
  "会议详细信息",
  "会议议程",
  "展商资料",
  "确认提交",
];
const meetingTypeOptions = ["数据安全", "人工智能", "云安全", "现场体验", "行业交流", "技术论坛", "成果发布", "其他"];

const step = ref(0);
const editCategory = ref("展商介绍");

/** 可选的已发布场馆；展商只能看到 PUBLISHED，草稿与停用不会出现。 */
const {
  data: venuesData,
  isPending: venuesPending,
  error: venuesError,
  refetch: refetchVenues,
} = useQuery({
  queryKey: [MAP_QUERY_KEY.VENUES, "PUBLISHED"],
  queryFn: () => mapService.Venues({ status: "PUBLISHED" })
});
const venues = computed<MapModel.Venue[]>(() => venuesData.value ?? []);

/** 当前建筑下的已发布楼层：议程要绑定的会议室图元分布在这些楼层里。 */
const buildingIdRef = computed(() => editor.value.buildingId ?? 0);
const { floors: editorFloors } = useBuildingFloors(buildingIdRef);

/** 议程会议室只在当前已选楼层里选，与展位选择保持同一楼层上下文。 */
const floorIdRef = computed(() => editor.value.floorId ?? 0);
const { shapes: editorFloorShapes } = useFloorData(floorIdRef);

const roomOptions = computed(() => {
  const floorName = editorFloors.value.find((item) => item.id === editor.value.floorId)?.name ?? "";
  return editorFloorShapes.value
    .filter((shape) => shape.kind === "ROOM")
    .map((shape) => {
      const name = shape.name.trim() || `会议室 #${shape.id}`;
      return { id: shape.id, label: floorName ? `${floorName} · ${name}` : name };
    });
});

/** 选场馆时同步把展示文本写回 place，两者是「结构化绑定 + 展示文案」的关系。 */
function onVenueChange(id: number | null) {
  const previous = editor.value.venueId;
  editor.value.venueId = id;
  const venue = venues.value.find((v) => v.id === id);
  if (venue) editor.value.place = venue.name;
  /** 换场馆后旧的建筑/楼层/展位全部失效，必须清空，避免残留跨场馆的展位 id。 */
  if (previous !== id) {
    editor.value.buildingId = null;
    editor.value.floorId = null;
    editor.value.booths = [];
  }
}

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
  if (b.width < 64 || b.height < 64) {
    b.close();
    throw Error("图片尺寸过小，请选择不小于 64×64 的图片");
  }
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
    if (existing.length >= 8) throw Error("最多上传8张海报");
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
    : { title: "", starts: editor.value.starts, ends: editor.value.ends, room: "", speaker: "", tags: "", mapShapeId: null };
}

/** 选中会议室时若会场文本为空，用图元名回填，两者保持一致的展示文案。 */
function onTalkRoomChange(id: number | null) {
  modal.talk.mapShapeId = id;
  if (id == null || modal.talk.room.trim()) return;
  const option = roomOptions.value.find((item) => item.id === id);
  if (option) modal.talk.room = option.label.split(" · ").at(-1) ?? option.label;
}
/** 议程时段须落在会议时间内且先后有序：越界日期不可选，保存按钮同步禁用。 */
const talkTimeInvalid = computed(() => {
  const t = modal.talk;
  if (!t.starts || !t.ends || t.ends <= t.starts) return true;
  return t.starts < editor.value.starts || t.ends > editor.value.ends;
});

const talkRoomConflict = computed(() => {
  const t = modal.talk;
  return editor.value.talks.some(
    (x: Exhibitor.MeetingTalk, j: number) =>
      j !== modal.talkIndex && x.room === t.room && x.starts < t.ends && x.ends > t.starts
  );
});

function disabledTalkDate(value: Date) {
  const day = dayjs(value);
  return day.isBefore(dayjs(editor.value.starts).startOf("day")) || day.isAfter(dayjs(editor.value.ends).endOf("day"));
}

function saveTalk() {
  if (talkTimeInvalid.value) return;
  const t = { ...modal.talk };
  const e = editor.value;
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
    ElMessage.success("会议已提交");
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
    ["展商资料", true, [] as string[]],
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
      </aside>
      <section :class="[styles.panel, styles.screenEnter]">
        <div :class="styles.sectionTitle">
          <span :class="styles.eyebrow">STEP 0{{ step + 1 }}</span>
          <h2>{{ steps[step] }}</h2>
        </div>

        <div v-if="step === 0" :class="[styles.formGrid, styles.form]">
          <div :class="styles.upload" id="field-cover">
            <strong>封面图片 *</strong>
            <el-image
              v-if="coverOf(editor.cover)"
              :src="coverOf(editor.cover)"
              fit="cover"
              @error="onCoverError(editor.cover)"
              @load="onCoverLoad($event, editor.cover)"
            />
            <span v-else :class="styles.muted">＋ 选择本地图片</span>
            <el-upload :auto-upload="false" :show-file-list="false" accept="image/png,image/jpeg,image/webp" :on-change="onCoverChange">
              <el-button>选择封面图片</el-button>
            </el-upload>
          </div>
          <div :class="styles.upload" id="field-poster">
            <strong>会议轮播海报 *</strong>
            <el-image
              v-if="posterOf(posterImages(editor)[0])"
              :src="posterOf(posterImages(editor)[0])"
              fit="cover"
              @error="onPosterError(posterImages(editor)[0])"
              @load="onPosterLoad($event, posterImages(editor)[0])"
            />
            <span v-else :class="styles.muted">＋ 选择本地图片</span>
            <el-upload :auto-upload="false" :show-file-list="false" multiple accept="image/png,image/jpeg,image/webp" :on-change="onPosterChange">
              <el-button>选择海报图片</el-button>
            </el-upload>
            <small>1—8 张，每张不超过 5MB。</small>
            <div :class="styles.posterList">
              <div v-for="(p, i) in posterImages(editor)" :key="i">
                <el-image
                  v-if="posterOf(p)"
                  :src="posterOf(p)"
                  fit="cover"
                  @error="onPosterError(p)"
                  @load="onPosterLoad($event, p)"
                />
                <div v-else :class="styles.posterBroken">图片不可用</div>
                <div :class="styles.actions">
                  <el-button :aria-label="'海报' + (Number(i) + 1) + '前移'" :disabled="i === 0" @click="movePoster(i, -1)">←</el-button>
                  <el-button :aria-label="'海报' + (Number(i) + 1) + '后移'" :disabled="i === posterImages(editor).length - 1" @click="movePoster(i, 1)">→</el-button>
                  <el-button @click="removePoster(i)">移除</el-button>
                </div>
              </div>
            </div>
          </div>
          <el-form-item id="field-coverTitle" label="封面标题">
            <el-input v-model="editor.coverTitle" maxlength="120" placeholder="如：安全 · 新视野" />
          </el-form-item>
          <el-form-item label="会议类型">
            <el-select v-model="editor.meetingType" placeholder="选择会议类型" clearable>
              <el-option v-for="t in meetingTypeOptions" :key="t" :value="t" :label="t" />
            </el-select>
          </el-form-item>
          <el-form-item :class="styles.wide" id="field-title" label="会议标题 *">
            <el-input v-model="editor.title" />
          </el-form-item>
          <el-form-item :class="styles.wide" id="field-place" label="会议地点 *">
            <el-input v-model="editor.place" />
          </el-form-item>
          <el-form-item :class="styles.wide" id="field-venue" label="会场场馆">
            <el-select
              :model-value="editor.venueId ?? null"
              :placeholder="venuesError ? '场馆加载失败' : venuesPending ? '正在加载场馆…' : '选择场馆'"
              :loading="venuesPending"
              :disabled="Boolean(venuesError)"
              clearable
              @change="onVenueChange($event as number | null)"
            >
              <el-option v-for="v in venues" :key="v.id" :value="v.id" :label="v.name" />
            </el-select>
            <el-text v-if="venuesError" type="danger">
              场馆列表读取失败，<el-button link type="primary" @click="refetchVenues()">重试</el-button>
            </el-text>
          </el-form-item>
          <BoothPicker
            v-if="editor.venueId"
            :class="styles.wide"
            :venue-id="editor.venueId"
            :building-id="editor.buildingId ?? null"
            :floor-id="editor.floorId ?? null"
            :booths="editor.booths ?? []"
            :starts="editor.starts"
            :ends="editor.ends"
            @update:building-id="editor.buildingId = $event"
            @update:floor-id="editor.floorId = $event"
            @update:booths="editor.booths = $event"
          />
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
              <span :class="styles.time">{{ formatTime(t.starts) }}</span>
              <div>
                <h3>{{ t.title }}</h3>
                <p v-if="t.starts || t.ends">{{ formatTimeRange(t.starts, t.ends) }}</p>
                <p v-if="t.room || t.speaker">{{ [t.room, t.speaker ? `嘉宾：${t.speaker}` : ""].filter(Boolean).join(" · ") }}</p>
                <p v-if="t.tags">{{ t.tags }}</p>
              </div>
              <div :class="styles.actions">
                <el-button @click="openTalkDialog(Number(i))">修改</el-button>
                <el-button type="danger" plain @click="removeTalk(Number(i))">删除</el-button>
              </div>
            </article>
            <EmptyState
              v-if="!editor.talks.length"
              description="还没有安排议程"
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
          <template v-for="(m, i) in editor.materials" :key="i">
            <article v-if="m.type === editCategory" :class="styles.listRow">
              <div>
                <el-tag round>{{ m.type }}</el-tag>
                <h3>{{ m.title }}</h3>
                <p v-if="m.product || m.files.length">{{ [m.product, m.files.length ? m.files.length + " 个附件" : ""].filter(Boolean).join(" · ") }}</p>
              </div>
              <div :class="styles.actions">
                <el-button @click="openMaterialDialog(Number(i))">修改</el-button>
                <el-button type="danger" plain @click="removeMaterial(Number(i))">删除</el-button>
              </div>
            </article>
          </template>
          <EmptyState v-if="!editor.materials.some((m: Exhibitor.MeetingMaterial) => m.type === editCategory)" description="该分类暂无资料" />
        </template>

        <div v-else-if="step === 4" :class="styles.release">
          <div :class="styles.successMark">
            <i-mdi-dots-horizontal v-if="releaseIssue" :class="styles.mark" aria-hidden="true" />
            <i-mdi-check v-else :class="styles.mark" aria-hidden="true" />
          </div>
          <h2>{{ releaseIssue ? '还有信息需要完善' : '准备好让这场相聚发生了吗？' }}</h2>
          <div :class="styles.steps">
            <p v-for="(item, i) in releaseSteps" :key="i">
              <span :class="styles.check">{{ item.ok ? '✓' : '○' }}</span>{{ item.label }}<template v-if="item.label === '会议议程'"> · {{ editor.talks.length }} 个</template>
              <small v-if="item.gap.length" :class="styles.gap">缺 {{ item.gap.join('、') }}</small>
            </p>
          </div>
          <div :class="styles.actions" style="justify-content: center">
            <el-button @click="preview()">查看效果预览</el-button>
            <el-button v-if="releaseIssue" type="primary" @click="validate()">去完善缺失项 →</el-button>
            <el-button v-else type="primary" :loading="isPublishing" @click="publish()">{{ editor.id ? '提交修改并送审' : '发布会议并送审' }} →</el-button>
          </div>
          <p v-if="!releaseIssue && editor.id" :class="styles.muted"><small>审核通过前，参会者仍看到当前已公开的版本。</small></p>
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
          <el-form-item label="会议室">
            <el-select
              :model-value="modal.talk.mapShapeId ?? null"
              placeholder="选择馆内会议室"
              clearable
              :disabled="roomOptions.length === 0"
              @update:model-value="onTalkRoomChange($event as number | null)"
            >
              <el-option v-for="room in roomOptions" :key="room.id" :value="room.id" :label="room.label" />
            </el-select>
          </el-form-item>
          <el-form-item label="开始时间 *">
            <el-date-picker v-model="modal.talk.starts" type="datetime" value-format="YYYY-MM-DDTHH:mm" placeholder="选择开始时间" :disabled-date="disabledTalkDate" />
          </el-form-item>
          <el-form-item label="结束时间 *">
            <el-date-picker v-model="modal.talk.ends" type="datetime" value-format="YYYY-MM-DDTHH:mm" placeholder="选择结束时间" :disabled-date="disabledTalkDate" />
          </el-form-item>
          <el-form-item label="嘉宾 *">
            <el-input v-model="modal.talk.speaker" />
          </el-form-item>
          <el-form-item label="兴趣标签 *">
            <el-input v-model="modal.talk.tags" placeholder="如：数据安全、云安全" />
          </el-form-item>
        </div>
        <div :class="styles.footerActions">
          <small v-if="talkRoomConflict" :class="styles.gap">该会场在这个时段已有议程</small>
          <div :class="styles.actions">
            <el-button @click="closeModal()">取消</el-button>
            <el-button type="primary" :disabled="talkTimeInvalid || talkRoomConflict" @click="saveTalk()">保存议程</el-button>
          </div>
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
            <el-image
              v-if="materialOf(modal.materialDraft.image)"
              :src="materialOf(modal.materialDraft.image)"
              fit="cover"
              :class="styles.materialImage"
              @error="onMaterialError(modal.materialDraft.image)"
              @load="onMaterialLoad($event, modal.materialDraft.image)"
            />
            <div v-else-if="modal.materialDraft.image" :class="styles.materialBroken">图片不可用</div>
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