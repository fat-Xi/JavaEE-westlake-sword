<script setup>
import { useAdminWorkspace } from "../composables/use-admin-workspace";

const {
  db,
  pending,
  roleCount,
  accountRows,
  tab,
  roleFilter,
  query,
  badgeClass,
  userDetail,
  review,
  reject,
  removeUser,
  user,
} = useAdminWorkspace();
</script>

<template>
  <div class="heading">
    <div>
      <span class="eyebrow">HUIXIANG · MANAGEMENT</span>
      <h1>让每个身份，都清晰可信。</h1>
      <p class="muted">审核注册资料，查看账户类型，管理平台访问。</p>
    </div>
  </div>
  <div class="metrics">
    <div class="metric"><small>平台账户</small><strong>{{ db.users.length }}</strong></div>
    <div class="metric"><small>待审核</small><strong>{{ pending("accounts") }}</strong></div>
    <div class="metric"><small>展商</small><strong>{{ roleCount("展商") }}</strong></div>
    <div class="metric"><small>参会者</small><strong>{{ roleCount("参会者") }}</strong></div>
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
      <div class="actions">
        <select v-model="roleFilter" aria-label="账户类型">
          <option v-for="r in ['全部', '管理员', '展商', '参会者', '工作人员']" :key="r" :value="r">
            {{ r }}
          </option>
        </select>
        <input v-model="query" placeholder="搜索账号或网名" aria-label="搜索账号" />
      </div>
    </div>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>账号 / 网名</th>
            <th>账户类型</th>
            <th>审核状态</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="u in accountRows" :key="u.id">
            <td><strong>{{ u.nick }}</strong><br /><small>{{ u.name }}</small></td>
            <td>{{ u.role }}</td>
            <td><span class="badge" :class="badgeClass(u.status)">{{ u.status }}</span></td>
            <td>
              <div class="actions">
                <button @click="userDetail(u.id)">查看资料</button>
                <template v-if="u.status === '待审核'">
                  <button class="accept" @click="review('accounts', u.id, true)">通过</button>
                  <button class="reject" @click="reject('accounts', u.id)">驳回</button>
                </template>
                <button
                  class="link"
                  :disabled="u.id === user?.id || u.role === '管理员'"
                  @click="removeUser(u.id)"
                >
                  删除账户
                </button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
      <div v-if="!accountRows.length" class="empty">
        <div class="symbol">◇</div>
        <h3>没有匹配的账户</h3>
        <p>新的申请将在对应会议下展示。</p>
      </div>
    </div>
  </section>
</template>