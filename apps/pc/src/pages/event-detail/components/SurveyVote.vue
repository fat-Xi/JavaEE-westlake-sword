<script setup lang="ts">
import { ref, computed, watch } from "vue";
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { EVENT_QUERY_KEY } from "api/query-key";
import dayjs from "dayjs";
import { eventService } from "../../../api";
import { REFRESH_INTERVAL } from "../../../constants/refresh-interval";
import type { event as Event } from "api/types";
import { ErrorState, LoadingContainer } from "shared";
import styles from "./SurveyVote.module.scss";
const emit = defineEmits(["loaded", "loading"]);
const props = defineProps({ eventId: Number });
const queryClient = useQueryClient();
const { data: surveysData, isLoading: surveysLoading, error: surveysError, refetch: refetchSurveys } = useQuery({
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
watch(
  surveys,
  (list) => {
    emit("loaded", list.length);
    for (const v of list)
      if (!answers.value[v.id]) answers.value[v.id] = v.questions.map(() => []);
  },
  { immediate: true },
);
watch(surveysLoading, (v) => emit("loading", v), { immediate: true });
function pickSingle(v: Event.SurveyRow, i: number, j: number) {
  const slot = answers.value[v.id];
  if (!slot) return;
  slot[i] = [j];
  error.value = "";
}
function pickMulti(v: Event.SurveyRow, i: number, vals: number[]) {
  const q = v.questions[i];
  const slot = answers.value[v.id];
  if (!q || !slot) return;
  if (q.max && vals.length > q.max) {
    error.value = `第${i + 1}题至多选择${q.max}项`;
    return;
  }
  slot[i] = vals;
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
async function submit(v: Event.SurveyRow) {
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
  try {
    await ElMessageBox.confirm("提交后不可修改，确定提交这份问卷？", "提交问卷");
  } catch {
    return;
  }
  submitSurvey({ v, a });
}
</script>
<template>
  <LoadingContainer :loading="surveysLoading" text="正在加载问卷…">
  <ErrorState :error="surveysError" @btn-click="refetchSurveys()">
  <div>
    <el-alert v-if="error" type="error" :title="error" />
    <section v-for="v in surveys" :key="v.id" :class="styles.surveyBlock">
      <div :class="styles.pollTitleBlock">
        <h2>{{ v.title }}</h2>
        <small
          >{{ [v.questions.length + " 道题", v.people + " 人已提交", [v.starts ? dayjs(v.starts).format("YYYY-MM-DD HH:mm") : "", v.ends ? dayjs(v.ends).format("YYYY-MM-DD HH:mm") : ""].filter(Boolean).join(" — "), v.submitted ? "已提交" : state(v)].filter(Boolean).join(" · ") }}</small
        >
      </div>
      <article v-for="(q, i) in v.questions" :key="i" :class="styles.surveyQuestion">
        <h3>{{ [Number(i) + 1, q.title].filter(Boolean).join(". ") }}</h3>
        <p :class="styles.muted">
          {{ [q.type === "MULTI" ? "多选" : "单选", q.required ? "必填" : "选填", q.type === "MULTI" ? `选择 ${q.min} 至 ${q.max} 项` : ""].filter(Boolean).join(" · ") }}
        </p>
        <el-radio-group
          v-if="q.type === 'SINGLE'"
          :class="styles.pollOptions"
          :model-value="
            v.submitted ? q.choice?.[0] : answers[v.id]?.[i]?.[0]
          "
          :disabled="isSubmitting || v.submitted || state(v) !== '进行中'"
          @change="(val) => pickSingle(v, i, Number(val))"
        >
          <el-radio
            v-for="(option, j) in q.options"
            :key="j"
            :value="j"
            :class="styles.pollOption"
          >
            <span :class="styles.pollOptionLabel"
              >{{ String.fromCharCode(65 + Number(j)) }}.
              {{ option }}</span
            >
            <template v-if="v.submitted || state(v) === '已结束'">
              <strong>{{
                q.totals?.[j] ?? 0
              }} 票</strong>
            </template>
          </el-radio>
        </el-radio-group>
        <el-checkbox-group
          v-else
          :class="styles.pollOptions"
          :model-value="v.submitted ? q.choice ?? [] : answers[v.id]?.[i] ?? []"
          :disabled="isSubmitting || v.submitted || state(v) !== '进行中'"
          @change="(vals) => pickMulti(v, i, vals.map(Number))"
        >
          <el-checkbox
            v-for="(option, j) in q.options"
            :key="j"
            :value="j"
            :class="styles.pollOption"
            :disabled="
              (answers[v.id]?.[i]?.length ?? 0) >= q.max &&
              !answers[v.id]?.[i]?.includes(j)
            "
          >
            <span :class="styles.pollOptionLabel"
              >{{ String.fromCharCode(65 + Number(j)) }}.
              {{ option }}</span
            >
            <template v-if="v.submitted || state(v) === '已结束'">
              <strong>{{
                q.totals?.[j] ?? 0
              }} 票</strong>
            </template>
          </el-checkbox>
        </el-checkbox-group>
      </article>
      <el-button
        v-if="!v.submitted && state(v) === '进行中'"
        type="primary"
        :disabled="isSubmitting"
        @click="submit(v)"
      >
        提交问卷 →
      </el-button>
    </section>
  </div>
  </ErrorState>
  </LoadingContainer>
</template>