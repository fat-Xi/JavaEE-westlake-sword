<script setup>
import { useAdminWorkspace } from "../composables/use-admin-workspace";

const {
  reportRows,
  badgeClass,
  reportLabels,
  fmt,
  keepReportedComment,
  removePublishedComment,
  tab,
} = useAdminWorkspace();
</script>

<template>
  <div class="heading">
    <div>
      <span class="eyebrow">HUIXIANG · MANAGEMENT</span>
      <h1>评论举报</h1>
      <p class="muted">审核收到的举报，决定保留或删除评论。</p>
    </div>
  </div>
  <section class="panel">
    <div class="tabs">
      <button
        v-for="s in ['待审核', '已处理', '全部']"
        :key="s"
        :class="{ active: tab === s }"
        @click="tab = s"
      >
        {{ s }}
      </button>
    </div>
    <article v-for="report in reportRows" :key="report.id" class="item">
      <div class="row">
        <strong>{{ report.event_title }}</strong>
        <span class="badge" :class="badgeClass(reportLabels[report.status])">{{ reportLabels[report.status] }}</span>
      </div>
      <p class="muted">
        评论作者 {{ report.author }} · 举报人 {{ report.reporter }} · {{ fmt(report.created) }}
      </p>
      <h3>{{ report.body }}</h3>
      <p class="note">举报理由：{{ report.reason }}</p>
      <p v-if="report.resolution" class="notice">删除理由：{{ report.resolution }}</p>
      <div v-if="report.status === 'PENDING'" class="form-actions">
        <button @click="keepReportedComment(report.id)">保留评论</button>
        <button class="reject" @click="removePublishedComment(Number(report.post_id), report.id)">删除评论</button>
      </div>
      <p v-else class="muted">处理时间 {{ fmt(report.reviewed_at) }}</p>
    </article>
    <p v-if="!reportRows.length" class="muted">暂无对应的举报记录。</p>
  </section>
</template>