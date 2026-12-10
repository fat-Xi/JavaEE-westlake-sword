<script setup lang="ts">
import { ref, computed, watch } from "vue";
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { EVENT_QUERY_KEY } from "api/query-key";
import dayjs from "dayjs";
import { eventService } from "../../../api";
import { REFRESH_INTERVAL } from "../../../constants/refresh-interval";
import type { event as Event } from "api/types";
const emit = defineEmits(["loaded"]);
const props = defineProps({ eventId: Number });
const queryClient = useQueryClient();
const { data: surveysData } = useQuery({
  queryKey: [EVENT_QUERY_KEY.SURVEYS, props.eventId] as const,
  queryFn: () => {
    if (props.eventId == null) throw Error("缺少活动ID");
    return eventService.EventSurveys(props.eventId);
  },
  enabled: () => !!props.eventId,
  staleTime: REFRESH_INTERVAL,
  refetchInterval: REFRESH_INTERVAL,
});
const surveys = computed<Event.SurveyRow[]>(() => surveysData.value ?? []);
const answers = ref<Record<number, number[][]>>({});
const error = ref("");
function state(v: Event.SurveyRow) {
  const now = Date.now();
  return now >= new Date(v.ends).getTime()
    ? "已结束"
    : now < new Date(v.starts).getTime()
      ? "未开始"
      : v.enabled
        ? "进行中"
        : "未开放";
}
watch(surveys, (list) => {
  emit("loaded", list.length);
  for (const v of list)
    if (!answers.value[v.id]) answers.value[v.id] = v.questions.map(() => []);
});
function checkedOf(e: Event): boolean {
  const t = e.target;
  return t instanceof HTMLInputElement && t.checked;
}
function pick(v: Event.SurveyRow, i: number, j: number, checked: boolean) {
  const q = v.questions[i];
  const slot = answers.value[v.id];
  if (!q || !slot) return;
  const a = slot[i];
  if (!a) return;
  if (q.type === "SINGLE") slot[i] = [j];
  else if (checked) {
    if (a.length >= q.max) {
      error.value = `第${i + 1}题至多选择${q.max}项`;
      return;
    }
    a.push(j);
  } else slot[i] = a.filter((x) => x !== j);
  error.value = "";
}
const { mutate: submitSurvey, isPending: isSubmitting } = useMutation({
  mutationFn: ({ v, a }: { v: Event.SurveyRow; a: number[][] }) =>
    eventService.VoteSurvey(v.id, { answers: a }),
  onSuccess: () => {
    queryClient.invalidateQueries({
      queryKey: [EVENT_QUERY_KEY.SURVEYS, props.eventId],
    });
    ElMessage.success("问卷提交成功");
  },
  onError: (e: Error) => ElMessage.error(e.message),
});
function submit(v: Event.SurveyRow) {
  error.value = "";
  const a = answers.value[v.id];
  if (!a) return;
  for (let i = 0; i < v.questions.length; i++) {
    const q = v.questions[i];
    if (!q) continue;
    const n = a[i]?.length ?? 0;
    if ((q.required && n === 0) || (n > 0 && (n < q.min || n > q.max))) {
      error.value = `第${i + 1}题${q.required ? "必填，" : ""}作答时需选择${q.min}至${q.max}项`;
      return;
    }
  }
  submitSurvey({ v, a });
}
</script>
<template>
  <div>
    <p v-if="error" role="alert" class="notice">{{ error }}</p>
    <section v-for="v in surveys" :key="v.id" class="section-block">
      <div class="poll-title-block">
        <h2>{{ v.title }}</h2>
        <small
          >{{ v.questions.length }} 道题 · {{ v.people }} 人已提交 ·
          {{ v.starts ? dayjs(v.starts).format("YYYY-MM-DD HH:mm") : "-" }} — {{ v.ends ? dayjs(v.ends).format("YYYY-MM-DD HH:mm") : "-" }} ·
          {{ v.submitted ? "已提交" : state(v) }}</small
        >
      </div>
      <article v-for="(q, i) in v.questions" :key="i" class="section-block">
        <h3>{{ Number(i) + 1 }}. {{ q.title }}</h3>
        <p class="muted">
          {{ q.type === "MULTI" ? "多选" : "单选" }} ·
          {{ q.required ? "必填" : "选填" }} · 选择 {{ q.min }} 至
          {{ q.max }} 项
        </p>
        <label v-for="(option, j) in q.options" :key="j" class="poll-option"
          ><input
            :type="q.type === 'MULTI' ? 'checkbox' : 'radio'"
            :name="`survey-${v.id}-${i}`"
            :checked="
              v.submitted
                ? q.choice?.includes(j)
                : answers[v.id]?.[i]?.includes(j)
            "
            :disabled="
              isSubmitting ||
              v.submitted ||
              state(v) !== '进行中' ||
              (q.type === 'MULTI' &&
                (answers[v.id]?.[i]?.length ?? 0) >= q.max &&
                !answers[v.id]?.[i]?.includes(j))
            "
            @change="pick(v, i, j, checkedOf($event))"
          /><span>{{ String.fromCharCode(65 + Number(j)) }}. {{ option }}</span
          ><template v-if="v.submitted || state(v) === '已结束'"
            ><strong>{{ q.totals?.[j] ?? 0 }} 票</strong></template
          ></label
        >
      </article>
      <button
        v-if="!v.submitted && state(v) === '进行中'"
        class="primary"
        :disabled="isSubmitting"
        @click="submit(v)"
      >
        提交问卷 →
      </button>
    </section>
  </div>
</template>