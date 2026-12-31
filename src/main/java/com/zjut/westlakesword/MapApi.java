package com.zjut.westlakesword;

import jakarta.servlet.http.HttpSession;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeParseException;
import java.util.*;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

/** 场馆库与馆内地图：平台级共享，ADMIN 维护几何，其他角色只读已发布内容。 */
@RestController
@RequestMapping("/api/map")
public class MapApi {

  private static final Set<String> STATUS = Set.of(
    "DRAFT",
    "PUBLISHED",
    "DISABLED"
  );

  /** 图元类型 → 允许的几何原语。 */
  private static final Map<String, String> GEOMETRY = Map.ofEntries(
    Map.entry("WALL", "segment"),
    Map.entry("ROOM", "polygon"),
    Map.entry("BOOTH", "polygon"),
    Map.entry("DOOR", "segment"),
    Map.entry("STAIR", "point"),
    Map.entry("ELEVATOR", "point"),
    Map.entry("ESCALATOR", "point"),
    Map.entry("RESTROOM", "point"),
    Map.entry("ENTRANCE", "point"),
    Map.entry("SERVICE", "point"),
    Map.entry("OTHER", "point")
  );

  private final Store store;
  private final Auth auth;
  private final JsonMapper json = JsonMapper.builder().build();

  public MapApi(Store store, Auth auth) {
    this.store = store;
    this.auth = auth;
  }

  record Venue(
    String name,
    String address,
    String city,
    String poiId,
    Double lng,
    Double lat,
    String note
  ) {}

  @GetMapping("/venues")
  public List<Map<String, Object>> list(
    @RequestParam(required = false) String status,
    HttpSession s
  ) {
    auth.active(s);
    boolean admin = "ADMIN".equals(auth.role(s));
    if (admin) {
      if (status == null || status.isBlank()) return store.db.queryForList(
        "SELECT * FROM map_venues ORDER BY status,id DESC"
      );
      Api.check(STATUS.contains(status), "场馆状态错误");
      return store.db.queryForList(
        "SELECT * FROM map_venues WHERE status=? ORDER BY id DESC",
        status
      );
    }
    // 非管理员只看已发布场馆：草稿与停用都不出现在可选项里。
    return store.db.queryForList(
      "SELECT * FROM map_venues WHERE status='PUBLISHED' ORDER BY id DESC"
    );
  }

  @GetMapping("/venues/{id}")
  public Map<String, Object> detail(@PathVariable long id, HttpSession s) {
    auth.active(s);
    var venue = store.one("SELECT * FROM map_venues WHERE id=?", id);
    String status = String.valueOf(venue.get("status"));
    if (!"ADMIN".equals(auth.role(s)) && "DRAFT".equals(status)) throw new ResponseStatusException(
      HttpStatus.NOT_FOUND,
      "场馆不存在"
    );
    return venue;
  }

  @PostMapping("/venues")
  @Transactional
  public Map<String, Long> create(@RequestBody Venue v, HttpSession s) {
    auth.admin(s);
    valid(v);
    store.db.update(
      "INSERT INTO map_venues(name,address,city,poi_id,lng,lat,note) VALUES(?,?,?,?,?,?,?)",
      v.name().trim(),
      v.address() == null ? "" : v.address().trim(),
      v.city() == null ? "" : v.city().trim(),
      v.poiId() == null ? "" : v.poiId().trim(),
      v.lng(),
      v.lat(),
      v.note() == null ? "" : v.note().trim()
    );
    long id = store.db.queryForObject("SELECT LAST_INSERT_ID()", Long.class);
    store.log(auth.id(s), "新建场馆", "venue", id);
    return Map.of("id", id);
  }

  @PutMapping("/venues/{id}")
  @Transactional
  public void update(
    @PathVariable long id,
    @RequestBody Venue v,
    HttpSession s
  ) {
    auth.admin(s);
    store.one("SELECT id FROM map_venues WHERE id=?", id);
    valid(v);
    store.db.update(
      "UPDATE map_venues SET name=?,address=?,city=?,poi_id=?,lng=?,lat=?,note=? WHERE id=?",
      v.name().trim(),
      v.address() == null ? "" : v.address().trim(),
      v.city() == null ? "" : v.city().trim(),
      v.poiId() == null ? "" : v.poiId().trim(),
      v.lng(),
      v.lat(),
      v.note() == null ? "" : v.note().trim(),
      id
    );
    store.log(auth.id(s), "编辑场馆", "venue", id);
  }

  @PutMapping("/venues/{id}/status")
  @Transactional
  public void status(
    @PathVariable long id,
    @RequestBody Map<String, Object> body,
    HttpSession s
  ) {
    auth.admin(s);
    String next = Objects.toString(body.get("status"), "").trim();
    Api.check(STATUS.contains(next), "场馆状态错误");
    var venue = store.one("SELECT status FROM map_venues WHERE id=?", id);
    String now = String.valueOf(venue.get("status"));
    Api.check(!now.equals(next), "场馆已处于该状态");
    // 停用不砸已在用：已绑定会议的会场地图仍可读，停用只挡新选。
    store.db.update("UPDATE map_venues SET status=? WHERE id=?", next, id);
    store.log(auth.id(s), "场馆状态变更", "venue", id);
  }

  @DeleteMapping("/venues/{id}")
  @Transactional
  public void delete(@PathVariable long id, HttpSession s) {
    auth.admin(s);
    var venue = store.one("SELECT name FROM map_venues WHERE id=?", id);
    // 删除前拦截：已绑定该场馆的会议会突然失去会场位置，必须先解绑。
    long bound = store.count("SELECT COUNT(*) FROM events WHERE venue_id=?", id);
    Api.check(bound == 0, "该场馆已被 " + bound + " 场会议绑定，请先解除绑定");
    store.db.update("DELETE FROM map_venues WHERE id=?", id);
    store.log(auth.id(s), "删除场馆", "venue", id);
    Objects.toString(venue.get("name"), "");
  }

  void valid(Venue v) {
    Store.word(v.name(), 120, "场馆名称");
    Api.check(
      v.address() == null || v.address().length() <= 200,
      "地址最多200字"
    );
    Api.check(v.city() == null || v.city().length() <= 60, "城市最多60字");
    Api.check(v.poiId() == null || v.poiId().length() <= 64, "POI编号过长");
    Api.check(v.note() == null || v.note().length() <= 500, "备注最多500字");
    Api.check(v.lng() != null && v.lat() != null, "请在地图上选点");
    double lng = v.lng(),
      lat = v.lat();
    // 只接受 GCJ-02 且落在中国境内的坐标，避免把海外或错位坐标入库。
    Api.check(
      lng >= 73 && lng <= 136 && lat >= 3 && lat <= 54,
      "坐标超出可用范围，请在地图上重新选点"
    );
  }

  // ==================== 馆内建筑 ====================

  /**
   * 建筑：POI 点是高德已标注的定位锚点（建筑名 + 导航落点），footprint 是手描外墙多边形（范围与高亮）。
   * 二者互补——POI 只回答「在哪」，轮廓才回答「占多大」，不能互相替代。
   */
  record Building(
    long venueId,
    String name,
    String footprint,
    Double poiLng,
    Double poiLat,
    String poiName
  ) {}

  @GetMapping("/venues/{id}/buildings")
  public List<Map<String, Object>> buildings(
    @PathVariable long id,
    HttpSession s
  ) {
    auth.active(s);
    store.one("SELECT id FROM map_venues WHERE id=?", id);
    boolean admin = "ADMIN".equals(auth.role(s));
    // 非管理员只拿已发布建筑；父级状态不参与裁剪，见 §5.7。
    return store.db.queryForList(
      "SELECT id,venue_id,name,footprint,poi_lng,poi_lat,poi_name,status,sort FROM map_buildings WHERE venue_id=?" +
        (admin ? "" : " AND status='PUBLISHED'") +
        " ORDER BY sort,id",
      id
    );
  }

  @PostMapping("/buildings")
  @Transactional
  public Map<String, Long> createBuilding(
    @RequestBody Building b,
    HttpSession s
  ) {
    auth.admin(s);
    store.one("SELECT id FROM map_venues WHERE id=?", b.venueId());
    validBuilding(b);
    store.db.update(
      "INSERT INTO map_buildings(venue_id,name,footprint,poi_lng,poi_lat,poi_name) VALUES(?,?,?,?,?,?)",
      b.venueId(),
      b.name().trim(),
      b.footprint(),
      b.poiLng(),
      b.poiLat(),
      Objects.toString(b.poiName(), "").trim()
    );
    long id = store.db.queryForObject("SELECT LAST_INSERT_ID()", Long.class);
    store.log(auth.id(s), "新建建筑", "building", id);
    return Map.of("id", id);
  }

  @PutMapping("/buildings/{id}")
  @Transactional
  public void updateBuilding(
    @PathVariable long id,
    @RequestBody Building b,
    HttpSession s
  ) {
    auth.admin(s);
    store.one("SELECT id FROM map_buildings WHERE id=?", id);
    validBuilding(b);
    store.db.update(
      "UPDATE map_buildings SET name=?,footprint=?,poi_lng=?,poi_lat=?,poi_name=? WHERE id=?",
      b.name().trim(),
      b.footprint(),
      b.poiLng(),
      b.poiLat(),
      Objects.toString(b.poiName(), "").trim(),
      id
    );
    store.log(auth.id(s), "编辑建筑", "building", id);
  }

  @PutMapping("/buildings/{id}/status")
  @Transactional
  public void buildingStatus(
    @PathVariable long id,
    @RequestBody Map<String, Object> body,
    HttpSession s
  ) {
    auth.admin(s);
    String next = Objects.toString(body.get("status"), "").trim();
    Api.check(STATUS.contains(next), "建筑状态错误");
    var row = store.one("SELECT status FROM map_buildings WHERE id=?", id);
    Api.check(
      !String.valueOf(row.get("status")).equals(next),
      "建筑已处于该状态"
    );
    store.db.update("UPDATE map_buildings SET status=? WHERE id=?", next, id);
    store.log(auth.id(s), "建筑状态变更", "building", id);
  }

  @DeleteMapping("/buildings/{id}")
  @Transactional
  public void deleteBuilding(@PathVariable long id, HttpSession s) {
    auth.admin(s);
    store.one("SELECT id FROM map_buildings WHERE id=?", id);
    lockCheck(
      "o.shape_id IN (SELECT s.id FROM map_shapes s JOIN map_floors f ON f.id=s.floor_id WHERE f.building_id=?)",
      id
    );
    store.db.update("DELETE FROM map_buildings WHERE id=?", id);
    store.log(auth.id(s), "删除建筑", "building", id);
  }

  void validBuilding(Building b) {
    Store.word(b.name(), 60, "建筑名称");
    Api.check(
      b.poiName() == null || b.poiName().trim().length() <= 120,
      "POI 名称最多120字"
    );
    // POI 是定位锚点：不选点就无法在会场地图上标出这栋楼，也不能当导航终点。
    Api.check(
      b.poiLng() != null && b.poiLat() != null,
      "请搜索并选中高德标注的建筑点位"
    );
    double poiLng = b.poiLng(),
      poiLat = b.poiLat();
    Api.check(
      poiLng >= 73 && poiLng <= 136 && poiLat >= 3 && poiLat <= 54,
      "建筑点位坐标超出可用范围"
    );
    Api.check(b.footprint() != null && !b.footprint().isBlank(), "请描出建筑轮廓");
    Map<String, Object> g = geo(b.footprint());
    Api.check(
      "polygon".equals(Objects.toString(g.get("type"), "")),
      "建筑轮廓须为多边形"
    );
    List<?> points = points(g);
    Api.check(points.size() >= 3 && points.size() <= 200, "轮廓至少3个点");
    double minLng = Double.MAX_VALUE, maxLng = -Double.MAX_VALUE;
    double minLat = Double.MAX_VALUE, maxLat = -Double.MAX_VALUE;
    for (Object p : points) {
      List<?> pair = (List<?>) p;
      double lng = number(pair.get(0)),
        lat = number(pair.get(1));
      Api.check(
        lng >= 73 && lng <= 136 && lat >= 3 && lat <= 54,
        "轮廓坐标超出可用范围"
      );
      minLng = Math.min(minLng, lng);
      maxLng = Math.max(maxLng, lng);
      minLat = Math.min(minLat, lat);
      maxLat = Math.max(maxLat, lat);
    }
    // POI 与轮廓描述同一栋楼：点位落在轮廓外说明两者不是同一建筑，导航会把人带到别处。
    Api.check(
      poiLng >= minLng && poiLng <= maxLng && poiLat >= minLat && poiLat <= maxLat,
      "建筑点位须落在所描轮廓范围内"
    );
  }

  // ==================== 楼层 ====================

  record Floor(
    long buildingId,
    String name,
    int level,
    double widthMeters,
    double depthMeters,
    double heightMeters
  ) {}

  @GetMapping("/buildings/{id}/floors")
  public List<Map<String, Object>> floors(
    @PathVariable long id,
    HttpSession s
  ) {
    auth.active(s);
    store.one("SELECT id FROM map_buildings WHERE id=?", id);
    boolean admin = "ADMIN".equals(auth.role(s));
    var rows = store.db.queryForList(
      "SELECT id,building_id,name,level,width_meters,depth_meters,height_meters,status,updated,(image IS NOT NULL) has_image FROM map_floors WHERE building_id=?" +
        (admin ? "" : " AND status='PUBLISHED'") +
        " ORDER BY level,name",
      id
    );
    for (var r : rows) {
      // 只带 URL 不带字节：底图由浏览器按 URL 独立请求并缓存。
      r.put(
        "imageUrl",
        Store.num(r, "has_image") == 1
          ? imageUrl(Store.num(r, "id"), r.get("updated"))
          : ""
      );
    }
    return rows;
  }

  @PostMapping("/floors")
  @Transactional
  public Map<String, Long> createFloor(@RequestBody Floor f, HttpSession s) {
    auth.admin(s);
    store.one("SELECT id FROM map_buildings WHERE id=?", f.buildingId());
    validFloor(f);
    store.db.update(
      "INSERT INTO map_floors(building_id,name,level,width_meters,depth_meters,height_meters) VALUES(?,?,?,?,?,?)",
      f.buildingId(),
      f.name().trim(),
      f.level(),
      f.widthMeters(),
      f.depthMeters(),
      f.heightMeters()
    );
    long id = store.db.queryForObject("SELECT LAST_INSERT_ID()", Long.class);
    store.log(auth.id(s), "新建楼层", "floor", id);
    return Map.of("id", id);
  }

  @PutMapping("/floors/{id}")
  @Transactional
  public void updateFloor(
    @PathVariable long id,
    @RequestBody Floor f,
    HttpSession s
  ) {
    auth.admin(s);
    var row = store.one(
      "SELECT building_id,width_meters,depth_meters FROM map_floors WHERE id=?",
      id
    );
    validFloor(f);
    double oldW = number(row.get("width_meters")),
      oldD = number(row.get("depth_meters"));
    // 百分比坐标依赖米制尺寸：已有图元时改尺寸会让所有坐标错位，直接拒绝。
    if (
      Math.abs(oldW - f.widthMeters()) > 0.01 ||
      Math.abs(oldD - f.depthMeters()) > 0.01
    ) {
      Api.check(
        store.count("SELECT COUNT(*) FROM map_shapes WHERE floor_id=?", id) ==
          0,
        "该楼层已有图元，禁止改尺寸；请先清空图元或新建楼层"
      );
    }
    store.db.update(
      "UPDATE map_floors SET name=?,level=?,width_meters=?,depth_meters=?,height_meters=? WHERE id=?",
      f.name().trim(),
      f.level(),
      f.widthMeters(),
      f.depthMeters(),
      f.heightMeters(),
      id
    );
    store.log(auth.id(s), "编辑楼层", "floor", id);
  }

  @PutMapping("/floors/{id}/status")
  @Transactional
  public void floorStatus(
    @PathVariable long id,
    @RequestBody Map<String, Object> body,
    HttpSession s
  ) {
    auth.admin(s);
    String next = Objects.toString(body.get("status"), "").trim();
    Api.check(STATUS.contains(next), "楼层状态错误");
    var row = store.one("SELECT status FROM map_floors WHERE id=?", id);
    Api.check(
      !String.valueOf(row.get("status")).equals(next),
      "楼层已处于该状态"
    );
    store.db.update("UPDATE map_floors SET status=? WHERE id=?", next, id);
    store.log(auth.id(s), "楼层状态变更", "floor", id);
  }

  @DeleteMapping("/floors/{id}")
  @Transactional
  public void deleteFloor(@PathVariable long id, HttpSession s) {
    auth.admin(s);
    store.one("SELECT id FROM map_floors WHERE id=?", id);
    lockCheck(
      "o.shape_id IN (SELECT id FROM map_shapes WHERE floor_id=?)",
      id
    );
    // 议程绑定无外键，删楼层前必须显式清空，否则留下悬空 id。
    store.db.update(
      "UPDATE talks SET map_shape_id=NULL WHERE map_shape_id IN (SELECT id FROM map_shapes WHERE floor_id=?)",
      id
    );
    store.db.update("DELETE FROM map_floors WHERE id=?", id);
    store.log(auth.id(s), "删除楼层", "floor", id);
  }

  void validFloor(Floor f) {
    Store.word(f.name(), 30, "楼层名称");
    Api.check(f.level() >= -10 && f.level() <= 200, "楼层序号超出范围");
    Api.check(
      f.widthMeters() > 0 && f.widthMeters() <= 2000,
      "楼层宽度须在0至2000米之间"
    );
    Api.check(
      f.depthMeters() > 0 && f.depthMeters() <= 2000,
      "楼层深度须在0至2000米之间"
    );
    Api.check(
      f.heightMeters() > 0 && f.heightMeters() <= 50,
      "楼层高度须在0至50米之间"
    );
  }

  String imageUrl(long floorId, Object updated) {
    // v 取 updated：换图即换 URL，浏览器缓存自动失效，无需额外清缓存。
    return "/api/map/floors/" +
      floorId +
      "/image?v=" +
      Objects.toString(updated, "").replace(' ', 'T');
  }

  @PostMapping("/floors/{id}/image")
  @Transactional
  public Map<String, String> uploadFloorImage(
    @PathVariable long id,
    @RequestParam MultipartFile file,
    HttpSession s
  ) throws Exception {
    auth.admin(s);
    store.one("SELECT id FROM map_floors WHERE id=?", id);
    String name = Objects.toString(file.getOriginalFilename(), "");
    String lower = name.toLowerCase();
    Api.check(
      name.length() <= 180 &&
        (lower.endsWith(".png") ||
          lower.endsWith(".jpg") ||
          lower.endsWith(".jpeg")),
      "请选择PNG或JPEG图片"
    );
    Api.check(
      file.getSize() > 12 && file.getSize() <= 5 * 1024 * 1024,
      "底图须为5MB以内的图片"
    );
    byte[] data = file.getBytes();
    String type = Store.imageBytes(data);
    store.db.update(
      "UPDATE map_floors SET image=?,image_type=? WHERE id=?",
      data,
      type,
      id
    );
    store.log(auth.id(s), "上传楼层底图", "floor", id);
    var row = store.one("SELECT updated FROM map_floors WHERE id=?", id);
    return Map.of("imageUrl", imageUrl(id, row.get("updated")));
  }

  @DeleteMapping("/floors/{id}/image")
  @Transactional
  public void clearFloorImage(@PathVariable long id, HttpSession s) {
    auth.admin(s);
    store.one("SELECT id FROM map_floors WHERE id=?", id);
    store.db.update(
      "UPDATE map_floors SET image=NULL,image_type='' WHERE id=?",
      id
    );
    store.log(auth.id(s), "清除楼层底图", "floor", id);
  }

  @GetMapping("/floors/{id}/image")
  public ResponseEntity<ByteArrayResource> floorImage(
    @PathVariable long id,
    HttpSession s
  ) {
    auth.active(s);
    var row = store.one(
      "SELECT image,image_type FROM map_floors WHERE id=?",
      id
    );
    byte[] data = (byte[]) row.get("image");
    if (data == null) throw new ResponseStatusException(
      HttpStatus.NOT_FOUND,
      "该楼层没有底图"
    );
    return ResponseEntity.ok()
      .contentType(MediaType.valueOf((String) row.get("image_type")))
      .cacheControl(CacheControl.maxAge(Duration.ofDays(30)).cachePublic())
      .body(new ByteArrayResource(data));
  }

  // ==================== 图元 ====================

  record Shape(
    long floorId,
    String kind,
    String name,
    String geometry,
    String availability,
    String note
  ) {}

  @GetMapping("/floors/{id}/shapes")
  public Map<String, Object> shapes(@PathVariable long id, HttpSession s) {
    auth.active(s);
    boolean admin = "ADMIN".equals(auth.role(s));
    var floor = store.one(
      "SELECT id,building_id,name,level,width_meters,depth_meters,height_meters,status,updated,(image IS NOT NULL) has_image FROM map_floors WHERE id=?" +
        (admin ? "" : " AND status='PUBLISHED'"),
      id
    );
    var list = store.db.queryForList(
      "SELECT id,floor_id,kind,name,geometry,availability,note,sort FROM map_shapes WHERE floor_id=? ORDER BY sort,id",
      id
    );
    floor.put(
      "imageUrl",
      Store.num(floor, "has_image") == 1
        ? imageUrl(id, floor.get("updated"))
        : ""
    );
    return Map.of("floor", floor, "shapes", list);
  }

  /** 图元反查所在楼层/建筑/场馆：定位与「议程绑定房间」打开地图都要先知道去哪一层。 */
  @GetMapping("/shapes/{id}/context")
  public Map<String, Object> shapeContext(@PathVariable long id, HttpSession s) {
    auth.active(s);
    // 带上建筑名：定位态下建筑列表查询被关掉，面板头部的「在哪个馆」只能靠这条反查补。
    var row = store.one(
      "SELECT s.id,s.kind,s.name,s.floor_id,f.building_id,f.level,f.name floor_name,b.venue_id,b.name building_name FROM map_shapes s JOIN map_floors f ON f.id=s.floor_id JOIN map_buildings b ON b.id=f.building_id WHERE s.id=?",
      id
    );
    return row;
  }

  @PostMapping("/shapes")
  @Transactional
  public Map<String, Long> createShape(@RequestBody Shape p, HttpSession s) {
    auth.admin(s);
    store.one("SELECT id FROM map_floors WHERE id=?", p.floorId());
    validShape(p);
    // 新建图元落在同级最上层：sort 取该楼层当前最大值 +1，与「点选即置顶」同一套顺序语义。
    long top = store.count(
      "SELECT COALESCE(MAX(sort),0)+1 FROM map_shapes WHERE floor_id=?",
      p.floorId()
    );
    store.db.update(
      "INSERT INTO map_shapes(floor_id,kind,name,geometry,availability,note,sort) VALUES(?,?,?,?,?,?,?)",
      p.floorId(),
      p.kind(),
      Objects.toString(p.name(), "").trim(),
      p.geometry(),
      p.availability(),
      Objects.toString(p.note(), "").trim(),
      top
    );
    long id = store.db.queryForObject("SELECT LAST_INSERT_ID()", Long.class);
    store.log(auth.id(s), "新建图元", "shape", id);
    return Map.of("id", id);
  }

  @PutMapping("/shapes/{id}")
  @Transactional
  public void updateShape(
    @PathVariable long id,
    @RequestBody Shape p,
    HttpSession s
  ) {
    auth.admin(s);
    var row = store.one(
      "SELECT floor_id,kind,geometry,availability FROM map_shapes WHERE id=?",
      id
    );
    validShape(p);
    // 只有几何变化才受占用锁定；改名称/备注/可用状态不受限（§3.5）。
    boolean geometryChanged =
      !String.valueOf(row.get("geometry")).equals(p.geometry()) ||
      !String.valueOf(row.get("kind")).equals(p.kind());
    if (geometryChanged) lockCheck("o.shape_id=?", id);
    store.db.update(
      "UPDATE map_shapes SET kind=?,name=?,geometry=?,availability=?,note=? WHERE id=?",
      p.kind(),
      Objects.toString(p.name(), "").trim(),
      p.geometry(),
      p.availability(),
      Objects.toString(p.note(), "").trim(),
      id
    );
    store.log(auth.id(s), "编辑图元", "shape", id);
  }

  /**
   * 图元置顶：把 sort 改成同层最大值 +1，取消选中后仍留在最上层。
   * 与新建图元的 sort 规则一致，故「点选置顶」与「刚建出来」在同一层级语义下。
   */
  @PutMapping("/shapes/{id}/top")
  @Transactional
  public void topShape(@PathVariable long id, HttpSession s) {
    auth.admin(s);
    var row = store.one("SELECT floor_id FROM map_shapes WHERE id=?", id);
    long floorId = Store.num(row, "floor_id");
    long top = store.count(
      "SELECT COALESCE(MAX(sort),0)+1 FROM map_shapes WHERE floor_id=?",
      floorId
    );
    store.db.update("UPDATE map_shapes SET sort=? WHERE id=?", top, id);
    store.log(auth.id(s), "图元置顶", "shape", id);
  }

  @PutMapping("/shapes/{id}/availability")
  @Transactional
  public void shapeAvailability(
    @PathVariable long id,
    @RequestBody Map<String, Object> body,
    HttpSession s
  ) {
    auth.admin(s);
    String next = Objects.toString(body.get("availability"), "").trim();
    Api.check(
      Set.of("AVAILABLE", "MAINTENANCE").contains(next),
      "展位可用状态错误"
    );
    var row = store.one("SELECT kind FROM map_shapes WHERE id=?", id);
    // 只有展位有维修语义，房间被标成维修中没有意义。
    Api.check("BOOTH".equals(row.get("kind")), "仅展位可设置维修状态");
    store.db.update(
      "UPDATE map_shapes SET availability=? WHERE id=?",
      next,
      id
    );
    store.log(auth.id(s), "展位可用状态变更", "shape", id);
  }

  @DeleteMapping("/shapes/{id}")
  @Transactional
  public void deleteShape(@PathVariable long id, HttpSession s) {
    auth.admin(s);
    store.one("SELECT id FROM map_shapes WHERE id=?", id);
    lockCheck("o.shape_id=?", id);
    store.db.update("UPDATE talks SET map_shape_id=NULL WHERE map_shape_id=?", id);
    store.db.update("DELETE FROM map_shapes WHERE id=?", id);
    store.log(auth.id(s), "删除图元", "shape", id);
  }

  void validShape(Shape p) {
    Api.check(GEOMETRY.containsKey(p.kind()), "图元类型错误");
    Store.word(p.name(), 80, "图元名称");
    Api.check(
      Objects.toString(p.note(), "").length() <= 500,
      "备注最多500字"
    );
    Map<String, Object> g = geo(p.geometry());
    String type = Objects.toString(g.get("type"), "");
    Api.check(
      GEOMETRY.get(p.kind()).equals(type),
      "几何类型与图元类型不匹配"
    );
    List<?> points = points(g);
    if (type.equals("polygon")) {
      Api.check(points.size() >= 3 && points.size() <= 200, "多边形至少3个顶点");
      // 首尾重复会让渲染路径出现零面积段，直接拒绝。
      Api.check(!samePoint(points.get(0), points.get(points.size() - 1)), "多边形不要重复首点");
    } else Api.check(points.size() == 2 || points.size() == 1, "坐标点数不正确");
    if (type.equals("segment")) Api.check(points.size() == 2, "墙线须恰好2个点");
    if (type.equals("point")) Api.check(points.size() == 1, "点位须恰好1个点");
    for (Object point : points) {
      List<?> pair = (List<?>) point;
      double x = number(pair.get(0)),
        y = number(pair.get(1));
      Api.check(x >= 0 && x <= 100 && y >= 0 && y <= 100, "坐标须在0至100之间");
    }
    String availability = Objects.toString(p.availability(), "").trim();
    if ("BOOTH".equals(p.kind())) Api.check(
      Set.of("AVAILABLE", "MAINTENANCE").contains(availability),
      "展位可用状态错误"
    );
    else Api.check(availability.isEmpty() || availability.equals("AVAILABLE"), "仅展位可设置维修状态");
  }

  // ==================== 占用 ====================

  /**
   * 占用查询。作用域三选一：shapeIds（选展位/只读地图按当前楼层展位批量查）、
   * floorId（编辑器判定本层几何锁）、buildingId（编辑器判定整栋建筑几何锁）。
   * 后两者与 lockCheck 的 where 同源，前端据此禁用按钮才不会与后端判定打架。
   */
  @GetMapping("/occupancies")
  public List<Map<String, Object>> occupancies(
    @RequestParam(required = false) String shapeIds,
    @RequestParam(required = false) Long floorId,
    @RequestParam(required = false) Long buildingId,
    @RequestParam(required = false) String from,
    @RequestParam(required = false) String to,
    HttpSession s
  ) {
    auth.active(s);
    int scopes = (shapeIds == null || shapeIds.isBlank() ? 0 : 1)
      + (floorId == null ? 0 : 1)
      + (buildingId == null ? 0 : 1);
    Api.check(scopes == 1, "请指定展位、楼层或建筑之一");
    var args = new ArrayList<Object>();
    String scope;
    if (floorId != null) {
      Api.check(floorId > 0, "楼层编号错误");
      scope = "o.shape_id IN (SELECT id FROM map_shapes WHERE floor_id=?)";
      args.add(floorId);
    } else if (buildingId != null) {
      Api.check(buildingId > 0, "建筑编号错误");
      scope =
        "o.shape_id IN (SELECT s.id FROM map_shapes s JOIN map_floors f ON f.id=s.floor_id WHERE f.building_id=?)";
      args.add(buildingId);
    } else {
      var ids = new ArrayList<Long>();
      for (String part : shapeIds.split(",")) {
        String v = part.trim();
        if (v.isEmpty()) continue;
        Api.check(v.matches("\\d+"), "展位编号错误");
        ids.add(Long.parseLong(v));
      }
      Api.check(ids.size() <= 200, "一次最多查询200个展位");
      Api.check(!ids.isEmpty(), "请至少选择一个展位");
      scope =
        "o.shape_id IN (" + String.join(",", Collections.nCopies(ids.size(), "?")) + ")";
      args.addAll(ids);
    }
    LocalDateTime starts = from == null || from.isBlank()
      ? LocalDateTime.now()
      : parseWhen(from, "查询时段开始格式错误");
    LocalDateTime ends = to == null || to.isBlank()
      ? starts.plusYears(1)
      : parseWhen(to, "查询时段结束格式错误");
    Api.check(ends.isAfter(starts), "查询时段结束须晚于开始");
    args.add(starts);
    args.add(ends);
    return store.db.queryForList(
      "SELECT o.shape_id,o.starts,o.ends,o.status,JSON_UNQUOTE(JSON_EXTRACT(m.payload,'$.title')) title FROM map_occupancies o LEFT JOIN exhibit_meetings m ON m.id=o.meeting_id WHERE o.status='EFFECTIVE' AND " +
        scope +
        " AND o.ends>? AND o.starts<? ORDER BY o.starts,o.id",
      args.toArray()
    );
  }
  /**
   * 占用查询的时间参数：接受 `YYYY-MM-DDTHH:mm[:ss]` 与纯日期 `YYYY-MM-DD`（按当日零点）。
   * 直接交给 LocalDateTime.parse 会让日期格式抛 DateTimeParseException 变成 500，
   * 而这是调用方传错参数，必须按 400 说明清楚。
   */
  static LocalDateTime parseWhen(String value, String message) {
    try {
      return LocalDateTime.parse(value);
    } catch (DateTimeParseException e) {
      try {
        return LocalDate.parse(value).atStartOfDay();
      } catch (DateTimeParseException ignored) {
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
      }
    }
  }
  @PostMapping("/occupancies/{id}/cancel")
  @Transactional
  public void cancelOccupancy(@PathVariable long id, HttpSession s) {
    auth.admin(s);
    var row = store.one("SELECT status FROM map_occupancies WHERE id=?", id);
    Api.check(
      String.valueOf(row.get("status")).equals("EFFECTIVE"),
      "该占用已取消"
    );
    store.db.update(
      "UPDATE map_occupancies SET status='CANCELLED' WHERE id=?",
      id
    );
    store.log(auth.id(s), "解除展位占用", "occupancy", id);
  }

  /** 未到期占用即锁定几何：过期记录只作历史，不挡编辑。 */
  void lockCheck(String where, Object... args) {
    long live = store.count(
      "SELECT COUNT(*) FROM map_occupancies o WHERE o.status='EFFECTIVE' AND o.ends>NOW() AND " +
        where,
      args
    );
    Api.check(
      live == 0,
      "存在未到期的展位占用（" + live + " 条），请先解除占用或等待到期"
    );
  }

  Map<String, Object> geo(String text) {
    try {
      Object value = json.readValue(String.valueOf(text), Map.class);
      Api.check(value instanceof Map<?, ?>, "几何数据格式错误");
      @SuppressWarnings("unchecked")
      Map<String, Object> map = (Map<String, Object>) value;
      return map;
    } catch (ResponseStatusException e) {
      throw e;
    } catch (Exception e) {
      Api.check(false, "几何数据格式错误");
      return Map.of();
    }
  }

  List<?> points(Map<String, Object> geometry) {
    Object points = geometry.get("points");
    Api.check(points instanceof List<?>, "几何缺少坐标点");
    List<?> list = (List<?>) points;
    for (Object point : list) {
      Api.check(
        point instanceof List<?> pair &&
          pair.size() == 2 &&
          pair.get(0) instanceof Number &&
          pair.get(1) instanceof Number,
        "坐标点格式错误"
      );
    }
    return list;
  }

  boolean samePoint(Object a, Object b) {
    List<?> x = (List<?>) a,
      y = (List<?>) b;
    return Math.abs(number(x.get(0)) - number(y.get(0))) < 0.001 &&
      Math.abs(number(x.get(1)) - number(y.get(1))) < 0.001;
  }

  double number(Object value) {
    return ((Number) value).doubleValue();
  }
}