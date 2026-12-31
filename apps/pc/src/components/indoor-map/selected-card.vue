<script setup lang="ts">
import type { map as MapModel } from "api/types";
import { computed } from "vue";

import { BOOTH_LABEL, KIND_LABEL, type BoothState } from "./constants";
import styles from "./index.module.scss";

const props = withDefaults(
  defineProps<{
    /** 当前选中的图元；null 时不渲染卡片 */
    shape: MapModel.Shape | null;
    /** 展位在时间窗内的状态；非展位为 null */
    boothState?: BoothState | null;
    /** 该展位的占用明细 */
    occupancies?: MapModel.Occupancy[];
  }>(),
  { boothState: null, occupancies: () => [] }
);

/** 图元名常与类型默认名相同（如「房间」），此时只显示一次，避免重复。 */
const label = computed(() => {
  const shape = props.shape;
  if (!shape) return { name: "", kind: "" };
  const name = shape.name.trim();
  const kind = KIND_LABEL[shape.kind];
  return name === kind ? { name, kind: "" } : { name: name || kind, kind };
});
</script>

<template>
  <aside v-if="shape" :class="styles.card">
    <header :class="styles.cardHead">
      <span :class="styles.cardName">{{ label.name }}</span>
      <span v-if="label.kind" :class="styles.cardKind">{{ label.kind }}</span>
    </header>
    <p v-if="boothState" :class="[styles.state, styles[boothState]]">
      {{ BOOTH_LABEL[boothState] }}
    </p>
    <p v-if="shape.note" :class="styles.note">{{ shape.note }}</p>
    <ul v-if="occupancies.length > 0" :class="styles.occupied">
      <li v-for="(row, index) in occupancies" :key="index">
        {{ [row.starts, row.ends].filter(Boolean).join(" 至 ") }}<span v-if="row.title"> · {{ row.title }}</span>
      </li>
    </ul>
  </aside>
</template>
