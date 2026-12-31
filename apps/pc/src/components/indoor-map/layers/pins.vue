<script setup lang="ts">
import { computed } from "vue";

import { DIRECTED_KINDS, KIND_LABEL } from "../constants";
import type { RenderShape } from "../geometry";
import { KIND_ICON } from "../icons";
import styles from "../index.module.scss";

const props = defineProps<{
  /** 已换算为米制的图元 */
  shapes: RenderShape[];
  /** 反向缩放倍数，等于 1 / k */
  inverse: number;
  /** 当前选中的图元 id，0 表示无 */
  selectedId: number;
  /**
   * 只做视觉、不接收点击。编辑器绘制时必须关掉：
   * 图标按钮会吞掉 pointerdown/click，落在图标上就画不出点。
   */
  inert?: boolean;
}>();

const emit = defineEmits<{
  select: [shape: RenderShape["shape"]];
}>();

/** 选中点位提到末尾，后渲染的按钮压住同级图标；持久层级由 `sort` 落库，这里只补回包未到的那一帧。 */
function raiseSelected(items: RenderShape[]): RenderShape[] {
  const index = items.findIndex((item) => item.shape.id === props.selectedId);
  if (index < 0 || index === items.length - 1) return items;
  const raised = items.slice();
  const picked = raised.splice(index, 1)[0];
  if (picked) raised.push(picked);
  return raised;
}

/** 点位图元用图标表达，polygon/segment 不进入图标层。 */
const pins = computed(() =>
  raiseSelected(props.shapes.filter((item) => item.geometry.type === "point"))
    .map((item) => {
      const anchor = item.geometry.points[0];
      // 只有有向图元才转图标：洗手间、服务台的图标转了没有意义，只会看起来是坏的。
      const directed = DIRECTED_KINDS.includes(item.shape.kind);
      return {
        id: item.shape.id,
        shape: item.shape,
        icon: KIND_ICON[item.shape.kind],
        title: item.shape.name.trim() || KIND_LABEL[item.shape.kind],
        left: `${anchor?.x ?? 0}px`,
        top: `${anchor?.y ?? 0}px`,
        scale: props.inverse,
        angle: directed ? item.geometry.angle : 0,
        directed,
        active: item.shape.id === props.selectedId
      };
    })
);
</script>

<template>
  <div :class="styles.pins">
    <button
      v-for="item in pins"
      :key="item.id"
      type="button"
      :class="[styles.pin, item.active && styles.pinActive, props.inert && styles.pinInert]"
      :style="{
        left: item.left,
        top: item.top,
        transform: `translate(-50%, -50%) scale(${item.scale}) rotate(${item.angle}deg)`
      }"
      :title="item.title"
      :disabled="props.inert"
      @click.stop="emit('select', item.shape)"
    >
      <component :is="item.icon" v-if="item.icon" aria-hidden="true" />
      <span v-else :class="styles.pinDot" aria-hidden="true" />
      <!-- 有向图元补一个指向箭头：图标本身旋转后已看不出「头」在哪，箭头给出明确的指向 -->
      <span v-if="item.directed" :class="styles.pinArrow" aria-hidden="true" />
    </button>
  </div>
</template>