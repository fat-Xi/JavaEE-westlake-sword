<script setup lang="ts">
defineProps({ down: Boolean, filled: Boolean });
</script>

<template>
  <i-mdi-thumb-down v-if="down && filled" aria-hidden="true" />
  <i-mdi-thumb-down-outline v-else-if="down" aria-hidden="true" />
  <i-mdi-thumb-up v-else-if="filled" aria-hidden="true" />
  <i-mdi-thumb-up-outline v-else aria-hidden="true" />
</template>
