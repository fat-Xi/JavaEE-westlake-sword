<script setup>
import { useAdminWorkspace } from "../composables/use-admin-workspace";

const {
  checkinTalks,
  db,
  fmt,
  badgeClass,
  stage,
  checkResult,
  publishCheck,
  checkRequests,
  reject,
  review,
} = useAdminWorkspace();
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
              <small>{{ db.meetings.find((m) => m.id === t.event).title }}</small>
              <br /><strong>{{ t.title }}</strong>
            </td>
            <td>
              {{ fmt(t.starts) }} — {{ fmt(t.ends) }}<br /><small>{{ t.room }}</small>
            </td>
            <td><span class="badge" :class="badgeClass(stage(t))">{{ stage(t) }}</span></td>
            <td>
              <button
                v-if="db.sessions.find((s) => s.talk === t.id)"
                @click="checkResult(db.sessions.find((s) => s.talk === t.id).id)"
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
      <p>{{ fmt(r.starts) }} — {{ fmt(r.ends) }} · {{ r.author }}</p>
      <button class="reject" @click="reject('check', r.id)">驳回</button>
      <button class="accept" @click="review('check', r.id, true)">审核通过并发布</button>
    </div>
    <div v-if="!checkRequests.length" class="empty">
      <div class="symbol">◇</div>
      <h3>暂无待审核签到申请</h3>
    </div>
  </section>
</template>