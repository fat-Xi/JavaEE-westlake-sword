/** 地图导航侧栏的议程行：各域议程字段命名不同，页面映射为本结构后统一传入。 */
export interface MapNavTalk {
  id: number;
  title: string;
  room: string;
  starts: string;
  ends: string;
  /** 议程绑定的馆内图元 id；0 表示未绑定 */
  shapeId: number;
}
