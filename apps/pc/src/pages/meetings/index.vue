<script setup lang="ts">
import { useSession } from "../../composables/use-session";
// 工作人员只读执行信息。
import { computed, ref, watch } from "vue";
import { useQuery } from "@tanstack/vue-query";
import { EVENT_QUERY_KEY } from "api/query-key";
import dayjs from "dayjs";
import { eventService } from "../../api";
import { EmptyState, ErrorState, LoadingContainer } from "shared";
import styles from "./index.module.scss";
const props = defineProps({ id: Number });
const { user } = useSession();

// 会议列表仅在无 id 直连时拉取；列表就绪后默认选中第一场。
const {
  data: eventsData,
  error: eventsError,
  refetch: refetchEvents,
} = useQuery({
  queryKey: [EVENT_QUERY_KEY.MEETINGS] as const,
  queryFn: () => eventService.Meetings(),
  enabled: () => !props.id,
});
const events = computed(() => eventsData.value ?? []);
const selected = ref(props.id || 0);
watch(
  events,
  (list) => {
    if (props.id || selected.value || !list.length) return;
    selected.value = list[0]?.id || 0;
  },
  { immediate: true },
);

// 会议详情随 selected 变化自动重拉，无需手写 load。
const {
  data: detailData,
  isLoading: detailLoading,
  error: detailError,
  refetch: refetchDetail,
} = useQuery({
  queryKey: [EVENT_QUERY_KEY.MEETING, selected] as const,
  queryFn: () => eventService.MeetingDetail(selected.value),
  enabled: () => !!selected.value,
});
const detail = computed(() => detailData.value ?? null);
</script>
<template>
  <section v-if="user" :class="styles.panel">
    <span :class="styles.eyebrow">MEETING BRIEF</span>
    <h2>会议执行信息</h2>
    <p :class="styles.muted">
      查看会议安排和会场信息；现场核销请使用导航中的“签到工作台”。
    </p>
    <ErrorState :error="eventsError" @btn-click="refetchEvents()">
    <el-form-item v-if="!id" label="选择会议（含已关闭）">
      <el-select v-model="selected">
        <el-option
          v-for="item in events"
          :key="item.id"
          :label="`${item.title} · ${item.status === 'OPEN' ? '开放' : '关闭'}`"
          :value="item.id"
        />
      </el-select>
    </el-form-item>
    <LoadingContainer :loading="detailLoading" text="正在加载会议信息…">
    <ErrorState :error="detailError" @btn-click="refetchDetail()">
    <template v-if="detail"
      ><h2>{{ detail.title }}</h2>
      <el-descriptions :column="1" :class="styles.infoGrid">
        <el-descriptions-item label="活动编号">#{{ detail.id }}</el-descriptions-item>
        <el-descriptions-item label="地点">{{ detail.place }}</el-descriptions-item>
        <el-descriptions-item label="时间">{{ detail.starts ? dayjs(detail.starts).format("YYYY-MM-DD HH:mm") : "-" }} 至 {{ detail.ends ? dayjs(detail.ends).format("YYYY-MM-DD HH:mm") : "-" }}</el-descriptions-item>
        <el-descriptions-item label="容量 / 状态">{{ detail.capacity }} 人 · {{ detail.status === "OPEN" ? "开放" : "关闭" }}</el-descriptions-item>
      </el-descriptions>
      <p :class="styles.pre">{{ detail.content }}</p>
      <h3>完整议程</h3>
      <div v-for="talk in detail.talks ?? []" :key="talk.id" :class="styles.row">
        <div>
          <strong>{{ talk.title }}</strong>
          <p>{{ talk.speaker }} · {{ talk.room }}</p>
        </div>
        <span>{{ talk.starts ? dayjs(talk.starts).format("YYYY-MM-DD HH:mm") : "-" }} 至 {{ talk.ends ? dayjs(talk.ends).format("YYYY-MM-DD HH:mm") : "-" }}</span>
      </div>
      <p v-if="!detail.talks?.length">尚未安排议程</p>
    </template>
      <EmptyState v-else description="暂无会议信息" />
    </ErrorState>
    </LoadingContainer>
    </ErrorState>
  </section>
</template>