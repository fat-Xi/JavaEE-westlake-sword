<script setup lang="ts">
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { ADMIN_QUERY_KEY } from "api/query-key";
import dayjs from "dayjs";
import { computed, onMounted, ref, watch } from "vue";
import { EmptyState } from "shared";

import { adminService } from "../../../api";
import { REFRESH_INTERVAL } from "../../../constants/refresh-interval";
import { useApprovalLabels, badgeClass, normalizeAdminData, posterImages } from "../utils";
import styles from "./index.module.scss";

const queryClient = useQueryClient();
const { data: deskData } = useQuery({
  queryKey: [ADMIN_QUERY_KEY.DESK],
  queryFn: async () => {
    const [desk, analytics] = await Promise.all([adminService.Desk(), adminService.Analytics()]);
    return { desk, analytics };
  },
  staleTime: REFRESH_INTERVAL,
  refetchInterval: REFRESH_INTERVAL,
});
const data = computed(() => normalizeAdminData(deskData.value));

const tab = ref("待审核");
const detailId = ref<string | number | null>(null);
const detailTab = ref(0);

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
    ["开始时间", m.starts ? dayjs(m.starts).format("YYYY/MM/DD HH:mm:ss") : ""],
    ["结束时间", m.ends ? dayjs(m.ends).format("YYYY/MM/DD HH:mm:ss") : ""],
    ["预计人数", m.capacity ? `${m.capacity} 人` : ""],
  ];
  return rows.filter(([, v]) => String(v).trim() !== "");
});

function openMeetingDetail(id: string | number) {
  detailId.value = id;
  detailTab.value = 0;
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
          v-if="currentMeeting.cover"
          :class="styles.detailCover"
          :src="currentMeeting.cover"
          fit="cover"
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
            <el-image
              v-for="(v, i) in posterImages(currentMeeting)"
              :key="i"
              :class="styles.detailPoster"
              :src="v"
            />
          </div>
        </template>
        <h3 v-if="currentMeeting.booths?.length">展位占用 · {{ currentMeeting.booths.length }} 个</h3>
        <div v-for="b in currentMeeting.booths" :key="b.shapeId + b.starts" :class="[styles.booth, b.conflicts.length ? styles.conflict : '']">
          <div :class="styles.boothHead">
            <strong>{{ b.name }}</strong>
            <el-tag v-if="b.conflicts.length" round type="warning">时段冲突</el-tag>
            <el-tag v-else round type="success">无冲突</el-tag>
          </div>
          <p v-if="b.starts || b.ends" :class="styles.boothTime">{{ [b.starts ? dayjs(b.starts).format("YYYY/MM/DD HH:mm") : "", b.ends ? dayjs(b.ends).format("HH:mm") : ""].filter(Boolean).join(" — ") }}</p>
          <p v-for="(c, i) in b.conflicts" :key="i" :class="styles.boothConflict">
            与「{{ c.title }}」{{ [c.starts ? dayjs(c.starts).format("MM/DD HH:mm") : "", c.ends ? dayjs(c.ends).format("HH:mm") : ""].filter(Boolean).join(" — ") }} 重叠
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
          <b v-if="t.starts || t.ends">{{ [t.starts ? dayjs(t.starts).format("HH:mm") : "", t.ends ? "— " + dayjs(t.ends).format("HH:mm") : ""].filter(Boolean).join(" ") }}</b>
          <div>
            <h3>{{ t.title }}</h3>
            <p v-if="t.room || t.speaker || t.tags">{{ [t.room, t.speaker, t.tags].filter(Boolean).join(" · ") }}</p>
            <small v-if="t.starts || t.ends">{{ [t.starts ? dayjs(t.starts).format("YYYY/MM/DD HH:mm:ss") : "", t.ends ? dayjs(t.ends).format("YYYY/MM/DD HH:mm:ss") : ""].filter(Boolean).join(" — ") }}</small>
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
            v-if="r.image"
            :class="styles.detailMaterial"
            :src="r.image"
            fit="contain"
          />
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

  <template v-else>
    <div :class="styles.heading">
      <div>
        <span :class="styles.eyebrow">HUIXIANG · MANAGEMENT</span>
        <h1>从完整资料，到安心发布。</h1>
      </div>
    </div>
    <div :class="styles.toolbar">
      <div :class="styles.tabs">
        <el-segmented v-model="tab" :options="['待审核', '已通过', '已驳回', '全部']" />
      </div>
    </div>
    <div :class="[styles.grid, styles.enter]">
      <article v-for="m in meetingRows" :key="m.id" :class="styles.card">
        <div :class="styles.cover">
          <small v-if="m.type || m.starts">{{ [m.type, m.starts ? dayjs(m.starts).format("YYYY") : ""].filter(Boolean).join(" / ") }}</small>
          <h2>{{ m.coverTitle }}</h2>
        </div>
        <div :class="styles.cardBody">
          <el-tag round :type="badgeClass(m.status)">{{ approvalLabel("meeting", m.requestId, m.status) }}</el-tag>
          <h3>{{ m.title }}</h3>
          <p v-if="m.owner || m.place">{{ [m.owner, m.place].filter(Boolean).join(" · ") }}</p>
          <p v-if="m.starts || m.ends">{{ [m.starts ? dayjs(m.starts).format("YYYY/MM/DD HH:mm:ss") : "", m.ends ? dayjs(m.ends).format("YYYY/MM/DD HH:mm:ss") : ""].filter(Boolean).join(" — ") }}</p>
          <div :class="styles.row">
            <small>{{ [m.capacity ? m.capacity + ' 人' : '', data.talks.filter((t) => t.event === m.id).length + ' 个议程'].filter(Boolean).join(' · ') }}</small>
            <el-button @click="openMeetingDetail(m.id)">查看全部资料</el-button>
          </div>
        </div>
      </article>
    </div>
    <EmptyState v-if="!meetingRows.length" description="暂无此状态的会议" />
  </template>
</template>
