<script setup lang="ts">
import { ref, computed } from "vue";
import SurveyVote from "./SurveyVote.vue";
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { EVENT_QUERY_KEY } from "api/query-key";
import dayjs from "dayjs";
import { eventService } from "../../../api";
import type { event as Event } from "api/types";
import { REFRESH_INTERVAL } from "../../../constants/refresh-interval";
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
const { data: pollsData } = useQuery({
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
const loaded = computed(() => pollsData.value !== undefined);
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
    ElMessage.success("投票成功，提交后不可修改。");
  },
  onError: (e: Error) => ElMessage.error(e.message),
});
function submit() {
  submitPolls();
}
</script>
<template>
  <section class="attendee-polls">
    <SurveyVote :event-id="eventId" @loaded="surveyCount = $event" />
    <p v-if="!loaded" class="empty" role="status">正在加载投票…</p>
    <div
      v-else-if="!rows.length && !surveyCount"
      class="poll-empty"
      role="status"
    >
      <h2>暂无投票</h2>
      <p>本场会议尚未发布投票，发布后你可以在这里查看题目并参与。</p>
      <small>可以先浏览会议议程或参与评论交流。</small>
    </div>
    <template v-else-if="rows.length">
      <div class="poll-title-block">
        <h2>{{ info.title || "会议意见征集" }}</h2>
        <small
          >{{ info.publisher || "会议主办方" }} · {{ rows.length }} 道单选题 ·
          {{ deadline ? dayjs(deadline).format("YYYY-MM-DD HH:mm") + " 截止" : "暂未安排投票时间" }} ·
          {{ info.people || 0 }} 人参与</small
        >
      </div>
      <div v-if="pending.length" class="row poll-survey">
        <strong>活动偏好调研</strong
        ><span
          >已完成 {{ pending.filter((r) => choices[r.id]).length }} /
          {{ pending.length }}</span
        >
      </div>
      <article v-for="(r, i) in rows" :key="r.id" class="section-block">
        <div class="row">
          <h3>{{ String(i + 1).padStart(2, "0") }}　{{ r.title }}</h3>
          <span class="badge">{{
            r.choice.length ? "✓ 已投票" : state(r)
          }}</span>
        </div>
        <p class="muted">{{ r.starts ? dayjs(r.starts).format("YYYY-MM-DD HH:mm") : "-" }} — {{ r.ends ? dayjs(r.ends).format("YYYY-MM-DD HH:mm") : "-" }}</p>
        <label v-for="o in r.options" :key="o.id" class="poll-option"
          ><input
            v-model="choices[r.id]"
            :name="'poll-' + r.id"
            type="radio"
            :value="o.id"
            :disabled="
              isSubmitting || !!r.choice.length || state(r) !== '进行中'
            " /><span
            >{{ o.label
            }}{{ r.choice.includes(o.id) ? " · 我的选择" : "" }}</span
          ><template v-if="r.choice.length || state(r) === '已结束'"
            ><strong>{{ o.total }} 票</strong
            ><progress
              :value="o.total"
              :max="total(r) || 1"
            ></progress></template
        ></label>
      </article>
      <div v-if="pending.length" class="row">
        <small
          >已完成 {{ pending.filter((r) => choices[r.id]).length }} /
          {{ pending.length }} 题</small
        ><button class="primary" :disabled="isSubmitting || !complete" @click="submit">
          提交全部答案 →
        </button>
      </div>
    </template>
  </section>
</template>