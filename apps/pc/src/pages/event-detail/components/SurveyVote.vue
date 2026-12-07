<script setup>
import { useAppContext } from "../../../composables/use-app-context";
import { ref, onMounted, onBeforeUnmount } from "vue";
import { api, time } from "../../../api";
const emit = defineEmits(["loaded"]);
const props = defineProps({ eventId: Number });
const { run, busy, message } = useAppContext();
const surveys = ref([]),
  answers = ref({}),
  error = ref(""),
  now = ref(Date.now());
let timer,
  ticks = 0;
function state(v) {
  return now.value >= new Date(v.ends)
    ? "已结束"
    : now.value < new Date(v.starts)
      ? "未开始"
      : v.enabled
        ? "进行中"
        : "未开放";
}
async function load() {
  surveys.value = await api(`/events/${props.eventId}/surveys`);
  emit("loaded", surveys.value.length);
  for (const v of surveys.value)
    if (!answers.value[v.id]) answers.value[v.id] = v.questions.map(() => []);
}
function pick(v, i, j, checked) {
  const q = v.questions[i],
    a = answers.value[v.id][i];
  if (q.type === "SINGLE") answers.value[v.id][i] = [j];
  else if (checked) {
    if (a.length >= q.max) {
      error.value = `第${i + 1}题至多选择${q.max}项`;
      return;
    }
    a.push(j);
  } else answers.value[v.id][i] = a.filter((x) => x !== j);
  error.value = "";
}
async function submit(v) {
  error.value = "";
  const a = answers.value[v.id];
  for (let i = 0; i < v.questions.length; i++) {
    const q = v.questions[i],
      n = a[i].length;
    if ((q.required && n === 0) || (n > 0 && (n < q.min || n > q.max))) {
      error.value = `第${i + 1}题${q.required ? "必填，" : ""}作答时需选择${q.min}至${q.max}项`;
      return;
    }
  }
  await run(async () => {
    await api(`/surveys/${v.id}/vote`, "POST", { answers: a });
    await load();
    message.value = "问卷提交成功";
  });
}
onMounted(() => {
  run(load);
  timer = setInterval(() => {
    now.value = Date.now();
    if (++ticks % 15 === 0 && !busy.value) load().catch(() => {});
  }, 1000);
});
onBeforeUnmount(() => clearInterval(timer));
</script>
<template>
  <div>
    <p v-if="error" role="alert" class="notice">{{ error }}</p>
    <section v-for="v in surveys" :key="v.id" class="section-block">
      <div class="poll-title-block">
        <h2>{{ v.title }}</h2>
        <small
          >{{ v.questions.length }} 道题 · {{ v.people }} 人已提交 ·
          {{ time(v.starts) }} — {{ time(v.ends) }} ·
          {{ v.submitted ? "已提交" : state(v) }}</small
        >
      </div>
      <article v-for="(q, i) in v.questions" :key="i" class="section-block">
        <h3>{{ i + 1 }}. {{ q.title }}</h3>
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
                ? q.choice.includes(j)
                : answers[v.id]?.[i]?.includes(j)
            "
            :disabled="
              busy ||
              v.submitted ||
              state(v) !== '进行中' ||
              (q.type === 'MULTI' &&
                answers[v.id]?.[i]?.length >= q.max &&
                !answers[v.id]?.[i]?.includes(j))
            "
            @change="pick(v, i, j, $event.target.checked)"
          /><span>{{ String.fromCharCode(65 + j) }}. {{ option }}</span
          ><template v-if="v.submitted || state(v) === '已结束'"
            ><strong>{{ q.totals[j] }} 票</strong></template
          ></label
        >
      </article>
      <button
        v-if="!v.submitted && state(v) === '进行中'"
        class="primary"
        :disabled="busy"
        @click="submit(v)"
      >
        提交问卷 →
      </button>
    </section>
  </div>
</template>
