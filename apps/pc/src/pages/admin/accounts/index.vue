<script setup lang="ts">
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { ADMIN_QUERY_KEY } from "api/query-key";
import { computed, onMounted, reactive, ref } from "vue";
import { EmptyState } from "shared";

import { adminService } from "../../../api";
import { REFRESH_INTERVAL } from "../../../constants/refresh-interval";
import { useSession } from "../../../composables/use-session";
import { useApprovalLabels, badgeClass, normalizeAdminData } from "../utils";
import type { AdminUserView } from "../utils";
import MetricCard from "../components/metric-card/index.vue";
import styles from "./index.module.scss";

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
const approvalLabel = useApprovalLabels();
</script>

<template>
  <div :class="styles.heading">
    <div>
      <span :class="styles.eyebrow">HUIXIANG · MANAGEMENT</span>
      <h1>让每个身份，都清晰可信。</h1>
      <p :class="styles.muted">审核注册资料，查看账户类型，管理平台访问。</p>
    </div>
  </div>
  <div :class="styles.metrics">
    <MetricCard label="平台账户" :value="data.users.length" />
    <MetricCard label="待审核" :value="pendingAccounts()" />
    <MetricCard label="展商" :value="roleCount('展商')" />
    <MetricCard label="参会者" :value="roleCount('参会者')" />
  </div>
  <section :class="styles.panel">
    <div :class="styles.toolbar">
      <div :class="styles.tabs">
        <el-segmented v-model="tab" :options="['待审核', '已通过', '已驳回', '全部']" />
      </div>
      <div :class="[styles.actions, styles.filters]">
        <el-select v-model="roleFilter" aria-label="账户类型">
          <el-option v-for="r in ['全部', '管理员', '展商', '参会者', '工作人员']" :key="r" :label="r" :value="r" />
        </el-select>
        <el-input v-model="query" placeholder="搜索账号或网名" aria-label="搜索账号" />
      </div>
    </div>
    <div :class="styles.tableWrap">
      <el-table :class="styles.table" :data="accountRows">
        <!-- @vue-generic {AdminUserView} -->
        <el-table-column label="账号 / 网名" min-width="240">
          <template #default="{ row }">
            <strong>{{ row.nick }}</strong><br /><small>{{ row.name }}</small>
          </template>
        </el-table-column>
        <el-table-column label="账户类型" prop="role" width="100" />
        <!-- @vue-generic {AdminUserView} -->
        <el-table-column label="审核状态" width="110">
          <template #default="{ row }">
            <el-tag round :type="badgeClass(row.status)">{{ approvalLabel("account", row.id, row.status) }}</el-tag>
          </template>
        </el-table-column>
        <!-- @vue-generic {AdminUserView} -->
        <el-table-column label="操作" width="360">
          <template #default="{ row }">
            <div :class="styles.actions">
              <el-button @click="userDetail(row.id)">查看资料</el-button>
              <template v-if="row.status === '待审核'">
                <el-button type="success" plain @click="reviewAccount(row.id, true)">通过</el-button>
                <el-button type="danger" plain @click="rejectAccount(row.id)">驳回</el-button>
              </template>
              <el-button
                type="danger"
                plain
                :disabled="row.id === user?.id || row.role === '管理员'"
                @click="removeUser(row.id)"
              >
                删除账户
              </el-button>
            </div>
          </template>
        </el-table-column>
        <template #empty>
          <EmptyState description="没有匹配的账户" detail="新的申请将在对应会议下展示。" />
        </template>
      </el-table>
    </div>
  </section>

  <el-dialog v-model="userModal.open" title="注册资料" width="min(700px, 92vw)">
    <el-descriptions :column="1" :class="styles.infoDesc">
      <el-descriptions-item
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
        :label="k"
      >{{ v }}</el-descriptions-item>
    </el-descriptions>
  </el-dialog>
</template>