<script setup>
import { useAdminWorkspace } from "../composables/use-admin-workspace";

const {
  approvedMeetings,
  db,
  raw,
  pendingAll,
  chartPolyline,
  chartPoints,
  maxMeetingViews,
  roleCount,
  maxUserCount,
  signTotal,
  duration,
  growth,
  roles,
  go,
} = useAdminWorkspace();
</script>

<template>
  <div class="heading">
    <div>
      <span class="eyebrow">HUIXIANG · MANAGEMENT</span>
      <h1>用数据，看见每一次连接。</h1>
      <p class="muted">实时业务统计 · 来源于会议、账户、内容、签到和浏览记录。</p>
    </div>
  </div>
  <div class="metrics">
    <div class="metric"><small>公开会议</small><strong>{{ approvedMeetings.length }}</strong><small>共 {{ db.meetings.length }} 场会议记录</small></div>
    <div class="metric"><small>平台账户</small><strong>{{ db.users.length }}</strong><small>当前未删除账户</small></div>
    <div class="metric"><small>全站累计浏览</small><strong>{{ db.siteViews.toLocaleString() }}</strong><small>从 {{ raw.trackingSince || "本次启用" }} 开始记录</small></div>
    <div class="metric"><small>待处理审批</small><strong>{{ pendingAll }}</strong><small>全部待处理审批合计</small></div>
  </div>

  <div class="grid">
    <section class="panel">
      <div class="row">
        <h2>近7天网站浏览趋势</h2>
        <span class="badge">PV</span>
      </div>
      <svg class="chart" viewBox="0 0 500 220" role="img" aria-label="近7天网站浏览量">
        <polyline :points="chartPolyline" fill="none" stroke="#8a73e3" stroke-width="3" />
        <template v-for="p in chartPoints" :key="p.x">
          <circle :cx="p.x" :cy="p.y" r="4" fill="#8a73e3" />
          <text :x="p.x" :y="p.labelY" text-anchor="middle">{{ p.v }}</text>
          <text :x="p.x" y="200" text-anchor="middle">{{ p.day }}</text>
        </template>
      </svg>
      <small>访问次数，非去重人数；不等于下方会议浏览量之和。</small>
    </section>

    <section class="panel">
      <h2>各会议累计浏览量</h2>
      <div v-for="m in approvedMeetings" :key="m.id" class="bar-row">
        <span>{{ m.title.split(" · ")[0] }}</span>
        <div class="track"><div class="fill" :style="{ width: (m.views / maxMeetingViews) * 100 + '%' }"></div></div>
        <strong>{{ m.views }}</strong>
      </div>
      <small>会议浏览量来自会议详情访问记录。</small>
    </section>

    <section class="panel">
      <h2>账户类型分布</h2>
      <div v-for="r in ['参会者', '展商', '工作人员', '管理员']" :key="r" class="bar-row">
        <span>{{ r }}</span>
        <div class="track"><div class="fill" :style="{ width: (roleCount(r) / maxUserCount) * 100 + '%' }"></div></div>
        <strong>{{ roleCount(r) }} 人</strong>
      </div>
    </section>

    <section class="panel">
      <h2>现场与内容概览</h2>
      <div class="metrics" style="grid-template-columns: 1fr 1fr; margin: 15px 0">
        <div class="metric"><small>签到场次</small><strong>{{ db.sessions.length }}</strong></div>
        <div class="metric"><small>已核销人次</small><strong>{{ signTotal }}</strong></div>
        <div class="metric"><small>公开评论</small><strong>{{ db.items.filter((i) => i.kind === "comments" && i.status === "已通过").length }}</strong></div>
        <div class="metric"><small>公开签名</small><strong>{{ db.items.filter((i) => i.kind === "wall" && i.status === "已通过").length }}</strong></div>
      </div>
      <small>核销按场次累计，跨议程不作去重人数。</small>
    </section>
  </div>

  <template v-if="raw.analytics">
    <section class="panel">
      <h2>访问与参与概览</h2>
      <p class="muted">
        访问会话及活跃时长从 {{ raw.analytics.engagement?.since || "本次启用" }} 开始采集；页面可见且最近60秒有操作才计时，每15秒采样。会话超过30分钟无采样后重新计算，多标签页分别计算。
      </p>
      <div class="metrics">
        <div class="metric"><small>今日访问会话</small><strong>{{ raw.analytics.today.visits }}</strong><small>今日去重账号 {{ raw.analytics.today.visitors }}</small></div>
        <div class="metric"><small>近期活跃账号</small><strong>{{ raw.analytics.online }}</strong><small>最近45秒采样，非精确在线人数</small></div>
        <div class="metric"><small>平均活跃访问时长</small><strong>{{ duration(raw.analytics.engagement.average) }}</strong><small>共 {{ raw.analytics.engagement.visits }} 个实测会话</small></div>
        <div class="metric"><small>累计活跃时长</small><strong>{{ duration(raw.analytics.engagement.seconds) }}</strong><small>不含隐藏及长时间无操作</small></div>
      </div>
    </section>

    <section class="panel">
      <h2>完整7天浏览对比</h2>
      <p>统计截至昨日，避免拿今日未完成的数据比较。</p>
      <div class="metrics">
        <div class="metric"><small>最近7天PV</small><strong>{{ raw.analytics.pvPeriods.current }}</strong><small>上一周期 {{ raw.analytics.pvPeriods.previous }}</small></div>
        <div class="metric"><small>较前7天环比</small><strong>{{ growth(raw.analytics.pvPeriods.current, raw.analytics.pvPeriods.previous, raw.analytics.pvPeriods.since, "prev") }}</strong><small>相邻两个完整7天</small></div>
        <div class="metric"><small>去年同期同比</small><strong>{{ growth(raw.analytics.pvPeriods.current, raw.analytics.pvPeriods.yearly, raw.analytics.pvPeriods.since, "yearly") }}</strong><small>去年对应7个自然日</small></div>
      </div>
    </section>

    <div class="grid">
      <section class="panel">
        <h2>参会报名</h2>
        <div class="metrics">
          <div class="metric"><small>申请记录</small><strong>{{ raw.analytics.joins.total }}</strong></div>
          <div class="metric"><small>已通过</small><strong>{{ raw.analytics.joins.approved }}</strong></div>
          <div class="metric"><small>待审核</small><strong>{{ raw.analytics.joins.pending }}</strong></div>
          <div class="metric"><small>已驳回</small><strong>{{ raw.analytics.joins.rejected }}</strong></div>
        </div>
      </section>
      <section class="panel">
        <h2>签到与问卷</h2>
        <div class="metrics">
          <div class="metric"><small>核销人次</small><strong>{{ raw.analytics.attendance.marks }}</strong></div>
          <div class="metric"><small>签到去重账号</small><strong>{{ raw.analytics.attendance.people }}</strong></div>
          <div class="metric"><small>已审核问卷</small><strong>{{ raw.analytics.surveys.questionnaires }}</strong></div>
          <div class="metric"><small>问卷提交份数</small><strong>{{ raw.analytics.surveys.submissions }}</strong></div>
        </div>
      </section>
      <section class="panel">
        <h2>角色访问分布</h2>
        <div v-for="r in raw.analytics.roles" :key="r.role" class="row">
          <strong>{{ roles[r.role] || r.role }}</strong>
          <span>{{ r.visits }} 会话 · {{ r.visitors }} 账号 · 平均{{ duration(r.average) }}</span>
        </div>
        <div v-if="!raw.analytics.roles.length" class="empty">
          <div class="symbol">◇</div>
          <h3>尚无访问采样</h3>
        </div>
      </section>
      <section class="panel">
        <h2>近7天实测访问</h2>
        <div v-for="r in raw.analytics.recentVisits" :key="r.day" class="row">
          <strong>{{ r.day }}</strong>
          <span>{{ r.visits }} 会话 · {{ r.visitors }} 账号 · 平均{{ duration(r.average) }}</span>
        </div>
        <div v-if="!raw.analytics.recentVisits.length" class="empty">
          <div class="symbol">◇</div>
          <h3>尚无访问采样</h3>
        </div>
      </section>
    </div>
  </template>

  <section v-if="raw.analytics?.forum" class="panel">
    <h2>热点广场</h2>
    <div class="metrics">
      <div class="metric"><small>公开帖子</small><strong>{{ raw.analytics.forum.posts }}</strong></div>
      <div class="metric"><small>发帖账号</small><strong>{{ raw.analytics.forum.authors }}</strong></div>
      <div class="metric"><small>公开评论</small><strong>{{ raw.analytics.forum.comments }}</strong></div>
      <div class="metric"><small>点赞</small><strong>{{ raw.analytics.forum.likes }}</strong></div>
      <div class="metric"><small>待处理举报</small><strong>{{ raw.analytics.forum.pending_reports }}</strong></div>
    </div>
    <button @click="go('forum')">进入广场管理</button>
  </section>
</template>