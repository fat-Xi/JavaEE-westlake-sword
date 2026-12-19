<script setup lang="ts">
import styles from "./index.module.scss";

withDefaults(
  defineProps<{
    description?: string;
    detail?: string;
    image?: string;
    imageSize?: number;
  }>(),
  {
    description: "",
    detail: "",
    image: "",
    imageSize: 40,
  },
);

defineSlots<{
  extra?: () => unknown;
}>();
</script>

<template>
  <el-empty :image-size="imageSize" :class="styles.root">
    <template #image>
      <img v-if="image" :src="image" alt="" :class="styles.img" />
      <span v-else :class="styles.symbol">◇</span>
    </template>
    <template #description>
      <div v-if="description || detail" :class="styles.body">
        <div v-if="description" :class="styles.title">{{ description }}</div>
        <div v-if="detail" :class="styles.detail">{{ detail }}</div>
      </div>
    </template>
    <slot v-if="$slots.extra" name="extra" />
  </el-empty>
</template>