<script setup>
import { useAdminWorkspace } from "../composables/use-admin-workspace";

const {
  joinRows,
  badgeClass,
  state,
  raw,
  fmt,
  joinReview,
  tab,
} = useAdminWorkspace();
</script>

<template>
  <div class="heading">
    <div>
      <span class="eyebrow">HUIXIANG · MANAGEMENT</span>
      <h1>参会报名，有序处理。</h1>
      <p class="muted">审核用户的参会申请，通过或驳回后会发送消息通知。</p>
    </div>
  </div>
  <section class="panel">
    <div class="toolbar">
      <div class="tabs">
        <button
          v-for="s in ['待审核', '已通过', '已驳回', '全部']"
          :key="s"
          :class="{ active: tab === s }"
          @click="tab = s"
        >
          {{ s }}
        </button>
      </div>
    </div>
    <article v-for="j in joinRows" :key="j.id" class="item row">
      <div>
        <strong>{{ j.name }}</strong>
        <span class="badge" :class="badgeClass(state(j.status))">{{ state(j.status) }}</span>
        <p>{{ raw.events.find((e) => e.id === j.event_id)?.title || "会议已移除" }}</p>
        <small>申请时间：{{ fmt(j.created) }}</small>
        <p v-if="j.reason" class="notice">{{ j.reason }}</p>
      </div>
      <div v-if="j.status === 'PENDING'" class="actions">
        <button class="reject" @click="joinReview(j.id, false)">驳回报名</button>
        <button class="accept" @click="joinReview(j.id, true)">通过报名</button>
      </div>
    </article>
    <div v-if="!joinRows.length" class="empty">
      <div class="symbol">◇</div>
      <h3>暂无符合条件的报名申请</h3>
    </div>
  </section>
</template>