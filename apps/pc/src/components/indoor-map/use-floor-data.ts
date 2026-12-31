import { useQuery } from "@tanstack/vue-query";
import { MAP_QUERY_KEY } from "api/query-key";
import type { map as MapModel } from "api/types";
import { computed, type Ref } from "vue";

import { mapService } from "../../api";
import { parseGeometry, type RenderShape } from "./geometry";

/** 整层数据：楼层信息 + 图元。按楼层 id 分别缓存，切楼层不重新请求。 */
export function useFloorData(floorId: Ref<number>) {
  const query = useQuery({
    queryKey: computed(() => [MAP_QUERY_KEY.SHAPES, floorId.value]),
    queryFn: () => mapService.Shapes(floorId.value),
    enabled: computed(() => floorId.value > 0),
    staleTime: Infinity
  });

  const floor = computed<MapModel.Floor | null>(() => query.data.value?.floor ?? null);
  const shapes = computed<MapModel.Shape[]>(() => query.data.value?.shapes ?? []);

  /** 画布世界尺寸（米）：viewBox 直接用它，1 单位 = 1 米。 */
  const world = computed(() => ({
    width: Number(floor.value?.width_meters ?? 0),
    height: Number(floor.value?.depth_meters ?? 0)
  }));

  /** 换算后的图元：几何解析失败的脏数据直接丢弃，不阻断整层渲染。 */
  const renderShapes = computed<RenderShape[]>(() => {
    const width = world.value.width;
    const height = world.value.height;
    const rows: RenderShape[] = [];
    for (const shape of shapes.value) {
      const geometry = parseGeometry(shape.geometry, width, height);
      if (geometry) rows.push({ shape, geometry });
    }
    return rows;
  });

  return { ...query, floor, shapes, renderShapes, world };
}

/** 建筑下的楼层列表：楼层条只列已发布楼层，草稿与停用不出现。 */
export function useBuildingFloors(buildingId: Ref<number>) {
  const query = useQuery({
    queryKey: computed(() => [MAP_QUERY_KEY.FLOORS, buildingId.value]),
    queryFn: () => mapService.Floors(buildingId.value),
    enabled: computed(() => buildingId.value > 0),
    staleTime: Infinity
  });

  const floors = computed<MapModel.Floor[]>(() => query.data.value ?? []);

  return { ...query, floors };
}
