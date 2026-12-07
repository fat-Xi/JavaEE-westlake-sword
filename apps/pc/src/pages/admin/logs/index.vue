<script setup>
import { useAdminWorkspace } from "../composables/use-admin-workspace";

const {
  logCategory,
  logCategories,
  logActor,
  logActors,
  logDay,
  query,
  logRows,
  logPageRows,
  category,
  fmt,
  logPage,
  logPages,
} = useAdminWorkspace();
</script>

<template>
  <div class="heading">
    <div>
      <span class="eyebrow">HUIXIANG · MANAGEMENT</span>
      <h1>每一次操作，都有迹可循。</h1>
      <p class="muted">按业务分类、操作人和日期筛选，保留原始业务编号与真实操作时间。</p>
    </div>
  </div>
  <section class="panel">
    <div class="toolbar">
      <select v-model="logCategory" @change="logPage = 1" aria-label="日志分类">
        <option v-for="c in logCategories" :key="c" :value="c">{{ c }}</option>
      </select>
      <select v-model="logActor" @change="logPage = 1" aria-label="操作人">
        <option v-for="c in logActors" :key="c" :value="c">{{ c }}</option>
      </select>
      <input v-model="logDay" type="date" aria-label="日志日期" @change="logPage = 1" />
      <input v-model="query" placeholder="搜索动作、对象或账号" aria-label="搜索日志" @change="logPage = 1" />
    </div>
    <p class="muted">匹配 {{ logRows.length }} 条 · 每页20条 · 历史日志缺失的细节不会补造</p>
    <article v-for="r in logPageRows" :key="r.id" class="item">
      <div class="row">
        <strong>{{ r.action }}</strong>
        <span class="badge">{{ category(r) }}</span>
      </div>
      <p>{{ r.actor }} · {{ r.role }} · {{ fmt(r.time) }} · 日志#{{ r.id }}</p>
      <p class="muted">{{ r.target || "无附加业务信息" }}</p>
    </article>
    <div v-if="!logPageRows.length" class="empty">
      <div class="symbol">◇</div>
      <h3>暂无符合条件的日志</h3>
    </div>
    <div class="row">
      <button :disabled="logPage === 1" @click="logPage--">上一页</button>
      <span>{{ logPage }} / {{ logPages }}</span>
      <button :disabled="logPage === logPages" @click="logPage++">下一页</button>
    </div>
  </section>
</template>