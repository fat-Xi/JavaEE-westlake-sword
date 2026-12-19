<script setup lang="ts">
import { refDebounced } from "@vueuse/core";
import { computed, toRef } from "vue";

import styles from "./index.module.scss";

const props = withDefaults(
  defineProps<{
    /** 加载图标下方的文本 */
    text?: string;
    /** 是否正在加载 */
    loading: boolean;
    /** 加载状态从 false 变为 true 持续多少毫秒后，视觉上才显示遮罩。为 0 则立即显示 */
    delay?: number;
    /** 是否阻断与被遮罩内容的交互 */
    modal?: boolean;
  }>(),
  {
    text: "",
    delay: 0,
    modal: true,
  },
);

defineSlots<{
  default?: () => unknown;
  text?: () => unknown;
}>();

/** 遮罩是否视觉上可见 */
const isOverlayVisible = refDebounced(
  toRef(() => props.loading),
  computed(() => (props.loading ? props.delay : 0)),
);
</script>

<template>
  <div :class="styles.root">
    <slot />
    <div
      :class="styles.overlay"
      :style="{
        pointerEvents: props.loading && props.modal ? undefined : 'none',
        opacity: isOverlayVisible ? undefined : '0',
      }"
    >
      <div :class="styles.body" role="status" aria-live="polite">
        <span :class="styles.icon" aria-hidden="true" />
        <span v-if="$slots.text || text" :class="styles.label">
          <slot name="text">{{ text }}</slot>
        </span>
      </div>
    </div>
  </div>
</template>