<script setup lang="ts">
import { useInfiniteQuery, useQueryClient } from "@tanstack/vue-query";
import { LIVE_QUERY_KEY } from "api/query-key";
import type { live as Live } from "api/types";
import dayjs from "dayjs";
import { computed, ref, watch } from "vue";

import { liveService } from "../../../../../api";
import { EmptyState, ErrorState, LoadingContainer } from "shared";
import styles from "./index.module.scss";

const props = defineProps<{
  /** 议程 id */
  talkId: number;
  /** 当前直播场次 id，为空表示未开播 */
  liveSessionId?: number | null;
}>();

/** 后端单页场次数量，用于判断是否还有更早记录。 */
const RECORD_PAGE = 20;
/** 后端单页场次弹幕数量。 */
const MESSAGE_PAGE = 50;

const queryClient = useQueryClient();
const selected = ref<number | null>(null);

const recordsKey = computed(() => [LIVE_QUERY_KEY.RECORDS, props.talkId] as const);

const {
  data: recordsData,
  isLoading: recordsLoading,
  error: recordsError,
  refetch: refetchRecords,
  isFetching: recordsFetching,
  fetchNextPage: fetchMoreRecords,
  hasNextPage: hasMoreRecords,
  isFetchingNextPage: loadingMoreRecords,
} = useInfiniteQuery({
  queryKey: recordsKey,
  queryFn: ({ pageParam }) => liveService.Records(props.talkId, pageParam > 0 ? { before: pageParam } : {}),
  initialPageParam: 0,
  getNextPageParam: (last) => {
    if (last.length < RECORD_PAGE) return undefined;
    const tail = last[last.length - 1];
    return tail && tail.id > 0 ? tail.id : undefined;
  },
  enabled: () => props.talkId > 0,
  staleTime: Infinity,
});

const records = computed(() => (recordsData.value?.pages ?? []).flat());

// 新场次开播或当前场次结束后，归档列表需要重新拉取。
watch(
  () => props.liveSessionId,
  (id, previous) => {
    if (previous && id !== previous) void queryClient.invalidateQueries({ queryKey: recordsKey.value });
  },
);

const messagesKey = computed(() => [LIVE_QUERY_KEY.RECORD_MESSAGES, props.talkId, selected.value ?? 0] as const);

const {
  data: messagesData,
  isLoading: messagesLoading,
  error: messagesError,
  refetch: refetchMessages,
  fetchNextPage: fetchMoreMessages,
  hasNextPage: hasMoreMessages,
  isFetchingNextPage: loadingMoreMessages,
} = useInfiniteQuery({
  queryKey: messagesKey,
  queryFn: ({ pageParam }) =>
    liveService.RecordMessages(props.talkId, selected.value ?? 0, { after: pageParam }),
  initialPageParam: 0,
  getNextPageParam: (last) => {
    if (last.length < MESSAGE_PAGE) return undefined;
    const tail = last[last.length - 1];
    return tail ? tail.id : undefined;
  },
  enabled: () => props.talkId > 0 && selected.value != null,
  staleTime: Infinity,
});

const messages = computed(() => (messagesData.value?.pages ?? []).flat());

function toggle(record: Live.LiveRecord) {
  selected.value = selected.value === record.id ? null : record.id;
}

function recordTime(record: Live.LiveRecord) {
  if (!record.started_at) return "";
  const started = dayjs(record.started_at).format("YYYY/MM/DD HH:mm:ss");
  return record.ended_at ? `${started} — ${dayjs(record.ended_at).format("HH:mm:ss")}` : started;
}

function recordDuration(record: Live.LiveRecord) {
  const total = Number(record.duration_seconds ?? 0);
  if (!total) return "";
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total / 60) % 60;
  const seconds = total % 60;
  return `${hours ? `${hours}小时` : ""}${minutes ? `${minutes}分` : ""}${seconds}秒`;
}

function messageTime(value: string) {
  return dayjs(value).format("MM/DD HH:mm:ss");
}
</script>

<template>
  <section :class="styles.panel">
    <div :class="styles.heading">
      <div>
        <h2>直播记录</h2>
        <p :class="styles.muted">每场直播结束后自动归档，可回看当场的互动弹幕。</p>
      </div>
      <el-button :loading="recordsFetching" @click="refetchRecords()">刷新</el-button>
    </div>

    <LoadingContainer :loading="recordsLoading" text="正在读取直播记录…">
      <ErrorState :error="recordsError" @btn-click="refetchRecords()" />
      <EmptyState
        v-if="!records.length"
        description="暂无直播记录"
        detail="结束一场直播后会自动归档到这里"
      />
      <div v-else :class="styles.list">
        <article v-for="row in records" :key="row.id" :class="styles.record">
          <div :class="styles.recordHeading">
            <div>
              <strong v-if="row.id">{{ recordTime(row) }}</strong>
              <strong v-else>旧版弹幕</strong>
              <p :class="styles.muted">
                <template v-if="row.id">
                  {{ row.end_estimated ? "结束时间约为 " : "" }}{{ recordDuration(row) || "时长未记录" }}
                </template>
                <template v-else>早期消息按议程保存，未记录场次时间与时长。</template>
              </p>
            </div>
            <el-button size="small" @click="toggle(row)">
              {{ selected === row.id ? "收起弹幕" : `查看弹幕 · ${row.message_count}` }}
            </el-button>
          </div>

          <div v-if="selected === row.id" :class="styles.messages">
            <LoadingContainer :loading="messagesLoading" text="正在读取弹幕…">
              <ErrorState :error="messagesError" @btn-click="refetchMessages()" />
              <EmptyState v-if="!messages.length" description="这段记录暂无弹幕" />
              <div v-else :class="styles.feed">
                <div v-for="message in messages" :key="message.id" :class="styles.message">
                  <div :class="styles.author">
                    <strong>{{ message.nick }}</strong>
                    <time :datetime="message.created">{{ messageTime(message.created) }}</time>
                  </div>
                  <p>{{ message.body }}</p>
                </div>
              </div>
              <el-button
                v-if="hasMoreMessages"
                size="small"
                :loading="loadingMoreMessages"
                @click="fetchMoreMessages()"
              >
                加载更多弹幕
              </el-button>
            </LoadingContainer>
          </div>
        </article>
      </div>
      <el-button
        v-if="hasMoreRecords"
        :loading="loadingMoreRecords"
        @click="fetchMoreRecords()"
      >
        加载更早的直播记录
      </el-button>
    </LoadingContainer>
  </section>
</template>