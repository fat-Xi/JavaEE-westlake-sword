<script setup lang="ts">
import { computed, ref } from "vue";
import { useQuery } from "@tanstack/vue-query";
import { api } from "../api";
import { REFRESH_INTERVAL } from "../constants/refresh-interval";
type Topic = { id: number; name: string; posts: number; comments: number; likes: number };
type Operations = {
  traffic: {day: string; views: number}[];
  joins: {total: number; approved: number; pending: number; rejected: number};
  attendance: {marks: number; people: number};
  submissions: number;
  topics: Topic[];
  forum: { authors: number; saves: number };
  pendingReports: number;
};
const period = ref("30");
const periods: [string, string][] = [["7","近 7 天"],["30","近 30 天"],["6m","近 6 个月"],["12m","近 12 个月"],["all","全部历史"]];
const { data: report, isPending, isError, refetch } = useQuery({
  queryKey: computed(() => ["operations", period.value] as const),
  queryFn: async ({queryKey}) => await api("/admin/operations?period=" + queryKey[1]) as Operations,
  refetchInterval: REFRESH_INTERVAL,
});

const metric = ref<"posts" | "comments" | "likes">("posts");
const topics = computed(() => [...(report.value?.topics ?? [])].sort((a,b) => b[metric.value]-a[metric.value]));
const topicMax = computed(() => Math.max(1,...topics.value.map(t => t[metric.value])));

</script>
<template>      <el-card shadow="never" class="dashboard-card forum-ops">
        <div class="ops-head"><h2>广场运营</h2><label>广场统计周期 <el-select v-model="period" aria-label="统计周期"><el-option v-for="[value,label] in periods" :key="value" :value="value" :label="label" /></el-select></label></div>
        <p v-if="isPending">正在读取广场数据…</p><p v-else-if="isError">读取失败 <el-button @click="refetch()">重试</el-button></p><template v-else-if="report"><div class="dashboard-metrics">
          <el-card shadow="never" v-for="[key,label] in ([['posts','新增公开帖'],['comments','新增公开评论'],['likes','周期内产生的有效点赞']] as const)" :key="key" class="dashboard-metric">
            <small>{{label}}</small><strong>{{topics.reduce((sum,t) => sum+t[key],0)}}</strong>
          </el-card>
          <el-card shadow="never" class="dashboard-metric">
            <small>发帖账号</small>
            <strong>{{ report.forum?.authors ?? "—" }}</strong>
            <small>周期内按账号去重</small>
          </el-card>
          <el-card shadow="never" class="dashboard-metric">
            <small>周期内产生的有效收藏</small>
            <strong>{{ report.forum?.saves ?? "—" }}</strong>
          </el-card>
          <el-card shadow="never" class="dashboard-metric"><small>待处理举报</small><strong>{{report.pendingReports}}</strong><small>当前积压</small></el-card>
        </div>
        <div class="ops-head topic-heading"><h3>话题表现</h3><label>图表指标
          <el-select v-model="metric" aria-label="图表指标"><el-option value="posts" label="公开发帖" /><el-option value="comments" label="公开评论" /><el-option value="likes" label="有效点赞" /></el-select>
        </label></div>
        <div v-for="t in topics" :key="t.id" class="ops-bar">
          <span>{{t.name}}</span><el-progress :aria-label="t.name" :percentage="Math.min(100, 100 * (t[metric]) / (topicMax))" :show-text="false" :stroke-width="8" color="#785bd8" /><strong>{{t[metric]}}</strong>
        </div>
        <p v-if="!topics.some(t => t[metric])" class="muted">此周期该指标暂无记录。</p>
      </template></el-card></template>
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

.ops-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:18px; margin-top:18px; }
.ops-grid .panel { margin:0; min-width:0; }
.ops h2 { margin:0 0 8px; }
.ops-head { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:12px; }
.forum-ops select { padding:9px 12px; border:1px solid #d9d0ed; border-radius:10px; background:#faf8ff; color:inherit; }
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
.topic-heading { margin-top:20px; }
</style>
