<script setup>
import { onBeforeUnmount, onMounted, watch } from "vue";
import { useRoute } from "vue-router";

import { useAdminWorkspace } from "../../pages/admin/composables/use-admin-workspace";
import "../../pages/admin/base.css";

const w = useAdminWorkspace();
const route = useRoute();

const {
  modules,
  page,
  pending,
  go,
  signOut,
  modal,
  modalOpen,
  modalTitle,
  fmt,
  saveCheck,
  closeModal,
  init,
  startPolling,
  stopPolling,
  applyPage,
} = w;

onMounted(() => {
  init();
  startPolling();
});
onBeforeUnmount(stopPolling);

watch(
  () => route.name,
  (name) => {
    const key = String(name || "").replace(/^admin-/, "");
    if (key && modules.some((m) => m[0] === key) && page !== key) {
      applyPage(key);
    }
  },
  { immediate: true },
);
</script>

<template>
  <div class="admin">
    <header>
      <a class="brand" href="#" @click.prevent="go('accounts')">
        <img src="/logo.png" alt="会享" />会享 <small>管理工作台</small>
      </a>
      <button class="logout" @click="signOut">退出</button>
    </header>

    <nav class="nav">
      <button
        v-for="[k, n] in modules"
        :key="k"
        :class="{ active: page === k }"
        @click="go(k)"
      >
        {{ n }}
        <span v-if="pending(k)" class="count">
          {{ pending(k) > 99 ? "99+" : pending(k) }}
        </span>
      </button>
    </nav>

    <main>
      <router-view />
    </main>

    <el-dialog v-model="modalOpen" :title="modalTitle" width="min(700px, 92vw)">
      <template v-if="modal.kind === 'user' && modal.user">
        <div
          v-for="[k, v] in [
            ['网名', modal.user.nick],
            ['账号', modal.user.name],
            ['真实姓名', modal.user.real],
            ['类型', modal.user.role],
            ['邮箱', modal.user.email],
            ['电话', modal.user.phone],
            ['审核状态', modal.user.status],
            ['审核备注', modal.user.reason || '无'],
          ]"
          :key="k"
          class="info"
        >
          <span>{{ k }}</span><strong>{{ v }}</strong>
        </div>
      </template>

      <template v-else-if="modal.kind === 'publishCheck' && modal.talk">
        <h3>{{ modal.talk.title }}</h3>
        <p class="muted">{{ modal.talk.room }} · {{ fmt(modal.talk.starts) }} — {{ fmt(modal.talk.ends) }}</p>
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
            <button type="button" @click="closeModal">取消</button>
            <button class="accept">确认发布</button>
          </div>
        </form>
      </template>

      <template v-else-if="modal.kind === 'checkResult' && modal.result">
        <p>{{ fmt(modal.result.s.starts) }} — {{ fmt(modal.result.s.ends) }}</p>
        <div class="metrics" style="grid-template-columns: 1fr 1fr">
          <div class="metric"><small>实际核销</small><strong>{{ modal.result.rows.length }}</strong></div>
          <div class="metric"><small>已通过报名</small><strong>{{ modal.result.eligible }}</strong></div>
        </div>
        <div class="table-wrap">
          <table>
            <tr><th>参会者</th><th>核销时间</th><th>工作人员</th></tr>
            <tr v-for="(x, i) in modal.result.rows" :key="i">
              <td>{{ x.nick }}</td>
              <td>{{ fmt(x.checked) }}</td>
              <td>{{ x.staff }}</td>
            </tr>
          </table>
        </div>
      </template>
    </el-dialog>
  </div>
</template>