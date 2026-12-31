import type * as MapModel from "../../types/map";
import { BaseService } from "../../utils";

export default class MapService<T> extends BaseService<T> {
  /** 场馆列表；ADMIN 看全部（可按状态筛选），其他角色只看已发布。 */
  Venues(params?: { status?: MapModel.VenueStatus }, options?: T): Promise<MapModel.Venue[]> {
    return this.request(
      { url: this.genBaseURL("/map/venues"), method: "GET", params },
      options
    );
  }

  /** 场馆详情；非 ADMIN 打开草稿场馆返回 404。 */
  Venue(id: number, options?: T): Promise<MapModel.Venue> {
    return this.request(
      { url: this.genBaseURL(`/map/venues/${id}`), method: "GET" },
      options
    );
  }

  /** 新建场馆（仅 ADMIN）。 */
  CreateVenue(req: MapModel.VenueInput, options?: T): Promise<{ id: number }> {
    return this.request(
      { url: this.genBaseURL("/map/venues"), method: "POST", data: req },
      options
    );
  }

  /** 编辑场馆（仅 ADMIN）。 */
  UpdateVenue(id: number, req: MapModel.VenueInput, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/map/venues/${id}`), method: "PUT", data: req },
      options
    );
  }

  /** 发布 / 停用场馆（仅 ADMIN）。 */
  VenueStatus(id: number, req: MapModel.VenueStatusInput, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/map/venues/${id}/status`), method: "PUT", data: req },
      options
    );
  }

  /** 删除场馆（仅 ADMIN）；已被会议绑定时后端拒绝。 */
  DeleteVenue(id: number, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/map/venues/${id}`), method: "DELETE" },
      options
    );
  }

  /** 场馆下的建筑列表；非 ADMIN 只见已发布。 */
  Buildings(venueId: number, options?: T): Promise<MapModel.Building[]> {
    return this.request(
      { url: this.genBaseURL(`/map/venues/${venueId}/buildings`), method: "GET" },
      options
    );
  }

  /** 新建建筑（仅 ADMIN）。 */
  CreateBuilding(req: MapModel.BuildingInput, options?: T): Promise<{ id: number }> {
    return this.request(
      { url: this.genBaseURL("/map/buildings"), method: "POST", data: req },
      options
    );
  }

  /** 编辑建筑（仅 ADMIN）。 */
  UpdateBuilding(id: number, req: MapModel.BuildingInput, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/map/buildings/${id}`), method: "PUT", data: req },
      options
    );
  }

  /** 发布 / 停用建筑（仅 ADMIN）。 */
  BuildingStatus(id: number, req: MapModel.VenueStatusInput, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/map/buildings/${id}/status`), method: "PUT", data: req },
      options
    );
  }

  /** 删除建筑（仅 ADMIN）；其下有未到期占用时后端拒绝。 */
  DeleteBuilding(id: number, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/map/buildings/${id}`), method: "DELETE" },
      options
    );
  }

  /** 建筑下的楼层列表；非 ADMIN 只见已发布，含 imageUrl。 */
  Floors(buildingId: number, options?: T): Promise<MapModel.Floor[]> {
    return this.request(
      { url: this.genBaseURL(`/map/buildings/${buildingId}/floors`), method: "GET" },
      options
    );
  }

  /** 新建楼层（仅 ADMIN），物理尺寸决定米制画布。 */
  CreateFloor(req: MapModel.FloorInput, options?: T): Promise<{ id: number }> {
    return this.request(
      { url: this.genBaseURL("/map/floors"), method: "POST", data: req },
      options
    );
  }

  /** 编辑楼层（仅 ADMIN）；已有图元时改尺寸会被后端拒绝。 */
  UpdateFloor(id: number, req: MapModel.FloorInput, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/map/floors/${id}`), method: "PUT", data: req },
      options
    );
  }

  /** 发布 / 停用楼层（仅 ADMIN）。 */
  FloorStatus(id: number, req: MapModel.VenueStatusInput, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/map/floors/${id}/status`), method: "PUT", data: req },
      options
    );
  }

  /** 删除楼层（仅 ADMIN）；其下有未到期占用时后端拒绝。 */
  DeleteFloor(id: number, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/map/floors/${id}`), method: "DELETE" },
      options
    );
  }

  /** 上传 / 替换楼层底图（multipart，不走 JSON）。 */
  UploadFloorImage(id: number, file: File, options?: T): Promise<{ imageUrl: string }> {
    const data = new FormData();
    data.append("file", file);
    return this.request(
      { url: this.genBaseURL(`/map/floors/${id}/image`), method: "POST", data },
      options
    );
  }

  /** 清除楼层底图。 */
  ClearFloorImage(id: number, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/map/floors/${id}/image`), method: "DELETE" },
      options
    );
  }

  /** 整层图元 + 楼层信息（含 imageUrl，不含图片字节）。 */
  Shapes(floorId: number, options?: T): Promise<MapModel.FloorShapes> {
    return this.request(
      { url: this.genBaseURL(`/map/floors/${floorId}/shapes`), method: "GET" },
      options
    );
  }

  /** 新建图元（仅 ADMIN，即时保存）。 */
  CreateShape(req: MapModel.ShapeInput, options?: T): Promise<{ id: number }> {
    return this.request(
      { url: this.genBaseURL("/map/shapes"), method: "POST", data: req },
      options
    );
  }

  /** 编辑图元（仅 ADMIN）；几何变化时受占用锁定约束。 */
  UpdateShape(id: number, req: MapModel.ShapeInput, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/map/shapes/${id}`), method: "PUT", data: req },
      options
    );
  }

  /** 图元置顶（仅 ADMIN）：落到同层最上层，取消选中后仍保持。 */
  TopShape(id: number, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/map/shapes/${id}/top`), method: "PUT" },
      options
    );
  }

  /** 改展位可用状态（仅 ADMIN，仅 BOOTH）。 */
  ShapeAvailability(
    id: number,
    req: { availability: MapModel.ShapeAvailability },
    options?: T
  ): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/map/shapes/${id}/availability`), method: "PUT", data: req },
      options
    );
  }

  /** 删除图元（仅 ADMIN）；有未到期占用时后端拒绝。 */
  DeleteShape(id: number, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/map/shapes/${id}`), method: "DELETE" },
      options
    );
  }

  /** 图元反查所在楼层/建筑/场馆（定位与议程跳转用）。 */
  ShapeContext(id: number, options?: T): Promise<MapModel.ShapeContext> {
    return this.request(
      { url: this.genBaseURL(`/map/shapes/${id}/context`), method: "GET" },
      options
    );
  }

  /** 查展位在时段内的已有占用（软提示与着色，不阻止提交）。作用域三选一。 */
  Occupancies(
    params: { shapeIds?: string; floorId?: number; buildingId?: number; from?: string; to?: string },
    options?: T
  ): Promise<MapModel.Occupancy[]> {
    return this.request(
      { url: this.genBaseURL("/map/occupancies"), method: "GET", params },
      options
    );
  }

  /** 解除占用（仅 ADMIN，EFFECTIVE → CANCELLED）。 */
  CancelOccupancy(id: number, options?: T): Promise<void> {
    return this.request(
      { url: this.genBaseURL(`/map/occupancies/${id}/cancel`), method: "POST" },
      options
    );
  }

  /** 高德 JS API 运行时配置。 */
  GeoConfig(options?: T): Promise<MapModel.GeoConfig> {
    return this.request(
      { url: this.genBaseURL("/geo/config"), method: "GET" },
      options
    );
  }

  /** 地址关键词输入提示。 */
  GeoTips(
    params: { keywords: string; city?: string },
    options?: T
  ): Promise<MapModel.GeoResponse<MapModel.GeoTip[]>> {
    return this.request(
      { url: this.genBaseURL("/geo/tips"), method: "GET", params },
      options
    );
  }

  /** 地址 → 经纬度。 */
  Geocode(
    params: { address: string; city?: string },
    options?: T
  ): Promise<MapModel.GeoResponse<MapModel.GeoLocation>> {
    return this.request(
      { url: this.genBaseURL("/geo/geocode"), method: "GET", params },
      options
    );
  }

  /** 经纬度 → 结构化地址。 */
  Regeo(
    params: { lng: number; lat: number },
    options?: T
  ): Promise<MapModel.GeoResponse<MapModel.GeoAddress>> {
    return this.request(
      { url: this.genBaseURL("/geo/regeo"), method: "GET", params },
      options
    );
  }
}
