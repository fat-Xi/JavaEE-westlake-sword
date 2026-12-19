<script setup lang="ts">
import styles from "./index.module.scss";

defineProps<{
  label: string;
  value: string | number;
  detail?: string;
}>();
</script>

<template>
  <el-card :class="styles.card" shadow="never">
    <el-text :class="styles.label" size="small">{{ label }}</el-text>
    <div :class="styles.value">{{ value }}</div>
    <el-text v-if="detail" :class="styles.detail" size="small">{{ detail }}</el-text>
  </el-card>
</template>