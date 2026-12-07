<script setup>
defineProps({ name: String, size: { type: Number, default: 18 } });

const icons = {
  screen: "M3 5h18v13H3z M8 22h8m-4-4v4",
  camera: "M3 6h12v12H3z M15 10l6-3v10l-6-3",
  layout: "M3 5h18v14H3z M12 11h6v5h-6z",
  mic: "M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0z M5 10v2a7 7 0 0 0 14 0v-2m-7 9v3m-3 0h6",
  micOff:
    "M3 3l18 18 M9 9v3a3 3 0 0 0 5 2m1-4V5a3 3 0 0 0-5.8-1 M5 10v2a7 7 0 0 0 10.1 6.3M19 11v1a7 7 0 0 1-.7 3M12 19v3m-3 0h6",
  expand: "M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6",
  shrink: "M3 9h6V3m6 0v6h6M9 21v-6H3m18 0h-6v6",
  broadcast:
    "M12 11v2m-4-4a5 5 0 0 0 0 6m8-6a5 5 0 0 1 0 6M5 6a9 9 0 0 0 0 12M19 6a9 9 0 0 1 0 12",
  stop: "M6 6h12v12H6z",
  speed: "M4 17a8 8 0 1 1 16 0M12 14l4-4M7 17h10",
  chat: "M4 5h16v12H10l-5 4v-4H4z M8 9h8m-8 4h5",
  send: "M3 4l18 8-18 8 4-8z M7 12h14",
  history: "M4 12a8 8 0 1 1 2.4 5.7 M4 7v5h5m3-4v4l3 2",
  back: "M19 12H5m7-7-7 7 7 7",
  info: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z M12 11v5m0-8v.1",
};
</script>

<template>
  <svg
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.75"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    <path :d="icons[name]" />
  </svg>
</template>

<style scoped>
svg {
  flex: 0 0 auto;
  vertical-align: middle;
}
</style>
