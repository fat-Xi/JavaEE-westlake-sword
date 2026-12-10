<script setup lang="ts">
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { ADMIN_QUERY_KEY } from "api/query-key";
import { computed, onMounted, reactive, ref } from "vue";

import { adminService } from "../../../api";
import { REFRESH_INTERVAL } from "../../../constants/refresh-interval";
import { useSession } from "../../../composables/use-session";
import { badgeClass, normalizeAdminData } from "../utils";
import type { AdminUserView } from "../utils";

const queryClient = useQueryClient();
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
const { user } = useSession();

const tab = ref("待审核");
const roleFilter = ref("全部");
const query = ref("");

const userModal = reactive<{ open: boolean; user: AdminUserView | null }>({ open: false, user: null });

const { mutate: trackVisit } = useMutation({
  mutationFn: (page: string) => adminService.Visit({ page }),
  onError: () => {},
});
onMounted(() => {
  trackVisit("admin/accounts");
});

const { mutateAsync: reviewAsync } = useMutation({
  mutationFn: (vars: { id: number; pass: boolean; reason: string }) =>
    adminService.ReviewAccount(vars.id, { pass: vars.pass, reason: vars.reason }),
  onSuccess: async (_: void, vars: { id: number; pass: boolean; reason: string }) => {
    await queryClient.invalidateQueries({ queryKey: [ADMIN_QUERY_KEY.DESK] });
    ElMessage.success(vars.pass ? "审核通过，已发送通知" : "已驳回并通知申请人");
  },
  onError: (e: Error) => ElMessage.error(e.message),
});

async function reviewAccount(id: string | number, pass: boolean, reason = "") {
  try {
    await reviewAsync({ id: Number(id), pass, reason });
  } catch {
    // 错误已由 onError 提示
  }
}

async function rejectAccount(id: string | number) {
  let value: string;
  try {
    value = (
      await ElMessageBox.prompt("原因将发送给申请人。", "驳回申请", {
        inputType: "textarea",
        inputPlaceholder: "请输入驳回原因",
        inputValidator: (v: string) => {
          if (!v.trim()) return "请填写驳回原因";
          if (v.length > 200) return "最多200字";
          return true;
        },
        confirmButtonText: "确认驳回",
        cancelButtonText: "取消",
      })
    ).value;
  } catch {
    return;
  }
  await reviewAccount(id, false, value.trim());
}

const { mutate: removeUserMutation } = useMutation({
  mutationFn: (vars: { id: number; name: string }) =>
    adminService.DeleteUser(vars.id, { name: vars.name }),
  onSuccess: async () => {
    await queryClient.invalidateQueries({ queryKey: [ADMIN_QUERY_KEY.DESK] });
    ElMessage.success("账户已删除，历史业务记录保留");
  },
  onError: (e: Error) => ElMessage.error(e.message),
});

function removeUser(id: string | number) {
  const u = data.value.users.find((u) => u.id === id);
  if (!u || id === user.value?.id || u.role === "管理员") return;
  ElMessageBox.prompt(
    `撤销 ${u.nick} 的访问资格，保留历史业务数据。输入账号 ${u.name} 确认。`,
    "删除账户",
    {
      inputPlaceholder: "请输入账号确认",
      inputValidator: (v: string) => v === u.name || "输入的账号不一致",
      confirmButtonText: "确认删除",
      cancelButtonText: "取消",
    },
  )
    .then(({ value }) => removeUserMutation({ id: Number(u.id), name: value }))
    .catch(() => {});
}

function pendingAccounts(): number {
  return data.value.users.filter((u) => u.status === "待审核").length;
}

function roleCount(role: string): number {
  return data.value.users.filter((u) => u.role === role).length;
}

const accountRows = computed(() =>
  data.value.users.filter(
    (u) =>
      (tab.value === "全部" || u.status === tab.value) &&
      (roleFilter.value === "全部" || u.role === roleFilter.value) &&
      `${u.name}${u.nick}`.includes(query.value),
  ),
);

function userDetail(id: string | number) {
  userModal.user = data.value.users.find((u) => u.id === id) ?? null;
  userModal.open = true;
}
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
    <div class="metric"><small>平台账户</small><strong>{{ data.users.length }}</strong></div>
    <div class="metric"><small>待审核</small><strong>{{ pendingAccounts() }}</strong></div>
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
                  <button class="accept" @click="reviewAccount(u.id, true)">通过</button>
                  <button class="reject" @click="rejectAccount(u.id)">驳回</button>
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

  <el-dialog v-model="userModal.open" title="注册资料" width="min(700px, 92vw)">
    <div
      v-for="[k, v] in [
        ['网名', userModal.user?.nick],
        ['账号', userModal.user?.name],
        ['真实姓名', userModal.user?.real],
        ['类型', userModal.user?.role],
        ['邮箱', userModal.user?.email],
        ['电话', userModal.user?.phone],
        ['审核状态', userModal.user?.status],
        ['审核备注', userModal.user?.reason || '无'],
      ]"
      :key="k"
      class="info"
    >
      <span>{{ k }}</span><strong>{{ v }}</strong>
    </div>
  </el-dialog>
</template>