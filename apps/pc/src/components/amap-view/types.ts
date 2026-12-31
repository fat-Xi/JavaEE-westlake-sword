/**
 * 高德 JS API 2.0 的最小类型声明。官方包只提供 `load(): Promise<any>`，
 * 这里只声明本项目实际用到的构造器与方法，避免 `any` 扩散到调用处。
 */

/** 经纬度对象（GCJ-02）。 */
export interface AMapLngLat {
  getLng(): number;
  getLat(): number;
}

/** 地图事件；点击事件带落点坐标。 */
export interface AMapMapEvent {
  lnglat: AMapLngLat;
}

/** 地图实例。 */
export interface AMapMapInstance {
  destroy(): void;
  resize(): void;
  setZoom(zoom: number): void;
  setCenter(position: [number, number]): void;
  getCenter(): AMapLngLat | undefined;
  add(overlay: unknown): void;
  remove(overlay: unknown): void;
  setFitView(
    overlays?: AMapOverlay[],
    immediately?: boolean,
    avoid?: [number, number, number, number],
    maxZoom?: number
  ): void;
  on(event: "click", handler: (e: AMapMapEvent) => void): void;
  off(event: "click", handler: (e: AMapMapEvent) => void): void;
  /** 首帧渲染完成：此后经纬度投影才可用，覆盖物可安全落图。 */
  on(event: "complete", handler: () => void): void;
  off(event: "complete", handler: () => void): void;
}

/** 覆盖物（标记 / 信息窗体）通用接口。 */
export interface AMapOverlay {
  setMap(map: AMapMapInstance | null): void;
}

/** 标记。 */
export interface AMapMarkerInstance extends AMapOverlay {
  setPosition(position: [number, number]): void;
  on(event: "click", handler: () => void): void;
}

/** 信息窗体。 */
export interface AMapInfoWindowInstance extends AMapOverlay {
  setContent(content: string): void;
  open(map: AMapMapInstance, position: [number, number]): void;
  close(): void;
}

/** 定位结果。 */
export interface AMapGeolocationResult {
  position: AMapLngLat | undefined;
}

/** 定位插件。 */
export interface AMapGeolocationInstance {
  getCurrentPosition(
    callback: (status: string, result: AMapGeolocationResult) => void
  ): void;
}

/** 多边形覆盖物。 */
export interface AMapPolygonInstance extends AMapOverlay {
  setPath(path: [number, number][]): void;
}

/** 瓦片图层（卫星影像）。 */
export interface AMapTileLayerInstance {
  setMap(map: AMapMapInstance | null): void;
}

export interface AMapMapOptions {
  zoom?: number;
  center?: [number, number];
  viewMode?: "2D" | "3D";
  resizeEnable?: boolean;
  layers?: unknown[];
  /** 描点类画布必须关掉：快速连点会被识别成双击缩放，丢掉一个落点 */
  doubleClickZoom?: boolean;
}

export interface AMapPolygonOptions {
  path: [number, number][];
  map?: AMapMapInstance;
  strokeColor?: string;
  strokeWeight?: number;
  strokeOpacity?: number;
  fillColor?: string;
  fillOpacity?: number;
  /** 事件是否冒泡到地图；描点类画布必须开，否则多边形内部点不动 */
  bubble?: boolean;
}

export interface AMapMarkerOptions {
  position: [number, number];
  map?: AMapMapInstance;
  title?: string;
  anchor?: string;
  /** 自定义标记外观；省略时用高德默认图标 */
  content?: string | HTMLElement;
  zIndex?: number;
  /** 事件是否冒泡到地图；带自定义内容时须开，否则标记自身挡住落点 */
  bubble?: boolean;
}

/** 像素偏移，用于信息窗体相对锚点的位移。 */
export interface AMapPixelInstance {
  getX(): number;
  getY(): number;
}

export interface AMapInfoWindowOptions {
  isCustom?: boolean;
  content?: string | HTMLElement;
  offset?: AMapPixelInstance;
  autoMove?: boolean;
}

/** 高德命名空间。 */
export interface AMapNamespace {
  Map: new (container: HTMLElement, options?: AMapMapOptions) => AMapMapInstance;
  Marker: new (options: AMapMarkerOptions) => AMapMarkerInstance;
  InfoWindow: new (options?: AMapInfoWindowOptions) => AMapInfoWindowInstance;
  Polygon: new (options?: AMapPolygonOptions) => AMapPolygonInstance;
  Pixel: new (x: number, y: number) => AMapPixelInstance;
  TileLayer: {
    Satellite: new (options?: Record<string, never>) => AMapTileLayerInstance;
  };
  Geolocation: new (options?: {
    timeout?: number;
    enableHighAccuracy?: boolean;
    noIpLocate?: number;
  }) => AMapGeolocationInstance;
}