import { useElementSize } from "@vueuse/core";
import { computed, ref, watch, type Ref } from "vue";

/** 画布变换：x/y 为像素平移，k 为缩放倍数（1 倍时 1 米 = 1 像素）。 */
export interface PanZoom {
  x: number;
  y: number;
  k: number;
}

const MIN_K = 0.2;
const MAX_K = 8;

/**
 * 室内地图平移缩放。世界坐标单位是米，容器内 1 单位 = 1 像素，整体靠 CSS transform 缩放。
 * 缩放锚点取光标位置而非容器中心：以中心为锚点会让用户想放大的地方跑出视野。
 */
export function useMapPanZoom(
  container: Ref<HTMLElement | null>,
  world: Ref<{ width: number; height: number }>
) {
  const state = ref<PanZoom>({ x: 0, y: 0, k: 1 });
  /** 上一次手势是否产生了位移，供点击处理判断「是拖拽还是点选」。 */
  const dragged = ref(false);

  const { width: boxWidth, height: boxHeight } = useElementSize(container);

  /**
   * 用 2D translate 而非 translate3d：translate3d 会把 viewport 提升为独立合成层，
   * 浏览器只按当前倍率栅格化一次位图，再放大就是位图拉伸，越放大越糊。
   * 2D 变换下矢量内容按最终缩放重新栅格化，任何倍率都清晰。
   */
  const transform = computed(
    () => `translate(${state.value.x}px, ${state.value.y}px) scale(${state.value.k})`
  );

  function clamp(value: number, min: number, max: number) {
    return Math.min(Math.max(value, min), max);
  }

  /** 整层铺满容器并居中，四周留 2.5% 边距。 */
  function fit() {
    const { width: W, height: H } = world.value;
    const cw = boxWidth.value;
    const ch = boxHeight.value;
    if (cw <= 0 || ch <= 0 || W <= 0 || H <= 0) return;
    const k = Math.min(cw / W, ch / H) * 0.95;
    state.value = { x: (cw - W * k) / 2, y: (ch - H * k) / 2, k };
  }

  watch(
    [boxWidth, boxHeight, () => world.value.width, () => world.value.height],
    fit,
    { immediate: true }
  );

  /** 把世界坐标点固定到容器像素 (px,py) 上并设为 k。 */
  function applyAt(px: number, py: number, k: number) {
    const prev = state.value.k;
    if (prev <= 0) return;
    const wx = (px - state.value.x) / prev;
    const wy = (py - state.value.y) / prev;
    state.value = { x: px - wx * k, y: py - wy * k, k };
  }

  function zoomAt(px: number, py: number, factor: number) {
    applyAt(px, py, clamp(state.value.k * factor, MIN_K, MAX_K));
  }

  function local(clientX: number, clientY: number) {
    const rect = container.value?.getBoundingClientRect();
    return { x: clientX - (rect?.left ?? 0), y: clientY - (rect?.top ?? 0) };
  }

  /** 屏幕坐标 → 世界米制坐标；编辑器绘制落点用，与渲染共用同一套变换。 */
  function toWorld(clientX: number, clientY: number) {
    const point = local(clientX, clientY);
    const k = state.value.k;
    if (k <= 0) return { x: 0, y: 0 };
    return { x: (point.x - state.value.x) / k, y: (point.y - state.value.y) / k };
  }

  function onWheel(event: WheelEvent) {
    event.preventDefault();
    const point = local(event.clientX, event.clientY);
    zoomAt(point.x, point.y, event.deltaY < 0 ? 1.12 : 1 / 1.12);
  }

  const pointers = new Map<number, { x: number; y: number }>();
  let pinchDistance = 0;
  let pinchK = 1;
  /** 按下时的落点与累计位移：拖拽判定要看总距离，逐帧增量会让慢速拖动漏判。 */
  let origin = { x: 0, y: 0 };
  const DRAG_THRESHOLD = 4;

  function move(e: PointerEvent) {
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (Math.hypot(e.clientX - origin.x, e.clientY - origin.y) > DRAG_THRESHOLD) {
      dragged.value = true;
    }
    if (pointers.size >= 2) {
      const list: { x: number; y: number }[] = [];
      for (const p of pointers.values()) list.push(p);
      const a = list[0];
      const b = list[1];
      if (!a || !b) return;
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchDistance <= 0) return;
      const mid = local((a.x + b.x) / 2, (a.y + b.y) / 2);
      applyAt(mid.x, mid.y, clamp(pinchK * (distance / pinchDistance), MIN_K, MAX_K));
      return;
    }
    state.value = { x: state.value.x + dx, y: state.value.y + dy, k: state.value.k };
  }

  function end(e: PointerEvent) {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinchDistance = 0;
    if (pointers.size === 0) {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    }
  }

  /** 在画布上按下即开始平移；拖拽与点选靠 dragged 区分。中键也算平移，绘制中要用它挪视野。 */
  function startPan(e: PointerEvent) {
    if (e.pointerType === "mouse" && e.button !== 0 && e.button !== 1) return;
    // 中键默认会触发浏览器自动滚动，必须拦掉，否则平移完页面跟着跳。
    if (e.button === 1) e.preventDefault();
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) {
      dragged.value = false;
      origin = { x: e.clientX, y: e.clientY };
    }
    if (pointers.size === 2) {
      const list: { x: number; y: number }[] = [];
      for (const p of pointers.values()) list.push(p);
      const a = list[0];
      const b = list[1];
      if (a && b) {
        pinchDistance = Math.hypot(a.x - b.x, a.y - b.y);
        pinchK = state.value.k;
      }
    }
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  }

  function zoomIn() {
    zoomAt(boxWidth.value / 2, boxHeight.value / 2, 1.3);
  }

  function zoomOut() {
    zoomAt(boxWidth.value / 2, boxHeight.value / 2, 1 / 1.3);
  }

  /** 把某个米制坐标点放到容器中心，用于定位高亮与搜索结果跳转。 */
  function centerOn(point: { x: number; y: number }, targetK?: number) {
    const cw = boxWidth.value;
    const ch = boxHeight.value;
    if (cw <= 0 || ch <= 0) return;
    const k = clamp(targetK ?? Math.max(state.value.k, 1.5), MIN_K, MAX_K);
    state.value = { x: cw / 2 - point.x * k, y: ch / 2 - point.y * k, k };
  }

  /** 比例尺：取当前缩放下约 80px 对应的整数米刻度。 */
  const scaleBar = computed(() => {
    const target = 80 / state.value.k;
    const steps = [1, 2, 5, 10, 20, 50, 100, 200, 500];
    const meters = steps.find((s) => s >= target) ?? steps[steps.length - 1] ?? 100;
    return { meters, px: meters * state.value.k };
  });

  return {
    state,
    transform,
    dragged,
    fit,
    zoomIn,
    zoomOut,
    centerOn,
    toWorld,
    onWheel,
    startPan,
    scaleBar
  };
}