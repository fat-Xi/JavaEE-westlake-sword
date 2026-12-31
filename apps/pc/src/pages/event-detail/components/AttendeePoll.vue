<script setup lang="ts">
import { ref, computed } from "vue";
import SurveyVote from "./SurveyVote.vue";
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { EVENT_QUERY_KEY } from "api/query-key";
import dayjs from "dayjs";
import { eventService } from "../../../api";
import type { event as Event } from "api/types";
import { REFRESH_INTERVAL } from "../../../constants/refresh-interval";
import { EmptyState, ErrorState, LoadingContainer } from "shared";
import styles from "./AttendeePoll.module.scss";
const props = defineProps({ eventId: Number });
const queryClient = useQueryClient();
const { data: infoData } = useQuery({
  queryKey: [EVENT_QUERY_KEY.POLL_INFO, props.eventId] as const,
  queryFn: () => {
    if (props.eventId == null) throw Error("缺少活动ID");
    return eventService.EventPollInfo(props.eventId);
  },
  enabled: () => !!props.eventId,
  staleTime: Infinity,
});
const { data: pollsData, isLoading: pollsLoading, error: pollsError, refetch: refetchPolls } = useQuery({
  queryKey: [EVENT_QUERY_KEY.POLLS, props.eventId] as const,
  queryFn: async () => {
    if (props.eventId == null) throw Error("缺少活动ID");
    return (await eventService.EventPolls(props.eventId)).sort(
      (a, b) => a.id - b.id,
    );
  },
  enabled: () => !!props.eventId,
  staleTime: REFRESH_INTERVAL,
  refetchInterval: REFRESH_INTERVAL,
});
const info = computed<Event.PollInfo>(
  () => infoData.value ?? { title: "", publisher: "", people: 0 },
);
const rows = computed<Event.PollRow[]>(() => pollsData.value ?? []);
const surveyCount = ref(0);
const surveyLoading = ref(true);
const deadline = computed(() => {
  const ends = rows.value.map((r) => r.ends).sort();
  return ends.length ? ends[ends.length - 1] : null;
});
const choices = ref<Record<number, number>>({});
function state(r: Event.PollRow) {
  const now = Date.now();
  return !r.enabled
    ? "已关闭"
    : now < new Date(r.starts).getTime()
      ? "未开始"
      : now >= new Date(r.ends).getTime()
        ? "已结束"
        : "进行中";
}
const pending = computed(() =>
  rows.value.filter((r) => state(r) === "进行中" && !r.choice.length),
);
const complete = computed(
  () =>
    pending.value.length > 0 && pending.value.every((r) => choices.value[r.id]),
);
function total(r: Event.PollRow) {
  return r.options.reduce((n, o) => n + o.total, 0);
}
function pct(o: number, r: Event.PollRow) {
  return Math.round((o / (total(r) || 1)) * 100);
}
const { mutate: submitPolls, isPending: isSubmitting } = useMutation({
  mutationFn: () => {
    if (props.eventId == null) throw Error("缺少活动ID");
    return eventService.VotePolls(props.eventId, {
      answers: pending.value.flatMap((r) => {
        const optionId = choices.value[r.id];
        return optionId == null ? [] : [{ pollId: r.id, optionId }];
      }),
    });
  },
  onSuccess: () => {
    queryClient.invalidateQueries({
      queryKey: [EVENT_QUERY_KEY.POLL_INFO, props.eventId],
    });
    queryClient.invalidateQueries({
      queryKey: [EVENT_QUERY_KEY.POLLS, props.eventId],
    });
    ElMessage.success("投票已提交");
  },
  onError: (e: Error) => ElMessage.error(e.message),
});
async function submit() {
  try {
    await ElMessageBox.confirm("提交后不可修改，确定提交全部答案？", "提交投票");
  } catch {
    return;
  }
  submitPolls();
}
</script>
<template>
  <section>
    <SurveyVote
      :event-id="eventId"
      @loaded="surveyCount = $event"
      @loading="surveyLoading = $event"
    />
    <LoadingContainer :loading="pollsLoading" text="正在加载投票…">
      <ErrorState :error="pollsError" @btn-click="refetchPolls()">
      <EmptyState
        v-if="!rows.length && !surveyCount && !surveyLoading"
        description="暂无投票"
      />
      <template v-else-if="rows.length">
      <div :class="styles.pollTitleBlock">
        <h2 v-if="info.title">{{ info.title }}</h2>
        <small
          >{{ [info.publisher, rows.length + " 道单选题", deadline ? dayjs(deadline).format("YYYY-MM-DD HH:mm") + " 截止" : "", (info.people || 0) + " 人参与"].filter(Boolean).join(" · ") }}</small
        >
      </div>
      <div v-if="pending.length" :class="styles.pollSurvey">
        <strong>活动偏好调研</strong
        ><span
          >已完成 {{ pending.filter((r) => choices[r.id]).length }} /
          {{ pending.length }}</span
        >
      </div>
      <article v-for="(r, i) in rows" :key="r.id" :class="styles.pollBlock">
        <div :class="styles.pollHeader">
          <h3>{{ [String(i + 1).padStart(2, "0"), r.title].filter(Boolean).join("　") }}</h3>
          <el-tag :type="r.choice.length ? 'success' : 'primary'" round>{{
            r.choice.length ? "✓ 已投票" : state(r)
          }}</el-tag>
        </div>
        <p v-if="r.starts || r.ends" :class="styles.muted">{{ [r.starts ? dayjs(r.starts).format("YYYY-MM-DD HH:mm") : "", r.ends ? dayjs(r.ends).format("YYYY-MM-DD HH:mm") : ""].filter(Boolean).join(" — ") }}</p>
        <el-radio-group
          v-model="choices[r.id]"
          :disabled="
            isSubmitting || !!r.choice.length || state(r) !== '进行中'
          "
          :class="styles.pollOptions"
        >
          <el-radio
            v-for="o in r.options"
            :key="o.id"
            :value="o.id"
            :class="styles.pollOption"
          >
            <span :class="styles.pollOptionLabel"
              >{{ o.label
              }}{{ r.choice.includes(o.id) ? " · 我的选择" : "" }}</span
            >
            <template v-if="r.choice.length || state(r) === '已结束'">
              <strong>{{ o.total }} 票</strong>
              <el-progress
                :percentage="pct(o.total, r)"
                :show-text="false"
              />
            </template>
          </el-radio>
        </el-radio-group>
      </article>
      <div v-if="pending.length" :class="styles.pollFooter">
        <small
          >已完成 {{ pending.filter((r) => choices[r.id]).length }} /
          {{ pending.length }} 题</small
        ><el-button
          type="primary"
          :disabled="isSubmitting || !complete"
          @click="submit"
        >
          提交全部答案 →
        </el-button>
      </div>
      </template>
      </ErrorState>
    </LoadingContainer>
  </section>
</template>