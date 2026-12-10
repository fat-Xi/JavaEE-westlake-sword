<script setup lang="ts">
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { ADMIN_QUERY_KEY } from "api/query-key";
import dayjs from "dayjs";
import { computed, onMounted, reactive } from "vue";

import { adminService } from "../../../api";
import { REFRESH_INTERVAL } from "../../../constants/refresh-interval";
import { badgeClass, date, normalizeAdminData, stage } from "../utils";
import type { AdminSessionView, AdminTalkView } from "../utils";
import type { admin as Admin } from "api/types";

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
  if (modal.kind === "checkResult") return `签到结果 · ${modal.result?.t.title ?? ""}`;
  return "";
});

function publishCheck(id: string | number) {
  const t = data.value.talks.find((t) => t.id === id);
  if (!t) return;
  if (stage(t) !== "进行中") {
    ElMessage.warning("仅可为进行中的议程发布签到");
    return;
  }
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
function openCheckResult(talkId: number) {
  const s = data.value.sessions.find((s) => s.talk === talkId);
  if (s) checkResult(s.id);
}

const { mutateAsync: reviewAsync } = useMutation({
  mutationFn: (vars: { sourceId: number; pass: boolean; reason: string }) =>
    adminService.ReviewInteraction(vars.sourceId, { pass: vars.pass, reason: vars.reason }),
  onSuccess: async (_: void, vars: { sourceId: number; pass: boolean; reason: string }) => {
    await queryClient.invalidateQueries({ queryKey: [ADMIN_QUERY_KEY.DESK] });
    ElMessage.success(vars.pass ? "审核通过，已发送通知" : "已驳回并通知申请人");
  },
  onError: (e: Error) => ElMessage.error(e.message),
});

async function reviewItem(id: string | number, pass: boolean, reason = ""): Promise<boolean> {
  const item = data.value.items.find((i) => i.id === id);
  if (!item) {
    ElMessage.error("申请已改变，请刷新");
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
      await ElMessageBox.prompt("原因将发送给申请人。", "驳回申请", {
        inputType: "textarea",
        inputPlaceholder: "请输入驳回原因",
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
              <small>{{ data.meetings.find((m) => m.id === t.event)?.title }}</small>
              <br /><strong>{{ t.title }}</strong>
            </td>
            <td>
              {{ dayjs(t.starts).format("YYYY/MM/DD HH:mm:ss") }} — {{ dayjs(t.ends).format("YYYY/MM/DD HH:mm:ss") }}<br /><small>{{ t.room }}</small>
            </td>
            <td><span class="badge" :class="badgeClass(stage(t))">{{ stage(t) }}</span></td>
            <td>
              <button
                v-if="data.sessions.find((s) => s.talk === t.id)"
                @click="openCheckResult(t.id)"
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
      <p>{{ dayjs(r.starts).format("YYYY/MM/DD HH:mm:ss") }} — {{ dayjs(r.ends).format("YYYY/MM/DD HH:mm:ss") }} · {{ r.author }}</p>
      <button class="reject" @click="rejectItem(r.id)">驳回</button>
      <button class="accept" @click="reviewItem(r.id, true)">审核通过并发布</button>
    </div>
    <div v-if="!checkRequests.length" class="empty">
      <div class="symbol">◇</div>
      <h3>暂无待审核签到申请</h3>
    </div>
  </section>

  <el-dialog v-model="modalOpen" :title="modalTitle" width="min(700px, 92vw)">
    <template v-if="modal.kind === 'publishCheck' && modal.talk">
      <h3>{{ modal.talk.title }}</h3>
      <p class="muted">{{ modal.talk.room }} · {{ dayjs(modal.talk.starts).format("YYYY/MM/DD HH:mm:ss") }} — {{ dayjs(modal.talk.ends).format("YYYY/MM/DD HH:mm:ss") }}</p>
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
          <button type="button" @click="modal.kind = ''">取消</button>
          <button class="accept" :disabled="isSavingCheck">确认发布</button>
        </div>
      </form>
    </template>

    <template v-else-if="modal.kind === 'checkResult' && modal.result">
      <p>{{ dayjs(modal.result.s.starts).format("YYYY/MM/DD HH:mm:ss") }} — {{ dayjs(modal.result.s.ends).format("YYYY/MM/DD HH:mm:ss") }}</p>
      <div class="metrics" style="grid-template-columns: 1fr 1fr">
        <div class="metric"><small>实际核销</small><strong>{{ modal.result.rows.length }}</strong></div>
        <div class="metric"><small>已通过报名</small><strong>{{ modal.result.eligible }}</strong></div>
      </div>
      <div class="table-wrap">
        <table>
          <tr><th>参会者</th><th>核销时间</th><th>工作人员</th></tr>
          <tr v-for="(x, i) in modal.result.rows" :key="i">
            <td>{{ x.nick }}</td>
            <td>{{ dayjs(x.checked).format("YYYY/MM/DD HH:mm:ss") }}</td>
            <td>{{ x.staff }}</td>
          </tr>
        </table>
      </div>
    </template>
  </el-dialog>
</template>