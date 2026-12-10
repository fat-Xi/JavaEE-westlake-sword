<script setup lang="ts">
import { useMutation, useQuery } from "@tanstack/vue-query";
import { ADMIN_QUERY_KEY } from "api/query-key";
import dayjs from "dayjs";
import { computed, onMounted, ref, watch } from "vue";

import { adminService } from "../../../api";
import { REFRESH_INTERVAL } from "../../../constants/refresh-interval";
import { category, normalizeAdminData } from "../utils";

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
const logDay = ref("");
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
      <p>{{ r.actor }} · {{ r.role }} · {{ dayjs(r.time).format("YYYY/MM/DD HH:mm:ss") }} · 日志#{{ r.id }}</p>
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