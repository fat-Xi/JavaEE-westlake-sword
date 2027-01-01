<script setup lang="ts">
import { useMutation, useQueryClient } from "@tanstack/vue-query";
import { ADMIN_QUERY_KEY } from "api/query-key";
import { formatDateTime, formatTimeRange, formatYear } from "@/utils/datetime";
import { useImageFallback } from "@/composables/use-image-fallback";
import { computed, onMounted, ref, watch } from "vue";
import { EmptyState, ErrorState } from "shared";

import { adminService } from "../../../api";
import { useAdminDesk } from "../use-admin-desk";
import { useApprovalLabels, badgeClass, posterImages } from "../utils";
import type { AdminMeetingView } from "../utils";
import styles from "./index.module.scss";

const queryClient = useQueryClient();
const { data, isError, error, refetch } = useAdminDesk();

const tab = ref("待审核");
const detailId = ref<string | number | null>(null);
const detailTab = ref(0);
const { usable: coverOf, onError: onCoverError, onLoad: onCoverLoad } = useImageFallback();

const { mutate: trackVisit } = useMutation({
  mutationFn: (page: string) => adminService.Visit({ page }),
  onError: () => {},
});
onMounted(() => {
  trackVisit("admin/meetings");
});

const meetingRows = computed(() =>
  data.value.meetings.filter((m) => tab.value === "全部" || m.status === tab.value),
);

const currentMeeting = computed(() => data.value.meetings.find((m) => m.id === detailId.value));

/** 会议亮点：草稿默认带三条空亮点，只渲染真正填了内容的，空白卡片不占版面。 */
const meetingFeatures = computed(() =>
  (currentMeeting.value?.features || []).filter((f) => f.title || f.body),
);

const detailRows = computed<[string, string][]>(() => {
  const m = currentMeeting.value;
  if (!m) return [];
  const rows: [string, string][] = [
    ["会议标题", m.title],
    ["展商", m.owner],
    ["会议类型", m.type],
    ["封面标题", m.coverTitle],
    ["地点", m.place ?? ""],
    ["开始时间", formatDateTime(m.starts, true)],
    ["结束时间", formatDateTime(m.ends, true)],
    ["预计人数", m.capacity ? `${m.capacity} 人` : ""],
  ];
  return rows.filter(([, v]) => String(v).trim() !== "");
});

function openMeetingDetail(id: string | number) {
  detailId.value = id;
  detailTab.value = 0;
}

/** 议程数：已落库会议从 talks 表统计，待审核会议只能取 payload 草稿（此时尚未写入 talks 表）。 */
function talkCount(m: AdminMeetingView) {
  return (m.talks || []).length || data.value.talks.filter((t) => t.event === m.id).length;
}

const { mutateAsync: reviewAsync } = useMutation({
  mutationFn: (vars: { requestId: number; pass: boolean; reason: string }) =>
    adminService.ReviewMeeting(vars.requestId, { pass: vars.pass, reason: vars.reason }),
  onSuccess: async (_: void, vars: { requestId: number; pass: boolean; reason: string }) => {
    await queryClient.invalidateQueries({ queryKey: [ADMIN_QUERY_KEY.DESK] });
    ElMessage.success(vars.pass ? "审核通过" : "已驳回");
  },
  onError: (e: Error) => ElMessage.error(e.message),
});

async function reviewMeeting(id: string | number, pass: boolean, reason = "") {
  const m = data.value.meetings.find((m) => m.id === id);
  if (!m) {
    ElMessage.error("会议申请已不存在");
    return;
  }
  try {
    await reviewAsync({ requestId: Number(m.requestId), pass, reason });
    detailId.value = null;
  } catch {
    // 错误已由 onError 提示
  }
}

async function rejectMeeting(id: string | number) {
  let value: string;
  try {
    value = (
      await ElMessageBox.prompt("请输入驳回原因", "驳回申请", {
        inputType: "textarea",
        inputValidator: (v: string) => {
          if (!v.trim()) return "请填写驳回原因";
          if (v.length > 200) return "最多200字";
          return true;
        },
        confirmButtonText: "确认驳回",
        cancelButtonText: "取消",
      })
    ).value;
  } catch {
    return;
  }
  await reviewMeeting(id, false, value.trim());
}

// 数据刷新后清理失效的会议详情，避免停留在已删除的会议。
watch(data, () => {
  if (detailId.value && !data.value.meetings.some((m) => m.id === detailId.value))
    detailId.value = null;
});
const approvalLabel = useApprovalLabels();
</script>

<template>
  <template v-if="detailId && currentMeeting">
    <el-button link @click="detailId = null">← 返回会议审批</el-button>
    <div :class="styles.heading">
      <div>
        <span :class="styles.eyebrow">HUIXIANG · MANAGEMENT</span>
        <h1>{{ currentMeeting.title }}</h1>
        <p v-if="currentMeeting.owner" :class="styles.muted">{{ currentMeeting.owner }} 提交</p>
      </div>
      <el-tag round :type="badgeClass(currentMeeting.status)">{{ approvalLabel("meeting", currentMeeting.requestId, currentMeeting.status) }}</el-tag>
    </div>
    <section :class="styles.panel">
      <div :class="styles.tabs" style="margin-bottom: 25px">
        <el-segmented
          v-model="detailTab"
          :options="[
            { label: '基础信息', value: 0 },
            { label: '详细信息', value: 1 },
            { label: '会议议程', value: 2 },
            { label: '展商资料', value: 3 },
          ]"
        />
      </div>

      <template v-if="detailTab === 0">
        <el-image
          v-if="coverOf(currentMeeting.cover)"
          :class="styles.detailCover"
          :src="coverOf(currentMeeting.cover)"
          fit="cover"
          @error="onCoverError(currentMeeting.cover)"
          @load="onCoverLoad($event, currentMeeting.cover)"
        />
        <el-descriptions :column="1" :class="styles.infoDesc">
          <el-descriptions-item
            v-for="[k, v] in detailRows"
            :key="k"
            :label="k"
          >{{ v }}</el-descriptions-item>
        </el-descriptions>
        <template v-if="posterImages(currentMeeting).length">
          <h3>轮播海报 · {{ posterImages(currentMeeting).length }} 张</h3>
          <div :class="styles.grid">
            <template v-for="v in posterImages(currentMeeting)" :key="v">
              <el-image
                v-if="coverOf(v)"
                :class="styles.detailPoster"
                :src="coverOf(v)"
                @error="onCoverError(v)"
                @load="onCoverLoad($event, v)"
              />
              <div v-else :class="styles.posterBroken">图片无法显示</div>
            </template>
          </div>
        </template>
        <h3 v-if="currentMeeting.booths?.length">展位占用 · {{ currentMeeting.booths.length }} 个</h3>
        <div v-for="b in currentMeeting.booths" :key="b.shapeId + b.starts" :class="[styles.booth, b.conflicts.length ? styles.conflict : '']">
          <div :class="styles.boothHead">
            <strong>{{ b.name }}</strong>
            <el-tag v-if="b.conflicts.length" round type="warning">时段冲突</el-tag>
            <el-tag v-else round type="success">无冲突</el-tag>
          </div>
          <p v-if="b.starts || b.ends" :class="styles.boothTime">{{ formatTimeRange(b.starts, b.ends) }}</p>
          <p v-for="(c, i) in b.conflicts" :key="i" :class="styles.boothConflict">
            与「{{ c.title }}」{{ formatTimeRange(c.starts, c.ends) }} 重叠
          </p>
        </div>
      </template>

      <template v-else-if="detailTab === 1">
        <h2>会议介绍</h2>
        <p v-if="currentMeeting.body" :class="styles.pre">{{ currentMeeting.body }}</p>
        <div v-if="meetingFeatures.length" :class="styles.grid">
          <el-card v-for="(f, i) in meetingFeatures" :key="i" :class="styles.feature" shadow="never">
            <h3 v-if="f.title">{{ f.title }}</h3>
            <p v-if="f.body">{{ f.body }}</p>
          </el-card>
        </div>
      </template>

      <template v-else-if="detailTab === 2">
        <div v-for="(t, i) in currentMeeting.talks || []" :key="i" :class="styles.agenda">
          <b v-if="t.starts || t.ends">{{ formatTimeRange(t.starts, t.ends) }}</b>
          <div>
            <h3>{{ t.title }}</h3>
            <p v-if="t.room || t.speaker || t.tags">{{ [t.room, t.speaker, t.tags].filter(Boolean).join(" · ") }}</p>
          </div>
        </div>
        <EmptyState v-if="!(currentMeeting.talks || []).length" description="尚未填写议程" />
      </template>

      <template v-else-if="detailTab === 3">
        <article
          v-for="(r, i) in currentMeeting.materials || []"
          :key="i"
          :class="styles.item"
        >
          <el-tag round>{{ r.type }}</el-tag>
          <h3>{{ r.title }}</h3>
          <p v-if="r.product">{{ r.product }}</p>
          <p v-if="r.body" :class="styles.pre">{{ r.body }}</p>
          <el-image
            v-if="coverOf(r.image)"
            :class="styles.detailMaterial"
            :src="coverOf(r.image)"
            fit="contain"
            @error="onCoverError(r.image)"
            @load="onCoverLoad($event, r.image)"
          />
          <div v-else-if="r.image" :class="styles.materialBroken">图片无法显示</div>
          <p v-for="(f, j) in r.files || []" :key="j">
            <a :href="f.data" :download="f.name">↓ {{ f.name }}</a>
          </p>
        </article>
        <EmptyState v-if="!(currentMeeting.materials || []).length" description="暂无展商资料" />
      </template>
    </section>

    <section :class="[styles.panel, styles.row]">
      <div v-if="currentMeeting.reason">
        <strong>审核结论</strong>
        <p>{{ currentMeeting.reason }}</p>
      </div>
      <div v-if="currentMeeting.status === '待审核'" :class="styles.actions">
        <el-button type="danger" plain @click="rejectMeeting(currentMeeting.id)">驳回并说明原因</el-button>
        <el-button type="success" plain @click="reviewMeeting(currentMeeting.id, true)">审核通过并发布</el-button>
      </div>
      <el-tag v-else round :type="badgeClass(currentMeeting.status)">{{ approvalLabel("meeting", currentMeeting.requestId, currentMeeting.status) }}</el-tag>
    </section>
  </template>

  <template v-else-if="isError">
    <ErrorState :error="error" @btn-click="refetch()" />
  </template>

  <template v-else>
    <div :class="styles.heading">
      <div>
        <span :class="styles.eyebrow">HUIXIANG · MANAGEMENT</span>
        <h1>从完整资料，到安心发布。</h1>
      </div>
    </div>
    <div :class="styles.toolbar">
      <div :class="styles.tabs">
        <el-segmented v-model="tab" :options="['待审核', '已通过', '已驳回', '已撤销', '已关闭', '全部']" />
      </div>
    </div>
    <div :class="[styles.grid, styles.enter]">
      <article v-for="m in meetingRows" :key="m.id" :class="styles.card">
        <div :class="styles.cover">
          <small v-if="m.type || m.starts">{{ [m.type, formatYear(m.starts)].filter(Boolean).join(" / ") }}</small>
          <h2>{{ m.coverTitle }}</h2>
        </div>
        <div :class="styles.cardBody">
          <el-tag round :type="badgeClass(m.status)">{{ approvalLabel("meeting", m.requestId, m.status) }}</el-tag>
          <h3>{{ m.title }}</h3>
          <p v-if="m.owner || m.place">{{ [m.owner, m.place].filter(Boolean).join(" · ") }}</p>
          <p v-if="m.starts || m.ends">{{ formatTimeRange(m.starts, m.ends, true) }}</p>
          <div :class="styles.row">
            <small>{{ [m.capacity ? m.capacity + ' 人' : '', talkCount(m) + ' 个议程'].filter(Boolean).join(' · ') }}</small>
            <el-button @click="openMeetingDetail(m.id)">查看全部资料</el-button>
          </div>
        </div>
      </article>
    </div>
    <EmptyState v-if="!meetingRows.length" description="暂无此状态的会议" />
  </template>
</template>