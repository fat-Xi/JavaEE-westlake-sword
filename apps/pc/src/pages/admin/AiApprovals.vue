<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { api } from "../../api";

type Item = { id: number; label: string };
type Rule = { code: string; text: string };
type Review = {
  id: number;
  target_type: string;
  target_id: number;
  target_label: string | null;
  decision: string;
  rule_code: string;
  rule_text: string | null;
  reason: string;
  evidence: string;
  model_name: string;
  elapsed_ms: number;
  created_at: string;
  mode: string | null;
  applied: boolean | number | null;
  parent_id: number | null;
  operator_id: number;
};
type Records = { rows: Review[]; total: number };

const base = "/admin/ai-approvals";
const types = ref<Record<string, string>>({});
const enabled = ref(false);
const settingsReady = ref(false);
const updating = ref(false);
const records = ref<Review[]>([]);
const total = ref(0);
const page = ref(1);
const filterType = ref("");
const filterDecision = ref("");
const error = ref("");

const queueType = ref("forum");
const queue = ref<Item[]>([]);
const selected = ref<number[]>([]);
const busy = ref(false);

const rules = ref<Rule[]>([]);
const rulesOpen = ref(false);
const detailOpen = ref(false);
const current = ref<Review | null>(null);
const reason = ref("");
const action = ref("keep");
const saving = ref(false);

const decisions: Record<string, string> = {
  PASS: "通过",
  REJECT: "不通过",
  MANUAL: "需要人工",
};
const modes: Record<string, string> = {
  AUTO: "自动审批",
  ASSIST: "手动发起初审",
  RECHECK: "管理员复核",
  RESET: "已回退至待审核",
};
const routes: Record<string, string> = {
  account: "admin-accounts",
  join: "admin-joins",
  request: "admin-meetings",
  meeting: "admin-meetings",
  materials: "admin-meetings",
  interaction: "admin-polls",
  question: "admin-qa",
  content: "admin-comments",
  wall: "admin-wall",
  live: "admin-live",
  "comment-report": "admin-reports",
  "forum-report": "admin-topic",
};
const targetRoute = computed(() => {
  const row = current.value;
  if (!row) return undefined;
  if (["forum", "revision"].includes(row.target_type)) {
    return { name: "admin-topic-post", params: { id: String(row.target_id) } };
  }
  return routes[row.target_type] ? { name: routes[row.target_type] } : undefined;
});
const ruleText = computed(() =>
  current.value?.rule_text || rules.value.find(rule => rule.code === current.value?.rule_code)?.text,
);

function resultLabel(row: Review) {
  if (row.mode === "RESET") return "已回退 · 待审核";
  if (row.decision === "MANUAL") {
    if (row.reason.startsWith("AI 初审通过")) return "AI 初审通过，需人工确认";
    if (row.reason.startsWith("AI 建议驳回")) return "AI 建议不通过，需人工确认";
    return "需要人工";
  }
  const result = row.target_type.endsWith("-report")
    ? (row.decision === "PASS" ? "举报不成立" : "举报成立")
    : decisions[row.decision];
  if (row.applied) return row.target_type.endsWith("-report") ? result + " · 已结案" : result;
  return row.mode === "RECHECK" ? result + " · 已复核" : "初审" + result + " · 待确认";
}

function beijingTime(value: string) {
  // 数据库的 DATETIME 已按北京时间保存，无时区标记时按 +08:00 解析。
  const iso = value.replace(" ", "T");
  const time = new Date(/(?:Z|[+-]\d\d:\d\d)$/.test(iso) ? iso : iso + "+08:00");
  return Number.isNaN(time.getTime()) ? value : new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
  }).format(time);
}

function describe(row: Review) {
  return types.value[row.target_type] || row.target_type;
}

async function refreshRecords() {
  const params = new URLSearchParams({
    type: filterType.value,
    decision: filterDecision.value,
    page: String(page.value),
  });
  try {
    const data = await api(base + "/records?" + params) as Records;
    records.value = data.rows;
    total.value = data.total;
  } catch (e) {
    error.value = e instanceof Error ? e.message : "读取审核记录失败";
  }
}

function filter() {
  page.value = 1;
  void refreshRecords();
}

async function loadQueue() {
  selected.value = [];
  queue.value = [];
  try {
    queue.value = await api(base + "/queue/" + queueType.value) as Item[];
  } catch (e) {
    error.value = e instanceof Error ? e.message : "读取待审队列失败";
  }
}

async function toggle(value: string | number | boolean) {
  updating.value = true;
  try {
    if (value === true) {
      await ElMessageBox.confirm(
        "开启后会处理现有和后续待审事项，符合条件的报名及低风险文字可直接通过，有明确原文证据的人身辱骂可直接驳回。",
        "开启 AI 自动审批",
      );
    }
    const data = await api(base + "/settings", "PUT", { enabled: value === true }) as { enabled: boolean };
    enabled.value = data.enabled;
  } catch (e) {
    if (e !== "cancel" && e !== "close") {
      ElMessage.error(e instanceof Error ? e.message : "保存开关失败");
    }
  } finally {
    updating.value = false;
  }
}

async function run() {
  busy.value = true;
  error.value = "";
  try {
    for (const id of selected.value) {
      try {
        await api(base + "/" + queueType.value + "/" + id, "POST");
      } catch (e) {
        error.value += "#" + id + " " + (e instanceof Error ? e.message : "初审失败") + " ";
      }
    }
    await refreshRecords();
  } finally {
    busy.value = false;
  }
}

function open(row: Review) {
  current.value = row;
  reason.value = "";
  action.value = "keep";
  detailOpen.value = true;
}

async function recheck() {
  if (!current.value || !reason.value.trim()) return;
  saving.value = true;
  try {
    await api(base + "/records/" + current.value.id + "/recheck", "POST", {
      reason: reason.value.trim(),
      escalate: action.value === "escalate",
    });
    ElMessage.success("已保存人工复核记录");
    detailOpen.value = false;
    await refreshRecords();
  } catch (e) {
    ElMessage.error(e instanceof Error ? e.message : "保存复核失败");
  } finally {
    saving.value = false;
  }
}

onMounted(async () => {
  try {
    const [labels, settings, ruleList] = await Promise.all([
      api(base + "/types"),
      api(base + "/settings"),
      api(base + "/rules"),
    ]);
    types.value = labels as Record<string, string>;
    enabled.value = (settings as { enabled: boolean }).enabled;
    settingsReady.value = true;
    rules.value = ruleList as Rule[];
    await Promise.all([loadQueue(), refreshRecords()]);
  } catch (e) {
    error.value = e instanceof Error ? e.message : "读取审批配置失败";
  }
});
</script>

<template>
  <el-card shadow="never" class="approvals">
    <div class="toolbar">
      <h1>AI 审批</h1>
      <div class="toolbar">
        <el-switch
          :model-value="enabled"
          :loading="updating"
          :disabled="!settingsReady || updating"
          active-text="自动审批"
          aria-label="AI 自动审批"
          @change="toggle"
        />
        <el-button @click="rulesOpen = true">审批规则表</el-button>
      </div>
    </div>
    <p class="muted">除账号注册外，符合规则和业务条件的申请可自动通过。明确人身辱骂按原文证据自动驳回。图片和文档纳入审核。证据明确且已核对全部配图的举报可自动结案保留，移除内容由管理员确认。</p>
    <el-collapse>
      <el-collapse-item title="手动发起初审">
        <div class="toolbar filters">
          <el-select v-model="queueType" :disabled="busy" aria-label="待审内容类型" @change="loadQueue">
            <el-option v-for="(label, key) in types" :key="key" :value="key" :label="label" />
          </el-select>
          <el-select v-model="selected" multiple :multiple-limit="10" :disabled="busy" placeholder="选择待审事项">
            <el-option v-for="item in queue" :key="item.id" :value="item.id" :label="'#' + item.id + ' ' + item.label" />
          </el-select>
          <el-button type="primary" :loading="busy" :disabled="!selected.length" @click="run">生成初审建议</el-button>
        </div>
      </el-collapse-item>
    </el-collapse>

    <div class="toolbar records-heading">
      <h2>审批记录</h2>
      <div class="toolbar filters">
        <el-select v-model="filterType" placeholder="全部内容类型" clearable aria-label="内容类型" @change="filter">
          <el-option v-for="(label, key) in types" :key="key" :value="key" :label="label" />
        </el-select>
        <el-select v-model="filterDecision" placeholder="全部审核结果" clearable aria-label="审核结果" @change="filter">
          <el-option v-for="(label, key) in decisions" :key="key" :value="key" :label="label" />
        </el-select>
        <el-button @click="refreshRecords">刷新</el-button>
      </div>
    </div>
    <el-alert v-if="error" :title="error" type="error" show-icon @close="error = ''" />
    <el-table :data="records" empty-text="暂无符合条件的审批记录" @row-click="open">
      <el-table-column label="审核时间（北京时间）" min-width="195">
        <template #default="{ row }">{{ beijingTime(row.created_at) }}</template>
      </el-table-column>
      <el-table-column label="内容类型" min-width="155">
        <template #default="{ row }">{{ describe(row as Review) }} #{{ row.target_id }}</template>
      </el-table-column>
      <el-table-column label="审核结果" min-width="115">
        <template #default="{ row }">
          <el-tag :type="row.applied ? (row.decision === 'PASS' ? 'success' : 'danger') : row.decision === 'MANUAL' ? 'warning' : 'info'">
            {{ resultLabel(row as Review) }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="rule_code" label="规则" width="90" />
      <el-table-column prop="reason" label="理由" min-width="240" show-overflow-tooltip />
      <el-table-column label="操作" width="100">
        <template #default="{ row }">
          <el-button link type="primary" @click.stop="open(row as Review)">详情</el-button>
        </template>
      </el-table-column>
    </el-table>
    <el-pagination
      v-model:current-page="page"
      :page-size="20"
      :total="total"
      layout="prev, pager, next"
      class="pager"
      @current-change="refreshRecords"
    />
  </el-card>

  <el-dialog v-model="rulesOpen" title="审批规则表" width="min(680px, 94vw)">
    <el-table :data="rules" max-height="500">
      <el-table-column prop="code" label="编号" width="90" />
      <el-table-column prop="text" label="规则" />
    </el-table>
  </el-dialog>

  <el-dialog v-model="detailOpen" title="审批详情" width="min(720px, 94vw)">
    <template v-if="current">
      <el-descriptions :column="1" border>
        <el-descriptions-item label="审批对象">{{ describe(current) }} #{{ current.target_id }} {{ current.target_label }}</el-descriptions-item>
        <el-descriptions-item label="记录编号">#{{ current.id }}</el-descriptions-item>
        <el-descriptions-item label="审核结果">{{ resultLabel(current) }}</el-descriptions-item>
        <el-descriptions-item label="审核方式">{{ modes[current.mode || ""] || "历史初审" }}</el-descriptions-item>
        <el-descriptions-item label="审核规则">{{ current.rule_code }} · {{ ruleText || "历史版本规则" }}</el-descriptions-item>
        <el-descriptions-item label="理由">{{ current.reason }}</el-descriptions-item>
        <el-descriptions-item label="原文证据">{{ current.evidence || "—" }}</el-descriptions-item>
        <el-descriptions-item label="审核时间">{{ beijingTime(current.created_at) }}（北京时间）</el-descriptions-item>
        <el-descriptions-item label="耗时">{{ current.elapsed_ms }} ms</el-descriptions-item>
        <el-descriptions-item v-if="current.model_name" label="模型">{{ current.model_name }}</el-descriptions-item>
        <el-descriptions-item label="关联管理员">#{{ current.operator_id }}</el-descriptions-item>
        <el-descriptions-item v-if="current.parent_id" label="原记录">#{{ current.parent_id }}</el-descriptions-item>
      </el-descriptions>

      <div v-if="current.mode !== 'RECHECK'" class="recheck">
        <h3>人工复核</h3>
        <p class="muted">维持原记录或标记需人工介入。如需改判，请到对应业务页处理，避免重复发布和通知。</p>
        <el-select v-model="action" aria-label="复核结论">
          <el-option value="keep" label="维持原记录" />
          <el-option value="escalate" label="转人工介入" />
        </el-select>
        <el-input v-model="reason" type="textarea" maxlength="200" show-word-limit placeholder="填写复核理由" />
        <el-button type="primary" :disabled="!reason.trim()" :loading="saving" @click="recheck">保存复核</el-button>
      </div>
      <router-link v-if="targetRoute" :to="targetRoute">打开对应业务页</router-link>
    </template>
  </el-dialog>
</template>

<style scoped>
.approvals { border-radius: 18px; }
.toolbar { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px; }
.toolbar h1, .toolbar h2 { margin: 0; }
.filters :deep(.el-select), .recheck :deep(.el-select) { width: min(190px, 100%); }
.records-heading, .recheck, .pager { margin-top: 20px; }
.records-heading { margin-bottom: 12px; }
.recheck { display: grid; justify-items: start; gap: 12px; margin-bottom: 16px; }
.recheck h3, .recheck p { margin: 0; }
</style>
