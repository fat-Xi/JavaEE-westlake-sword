<script setup lang="ts">
import { useQuery } from "@tanstack/vue-query";
import { ADMIN_QUERY_KEY, LIVE_QUERY_KEY } from "api/query-key";
import type { live as Live } from "api/types";
import dayjs from "dayjs";
import { computed, ref } from "vue";
import { EmptyState, LoadingContainer, ErrorState } from "shared";

import { adminService, liveService } from "../../../api";
import { REFRESH_INTERVAL } from "../../../constants/refresh-interval";
import LiveStreamPanel from "../../../components/live-stream-panel/index.vue";
import { normalizeAdminData, stage } from "../utils";
import type { AdminTalkView } from "../utils";
import styles from "./index.module.scss";

const { data: deskData, isPending, error, refetch } = useQuery({
  queryKey: [ADMIN_QUERY_KEY.DESK],
  queryFn: async () => {
    const [desk, analytics] = await Promise.all([adminService.Desk(), adminService.Analytics()]);
    return { desk, analytics };
  },
  staleTime: REFRESH_INTERVAL,
  refetchInterval: REFRESH_INTERVAL,
});

const data = computed(() => normalizeAdminData(deskData.value));

/** 仅展示已通过会议下的议程：未通过审核的会议不会开播。 */
const liveTalks = computed(() =>
  data.value.talks.filter(
    (t) => data.value.meetings.find((m) => m.id === t.event)?.status === "已通过",
  ),
);

const selected = ref<AdminTalkView | null>(null);

const statusKey = computed(() => [LIVE_QUERY_KEY.STATUS, selected.value?.id ?? 0] as const);

const { data: statusData, error: statusError } = useQuery({
  queryKey: statusKey,
  queryFn: () => {
    if (selected.value == null) throw Error("缺少议程ID");
    return liveService.Status(selected.value.id);
  },
  enabled: () => selected.value != null,
  staleTime: REFRESH_INTERVAL,
  refetchInterval: REFRESH_INTERVAL,
});

const status = computed<Live.LiveStatus | null>(() => statusData.value ?? null);

const recordsKey = computed(() => [LIVE_QUERY_KEY.RECORDS, selected.value?.id ?? 0] as const);

const { data: recordsData, isLoading: recordsLoading, error: recordsError } = useQuery({
  queryKey: recordsKey,
  queryFn: () => {
    if (selected.value == null) throw Error("缺少议程ID");
    return liveService.Records(selected.value.id, {});
  },
  enabled: () => selected.value != null,
  staleTime: Infinity,
});

const records = computed<Live.LiveRecord[]>(() => recordsData.value ?? []);

/** 弹窗中正在查看的场次；为 null 时弹窗关闭，对应查询自动禁用。 */
const openedRecord = ref<Live.LiveRecord | null>(null);

const recordOpen = computed({
  get: () => openedRecord.value != null,
  set: (v: boolean) => {
    if (!v) openedRecord.value = null;
  },
});

const recordMessagesKey = computed(
  () => [LIVE_QUERY_KEY.RECORD_MESSAGES, selected.value?.id ?? 0, openedRecord.value?.id ?? -1] as const,
);

const { data: recordRowsData, isLoading: recordLoading, error: recordError } = useQuery({
  queryKey: recordMessagesKey,
  queryFn: () => {
    const talk = selected.value;
    const record = openedRecord.value;
    if (talk == null || record == null) throw Error("缺少直播场次");
    return liveService.RecordMessages(talk.id, record.id, {});
  },
  enabled: () => selected.value != null && openedRecord.value != null,
  staleTime: Infinity,
});

const recordRows = computed<Live.LiveMessage[]>(() => recordRowsData.value ?? []);

function openRecord(record: Live.LiveRecord) {
  openedRecord.value = record;
}

/** 直播状态文案：正在推流 / 未开播 / 议程已结束。 */
function liveState(t: AdminTalkView) {
  if (new Date(t.ends) <= new Date()) return "已结束";
  return t.live_on ? "直播中" : "未开播";
}

function liveBadge(t: AdminTalkView): "success" | "info" | "warning" {
  if (new Date(t.ends) <= new Date()) return "info";
  return t.live_on ? "success" : "warning";
}

function enter(t: AdminTalkView) {
  selected.value = t;
}

function leave() {
  selected.value = null;
}

function recordTime(record: Live.LiveRecord) {
  if (!record.started_at) return "旧版弹幕记录";
  const end = record.ended_at ? dayjs(record.ended_at).format("HH:mm:ss") : "未记录";
  return `${dayjs(record.started_at).format("YYYY/MM/DD HH:mm:ss")} — ${end}`;
}

function durationText(record: Live.LiveRecord) {
  const seconds = Number(record.duration_seconds ?? 0);
  if (!seconds) return "—";
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m ? `${m}分${s}秒` : `${s}秒`;
}
</script>

<template>
  <div :class="styles.heading">
    <div>
      <span :class="styles.eyebrow">HUIXIANG · MANAGEMENT</span>
      <h1>直播有序，内容可溯。</h1>
      <p :class="styles.muted">管理员仅可查看直播画面与互动，推流与结束由举办方操作。</p>
    </div>
  </div>

  <LoadingContainer :loading="isPending" text="正在加载议程…">
    <ErrorState :error="error" @btn-click="refetch()" />

    <section v-if="selected" :class="styles.panel">
      <div :class="styles.panelHeading">
        <div>
          <h2>{{ selected.title }}</h2>
          <p :class="styles.muted">
            {{ data.meetings.find((m) => m.id === selected?.event)?.title }} · {{ selected.room }} ·
            {{ dayjs(selected.starts).format("YYYY/MM/DD HH:mm") }} — {{ dayjs(selected.ends).format("HH:mm") }}
          </p>
        </div>
        <el-button @click="leave()">返回议程列表</el-button>
      </div>

      <ErrorState :error="statusError" :show-btn="false" />

      <template v-if="status">
        <el-alert
          v-if="!status.inProgress"
          type="info"
          :title="stage(selected) === '已结束' ? '议程已结束，仅可查看历史场次与回放。' : '议程未在进行时间内，暂不能开播。'"
          :closable="false"
        />
        <el-alert
          v-else-if="!status.reachable"
          type="warning"
          title="直播服务暂不可用，举办方可能无法开播。"
          :closable="false"
        />
        <el-alert
          v-else-if="status.publishing && !status.liveUrl"
          type="warning"
          title="举办方正在连接推流，画面就绪后自动开放观看。"
          :closable="false"
        />

        <LiveStreamPanel
          :talk-id="selected.id"
          :live-session-id="status.liveSessionId"
          :src="status.liveUrl"
          :title="selected.title"
          :active="Boolean(status.liveUrl)"
          :can-send="false"
          :chat-enabled="false"
          :status="status.publishing ? '连接中' : '未开播'"
          :placeholder="status.publishing ? '举办方正在连接推流…' : '等待举办方开播'"
        />

        <div :class="styles.recordBlock">
          <h3>历史直播场次</h3>
          <p :class="styles.muted">每场直播结束后自动归档，可查看当场的互动弹幕。</p>
          <LoadingContainer :loading="recordsLoading" text="正在读取历史场次…">
            <ErrorState :error="recordsError" :show-btn="false" />
            <el-table v-if="records.length" :data="records">
              <!-- @vue-generic {Live.LiveRecord} -->
              <el-table-column label="场次">
                <template #default="{ row }">
                  <strong>#{{ row.id || "旧版" }}</strong>
                </template>
              </el-table-column>
              <!-- @vue-generic {Live.LiveRecord} -->
              <el-table-column label="时间">
                <template #default="{ row }">{{ recordTime(row) }}</template>
              </el-table-column>
              <!-- @vue-generic {Live.LiveRecord} -->
              <el-table-column label="时长">
                <template #default="{ row }">{{ durationText(row) }}</template>
              </el-table-column>
              <!-- @vue-generic {Live.LiveRecord} -->
              <el-table-column label="弹幕数" prop="message_count" />
              <!-- @vue-generic {Live.LiveRecord} -->
              <el-table-column label="操作">
                <template #default="{ row }">
                  <el-button :disabled="!row.message_count" @click="openRecord(row)">查看弹幕</el-button>
                </template>
              </el-table-column>
            </el-table>
            <EmptyState v-else-if="!recordsError" description="暂无历史直播场次" detail="议程开播并结束后，场次会在此归档" />
          </LoadingContainer>
        </div>
      </template>
    </section>

    <section v-else :class="styles.panel">
      <h2>会议议程</h2>
      <p :class="styles.muted">选择议程进入直播审查，可查看实时画面、现场互动与历史场次。</p>
      <div :class="styles.tableWrap">
        <el-table v-if="liveTalks.length" :data="liveTalks">
          <!-- @vue-generic {AdminTalkView} -->
          <el-table-column label="会议 / 议程">
            <template #default="{ row }">
              <small>{{ data.meetings.find((m) => m.id === row.event)?.title }}</small>
              <br /><strong>{{ row.title }}</strong>
            </template>
          </el-table-column>
          <!-- @vue-generic {AdminTalkView} -->
          <el-table-column label="时间 / 会场">
            <template #default="{ row }">
              {{ dayjs(row.starts).format("YYYY/MM/DD HH:mm") }} — {{ dayjs(row.ends).format("HH:mm") }}<br />
              <small>{{ row.room }}</small>
            </template>
          </el-table-column>
          <!-- @vue-generic {AdminTalkView} -->
          <el-table-column label="直播">
            <template #default="{ row }">
              <el-tag round :type="liveBadge(row)">{{ liveState(row) }}</el-tag>
              <br />
              <small v-if="row.had_live">{{ row.replay_url ? "已发布回放" : "曾开播，无回放" }}</small>
              <small v-else>未开播过</small>
            </template>
          </el-table-column>
          <!-- @vue-generic {AdminTalkView} -->
          <el-table-column label="操作">
            <template #default="{ row }">
              <el-button @click="enter(row)">进入直播审查</el-button>
            </template>
          </el-table-column>
        </el-table>
        <EmptyState v-else description="暂无可审查的议程" detail="会议通过审核并发布议程后，可在此查看直播" />
      </div>
    </section>
  </LoadingContainer>

  <el-dialog v-model="recordOpen" title="历史场次弹幕" width="min(680px, 92vw)">
    <p :class="styles.muted">{{ openedRecord ? recordTime(openedRecord) : "" }}</p>
    <LoadingContainer :loading="recordLoading">
      <ErrorState :error="recordError" :show-btn="false" />
      <div v-if="recordRows.length" :class="styles.recordFeed">
        <div v-for="message in recordRows" :key="message.id" :class="styles.recordMessage">
          <div :class="styles.recordAuthor">
            <strong>{{ message.nick }}</strong>
            <span v-if="message.organizer" :class="styles.recordOrganizer">举办方</span>
            <time>{{ dayjs(message.created).format("HH:mm:ss") }}</time>
          </div>
          <p>{{ message.body }}</p>
        </div>
      </div>
      <EmptyState v-else-if="!recordLoading && !recordError" description="该场次没有弹幕" />
    </LoadingContainer>
  </el-dialog>
</template>