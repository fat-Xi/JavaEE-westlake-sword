<script setup lang="ts">
import { computed, ref } from "vue";
import { useQuery } from "@tanstack/vue-query";
import { adminService } from "../../../api";

const eventId = ref(0);
const talkId = ref(0);
const { data: desk, isLoading, isError } = useQuery({
  queryKey: ["admin", "live-review"],
  queryFn: () => adminService.Desk(),
});
const talks = computed(() => desk.value?.talks.filter(t => t.event_id === eventId.value) ?? []);
const selected = computed(() => talks.value.find(t => t.id === talkId.value));
</script>

<template>
  <section class="panel review">
    <h2>直播审查</h2>
    <p v-if="isLoading">正在加载会议…</p>
    <p v-else-if="isError">会议加载失败，请刷新重试。</p>
    <p v-else-if="!desk?.events.length">暂无可审查的会议。</p>
    <template v-else>
      <p>选择会议和议程，进入直播间查看画面、弹幕和历史记录。</p>
      <label>会议
        <select v-model="eventId" @change="talkId = 0">
          <option :value="0">请选择会议</option>
          <option v-for="item in desk.events" :key="item.id" :value="item.id">{{ item.title }}</option>
        </select>
      </label>
      <label>议程
        <select v-model="talkId" :disabled="!talks.length">
          <option :value="0">{{ eventId && !talks.length ? "暂无议程" : "请选择议程" }}</option>
          <option v-for="talk in talks" :key="talk.id" :value="talk.id">{{ talk.title }}</option>
        </select>
      </label>
      <router-link v-if="selected" class="primary" :to="'/live/' + selected.id">进入直播审查 ↗</router-link>
    </template>
  </section>
</template>

<style scoped>
.review { display: grid; gap: 18px; padding: 28px; }
.review label { display: grid; gap: 8px; max-width: 560px; }
.review select { width: 100%; }
.review a { justify-self: start; padding: 10px 18px; border-radius: 10px; }
</style>
