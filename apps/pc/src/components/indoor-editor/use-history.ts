import { computed, ref } from "vue";

/** 一次可回滚的编辑操作；undo/redo 只做纯接口调用，缓存失效由调用方统一处理。 */
export interface HistoryEntry {
  label: string;
  /** 该操作所属楼层：撤销/重做时先切回这一层，否则提示成功却看不到任何变化。 */
  floorId?: number;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
}

/** 会话内保留的步数上限：编辑是低频单人操作，50 步足够覆盖一次建图。 */
const LIMIT = 50;

/**
 * 编辑器撤销栈：只作用于当前编辑会话，不持久化。
 * 采用「命令对」模型——每条记录自带反向与正向动作，避免维护整层快照。
 */
export function useHistory() {
  const undoStack = ref<HistoryEntry[]>([]);
  const redoStack = ref<HistoryEntry[]>([]);
  const busy = ref(false);
  /**
   * 会话代号：clear 时递增。
   * 撤销/重做的请求在途期间若被 clear（切场馆/切建筑），回包会把条目重新塞回已清空的栈，
   * 那条条目记的是旧对象的楼层，之后重做时会被楼层兜底弹回，提示成功却画面不动。
   */
  const epoch = ref(0);

  const canUndo = computed(() => undoStack.value.length > 0 && !busy.value);
  const canRedo = computed(() => redoStack.value.length > 0 && !busy.value);
  const undoLabel = computed(() => undoStack.value[undoStack.value.length - 1]?.label ?? "");
  const redoLabel = computed(() => redoStack.value[redoStack.value.length - 1]?.label ?? "");
  /** 栈顶条目所属楼层：调用方据此先把视图切回该层，避免「撤销成功但画面没变」。 */
  const undoFloor = computed(() => undoStack.value[undoStack.value.length - 1]?.floorId ?? 0);
  const redoFloor = computed(() => redoStack.value[redoStack.value.length - 1]?.floorId ?? 0);

  /** 新操作入栈即清空重做分支：历史是线性的，分叉会让人分不清当前处在哪条路径。 */
  function push(entry: HistoryEntry) {
    undoStack.value = [...undoStack.value, entry].slice(-LIMIT);
    redoStack.value = [];
  }

  function clear() {
    epoch.value += 1;
    undoStack.value = [];
    redoStack.value = [];
  }

  /**
   * 丢弃某楼层的历史条目。
   * 楼层被删除后，指向它的 undo/redo 会打到已不存在的楼层上（后端直接拒绝），
   * 留着只会让撤销栈里堆一批注定失败的条目，其余楼层的历史仍需保留。
   */
  function dropFloor(id: number) {
    undoStack.value = undoStack.value.filter((entry) => entry.floorId !== id);
    redoStack.value = redoStack.value.filter((entry) => entry.floorId !== id);
  }

  /** 撤销一步并返回其标签；栈空返回空串。失败时该步保留，便于重试。 */
  async function undo(): Promise<string> {
    if (busy.value) return "";
    const entry = undoStack.value[undoStack.value.length - 1];
    if (!entry) return "";
    // 请求飞行期间会话可能被重置：回包不能把条目塞回已清空的栈。
    const token = epoch.value;
    busy.value = true;
    try {
      await entry.undo();
      if (token !== epoch.value) return "";
      // 该条目所属楼层在请求飞行期间被删掉，dropFloor 已把它从栈里摘走：
      // 再塞进重做栈就等于让重做打到一个不存在的楼层上。
      if (!undoStack.value.includes(entry)) return entry.label;
      // 按条目身份移除，而不是 slice(0, -1)：请求在途期间画布仍可继续编辑，
      // 那时压入的新条目会变成栈顶，slice 剪掉的正是它——新图元从此撤销不了。
      undoStack.value = undoStack.value.filter((item) => item !== entry);
      redoStack.value = [...redoStack.value, entry];
      return entry.label;
    } finally {
      busy.value = false;
    }
  }

  /** 重做一步并返回其标签；栈空返回空串。 */
  async function redo(): Promise<string> {
    if (busy.value) return "";
    const entry = redoStack.value[redoStack.value.length - 1];
    if (!entry) return "";
    const token = epoch.value;
    busy.value = true;
    try {
      await entry.redo();
      if (token !== epoch.value) return "";
      // 与 undo 同源：飞行期间该楼层被删掉，条目已从重做栈摘走，不能再塞回撤销栈。
      if (!redoStack.value.includes(entry)) return entry.label;
      // 同 undo：在途期间 push 会清空重做分支，按身份移除才不会被误剪到别的条目。
      redoStack.value = redoStack.value.filter((item) => item !== entry);
      undoStack.value = [...undoStack.value, entry].slice(-LIMIT);
      return entry.label;
    } finally {
      busy.value = false;
    }
  }

  return { canUndo, canRedo, busy, undoLabel, redoLabel, undoFloor, redoFloor, push, clear, dropFloor, undo, redo };
}