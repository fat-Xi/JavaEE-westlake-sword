<script setup lang="ts">
import { useMutation, useQuery } from "@tanstack/vue-query";
import { ADMIN_QUERY_KEY } from "api/query-key";
import { computed, onMounted } from "vue";
import { useRouter } from "vue-router";
import { EmptyState } from "shared";

import { adminService } from "../../../api";
import { REFRESH_INTERVAL } from "../../../constants/refresh-interval";
import { duration, growth, normalizeAdminData, pendingTotal, ROLES as roles } from "../utils";
import MetricCard from "../components/metric-card/index.vue";
import styles from "./index.module.scss";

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

const approvedMeetings = computed(() => data.value.meetings.filter((m) => m.status === "已通过"));
const pendingAll = computed(() => pendingTotal(data.value));
const signTotal = computed(() => data.value.sessions.reduce((s, c) => s + c.count, 0));

const chartPoints = computed(() => {
  const max = Math.max(...data.value.traffic, 1);
  return data.value.traffic.map((v, i) => ({
    x: 40 + i * 68,
    y: 170 - (v / max) * 130,
    labelY: 155 - (v / max) * 130,
    v,
    day: i === 6 ? "今天" : 6 - i + "天前",
  }));
});
const chartPolyline = computed(() => chartPoints.value.map((p) => `${p.x},${p.y}`).join(" "));

const maxMeetingViews = computed(() => Math.max(...approvedMeetings.value.map((m) => m.views), 1));
const maxUserCount = computed(() => Math.max(data.value.users.length, 1));

function roleCount(r: string): number {
  return data.value.users.filter((u) => u.role === r).length;
}

function go(key: string) {
  if (key === "forum") router.push({ name: "admin-topic" });
}
</script>

<template>
  <div :class="styles.heading">
    <div>
      <span :class="styles.eyebrow">HUIXIANG · MANAGEMENT</span>
      <h1>用数据，看见每一次连接。</h1>
      <p :class="styles.muted">实时业务统计 · 来源于会议、账户、内容、签到和浏览记录。</p>
    </div>
  </div>
  <div :class="styles.metrics">
    <MetricCard label="公开会议" :value="approvedMeetings.length" :detail="'共 ' + data.meetings.length + ' 场会议记录'" />
    <MetricCard label="平台账户" :value="data.users.length" detail="当前未删除账户" />
    <MetricCard label="全站累计浏览" :value="data.siteViews.toLocaleString()" :detail="'从 ' + (data.trackingSince || '本次启用') + ' 开始记录'" />
    <MetricCard label="待处理审批" :value="pendingAll" detail="全部待处理审批合计" />
  </div>

  <div :class="styles.grid">
    <el-card :class="styles.panel" shadow="never">
      <div :class="styles.row">
        <h2>近7天网站浏览趋势</h2>
        <el-tag round>PV</el-tag>
      </div>
      <svg :class="styles.chart" viewBox="0 0 500 220" role="img" aria-label="近7天网站浏览量">
        <polyline :points="chartPolyline" fill="none" stroke="#8a73e3" stroke-width="3" />
        <template v-for="p in chartPoints" :key="p.x">
          <circle :cx="p.x" :cy="p.y" r="4" fill="#8a73e3" />
          <text :x="p.x" :y="p.labelY" text-anchor="middle">{{ p.v }}</text>
          <text :x="p.x" y="200" text-anchor="middle">{{ p.day }}</text>
        </template>
      </svg>
      <small>访问次数，非去重人数；不等于下方会议浏览量之和。</small>
    </el-card>

    <el-card :class="styles.panel" shadow="never">
      <h2>各会议累计浏览量</h2>
      <div v-for="m in approvedMeetings" :key="m.id" :class="styles.barRow">
        <span :class="styles.barLabel" :title="m.title.split(' · ')[0]">{{ m.title.split(" · ")[0] }}</span>
        <el-progress :percentage="(m.views / maxMeetingViews) * 100" :stroke-width="13" :format="() => String(m.views)" />
      </div>
      <small>会议浏览量来自会议详情访问记录。</small>
    </el-card>

    <el-card :class="styles.panel" shadow="never">
      <h2>账户类型分布</h2>
      <div v-for="r in ['参会者', '展商', '工作人员', '管理员']" :key="r" :class="styles.barRow">
        <span :class="styles.barLabel">{{ r }}</span>
        <el-progress :percentage="(roleCount(r) / maxUserCount) * 100" :stroke-width="13" :format="() => `${roleCount(r)} 人`" />
      </div>
    </el-card>

    <el-card :class="styles.panel" shadow="never">
      <h2>现场与内容概览</h2>
      <div :class="styles.metricsTwo">
        <MetricCard label="签到场次" :value="data.sessions.length" />
        <MetricCard label="已核销人次" :value="signTotal" />
        <MetricCard label="公开评论" :value="data.items.filter((i) => i.kind === 'comments' && i.status === '已通过').length" />
        <MetricCard label="公开签名" :value="data.items.filter((i) => i.kind === 'wall' && i.status === '已通过').length" />
      </div>
      <small>核销按场次累计，跨议程不作去重人数。</small>
    </el-card>
  </div>

  <template v-if="data.analytics">
    <el-card :class="styles.panel" shadow="never">
      <h2>访问与参与概览</h2>
      <p :class="styles.muted">
        访问会话及活跃时长从 {{ data.analytics.engagement?.since || "本次启用" }} 开始采集；页面可见且最近60秒有操作才计时，每15秒采样。会话超过30分钟无采样后重新计算，多标签页分别计算。
      </p>
      <div :class="styles.metrics">
        <MetricCard label="今日访问会话" :value="data.analytics.today.visits" :detail="'今日去重账号 ' + data.analytics.today.visitors" />
        <MetricCard label="近期活跃账号" :value="data.analytics.online" detail="最近45秒采样，非精确在线人数" />
        <MetricCard label="平均活跃访问时长" :value="duration(data.analytics.engagement.average)" :detail="'共 ' + data.analytics.engagement.visits + ' 个实测会话'" />
        <MetricCard label="累计活跃时长" :value="duration(data.analytics.engagement.seconds)" detail="不含隐藏及长时间无操作" />
      </div>
    </el-card>

    <el-card :class="styles.panel" shadow="never">
      <h2>完整7天浏览对比</h2>
      <p>统计截至昨日，避免拿今日未完成的数据比较。</p>
      <div :class="styles.metrics">
        <MetricCard label="最近7天PV" :value="data.analytics.pvPeriods.current" :detail="'上一周期 ' + data.analytics.pvPeriods.previous" />
        <MetricCard label="较前7天环比" :value="growth(data.analytics.pvPeriods.current, data.analytics.pvPeriods.previous, data.analytics.pvPeriods.since, 'prev')" detail="相邻两个完整7天" />
        <MetricCard label="去年同期同比" :value="growth(data.analytics.pvPeriods.current, data.analytics.pvPeriods.yearly, data.analytics.pvPeriods.since, 'yearly')" detail="去年对应7个自然日" />
      </div>
    </el-card>

    <div :class="styles.grid">
      <el-card :class="styles.panel" shadow="never">
        <h2>参会报名</h2>
        <div :class="styles.metrics">
          <MetricCard label="申请记录" :value="data.analytics.joins.total" />
          <MetricCard label="已通过" :value="data.analytics.joins.approved" />
          <MetricCard label="待审核" :value="data.analytics.joins.pending" />
          <MetricCard label="已驳回" :value="data.analytics.joins.rejected" />
        </div>
      </el-card>
      <el-card :class="styles.panel" shadow="never">
        <h2>签到与问卷</h2>
        <div :class="styles.metrics">
          <MetricCard label="核销人次" :value="data.analytics.attendance.marks" />
          <MetricCard label="签到去重账号" :value="data.analytics.attendance.people" />
          <MetricCard label="已审核问卷" :value="data.analytics.surveys.questionnaires" />
          <MetricCard label="问卷提交份数" :value="data.analytics.surveys.submissions" />
        </div>
      </el-card>
      <el-card :class="styles.panel" shadow="never">
        <h2>角色访问分布</h2>
        <div v-for="r in data.analytics.roles" :key="r.role" :class="styles.row">
          <strong>{{ roles[r.role] || r.role }}</strong>
          <span>{{ r.visits }} 会话 · {{ r.visitors }} 账号 · 平均{{ duration(r.average) }}</span>
        </div>
        <EmptyState v-if="!data.analytics.roles.length" description="尚无访问采样" />
      </el-card>
      <el-card :class="styles.panel" shadow="never">
        <h2>近7天实测访问</h2>
        <div v-for="r in data.analytics.recentVisits" :key="r.day" :class="styles.row">
          <strong>{{ r.day }}</strong>
          <span>{{ r.visits }} 会话 · {{ r.visitors }} 账号 · 平均{{ duration(r.average) }}</span>
        </div>
        <EmptyState v-if="!data.analytics.recentVisits.length" description="尚无访问采样" />
      </el-card>
    </div>
  </template>

  <el-card v-if="data.analytics?.forum" :class="styles.panel" shadow="never">
    <h2>热点广场</h2>
    <div :class="styles.metrics">
      <MetricCard label="公开帖子" :value="data.analytics.forum.posts" />
      <MetricCard label="发帖账号" :value="data.analytics.forum.authors" />
      <MetricCard label="公开评论" :value="data.analytics.forum.comments" />
      <MetricCard label="点赞" :value="data.analytics.forum.likes" />
      <MetricCard label="待处理举报" :value="data.analytics.forum.pending_reports" />
    </div>
    <el-button @click="go('forum')">进入广场管理</el-button>
  </el-card>
</template>