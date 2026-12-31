<script setup lang="ts">
import { computed } from "vue";
import { useQuery } from "@tanstack/vue-query";
import { EVENT_QUERY_KEY } from "api/query-key";
import dayjs from "dayjs";
import { EmptyState, ErrorState, LoadingContainer } from "shared";
import { eventService } from "../../../api";
import type { event as Event } from "api/types";
import styles from "./RecommendationPanel.module.scss";

const props = defineProps({ eventId: Number, refreshKey: Number });
const emit = defineEmits(["add"]);

// 推荐列表：eventId/refreshKey 变化自动重拉，手动刷新走 refetch，加载态/竞态交给 TanStack Query。
const { data: recommendData, isFetching, error: queryError, refetch } = useQuery({
  queryKey: [EVENT_QUERY_KEY.RECOMMEND, props.eventId, props.refreshKey] as const,
  queryFn: () => {
    if (props.eventId == null) throw Error("缺少活动ID");
    return eventService.EventRecommend(props.eventId);
  },
  enabled: () => !!props.eventId,
});
const rows = computed<Event.RecommendRow[]>(() => recommendData.value ?? []);
const errorMsg = computed(() => queryError.value?.message ?? "");
</script>

<template>
  <section :class="styles.recommendations" aria-label="为你推荐">
    <div :class="styles.recommendationHeading">
      <div>
        <h2>为你推荐</h2>
      </div>
      <el-button :loading="isFetching" @click="refetch()">刷新推荐</el-button>
    </div>
    <LoadingContainer :loading="isFetching" text="正在更新推荐议程…">
      <ErrorState :error="errorMsg" @btn-click="refetch()">
        <article v-for="row in rows" :key="row.id" :class="styles.recommendationRow">
          <div :class="styles.recommendationBody">
            <h3>{{ row.title }}</h3>
            <p v-if="row.starts || row.ends">{{ [row.starts ? dayjs(row.starts).format("YYYY-MM-DD HH:mm") : "", row.ends ? dayjs(row.ends).format("YYYY-MM-DD HH:mm") : ""].filter(Boolean).join(" 至 ") }}</p>
            <p v-if="row.speaker || row.room" :class="styles.muted">{{ [row.speaker, row.room].filter(Boolean).join(" · ") }}</p>
            <p v-if="row.reason" :class="styles.recommendationReason">{{ row.reason }}</p>
            <div v-if="row.conflicts.length" :class="styles.recommendationConflict">
              <strong>与个人日程时间冲突</strong>
              <p v-for="conflict in row.conflicts" :key="conflict.id">
                {{ [conflict.event_title, conflict.title].filter(Boolean).join(" · ") }}<template v-if="conflict.starts || conflict.ends">（{{ [conflict.starts ? dayjs(conflict.starts).format("YYYY-MM-DD HH:mm") : "", conflict.ends ? dayjs(conflict.ends).format("YYYY-MM-DD HH:mm") : ""].filter(Boolean).join(" 至 ") }}）</template>
              </p>
            </div>
          </div>
          <el-button
            :disabled="row.conflicts.length > 0"
            @click="emit('add', row.id)"
          >
            {{ row.conflicts.length ? "时间冲突" : "加入日程" }}
          </el-button>
        </article>
        <EmptyState
          v-if="!rows.length"
          description="暂无可推荐的议程"
        />
      </ErrorState>
    </LoadingContainer>
  </section>
</template>
