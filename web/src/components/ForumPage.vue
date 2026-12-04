<script setup>
import { computed, ref, onMounted, onBeforeUnmount } from "vue";
const frame = ref(null),
  height = ref(800);
function receive(event) {
  if (
    event.origin !== location.origin ||
    event.source !== frame.value?.contentWindow
  )
    return;
  if (event.data?.type === "forum-height" && Number.isFinite(event.data.height))
    height.value = Math.max(300, Math.min(200000, event.data.height));
  if (event.data?.type === "forum-scroll" && Number.isFinite(event.data.top)) {
    const top =
      frame.value.getBoundingClientRect().top + window.scrollY + event.data.top;
    window.scrollTo({ top: Math.max(0, top - 110), behavior: "smooth" });
  }
}
onMounted(() => window.addEventListener("message", receive));
onBeforeUnmount(() => window.removeEventListener("message", receive));
const props = defineProps({
  mode: { type: String, default: "feed" },
  target: { type: Object, default: () => ({}) },
});
const src = computed(() => {
  const t = props.target;
  if (t.editId) return "/forum/index.html?edit=" + t.editId;
  if (t.postId)
    return (
      "/forum/index.html?post=" +
      t.postId +
      (t.commentId ? "&comment=" + t.commentId : "")
    );
  const post =
    props.mode === "mine"
      ? null
      : new URLSearchParams(location.search).get("forumPost");
  return (
    "/forum/index.html?" +
    (post ? "post=" + encodeURIComponent(post) : "view=" + props.mode)
  );
});
</script>
<template>
  <iframe
    ref="frame"
    class="forum-frame"
    :src="src + '&embedded=1'"
    :style="{ height: height + 'px' }"
    scrolling="no"
    title="热点广场"
  />
</template>
<style>
.forum-frame {
  width: 100%;
  overflow: hidden;
  border: 0;
  display: block;
  border-radius: 20px;
  background: #f2f6fb;
}
</style>
