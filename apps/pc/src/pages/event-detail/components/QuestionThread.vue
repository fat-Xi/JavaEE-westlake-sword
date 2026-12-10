<script setup lang="ts">
import { useMutation } from "@tanstack/vue-query";
import { eventService } from "../../../api";
import type { event as Event } from "api/types";
import ThumbIcon from "./ThumbIcon.vue";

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
  <div class="question-thread">
    <div class="actions question-actions">
      <button
        v-for="item in reactions"
        :key="item.route"
        class="question-like"
        type="button"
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
      </button>
    </div>
  </div>
</template>

<style scoped>
.question-thread .question-like {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-width: 44px;
  min-height: 40px;
  padding: 0 8px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: #63748b;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
.question-like svg {
  width: 18px;
  height: 18px;
  flex-shrink: 0;
}
.question-thread .question-like:hover:not(:disabled) {
  background: #f1efff;
  color: #6049d8;
}
.question-thread .question-like[aria-pressed="true"] {
  color: #6049d8;
}
.question-like:focus-visible {
  outline: 2px solid #6852e8;
  outline-offset: 2px;
}
</style>