<script setup lang="ts">
import { useRouter } from "vue-router";
import { computed } from "vue";
import { useQuery } from "@tanstack/vue-query";
import { EVENT_QUERY_KEY } from "api/query-key";
import dayjs from "dayjs";
import { eventService } from "../../../api";
import type { event as Event } from "api/types";

const props = defineProps({ eventId: Number, refreshKey: Number });
const emit = defineEmits(["add"]);
const router = useRouter();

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
  <section class="section-block recommendations" aria-label="为你推荐">
    <div class="recommendation-heading">
      <div>
        <h2>为你推荐</h2>
        <p class="muted">
          根据兴趣标签与收藏热度推荐，优先展示无时间冲突的议程，最多展示 6 项。
        </p>
      </div>
      <button :disabled="isFetching" @click="refetch()">
        {{ isFetching ? "正在加载…" : "刷新推荐" }}
      </button>
    </div>
    <p v-if="errorMsg" role="alert">推荐加载失败：{{ errorMsg }}，请刷新重试。</p>
    <p v-else-if="isFetching" role="status">正在更新推荐议程…</p>
    <template v-else>
      <article v-for="row in rows" :key="row.id" class="recommendation-row">
        <div class="recommendation-body">
          <h3>{{ row.title }}</h3>
          <p>{{ row.starts ? dayjs(row.starts).format("YYYY-MM-DD HH:mm") : "-" }} 至 {{ row.ends ? dayjs(row.ends).format("YYYY-MM-DD HH:mm") : "-" }}</p>
          <p class="muted">{{ row.speaker }} · {{ row.room }}</p>
          <p class="recommendation-reason">{{ row.reason }}</p>
          <div v-if="row.conflicts.length" class="recommendation-conflict">
            <strong>与个人日程时间冲突</strong>
            <p v-for="conflict in row.conflicts" :key="conflict.id">
              {{ conflict.event_title }} · {{ conflict.title }}（{{
                conflict.starts ? dayjs(conflict.starts).format("YYYY-MM-DD HH:mm") : "-"
              }}
              至 {{ conflict.ends ? dayjs(conflict.ends).format("YYYY-MM-DD HH:mm") : "-" }}）
            </p>
            <p>请先到个人主页调整日程，再刷新推荐。</p>
          </div>
        </div>
        <button
          :disabled="row.conflicts.length > 0"
          @click="emit('add', row.id)"
        >
          {{ row.conflicts.length ? "时间冲突" : "加入日程" }}
        </button>
      </article>
      <p v-if="!rows.length" class="empty">
        暂无可推荐的议程。未结束的议程可能已全部加入个人日程。
      </p>
    </template>
    <p class="muted">你可以在个人主页修改兴趣标签、查看和调整个人日程。</p>
    <button @click="router.push({ name: 'mine' })">前往个人主页</button>
  </section>
</template>

<style scoped>
.recommendation-heading,
.recommendation-row {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 18px;
}
.recommendation-heading h2 {
  margin-bottom: 8px;
}
.recommendation-heading > button,
.recommendation-row > button {
  flex-shrink: 0;
}
.recommendation-row {
  border-bottom: 1px solid #dceae6;
  padding: 20px 0;
}
.recommendation-body {
  min-width: 0;
  overflow-wrap: anywhere;
}
.recommendation-body p {
  margin: 6px 0;
}
.recommendation-reason {
  color: #247c7a;
}
.recommendation-conflict {
  margin-top: 12px;
  color: #914737;
  font-size: 14px;
}
.recommendations > .muted {
  margin-top: 20px;
}
@media (max-width: 600px) {
  .recommendation-heading,
  .recommendation-row {
    flex-direction: column;
    gap: 8px;
  }
}
</style>