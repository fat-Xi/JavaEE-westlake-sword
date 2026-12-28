<script setup lang="ts">
import ForumOperations from "../../ForumOperations.vue";
import { useMutation, useQuery } from "@tanstack/vue-query";
import { ADMIN_QUERY_KEY } from "api/query-key";
import { computed, onMounted, ref } from "vue";
import { useRouter } from "vue-router";

import { adminService, api } from "../../../api";
import { REFRESH_INTERVAL } from "../../../constants/refresh-interval";
import { normalizeAdminData, pendingTotal } from "../utils";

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
const router = useRouter();

const { mutate: trackVisit } = useMutation({
  mutationFn: (page: string) => adminService.Visit({ page }),
  onError: () => {},
});
onMounted(() => {
  trackVisit("admin/stats");
});


type Topic = { id: number; name: string; posts: number; comments: number; likes: number };
type Operations = {
  traffic: {day: string; views: number}[];
  joins: {total: number; approved: number; pending: number; rejected: number};
  attendance: {marks: number; people: number};
  submissions: number;
  topics: Topic[];
  pendingReports: number;
};
const period = ref("30");
const periods: [string, string][] = [["7","近 7 天"],["30","近 30 天"],["6m","近 6 个月"],["12m","近 12 个月"],["all","全部历史"]];
const { data: report, isPending, isError, refetch } = useQuery({
  queryKey: computed(() => ["operations", period.value] as const),
  queryFn: async ({queryKey}) => await api("/admin/operations?period=" + queryKey[1]) as Operations,
  refetchInterval: REFRESH_INTERVAL,
});
const meetings = computed(() => [...data.value.events].sort((a,b) => (b.views ?? 0)-(a.views ?? 0)));
const maxViews = computed(() => Math.max(1, ...meetings.value.map(m => m.views ?? 0)));
const views = computed(() => report.value?.traffic.reduce((n,r) => n+r.views,0) ?? 0);
const points = computed(() => {
  const rows = report.value?.traffic ?? [];
  const max = rows.reduce((n,r) => Math.max(n,r.views),1);
  const start = Date.parse(rows[0]?.day ?? "");
  const span = Math.max(1,Date.parse(rows.at(-1)?.day ?? "") - start);
  return rows.map(r => ({...r,x:rows.length===1?250:45+410*(Date.parse(r.day)-start)/span,y:155-115*r.views/max}));
});
</script>

<template>
  <div class="ops">
    <div class="heading ops-head">
      <div><h1>运营看板</h1><p class="muted">访问、参会与广场互动</p></div>
      <label>统计周期
        <el-select v-model="period" aria-label="统计周期"><el-option v-for="[value,label] in periods" :key="value" :value="value" :label="label" /></el-select>
      </label>
    </div>
    <p v-if="isPending" role="status">正在读取运营数据…</p>
    <p v-else-if="isError" role="alert">运营数据读取失败。 <el-button @click="refetch()">重试</el-button></p>
    <template v-else-if="report">
      <div class="dashboard-metrics">
        <el-card shadow="never" class="dashboard-metric"><small>全站浏览次数</small><strong>{{ views.toLocaleString() }}</strong></el-card>
        <el-card shadow="never" class="dashboard-metric"><small>报名申请</small><strong>{{ report.joins.total }}</strong></el-card>
        <el-card shadow="never" class="dashboard-metric"><small>签到账号</small><strong>{{ report.attendance.people }}</strong><small>周期内按账号去重</small></el-card>
        <el-card shadow="never" class="dashboard-metric"><small>待处理审批</small><strong>{{ pendingTotal(data) }}</strong><small>当前积压 · 不受周期影响</small></el-card>
      </div>

      <div class="ops-grid">
        <el-card shadow="never" class="dashboard-card">
          <h2>全站浏览趋势</h2>
          <p class="muted">按日期展示已记录的访问次数</p>
          <svg v-if="points.length" class="trend" viewBox="0 0 500 200" role="img" aria-label="周期内浏览趋势">
            <path d="M45 155 H455 M45 98 H455 M45 40 H455" stroke="#e7e2f3" />
            <polyline :points="points.map(p => p.x + ',' + p.y).join(' ')" fill="none" stroke="#785bd8" stroke-width="3" />
            <circle v-for="p in points" :key="p.day" :cx="p.x" :cy="p.y" r="4" fill="#785bd8" tabindex="0" :aria-label="p.day + ' · ' + p.views"><title>{{ p.day }} · {{ p.views }} 次</title></circle>
            <text x="45" y="183">{{ points[0]?.day }}</text>
            <text v-if="points.length > 1" x="455" y="183" text-anchor="end">{{ points.at(-1)?.day }}</text>
          </svg>
          <p v-else class="muted">此周期暂无浏览记录</p>
        </el-card>
        <el-card shadow="never" class="dashboard-card">
          <h2>会议累计浏览</h2>
          <div class="meeting-scroll" tabindex="0" aria-label="会议浏览量排行榜">
            <div v-for="m in meetings" :key="m.id" class="ops-bar">
              <span :title="m.title">{{ m.title }}</span>
              <el-progress :aria-label="m.title" :percentage="Math.min(100, 100 * (m.views ?? 0) / (maxViews))" :show-text="false" :stroke-width="8" color="#785bd8" />
              <strong>{{ m.views ?? 0 }}</strong>
            </div>
            <p v-if="!meetings.length" class="muted">暂无会议</p>
          </div>
          <p class="muted">单场会议历史累计 · 不受周期影响</p>
        </el-card>
        <el-card shadow="never" class="dashboard-card">
          <h2>报名审核分布</h2>
          <p class="muted">周期内提交的申请，按当前状态统计</p>
          <div v-for="[label,count] in [['已通过',report.joins.approved],['待审核',report.joins.pending],['已驳回',report.joins.rejected]]" :key="label" class="ops-bar">
            <span>{{label}}</span><el-progress :aria-label="String(label)" :percentage="Math.min(100, 100 * (Number(count)) / (Math.max(1,report.joins.total)))" :show-text="false" :stroke-width="8" color="#785bd8" /><strong>{{count}}</strong>
          </div>
          <el-button @click="router.push({ name: 'admin-joins' })">查看报名审批</el-button>
        </el-card>
        <el-card shadow="never" class="dashboard-card">
          <h2>现场与反馈</h2>
          <div class="dashboard-metrics">
          <el-card shadow="never" class="dashboard-metric"><small>签到核销人次</small><strong>{{report.attendance.marks}}</strong><small>按议程累计</small></el-card>
          <el-card shadow="never" class="dashboard-metric"><small>问卷提交份数</small><strong>{{report.submissions}}</strong></el-card>
          </div>
        </el-card>
      </div>

      <ForumOperations />
    </template>
  </div>
</template>

<style scoped>
.dashboard-card { min-width:0; border-radius:18px; border-color:#e0deed; }
.dashboard-metrics { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%, 155px),1fr)); gap:12px; }
.dashboard-metric { border-radius:14px; background:#f8f6fe; border-color:#ebe5f7; }
.dashboard-metric :deep(.el-card__body) { display:grid; gap:6px; padding:16px; }
.dashboard-metric strong { font-size:28px; line-height:1.15; color:#5943a6; }
.dashboard-metric small { color:#64748b; }
.ops-head label { display:flex; gap:8px; align-items:center; }
.ops-head :deep(.el-select) { width:140px; }
.ops-bar { grid-template-columns:minmax(0, 9em) minmax(36px, 1fr) 3em !important; }
.ops-bar span { overflow-wrap:anywhere; }

.meeting-scroll { max-height: 235px; overflow-y: auto; padding-right: 10px; }
.ops-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:18px; margin-top:18px; }
.ops-grid .panel { margin:0; min-width:0; }
.ops h2 { margin:0 0 8px; }
.ops-head { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:12px; }
.ops select { padding:9px 12px; border:1px solid #d9d0ed; border-radius:10px; background:#faf8ff; color:inherit; }
.meeting-select { display:grid; gap:8px; margin:16px 0; }
.meeting-select select { width:100%; min-width:0; }
.meeting-result { display:grid; align-content:center; gap:6px; min-height:130px; border-radius:15px; padding:18px; background:#f4f0fc; }
.meeting-result strong { color:#6249b4; font-size:clamp(30px,5vw,52px); }
.trend { display:block; width:100%; height:205px; }
.trend text { fill:#64748b; font-size:12px; }
.ops-bar { display:grid; grid-template-columns:minmax(5em,9em) 1fr 3em; align-items:center; gap:10px; margin:14px 0; }
.ops-bar progress { width:100%; height:12px; accent-color:#785bd8; }
.ops-bar strong { text-align:right; }
.forum-ops { margin-top:18px; }
@media(max-width:760px) { .ops-grid { grid-template-columns:1fr; } }
</style>
