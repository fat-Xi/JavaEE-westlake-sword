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

/** 议程所属会议标题；会议行缺失时返回空串，由模板整段隐藏 */
function meetingTitle(event: number): string {
  return data.value.meetings.find((m) => m.id === event)?.title || "";
}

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

/** 审查页画面状态：由议程时段与推流进度直接给出，不再额外解释「为何不能开播」。 */
const streamState = computed(() => {
  const current = selected.value;
  const state = status.value;
  if (!current || !state) return "未开播";
  if (state.publishing) return "连接中";
  if (!state.reachable) return "直播服务暂不可用";
  if (state.inProgress) return "未开播";
  return stage(current) === "已结束" ? "议程已结束" : "未到直播时间";
});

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
  if (!record.started_at) return "";
  return [dayjs(record.started_at).format("YYYY/MM/DD HH:mm:ss"), record.ended_at ? dayjs(record.ended_at).format("HH:mm:ss") : ""].filter(Boolean).join(" — ");
}

function durationText(record: Live.LiveRecord) {
  const seconds = Number(record.duration_seconds ?? 0);
  if (!seconds) return "";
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
    </div>
  </div>

  <LoadingContainer :loading="isPending" text="正在加载议程…">
    <ErrorState :error="error" @btn-click="refetch()" />

    <section v-if="selected" :class="styles.panel">
      <div :class="styles.panelHeading">
        <div>
          <h2>{{ selected.title }}</h2>
          <p v-if="data.meetings.find((m) => m.id === selected?.event)?.title || selected.room || selected.starts || selected.ends" :class="styles.muted">
            {{ [data.meetings.find((m) => m.id === selected?.event)?.title, selected.room, [selected.starts ? dayjs(selected.starts).format("YYYY/MM/DD HH:mm") : "", selected.ends ? dayjs(selected.ends).format("HH:mm") : ""].filter(Boolean).join(" — ")].filter(Boolean).join(" · ") }}
          </p>
        </div>
        <el-button @click="leave()">返回议程列表</el-button>
      </div>

      <ErrorState :error="statusError" :show-btn="false" />

      <template v-if="status">
        <LiveStreamPanel
          :talk-id="selected.id"
          :live-session-id="status.liveSessionId"
          :src="status.liveUrl"
          :title="selected.title"
          :active="Boolean(status.liveUrl)"
          :can-send="false"
          :chat-enabled="false"
          :status="streamState"
          :placeholder="'等待直播画面'"
        />

        <div :class="styles.recordBlock">
          <h3>历史直播场次</h3>
          <LoadingContainer :loading="recordsLoading" text="正在读取历史场次…">
            <ErrorState :error="recordsError" :show-btn="false" />
            <el-table v-if="records.length" :data="records">
              <!-- @vue-generic {Live.LiveRecord} -->
              <el-table-column label="场次">
                <template #default="{ row }">
                  <strong v-if="row.id">#{{ row.id }}</strong>
                  <strong v-else>旧版</strong>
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
            <EmptyState v-else-if="!recordsError" description="暂无历史直播场次" />
          </LoadingContainer>
        </div>
      </template>
    </section>

    <section v-else :class="styles.panel">
      <h2>会议议程</h2>
      <div :class="styles.tableWrap">
        <el-table v-if="liveTalks.length" :data="liveTalks">
          <!-- @vue-generic {AdminTalkView} -->
          <el-table-column label="会议 / 议程">
            <template #default="{ row }">
              <small v-if="meetingTitle(row.event)">{{ meetingTitle(row.event) }}</small>
              <br v-if="meetingTitle(row.event)" /><strong>{{ row.title }}</strong>
            </template>
          </el-table-column>
          <!-- @vue-generic {AdminTalkView} -->
          <el-table-column label="时间 / 会场">
            <template #default="{ row }">
              <span v-if="row.starts || row.ends">{{ [row.starts ? dayjs(row.starts).format("YYYY/MM/DD HH:mm") : "", row.ends ? dayjs(row.ends).format("HH:mm") : ""].filter(Boolean).join(" — ") }}</span><br v-if="row.room && (row.starts || row.ends)" />
              <small v-if="row.room">{{ row.room }}</small>
            </template>
          </el-table-column>
          <!-- @vue-generic {AdminTalkView} -->
          <el-table-column label="直播">
            <template #default="{ row }">
              <el-tag round :type="liveBadge(row)">{{ liveState(row) }}</el-tag>
              <br v-if="row.had_live" />
              <small v-if="row.had_live">{{ row.replay_url ? "已发布回放" : "曾开播，无回放" }}</small>
            </template>
          </el-table-column>
          <!-- @vue-generic {AdminTalkView} -->
          <el-table-column label="操作">
            <template #default="{ row }">
              <el-button @click="enter(row)">进入直播审查</el-button>
            </template>
          </el-table-column>
        </el-table>
        <EmptyState v-else description="暂无可审查的议程" />
      </div>
    </section>
  </LoadingContainer>

  <el-dialog v-model="recordOpen" title="历史场次弹幕" width="min(680px, 92vw)">
    <p v-if="openedRecord && recordTime(openedRecord)" :class="styles.muted">{{ recordTime(openedRecord) }}</p>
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