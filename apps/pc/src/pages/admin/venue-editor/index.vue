<script setup lang="ts">
import { useQuery } from "@tanstack/vue-query";
import { MAP_QUERY_KEY } from "api/query-key";
import { computed, ref } from "vue";
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter } from "vue-router";
import { ErrorState } from "shared";

import { mapService } from "../../../api";
import IndoorEditor from "../../../components/indoor-editor/index.vue";

import styles from "./index.module.scss";

const route = useRoute();
const router = useRouter();

/** 场馆 id 取自路由参数；非法参数按 0 处理，编辑器自身会渲染「没有指定场馆」空态。 */
const venueId = computed(() => Number(route.params.id) || 0);

/** 与 IndoorEditor 共用同一份场馆缓存，标题改名即时同步。 */
const { data: venue, error, refetch } = useQuery({
  queryKey: computed(() => [MAP_QUERY_KEY.VENUES, venueId.value]),
  queryFn: () => mapService.Venue(venueId.value),
  enabled: computed(() => venueId.value > 0)
});

const title = computed(() => (venue.value ? `${venue.value.name} · 馆内地图` : "馆内地图"));

const editor = ref<InstanceType<typeof IndoorEditor> | null>(null);

function back() {
  router.push({ name: "admin-venues" });
}

/**
 * 属性面板里的草稿只有在离开路由前拦一次才有救。
 * 编辑器卸载时再提示属于「已经跳走了才告知」，用户没有回头路，
 * 故由承载页面在守卫里先确认，取消就原地不动。
 * 换场馆（同一路由换 id）会复用组件、走 update 而非 leave，同样要拦。
 */
onBeforeRouteLeave(async () => (await editor.value?.confirmLeave()) ?? true);
onBeforeRouteUpdate(async () => (await editor.value?.confirmLeave()) ?? true);
</script>

<template>
  <div :class="styles.heading">
    <div>
      <span :class="styles.eyebrow">INDOOR MAP</span>
      <h1>{{ title }}</h1>
    </div>
    <el-button @click="back()">← 返回场馆库</el-button>
  </div>

  <ErrorState :error="error" @btn-click="refetch()">
    <section :class="styles.panel">
      <IndoorEditor ref="editor" :venue-id="venueId" />
    </section>
  </ErrorState>
</template>