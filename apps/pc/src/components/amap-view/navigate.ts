/** 出行方式；对应 uri.amap.com/navigation 的 mode 参数。 */
export type TravelMode = "car" | "bus" | "walk";

/** 经纬度（GCJ-02）。 */
export interface Point {
  lng: number;
  lat: number;
}

/** 会场所需的最小信息。 */
export interface VenuePoint extends Point {
  name: string;
  address?: string;
}

/** 高德 web 端导航页地址；有起点时才做路径规划。 */
export function navigationUrl(
  venue: VenuePoint,
  from: Point | null,
  mode: TravelMode = "car"
): string {
  const to = `${venue.lng},${venue.lat},${venue.name}`;
  // 该页参数表没有 coordinate，只有 from/to/mode/policy/callnative/src，不要额外传。
  const query = new URLSearchParams({
    to,
    mode,
    policy: "1",
    src: "huixiang",
    callnative: "1"
  });
  if (from) query.set("from", `${from.lng},${from.lat},我的位置`);
  return `https://uri.amap.com/navigation?${query.toString()}`;
}

/** 仅标注场馆位置的高德页地址；无定位时使用。 */
export function markerUrl(venue: VenuePoint): string {
  const query = new URLSearchParams({
    position: `${venue.lng},${venue.lat}`,
    name: venue.name,
    src: "huixiang",
    coordinate: "gaode",
    callnative: "0"
  });
  return `https://uri.amap.com/marker?${query.toString()}`;
}
