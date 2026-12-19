<script setup lang="ts">
import { useMutation, useQuery } from "@tanstack/vue-query";
import { ADMIN_QUERY_KEY } from "api/query-key";
import dayjs from "dayjs";
import { computed, onMounted, ref, watch } from "vue";
import { EmptyState } from "shared";

import { adminService } from "../../../api";
import { REFRESH_INTERVAL } from "../../../constants/refresh-interval";
import { category, normalizeAdminData } from "../utils";
import type { AdminLogView } from "../utils";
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

const logCategories = ["全部", "报名", "会议", "问答", "账户", "权限", "系统"];
const logActors = ["全部", "管理员", "参会者", "展商", "工作人员", "历史账户"];

const logCategory = ref("全部");
const logActor = ref("全部");
const logDay = ref<string | null>("");
const query = ref("");
const logPage = ref(1);

const { mutate: trackVisit } = useMutation({
  mutationFn: (page: string) => adminService.Visit({ page }),
  onError: () => {},
});
onMounted(() => {
  trackVisit("admin/logs");
});

const logRows = computed(() =>
  data.value.logs.filter(
    (l) =>
      (logCategory.value === "全部" || category(l) === logCategory.value) &&
      (logActor.value === "全部" || l.role === logActor.value) &&
      (!logDay.value || dayjs(l.time).format("YYYY-MM-DD") === logDay.value) &&
      `${l.actor} ${l.action} ${l.target}`.includes(query.value),
  ),
);
const logPages = computed(() => Math.max(1, Math.ceil(logRows.value.length / 20)));
const logPageRows = computed(() =>
  logRows.value.slice((logPage.value - 1) * 20, logPage.value * 20),
);

// 数据刷新后防止分页越界。
watch(data, () => {
  logPage.value = Math.min(logPage.value, logPages.value);
});
</script>

<template>
  <div :class="styles.heading">
    <div>
      <span :class="styles.eyebrow">HUIXIANG · MANAGEMENT</span>
      <h1>每一次操作，都有迹可循。</h1>
      <p :class="styles.muted">按业务分类、操作人和日期筛选，保留原始业务编号与真实操作时间。</p>
    </div>
  </div>
  <section :class="styles.panel">
    <div :class="[styles.toolbar, styles.filterBar]">
      <el-form-item label="分类">
        <el-select v-model="logCategory" :class="styles.filterSelect" @change="logPage = 1">
          <el-option v-for="c in logCategories" :key="c" :value="c" :label="c" />
        </el-select>
      </el-form-item>
      <el-form-item label="操作人">
        <el-select v-model="logActor" :class="styles.filterSelect" @change="logPage = 1">
          <el-option v-for="c in logActors" :key="c" :value="c" :label="c" />
        </el-select>
      </el-form-item>
      <el-form-item label="日期">
        <el-date-picker v-model="logDay" type="date" value-format="YYYY-MM-DD" placeholder="选择日期" clearable @change="logPage = 1" />
      </el-form-item>
      <el-form-item label="搜索">
        <el-input v-model="query" placeholder="搜索动作、对象或账号" clearable @change="logPage = 1" />
      </el-form-item>
    </div>
    <p :class="styles.muted">匹配 {{ logRows.length }} 条 · 每页20条 · 历史日志缺失的细节不会补造</p>
    <div :class="styles.tableWrap">
      <el-table :class="styles.table" :data="logPageRows">
        <!-- @vue-generic {AdminLogView} -->
        <el-table-column label="操作" min-width="240">
          <template #default="{ row }">
            <div :class="styles.action">
              <strong>{{ row.action }}</strong>
              <el-tag round>{{ category(row) }}</el-tag>
            </div>
          </template>
        </el-table-column>
        <!-- @vue-generic {AdminLogView} -->
        <el-table-column label="操作人" width="180">
          <template #default="{ row }">
            {{ row.actor }}<br /><small>{{ row.role }}</small>
          </template>
        </el-table-column>
        <!-- @vue-generic {AdminLogView} -->
        <el-table-column label="时间" width="200">
          <template #default="{ row }">
            {{ dayjs(row.time).format("YYYY/MM/DD HH:mm:ss") }}<br /><small>日志#{{ row.id }}</small>
          </template>
        </el-table-column>
        <!-- @vue-generic {AdminLogView} -->
        <el-table-column label="业务目标" min-width="220">
          <template #default="{ row }">{{ row.target || "无附加业务信息" }}</template>
        </el-table-column>
        <template #empty>
          <EmptyState description="暂无符合条件的日志" />
        </template>
      </el-table>
    </div>
    <div :class="styles.row">
      <el-pagination
        v-model:current-page="logPage"
        :page-size="20"
        :total="logRows.length"
        layout="prev, pager, next"
      />
    </div>
  </section>
</template>