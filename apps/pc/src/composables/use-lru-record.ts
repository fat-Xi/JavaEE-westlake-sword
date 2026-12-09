import { type RemovableRef, useLocalStorage } from "@vueuse/core";
import { cloneDeep, isNil } from "lodash-es";
import { defineStore } from "pinia";
import { getCurrentInstance, onUnmounted, type Ref, ref, shallowRef } from "vue";

/** 键值对最大存储条目数 */
const MAX_MAP_SIZE = 10;

/** 单个 storeName 下的 LRU 存储状态 */
type LRURecordStore = {
  /** 键-响应式对象 键值对 */
  refObjs: Map<number | string, Ref>;
  /** 键-依赖该键的组件 ID 集合 */
  dependencies: Map<number | string, Set<number>>;
};

/** Last Recently Used Records 状态Store */
const useLRURecordRefObjStore = defineStore("LRURecordRefObjStore", () => {
  /** storeName-存储状态 关联表 */
  const stores = shallowRef<Record<string, LRURecordStore | undefined>>({});
  return { stores };
});

/** 使用 Last Recently Used 的方式管理一组持久化的键值对（Record），超限时最陈旧的 Record 将被移出。
 * storeName 与 key 相同即访问到同一个响应式对象。
 */
export const useLRURecord = <T extends Record<string, unknown>>(
  /** 区分不同 LRU Records 的 store（类似 pinia defineStore 的第一个参数） */
  storeName: string,
  /** Record 的键 */
  key: number | string,
  /** key 对应 Record 不存在时的初始值 */
  initialValue: T
) => {
  const store = useLRURecordRefObjStore();

  /** 该 storeName 下对应的 LRU keys（新鲜度升序）响应式 localStorage 值 */
  const storedKeys: RemovableRef<Array<number | string>> = useLocalStorage(
    `${storeName}LRUKeys`,
    [] as Array<number | string>
  );

  /** 指定 key 对应的 localStorage 键名 */
  const localStorageKey = (recordKey: number | string) => `${storeName}${recordKey}`;
  /** 从 localStorage 读取指定 key 对应的 Record */
  const getRecord = (keyToGet: number | string): Record<string, unknown> | undefined => {
    try {
      const raw = localStorage.getItem(localStorageKey(keyToGet));
      if (raw === null) return undefined;
      return JSON.parse(raw) as Record<string, unknown>;
    } catch (err) {
      console.error(new Error(`Failed to read LRU record from localStorage: ${String(keyToGet)}.`, { cause: err }));
      return undefined;
    }
  };
  /** 将指定 key 对应的 Record 写入 localStorage */
  const storeRecord = (keyToSet: number | string, value: Record<string, unknown>) => {
    try {
      localStorage.setItem(localStorageKey(keyToSet), JSON.stringify(value));
    } catch (err) {
      console.error(new Error(`Failed to write LRU record to localStorage: ${String(keyToSet)}.`, { cause: err }));
    }
  };
  /** 删除 localStorage 中指定 key 对应的 Record */
  const delRecord = (keyToDel: number | string) => {
    try {
      localStorage.removeItem(localStorageKey(keyToDel));
    } catch (err) {
      console.error(new Error(`Failed to delete LRU record from localStorage: ${String(keyToDel)}.`, { cause: err }));
    }
  };

  /**
   * 获取响应式对象
   */

  let storeState = store.stores[storeName];
  if (!storeState) {
    storeState = { refObjs: new Map(), dependencies: new Map() };
    store.stores[storeName] = storeState;
  }

  /** 当前 storeName + key 对应的 Record 响应式对象 */
  let LRURecordRef = storeState.refObjs.get(key) as Ref<T> | undefined;

  // 不存在则构造
  if (isNil(LRURecordRef)) {
    // 深拷贝初值
    const initialRefValue = cloneDeep(initialValue) as Record<string, unknown>;
    // 合并 localStorage 中已存储的数据
    const stored = getRecord(key);
    if (!isNil(stored)) Object.assign(initialRefValue, stored);
    // 构造响应式对象
    LRURecordRef = ref(initialRefValue) as Ref<T>;
    // 存入响应式对象
    storeState.refObjs.set(key, LRURecordRef);
  }
  /** 非空的 Record 响应式对象 */
  const recordRef: Ref<T> = LRURecordRef;

  /**
   * 注册组件卸载回收
   */

  const componentInstance = getCurrentInstance();
  if (componentInstance) {
    const dependencies = storeState.dependencies;
    const keyDeps = dependencies.get(key) ?? new Set<number>();
    if (!keyDeps.has(componentInstance.uid)) {
      onUnmounted(() => {
        keyDeps.delete(componentInstance.uid);
        // 仍有组件依赖该 key，不回收
        if (keyDeps.size > 0) return;
        // 该 key 已无组件依赖，回收响应式对象
        dependencies.delete(key);
        storeState.refObjs.delete(key);
      });
      keyDeps.add(componentInstance.uid);
      dependencies.set(key, keyDeps);
    }
  } else {
    throw new Error("useLRURecord must be called synchronously within a component, otherwise the reactive variable cannot be recycled.");
  }

  /** 存储 Record 到 localStorage（并维护 LRU 新鲜度与淘汰） */
  const storeLRURecord = () => {
    storeRecord(key, recordRef.value);
    // 删除新鲜度升序数组中已有的键
    storedKeys.value = storedKeys.value.filter((currentKey) => currentKey !== key);
    // 将键追加到新鲜度升序数组末尾
    storedKeys.value.push(key);
    // 超出存储限制，删除最陈旧的条目
    if (storedKeys.value.length > MAX_MAP_SIZE) {
      const keyToDelete = storedKeys.value.shift();
      if (isNil(keyToDelete)) return;
      delRecord(keyToDelete);
      storeState.refObjs.delete(keyToDelete);
    }
  };

  /** 从 localStorage 删除 Record（默认删除当前 key） */
  const deleteLRURecord = (keyToDelete: number | string = key) => {
    delRecord(keyToDelete);
    storeState.refObjs.delete(keyToDelete);
    storedKeys.value = storedKeys.value.filter((currentKey) => currentKey !== keyToDelete);
  };

  return {
    LRURecordRef: recordRef,
    storeLRURecord,
    deleteLRURecord,
  };
};