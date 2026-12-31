<script setup lang="ts">
import { highlightLocation } from "@/utils/location-highlight";
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { ADMIN_QUERY_KEY } from "api/query-key";
import dayjs from "dayjs";
import { computed, onMounted, reactive, ref } from "vue";
import { EmptyState } from "shared";

import { adminService } from "../../../api";
import { REFRESH_INTERVAL } from "../../../constants/refresh-interval";
import { badgeClass, date, normalizeAdminData, stage } from "../utils";
import type { AdminSessionView, AdminTalkView } from "../utils";
import type { admin as Admin } from "api/types";
import MetricCard from "../components/metric-card/index.vue";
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

const modal = reactive<{
  kind: string;
  talk: AdminTalkView | null;
  starts: string;
  ends: string;
  result: {
    rows: Admin.AttendanceResultsResponse["rows"];
    eligible: number;
    s: AdminSessionView;
    t: AdminTalkView;
  } | null;
}>({ kind: "", talk: null, starts: "", ends: "", result: null });

const { mutate: trackVisit } = useMutation({
  mutationFn: (page: string) => adminService.Visit({ page }),
  onError: () => {},
});
onMounted(() => {
  trackVisit("admin/check");
});

const checkinTalks = computed(() =>
  data.value.talks.filter(
    (t) => data.value.meetings.find((m) => m.id === t.event)?.status === "已通过",
  ),
);

/** 议程所属会议标题；会议行缺失时返回空串，由模板整段隐藏 */
function meetingTitle(event: number): string {
  return data.value.meetings.find((m) => m.id === event)?.title || "";
}

const checkRequests = computed(() =>
  data.value.items.filter((r) => r.kind === "check" && r.status === "待审核"),
);

const modalOpen = computed({
  get: () => modal.kind !== "",
  set: (v: boolean) => {
    if (!v) modal.kind = "";
  },
});

const modalTitle = computed(() => {
  if (modal.kind === "publishCheck") return "发布议程签到";
  if (modal.kind === "checkResult")
    return ["签到结果", modal.result?.t.title].filter(Boolean).join(" · ");
  return "";
});

function publishCheck(id: string | number) {
  const t = data.value.talks.find((t) => t.id === id);
  if (!t) return;
  modal.talk = t;
  modal.starts = date(0);
  modal.ends = t.ends;
  modal.kind = "publishCheck";
}

const { mutate: saveCheckMutation, isPending: isSavingCheck } = useMutation({
  mutationFn: (vars: { talkId: number | string; starts: string; ends: string }) =>
    adminService.PublishAttendance({
      talkId: vars.talkId,
      starts: vars.starts,
      ends: vars.ends,
      enabled: true,
    }),
  onSuccess: async () => {
    modal.kind = "";
    await queryClient.invalidateQueries({ queryKey: [ADMIN_QUERY_KEY.DESK] });
    ElMessage.success("签到场次已发布");
  },
  onError: (e: Error) => ElMessage.error(e.message),
});

function saveCheck() {
  if (!modal.talk) return;
  saveCheckMutation({
    talkId: modal.talk.id,
    starts: modal.starts,
    ends: modal.ends,
  });
}

/** 签到时段必须落在议程起止之内：越界日期直接不可选，时间先后由按钮禁用表达。 */
const checkDateInvalid = computed(() => {
  const t = modal.talk;
  if (!t || !modal.starts || !modal.ends) return true;
  const starts = dayjs(modal.starts);
  const ends = dayjs(modal.ends);
  if (!ends.isAfter(starts)) return true;
  return starts.isBefore(dayjs(t.starts)) || ends.isAfter(dayjs(t.ends));
});

function disabledCheckDate(value: Date) {
  if (!modal.talk) return true;
  const day = dayjs(value);
  return (
    day.isBefore(dayjs(modal.talk.starts).startOf("day")) ||
    day.isAfter(dayjs(modal.talk.ends).endOf("day"))
  );
}

async function checkResult(id: string | number) {
  const s = data.value.sessions.find((s) => s.id === id);
  const t = s ? data.value.talks.find((t) => t.id === s.talk) : undefined;
  if (!s || !t) return;
  try {
    const r = await queryClient.fetchQuery({
      queryKey: [ADMIN_QUERY_KEY.ATTENDANCE_RESULTS, id],
      queryFn: () => adminService.QueryAttendanceResults(Number(id)),
    });
    modal.result = { rows: r.rows, eligible: r.eligible, s, t };
    modal.kind = "checkResult";
  } catch (e) {
    ElMessage.error(e instanceof Error ? e.message : String(e));
  }
}

/** 依据议程 id 定位其签到场次并打开结果弹窗（找不到则忽略） */
const resultAnchor = ref<HTMLElement | null>(null);

function highlightCheckResult() {
  highlightLocation(resultAnchor.value);
}

function openCheckResult(talkId: number) {
  const s = data.value.sessions.find((s) => s.talk === talkId);
  if (s) checkResult(s.id);
}

const { mutateAsync: reviewAsync } = useMutation({
  mutationFn: (vars: { sourceId: number; pass: boolean; reason: string }) =>
    adminService.ReviewInteraction(vars.sourceId, { pass: vars.pass, reason: vars.reason }),
  onSuccess: async (_: void, vars: { sourceId: number; pass: boolean; reason: string }) => {
    await queryClient.invalidateQueries({ queryKey: [ADMIN_QUERY_KEY.DESK] });
    ElMessage.success(vars.pass ? "审核通过" : "已驳回");
  },
  onError: (e: Error) => ElMessage.error(e.message),
});

async function reviewItem(id: string | number, pass: boolean, reason = ""): Promise<boolean> {
  const item = data.value.items.find((i) => i.id === id);
  if (!item) {
    ElMessage.error("申请已不存在");
    return false;
  }
  try {
    await reviewAsync({ sourceId: Number(item.sourceId), pass, reason });
    return true;
  } catch {
    return false;
  }
}

async function rejectItem(id: string | number): Promise<boolean> {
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
    return false;
  }
  return await reviewItem(id, false, value.trim());
}
</script>

<template>
  <div :class="styles.heading">
    <div>
      <span :class="styles.eyebrow">HUIXIANG · MANAGEMENT</span>
      <h1>签到有序，现场从容。</h1>
    </div>
  </div>
  <section :class="styles.panel">
    <h2>会议议程</h2>
    <div :class="styles.tableWrap">
      <el-table :class="styles.table" :data="checkinTalks">
        <!-- @vue-generic {AdminTalkView} -->
        <el-table-column label="会议 / 议程">
          <template #default="{ row }">
            <small v-if="meetingTitle(row.event)">{{ meetingTitle(row.event) }}</small>
            <br v-if="meetingTitle(row.event)" /><strong>{{ row.title }}</strong>
          </template>
        </el-table-column>
        <!-- @vue-generic {AdminTalkView} -->
        <el-table-column label="时间 / 会场">
          <template #default="{ row }">
            <span v-if="row.starts || row.ends">{{ [row.starts ? dayjs(row.starts).format("YYYY/MM/DD HH:mm:ss") : "", row.ends ? dayjs(row.ends).format("YYYY/MM/DD HH:mm:ss") : ""].filter(Boolean).join(" — ") }}</span><br v-if="row.room && (row.starts || row.ends)" /><small v-if="row.room">{{ row.room }}</small>
          </template>
        </el-table-column>
        <!-- @vue-generic {AdminTalkView} -->
        <el-table-column label="进行情况">
          <template #default="{ row }">
            <el-tag round :type="badgeClass(stage(row))">{{ stage(row) }}</el-tag>
          </template>
        </el-table-column>
        <!-- @vue-generic {AdminTalkView} -->
        <el-table-column label="签到服务">
          <template #default="{ row }">
            <el-button
              v-if="data.sessions.find((s) => s.talk === row.id)"
              @click="openCheckResult(row.id)"
            >
              查看签到结果
            </el-button>
            <el-button
              v-else
              type="primary"
              :disabled="stage(row) !== '进行中'"
              @click="publishCheck(row.id)"
            >
              {{ stage(row) === "进行中" ? "发布签到" : stage(row) === "未开始" ? "议程尚未开始" : "议程已结束" }}
            </el-button>
          </template>
        </el-table-column>
      </el-table>
    </div>
  </section>
  <section :class="styles.panel">
    <h2>展商签到申请</h2>
    <div v-for="r in checkRequests" :key="r.id" :class="styles.item">
      <h3>{{ r.body }}</h3>
      <p v-if="r.starts || r.ends || r.author">{{ [[r.starts ? dayjs(r.starts).format("YYYY/MM/DD HH:mm:ss") : "", r.ends ? dayjs(r.ends).format("YYYY/MM/DD HH:mm:ss") : ""].filter(Boolean).join(" — "), r.author].filter(Boolean).join(" · ") }}</p>
      <el-button type="danger" plain @click="rejectItem(r.id)">驳回</el-button>
      <el-button type="success" plain @click="reviewItem(r.id, true)">审核通过并发布</el-button>
    </div>
    <EmptyState v-if="!checkRequests.length" description="暂无待审核签到申请" />
  </section>

  <el-dialog v-model="modalOpen" :title="modalTitle" width="min(700px, 92vw)" @opened="highlightCheckResult">
    <template v-if="modal.kind === 'publishCheck' && modal.talk">
      <h3>{{ modal.talk.title }}</h3>
      <p v-if="modal.talk.room || modal.talk.starts || modal.talk.ends" :class="styles.muted">{{ [modal.talk.room, [modal.talk.starts ? dayjs(modal.talk.starts).format("YYYY/MM/DD HH:mm:ss") : "", modal.talk.ends ? dayjs(modal.talk.ends).format("YYYY/MM/DD HH:mm:ss") : ""].filter(Boolean).join(" — ")].filter(Boolean).join(" · ") }}</p>
      <el-form :class="styles.form" label-position="top" @submit.prevent>
        <div :class="styles.formGrid">
          <el-form-item label="开始时间" required>
            <el-date-picker
              v-model="modal.starts"
              type="datetime"
              value-format="YYYY-MM-DDTHH:mm"
              placeholder="选择开始时间"
              :disabled-date="disabledCheckDate"
            />
          </el-form-item>
          <el-form-item label="结束时间" required>
            <el-date-picker
              v-model="modal.ends"
              type="datetime"
              value-format="YYYY-MM-DDTHH:mm"
              placeholder="选择结束时间"
              :disabled-date="disabledCheckDate"
            />
          </el-form-item>
        </div>
        <div :class="styles.formActions">
          <el-button @click="modal.kind = ''">取消</el-button>
          <el-button type="success" plain :disabled="isSavingCheck || checkDateInvalid" @click="saveCheck">确认发布</el-button>
        </div>
      </el-form>
    </template>

    <template v-else-if="modal.kind === 'checkResult' && modal.result">
      <h3 ref="resultAnchor">{{ modal.result.t.title }}</h3>
      <p v-if="modal.result.s.starts || modal.result.s.ends">{{ [modal.result.s.starts ? dayjs(modal.result.s.starts).format("YYYY/MM/DD HH:mm:ss") : "", modal.result.s.ends ? dayjs(modal.result.s.ends).format("YYYY/MM/DD HH:mm:ss") : ""].filter(Boolean).join(" — ") }}</p>
      <div :class="styles.metrics" style="grid-template-columns: 1fr 1fr">
        <MetricCard label="实际核销" :value="modal.result.rows.length" />
        <MetricCard label="已通过报名" :value="modal.result.eligible" />
      </div>
      <div :class="styles.tableWrap">
        <el-table :class="styles.table" :data="modal.result.rows">
          <el-table-column label="参会者" prop="nick" />
          <!-- @vue-generic {Admin.AttendanceResultsResponse["rows"][number]} -->
          <el-table-column label="核销时间">
            <template #default="{ row }"><span v-if="row.checked">{{ dayjs(row.checked).format("YYYY/MM/DD HH:mm:ss") }}</span></template>
          </el-table-column>
          <el-table-column label="工作人员" prop="staff" />
        </el-table>
      </div>
    </template>
  </el-dialog>
</template>