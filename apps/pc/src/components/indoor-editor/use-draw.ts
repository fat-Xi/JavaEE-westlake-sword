import type { map as MapModel } from "api/types";
import { computed, ref } from "vue";

import type { MeterPoint } from "../indoor-map/geometry";
import { doorSegment, nearestWall, snapPoint, type WorldSize } from "./use-snap";
import type { ToolSpec } from "./tools";

/** 一次绘制完成后交给编辑器的结果；几何仍是米制，落库前再换算百分比。 */
export interface DrawResult {
  kind: MapModel.ShapeKind;
  type: MapModel.GeometryType;
  points: MeterPoint[];
  /** 朝向角（度），仅楼梯/扶梯/入口这类有向点位图元带 */
  angle?: number;
}

interface DrawOptions {
  spec: () => ToolSpec;
  /** 点位工具的 kind，由工具条右侧的点位类型下拉决定 */
  pinKind: () => MapModel.ShapeKind;
  world: () => WorldSize;
  /** 网格吸附开关 */
  snap: () => boolean;
  /** 现有墙体（米制），门工具用来吸附最近墙段 */
  walls: () => MeterPoint[][];
  /** 门吸附容差（米），由调用方按当前缩放换算成固定屏幕像素 */
  wallTolerance: () => number;
  onComplete: (result: DrawResult) => void;
  /** 收尾条件不足时的反馈：静默丢弃已落点会让人以为工具坏了 */
  onReject?: (message: string) => void;
}

/** 两次落点吸附到同一网格时视为同一点，零长度线段后端会拒绝。 */
function samePoint(a: MeterPoint, b: MeterPoint) {
  return Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01;
}

/** 有向图元「拖出朝向」的判定阈值（屏幕像素）：米制阈值会随缩放漂移，手感必须按像素定。 */
const DIRECTED_THRESHOLD = 4;

/** 米制向量 → 朝向角（度，0-360，顺时针，0 指向 +x）。 */
function angleBetween(from: MeterPoint, to: MeterPoint): number {
  const deg = (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI;
  return Math.round(((deg % 360) + 360) % 360);
}

/**
 * 绘制状态机：idle → drawing → done。
 * 连续点击类工具把已落点存在 pending 里，双击结束；拖拽类工具只存拖拽起止点。
 * 墙体两种都支持：按住拖一段即落一段，单击则是「落一个锚点，下一段从这里起笔」。
 * 预览用虚线随光标走，落库在完成后交给编辑器即时保存。
 */
export function useDraw(options: DrawOptions) {
  const pending = ref<MeterPoint[]>([]);
  const cursor = ref<MeterPoint | null>(null);
  const dragStart = ref<MeterPoint | null>(null);
  const dragEnd = ref<MeterPoint | null>(null);
  /**
   * 墙体按住拖拽的单段：起点在按下时定住，终点随指针走。
   * 与 dragStart/dragEnd 分开存，是因为那两个是「拖出矩形」的语义，
   * 复用会让墙段预览被画成闭合矩形。
   */
  const wallDragStart = ref<MeterPoint | null>(null);
  const wallDragEnd = ref<MeterPoint | null>(null);
  /**
   * 有向图元（楼梯/扶梯/电梯/入口）的「按住定锚点、拖出朝向」手势。
   * 单独存而不复用 dragStart/dragEnd：那两个是拖出矩形的语义，
   * 复用会让预览被画成矩形，而这里要画的是从锚点指向光标的箭头。
   */
  const directedAnchor = ref<MeterPoint | null>(null);
  const directedAngle = ref(0);
  let directedPressX = 0;
  let directedPressY = 0;
  let directedMoved = false;
  /**
   * 墙体拖拽落墙后，浏览器还会再补一个 click。它的坐标取自 pointerup，
   * 与最后一次 pointermove 常有亚像素差异，直接放行会在刚落的墙尾再补一小段。
   */
  let swallowClick = false;

  const drawing = computed(
    () =>
      pending.value.length > 0 ||
      dragStart.value !== null ||
      wallDragStart.value !== null ||
      directedAnchor.value !== null
  );

  function snapAt(point: MeterPoint) {
    return snapPoint(point, options.world(), options.snap());
  }

  function reset() {
    pending.value = [];
    dragStart.value = null;
    dragEnd.value = null;
    wallDragStart.value = null;
    wallDragEnd.value = null;
    directedAnchor.value = null;
    directedMoved = false;
    // 松手在画布外时浏览器不补 click，残留的闸门会把下一次正常点击吞掉。
    swallowClick = false;
  }

  function complete(
    type: MapModel.GeometryType,
    kind: MapModel.ShapeKind,
    points: MeterPoint[],
    angle?: number
  ) {
    options.onComplete({ kind, type, points, angle });
  }

  /** 补一个末点；与上一个点重合时不补，避免产生零长度边。 */
  function appendPoint(point: MeterPoint) {
    const snapped = snapAt(point);
    const last = pending.value[pending.value.length - 1];
    if (last && samePoint(last, snapped)) return;
    pending.value = [...pending.value, snapped];
  }

  /** 落库：多边形需 ≥3 点，线段至少 2 点且两端不重合，否则视为误点丢弃。 */
  function commit() {
    const spec = options.spec();
    const points = pending.value;
    // 双击的第二下已落库并清空 pending，随后的 dblclick 会再收尾一次；
    // 空 pending 属「已经结束」，不能当成落点不足去报警。
    if (points.length === 0) {
      reset();
      return;
    }
    if (spec.geometry === "polygon" && points.length >= 3) {
      const head = points[0] as MeterPoint;
      const tail = points[points.length - 1] as MeterPoint;
      // 闭合时用户常点回起点，后端禁止首尾重复，落库前去掉尾点。
      const body = samePoint(head, tail) ? points.slice(0, -1) : points;
      if (body.length >= 3) {
        complete("polygon", spec.kind, body);
        reset();
        return;
      }
      options.onReject?.("至少需要 3 个不重合的顶点");
      reset();
      return;
    }
    if (spec.geometry === "polygon") {
      options.onReject?.("至少需要 3 个落点才能闭合");
      reset();
      return;
    }
    if (spec.geometry === "segment" && points.length >= 2) {
      const head = points[0] as MeterPoint;
      const tail = points[points.length - 1] as MeterPoint;
      if (!samePoint(head, tail)) complete("segment", spec.kind, [head, tail]);
    }
    // 墙体每落一点即时成段，pending 只剩当前锚点：此时收尾就是「这一段画完了」，
    // 属正常结束而非落点不足，不能弹提示去干扰用户。
    reset();
  }

  /**
   * 收尾（回车 / 双击 / 「完成」按钮 / 右键）：只落已落点，绝不按光标再补一个点。
   * 墙体每落一次点就即时成段，末点早已在已落库的段里；补点会凭空多出一段没人要的墙。
   * 四个入口共用这一条逻辑，行为必须一致——右键若额外补末点，就成了「同样想收尾，
   * 换个入口结果不同」，用户会以为多出来的那段是误操作留下的。
   */
  function finish() {
    if (options.spec().mode !== "click") return;
    commit();
  }

  /** 双击结束绘制：多边形闭合，墙体结束连续段。 */
  function handleDoubleClick() {
    if (options.spec().mode !== "click") return;
    finish();
  }

  /** 是否已有足够落点可以收尾；UI 用它决定「完成」按钮与提示是否出现。 */
  const canFinish = computed(() => {
    const spec = options.spec();
    if (spec.mode !== "click") return false;
    // 收尾只是「结束这一笔」，墙体有锚点、多边形够三个顶点就算可结束。
    if (spec.geometry === "segment") return pending.value.length >= 1;
    if (spec.geometry === "polygon") return pending.value.length >= 3;
    return false;
  });

  /** 点击落点（detail ≥ 2 是双击的第二下，跳过落点避免产生重合顶点）。 */
  function handleClick(point: MeterPoint, detail: number) {
    const spec = options.spec();
    if (swallowClick) {
      // 这一次 click 是刚才那次拖拽落墙的回声，不能当成新落点。
      swallowClick = false;
      return;
    }
    if (spec.mode === "click") {
      if (detail >= 2) {
        finish();
        return;
      }
      const snapped = snapAt(point);
      if (spec.value === "wall") {
        const last = pending.value[pending.value.length - 1];
        if (last) {
          if (!samePoint(last, snapped)) complete("segment", spec.kind, [last, snapped]);
          pending.value = [snapped];
          return;
        }
        pending.value = [snapped];
        return;
      }
      // 多边形落点同样必须去重：手抖在同一位置连点两下（间隔超过双击判定）会留下重合顶点，
      // 后端会直接拒绝这种多边形，用户只看到「新建失败」却看不出问题出在哪一顶点。
      appendPoint(point);
      return;
    }
    if (spec.mode !== "instant") return;
    // 双击的第二下 detail ≥ 2：点位与门是「点一下即落库」，不跳过会连续落两个重合图元，
    // 画布上看起来只有一个，属性面板与图元计数却多出一条，事后无法区分。
    if (detail >= 2) return;
    if (spec.value === "pin") {
      complete("point", options.pinKind(), [snapAt(point)]);
      return;
    }
    if (spec.value === "door") {
      const hit = nearestWall(point, options.walls(), options.wallTolerance());
      // 没有墙体时点击静默无响应，会让人以为工具失效。
      if (!hit) {
        options.onReject?.("附近没有墙体：请先在墙线旁点击");
        return;
      }
      const points = doorSegment(hit);
      if (points.length < 2) {
        options.onReject?.("这段墙太短，放不下门洞");
        return;
      }
      complete("segment", "DOOR", points);
    }
  }

  /**
   * 有向图元按下：锚点定在落点，朝向待指针拖动方向决定。
   * 与点位工具的差别只有「朝向」这一项：不拖动也落库（朝向取 0），
   * 拖动方向即朝向，松手才落库——这样单击与拖动两条路径都能用。
   */
  function handleDirectedDown(point: MeterPoint, clientX: number, clientY: number) {
    const spec = options.spec();
    if (spec.mode !== "directed") return;
    directedAnchor.value = snapAt(point);
    directedAngle.value = 0;
    directedPressX = clientX;
    directedPressY = clientY;
    directedMoved = false;
  }

  function handleDirectedMove(point: MeterPoint, clientX: number, clientY: number) {
    const anchor = directedAnchor.value;
    if (!anchor) return;
    const snapped = snapAt(point);
    cursor.value = snapped;
    if (!directedMoved) {
      if (Math.hypot(clientX - directedPressX, clientY - directedPressY) < DIRECTED_THRESHOLD) return;
      directedMoved = true;
    }
    // 吸附后起止重合说明拖回原点了，此时角度没有意义，保留上一次的有效角度。
    if (!samePoint(anchor, snapped)) directedAngle.value = angleBetween(anchor, snapped);
  }

  /** 有向图元松手：无论有没有拖出方向都落库，朝向缺省 0（指向楼层 +x）。 */
  function handleDirectedUp() {
    const spec = options.spec();
    if (spec.mode !== "directed") return;
    const anchor = directedAnchor.value;
    directedAnchor.value = null;
    directedMoved = false;
    if (!anchor) return;
    complete("point", spec.kind, [anchor], directedAngle.value);
  }

  /** 放弃有向图元手势：松手不落库，也不弹提示（与拖拽类工具一致）。 */
  function handleDirectedCancel() {
    directedAnchor.value = null;
    directedMoved = false;
  }

  /** 拖拽类工具的起点。 */
  function handleDown(point: MeterPoint) {
    if (options.spec().mode !== "drag") return;
    const snapped = snapAt(point);
    dragStart.value = snapped;
    dragEnd.value = snapped;
  }

  /**
   * 墙体按下：记下拖拽起点。
   * 墙体不属于 drag 模式（它还要支持连续点击接龙），所以单独开一条按住手势，
   * 按下时先不动 pending——没拖出长度就当成一次普通点击，交给 handleClick 落锚点。
   */
  function handleWallDown(point: MeterPoint) {
    const spec = options.spec();
    if (spec.mode !== "click" || spec.geometry !== "segment") return;
    // 新一次按下代表新一轮手势，上一次松手在画布外时残留的闸门必须先清。
    swallowClick = false;
    const snapped = snapAt(point);
    wallDragStart.value = snapped;
    wallDragEnd.value = snapped;
  }

  function handleMove(point: MeterPoint) {
    const snapped = snapAt(point);
    cursor.value = snapped;
    if (dragStart.value) dragEnd.value = snapped;
    if (wallDragStart.value) wallDragEnd.value = snapped;
  }

  /**
   * 墙体松开：拖出了长度就落一段墙，返回是否已成段。
   * 返回 false 表示没拖动（起止吸附到同一点），调用方应让随后的 click 正常落锚点，
   * 这样「按住拖一段」与「单击接龙」两条路径共用同一次按下，不会互相打架。
   */
  function handleWallUp() {
    const spec = options.spec();
    if (spec.mode !== "click" || spec.geometry !== "segment") return false;
    const start = wallDragStart.value;
    const end = wallDragEnd.value;
    wallDragStart.value = null;
    wallDragEnd.value = null;
    if (!start || !end || samePoint(start, end)) return false;
    // 已有锚点（上一次单击留下的笔头）时先补「锚点 → 按下点」这一段：
    // 按下前的预览线正是从锚点连到光标，补上它才能让落库结果与所见一致，
    // 也不会把用户已经点下的锚点静默丢掉。锚点就在按下点时无需补。
    const anchor = pending.value[pending.value.length - 1];
    if (anchor && !samePoint(anchor, start)) complete("segment", spec.kind, [anchor, start]);
    complete("segment", spec.kind, [start, end]);
    // 一次拖拽就是画完一段墙，随即结束这一笔：留着锚点会让预览线继续跟着鼠标走，
    // 看起来像还在绘制，用户会以为没落库。
    reset();
    // reset 会把这个闸门清掉，而松手后浏览器补的那次 click 还没到，必须重新关上。
    swallowClick = true;
    return true;
  }

  /**
   * 放弃墙体拖拽：只清拖拽起止点，已落库的墙段与锚点保留。
   * 拖到一半按右键或指针被系统夺走时走这里，不能让松手把半截墙落进库。
   */
  function handleWallCancel() {
    wallDragStart.value = null;
    wallDragEnd.value = null;
  }

  /** 拖拽类工具落点：面积过小视为误点，不产生图元。 */
  function handleUp() {
    const spec = options.spec();
    if (spec.mode !== "drag") return;
    const start = dragStart.value;
    const end = dragEnd.value;
    if (start && end && Math.abs(start.x - end.x) > 0.5 && Math.abs(start.y - end.y) > 0.5) {
      complete("polygon", spec.kind, [
        { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y) },
        { x: Math.max(start.x, end.x), y: Math.min(start.y, end.y) },
        { x: Math.max(start.x, end.x), y: Math.max(start.y, end.y) },
        { x: Math.min(start.x, end.x), y: Math.max(start.y, end.y) }
      ]);
    } else if (start) {
      // 只是点了一下没拖出面积，直接丢弃会像「工具没反应」。
      options.onReject?.("拖拽范围太小：请按住并拖出至少 0.5 米的矩形");
    }
    dragStart.value = null;
    dragEnd.value = null;
  }

  /**
   * 预览路径：连续点击类工具把已落点与光标连起来，拖拽类工具画矩形，
   * 墙体按住拖拽时画「锚点 → 按下点 → 当前点」的折线。
   */
  const preview = computed(() => {
    const spec = options.spec();
    if (dragStart.value && dragEnd.value) {
      const a = dragStart.value;
      const b = dragEnd.value;
      const points: MeterPoint[] = [
        { x: a.x, y: a.y },
        { x: b.x, y: a.y },
        { x: b.x, y: b.y },
        { x: a.x, y: b.y }
      ];
      return { points, closed: true };
    }
    const wallStart = wallDragStart.value;
    const wallEnd = wallDragEnd.value;
    // 还没挪动时不画零长度预览，交给下面的 pending 分支接着画锚点 → 光标的线。
    if (wallStart && wallEnd && !samePoint(wallStart, wallEnd)) {
      // 有锚点时把「锚点 → 按下点」也画出来：松手会把这一段一起落库，
      // 预览少了它就会出现「松手后凭空多一条墙」的错觉。
      const anchor = pending.value[pending.value.length - 1];
      const points =
        anchor && !samePoint(anchor, wallStart) ? [anchor, wallStart, wallEnd] : [wallStart, wallEnd];
      return { points, closed: false };
    }
    const head = pending.value;
    const tail = cursor.value;
    if (head.length === 0) return null;
    const last = head[head.length - 1] as MeterPoint;
    // 光标停在锚点上时不要拼出一个零长度的尾巴：刚拖完一段墙、光标正落在终点上。
    const points = tail && !samePoint(last, tail) ? [...head, tail] : head;
    if (points.length < 2) return null;
    return { points, closed: spec.geometry === "polygon" && points.length >= 3 };
  });

  /**
   * 撤回最后一个落点（绘制中按退格）。
   * 墙体只保留一个锚点，撤掉即结束当前连续段；多边形则少一条边。
   */
  function popPoint() {
    if (pending.value.length === 0) return false;
    pending.value = pending.value.slice(0, -1);
    return true;
  }

  /**
   * 有向图元的预览：锚点 + 当前朝向。没有拖动过时只画锚点本身，
   * 不给一根指向不明的箭头——光标可能停在任意位置，画出来会误导朝向。
   */
  const directedPreview = computed(() => {
    const anchor = directedAnchor.value;
    if (!anchor) return null;
    const rad = (directedAngle.value * Math.PI) / 180;
    // 箭头长度用米制固定值：它只是朝向指示，不参与落库，长短不影响结果。
    const length = 3;
    return {
      anchor,
      tip: { x: anchor.x + Math.cos(rad) * length, y: anchor.y + Math.sin(rad) * length },
      angle: directedAngle.value
    };
  });

  function handleLeave() {
    cursor.value = null;
  }

  return {
    pending,
    cursor,
    dragStart,
    dragEnd,
    wallDragStart,
    wallDragEnd,
    directedAnchor,
    directedAngle,
    drawing,
    preview,
    directedPreview,
    canFinish,
    reset,
    finish,
    popPoint,
    handleClick,
    handleDoubleClick,
    handleDown,
    handleWallDown,
    handleWallUp,
    handleWallCancel,
    handleDirectedDown,
    handleDirectedMove,
    handleDirectedUp,
    handleDirectedCancel,
    handleMove,
    handleUp,
    handleLeave
  };
}