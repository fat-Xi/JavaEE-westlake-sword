<script setup lang="ts">
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { MAP_QUERY_KEY } from "api/query-key";
import type { map as MapModel } from "api/types";
import type { UploadFile } from "element-plus";
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import { EmptyState, ErrorState, LoadingContainer } from "shared";
import CheckIcon from "~icons/mdi/check";
import CopyIcon from "~icons/mdi/content-copy";
import DeleteIcon from "~icons/mdi/delete-outline";
import EyeIcon from "~icons/mdi/eye";
import EyeOffIcon from "~icons/mdi/eye-off";
import FitIcon from "~icons/mdi/fit-to-page-outline";
import GridIcon from "~icons/mdi/grid";
import GridOffIcon from "~icons/mdi/grid-off";
import ImageEditIcon from "~icons/mdi/image-edit-outline";
import ImageMinusIcon from "~icons/mdi/image-remove-outline";
import ImagePlusIcon from "~icons/mdi/image-plus";
import MagnetIcon from "~icons/mdi/magnet";
import PreviewIcon from "~icons/mdi/monitor-eye";
import ZoomInIcon from "~icons/mdi/magnify-plus-outline";
import ZoomOutIcon from "~icons/mdi/magnify-minus-outline";
import RedoIcon from "~icons/mdi/redo";
import UndoIcon from "~icons/mdi/undo";

import { mapService } from "../../api";
import { DIRECTED_KINDS, KIND_LABEL, type BoothState } from "../indoor-map/constants";
import {
  polygonPath,
  segmentPath,
  type MeterPoint,
  type RenderShape
} from "../indoor-map/geometry";
import BackdropLayer from "../indoor-map/layers/backdrop.vue";
import GeometryLayer from "../indoor-map/layers/geometry.vue";
import LabelsLayer from "../indoor-map/layers/labels.vue";
import PinsLayer from "../indoor-map/layers/pins.vue";
import { useBuildingFloors, useFloorData } from "../indoor-map/use-floor-data";
import { useMapPanZoom } from "../indoor-map/use-map-pan-zoom";
import IndoorMapPanel from "../indoor-map-panel/index.vue";
import type { FootprintArea } from "../amap-view/footprint";
import { footprintMetrics, footprintPointsOf, insideFootprint } from "../amap-view/footprint";
import FootprintPicker from "./footprint-picker/index.vue";
import {
  angleOfGeometry,
  hitTest,
  KIND_DEFAULT_NAME,
  toShapeGeometry,
  withGeometryAngle
} from "./geometry";
import { DEFAULT_PIN_KIND, PIN_KINDS, SELECT_SPEC, TOOLS, type DrawTool } from "./tools";
import { useDraw, type DrawResult } from "./use-draw";
import { useHistory } from "./use-history";
import { doorSegment, GRID_STEP, nearestWall, type WorldSize } from "./use-snap";

import styles from "./index.module.scss";

const props = defineProps<{
  /** 要编辑的场馆 id；0 表示路由参数缺失或非法（独立页 `admin-venues-map` 才会出现） */
  venueId: number;
}>();

const queryClient = useQueryClient();

/** 底图文件上限，与后端 MapApi 校验保持一致。 */
const IMAGE_LIMIT = 5 * 1024 * 1024;
const CANVAS_HEIGHT = "520px";
/** 预览画布高度：比编辑画布略高，2D/3D 都需要足够纵向空间看清分层。 */
const PREVIEW_HEIGHT = "560px";

const buildingsQuery = useQuery({
  queryKey: computed(() => [MAP_QUERY_KEY.BUILDINGS, props.venueId]),
  queryFn: () => mapService.Buildings(props.venueId),
  enabled: computed(() => props.venueId > 0)
});

/** 场馆坐标用作轮廓描点时的卫星底图中心。 */
const venueQuery = useQuery({
  queryKey: computed(() => [MAP_QUERY_KEY.VENUES, props.venueId]),
  queryFn: () => mapService.Venue(props.venueId),
  enabled: computed(() => props.venueId > 0)
});

const buildings = computed<MapModel.Building[]>(() => buildingsQuery.data.value ?? []);

/** 描轮廓时把同场馆的其他建筑作为空间参照；正在编辑的那栋要排除，否则会和当前描点混淆。 */
const neighborAreas = computed<FootprintArea[]>(() =>
  buildings.value
    .filter((item) => item.id !== editingBuilding.value?.id)
    .map((item) => ({ id: item.id, name: item.name, points: footprintPointsOf(item.footprint) }))
    .filter((item) => item.points.length >= 3)
);
const buildingId = ref(0);
const building = computed<MapModel.Building | null>(
  () => buildings.value.find((item) => item.id === buildingId.value) ?? null
);

const buildingIdRef = computed(() => buildingId.value);
const floorsQuery = useBuildingFloors(buildingIdRef);
const floors = computed<MapModel.Floor[]>(() => floorsQuery.floors.value);

/** 加载中不能落到「还没有建筑/楼层」的空态：那会让人以为数据丢了并顺手点新建。 */
const buildingsLoading = computed(() => props.venueId > 0 && buildingsQuery.isLoading.value);
const floorsLoading = computed(() => buildingId.value > 0 && floorsQuery.isLoading.value);

const floorId = ref(0);
const floorIdRef = computed(() => floorId.value);

const { floor, shapes, renderShapes, world, isLoading, error, refetch } = useFloorData(floorIdRef);

/** 建筑与楼层就绪后落到首个可用项；缓存温热时首帧已非空，故必须 immediate。 */
watch(
  buildings,
  (list) => {
    // 当前建筑已不在列表里（切场馆、被删）时必须换到首个建筑，
    // 否则下拉框显示空值、楼层列表却还在拉旧建筑的楼层。
    if (!list.some((item) => item.id === buildingId.value)) {
      buildingId.value = list[0]?.id ?? 0;
    }
  },
  { immediate: true }
);

watch(
  floors,
  (list) => {
    if (!list.some((item) => item.id === floorId.value)) {
      floorId.value = list[0]?.id ?? 0;
    }
  },
  { immediate: true }
);

/**
 * 被取消的变更要把控件值退回去，watcher 得认出「这次回调是自己刚退回来的」，
 * 否则退回本身会再触发一轮，把确认框叠成第二个。
 */
let buildingRestoring = false;
let floorRestoring = false;
let toolRestoring = false;
/**
 * 切建筑 / 换场馆会整块重置会话（楼层归零、选中清空）。
 * 这一窗口内的楼层变化属于同一次变更的余波，不能再单独问一次「放弃属性修改」。
 */
let sessionSwitchPending = false;
/**
 * 切换编辑对象期间冻结表单回填。
 * 楼层一换，图元数据立刻换成新楼层的，`selectedShape` 变 null 会让 fillForm 回填空表单——
 * 此时确认框还没被点，草稿就已经没了；用户点「取消」退回楼层后，旧图元数据回来又按已保存值
 * 回填一次，草稿同样回不来。冻结到本次切换尘埃落定，草稿才能原样留到用户决定之后。
 */
let formFrozen = false;

/** 切换被取消、数据已回到原图元时解冻；数据还在途中则继续冻结，交给 fillForm 认出原图元后再解冻。 */
function thawFormIfRestored() {
  if (selectedShape.value?.id === formLoaded.id) formFrozen = false;
}

/**
 * 切建筑等于换了一份编辑对象：楼层会归零、会话会重置，属性面板里的草稿无处安放。
 * 名字 / 备注 / 朝向是用户一个字一个字敲的成本，故丢弃前先确认；
 * 取消则把建筑与楼层一起退回原值，草稿与选中态原样留着继续编辑。
 */
watch(buildingId, async (_next, prev) => {
  if (buildingRestoring) {
    buildingRestoring = false;
    return;
  }
  const floorBefore = floorId.value;
  sessionSwitchPending = true;
  // 建筑一换，楼层会被连带重置，图元数据整批换掉；冻结回填，等用户的决定落地再同步。
  formFrozen = true;
  if (!(await takeDropFormDraft())) {
    sessionSwitchPending = false;
    // 退回期间建筑与楼层两条 watcher 都会重跑一遍，靠这两个标志吞掉自己造成的回声。
    buildingRestoring = true;
    floorRestoring = true;
    buildingId.value = prev;
    floorId.value = floorBefore;
    await nextTick();
    buildingRestoring = false;
    floorRestoring = false;
    // 建筑一换，楼层归零已经把选中态清掉了（那次在会话窗口内、不单独再问）。
    // 退回建筑后要把选中态一并还原：草稿还在表单里，但面板停在「未选中图元」，
    // 用户看到的就是「改的东西没了」，等于白留。走 restoreFormSelection 让 fillForm
    // 认出这是「保留草稿」的退回动作，不按已保存值覆盖。
    restoreFormSelection();
    // 图元数据要等旧楼层重新拉回才算真的回来；还没回来就保持冻结，草稿才不会被已保存值盖掉。
    thawFormIfRestored();
    return;
  }
  // 新建筑的楼层列表可能已经先一步就绪（缓存温热时 floors 的 watcher 会抢先落到首个楼层），
  // 这里再无条件归零就会把那个有效楼层抹掉：下拉框停在空值、画布跟着变空白。
  // 故落到新建筑的可用楼层，楼层还没拉到才归零，交给 floors 的 watcher 兜底。
  floorId.value = floors.value[0]?.id ?? 0;
  resetEditorSession();
  sessionSwitchPending = false;
  formFrozen = false;
  await fillForm(selectedShape.value);
});

const canvas = ref<HTMLElement | null>(null);
const panZoom = useMapPanZoom(canvas, world);
const { transform, zoomIn, zoomOut, fit, onWheel, startPan, dragged, scaleBar } = panZoom;

const inverse = computed(() => 1 / panZoom.state.value.k);

/**
 * 命中容差按当前缩放换算成米：目标始终是「屏幕上约 6px / 14px」。
 * 若固定成米制数值，缩小到 0.2 倍时 1 米只剩 0.2 像素，墙体细到点不中。
 */
const hitTolerance = computed(() => 6 * inverse.value);
const pinHitTolerance = computed(() => 14 * inverse.value);

/** 门吸附容差：目标同样是屏幕上约 20px，固定米制容差缩小后会吸附到很远的墙。 */
const wallTolerance = computed(() => 20 * inverse.value);

const imageShown = ref(true);

/* ==================== 撤销 / 重做 ==================== */

const history = useHistory();

/**
 * 编辑会话代号：切场馆/切建筑时递增。
 * 写请求在途期间会话被重置，其回包不能再往已清空的历史栈里压条目——
 * 那条条目记的是旧建筑的楼层，撤销时会被楼层兜底弹回，提示成功却什么都没发生。
 */
const sessionToken = ref(0);

/**
 * 图元 id 的可变引用：撤销「新建」后再重做，后端会分配新 id，
 * 后续历史条目必须跟着改指，否则会打到已删除的旧 id 上。
 */
const shapeRefs = new Map<number, { id: number }>();

function shapeRef(id: number) {
  const known = shapeRefs.get(id);
  if (known) return known;
  for (const ref of shapeRefs.values()) if (ref.id === id) return ref;
  const ref = { id };
  shapeRefs.set(id, ref);
  return ref;
}

/** 图元 → 写接口请求体；撤销与重做都用它还原现场。 */
function shapeInputOf(shape: MapModel.Shape): MapModel.ShapeInput {
  return {
    floorId: shape.floor_id,
    kind: shape.kind,
    name: shape.name,
    geometry: shape.geometry,
    availability: shape.availability,
    note: shape.note
  };
}

function historyCreate(payload: MapModel.ShapeInput, id: number, label: string) {
  const ref = shapeRef(id);
  const floor = payload.floorId;
  const inView = () => floor === floorId.value;
  history.push({
    label,
    floorId: floor,
    undo: async () => {
      await mapService.DeleteShape(ref.id);
      if (inView()) selectedId.value = 0;
      await invalidateFloorOf(floor);
    },
    redo: async () => {
      const created = await mapService.CreateShape(payload);
      ref.id = created.id;
      if (inView()) selectedId.value = ref.id;
      await invalidateFloorOf(floor);
    }
  });
}

function historyDelete(payload: MapModel.ShapeInput, id: number, label: string) {
  const ref = shapeRef(id);
  const floor = payload.floorId;
  const inView = () => floor === floorId.value;
  history.push({
    label,
    floorId: floor,
    undo: async () => {
      const created = await mapService.CreateShape(payload);
      ref.id = created.id;
      if (inView()) selectedId.value = ref.id;
      await invalidateFloorOf(floor);
    },
    redo: async () => {
      await mapService.DeleteShape(ref.id);
      if (inView()) selectedId.value = 0;
      await invalidateFloorOf(floor);
    }
  });
}

function historyUpdate(
  before: MapModel.ShapeInput,
  after: MapModel.ShapeInput,
  id: number,
  label: string
) {
  const ref = shapeRef(id);
  const floor = before.floorId;
  history.push({
    label,
    floorId: floor,
    undo: async () => {
      await mapService.UpdateShape(ref.id, before);
      await invalidateFloorOf(floor);
    },
    redo: async () => {
      await mapService.UpdateShape(ref.id, after);
      await invalidateFloorOf(floor);
    }
  });
}

/**
 * 批量新建压成一条历史。
 * 自动生成的一圈外墙是一个整体动作：逐条压栈会让一次撤销只拆掉一条边，
 * 用户得连按四次才能退回建楼前的状态，重做同理。
 */
function historyCreateBatch(
  items: { id: number; payload: MapModel.ShapeInput }[],
  floor: number,
  label: string
) {
  if (items.length === 0) return;
  const entries = items.map((item) => ({ ref: shapeRef(item.id), payload: item.payload }));
  const inView = () => floor === floorId.value;
  history.push({
    label,
    floorId: floor,
    undo: async () => {
      for (const entry of entries) await mapService.DeleteShape(entry.ref.id);
      if (inView()) selectedId.value = 0;
      await invalidateFloorOf(floor);
    },
    redo: async () => {
      for (const entry of entries) {
        const created = await mapService.CreateShape(entry.payload);
        entry.ref.id = created.id;
      }
      await invalidateFloorOf(floor);
    }
  });
}

async function doUndo() {
  if (!history.canUndo.value) return;
  // 位置已发出、回包未到：这条移动还没进历史栈，撤销会先回退上一条，
  // 等移动回包再把「移动图元」压栈并清空重做分支，刚做的那次撤销就被吞掉了。
  // 记下意图、等落地再执行，用户不必读提示也不必重按一次。
  if (historyLocked.value) {
    pendingHistoryIntent.value = "undo";
    return;
  }
  // 手势未落定就撤历史，会让「刚撤完的那一步」和「随后松手落库的这一步」互相踩：
  // 拖拽移动退回原位（尚未落库）、拖拽绘制直接放弃，两者都不该被历史记录覆盖。
  // 走 abortGesture 而不是直接 cancelDrawing：工具栏的撤销/重做按钮在绘制中同样可点，
  // 草稿会因「撤到别的楼层」而必须丢弃，静默清掉会让人以为那些落点还在。
  abortGesture();
  // 先把视图切到该条目所属楼层，否则操作生效了用户却停在别的层，看起来像什么都没发生。
  const floor = history.undoFloor.value;
  if (floor > 0 && floor !== floorId.value) floorId.value = floor;
  try {
    const label = await history.undo();
    if (label) ElMessage.success(`已撤销：${label}`);
  } catch (err) {
    ElMessage.error((err as Error).message);
  }
}

async function doRedo() {
  if (!history.canRedo.value) return;
  // 与 doUndo 同源：回包会压栈并清空重做分支，记下意图等落地再执行。
  if (historyLocked.value) {
    pendingHistoryIntent.value = "redo";
    return;
  }
  // 走 abortGesture 而不是直接 cancelDrawing：工具栏的撤销/重做按钮在绘制中同样可点，
  // 草稿会因「撤到别的楼层」而必须丢弃，静默清掉会让人以为那些落点还在。
  abortGesture();
  const floor = history.redoFloor.value;
  if (floor > 0 && floor !== floorId.value) floorId.value = floor;
  try {
    const label = await history.redo();
    if (label) ElMessage.success(`已重做：${label}`);
  } catch (err) {
    ElMessage.error((err as Error).message);
  }
}

/* ==================== 选择与拖拽平移 ==================== */

const selectedId = ref(0);
const selectedShape = computed<MapModel.Shape | null>(
  () => shapes.value.find((item) => item.id === selectedId.value) ?? null
);

interface MoveState {
  id: number;
  origin: MeterPoint;
  /** 按下时的屏幕坐标：拖拽判定必须用像素距离，米制阈值会随缩放漂移。 */
  pressX: number;
  pressY: number;
  points: MeterPoint[];
  moved: boolean;
}

/**
 * 拖拽移动的启动阈值（屏幕像素）。
 * 若用米制阈值，高倍缩放下 1 像素抖动就超过阈值，
 * 一次「点选」会被当成拖拽：图元莫名跳一下、还多出一条历史。
 */
const MOVE_THRESHOLD = 4;

const moving = ref<MoveState | null>(null);
const movingPoints = ref<MeterPoint[]>([]);
/**
 * 松手到服务端回包之间仍要按临时坐标渲染：
 * 立刻清掉覆盖会让图元先弹回原位、再跳到新位置，一次拖拽看到两次跳变。
 */
const committedMove = ref<{ id: number; points: MeterPoint[] } | null>(null);

/**
 * 属性保存 / 删除请求在途时锁定的图元 id 集合。
 * UpdateShape 是整条图元覆盖：保存带的是「点保存那一刻」的几何，
 * 若此时又拖拽落库，两条请求谁后到谁赢，先到的那次改动就被静默抹掉。
 * 故写请求在途的图元一律不接受第二种写操作，直到回包落地。
 * 用集合而非单值：保存 A 期间切到 B 再保存，单值会被 B 覆盖，
 * A 回包清零后 B 的锁也跟着消失。
 */
const savingShapeIds = ref<Set<number>>(new Set());
const removingShapeIds = ref<Set<number>>(new Set());

/**
 * 本层 / 本栋的未到期占用。
 * 后端 lockCheck 只在四处拦截（改几何 / 删图元 / 删楼层 / 删建筑），
 * 前端拿到同一份占用数据，才能把「哪些操作此刻不可用」用禁用态与原因串表达出来，
 * 而不是让用户画完点删除才收到一句拒绝。
 * 查询上界取足够远的未来，与 lockCheck 的「只看 ends>NOW()」同源：
 * 默认的一年窗会把更远的占用漏掉，前端就会放行一次注定被后端拒掉的操作。
 */
const OCCUPANCY_TO = "2999-01-01T00:00:00";

const floorOccupanciesQuery = useQuery({
  queryKey: computed(() => [MAP_QUERY_KEY.OCCUPANCIES, "floor", floorId.value]),
  queryFn: () => mapService.Occupancies({ floorId: floorId.value, to: OCCUPANCY_TO }),
  enabled: computed(() => floorId.value > 0),
  staleTime: 30_000
});

const buildingOccupanciesQuery = useQuery({
  queryKey: computed(() => [MAP_QUERY_KEY.OCCUPANCIES, "building", buildingId.value]),
  queryFn: () => mapService.Occupancies({ buildingId: buildingId.value, to: OCCUPANCY_TO }),
  enabled: computed(() => buildingId.value > 0),
  staleTime: 30_000
});

const floorOccupancies = computed<MapModel.Occupancy[]>(() =>
  (floorOccupanciesQuery.data.value ?? []).filter((row) => row.status === "EFFECTIVE")
);

const buildingOccupancies = computed<MapModel.Occupancy[]>(() =>
  (buildingOccupanciesQuery.data.value ?? []).filter((row) => row.status === "EFFECTIVE")
);

/** 本层被未到期占用锁住几何的图元 id：画布着色与写操作禁用共用这一份集合。 */
const occupiedShapeIds = computed(
  () => new Set(floorOccupancies.value.map((row) => row.shape_id))
);

/** 占用的一句话标识：有会议名就带上，只有时段时只写时段。 */
function occupancyLabel(row: MapModel.Occupancy): string {
  return [row.title, occupancyWhen(row)].filter(Boolean).join(" ");
}

/** 本层存在未到期占用时删层会被后端拒绝，前端先把原因摆出来。 */
const floorOccupiedReason = computed(() => {
  const rows = floorOccupancies.value;
  if (rows.length === 0) return "";
  const first = rows[0];
  const which = first ? occupancyLabel(first) : "";
  return `本层有 ${rows.length} 条未到期展位占用${which ? `（${which}）` : ""}，需先解除占用或等待到期`;
});

/** 本栋任一楼层存在未到期占用时删建筑会被后端拒绝，同理先摆原因。 */
const buildingOccupiedReason = computed(() => {
  const rows = buildingOccupancies.value;
  if (rows.length === 0) return "";
  const first = rows[0];
  const which = first ? occupancyLabel(first) : "";
  return `本栋有 ${rows.length} 条未到期展位占用${which ? `（${which}）` : ""}，需先解除占用或等待到期`;
});

/** 「2026-12-31T09:00:00」→「12-31 09:00」：明细只用来让人认出是哪条占用。 */
function occupancyWhen(row: MapModel.Occupancy): string {
  const from = `${row.starts.slice(5, 10)} ${row.starts.slice(11, 16)}`;
  const to = `${row.ends.slice(5, 10)} ${row.ends.slice(11, 16)}`;
  return `${from} — ${to}`;
}

/** 选中图元的占用明细：属性面板据此说清「被谁占着」，不必让用户自己去审核页翻。 */
const selectedOccupancies = computed(() =>
  selectedId.value === 0
    ? []
    : floorOccupancies.value.filter((row) => row.shape_id === selectedId.value)
);

/** 占用明细的一行文案：有会议名时带上会议名，只有时段时只写时段。 */
const selectedOccupancyText = computed(() =>
  selectedOccupancies.value
    .map((row) => [row.title, occupancyWhen(row)].filter(Boolean).join(" "))
    .join("；")
);

/** 该图元是否被未到期占用锁住几何；被锁时返回给用户看的原因，空闲返回空串。 */
function shapeOccupiedReason(id: number): string {
  const rows = floorOccupancies.value.filter((row) => row.shape_id === id);
  if (id <= 0 || rows.length === 0) return "";
  const first = rows[0];
  const which = first ? `${first.title ? `「${first.title}」` : ""}${occupancyWhen(first)}` : "";
  return `该图元存在 ${rows.length} 条未到期占用${which ? `（${which}）` : ""}，需先解除占用或等待到期`;
}

/**
 * 删除 / 拖拽移动 / 改几何的完整约束：写请求在途，或图元被未到期占用锁住几何。
 * 只改名称 / 备注 / 可用状态不受占用限制（后端仅在几何或类型变更时 lockCheck），
 * 故保存属性另走 selectedSaveBlockedReason，不共用这一条。
 */
function shapeEditBlockedReason(id: number): string {
  return shapeBusyReason(id) || shapeOccupiedReason(id);
}
/**
 * 拖拽移动请求在途的图元 id 集合。
 * 不能复用 committedMove 作占用判据：切楼层/切工具时 cancelMove 会撤掉临时覆盖，
 * 而请求仍在飞行，此时「位置正在保存」的锁随覆盖一起消失，撤销/重做会被放行，
 * 回包再压栈并清空重做分支，刚做的那次撤销就无从重做。
 * 也不能只留一个 id：A 的移动还在飞行时用户可以去拖 B，单值会被 B 覆盖，
 * A 回包清零后 B 的锁也跟着没了。
 */
const savingMoveIds = ref<Set<number>>(new Set());

/** 某图元当前是否被写请求占用；被占用时返回给用户看的原因，空闲返回空串。 */
function shapeBusyReason(id: number): string {
  if (id <= 0) return "";
  // 楼层/建筑正在删除：其下的图元随时会被级联抹掉，此刻任何写请求要么拿到 404，
  // 要么「成功」了却在随后的级联里一起消失，用户只看到一句成功提示。
  if (structureWritePending.value) return "楼层/建筑正在删除，请稍候";
  if (removingShapeIds.value.has(id)) return "图元正在删除，请稍候";
  if (savingMoveIds.value.has(id)) return "图元位置正在保存，请稍候";
  if (committedMove.value?.id === id) return "图元位置正在保存，请稍候";
  if (savingShapeIds.value.has(id)) return "图元属性正在保存，请稍候";
  return "";
}


const moveOverride = computed<{ id: number; points: MeterPoint[] } | null>(() => {
  const state = moving.value;
  if (state) return { id: state.id, points: movingPoints.value };
  return committedMove.value;
});

/**
 * 朝向草稿的实时预览：属性面板里改角度时画布立刻跟着转，
 * 保存才落库——否则用户只能靠数字猜朝向，改完还得回画布确认。
 */
const anglePreview = computed<{ id: number; angle: number } | null>(() => {
  const target = selectedShape.value;
  if (!target || !DIRECTED_KINDS.includes(target.kind)) return null;
  const saved = angleOfGeometry(target.geometry);
  if (form.angle === saved) return null;
  return { id: target.id, angle: form.angle };
});

/** 拖拽中的图元用临时坐标覆盖，松手保存成功后才以服务端数据为准。 */
const displayShapes = computed<RenderShape[]>(() => {
  const override = moveOverride.value;
  const angle = anglePreview.value;
  if (!override && !angle) return renderShapes.value;
  return renderShapes.value.map((item) => {
    if (override && item.shape.id === override.id) {
      return {
        shape: item.shape,
        geometry: { type: item.geometry.type, points: override.points, angle: item.geometry.angle }
      };
    }
    if (angle && item.shape.id === angle.id) {
      return {
        shape: item.shape,
        geometry: { type: item.geometry.type, points: item.geometry.points, angle: angle.angle }
      };
    }
    return item;
  });
});

/**
 * 选中图元。这里不做「再点一次取消选中」的切换：
 * 画布上按下即选中、点空白处才取消，图标点选若用切换会出现两套相反的手感。
 * 选中同时把该图元落到同级最上层并落库：取消选中后仍留在上面，与新元素同一规则。
 */
function selectShape(id: number) {
  selectedId.value = id;
  raiseToTop(id);
}

/** 同一渲染组（多边形 / 线段 / 点位）内，该图元是否已经是最后一项（= 最上层）。 */
function isTopOfGroup(id: number): boolean {
  const rendered = renderShapes.value.find((item) => item.shape.id === id);
  if (!rendered) return true;
  const group = renderShapes.value.filter(
    (item) => item.geometry.type === rendered.geometry.type
  );
  return group[group.length - 1]?.shape.id === id;
}

/**
 * 置顶落库：sort 改成同层最大值 +1。
 * 不落库的话，选中期间靠渲染层临时提序看着像置顶，一点空白取消选中就退回原位被压住。
 */
async function raiseToTop(id: number) {
  if (id <= 0 || isTopOfGroup(id)) return;
  const rendered = renderShapes.value.find((item) => item.shape.id === id);
  if (!rendered) return;
  try {
    await mapService.TopShape(id);
    await invalidateFloorOf(rendered.shape.floor_id);
  } catch (err) {
    ElMessage.error((err as Error).message);
  }
}

/**
 * 展位着色：维修中优先，其次未到期占用，其余按空闲色。
 * 占用色让编辑者一眼看出「这块此刻改不了几何」，不必先点删除再收到一句拒绝。
 */
const boothStates = computed<Record<number, BoothState>>(() => {
  const states: Record<number, BoothState> = {};
  for (const item of displayShapes.value) {
    if (item.shape.kind !== "BOOTH") continue;
    if (item.shape.availability === "MAINTENANCE") states[item.shape.id] = "MAINTENANCE";
    else if (occupiedShapeIds.value.has(item.shape.id)) states[item.shape.id] = "OCCUPIED";
    else states[item.shape.id] = "IDLE";
  }
  return states;
});

/* ==================== 属性面板 ==================== */

const form = reactive({
  name: "",
  kind: "OTHER" as MapModel.ShapeKind,
  availability: "AVAILABLE" as MapModel.ShapeAvailability,
  /** 有向图元的朝向（度，0-360，顺时针，0 指向楼层 +x）；其余 kind 不使用。 */
  angle: 0,
  note: ""
});

/**
 * 已保存内容的签名：刷新缓存会换掉 shape 对象引用，但字段值没变。
 * 若直接 watch 对象，任何一次 invalidateQueries 都会把用户正在输入的草稿冲掉，
 * 表现为「打字打一半内容自己变回去了」。
 */
function savedSignature(shape: MapModel.Shape | null) {
  if (!shape) return "";
  return [
    shape.id,
    shape.name,
    shape.kind,
    shape.availability,
    angleOfGeometry(shape.geometry),
    shape.note
  ].join("\u0000");
}

/**
 * 表单最近一次回填的内容。
 * 判断「用户改过表单」不能复用 formDirty：它比的是当前选中图元，
 * 而选中图元一换，旧表单立刻被新图元的内容盖掉，改过的痕迹就无从判断了。
 */
const formLoaded = reactive({
  id: 0,
  name: "",
  kind: "",
  availability: "",
  angle: 0,
  note: ""
});

function formEdited() {
  if (formLoaded.id <= 0) return false;
  return (
    formLoaded.name !== form.name.trim() ||
    formLoaded.kind !== form.kind ||
    formLoaded.availability !== form.availability ||
    formLoaded.angle !== form.angle ||
    formLoaded.note !== form.note.trim()
  );
}

/**
 * 回填表单。回填即覆盖，被覆盖的未保存草稿必须可见地告知。
 * 只在「换成另一个图元（含取消选中）」时提示：同一条图元保存成功、后台刷新回来的
 * 是刚保存的那份数据，此时表单内容本就等于新值，不该判成草稿被丢弃。
 */
/** 取消切换后把选中态退回原来那条图元，表单里的草稿才能原样留着继续编辑。 */
let formRestoring = false;

/**
 * 丢弃属性草稿前的二次确认。
 * 名字 / 备注 / 朝向都是用户一个字一个字敲进去的成本，静默清空会让人以为修改已经生效；
 * 与建筑 / 楼层弹窗的「放弃修改」用同一套说法，避免两处手感不一致。
 * 确认放弃时顺手清掉回填基线：后续 fillForm / 切场景再判 formEdited() 都是 false，
 * 不会为同一份草稿弹第二个框。
 */
async function takeDropFormDraft(): Promise<boolean> {
  if (!formEdited()) return true;
  if (!(await askConfirm("放弃未保存的属性修改？", "放弃修改", "放弃"))) return false;
  formLoaded.id = 0;
  return true;
}

function restoreFormSelection() {
  const id = formLoaded.id;
  if (selectedId.value === id) return;
  formRestoring = true;
  selectedId.value = id;
}

async function fillForm(shape: MapModel.Shape | null) {
  // 退回原图元是「保留草稿」的动作，此时不能按已保存值回填，否则草稿照样被覆盖。
  if (formRestoring) {
    formRestoring = false;
    return;
  }
  // 切换编辑对象期间数据会先于用户的决定切走，此刻回填等于替用户提前丢弃草稿。
  // 数据回到原图元说明切换已被取消，草稿保留、解冻即可；其余情况继续冻结。
  if (formFrozen) {
    thawFormIfRestored();
    return;
  }
  const next = shape?.id ?? 0;
  if (next !== formLoaded.id && formEdited()) {
    // 原图元还在才有「退回去继续编辑」这条路；它已被删除（删除图元、撤销新建）
    // 时草稿已无处安放，只能丢弃。
    const previous = shapes.value.find((item) => item.id === formLoaded.id);
    if (previous && !(await takeDropFormDraft())) {
      restoreFormSelection();
      return;
    }
  }
  form.name = shape?.name ?? "";
  form.kind = shape?.kind ?? "OTHER";
  form.availability = shape?.availability ?? "AVAILABLE";
  form.angle = shape ? angleOfGeometry(shape.geometry) : 0;
  form.note = shape?.note ?? "";
  formLoaded.id = next;
  formLoaded.name = form.name.trim();
  formLoaded.kind = form.kind;
  formLoaded.availability = form.availability;
  formLoaded.angle = form.angle;
  formLoaded.note = form.note.trim();
}

watch(
  () => savedSignature(selectedShape.value),
  () => fillForm(selectedShape.value),
  { immediate: true }
);

/** 当前选中的是否为有向图元（楼梯/扶梯/电梯/入口）：只有它们吃 `angle`。 */
const selectedDirected = computed(() => {
  const target = selectedShape.value;
  return target !== null && DIRECTED_KINDS.includes(target.kind);
});

/** 朝向的四向快捷键：滑块拖到 90 的整数倍并不容易，方位按钮一步到位。 */
const ANGLE_PRESETS = [
  { angle: 0, label: "东" },
  { angle: 90, label: "南" },
  { angle: 180, label: "西" },
  { angle: 270, label: "北" }
] as const;

/**
 * 可选 kind 按几何原语分流：改 kind 不能跨原语，否则后端几何校验必失败。
 * 有向图元的 kind 只能由专属工具创建、改类型没有意义，故下拉只回显当前 kind
 * （否则 el-option 里没有该项，下拉框会直接显示 `STAIR` 这类原始枚举值）。
 */
const kindOptions = computed<readonly MapModel.ShapeKind[]>(() => {
  const target = selectedShape.value;
  if (target && DIRECTED_KINDS.includes(target.kind)) return [target.kind];
  const type = target
    ? renderShapes.value.find((item) => item.shape.id === target.id)?.geometry.type
    : null;
  if (type === "polygon") return ["ROOM", "BOOTH"];
  if (type === "segment") return ["WALL", "DOOR"];
  if (type === "point") return PIN_KINDS;
  return [];
});

/**
 * 按目标楼层失效：撤销栈里可能是别的楼层的操作，
 * 若一律失效「当前楼层」，切层后撤销就会提示成功却看不到任何变化。
 */
async function invalidateFloorOf(id: number) {
  if (id <= 0) return;
  await queryClient.invalidateQueries({ queryKey: [MAP_QUERY_KEY.SHAPES, id] });
}

/** 属性面板当前内容 → 请求体；保存与历史栈共用同一份构造逻辑。 */
function formPayloadOf(target: MapModel.Shape): MapModel.ShapeInput {
  const directed = DIRECTED_KINDS.includes(form.kind);
  return {
    floorId: target.floor_id,
    kind: form.kind,
    name: form.name.trim(),
    // 有向图元只改写 angle、保留原点位：走百分比往返会带坐标漂移。
    geometry: directed ? withGeometryAngle(target.geometry, form.angle) : target.geometry,
    // 只有展位能带维修状态：把展位改成房间时残留的 MAINTENANCE 会被后端拒绝。
    availability: form.kind === "BOOTH" ? form.availability : "AVAILABLE",
    note: form.note.trim()
  };
}

/** 表单是否与已保存内容不同：没改也发请求会在撤销栈里塞一条空历史。 */
const formDirty = computed(() => {
  const target = selectedShape.value;
  if (!target) return false;
  const before = shapeInputOf(target);
  const after = formPayloadOf(target);
  return (
    before.name !== after.name ||
    before.kind !== after.kind ||
    before.availability !== after.availability ||
    before.geometry !== after.geometry ||
    before.note !== after.note
  );
});

/** 本次保存是否会改动几何或类型：后端 lockCheck 的判定条件，前端据此决定要不要算占用。 */
const selectedGeometryChanged = computed(() => {
  const target = selectedShape.value;
  if (!target) return false;
  const before = shapeInputOf(target);
  const after = formPayloadOf(target);
  return before.geometry !== after.geometry || before.kind !== after.kind;
});

/**
 * 属性保存的约束。后端只在「几何或类型变化」时 lockCheck，改名称 / 备注 / 可用状态不受占用限制，
 * 所以这里只在本次提交真的会改几何（有向图元调角度、改类型跨原语）时才把占用算进禁用原因，
 * 否则一个只改名字的操作会被无辜挡住。
 */
const selectedSaveBlockedReason = computed(() => {
  const busy = shapeBusyReason(selectedId.value);
  if (busy) return busy;
  const target = selectedShape.value;
  if (!target || !selectedGeometryChanged.value) return "";
  return shapeOccupiedReason(target.id);
});

/** 属性面板「删除」的约束：写请求在途，或该图元被未到期占用锁住几何。 */
const selectedDeleteBlockedReason = computed(() => shapeEditBlockedReason(selectedId.value));

const { mutate: saveShape, isPending: savingShape } = useMutation({
  // 目标图元与请求体都在发起时锁定：请求飞行中换选中图元，
  // 回调里再读 selectedShape 会把结果记到另一条图元的历史上。
  mutationFn: async (target: MapModel.Shape) => {
    const payload = formPayloadOf(target);
    const token = sessionToken.value;
    savingShapeIds.value.add(target.id);
    await mapService.UpdateShape(target.id, payload);
    return { id: target.id, before: shapeInputOf(target), after: payload, token };
  },
  onSuccess: async (result) => {
    await invalidateFloorOf(result.after.floorId);
    // 请求在途期间切了场馆/建筑：会话已被重置，这条条目记的是旧对象的楼层，
    // 压进去只会让撤销切到一个已不在当前建筑下的楼层，提示成功却画面不动。
    if (result.token === sessionToken.value) {
      historyUpdate(result.before, result.after, result.id, "修改属性");
    }
    savingShapeIds.value.delete(result.id);
  },
  onError: (err: Error, target) => {
    savingShapeIds.value.delete(target.id);
    ElMessage.error(err.message);
  }
});

/** 保存按钮在未改动时是禁用态；此守卫只作防御，不发请求也不进撤销栈。 */
function submitShapeEdit() {
  const target = selectedShape.value;
  if (!target || !formDirty.value) return;
  // 该图元已有写请求在途：本次保存带的是缓存里的旧几何，两条请求谁后到谁赢，
  // 先到的那次改动就被抹掉，用户看到「已保存」却发现图元跳回去或名字没变。
  // 本次提交会改几何时，被未到期占用锁住的图元后端同样会拒改。
  const busy = selectedSaveBlockedReason.value;
  if (busy) {
    ElMessage.warning(`${busy}再保存属性`);
    return;
  }
  saveShape(target);
}

const { mutate: removeShape, isPending: removingShape } = useMutation({
  mutationFn: async (target: MapModel.Shape) => {
    const token = sessionToken.value;
    removingShapeIds.value.add(target.id);
    await mapService.DeleteShape(target.id);
    return { id: target.id, payload: shapeInputOf(target), label: KIND_LABEL[target.kind], token };
  },
  onSuccess: async (result) => {
    // 删掉的正是当前选中的那条才清选中：请求在途期间用户可能已改选别的图元，
    // 无条件清零会把他的新选中一起抹掉，属性面板突然变空。
    if (selectedId.value === result.id) selectedId.value = 0;
    await invalidateFloorOf(result.payload.floorId);
    // 与保存属性同源：会话已重置时这条删除条目属于旧对象，压栈只会让撤销打空。
    if (result.token === sessionToken.value) {
      historyDelete(result.payload, result.id, `删除${result.label}`);
    }
    removingShapeIds.value.delete(result.id);
  },
  onError: (err: Error, target) => {
    removingShapeIds.value.delete(target.id);
    ElMessage.error(err.message);
  }
});

/**
 * 是否有图元的写请求（新建 / 保存属性 / 删除 / 拖拽移动）尚未落地。
 * 这些请求成功后才把条目压进历史栈，若期间允许撤销/重做，
 * 刚做的那次撤销会被随后压栈的条目清掉重做分支，或与同一图元互相覆盖。
 * 新建也算：绘制一收尾就发请求，此刻按 Ctrl+Z 撤的是上一条已落库的图元，
 * 等新建回包压栈又把重做分支清空，刚撤的那步就再也重做不回来。
 * 拖拽移动用 savingMoveIds 而不是 committedMove：后者会在切楼层时被 cancelMove 撤掉，
 * 请求却仍在飞行，只看覆盖层会让这道锁凭空消失。
 */
const shapeWritePending = computed(
  () =>
    creatingShape.value ||
    savingShape.value ||
    removingShape.value ||
    savingMoveIds.value.size > 0
);

/**
 * 楼层 / 建筑删除请求在途。
 * 删除成功后要 dropFloor 摘掉该楼层的全部历史条目，但撤销/重做的回包可能晚于这次摘除，
 * 它照样会把条目塞进对侧栈——之后重做打到已删除的楼层上，提示成功却画面不动。
 * 故删除结构在途时禁掉历史栈操作，等 dropFloor 落地再放开。
 */
const structureWritePending = computed(() => removingFloor.value || removingBuilding.value);

/**
 * 撤销/重做的待办意图。
 * 写请求在途时按快捷键不能立刻执行（回包会压栈并清空重做分支），
 * 但用户不该被一句「正在保存，请稍候」打断——把意图记下来，等在途请求全部落地后自动执行。
 */
const pendingHistoryIntent = ref<"undo" | "redo" | null>(null);

/** 在途请求是否已全部落地：三者都清了才允许把记下的撤销/重做补上。 */
const historyLocked = computed(
  () => committedMove.value !== null || shapeWritePending.value || structureWritePending.value
);

/**
 * 建筑自身的写请求在途（删除 / 发布切换）。
 * 「建筑设置」「发布建筑」与删除抢的是同一条记录：删除先到时它们只会拿到 404。
 * 这类约束按钮的禁用态就能表达，不必等用户点了再弹一句「请稍候」。
 */
const buildingWritePending = computed(() => removingBuilding.value || switchingBuilding.value);

/**
 * 楼层自身的写请求在途（删除 / 发布切换），以及所属建筑正在删除。
 * 建筑被删会级联清空其楼层，此刻改楼层设置或切发布状态都打在同一条注定消失的记录上。
 */
const floorWritePending = computed(
  () =>
    removingFloor.value ||
    switchingFloor.value ||
    removingBuilding.value ||
    savingFloor.value ||
    creatingBuilding.value
);

const buildingWriteTitle = computed(() => {
  if (removingBuilding.value) return "建筑正在删除，请稍候";
  if (switchingBuilding.value) return "建筑状态正在切换，请稍候";
  return "";
});

const floorWriteTitle = computed(() => {
  if (removingBuilding.value) return "所属建筑正在删除，请稍候";
  if (removingFloor.value) return "楼层正在删除，请稍候";
  if (switchingFloor.value) return "楼层状态正在切换，请稍候";
  // 同一栋楼的另一次楼层保存/建筑新建还在飞行：此时再开「楼层设置」或「新建楼层」，
  // 两发请求会互相覆盖楼层的尺寸与层号，后到的回包把先到的改动静默抹掉。
  if (savingFloor.value) return "楼层信息正在保存，请稍候";
  // creatingBuilding 同时承担「新建建筑」与「建筑信息保存」两种语义，
  // 提示不能写死「正在创建」，否则编辑保存时说的是另一件事。
  if (creatingBuilding.value) return "建筑信息正在保存，请稍候";
  return "";
});

async function confirmRemoveShape(target: MapModel.Shape | null = selectedShape.value) {
  if (!target) return;
  // 在途时再点一次（按钮或 Delete）会叠出第二个确认框，确认后第二发请求只拿到 404。
  if (removingShape.value) return;
  // 正拖着这条图元：确认框弹着的时候手指一松就会落库，移动请求与随后的删除请求并发，
  // 删除先到则移动打到已删除的 id 上。与 Delete 键一致，先把这次拖拽退回原位。
  if (moving.value?.id === target.id) cancelMove();
  // 该图元已有别的写请求在途：删除先到会让那条请求打到已删除的 id 上，
  // 只回一句「图元不存在」，而历史栈里那条记录已经落进栈，撤销时同样打空。
  // 被未到期占用锁住的图元后端同样会拒删，前端按同一判据先给出原因。
  const busy = shapeEditBlockedReason(target.id);
  if (busy) {
    ElMessage.warning(`${busy}再删除`);
    return;
  }
  removeShape(target);
}

/**
 * 橡皮擦：点中哪个图元就删哪个，不做框选、不进选中态。
 * 命中判据与选择工具完全一致（含点位图标的放大容差），否则会出现「看得见却擦不掉」。
 */
function eraseAt(point: MeterPoint) {
  const hit = hitTest(displayShapes.value, point, hitTolerance.value, pinHitTolerance.value);
  const target = shapes.value.find((item) => item.id === hit) ?? null;
  if (!target) return;
  confirmRemoveShape(target);
}

/* ==================== 绘制 ==================== */

const tool = ref<DrawTool>("select");
const spec = computed(() => TOOLS.find((item) => item.value === tool.value) ?? SELECT_SPEC);
const snap = ref(true);
const pinKind = ref<MapModel.ShapeKind>(DEFAULT_PIN_KIND);

/** 网格吸附开关：开启态用按钮自身高亮表达，title 说明当前状态与点击后的结果。 */
const snapTitle = computed(() =>
  snap.value ? "网格吸附已开启，点击关闭（落点对齐 1 米网格）" : "网格吸附已关闭，点击开启（落点对齐 1 米网格）"
);

/** 网格显示开关：只影响可见性，不影响吸附步长。 */
const showGrid = ref(true);
const gridTitle = computed(() => (showGrid.value ? "网格已显示，点击隐藏" : "网格已隐藏，点击显示"));

/**
 * 网格步长（米）随缩放自适应：默认就是用户要的 1 米，
 * 只有当 1 米线在屏幕上挤到 3px 以内、糊成一片底色时才退到 2/5/10 米。
 */
const GRID_STEPS = [1, 2, 5, 10, 20, 50, 100];
const gridStep = computed(() => {
  const k = panZoom.state.value.k;
  return GRID_STEPS.find((step) => step * k >= 3) ?? GRID_STEPS[GRID_STEPS.length - 1]!;
});

function meterTicks(size: number, step: number) {
  return Array.from({ length: Math.floor(size / step) + 1 }, (_, i) => i * step);
}

const minorTicks = computed(() => {
  if (!showGrid.value) return { xs: [], ys: [] };
  const step = gridStep.value;
  return {
    xs: meterTicks(world.value.width, step),
    ys: meterTicks(world.value.height, step)
  };
});

/** 主网格线：每 10 条细线加重一条，用于数格。 */
const majorTicks = computed(() => {
  if (!showGrid.value) return { xs: [], ys: [] };
  const step = gridStep.value * 10;
  return {
    xs: meterTicks(world.value.width, step),
    ys: meterTicks(world.value.height, step)
  };
});

/**
 * 网格线宽（CSS px）：SVG 整体被 scale(k) 放大，线宽要按 1/k 反算，
 * 屏幕上才恒为 1px 细线；否则放大到 8 倍时网格线会变成一条条色带。
 */
const gridHairline = computed(() => `${1 / panZoom.state.value.k}px`);

/**
 * 楼层画布上的建筑轮廓参照线。
 * 楼层画布只有当前楼层的图元，用户看不到楼体实际边界，很容易把房间画到楼外；
 * 把当前建筑的轮廓按外接矩形居中换算进画布坐标，用弱化虚线画一圈，作为楼体边界参照。
 * 楼层尺寸可能大于或小于轮廓（旧楼层是手填尺寸）：
 * - 轮廓装得下：按真实米制居中，虚线落在楼体真实边界上；
 * - 轮廓装不下：等比缩到画布内，否则整圈虚线全在画布外被裁掉，
 *   参照线等于不存在。这是示意图不是量具，缩小显示比不显示有用。
 * 换算口径必须与「沿用建筑轮廓建楼层」生成的外墙一致（同样按描边宽度向内收边距），
 * 否则楼层尺寸正好等于轮廓尺寸时，参照线与外墙会错开一小截，看着像两栋楼。
 */
const buildingOutlinePath = computed(() => {
  const metrics = buildingMetrics.value;
  const width = world.value.width;
  const height = world.value.height;
  if (width <= 0 || height <= 0) return "";
  if (metrics.points.length < 3 || metrics.width <= 0 || metrics.depth <= 0) return "";
  const inset = Math.min(1, width / 20, height / 20);
  const scale = Math.min(1, width / metrics.width, height / metrics.depth);
  const offsetX = (width - metrics.width * scale) / 2;
  const offsetY = (height - metrics.depth * scale) / 2;
  const clamp = (value: number, max: number) => Math.min(Math.max(value, inset), max - inset);
  const points = metrics.points.map(([x, y]) => ({
    x: clamp(x * scale + offsetX, width),
    y: clamp(y * scale + offsetY, height)
  }));
  return polygonPath(points);
});

/** 门吸附用到的墙体：只取 segment 且 kind 为 WALL。 */
const walls = computed<MeterPoint[][]>(() =>
  renderShapes.value
    .filter((item) => item.geometry.type === "segment" && item.shape.kind === "WALL")
    .map((item) => item.geometry.points)
);

const { mutate: createShape, isPending: creatingShape } = useMutation({
  mutationFn: async (payload: MapModel.ShapeInput) => {
    const token = sessionToken.value;
    const created = await mapService.CreateShape(payload);
    return { id: created.id, payload, token };
  },
  onSuccess: async (result) => {
    await invalidateFloorOf(result.payload.floorId);
    // 新建期间切了楼层就不能抢选中：新图元不在当前楼层，选中它会让属性面板指向看不见的图元。
    if (result.payload.floorId === floorId.value) selectedId.value = result.id;
    // 会话已重置（切场馆/切建筑）：这条条目记的是旧建筑的楼层，压进已清空的历史栈只会让撤销打空。
    if (result.token === sessionToken.value) {
      historyCreate(result.payload, result.id, `新建${KIND_LABEL[result.payload.kind]}`);
    }
  },
  onError: (err: Error) => ElMessage.error(err.message)
});

/** 绘制结果即时保存：每个图元一次 POST，失败只影响这一条。 */
function createFromDraw(result: DrawResult) {
  if (floorId.value <= 0) return;
  // 楼层/建筑正在删除：新建的图元会随级联删除一起消失，用户只看到一句「新建成功」。
  if (structureWritePending.value) {
    ElMessage.info("楼层/建筑正在删除，请稍候再绘制");
    return;
  }
  const payload: MapModel.ShapeInput = {
    floorId: floorId.value,
    kind: result.kind,
    name: KIND_DEFAULT_NAME[result.kind],
    geometry: toShapeGeometry(result.type, result.points, world.value, result.angle),
    availability: "AVAILABLE",
    note: ""
  };
  createShape(payload);
}

const draw = useDraw({
  spec: () => spec.value,
  pinKind: () => pinKind.value,
  world: () => world.value,
  snap: () => snap.value,
  walls: () => walls.value,
  wallTolerance: () => wallTolerance.value,
  onComplete: createFromDraw,
  onReject: (message) => ElMessage.warning(message)
});

/**
 * 绘制/拖拽手势未落定时禁用撤销重做：此时一次点击要同时做两件事（丢草稿 + 撤图元）。
 * 写请求在途不禁用——那只是「晚一点执行」，按钮照常可点，意图排在请求之后自动补上。
 */
const undoDisabled = computed(
  () => !history.canUndo.value || draw.drawing.value || moving.value !== null
);
const undoTitle = computed(() => {
  if (draw.drawing.value) return "绘制中不可撤销：先完成或按 Esc 放弃本次绘制";
  if (moving.value) return "拖拽移动中不可撤销：先松手落库或按 Esc 退回原位";
  return history.undoLabel.value ? `撤销：${history.undoLabel.value}` : "没有可撤销的操作";
});
const redoDisabled = computed(
  () => !history.canRedo.value || draw.drawing.value || moving.value !== null
);
const redoTitle = computed(() => {
  if (draw.drawing.value) return "绘制中不可重做：先完成或按 Esc 放弃本次绘制";
  if (moving.value) return "拖拽移动中不可重做：先松手落库或按 Esc 退回原位";
  return history.redoLabel.value ? `重做：${history.redoLabel.value}` : "没有可重做的操作";
});

/**
 * 放弃当前绘制：除状态外还必须摘掉 window 上的拖拽监听。
 * 拖拽类工具按 Esc 后状态已清空，监听却还挂着，下一次指针移动会继续往旧状态里写。
 */
function cancelDrawing() {
  window.removeEventListener("pointermove", onDragMove);
  window.removeEventListener("pointerup", onDragUp);
  window.removeEventListener("pointercancel", onDragCancel);
  window.removeEventListener("pointermove", onWallMove);
  window.removeEventListener("pointerup", onWallUp);
  window.removeEventListener("pointercancel", onWallCancel);
  window.removeEventListener("pointermove", onDirectedMove);
  window.removeEventListener("pointerup", onDirectedUp);
  window.removeEventListener("pointercancel", onDirectedCancel);
  draw.reset();
}

/**
 * 中断当前所有指针手势：拖拽绘制与拖拽移动都挂在 window 上，
 * 切工具 / 切楼层 / 换建筑时若不摘掉监听，后续 pointermove 会继续作用到新上下文。
 */
function abortGesture() {
  // 未完成的绘制（已落的顶点、拖到一半的矩形）在这里会被直接丢弃。
  // 静默清掉会让人以为「刚才画的那些点还在」，切回来接着画时才发现全没了，
  // 必须给一次可见反馈；主动按 Esc 放弃属于用户明确意图，走 cancelDrawing 不加提示。
  if (draw.drawing.value) ElMessage.info("已放弃未完成的绘制");
  cancelDrawing();
  // 拖到一半的图元退回原位同样是「丢弃已投入的状态」：这里只清状态不加提示，
  // 用户会以为松手就会落库，回头发现位置没变却说不清是自己松手了还是被放弃。
  if (moving.value) ElMessage.info("已放弃未完成的拖拽移动");
  cancelMove();
}

watch(tool, async (next, prev) => {
  if (toolRestoring) {
    toolRestoring = false;
    return;
  }
  // 图元的选中态只属于选择模式：绘制工具下左键是在落点、不会选中图元。
  // 一旦切走，属性面板里那份没保存的草稿就没了落脚处，先确认再清。
  if (next !== "select" && formEdited()) {
    if (!(await takeDropFormDraft())) {
      toolRestoring = true;
      tool.value = prev;
      await nextTick();
      toolRestoring = false;
      return;
    }
  }
  abortGesture();
  // 菜单里的动作绑定的是旧工具下的图元，换工具后必须收起。
  closeContextMenu();
  // 属性面板会继续挂着上一轮选中的图元，其保存/删除按钮仍可点，而它已被绘制预览盖住。
  if (next !== "select" && selectedShape.value) selectedId.value = 0;
});

/**
 * 切楼层必须清掉绘制与选中态：
 * pending 顶点是旧楼层的米制坐标，带过去会被落库成新楼层的图元（坐标完全错位）；
 * 选中 id 也属于旧楼层，不清会让属性面板挂着一条已不在当前层的图元。
 * 属性草稿同样会跟着面板跨层存活——它属于旧楼层那条图元，故丢弃前先确认。
 */
watch(floorId, async (_next, prev) => {
  if (floorRestoring) {
    floorRestoring = false;
    return;
  }
  // 切建筑 / 换场馆会连带重置楼层，那次变更已经问过一遍，别叠第二个框。
  const ask = !sessionSwitchPending;
  // 楼层一换，图元数据立刻跟着换，选中态会先被清掉；先冻结回填，
  // 否则确认框还没弹出来，表单就已经按空数据回填，草稿被静默吞掉。
  if (ask) formFrozen = true;
  if (ask && !(await takeDropFormDraft())) {
    floorRestoring = true;
    floorId.value = prev;
    await nextTick();
    floorRestoring = false;
    // 旧楼层的图元可能还在缓存里等着回来；没回来就继续冻结，避免按已保存值盖掉草稿。
    thawFormIfRestored();
    return;
  }
  abortGesture();
  selectedId.value = 0;
  closeContextMenu();
  // 底图显示是逐层的临时开关：上一层隐藏后带过来，新楼层会只剩空白网格，看着像底图丢了。
  imageShown.value = true;
  if (ask) {
    formFrozen = false;
    await fillForm(null);
  }
});

/**
 * 换场馆 / 换建筑等于换了一份编辑对象，撤销栈必须清空：
 * 历史条目记的是旧楼层的 floorId，那个楼层已不在当前建筑下，
 * 撤销时切过去会被楼层兜底弹回，表现为「提示撤销成功，画面却没变」。
 */
function resetEditorSession() {
  // 会话已换：在途写请求的回包不再属于这份历史，压栈前要能认出自己是旧会话的。
  sessionToken.value += 1;
  history.clear();
  abortGesture();
  selectedId.value = 0;
  closeContextMenu();
  // 绘制工具是「针对某一层」的意图，换了编辑对象还停在该工具上，
  // 用户会以为还在原来那层继续画，第一下点击就落到新楼层上。
  tool.value = "select";
  imageShown.value = true;
  // 弹窗里的草稿属于旧编辑对象：建筑轮廓与定位点是旧场馆的卫星坐标、楼层尺寸是旧建筑的，
  // 留着继续点保存会把数据落到新对象上——编辑态甚至会把这个建筑/楼层整个搬到新场馆/建筑下。
  // 这里是被动的会话重置（切场馆/切建筑），不走弹窗的关闭守卫，丢弃草稿同样要给可见反馈。
  if (buildingDialog.value && buildingEdited.value) ElMessage.info("未保存的建筑信息已放弃");
  if (floorDialog.value && floorEdited.value) ElMessage.info("未保存的楼层设置已放弃");
  buildingDialog.value = false;
  floorDialog.value = false;
  editingBuilding.value = null;
  editingFloor.value = null;
  // 预览是模态浮层，不会因为换了编辑对象自动关闭：留着会继续展示旧场馆/旧建筑的楼层。
  previewVisible.value = false;
}

/**
 * 换场馆等于换了整份编辑对象：建筑与楼层都要归零，会话重置一次即可。
 * 草稿丢弃同样先确认，取消则原地不动（场馆 id 由路由决定，这里只回退内部状态）。
 */
watch(
  () => props.venueId,
  async () => {
    sessionSwitchPending = true;
    try {
      if (!(await takeDropFormDraft())) return;
      buildingId.value = 0;
      floorId.value = 0;
      resetEditorSession();
    } finally {
      sessionSwitchPending = false;
    }
  }
);

/* ==================== 预览 ==================== */

const previewVisible = ref(false);

/** 预览用当前楼层直出 2D/3D，与只读组件共用同一份缓存，切回编辑不重复拉数据。 */
function openPreview() {
  previewVisible.value = true;
}

/* ==================== 键盘快捷键 ==================== */

/** 有可见弹层时快捷键让位给弹层（对话框、MessageBox 都会挂一层 .el-overlay）。 */
function overlayOpen() {
  return Array.from(document.querySelectorAll(".el-overlay")).some(
    (el) => getComputedStyle(el).display !== "none"
  );
}

/** 输入框里敲回车是提交表单，不能顺手结束绘制。 */
function isTyping(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || target.isContentEditable;
}

/**
 * 焦点落在表单控件上时，Delete/Backspace 归控件所有。
 * 只判 tag 会漏掉 EP 的 select/checkbox/radio/switch——它们根节点是 div 或 label，
 * 在属性面板里选完类型下拉再按 Delete，会被当成「删除图元」直接弹确认框。
 * 只挡这两个键：Esc 取消选中、Ctrl+Z 撤销在控件上仍应生效，否则会变成局部死键。
 */
function isDeleteKeyOwned(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  return target.closest(".el-select, .el-checkbox, .el-radio, .el-switch") !== null;
}

/**
 * 二次确认弹窗的开启计数。
 * 弹窗里的回车/Delete 也会冒泡到 window：不拦住的话，
 * 在「删除图元」确认框上再按一次 Delete 会叠出第二个确认框，按回车还会顺手结束绘制。
 */
const confirmOpen = ref(0);

/** 统一的二次确认入口：取消返回 false，确认返回 true。 */
async function askConfirm(message: string, title: string, confirmText = "删除") {
  confirmOpen.value += 1;
  try {
    await ElMessageBox.confirm(message, title, {
      confirmButtonText: confirmText,
      cancelButtonText: "取消",
      type: "warning"
    });
    return true;
  } catch {
    return false;
  } finally {
    confirmOpen.value -= 1;
  }
}

function onKeyDown(event: KeyboardEvent) {
  if (isTyping(event.target)) return;
  // 弹层里的回车是「确认」，不该顺手结束画布上的绘制或撤销。
  if (confirmOpen.value > 0) return;
  // 只挡本组件的三个弹窗不够：键盘监听挂在 window 上，
  // 场馆管理页的「删除场馆」确认框、任何别的页面对话框打开时，按回车依然会冒到这里。
  // Element Plus 的对话框与 MessageBox 都会挂一层 .el-overlay，用它统一兜住所有弹层。
  // 必须判可见性而非存在性：本组件的三个对话框遮罩从挂载起就常驻 DOM（display:none），
  // 只判存在会让所有快捷键永久失效，按键也不再 preventDefault，回车会落到聚焦的按钮上。
  if (overlayOpen()) return;
  const ctrl = event.ctrlKey || event.metaKey;
  if (ctrl && event.key.toLowerCase() === "z") {
    event.preventDefault();
    // 绘制中的撤销对象是「上一个落点」，而不是已经落库的上一条图元。
    // 一次按键只做一件事：拖拽类工具没有落点可撤，就与 Delete 一致地只放弃这次拖拽，
    // 不能顺势再回退一条已落库的图元；Ctrl+Shift+Z 的重做同理延后到草稿结束之后，
    // 否则草稿会被静默丢掉、历史还凭空变了一步。
    if (draw.drawing.value) {
      if (!event.shiftKey && !draw.popPoint()) cancelDrawing();
      return;
    }
    // 拖拽移动同样是「未落定的手势」：Ctrl+Z 只该把图元退回原位，
    // 不能顺势再撤销上一条已落库的历史——那又是一次按键做两件事。
    if (moving.value) {
      ElMessage.info("已放弃未完成的拖拽移动");
      cancelMove();
      return;
    }
    if (event.shiftKey) doRedo();
    else doUndo();
    return;
  }
  if (ctrl && event.key.toLowerCase() === "y") {
    event.preventDefault();
    // 与 Ctrl+Z 同一条规矩：绘制中不撤历史。
    // 草稿没有「重做」可言，硬做只会在丢掉草稿的同时把历史往前推一步。
    if (draw.drawing.value) return;
    // 拖拽移动未落定时同理：先让用户松手或按 Esc 定下来，重做不能顺手抹掉这次拖拽。
    if (moving.value) return;
    doRedo();
    return;
  }
  if (event.key === "Enter") {
    if (!draw.drawing.value) return;
    event.preventDefault();
    draw.finish();
    return;
  }
  if (event.key === "Delete" || event.key === "Backspace") {
    if (isDeleteKeyOwned(event.target)) return;
    // 绘制中退格是「撤掉上一个落点」，与删除图元共用同一个键，必须按上下文分流。
    if (draw.drawing.value) {
      event.preventDefault();
      if (draw.popPoint()) return;
      // 拖拽类工具没有落点可撤，退格等同放弃这次拖拽。
      cancelDrawing();
      return;
    }
    // 正拖着图元按 Delete：确认框弹出期间手指仍按在画布上，
    // 松手时 onMoveUp 会把图元落到半路的位置，随后删除又只删掉那条已挪过的记录。
    // 删除意图明确，先把这次拖拽中断，图元留在原位再走删除。
    if (moving.value) cancelMove();
    if (!selectedShape.value || removingShape.value) return;
    event.preventDefault();
    confirmRemoveShape();
    return;
  }
  if (event.key === "Escape") {
    // 拖拽移动中按 Esc 退回原位：不该等松手落库后再靠撤销找回来。
    if (moving.value) {
      event.preventDefault();
      cancelMove();
      return;
    }
    if (draw.drawing.value) {
      event.preventDefault();
      cancelDrawing();
      return;
    }
    // 菜单浮层优先收起，再取消选中：一次 Esc 只做一件事，符合用户预期。
    if (contextMenu.value) {
      closeContextMenu();
      return;
    }
    selectedId.value = 0;
  }
}

const contextMenu = ref<{ x: number; y: number; shape: MapModel.Shape } | null>(null);

/**
 * 右键抬起已被 pointerup 按「放弃拖拽」处理，随后的 contextmenu 不能再走普通分支：
 * 那时绘制态与移动态都已清空，它会当成一次普通右键去命中图元，
 * 在刚放弃的位置弹出菜单，读起来像「放弃之后又被追加了一个动作」。
 */
const swallowContextMenu = ref(false);

/**
 * 右键收尾：阻止原生菜单，只结束当前绘制。
 * 与回车 / 双击 / 「完成」按钮同一语义——四个入口落库结果必须完全一致，
 * 右键不再把光标位置补成末点：墙体每落一点即时成段，补出来的那段就是用户没要的墙。
 */
function onContextMenu(event: MouseEvent) {
  event.preventDefault();
  if (swallowContextMenu.value) {
    swallowContextMenu.value = false;
    return;
  }
  if (spec.value.mode === "click" && draw.drawing.value) {
    draw.finish();
    return;
  }
  // 拖拽类工具按住拖到一半右键：语义是放弃这次拖拽，而不是弹出图元菜单。
  if (draw.drawing.value) {
    cancelDrawing();
    return;
  }
  // 正拖着图元时右键同样按「放弃这次拖拽」处理：此时图元坐标还在临时覆盖层里，
  // 弹出菜单会挂在一个仍在移动的图元上，随后松手落库还会让菜单指向的位置彻底错位。
  if (moving.value) {
    cancelMove();
    return;
  }
  // 没在绘制时，右键承载图元的真实操作：只阻止菜单等于把这个入口废掉。
  // 命中判定必须用「画出来的那份几何」：松手后回包未到的这段时间，
  // 图元已按新坐标渲染，若仍拿缓存里的旧坐标判定，看着在图元上点下去却选不中。
  const point = panZoom.toWorld(event.clientX, event.clientY);
  const hit = hitTest(displayShapes.value, point, hitTolerance.value, pinHitTolerance.value);
  const target = shapes.value.find((item) => item.id === hit) ?? null;
  if (!target) {
    contextMenu.value = null;
    return;
  }
  selectShape(target.id);
  // 菜单挂在画布容器内，需把视口坐标换算成本地坐标，并夹在容器内避免溢出。
  const box = canvas.value?.getBoundingClientRect();
  const MENU_W = 148;
  const MENU_H = 164;
  const x = box ? Math.min(event.clientX - box.left, Math.max(box.width - MENU_W, 0)) : 0;
  const y = box ? Math.min(event.clientY - box.top, Math.max(box.height - MENU_H, 0)) : 0;
  contextMenu.value = { x, y, shape: target };
}

function closeContextMenu() {
  contextMenu.value = null;
}

/**
 * 右键菜单里的动作都要关菜单，避免菜单挂在已被改动的位置上。
 * 图元必须在关菜单之前取出：闭包里再读 contextMenu 已是 null，动作会直接抛错。
 */
function runContextAction(action: (shape: MapModel.Shape) => void) {
  const menu = contextMenu.value;
  closeContextMenu();
  if (!menu) return;
  action(menu.shape);
}

/**
 * 菜单里「复制 / 删除」的禁用原因，与动作函数共用同一处判定。
 * 图元被写请求占用、已占满楼层放不下副本，这些都是菜单项自己就能表达的约束，
 * 不该让用户点下去再收到一句「请稍候」。
 */
const contextBusyReason = computed(() => {
  const menu = contextMenu.value;
  return menu ? shapeBusyReason(menu.shape.id) : "";
});

/** 复制只新增一条图元，不碰原图元的几何，故不受占用限制。 */
const contextDuplicateTitle = computed(() => {
  const menu = contextMenu.value;
  if (!menu) return "";
  if (contextBusyReason.value) return `${contextBusyReason.value}再复制`;
  if (floorId.value <= 0) return "请先选择楼层";
  return duplicatePlacement(menu.shape) ? "" : "该图元已占满楼层，没有位置放副本";
});

/** 删除会抹掉被占用的展位，后端 lockCheck 会拒，前端按同一判据禁用。 */
const contextRemoveTitle = computed(() => {
  const menu = contextMenu.value;
  if (!menu) return "";
  const reason = shapeEditBlockedReason(menu.shape.id);
  return reason ? `${reason}再删除` : "";
});

/**
 * 复制副本的落点：偏移 1 米；贴边时反向偏移，避免与原件完全重叠导致点不中。
 * 返回 null 表示这个图元在楼层里已没有可放副本的位置。
 * 单独抽出来是为了让右键菜单能按它禁用「复制粘贴」——该约束由控件自身表达，
 * 不必等用户点了再弹一句「已占满楼层」。
 */
function duplicatePlacement(
  target: MapModel.Shape
): { rendered: RenderShape; dx: number; dy: number } | null {
  // 取画出来的那份几何：位置刚落库、回包未到时，用户看到的是新坐标，
  // 若按缓存里的旧坐标落副本，副本会出现在原位旁边而不是眼前这个图元旁边。
  const rendered = displayShapes.value.find((item) => item.shape.id === target.id);
  if (!rendered) return null;
  const width = world.value.width;
  const height = world.value.height;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const item of rendered.geometry.points) {
    if (item.x < minX) minX = item.x;
    if (item.y < minY) minY = item.y;
    if (item.x > maxX) maxX = item.x;
    if (item.y > maxY) maxY = item.y;
  }
  const OFFSET = 1;
  /**
   * 偏移方向要按「整体是否仍在楼层内」挑，而不是只看单个角点：
   * 图元贴住右下边界时 dx/dy 都会取负，若它本身接近占满整层，
   * clamp 之后新图元会与原图元完全重合，点了复制却看不出任何变化。
   */
  const fits = (dx: number, dy: number) =>
    minX + dx >= 0 && maxX + dx <= width && minY + dy >= 0 && maxY + dy <= height;
  const dx = fits(OFFSET, 0) ? OFFSET : fits(-OFFSET, 0) ? -OFFSET : 0;
  const dy = fits(0, OFFSET) ? OFFSET : fits(0, -OFFSET) ? -OFFSET : 0;
  if (dx === 0 && dy === 0) return null;
  return { rendered, dx, dy };
}

/** 复制图元：偏移 1 米落一份副本。 */
function duplicateShape(target: MapModel.Shape) {
  // 该图元已有写请求在途、或所在楼层/建筑正在删除：副本要么落成一条随后被覆盖的记录，
  // 要么跟着级联一起消失，都会让用户看到「复制了」却找不到副本。
  // 菜单项已按同一判据禁用，这里只兜住键盘/程序化调用。
  const busy = shapeBusyReason(target.id);
  if (busy) {
    ElMessage.warning(`${busy}再复制`);
    return;
  }
  if (floorId.value <= 0) return;
  const placement = duplicatePlacement(target);
  if (!placement) {
    ElMessage.warning("该图元已占满楼层，没有位置放副本");
    return;
  }
  const points = placement.rendered.geometry.points.map((item) => ({
    x: item.x + placement.dx,
    y: item.y + placement.dy
  }));
  createShape({
    floorId: floorId.value,
    kind: target.kind,
    name: target.name,
    // 副本要连同朝向一起复制：有向图元丢了 angle 就变成一根指向 0° 的普通点位。
    geometry: toShapeGeometry(
      placement.rendered.geometry.type,
      points,
      world.value,
      angleOfGeometry(target.geometry)
    ),
    availability: target.availability,
    note: target.note
  });
}

onMounted(() => {
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("pointerdown", closeContextMenu);
});
onBeforeUnmount(() => {
  window.removeEventListener("keydown", onKeyDown);
  window.removeEventListener("pointerdown", closeContextMenu);
  // 组件被整块卸载（场馆管理页收起馆内地图、离开路由）时，拖拽绘制与拖拽移动挂在 window
  // 上的指针监听不会被自动摘掉，会继续往已销毁的绘制状态里写；切工具/切楼层那条路径
  // 走 abortGesture，卸载这条路径必须自己补上。
  // 未完成的绘制与未保存的属性修改属用户已投入的状态，被动丢弃要给可见反馈。
  if (formEdited()) ElMessage.info("未保存的属性修改已放弃");
  abortGesture();
});

/**
 * 卸载发生在路由跳转时，组件自身拦不住已经发起的导航，
 * 只能由承载它的页面在路由守卫里先调用这里确认一次。
 */
async function confirmLeave(): Promise<boolean> {
  return takeDropFormDraft();
}

defineExpose({ confirmLeave });

/** 门工具的光标预览：吸附到最近墙段后截出的门洞位置。 */
const doorPreview = computed<MeterPoint[] | null>(() => {
  if (spec.value.value !== "door") return null;
  const point = draw.cursor.value;
  if (!point) return null;
  const hit = nearestWall(point, walls.value, wallTolerance.value);
  if (!hit) return null;
  const points = doorSegment(hit);
  return points.length === 2 ? points : null;
});

const previewPath = computed(() => {
  const preview = draw.preview.value;
  if (!preview) return "";
  return preview.closed ? polygonPath(preview.points) : segmentPath(preview.points);
});

const selectedPath = computed(() => {
  const target = displayShapes.value.find((item) => item.shape.id === selectedId.value);
  if (!target) return "";
  if (target.geometry.type === "polygon") return polygonPath(target.geometry.points);
  if (target.geometry.type === "segment") return segmentPath(target.geometry.points);
  return "";
});

/* ==================== 画布指针交互 ==================== */

function onPointerDown(event: PointerEvent) {
  if (world.value.width <= 0) return;
  // 上一轮右键抬起若落在画布外，contextmenu 没冒到这里，吞掉标志会残留下来，
  // 把下一次正常右键的图元菜单一起吞掉。任何新按下都代表新一轮手势，先清。
  swallowContextMenu.value = false;
  // 右键走 onContextMenu（收尾或弹图元菜单），不能在这里顺手起拖拽或平移。
  if (event.button !== 0 && event.button !== 1) return;
  // 中键只负责平移视野：绘制中左键已被落点占用，挪视野不能再靠左键拖。
  if (event.button === 1) {
    startPan(event);
    return;
  }
  // 绘制类工具不走 startPan，dragged 会留着上一次中键平移的 true，
  // 后续 onClick 被守卫吞掉、看起来像「点不动」，进左键分支必须先清。
  dragged.value = false;
  const point = panZoom.toWorld(event.clientX, event.clientY);
  const mode = spec.value.mode;
  // 橡皮擦：按下即删，不做框选也不起拖拽。点到空白处什么也不发生（平移交给中键）。
  if (mode === "erase") {
    eraseAt(point);
    return;
  }
  if (mode === "drag") {
    draw.handleDown(point);
    window.addEventListener("pointermove", onDragMove);
    window.addEventListener("pointerup", onDragUp);
    window.addEventListener("pointercancel", onDragCancel);
    return;
  }
  // 墙体既要支持连续点击接龙、又要支持按住拖一段：按下先记拖拽起点，
  // 松手时若真拖出了长度就落一段墙，否则当成一次普通点击交给 onClick。
  // 这条分支不能落到 startPan，否则按住拖拽会变成平移视野。
  if (mode === "click" && spec.value.geometry === "segment") {
    draw.handleWallDown(point);
    window.addEventListener("pointermove", onWallMove);
    window.addEventListener("pointerup", onWallUp);
    window.addEventListener("pointercancel", onWallCancel);
    return;
  }
  // 有向图元（楼梯/扶梯/电梯/入口）：按住定锚点、拖出朝向，松手落库。
  // 单击也能用（朝向取 0），所以不在 onClick 里落点——两条路径会重复建同一条图元。
  if (mode === "directed") {
    draw.handleDirectedDown(point, event.clientX, event.clientY);
    window.addEventListener("pointermove", onDirectedMove);
    window.addEventListener("pointerup", onDirectedUp);
    window.addEventListener("pointercancel", onDirectedCancel);
    return;
  }
  if (mode === "none") {
    // 与右键命中同一判据：按画出来的几何判定，否则回包未到的图元点不中。
    const hit = hitTest(displayShapes.value, point, hitTolerance.value, pinHitTolerance.value);
    const target = displayShapes.value.find((item) => item.shape.id === hit);
    if (target) {
      // 这条分支不走 startPan，dragged 会留着上一次平移的 true，
      // 后续 onClick 被守卫吞掉、右键菜单也收不起来，必须手动清。
      dragged.value = false;
      selectShape(target.shape.id);
      // 该图元已有写请求在途就接着拖：第二次的 before 取的是缓存里的旧几何，
      // 两条历史条目会记成「同一个起点 → 两个终点」，撤销时互相踩。
      // 选中照常给，只是这次先不起拖拽，等回包再动。
      // 移动即改几何，被未到期占用锁住的图元后端会拒，这里一并挡住。
      const busy = shapeEditBlockedReason(target.shape.id);
      if (busy) {
        ElMessage.info(`${busy}再拖动`);
        return;
      }
      moving.value = {
        id: target.shape.id,
        origin: point,
        pressX: event.clientX,
        pressY: event.clientY,
        points: target.geometry.points.map((item) => ({ ...item })),
        moved: false
      };
      movingPoints.value = target.geometry.points.map((item) => ({ ...item }));
      window.addEventListener("pointermove", onMoveDrag);
      window.addEventListener("pointerup", onMoveUp);
      window.addEventListener("pointercancel", onMoveCancel);
      return;
    }
    selectedId.value = 0;
  }
  startPan(event);
}

function onDragMove(event: PointerEvent) {
  draw.handleMove(panZoom.toWorld(event.clientX, event.clientY));
}

/**
 * 墙体拖拽移动：指针移出画布后仍要跟着走，所以监听挂在 window 上。
 * 只更新拖拽终点，不动 pending——真拖出长度才在松手时成段。
 */
function onWallMove(event: PointerEvent) {
  draw.handleMove(panZoom.toWorld(event.clientX, event.clientY));
}

/** 墙体松手：拖出长度即落一段墙；没拖动则留给随后的 click 落锚点。 */
function onWallUp(event: PointerEvent) {
  window.removeEventListener("pointermove", onWallMove);
  window.removeEventListener("pointerup", onWallUp);
  window.removeEventListener("pointercancel", onWallCancel);
  // 右键抬起先于 contextmenu 到达，不能当落墙处理：与拖拽类工具同一规矩。
  if (event.button !== 0) {
    swallowContextMenu.value = true;
    draw.handleWallCancel();
    return;
  }
  draw.handleWallUp();
}

function onWallCancel() {
  window.removeEventListener("pointermove", onWallMove);
  window.removeEventListener("pointerup", onWallUp);
  window.removeEventListener("pointercancel", onWallCancel);
  draw.handleWallCancel();
}

function onDirectedMove(event: PointerEvent) {
  draw.handleDirectedMove(
    panZoom.toWorld(event.clientX, event.clientY),
    event.clientX,
    event.clientY
  );
}

/**
 * 有向图元松手：左键才落库。
 * 右键抬起先于 contextmenu 到达，若照常落库，半成品已进库，右键里的「放弃」来不及。
 */
function onDirectedUp(event: PointerEvent) {
  window.removeEventListener("pointermove", onDirectedMove);
  window.removeEventListener("pointerup", onDirectedUp);
  window.removeEventListener("pointercancel", onDirectedCancel);
  if (event.button !== 0) {
    swallowContextMenu.value = true;
    draw.handleDirectedCancel();
    return;
  }
  draw.handleDirectedUp();
}

/** 指针被系统夺走：按放弃处理，不能凭空落一个图元。 */
function onDirectedCancel() {
  window.removeEventListener("pointermove", onDirectedMove);
  window.removeEventListener("pointerup", onDirectedUp);
  window.removeEventListener("pointercancel", onDirectedCancel);
  draw.handleDirectedCancel();
}

function onDragUp(event: PointerEvent) {
  window.removeEventListener("pointermove", onDragMove);
  window.removeEventListener("pointerup", onDragUp);
  window.removeEventListener("pointercancel", onDragCancel);
  // 只认左键收尾：右键抬起时 pointerup 先于 contextmenu 到达，
  // 若照常落库，半成品已进库，右键里的「放弃」来不及；且抬起可能落在画布外，
  // 那里不会有 contextmenu，放弃必须在这里完成，否则预览会继续跟随鼠标。
  if (event.button !== 0) {
    swallowContextMenu.value = true;
    cancelDrawing();
    return;
  }
  draw.handleUp();
}

/**
 * 拖拽被系统打断（手势识别、指针被夺走）：
 * 若按松手处理会凭空落一个图元，按放弃处理才与「没画成」的直觉一致。
 */
function onDragCancel() {
  cancelDrawing();
}

/** 拖拽移动：整体平移，按图元包围盒把位移夹在楼层边界内，避免逐点裁剪把图元压扁。 */
function onMoveDrag(event: PointerEvent) {
  const state = moving.value;
  if (!state) return;
  // 先按屏幕像素判定是否真的在拖：米制阈值会随缩放漂移，高倍缩放下点选会误触移动。
  if (!state.moved) {
    const px = event.clientX - state.pressX;
    const py = event.clientY - state.pressY;
    if (Math.hypot(px, py) < MOVE_THRESHOLD) return;
    state.moved = true;
  }
  const point = panZoom.toWorld(event.clientX, event.clientY);
  const rawDx = point.x - state.origin.x;
  const rawDy = point.y - state.origin.y;
  if (Math.abs(rawDx) + Math.abs(rawDy) < 0.2) return;
  const width = world.value.width;
  const height = world.value.height;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const item of state.points) {
    if (item.x < minX) minX = item.x;
    if (item.y < minY) minY = item.y;
    if (item.x > maxX) maxX = item.x;
    if (item.y > maxY) maxY = item.y;
  }
  const dx = Math.min(Math.max(rawDx, -minX), width - maxX);
  const dy = Math.min(Math.max(rawDy, -minY), height - maxY);
  if (Math.abs(dx) + Math.abs(dy) < 0.01) return;
  // 吸附开启时把位移量对齐到网格：对齐的是「包围盒左上角落在整数米」而不是「位移是整数米」，
  // 这样原本就对齐网格的图元移动后仍在网格上，原本偏半米的图元也会被拉回网格。
  const step = snap.value ? GRID_STEP : 0;
  const snapDx = step > 0 ? Math.round((minX + dx) / step) * step - minX : dx;
  const snapDy = step > 0 ? Math.round((minY + dy) / step) * step - minY : dy;
  movingPoints.value = state.points.map((item) => ({ x: item.x + snapDx, y: item.y + snapDy }));
}

const { mutate: moveShape } = useMutation({
  mutationFn: async (input: { shape: MapModel.Shape; points: MeterPoint[] }) => {
    const type =
      renderShapes.value.find((item) => item.shape.id === input.shape.id)?.geometry.type ??
      "polygon";
    const before = shapeInputOf(input.shape);
    const after: MapModel.ShapeInput = {
      ...before,
      // 移动只改位置，朝向必须原样带过去，否则拖一下有向图元就回正到 0°。
      geometry: toShapeGeometry(type, input.points, world.value, angleOfGeometry(input.shape.geometry))
    };
    const token = sessionToken.value;
    savingMoveIds.value.add(input.shape.id);
    await mapService.UpdateShape(input.shape.id, after);
    return { id: input.shape.id, before, after, token };
  },
  onSuccess: async (result) => {
    await invalidateFloorOf(result.after.floorId);
    // 服务端数据已到位，撤掉临时覆盖才不会与服务端结果打架。
    if (committedMove.value?.id === result.id) committedMove.value = null;
    // 与新建/保存/删除同源：会话已重置时这条条目属于旧对象，压栈只会让撤销打空。
    if (result.token === sessionToken.value) {
      historyUpdate(result.before, result.after, result.id, "移动图元");
    }
    savingMoveIds.value.delete(result.id);
  },
  // 失败时同样要解掉占用锁，否则这条图元再也拖不动；
  // id 从 variables 取，错误对象上没有业务 id。
  onError: (err: Error, input) => {
    if (committedMove.value?.id === input.shape.id) committedMove.value = null;
    savingMoveIds.value.delete(input.shape.id);
    ElMessage.error(err.message);
  }
});

function onMoveUp(event: PointerEvent) {
  window.removeEventListener("pointermove", onMoveDrag);
  window.removeEventListener("pointerup", onMoveUp);
  window.removeEventListener("pointercancel", onMoveCancel);
  // 与拖拽绘制同源：右键抬起会先于 contextmenu 冒到这里，
  // 照常落库会让「右键放弃本次拖拽」变成「右键把图元落到了半路的位置」，
  // 这里直接退回原位，不依赖随后的 contextmenu 分支兜底。
  if (event.button !== 0) {
    // 紧随其后的 contextmenu 属于同一次右键，须一并吞掉。
    swallowContextMenu.value = true;
    cancelMove();
    return;
  }
  const state = moving.value;
  const target = state ? shapes.value.find((item) => item.id === state.id) : null;
  moving.value = null;
  // 只越过阈值但被边界夹住、位移为 0 时也不算移动，否则会凭空多出一条「移动图元」历史。
  const shifted =
    !!state &&
    state.moved &&
    movingPoints.value.some(
      (item, index) => item.x !== state.points[index]?.x || item.y !== state.points[index]?.y
    );
  if (!state || !shifted || !target) {
    committedMove.value = null;
    return;
  }
  committedMove.value = { id: state.id, points: movingPoints.value };
  moveShape({ shape: target, points: movingPoints.value });
}

/** 拖拽移动中取消（Esc / 指针被系统打断）：把图元退回原位，不发请求也不进历史栈。 */
function cancelMove() {
  window.removeEventListener("pointermove", onMoveDrag);
  window.removeEventListener("pointerup", onMoveUp);
  window.removeEventListener("pointercancel", onMoveCancel);
  // 已松手、等回包的临时坐标也必须撤掉：撤销/重做会先调本函数，
  // 若保留覆盖层，撤销写库成功却被这份旧坐标盖住，表现为「提示撤销成功、画面不动」。
  committedMove.value = null;
  if (!moving.value) return;
  moving.value = null;
  movingPoints.value = [];
}

function onMoveCancel() {
  cancelMove();
}

function onPointerMove(event: PointerEvent) {
  const mode = spec.value.mode;
  if (mode !== "click" && mode !== "instant") return;
  draw.handleMove(panZoom.toWorld(event.clientX, event.clientY));
}

function onClick(event: MouseEvent) {
  if (dragged.value) return;
  if (moving.value) return;
  // 左键点击一律收起右键菜单：菜单是一次性的浮层，点别处应自然消失。
  closeContextMenu();
  const mode = spec.value.mode;
  if (mode !== "click" && mode !== "instant") return;
  draw.handleClick(panZoom.toWorld(event.clientX, event.clientY), event.detail);
}

/* ==================== 楼层底图 ==================== */

const { mutate: uploadImage, isPending: uploading } = useMutation({
  // 目标楼层与所属建筑必须在发起时锁定：上传途中切了层/建筑，
  // 回调里再读 floorId / buildingId 就是另一处了；两处缓存都是 staleTime: Infinity，
  // 失效打偏后原楼层永不重取，切回去会像没上传成功。
  mutationFn: async (file: File) => {
    const target = floorId.value;
    const owner = buildingId.value;
    await mapService.UploadFloorImage(target, file);
    return { floorId: target, buildingId: owner };
  },
  onSuccess: async (result) => {
    await invalidateFloorOf(result.floorId);
    await queryClient.invalidateQueries({ queryKey: [MAP_QUERY_KEY.FLOORS, result.buildingId] });
    if (result.floorId === floorId.value) imageShown.value = true;
    ElMessage.success("底图已上传");
  },
  onError: (err: Error) => ElMessage.error(err.message)
});

function onImageChange(uploadFile: UploadFile) {
  const file = uploadFile.raw;
  if (!file) return;
  // 上传按钮已按 imageWriteBlocked 禁用，这里只校验文件本身是否可传。
  if (!/^image\/(png|jpeg)$/.test(file.type)) {
    ElMessage.error("底图须为 PNG 或 JPEG");
    return;
  }
  if (file.size > IMAGE_LIMIT) {
    ElMessage.error("底图须为 5MB 以内的图片");
    return;
  }
  uploadImage(file);
}

const { mutate: clearImage, isPending: clearingImage } = useMutation({
  mutationFn: async () => {
    const target = floorId.value;
    const owner = buildingId.value;
    await mapService.ClearFloorImage(target);
    return { floorId: target, buildingId: owner };
  },
  onSuccess: async (result) => {
    await invalidateFloorOf(result.floorId);
    await queryClient.invalidateQueries({ queryKey: [MAP_QUERY_KEY.FLOORS, result.buildingId] });
    ElMessage.success("底图已清除");
  },
  onError: (err: Error) => ElMessage.error(err.message)
});

/**
 * 底图写操作的可点条件。
 * 上传与清除覆盖的是同一列的底图，两条请求并发时先到的那次改动被静默抹掉；
 * 楼层/建筑删除在途时底图请求还会打到一条正在消失的记录上。
 * 这些状态都能由按钮自身表达，原先写成「点了再弹提示」，用户要试一次才知道此刻不能点。
 */
const imageWriteBlocked = computed(
  () =>
    uploading.value ||
    clearingImage.value ||
    structureWritePending.value ||
    savingFloor.value ||
    creatingBuilding.value ||
    switchingFloor.value ||
    switchingBuilding.value
);
const imageWriteTitle = computed(() => {
  if (uploading.value) return "底图正在上传，请稍候";
  if (clearingImage.value) return "底图正在清除，请稍候";
  if (structureWritePending.value) return "楼层/建筑正在删除，请稍候";
  // 底图按楼层挂载：楼层尺寸/名称正在保存或建筑正在新建时，底图会挂到一个还在变的楼层上。
  if (savingFloor.value || creatingBuilding.value) return "楼层/建筑信息正在保存，请稍候";
  if (switchingFloor.value || switchingBuilding.value) return "楼层/建筑状态正在切换，请稍候";
  return "";
});

/** 底图不在撤销栈里，删掉就找不回来：必须先确认，避免误点一下白描整层轮廓。 */
async function confirmClearImage() {
  if (!floor.value?.has_image) return;
  // 清除按钮已按 imageWriteBlocked 禁用，这里只负责确认与发起。
  const ok = await askConfirm(
    `清除「${floor.value.name}」的底图？清除后需重新上传，且无法撤销`,
    "清除底图",
    "清除"
  );
  if (!ok) return;
  clearImage();
}

/* ==================== 建筑与楼层管理 ==================== */

const buildingDialog = ref(false);
const editingBuilding = ref<MapModel.Building | null>(null);
const buildingFormError = ref("");
const buildingForm = reactive({
  name: "",
  points: [] as [number, number][],
  poiLng: 0,
  poiLat: 0,
  poiName: ""
});

/**
 * 打开弹窗时的表单快照：保存按钮只在内容真变了时才可用。
 * 与图元属性面板的 formDirty 同一判据——没改也发请求会白跑一次并提示「已保存」，
 * 用户会以为自己刚改的内容没生效。
 */
const buildingSnapshot = ref("");

function buildingSignature() {
  return JSON.stringify({
    name: buildingForm.name.trim(),
    points: buildingForm.points,
    poiLng: buildingForm.poiLng,
    poiLat: buildingForm.poiLat,
    poiName: buildingForm.poiName
  });
}

/** 新建时无「已保存内容」可比，交给提交校验把关，故恒可保存。 */
const buildingDirty = computed(
  () => !editingBuilding.value || buildingSignature() !== buildingSnapshot.value
);

/**
 * 表单相对「打开时快照」是否真被改过。
 * 关闭守卫不能复用 buildingDirty：新建态它恒为 true，
 * 刚打开就点取消也会被拦一次确认框。新建时快照取的也是刚重置后的内容，故两边口径一致。
 */
const buildingEdited = computed(() => buildingSignature() !== buildingSnapshot.value);

/**
 * 关闭建筑弹窗前的草稿守卫。
 * 点取消 / 点 X / 按 Esc 都会把已描的轮廓与定位点一并丢掉，静默清掉等于让人白描一遍；
 * 与属性面板「未保存的属性修改已放弃」同一契约，因轮廓是手工描点、重做成本高，这里改用二次确认。
 * 保存成功走的是直接置 false，不经过这里，故不会误报。
 */
async function closeBuildingDialog(done?: () => void) {
  if (buildingEdited.value) {
    const ok = await askConfirm(
      "放弃未保存的建筑信息？已描的轮廓与定位点都不会保存",
      "放弃修改",
      "放弃"
    );
    if (!ok) return;
  }
  if (done) done();
  else buildingDialog.value = false;
}

/** 打开即重置：取消过的轮廓与定位点不能残留到下一次新建，否则会带着旧建筑的数据提交。 */
function openCreateBuilding() {
  editingBuilding.value = null;
  buildingForm.name = "";
  buildingForm.points = [];
  buildingForm.poiLng = 0;
  buildingForm.poiLat = 0;
  buildingForm.poiName = "";
  buildingSnapshot.value = buildingSignature();
  buildingFormError.value = "";
  buildingDialog.value = true;
}

function openEditBuilding(item: MapModel.Building) {
  editingBuilding.value = item;
  buildingForm.name = item.name;
  buildingForm.points = footprintPointsOf(item.footprint);
  buildingForm.poiLng = Number(item.poi_lng);
  buildingForm.poiLat = Number(item.poi_lat);
  buildingForm.poiName = item.poi_name;
  // 快照必须回读之后再取，否则拿新建时的空签名做基准，一打开就显示「已改动」。
  buildingSnapshot.value = buildingSignature();
  buildingFormError.value = "";
  buildingDialog.value = true;
}

/** 选中 POI 时若名称仍为空，顺手带出建筑名：省一次手填，也避免两处名字对不上。 */
function onPickPoi(value: { lng: number; lat: number; name: string }) {
  buildingForm.poiLng = value.lng;
  buildingForm.poiLat = value.lat;
  buildingForm.poiName = value.name;
  if (!buildingForm.name.trim() && value.name) buildingForm.name = value.name;
}

const venueCenter = computed(() => ({
  lng: Number(venueQuery.data.value?.lng ?? 0),
  lat: Number(venueQuery.data.value?.lat ?? 0)
}));

/** 轮廓按后端约定的多边形结构序列化。 */
function footprintOf(points: [number, number][]): string {
  return JSON.stringify({ type: "polygon", points });
}

const { mutate: createBuilding, isPending: creatingBuilding } = useMutation({
  // 场馆 id 在发起时锁定：建筑缓存是 staleTime: Infinity，
  // 回调里再读 props.venueId 可能是用户中途切过去的另一个场馆，失效打偏后原场馆永不重取。
  mutationFn: async (): Promise<{ id: number; venueId: number; created: boolean }> => {
    const target = props.venueId;
    const payload: MapModel.BuildingInput = {
      venueId: target,
      name: buildingForm.name.trim(),
      footprint: footprintOf(buildingForm.points),
      poiLng: buildingForm.poiLng,
      poiLat: buildingForm.poiLat,
      poiName: buildingForm.poiName.trim()
    };
    const editing = editingBuilding.value;
    if (editing) {
      await mapService.UpdateBuilding(editing.id, payload);
      return { id: editing.id, venueId: target, created: false };
    }
    const created = await mapService.CreateBuilding(payload);
    return { id: created.id, venueId: target, created: true };
  },
  onSuccess: async (saved) => {
    buildingDialog.value = false;
    editingBuilding.value = null;
    buildingForm.name = "";
    buildingForm.points = [];
    buildingForm.poiLng = 0;
    buildingForm.poiLat = 0;
    buildingForm.poiName = "";
    await queryClient.invalidateQueries({ queryKey: [MAP_QUERY_KEY.BUILDINGS, saved.venueId] });
    // 保存途中切了场馆：新建筑属于旧场馆，把当前选中改过去会指向一个不在列表里的建筑。
    if (saved.venueId === props.venueId) buildingId.value = saved.id;
    ElMessage.success(saved.created ? "建筑已创建" : "建筑已保存");
  },
  onError: (err: Error) => {
    buildingFormError.value = err.message;
  }
});

const { mutate: removeBuilding, isPending: removingBuilding } = useMutation({
  mutationFn: async (input: { id: number; floorIds: number[] }) => {
    const target = props.venueId;
    await mapService.DeleteBuilding(input.id);
    return { ...input, venueId: target };
  },
  onSuccess: async (result) => {
    // 后端级联删除楼层，这些楼层的历史条目已无处可落：不丢弃的话，
    // 撤销时会切到一个不存在的楼层，提示成功却什么都没发生。
    for (const id of result.floorIds) history.dropFloor(id);
    // 正开在被删建筑上的弹窗必须关掉：再点保存只会拿到 404，
    // 表单里还是旧建筑的轮廓与尺寸，用户会以为改上去了。
    if (editingBuilding.value?.id === result.id) {
      buildingDialog.value = false;
      editingBuilding.value = null;
      ElMessage.info("该建筑已被删除，建筑设置已关闭");
    }
    if (editingFloor.value && result.floorIds.includes(editingFloor.value.id)) {
      floorDialog.value = false;
      editingFloor.value = null;
      ElMessage.info("所属建筑已被删除，楼层设置已关闭");
    }
    await queryClient.invalidateQueries({ queryKey: [MAP_QUERY_KEY.BUILDINGS, result.venueId] });
    // 与删楼层同源：当前建筑指向被删的这栋时，必须等建筑列表刷新完再清，
    // 否则 watch 会用旧列表把 buildingId 兜底回已删除的 id，进而请求它的楼层。
    if (buildingId.value === result.id) {
      buildingId.value = 0;
      floorId.value = 0;
    }
    ElMessage.success("建筑已删除");
  },
  onError: (err: Error) => ElMessage.error(err.message)
});

/**
 * 删除楼层/建筑前必须先等图元的写请求落地。
 * 这些请求成功后要失效「它所属的楼层」缓存并向历史栈压一条带 floorId 的条目；
 * 楼层被删掉后 dropFloor 早已跑完，后到的条目就漏网了——撤销时切到一个不存在的楼层，
 * 提示成功却什么都没发生。图元写请求本身也会打到正在被级联删除的记录上。
 * 返回当前不能删除的原因，空闲返回空串：按钮禁用态与点击后的提示共用这一处判定。
 */
const structureRemoveBlockedReason = computed(() => {
  // 楼层/建筑自身的删除在途：删除建筑会级联清空其下楼层，
  // 与正在飞的楼层删除打到同一批记录，后到的那一发只会拿到 404。
  if (removingBuilding.value) return "建筑正在删除，请稍候";
  if (removingFloor.value) return "楼层正在删除，请稍候";
  if (committedMove.value) return "图元位置正在保存，请稍候";
  if (shapeWritePending.value) return "图元写操作尚未完成，请稍候";
  // 楼层/建筑自身的写请求同样会与这次删除抢同一条记录：
  // 保存回包晚于删除时会打出「楼层已保存」，用户以为改动生效，实际那条楼层已不存在。
  if (savingFloor.value || creatingBuilding.value) return "建筑/楼层信息正在保存，请稍候";
  if (switchingFloor.value || switchingBuilding.value) return "建筑/楼层状态正在切换，请稍候";
  // 底图写请求在途：楼层被删后底图上传回包会失效一个已不存在的楼层，且提示「底图已上传」。
  if (uploading.value || clearingImage.value) return "底图正在处理，请稍候";
  return "";
});

/**
 * 删除楼层 / 删除建筑的完整约束：写请求在途，或该楼层 / 该建筑下存在未到期占用。
 * 占用按作用域分开判定——本层没占用不代表本栋没占用，两者共用一条原因串会让
 * 「删楼层」被别的楼层占用无辜挡住。
 */
const floorRemoveBlockedReason = computed(
  () => structureRemoveBlockedReason.value || floorOccupiedReason.value
);

const buildingRemoveBlockedReason = computed(
  () => structureRemoveBlockedReason.value || buildingOccupiedReason.value
);

const floorRemoveTitle = computed(() =>
  floorRemoveBlockedReason.value ? `${floorRemoveBlockedReason.value}再删除` : ""
);

const buildingRemoveTitle = computed(() =>
  buildingRemoveBlockedReason.value ? `${buildingRemoveBlockedReason.value}再删除` : ""
);

/** 函数入口兜底：按钮已按上面的原因串禁用，这里挡住键盘/程序化调用。 */
function structureWriteBlocked(reason: string, title: string): boolean {
  if (!reason) return false;
  ElMessage.info(title);
  return true;
}

/** 删除建筑会连带清空其楼层与图元，且其下有未结束占用时后端会拒绝。 */
async function confirmRemoveBuilding(item: MapModel.Building) {
  // 请求在途时再点一次会叠出第二个确认框，确认后发第二发请求，后端只会返回 404。
  if (removingBuilding.value) return;
  if (structureWriteBlocked(buildingRemoveBlockedReason.value, buildingRemoveTitle.value)) return;
  const ok = await askConfirm(
    `删除建筑「${item.name}」及其全部楼层与图元？`,
    "删除建筑"
  );
  if (!ok) return;
  // 楼层 id 必须在删除前取：删除后 floors 缓存里已经没有这栋建筑了。
  const floorIds = floors.value.map((floor) => floor.id);
  removeBuilding({ id: item.id, floorIds });
}

function submitBuilding() {
  buildingFormError.value = "";
  // 建筑正在删除：保存只会拿到 404，表单里还是旧轮廓，用户会以为改上去了。
  if (removingBuilding.value) {
    buildingFormError.value = "建筑正在删除，请稍候";
    return;
  }
  if (!buildingForm.name.trim()) {
    buildingFormError.value = "请填写建筑名称";
    return;
  }
  if (buildingForm.points.length < 3) {
    buildingFormError.value = "请在卫星影像上沿建筑外墙至少描 3 个点";
    return;
  }
  if (buildingForm.poiLng === 0 || buildingForm.poiLat === 0) {
    buildingFormError.value = "请搜索并选中高德建筑 POI，作为这栋楼的导航落点";
    return;
  }
  if (!insideFootprint(buildingForm.points, buildingForm.poiLng, buildingForm.poiLat)) {
    buildingFormError.value = "定位点落在轮廓外，请重新选点或调整轮廓";
    return;
  }
  createBuilding();
}

const floorDialog = ref(false);
const editingFloor = ref<MapModel.Floor | null>(null);
const floorFormError = ref("");
const floorForm = reactive({ name: "", level: 1, width: 100, depth: 100, height: 4 });

/**
 * 新建楼层沿用建筑轮廓：宽深由轮廓换算得出、外墙按轮廓生成，用户不必再手填尺寸。
 * 只在新建态提供——已有图元的楼层改宽深会让百分比坐标整体错位。
 */
const floorUseFootprint = ref(false);

const buildingFootprintPoints = computed(() => footprintPointsOf(building.value?.footprint ?? ""));
const buildingMetrics = computed(() => footprintMetrics(buildingFootprintPoints.value));
/** 轮廓可用：点数够成多边形且外接矩形非退化，才谈得上换算尺寸。 */
const footprintUsable = computed(
  () =>
    buildingFootprintPoints.value.length >= 3 &&
    buildingMetrics.value.width > 0 &&
    buildingMetrics.value.depth > 0
);

/** 向上取整到 0.1 米：取整若变小，轮廓顶点会溢出 0-100 的百分比区间。 */
function ceilTenth(value: number) {
  return Math.max(1, Math.ceil(value * 10) / 10);
}

const footprintSize = computed(() => ({
  width: ceilTenth(buildingMetrics.value.width),
  depth: ceilTenth(buildingMetrics.value.depth)
}));

/** 实际提交的宽深：开轮廓时取轮廓换算值，关闭时取手填值。 */
const floorSize = computed(() =>
  floorUseFootprint.value ? footprintSize.value : { width: floorForm.width, depth: floorForm.depth }
);

/**
 * 轮廓顶点 → 外墙线段（米制）。
 * 尺寸取整后比轮廓略大，差值居中分摊，外墙才不会整体偏向左上角；
 * 描轮廓常把起点再点一次收口，首尾重复点与共线点要先剔掉，否则一圈外墙会碎成许多小段。
 * 顶点再向内收一个边距：描边是有宽度的，中心线压在楼层边界上会被视口裁掉一半，
 * 屏幕上只剩一道贴着画布边框的细线，看起来像「外墙没生成」。
 */
function footprintWallPairs(size: { width: number; depth: number }): MeterPoint[][] {
  const metrics = buildingMetrics.value;
  const offsetX = (size.width - metrics.width) / 2;
  const offsetY = (size.depth - metrics.depth) / 2;
  // 边距取 1 米，但不超过边长的 1/20：小楼层按比例收，避免收完把轮廓压扁成一条线。
  const inset = Math.min(1, size.width / 20, size.depth / 20);
  const clamp = (value: number, max: number) => Math.min(Math.max(value, inset), max - inset);
  const points = metrics.points.map(([x, y]) => ({
    x: clamp(x + offsetX, size.width),
    y: clamp(y + offsetY, size.depth)
  }));
  const close = (a: MeterPoint, b: MeterPoint) => Math.hypot(a.x - b.x, a.y - b.y) < 0.05;
  const unique: MeterPoint[] = [];
  for (const point of points) {
    const last = unique[unique.length - 1];
    if (last && close(last, point)) continue;
    unique.push(point);
  }
  while (unique.length > 1) {
    const first = unique[0];
    const last = unique[unique.length - 1];
    if (!first || !last || !close(first, last)) break;
    unique.pop();
  }
  if (unique.length < 3) return [];
  const corners: MeterPoint[] = [];
  for (let i = 0; i < unique.length; i += 1) {
    const prev = unique[(i - 1 + unique.length) % unique.length];
    const cur = unique[i];
    const next = unique[(i + 1) % unique.length];
    if (!prev || !cur || !next) continue;
    const base = Math.hypot(next.x - prev.x, next.y - prev.y);
    const cross = (cur.x - prev.x) * (next.y - prev.y) - (cur.y - prev.y) * (next.x - prev.x);
    // 用垂距判定共线：叉积带面积量纲，直接比阈值会随边长变化而失效。
    if (base > 0 && Math.abs(cross) / base < 0.1) continue;
    corners.push(cur);
  }
  if (corners.length < 3) return [];
  const pairs: MeterPoint[][] = [];
  for (let i = 0; i < corners.length; i += 1) {
    const from = corners[i];
    const to = corners[(i + 1) % corners.length];
    if (!from || !to) continue;
    pairs.push([from, to]);
  }
  return pairs;
}

/** 与建筑弹窗同源：编辑已保存的楼层时，没改就不该发一次空请求。 */
const floorSnapshot = ref("");

function floorSignature() {
  return JSON.stringify({
    name: floorForm.name.trim(),
    level: floorForm.level,
    width: floorForm.width,
    depth: floorForm.depth,
    height: floorForm.height,
    useFootprint: floorUseFootprint.value
  });
}

const floorDirty = computed(
  () => !editingFloor.value || floorSignature() !== floorSnapshot.value
);

/**
 * 相对打开时快照是否真被改过。
 * 关闭守卫不能用 floorDirty：新建态它恒为 true，刚打开就点取消也会被拦一次。
 */
const floorEdited = computed(() => floorSignature() !== floorSnapshot.value);

/**
 * 关闭楼层弹窗前的草稿守卫，与建筑弹窗同源：
 * 改了一半的层号/尺寸被取消、X、Esc 静默丢掉，用户会以为设置已生效。
 */
async function closeFloorDialog(done?: () => void) {
  if (floorEdited.value) {
    const ok = await askConfirm("放弃未保存的楼层设置？", "放弃修改", "放弃");
    if (!ok) return;
  }
  if (done) done();
  else floorDialog.value = false;
}

/**
 * 已有图元的楼层改物理尺寸会被后端拒绝，直接锁住宽/深输入。
 * 只锁宽/深：后端只校验这两项（百分比坐标依赖米制尺寸），层高改了不会让已画内容错位。
 */
const sizeLocked = computed(() => Boolean(editingFloor.value) && shapes.value.length > 0);

function openCreateFloor() {
  editingFloor.value = null;
  const next = floors.value.length > 0 ? Math.max(...floors.value.map((item) => item.level)) + 1 : 1;
  floorForm.name = `${next} 层`;
  floorForm.level = next;
  // 建筑已描轮廓时默认沿用：楼层本就该与建筑占地一致，再手填一遍尺寸只会和地图对不上。
  floorUseFootprint.value = footprintUsable.value;
  const size = footprintUsable.value ? footprintSize.value : { width: 100, depth: 100 };
  floorForm.width = size.width;
  floorForm.depth = size.depth;
  floorForm.height = 4;
  floorSnapshot.value = floorSignature();
  floorFormError.value = "";
  floorDialog.value = true;
}

function openEditFloor(item: MapModel.Floor) {
  editingFloor.value = item;
  // 已保存的楼层尺寸是既成事实，轮廓换算值不能覆盖它，编辑态一律不提供该开关。
  floorUseFootprint.value = false;
  floorForm.name = item.name;
  floorForm.level = item.level;
  floorForm.width = Number(item.width_meters);
  floorForm.depth = Number(item.depth_meters);
  floorForm.height = Number(item.height_meters);
  // 回读之后再取快照，否则基准是上一次的表单，一打开就判成已改动。
  floorSnapshot.value = floorSignature();
  floorFormError.value = "";
  floorDialog.value = true;
}

const { mutate: saveFloor, isPending: savingFloor } = useMutation({
  // 目标楼层与建筑都在发起时锁定：楼层缓存是 staleTime: Infinity，
  // 回调里再读 floorId / buildingId 已可能是用户中途切过去的另一个对象，失效打偏后原数据永不重取。
  mutationFn: async (): Promise<{
    id: number;
    buildingId: number;
    created: boolean;
    walls: { id: number; payload: MapModel.ShapeInput }[];
    wallFailed: number;
    token: number;
  }> => {
    const target = buildingId.value;
    const token = sessionToken.value;
    // 开轮廓时宽深由轮廓换算，关闭时取手填值；编辑态开关恒为假，等同原样提交。
    const size = floorSize.value;
    const payload: MapModel.FloorInput = {
      buildingId: target,
      name: floorForm.name.trim(),
      level: floorForm.level,
      widthMeters: size.width,
      depthMeters: size.depth,
      heightMeters: floorForm.height
    };
    if (editingFloor.value) {
      const id = editingFloor.value.id;
      await mapService.UpdateFloor(id, payload);
      return { id, buildingId: target, created: false, walls: [], wallFailed: 0, token };
    }
    const created = await mapService.CreateFloor(payload);
    if (!floorUseFootprint.value || !footprintUsable.value) {
      return { id: created.id, buildingId: target, created: true, walls: [], wallFailed: 0, token };
    }
    // 外墙沿轮廓实际顶点走，凹角与异形楼一并还原；轮廓顶点本身就是相对外接矩形左上角的米制坐标。
    const world: WorldSize = { width: size.width, height: size.depth };
    const pairs = footprintWallPairs(size);
    const walls: { id: number; payload: MapModel.ShapeInput }[] = [];
    let wallFailed = 0;
    for (const pair of pairs) {
      const wallPayload: MapModel.ShapeInput = {
        floorId: created.id,
        kind: "WALL",
        name: KIND_DEFAULT_NAME.WALL,
        geometry: toShapeGeometry("segment", pair, world),
        availability: "AVAILABLE",
        note: ""
      };
      try {
        const wall = await mapService.CreateShape(wallPayload);
        walls.push({ id: wall.id, payload: wallPayload });
      } catch {
        // 外墙是新建楼层的附带动作：单条失败不该让整次保存失败，楼层本身已落库。
        wallFailed += 1;
      }
    }
    return { id: created.id, buildingId: target, created: true, walls, wallFailed, token };
  },
  onSuccess: async (result) => {
    floorDialog.value = false;
    // 保存途中切了建筑：新楼层属于旧建筑，把当前楼层改过去会让画布加载另一栋楼的楼层，
    // 图元与底图全都错位，且楼层下拉里根本找不到这个 id。
    if (result.created && result.buildingId === buildingId.value) floorId.value = result.id;
    await queryClient.invalidateQueries({ queryKey: [MAP_QUERY_KEY.FLOORS, result.buildingId] });
    // 楼层信息与图元在同一份缓存里：改的是哪层就失效哪层，改完别的层再切回去才不会看到旧尺寸。
    await invalidateFloorOf(result.id);
    // 会话已重置（切场馆/切建筑）：外墙条目记的是旧建筑的楼层，压进已清空的历史栈只会让撤销打空。
    if (result.token === sessionToken.value) {
      historyCreateBatch(result.walls, result.id, "生成外墙");
    }
    if (result.wallFailed > 0) {
      ElMessage.warning(`楼层已保存，但有 ${result.wallFailed} 段外墙未能生成`);
      return;
    }
    ElMessage.success("楼层已保存");
  },
  onError: (err: Error) => {
    floorFormError.value = err.message;
  }
});

function submitFloor() {
  floorFormError.value = "";
  // 楼层或所属建筑正在删除：保存只会拿到 404，弹窗里还是旧尺寸。
  if (removingFloor.value || removingBuilding.value) {
    floorFormError.value = "楼层/建筑正在删除，请稍候";
    return;
  }
  if (!floorForm.name.trim()) {
    floorFormError.value = "请填写楼层名称";
    return;
  }
  // 校验实际提交值：开轮廓时宽深由轮廓换算，手填框已隐藏，校验它没有意义。
  const size = floorSize.value;
  if (size.width <= 0 || size.depth <= 0 || floorForm.height <= 0) {
    floorFormError.value = "面宽、进深、层高都必须大于 0";
    return;
  }
  if (floorUseFootprint.value && !footprintUsable.value) {
    floorFormError.value = "建筑轮廓不可用，请关闭「沿用建筑轮廓」后手动填写尺寸";
    return;
  }
  saveFloor();
}

const { mutate: removeFloor, isPending: removingFloor } = useMutation({
  // 所属建筑发起时锁定：楼层列表缓存是 staleTime: Infinity，
  // 回调里再读 buildingId 可能是用户中途切过去的另一个建筑，失效打偏后原列表永不重取。
  mutationFn: async (id: number) => {
    const target = buildingId.value;
    await mapService.DeleteFloor(id);
    return { id, buildingId: target };
  },
  onSuccess: async (result) => {
    // 该楼层的历史条目已无处可落，留着只会在撤销时打到不存在的楼层。
    history.dropFloor(result.id);
    // 「楼层设置」弹窗若正开在刚被删掉的这一层，留着它再点保存只会拿到 404，
    // 表单里还是那层的旧尺寸，用户会以为设置改上去了。
    if (editingFloor.value?.id === result.id) {
      floorDialog.value = false;
      editingFloor.value = null;
      ElMessage.info("该楼层已被删除，楼层设置已关闭");
    }
    await queryClient.invalidateQueries({ queryKey: [MAP_QUERY_KEY.FLOORS, result.buildingId] });
    // 当前楼层指向被删的这层时，必须等楼层列表刷新完再清：
    // 缓存未失效时 floors 还是旧列表，watch 会立刻把 floorId 兜底回刚删掉的 id，
    // 于是又对已不存在的楼层发一次请求（404），画布还会闪一下空态。
    if (floorId.value === result.id) floorId.value = 0;
    ElMessage.success("楼层已删除");
  },
  onError: (err: Error) => ElMessage.error(err.message)
});

async function confirmRemoveFloor(item: MapModel.Floor) {
  if (removingFloor.value) return;
  if (structureWriteBlocked(floorRemoveBlockedReason.value, floorRemoveTitle.value)) return;
  const ok = await askConfirm(
    `删除「${item.name}」及其全部图元？`,
    "删除楼层"
  );
  if (!ok) return;
  removeFloor(item.id);
}

const { mutate: changeFloorStatus, isPending: switchingFloor } = useMutation({
  mutationFn: async (input: { id: number; status: MapModel.MapStatus }) => {
    const target = buildingId.value;
    await mapService.FloorStatus(input.id, { status: input.status });
    return { ...input, buildingId: target };
  },
  onSuccess: async (result) => {
    await queryClient.invalidateQueries({ queryKey: [MAP_QUERY_KEY.FLOORS, result.buildingId] });
    await invalidateFloorOf(result.id);
    ElMessage.success(result.status === "PUBLISHED" ? "楼层已发布" : "楼层已停用");
  },
  onError: (err: Error) => ElMessage.error(err.message)
});

const { mutate: changeBuildingStatus, isPending: switchingBuilding } = useMutation({
  mutationFn: async (input: { id: number; status: MapModel.MapStatus }) => {
    const target = props.venueId;
    await mapService.BuildingStatus(input.id, { status: input.status });
    return { ...input, venueId: target };
  },
  onSuccess: async (result) => {
    await queryClient.invalidateQueries({ queryKey: [MAP_QUERY_KEY.BUILDINGS, result.venueId] });
    ElMessage.success(result.status === "PUBLISHED" ? "建筑已发布" : "建筑已停用");
  },
  onError: (err: Error) => ElMessage.error(err.message)
});

function publishBuilding(item: MapModel.Building) {
  if (switchingBuilding.value) return;
  // 建筑正在删除：状态切换只会拿到 404，用户看到报错却不知道是删除先到了。
  // 按钮已按 buildingWriteBlocked 禁用，这里只兜住键盘/程序化调用。
  if (removingBuilding.value) {
    ElMessage.info("建筑正在删除，请稍候");
    return;
  }
  changeBuildingStatus({
    id: item.id,
    status: item.status === "PUBLISHED" ? "DISABLED" : "PUBLISHED"
  });
}

function publishFloor(item: MapModel.Floor) {
  if (switchingFloor.value) return;
  // 楼层或所属建筑正在删除：状态切换只会拿到 404。
  // 按钮已按 floorWriteBlocked 禁用，这里只兜住键盘/程序化调用。
  if (removingFloor.value || removingBuilding.value) {
    ElMessage.info("楼层/建筑正在删除，请稍候");
    return;
  }
  changeFloorStatus({
    id: item.id,
    status: item.status === "PUBLISHED" ? "DISABLED" : "PUBLISHED"
  });
}

const STATUS_TEXT: Record<MapModel.MapStatus, string> = {
  DRAFT: "草稿",
  PUBLISHED: "已发布",
  DISABLED: "已停用"
};

/** 绘制提示：告诉 ADMIN 当前工具怎么收尾，避免画一半不知道双击。 */
const hint = computed(() => {
  const value = spec.value.value;
  if (value === "wall") {
    return draw.drawing.value
      ? "继续单击接龙或按住拖拽，右键 / 回车 / 双击结束，退格撤回上一段"
      : "单击定起点再拖拽，或直接按住拖出一段墙；右键 / 回车 / 双击结束";
  }
  if (value === "room-polygon") {
    return draw.drawing.value
      ? "继续点击落点，右键 / 回车 / 双击闭合，退格撤回上一点"
      : "点击落点开始画多边形房间，右键 / 回车 / 双击闭合";
  }
  // 拖拽类工具没有「完成」按钮，只能靠 Esc / 右键放弃，必须在提示里写明出口。
  if (value === "room-rect" || value === "booth") return "按住拖拽出矩形，Esc 或右键放弃";
  if (value === "door") return "在墙体附近点击，自动吸附最近墙段";
  if (value === "pin") return "点击落点放置设施";
  // 有向图元的朝向只能靠拖动方向表达，单击会得到朝右的默认朝向，必须写清。
  if (value === "stair" || value === "escalator" || value === "elevator" || value === "entrance") {
    return "按住定位置，拖出方向后松手；直接单击则默认朝东";
  }
  if (value === "erase") return "点击图元即删除，可连续擦除，Ctrl+Z 可撤销";
  if (value === "select") {
    return selectedShape.value
      ? "拖拽图元可移动，右键可复制/删除，Delete 删除，Esc 取消选中"
      : "点击图元选中，在右侧属性面板修改，右键图元可直接复制/删除";
  }
  if (draw.drawing.value) return "Esc 取消当前绘制";
  return "";
});

/**
 * 补执行记下的撤销/重做意图。
 * 必须注册在全部在途标志（新建/保存/删除/移动/删结构）都定义之后：
 * watch 注册时会立即求值一次，放在它们之前会踩到暂时性死区。
 */
watch(historyLocked, (locked) => {
  if (locked) return;
  const intent = pendingHistoryIntent.value;
  if (!intent) return;
  pendingHistoryIntent.value = null;
  if (intent === "undo") doUndo();
  else doRedo();
});
</script>

<template>
  <section :class="styles.root">
    <div v-if="venueId > 0" :class="styles.selector">
      <div :class="styles.selectorItem">
        <span :class="styles.selectorLabel">建筑</span>
        <el-select v-model="buildingId" size="small" placeholder="选择建筑" :class="styles.field">
          <el-option v-for="item in buildings" :key="item.id" :value="item.id" :label="item.name" />
        </el-select>
      </div>
      <el-button size="small" :disabled="venueId <= 0" @click="openCreateBuilding()">新建建筑</el-button>
      <el-button
        v-if="building"
        size="small"
        :disabled="buildingWritePending"
        :title="buildingWriteTitle"
        @click="openEditBuilding(building)"
      >建筑设置</el-button>
      <el-button
        v-if="building"
        size="small"
        :type="building.status === 'PUBLISHED' ? 'warning' : 'primary'"
        :loading="switchingBuilding"
        :disabled="buildingWritePending"
        :title="buildingWriteTitle"
        @click="publishBuilding(building)"
      >
        {{ building.status === "PUBLISHED" ? "停用建筑" : "发布建筑" }}
      </el-button>
      <el-button
        v-if="building"
        size="small"
        type="danger"
        plain
        :loading="removingBuilding"
        :disabled="buildingRemoveBlockedReason !== ''"
        :title="buildingRemoveTitle"
        @click="confirmRemoveBuilding(building)"
      >
        删除建筑
      </el-button>

      <div :class="styles.selectorItem">
        <span :class="styles.selectorLabel">楼层</span>
        <!-- 0 是内部「无楼层」哨兵值，直接绑给 el-select 会被当成有效选项显示成裸「0」，
             占位文案随之失效；故对外只暴露 undefined，让「选择楼层」正常显示。 -->
        <el-select
          :model-value="floorId > 0 ? floorId : undefined"
          size="small"
          placeholder="选择楼层"
          :class="styles.field"
          @update:model-value="(value: number | undefined) => (floorId = value ?? 0)"
        >
          <el-option
            v-for="item in floors"
            :key="item.id"
            :value="item.id"
            :label="`${item.name}（${item.width_meters}×${item.depth_meters} 米）`"
          />
        </el-select>
      </div>
      <el-button
        size="small"
        :disabled="buildingId <= 0 || floorWritePending"
        :title="floorWriteTitle"
        @click="openCreateFloor"
      >新建楼层</el-button>
      <el-button
        v-if="floor"
        size="small"
        :disabled="floorWritePending"
        :title="floorWriteTitle"
        @click="openEditFloor(floor)"
      >楼层设置</el-button>
      <el-button
        v-if="floor"
        size="small"
        :type="floor.status === 'PUBLISHED' ? 'warning' : 'primary'"
        :loading="switchingFloor"
        :disabled="floorWritePending"
        :title="floorWriteTitle"
        @click="publishFloor(floor)"
      >
        {{ floor.status === "PUBLISHED" ? "停用楼层" : "发布楼层" }}
      </el-button>
      <el-button
        v-if="floor"
        size="small"
        type="danger"
        plain
        :loading="removingFloor"
        :disabled="floorRemoveBlockedReason !== ''"
        :title="floorRemoveTitle"
        @click="confirmRemoveFloor(floor)"
      >
        删除楼层
      </el-button>
    </div>

    <EmptyState
      v-if="venueId <= 0"
      description="没有指定场馆"
    />
    <LoadingContainer
      v-else-if="buildingsLoading"
      :loading="true"
      text="正在加载建筑"
      :class="styles.loadingBlock"
    />
    <EmptyState
      v-else-if="buildings.length === 0"
      description="该场馆还没有建筑"
    >
      <template #extra>
        <el-button type="primary" @click="openCreateBuilding()">新建建筑</el-button>
      </template>
    </EmptyState>
    <LoadingContainer
      v-else-if="floorsLoading"
      :loading="true"
      text="正在加载楼层"
      :class="styles.loadingBlock"
    />
    <EmptyState
      v-else-if="floors.length === 0"
      description="该建筑还没有楼层"
    >
      <template #extra>
        <el-button type="primary" @click="openCreateFloor">新建楼层</el-button>
      </template>
    </EmptyState>

    <div v-else :class="styles.body">
      <div :class="styles.main">
        <div :class="styles.toolbar">
          <div :class="styles.toolGroup">
            <el-button
              v-for="item in TOOLS"
              :key="item.value"
              size="small"
              :class="[styles.iconButton, tool === item.value ? styles.toolActive : '']"
              :title="item.label"
              @click="tool = item.value"
            >
              <component :is="item.icon" />
            </el-button>

            <el-select v-if="tool === 'pin'" v-model="pinKind" size="small" :class="styles.toolSelect">
              <el-option v-for="kind in PIN_KINDS" :key="kind" :value="kind" :label="KIND_LABEL[kind]" />
            </el-select>
          </div>

          <span :class="styles.toolDivider" />

          <el-button
            size="small"
            :class="[styles.iconButton, snap ? styles.toolActive : '']"
            :title="snapTitle"
            @click="snap = !snap"
          >
            <component :is="MagnetIcon" />
          </el-button>
          <el-button
            size="small"
            :class="[styles.iconButton, showGrid ? styles.toolActive : '']"
            :title="gridTitle"
            @click="showGrid = !showGrid"
          >
            <component :is="showGrid ? GridIcon : GridOffIcon" />
          </el-button>

          <span :class="styles.toolDivider" />

          <el-button
            size="small"
            :class="styles.iconButton"
            :disabled="undoDisabled"
            :title="undoTitle"
            @click="doUndo()"
          >
            <component :is="UndoIcon" />
          </el-button>
          <el-button
            size="small"
            :class="styles.iconButton"
            :disabled="redoDisabled"
            :title="redoTitle"
            @click="doRedo()"
          >
            <component :is="RedoIcon" />
          </el-button>
          <el-button
            v-if="spec.mode === 'click'"
            size="small"
            :class="styles.iconButton"
            :type="draw.canFinish.value ? 'primary' : 'default'"
            :disabled="!draw.canFinish.value"
            title="完成绘制"
            @click="draw.finish()"
          >
            <component :is="CheckIcon" />
          </el-button>

          <span :class="styles.toolDivider" />

          <el-button size="small" :class="styles.iconButton" title="缩小" @click="zoomOut">
            <component :is="ZoomOutIcon" />
          </el-button>
          <el-button size="small" :class="styles.iconButton" title="放大" @click="zoomIn">
            <component :is="ZoomInIcon" />
          </el-button>
          <el-button size="small" :class="styles.iconButton" title="适配画布" @click="fit">
            <component :is="FitIcon" />
          </el-button>
          <el-button
            size="small"
            :class="styles.textButton"
            :icon="PreviewIcon"
            @click="openPreview()"
          >
            预览
          </el-button>

          <span :class="styles.toolDivider" />

          <el-upload
            :auto-upload="false"
            :show-file-list="false"
            accept="image/png,image/jpeg"
            :disabled="imageWriteBlocked"
            @change="onImageChange"
          >
            <el-button
              size="small"
              :class="styles.textButton"
              :loading="uploading"
              :disabled="imageWriteBlocked"
              :icon="floor?.has_image ? ImageEditIcon : ImagePlusIcon"
              :title="imageWriteTitle || undefined"
            >
              {{ floor?.has_image ? "替换底图" : "上传底图" }}
            </el-button>
          </el-upload>
          <el-button
            v-if="floor?.imageUrl"
            size="small"
            :class="[styles.iconButton, imageShown ? styles.toolActive : '']"
            :title="imageShown ? '隐藏底图' : '显示底图'"
            @click="imageShown = !imageShown"
          >
            <component :is="imageShown ? EyeIcon : EyeOffIcon" />
          </el-button>
          <el-button
            v-if="floor?.has_image"
            size="small"
            type="danger"
            plain
            :class="styles.iconButton"
            :loading="clearingImage"
            :disabled="imageWriteBlocked"
            :title="imageWriteTitle || '清除底图'"
            @click="confirmClearImage()"
          >
            <component :is="ImageMinusIcon" />
          </el-button>
        </div>

        <div :class="styles.canvasWrap" :style="{ height: CANVAS_HEIGHT }">
          <LoadingContainer :class="styles.canvasHost" :loading="isLoading" text="正在加载楼层图元">
            <ErrorState v-if="error" :error="error" @btn-click="refetch()" />
            <div
              v-else
              ref="canvas"
              :class="[
                styles.canvas,
                spec.mode === 'none' ? styles.canvasPan : spec.mode === 'erase' ? styles.canvasErase : styles.canvasDraw
              ]"
              @wheel="onWheel"
              @pointerdown="onPointerDown"
              @pointermove="onPointerMove"
              @pointerleave="draw.handleLeave()"
              @click="onClick"
              @dblclick="draw.handleDoubleClick()"
              @contextmenu="onContextMenu"
            >
              <div
                :class="styles.viewport"
                :style="{ transform, width: `${world.width}px`, height: `${world.height}px` }"
              >
                <BackdropLayer
                  :image-url="floor?.imageUrl ?? ''"
                  :width="world.width"
                  :height="world.height"
                  :shown="imageShown"
                />
                <!-- 建筑轮廓参照线：楼体实际边界，弱化虚线，压在全部图元与网格之下不抢视觉权重 -->
                <svg
                  :class="styles.outlineLayer"
                  :viewBox="`0 0 ${world.width} ${world.height}`"
                  :style="{ '--grid-hairline': gridHairline }"
                  aria-hidden="true"
                >
                  <path v-if="buildingOutlinePath" :d="buildingOutlinePath" :class="styles.buildingOutline" />
                </svg>
                <GeometryLayer
                  :shapes="displayShapes"
                  :width="world.width"
                  :height="world.height"
                  :booth-states="boothStates"
                  :selected-id="selectedId"
                />
                <!-- 网格压在图元之上、编辑覆盖层之下：它是作图参照线，可关闭，不该被图元遮住 -->
                <svg
                  :class="styles.gridLayer"
                  :viewBox="`0 0 ${world.width} ${world.height}`"
                  :style="{ '--grid-hairline': gridHairline }"
                  aria-hidden="true"
                >
                  <g :class="styles.gridMinor">
                    <line
                      v-for="x in minorTicks.xs"
                      :key="`mx-${x}`"
                      :x1="x"
                      y1="0"
                      :x2="x"
                      :y2="world.height"
                    />
                    <line
                      v-for="y in minorTicks.ys"
                      :key="`my-${y}`"
                      x1="0"
                      :y1="y"
                      :x2="world.width"
                      :y2="y"
                    />
                  </g>
                  <g :class="styles.gridMajor">
                    <line
                      v-for="x in majorTicks.xs"
                      :key="`gx-${x}`"
                      :x1="x"
                      y1="0"
                      :x2="x"
                      :y2="world.height"
                    />
                    <line
                      v-for="y in majorTicks.ys"
                      :key="`gy-${y}`"
                      x1="0"
                      :y1="y"
                      :x2="world.width"
                      :y2="y"
                    />
                  </g>
                  <rect
                    :class="styles.canvasBoundary"
                    x="0"
                    y="0"
                    :width="world.width"
                    :height="world.height"
                  />
                </svg>
                <svg
                  :class="styles.overlay"
                  :viewBox="`0 0 ${world.width} ${world.height}`"
                  aria-hidden="true"
                >
                  <path v-if="selectedPath" :key="`sel-${selectedId}`" :d="selectedPath" :class="styles.selectedShape" />
                  <path v-if="previewPath" :d="previewPath" :class="styles.previewLine" />
                  <circle
                    v-for="(point, index) in draw.pending.value"
                    :key="`draft-${index}`"
                    :cx="point.x"
                    :cy="point.y"
                    r="0.6"
                    :class="styles.draftPoint"
                  />
                  <circle
                    v-if="spec.value === 'pin' && draw.cursor.value"
                    :cx="draw.cursor.value.x"
                    :cy="draw.cursor.value.y"
                    r="0.8"
                    :class="styles.draftPoint"
                  />
                  <path v-if="doorPreview" :d="segmentPath(doorPreview)" :class="styles.doorHint" />
                  <!-- 有向图元的朝向预览：锚点定住后随拖动方向实时转向 -->
                  <template v-if="draw.directedPreview.value">
                    <line
                      :x1="draw.directedPreview.value.anchor.x"
                      :y1="draw.directedPreview.value.anchor.y"
                      :x2="draw.directedPreview.value.tip.x"
                      :y2="draw.directedPreview.value.tip.y"
                      :class="styles.directedHint"
                    />
                    <circle
                      :cx="draw.directedPreview.value.anchor.x"
                      :cy="draw.directedPreview.value.anchor.y"
                      r="0.8"
                      :class="styles.draftPoint"
                    />
                  </template>
                </svg>
                <LabelsLayer :shapes="displayShapes" :inverse="inverse" />
                <PinsLayer
                  :shapes="displayShapes"
                  :inverse="inverse"
                  :selected-id="selectedId"
                  :inert="spec.mode !== 'none'"
                  @select="(shape) => selectShape(shape.id)"
                />
              </div>

              <div :class="styles.scale">
                <span :class="styles.scaleBar" :style="{ width: `${scaleBar.px}px` }" />
                <span>{{ scaleBar.meters }} 米</span>
              </div>
              <p v-if="hint" :class="styles.hint">{{ hint }}</p>

              <ul
                v-if="contextMenu"
                :class="styles.contextMenu"
                :style="{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }"
                @pointerdown.stop
                @click.stop
                @contextmenu.prevent
              >
                <li :class="styles.contextTitle">{{ contextMenu.shape.name || KIND_LABEL[contextMenu.shape.kind] }}</li>
                <li
                  :class="[styles.contextItem, contextDuplicateTitle ? styles.contextDisabled : '']"
                  :title="contextDuplicateTitle"
                  @click="contextDuplicateTitle ? undefined : runContextAction(duplicateShape)"
                >
                  <component :is="CopyIcon" />
                  <span>复制粘贴</span>
                </li>
                <li
                  :class="[
                    styles.contextItem,
                    styles.contextDanger,
                    contextRemoveTitle ? styles.contextDisabled : ''
                  ]"
                  :title="contextRemoveTitle"
                  @click="contextRemoveTitle ? undefined : runContextAction((shape) => confirmRemoveShape(shape))"
                >
                  <component :is="DeleteIcon" />
                  <span>删除</span>
                </li>
              </ul>
            </div>
          </LoadingContainer>
        </div>
      </div>

      <aside :class="styles.panel">
        <div :class="styles.panelHead">
          <h3 :class="styles.panelTitle">属性</h3>
          <span v-if="selectedShape" :class="styles.panelKind">{{ KIND_LABEL[selectedShape.kind] }}</span>
        </div>

        <p v-if="!selectedShape" :class="styles.panelEmpty">未选中图元</p>

        <div v-else :class="styles.panelForm">
          <div v-if="selectedOccupancyText" :class="styles.occupiedNote">
            <span :class="styles.occupiedTitle">未到期占用</span>
            <p>{{ selectedOccupancyText }}</p>
            <p :class="styles.occupiedHint">占用期间不可移动、改几何或删除，可改名称、备注与可用状态</p>
          </div>
          <div :class="styles.field">
            <span :class="styles.fieldLabel">名称</span>
            <el-input v-model="form.name" size="small" placeholder="如：A101 会议室" maxlength="80" />
          </div>
          <div :class="styles.field">
            <span :class="styles.fieldLabel">类型</span>
            <el-select v-model="form.kind" size="small">
              <el-option v-for="kind in kindOptions" :key="kind" :value="kind" :label="KIND_LABEL[kind]" />
            </el-select>
          </div>
          <div v-if="form.kind === 'BOOTH'" :class="styles.field">
            <span :class="styles.fieldLabel">可用状态</span>
            <el-select v-model="form.availability" size="small">
              <el-option value="AVAILABLE" label="可预订" />
              <el-option value="MAINTENANCE" label="维修中" />
            </el-select>
          </div>
          <div v-if="selectedDirected" :class="styles.field">
            <span :class="styles.fieldLabel">朝向</span>
            <el-slider v-model="form.angle" :min="0" :max="359" :step="1" size="small" />
            <div :class="styles.angleRow">
              <el-button
                v-for="item in ANGLE_PRESETS"
                :key="item.angle"
                size="small"
                :type="form.angle === item.angle ? 'primary' : 'default'"
                @click="form.angle = item.angle"
              >{{ item.label }}</el-button>
            </div>
          </div>
          <div :class="styles.field">
            <span :class="styles.fieldLabel">备注</span>
            <el-input v-model="form.note" size="small" type="textarea" :rows="3" maxlength="500" />
          </div>
          <div :class="styles.panelActions">
            <el-button
              size="small"
              type="primary"
              :disabled="!formDirty || selectedSaveBlockedReason !== ''"
              :title="selectedSaveBlockedReason ? `${selectedSaveBlockedReason}再保存` : ''"
              :loading="savingShape"
              @click="submitShapeEdit()"
            >保存</el-button>
            <el-button
              size="small"
              type="danger"
              plain
              :disabled="selectedDeleteBlockedReason !== ''"
              :title="selectedDeleteBlockedReason ? `${selectedDeleteBlockedReason}再删除` : ''"
              :loading="removingShape"
              @click="confirmRemoveShape()"
            >
              删除
            </el-button>
          </div>
        </div>

        <div v-if="floor" :class="styles.panelMeta">
          <p :class="styles.panelMeta">
            画布 {{ floor.width_meters }} × {{ floor.depth_meters }} 米，层高 {{ floor.height_meters }} 米
          </p>
          <p :class="styles.panelMeta">共 {{ shapes.length }} 个图元 · 状态 {{ STATUS_TEXT[floor.status] }}</p>
        </div>
      </aside>
    </div>

    <el-dialog
      v-model="buildingDialog"
      :title="editingBuilding ? '建筑设置' : '新建建筑'"
      width="760px"
      destroy-on-close
      :before-close="closeBuildingDialog"
      @closed="editingBuilding = null"
    >
      <el-alert
        v-if="buildingFormError"
        type="error"
        :title="buildingFormError"
        show-icon
        closable
        @close="buildingFormError = ''"
      />
      <el-form label-width="90px">
        <el-form-item label="名称">
          <el-input v-model="buildingForm.name" placeholder="如：A 馆" />
        </el-form-item>
        <el-form-item label="轮廓与定位">
          <FootprintPicker
            v-model:points="buildingForm.points"
            :poi-lng="buildingForm.poiLng"
            :poi-lat="buildingForm.poiLat"
            :poi-name="buildingForm.poiName"
            :center-lng="venueCenter.lng"
            :center-lat="venueCenter.lat"
            :neighbors="neighborAreas"
            @update:poi="onPickPoi"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="closeBuildingDialog()">取消</el-button>
        <el-button
          type="primary"
          :disabled="!buildingDirty || buildingWritePending"
          :title="buildingWriteTitle"
          :loading="creatingBuilding"
          @click="submitBuilding()"
        >保存</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="previewVisible" title="预览" width="900px" destroy-on-close>
      <IndoorMapPanel
        :venue-id="venueId"
        :initial-building-id="buildingId"
        :initial-floor-id="floorId"
        :height="PREVIEW_HEIGHT"
        title="馆内地图预览"
      />
    </el-dialog>

    <el-dialog
      v-model="floorDialog"
      :title="editingFloor ? '楼层设置' : '新建楼层'"
      width="480px"
      destroy-on-close
      :before-close="closeFloorDialog"
    >
      <el-alert
        v-if="floorFormError"
        type="error"
        :title="floorFormError"
        show-icon
        closable
        @close="floorFormError = ''"
      />
      <el-form label-width="90px">
        <el-form-item label="名称">
          <el-input v-model="floorForm.name" placeholder="如：1 层" />
        </el-form-item>
        <el-form-item label="层号">
          <el-input-number v-model="floorForm.level" :min="-5" :max="200" />
        </el-form-item>
        <el-form-item v-if="!editingFloor" label="沿用建筑轮廓">
          <el-switch v-model="floorUseFootprint" :disabled="!footprintUsable" />
        </el-form-item>
        <el-form-item v-if="!floorUseFootprint" label="面宽（米）">
          <el-input-number v-model="floorForm.width" :min="1" :max="2000" :disabled="sizeLocked" />
        </el-form-item>
        <el-form-item v-if="!floorUseFootprint" label="进深（米）">
          <el-input-number v-model="floorForm.depth" :min="1" :max="2000" :disabled="sizeLocked" />
        </el-form-item>
        <el-form-item label="层高（米）">
          <el-input-number v-model="floorForm.height" :min="1" :max="50" />
        </el-form-item>
        <p v-if="floorUseFootprint" :class="styles.formHint">
          面宽 {{ footprintSize.width }} 米、进深 {{ footprintSize.depth }} 米，按建筑轮廓外接矩形换算；保存后自动沿轮廓生成外墙，可撤销。
        </p>
        <p v-else-if="!editingFloor && !footprintUsable" :class="styles.formHint">
          该建筑尚未在地图上描出轮廓，只能手动填写尺寸。
        </p>
        <p v-if="sizeLocked" :class="styles.formHint">
          该楼层已有 {{ shapes.length }} 个图元，改面宽/进深会让已画内容越界，故锁定；层高可随意改。清空图元后可改面宽/进深。
        </p>
      </el-form>
      <template #footer>
        <el-button @click="closeFloorDialog()">取消</el-button>
        <el-button
          type="primary"
          :disabled="!floorDirty || floorWritePending"
          :title="floorWriteTitle"
          :loading="savingFloor"
          @click="submitFloor()"
        >保存</el-button>
      </template>
    </el-dialog>
  </section>
</template>