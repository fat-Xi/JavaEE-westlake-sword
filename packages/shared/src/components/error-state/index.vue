<script setup lang="ts">
import { computed } from "vue";

import styles from "./index.module.scss";

const props = withDefaults(
  defineProps<{
    /** 错误 */
    error: Error | string | null | undefined;
    /** 忽略错误，不展示错误态 */
    disabled?: boolean;
    /** 是否显示按钮 */
    showBtn?: boolean;
    /** 按钮文本 */
    btnText?: string;
  }>(),
  {
    disabled: false,
    showBtn: true,
    btnText: "重试",
  },
);

const emit = defineEmits<{
  /** 点击错误态中的按钮 */
  btnClick: [];
}>();

/** 显示的错误文本 */
const errorText = computed(() => {
  if (props.error instanceof Error) return props.error.message;
  return props.error ?? "";
});

/** 点击错误态中的按钮 */
const handleBtnClick = () => {
  emit("btnClick");
};
</script>

<template>
  <el-result
    v-if="!props.disabled && errorText"
    :class="styles.root"
    icon="error"
    title="请求失败"
  >
    <template #sub-title>
      <el-text type="danger">{{ errorText }}</el-text>
    </template>
    <template v-if="showBtn" #extra>
      <el-button type="primary" @click="handleBtnClick">{{ btnText }}</el-button>
    </template>
  </el-result>
  <slot v-else />
</template>