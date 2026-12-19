<script setup lang="ts">
import { useMutation } from "@tanstack/vue-query";
import { eventService } from "../../../api";
import type { event as Event } from "api/types";
import ThumbIcon from "./ThumbIcon.vue";
import styles from "./QuestionThread.module.scss";

const props = defineProps<{
  question: Event.QuestionRow;
  closed?: boolean;
  reload?: () => void;
}>();
const reactions = [
  { route: "support", label: "赞同", count: "votes", active: "supported" },
  { route: "dislike", label: "点踩", count: "dislikes", active: "disliked" },
] as const;

const { mutate: reactQuestion, isPending: isReacting } = useMutation({
  mutationFn: (item: (typeof reactions)[number]) =>
    eventService.QuestionAction(
      props.question.id,
      item.route,
      props.question[item.active] ? "DELETE" : "POST",
    ),
  onSuccess: () => props.reload?.(),
  onError: (e: Error) => ElMessage.error(e.message),
});
function react(item: (typeof reactions)[number]) {
  reactQuestion(item);
}
</script>

<template>
  <div :class="styles.questionThread">
    <div :class="styles.questionActions">
      <el-button
        v-for="item in reactions"
        :key="item.route"
        :class="styles.questionLike"
        :aria-label="`${item.label}问题，${question[item.count] ?? 0} 次${item.label}`"
        :aria-pressed="!!question[item.active]"
        :title="
          question[item.active] ? '撤销' + item.label : item.label + '问题'
        "
        :disabled="isReacting || (closed && !question[item.active])"
        @click="react(item)"
      >
        <ThumbIcon
          :down="item.route === 'dislike'"
          :filled="question[item.active]"
        />
        <span>{{ question[item.count] ?? 0 }}</span>
      </el-button>
    </div>
  </div>
</template>