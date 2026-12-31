# 地图导航设计与技术方案

> 设计日期：2026-12-23。
> 本文是地图功能的唯一依据：其余文档中「地图留空」「地图仍为后续开发入口」等说法，一律以本文为准。
> 高德 API 的逐条抄录与代码示例见 `amap-jsapi-v2-reference.md`，本文只引用结论，不复制其正文。
> 全文只做设计与技术方案；文中少量校验片段仅作接口契约示意，不是实现代码。标注「需用户同意」的依赖新增在动工前确认。

## 0. 一页速览

- **谁建场馆**：主办方（仅 ADMIN）在平台级场馆库中建场馆；场馆独立于会议长期存在，可被任意会议引用（§2.3、§3.2）。
- **展商做什么**：只读查看建筑位置与馆内平面，选「建筑 → 楼层 → 展位 + 时段」后随会议提交审核（§5.6）。
- **几何形态**：墙体/房间/门/展位/点位全部是结构化数据，前端按数据绘制；楼层平面图只是可选底图，不承担几何与命中（§5.1、§5.2）。
- **占用模型**：展位按小时时段被多个会议复用，冲突只做软提示，由管理员裁决（§3.3、§5.3）。
- **数据保护**：占用中的展位锁定几何；`PUBLISHED` 场馆可停用，已生效占用不受影响（§3.4、§3.5）。
- **不做**：馆内导航与路径（无 `map_paths` 表、无寻路/指引/距离估算，见 §7）。

## 1. 现状与边界（实证）

| 事实 | 位置 |
|---|---|
| 参会者会议详情议程卡片「地图导航」按钮点开原为 `.blankFeature` 空容器（`min-height:300px`、白底），现已改为独立「地图导航」tab 承载统一组件 | `apps/pc/src/pages/event-detail/index.vue` |
| 展商会议详情议程卡片「地图导航」按钮点开原为 `.agendaMap` 空容器（180px 浅灰圆角），现已同上改为独立 tab | `apps/pc/src/pages/exhibitor/detail/index.vue` |
| 后端预留 `GET /api/events/{id}/modules/{name}`，`map` 返回 `enabled:false`；**前端无任何调用方**，属未消费的预留契约，本方案不依赖 | `TalkApi.module()`；`apps/pc/src`、`packages/api/src` 全量搜索无匹配 |
| 会议地点只有自由文本 `events.place VARCHAR(120)`，议程会场只有 `talks.room VARCHAR(80)`；全库无经纬度/楼层/坐标/平面图字段 | `schema.sql` |
| 前端未引入地图库与 3D 库；`@vueuse/core`、`lodash-es` 已在依赖中 | `apps/pc/package.json` |
| 建会流程：展商填五步表单 → `exhibit_meetings.payload`(JSON) → 管理员审核 → 通过时写入 `events`/`talks` | `pages/exhibitor/editor/index.vue`、`ExhibitApi.reviewMeeting` |
| 新表只能进 `schema.sql`（`spring.sql.init.mode=always` 每次启动执行，全部 `CREATE TABLE IF NOT EXISTS`）；`Upgrade.java` 只有 `column()` 加列能力，无建表能力 | `schema.sql`、`Upgrade.java` |
| 权限方法集中在 `Auth`：`role/admin/active/member/allowed/need/approved/liveOrganizer/denied`，无地图相关方法 | `Auth.java` |
| 路由按角色分四套布局，无独立「场馆管理」路由 | `apps/pc/src/configs/router.ts` |

`开发交接.md` 的唯一强制前置约束是「地图实现前必须明确数据源」，本文即该数据源的结论。

## 2. 需求范围

### 2.1 两个维度

| 维度 | 解决的问题 | 技术路线 | 数据粒度 |
|---|---|---|---|
| **A. 会场级** | 「这个展会在哪个场馆、怎么过去」 | 高德 JS API 渲染 + Web 服务 API 地理编码/逆地理编码；出行由 `uri.amap.com` 唤起外部导航 | 一个场馆 = 一个经纬度点 |
| **B. 馆内级** | 「进了馆，我的展位在哪栋楼、哪层、哪一格」 | 2D：纯数据矢量绘制（自研，可选位图背景）；3D：three.js | 场馆 → 建筑 → 楼层 → 图元（房间/展位/设施） |

两者是包含关系：A 定位到场馆，B 在馆内定位到具体房间/展位，UI 上是同一个「地图导航」入口逐级展开。**馆内只做定位，不做导航**——不做 A* 寻路、不做转向指引、不做示意折线。

### 2.2 交付批次（用户指定顺序）

阶段一（会场级，场馆地理锚点）→ 阶段二（2D 馆内，纯数据）→ 阶段三（3D 馆内）。

| 批次 | 内容 | 可交付标准 |
|---|---|---|
| 批次 1 | **阶段一**：场馆库（ADMIN 建场馆 + 地图选点）→ 展商会议表单选场馆 → 会议详情/议程卡片展示会场地图与一键导航 | §4.7 全部通过 |
| 批次 2 | **阶段二**：建筑/楼层/图元/占用 + 楼层底图 + ADMIN 馆内编辑器 + 展商选建筑/楼层/展位与时段 + 只读 2D 渲染 | §5.9 全部通过 |
| 批次 3 | **阶段三**：3D 馆内（数据全部从 2D 派生） | §6.6 全部通过 |

共三批，每批单独交付、单独验收，不在同一轮里做两批。批次 1 的前置条件是 `app.geo.*` 已配好：**无 key 不进入开发验收，也不做任何「无 key 也能跑」的降级**（§4.5）。

### 2.3 角色分工

| 角色 | 阶段一 | 阶段二 | 阶段三 |
|---|---|---|---|
| **ADMIN（主办方）** | 建场馆：新建/编辑、地图选点、发布/停用；审核会议时看会场位置 | 建建筑与馆内地图：描轮廓、建楼层、传楼层底图（可选）、画墙/房间/门/展位/设施；审核展商的展位选择 | 补充层高、预览 3D |
| **EXHIBITOR（展商）** | 会议表单里选场馆（只读列表） | 只读查看建筑位置与馆内平面，选建筑 → 楼层 → 展位 + 时段，提交审核 | 只读 2D/3D 切换 |
| **USER（参会者）** | 看会场地图卡片 + 一键唤起高德导航 | 馆内找会议室/展位，与议程卡片联动 | 2D/3D 视角切换 |
| **STAFF** | 会议信息页看会场位置 | 找签到台、会议室 | 同左 |

三条红线：

1. **场馆几何的唯一写入方是 ADMIN**。展商对几何只读，任何新增/修改/删除几何的端点都不对展商开放。
2. **管理员审核的是「展商的展位选择」**，不是场馆几何；驳回是展商选错的唯一校正链路。
3. **建与审分开**：场馆几何由 ADMIN 直接落库（不进审批流）；展位选择随会议审批走（复用 `exhibit_meetings` 既有链路，零新增流程）。

## 3. 总体设计

### 3.1 分层

```
展示层  map-navigator(一体化入口) / venue-nav-panel / indoor-map(2D) / indoor-map-3d(3D) / amap-view(高德封装，含 picker 选点模式) / indoor-editor(馆内编辑器)
        ↑ 只读组件不含坐标换算与权限判断；indoor-editor 只对 ADMIN 挂载
数据层  MapService + MAP_QUERY_KEY（packages/api）
        ↑ 类型化 service，禁止页面裸调 api()
服务层  后端 MapApi（场馆/建筑/楼层/图元/占用/楼层底图）+ GeoApi（高德代理）
        ↑ 高德 Web 服务密钥只在此层使用；写接口一律 admin()
存储层  map_venues / map_buildings / map_floors / map_shapes / map_occupancies
        ↑ 新表进 schema.sql，加列进 Upgrade.java（column() 幂等）
```

### 3.2 数据模型总览

```
map_venues（场馆，平台级）
  └── map_buildings（建筑，带 GCJ-02 轮廓多边形 + POI 定位点与楼名）
        └── map_floors（楼层，带物理宽/深/层高 + 可选底图位图）
              └── map_shapes（图元：房间/展位/墙体/门/楼梯/电梯/扶梯/洗手间/入口/服务台）

map_occupancies（展位占用：shape_id + meeting_id + event_id + 起止时刻）
events.venue_id（活动绑定到场馆）
talks.map_shape_id（议程绑定到房间/展位）
```

关键点：**场馆不属于任何会议**。`map_venues` 没有 `event_id` 列，它是平台级共享资源（如「杭州国际博览中心」），几何只建一次、多会议复用；会议与场馆的关系落在 `events.venue_id`（加列，`Upgrade.column()`）。

### 3.3 关键设计决策

| 决策 | 选择 | 理由 |
|---|---|---|
| 坐标系 | 高德 **GCJ-02** | 高德全线 GCJ-02；浏览器 GPS 给 WGS-84，必须经 `AMap.Geolocation` 转换，不可自写偏移算法 |
| 高德密钥分工 | JS key（前端）+ Web 服务 key（仅后端） | JS key 必然出现在浏览器，靠域名白名单 + `securityJsCode` 防护；Web 服务 key 放前端会被盗刷配额 |
| 场馆归属 | **平台级**，无 `event_id` | 场馆长期存在、多会议复用；挂到某个会议就要为每个会议重复建一次几何 |
| 馆内坐标 | **百分比**（0-100，x/y 各自独立轴） | 与渲染分辨率无关；百分比 × `width_meters/depth_meters` = 米，是唯一换算入口 |
| 2D 存储 | **几何纯结构化数据；位图仅作可选背景** | 缩放、命中、几何校验、3D 派生都依赖数据；位图只当描点参照与垫图，不是地图本身（§5.1、§5.5） |
| 2D 渲染 | **SVG**（`viewBox` 以米为单位）+ DOM 文字层 | 任意缩放清晰、命中由 SVG 自理；文字用 DOM 层，不进图形 |
| 平移缩放 | 自研 `use-map-pan-zoom`（`translate3d` + `scale`） | 无第三方依赖；底图与几何共用同一变换矩阵，不会错位 |
| 展位时段 | **小时粒度**，存 `DATETIME` 起止 | 同一展位可按小时段分给不同会议 |
| 占用冲突 | **软提示不硬互斥** | 提交只提示不阻断，管理员审核时裁决（§5.3） |
| 占用归属 | 挂 `meeting_id`（`exhibit_meetings.id`），并冗余 `event_id` | 重复审核要按 `meeting_id` 精确重建，会议侧要按活动查 |
| 3D 渲染 | **three.js** + 动态 import 分包 | 体量大必须分包；3D 需求只有「挤出 + 叠层 + 轨道 + 点选」（§6.1） |
| 建筑轮廓来源 | 编辑器把**高德卫星/矢量底图当参照**，ADMIN 沿影像边缘描点 | 高德不提供建筑 footprint 多边形（§4.1） |
| 楼层底图 | **可选**，`MultipartFile` 上传 → `LONGBLOB` 落库 → 独立 GET 按 `imageUrl` 读取 | 不随楼层 JSON 下发、不转 base64（§5.1、§5.4） |
| 3D 底图 | 同一张底图当**地板贴图**原样平铺 | 不识别内容；其上图元仍按结构化几何渲染成 3D（§6.2） |
| 模块开关 | **不复用** `TalkApi.module()` 的 `map` 分支 | 该端点前端无调用方，改它不影响任何界面（§1）；地图可用性由「有无 `PUBLISHED` 数据」自然表达 |

### 3.4 状态机（场馆/建筑/楼层/展位）

| 层级 | 状态 | 含义 | 展商可见 | 可被选中 |
|---|---|---|---|---|
| 场馆 `map_venues.status` | `DRAFT` | 编辑中 | 否（列表不出现，详情 404） | 否 |
| | `PUBLISHED` | 已发布 | 是 | 是 |
| | `DISABLED` | 已停用 | **列表不出现；已绑定会议的详情仍可读**（否则已发布的会议会突然打不开会场地图） | 否（新选禁止） |
| 建筑 `map_buildings.status` | `DRAFT` / `PUBLISHED` / `DISABLED` | 同上，独立控制（可只发布 A 馆、B 馆仍在建） | 同场馆口径 | 同场馆口径 |
| 楼层 `map_floors.status` | `DRAFT` / `PUBLISHED` / `DISABLED` | 同上（如 3F 已发布、4F 在建） | 同上 | 同上 |
| 展位 `map_shapes.availability` | `AVAILABLE` | 物理可用 | — | 是 |
| | `MAINTENANCE` | 维修中 | — | 否 |

**展位不存在全局 `OCCUPIED` 状态**，因为它与「按时段分给不同会议」「软提示不硬互斥」直接冲突：

- `OCCUPIED` 是「此刻被谁占了」的**派生结果**，不是展位自身的属性。同一展位 09:00-12:00 属于会议 A、14:00-17:00 属于会议 B 完全合法，写成一个字段必然在某一时段上撒谎。派生规则见 §5.3。
- 也不存在 `RESERVED` 预锁态：软提示意味着他人占用时仍可申请，由管理员裁决；设了预锁就与「软提示」自相矛盾。

**启用/停用的传播规则**：

- 父级 `DISABLED` 时子级一律不可新选（即使子级自身是 `PUBLISHED`），但**已生效占用不受影响**，**已绑定该场馆/建筑的会议仍可读其 `PUBLISHED` 子级**——停用只挡「新选」，不砸「已在用」。
- 父级从 `PUBLISHED` 改为 `DISABLED` 允许**直接执行**，不要求先解除占用。
- 子级 `DISABLED` 只影响自己，不反向影响父级。

### 3.5 场馆数据保护规则

| 情形 | 规则 |
|---|---|
| 展位在**未来或当前**存在 `EFFECTIVE` 占用 | **锁定几何**：不可移动、不可删除、不可改尺寸/形状；只可改名称、备注、`availability` 等元数据 |
| 展位仅有**已过期**占用（`end` 已过去） | 不锁几何，可正常编辑（历史占用记录保留，不级联删除） |
| 要改被锁展位的几何 | 必须先由 ADMIN 把相关占用改为 `CANCELLED`（显式动作，不是删记录），或等其到期 |
| 删除楼层/建筑/场馆 | 其下存在 `EFFECTIVE` 且 `end` 未到的占用时**拒绝删除**，并返回占用的会议名列表 |
| 停用场馆（`DISABLED`） | 允许直接停用，不影响已生效占用，仅禁止新选（§3.4） |

「锁定」在实现上是**后端校验**（写接口先查占用再决定是否放行），不是前端把控件置灰就算数——前端置灰只是体验，后端拒绝才是规则（落点见 §8.1）。

### 3.6 与既有入口的衔接

两处原空容器（`.blankFeature` / `.agendaMap`）已统一为同一份 `components/map-navigator`，承载「场馆位置 + 馆内导览 + 去哪儿侧栏」，随会议详情页的「地图导航」tab 挂载，不再各自维护 300px 白底 / 180px 灰底两套容器。

统一组件按容器宽度自适应：`<900px` 时「去哪儿」侧栏折到地图下方（列表限高 240px），`≥900px` 时与地图并排（右栏固定 260px）。组件内部不写死像素高度，由调用方传 `height`。

组件挂载时机由 tab 切换决定（`v-if`，销毁重建），每次进入都是新实例、容器已有尺寸，`onMounted` 可直接测量。因此 `amap-view` 与 `indoor-map` 原有的 `useElementSize` + 可见后 `resize`/`fitToScreen` 逻辑仍需保留：同一页面的 2D/3D 切换、场馆/馆内切换都会改变容器可见性。

**深链尺度判定必须等建筑列表就绪**：带目的地进入（议程卡片跳转或分享链接带 `map=`）时，初始尺度由「该场馆是否有馆内建筑」决定，而建筑列表是异步拉的。若监听只依赖目的地 id 且在首帧就按「无建筑」定尺度，建筑列表返回后 id 不再变化、监听不会重跑，视图会永久停在场馆位置尺度（表现为「侧栏高亮但画布没有馆内地图与信息卡」）。故决定尺度的监听必须同时依赖「有无建筑」这个异步派生值，数据就绪后再校正一次；目的地为空（`id <= 0`）时直接返回，不参与校正，以免切 tab 清目的地时反向影响尺度。

## 4. 阶段一：会场级（场馆库 + 高德）

### 4.1 建筑轮廓来源的核实结论

**高德不提供建筑轮廓（footprint）多边形数据**，已逐一排查官方文档（结论固化，勿再重复调研）：

| 排查对象 | 结果 |
|---|---|
| 逆地理编码 `regeocode.addressComponent.building` | 只有 `name`/`type`，**无几何** |
| Web 服务 POI 搜索 `/v3/place/text`、`/v5/place/*` | `indoor` 对象只有 `indoor_map`/`cpid`/`floor`/`truefloor`，`indoor_data` 亦无几何 |
| JS API `AMap.Buildings`（楼块图层） | **渲染层**，只能画，无导出几何 API |
| JS API `AMap.IndoorMap`（室内图层） | **渲染层**，只能 `showIndoorMap(poiId, floor)` 展示，无导出几何 API |
| `AMap.DistrictSearch.boundaries` | 是**行政区划**边界，不是建筑 |
| 两份全量文档全文检索「建筑轮廓」「footprint」 | 零命中；84 处「轮廓」全是 `strokeColor`/`strokeWeight` 之类的样式描述 |

**采纳的替代方案**：编辑器把**高德卫星/矢量底图当背景参照**（运行时渲染，**不存储位图**），ADMIN 沿建筑影像边缘描点，得到 GCJ-02 多边形直接存为外墙数据（`map_buildings.footprint`）。

- 描点结果只存坐标数组，不存底图截图——截图不能当几何用（无法命中、无法换算、无法派生 3D），且有版权与分辨率问题。
- 底图只是「描点时的参照尺」，描完即可关闭。
- **不接 OSM Overpass**：多一个外部依赖、中国境内覆盖率不确定、还要 WGS-84 → GCJ-02 转换，收益不抵成本。

### 4.2 功能

1. **场馆库（ADMIN）**：新建/编辑/删除场馆，填名称、地址、城市、经纬度（地图选点 + 关键词搜索 + 反查地址），设状态 `DRAFT/PUBLISHED/DISABLED`。
2. **建筑（批次 2 完整）**：批次 1 只用场馆级经纬度；建筑轮廓描点与 A/B/C 多馆支持在批次 2 落地（§5.1、§5.4）。
3. **展商选场馆**：建会表单「会议地点」由纯文本改为**从已发布场馆列表中选择**，`place` 仍保留为可编辑展示文本（如「A 馆 3F 报告厅」，与场馆名区分）。
4. **会场位置展示**：会议详情「活动详情」展示会场地图卡片（高德只读底图 + 场馆标记 + 地址文本）。
5. **一键导航**：唤起高德（装了 App 则唤起 App，未装则落网页），提供驾车/步行/公交三种方式，以用户当前定位为起点。
6. **议程「地图导航」按钮（阶段一形态）**：切到会议详情页的「地图导航」tab，默认展示会场级地图；议程若已绑定馆内位置，则自动切到馆内尺度并定位到该图元。

### 4.3 数据模型

```sql
CREATE TABLE IF NOT EXISTS map_venues (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  name VARCHAR(120) NOT NULL,
  address VARCHAR(200) NOT NULL DEFAULT '',
  city VARCHAR(60) NOT NULL DEFAULT '',
  poi_id VARCHAR(64) NOT NULL DEFAULT '',
  lng DECIMAL(10,6) NOT NULL,
  lat DECIMAL(10,6) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'DRAFT',
  note VARCHAR(500) NOT NULL DEFAULT '',
  created DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY map_venue_status(status),
  KEY map_venue_city(city)
);
```

加列（`Upgrade.java` 的 `column()` 逐列幂等追加，**不写裸 ALTER**）：

```java
column("events", "venue_id", "BIGINT NULL");
```

设计取舍：

- **`map_venues` 没有 `event_id`**：平台级共享，可被多会议引用（§3.2）。
- `lng`/`lat` 为 `NOT NULL`：场馆没有坐标就等于没建，不允许「只有地址没有坐标」。空态由「不存在该场馆」表达，不用空坐标表达。
- `events.place` 保留为展示文本（历史数据不迁移）；`events.venue_id` 为空即「未绑定场馆」，UI 走 `EmptyState`。

**草稿回填必须同步**：新增 `venue_id` 后，`ExhibitApi.view(r)` 的回填逻辑必须把 `venueId` 拼回 `payload`，否则已通过审核的会议被展商重开时会用旧值静默覆盖数据库。这条约束对批次 2 的展位字段同样适用，完整说明见 §8.2。

### 4.4 接口

| 接口 | 方法 | 权限 | 用途 |
|---|---|---|---|
| `/api/map/venues?status=` | GET | `auth.active`；`ADMIN` 看全部，其他人只看到 `PUBLISHED` | 场馆列表 |
| `/api/map/venues/{id}` | GET | `auth.active`；**非 ADMIN 只返回 `PUBLISHED` / `DISABLED`，`DRAFT` 一律 404** | 场馆详情（已绑定会议即使场馆停用也能打开会场地图，§3.4） |
| `/api/map/venues` | POST | `auth.admin` | 新建场馆 |
| `/api/map/venues/{id}` | PUT | `auth.admin` | 编辑场馆 |
| `/api/map/venues/{id}` | DELETE | `auth.admin` | 删除场馆（受 §3.5 约束） |
| `/api/map/venues/{id}/status` | PUT | `auth.admin` | 发布/停用（`DRAFT`→`PUBLISHED`→`DISABLED`） |
| `/api/geo/config` | GET | `auth.active` | 返回 JS API key 与 `securityCode` |
| `/api/geo/tips?keywords=&city=` | GET | `auth.active` | 后端代理高德输入提示 |
| `/api/geo/geocode?address=&city=` | GET | `auth.active` | 地址 → 经纬度 |
| `/api/geo/regeo?lng=&lat=` | GET | `auth.active` | 经纬度 → 结构化地址 |

**不新增 `GET /api/events/{id}/venue`**：`Api.detail` 本就是 `SELECT * FROM events WHERE id=? AND status='OPEN'`，加列后 `venue_id` 自动出现在返回体；`/api/admin/events` 的 `SELECT e.*` 同样自动带上。前端只需在 `packages/api/src/types/event/api.ts` 的 `Event` 接口补 `venue_id?: number | null` 一个字段，`EventDetail`/`MeetingDetail` 都 `extends Event`，一处覆盖三处消费方。

**展商侧不新增写入接口**：展商在 `payload` 中新增 `venueId` 提交，管理员审核通过时由 `ExhibitApi.reviewMeeting` 落库到 `events.venue_id`。展商提交时 `ExhibitApi.validate(d)` 需追加校验：

```java
// 可选整数：缺省/空串返回 0，非空才走 num 的严格解析
// 不能用既有 num()：它内部 BigDecimal 解析，空串抛 NumberFormatException 后直接报错
long optNum(Map<String, Object> m, String k) {
  return str(m, k).isEmpty() ? 0 : num(m, k);
}

var venueId = optNum(d, "venueId");
if (venueId > 0) {
  // 必须校验 PUBLISHED，否则展商能猜 id 绑定 DRAFT 场馆，绕过「未发布不可见」
  Api.check(store.count("SELECT COUNT(*) FROM map_venues WHERE id=? AND status='PUBLISHED'", venueId) > 0,
    "所选场馆不存在或未发布");
}
```

落库位置：`reviewMeeting` 通过分支里最后那条 `UPDATE events SET cover=?,poster=?,features=?,cover_title=?,meeting_type=?,posters=?`，**把 `venue_id` 追加到这条**——此时 `event` id 在新建/更新两种分支下都已确定，不必再补一次往返。

**覆盖语义**：这条 UPDATE 是整行覆盖，`venueId` 为空（`optNum()` 返回 0）时写 `NULL`，即**展商清空场馆会解除绑定**。这是必要的（展商明确改地点时不能保留旧场馆），风险由 §4.3 的 `view()` 回填闭环：已通过审核的会议再次打开时 `venueId` 来自 `events.venue_id`，展商不动它就原样提交，等于幂等。

### 4.5 GeoApi、密钥与失败语义

**key 缺失不是降级场景，是部署配置错误，一律 fail-fast。**

配置项（`src/main/resources/application.properties` 末尾 `app.ai.*` 块之后新增，沿用既有 `${ENV_VAR:default}` 写法）：

```properties
app.geo.web-key=${GEO_WEB_KEY:}
app.geo.js-key=${GEO_JS_KEY:}
app.geo.js-security-code=${GEO_SECURITY_CODE:}
```

`GeoApi` 的出网方式**照抄既有 `AiModelClient`**（`java.net.http.HttpClient` + `Duration` 超时 + `followRedirects(NEVER)`），不引入 `RestTemplate`/`WebClient`（本项目没有这两个依赖）。**只照抄出网写法，不照抄 `configured()` 那套自禁用机制**——AI 是可选增强，未配 key 自禁用合理；地图是批次 1 的核心功能，未配 key 属部署错误，必须在启动时暴露。

因此 `GeoApi` 在 `@PostConstruct` 里对三个配置项逐一判空，任一为空即抛 `IllegalStateException`（不借 `Api.check`——那是 HTTP 层 `ResponseStatusException`，用在启动期语义错位），错误信息写明缺失的配置名（如「缺少 app.geo.js-key（环境变量 GEO_JS_KEY）」）。

| 情形 | 后端行为 | 前端行为 |
|---|---|---|
| `app.geo.*` 任一未配 | `@PostConstruct` 校验，**直接抛 `IllegalStateException` 终止启动** | — |
| `GET /api/geo/config` | 正常返回 `{ jsKey, securityCode, version }`；启动已校验，不存在 `configured:false` 分支 | 拿到即初始化 loader |
| `/api/geo/*` 代理调用失败（高德 4xx/5xx/超时） | 502 + 明确中文原因（如「高德服务不可用」），**不吞错误、不返回空数组冒充成功** | `ErrorState` + 重试 |
| 浏览器加载 JS API 失败（外网断、白名单拒绝） | — | `ErrorState`「地图服务加载失败」+ 重试；**不伪造静态图或纯文本卡片掩盖失败** |
| 会议未绑定场馆（`venue_id` 为 NULL） | — | **合法业务空态**：`EmptyState`「该会议未设置会场位置」，展商可自行补选 |

区分原则：**配置错误与外部服务故障 → 红色 `ErrorState`；业务上确实没有数据 → 灰色 `EmptyState`**。两者视觉与文案必须可区分，禁止把前者伪装成后者。

`GeoApi` 端点契约（统一返回 `{ ok, data }`，失败 `ok:false` + 中文原因，不透传高德原始错误码）：

| 端点 | 高德对应 | 超时 | 缓存 |
|---|---|---|---|
| `GET /api/geo/tips` | `assistant/inputtips` | 5s | 不缓存（输入联想） |
| `GET /api/geo/geocode` | `geocode/geo` | 5s | 按 `address+city` 缓存 24h（内存 `ConcurrentHashMap` 有界 2000 条） |
| `GET /api/geo/regeo` | `geocode/regeo` | 5s | 按坐标保留 6 位小数缓存 24h |
| `GET /api/geo/config` | — | — | 只返回 JS key，**绝不返回 Web 服务 key** |

**不出网做路径规划**：会场级的「怎么过去」不经过后端，而是拼 `uri.amap.com` 深链交给高德（§4.6）；后端只做「地址 ↔ 坐标」这类静态查询，不承担实时路况与路线计算。

不走 `VITE_AMAP_JS_KEY` 构建期注入：那会把 key 固化进产物，换 key 要重新构建，产物一旦分发就无法回收 key；接口下发是运行时读取，换 key 只需重启后端。

其余安全要求：

- JS API 必须配域名白名单与 `securityJsCode`；该 code 会出现在前端，属高德设计限制，不按密钥泄漏处理。Web 服务 key 只存后端，绝不下发。
- 配额：选点搜索加防抖（≥300ms）与最小长度（≥2 字）；`/api/geo/*` 全部走后端，可按用户限频。
- 坐标系只接受 GCJ-02 入库；后端对超出中国范围（`lng ∉ [73,136]` 或 `lat ∉ [3,54]`）的坐标直接拒绝。
- 定位授权被拒属用户选择，不是错误：不弹错误提示，地图上不出现「我的位置」标记，出行方式按钮保持置灰；「复制地址」与定位无关，始终可用。

### 4.6 前端落点

```
apps/pc/src/components/amap-view/          # 高德 JS API 封装：底图 + 标记 + 定位 + 只读(viewer)/选点(picker)两种模式
apps/pc/src/components/venue-nav-panel/    # 会场导航面板：amap-view(viewer) + 地址文本 + 三种出行方式
apps/pc/src/pages/admin/venues/            # ADMIN 场馆库页（列表 + 新建 + 编辑 + 发布/停用/删除），场馆选点用 amap-view(picker)，不为场馆表单单独抽选点组件
apps/pc/src/pages/exhibitor/editor/        # 会议基础信息步骤的「会议地点」改为选场馆
apps/pc/src/pages/event-detail/            # 活动详情栏目接入 venue-nav-panel；「地图导航」tab 挂 map-navigator
apps/pc/src/pages/exhibitor/detail/        # 「地图导航」tab 挂同一份 map-navigator
apps/pc/src/pages/meetings/                # STAFF 会议信息页展示会场位置（venue-nav-panel，无需「去哪儿」）
```

`editor.place` 仍是必填文本（校验项 `["place", "会议地点"]`），选场馆只负责把 `place`（展示文本）与 `venueId` 一并写回草稿；未选场馆时允许纯文本提交，只是没有地图。

**`amap-view` 结构**（两种模式共用一个组件，靠 `mode` 区分，不写两份地图逻辑）：

```
amap-view/
├── index.vue          # 容器：loader 初始化 / 失败态 / 三态 / 模式分发
├── use-amap.ts        # AMap 实例生命周期：create → setCenter → destroy；loader 单例复用
├── picker.vue         # 选点模式：点击落点 + 输入提示下拉 + 反查地址
├── viewer.vue         # 只读模式：场馆标记 + 信息窗体 + 「我的位置」标记 + 定位与导航按钮
├── navigate.ts        # 高德 URI 拼装（markerUrl / navigationUrl），viewer 与 venue-nav-panel 共用
├── types.ts           # 只声明实际用到的 AMap 类型
└── index.module.scss
```

`use-amap.ts` 的 loader 必须**全应用单例**：高德 JS API 重复 `loader.load()` 会重复注入脚本、产生多个全局实例并报「AMap 已存在」。做法是模块级 `let loading: Promise<AMap> | null`，首次调用时创建、后续直接复用；组件卸载只 `map.destroy()`，不重置 promise（重置会返回已销毁实例的 map 对象）。

**导航唤起规则**（`viewer` 的按钮与 `venue-nav-panel` 共用同一函数，放 `apps/pc/src/components/amap-view/navigate.ts`）：

| 场景 | URI | 说明 |
|---|---|---|
| 有定位 + 有场馆坐标 | `https://uri.amap.com/navigation?from=lng,lat,name&to=lng,lat,name&mode=car&policy=1&src=mypage&callnative=1`（`mode` 可换 `bus`/`walk`） | `callnative=1` 优先唤起 App，未装则落网页；**该页参数表无 `coordinate`，不传** |
| 无定位 | 出行方式按钮置灰（没有起点无法规划路线），另给「在高德地图查看」按 `https://uri.amap.com/marker?position=lng,lat&name=<场馆名>&src=mypage&coordinate=gaode&callnative=0` 只标场馆 | `coordinate=gaode` 是此页已文档化参数 |
| 无场馆坐标 | 不生成链接，按钮置灰并提示「该会议未设置会场位置」 | — |

不使用 `amapuri://` 私有 scheme：它在 PC 浏览器无处理器会弹系统对话框，观感差；`uri.amap.com` + `callnative=1` 已覆盖「装了 App 就唤起、没装就走网页」。

依赖新增 `@amap/amap-jsapi-loader`（需用户同意，归位与分包见 §8.3）。

### 4.7 验收

- `app.geo.*` 未配时后端**启动失败并给出明确缺失项名称**（不是启动成功后运行时报错）。
- ADMIN 新建场馆（地图选点 + 反查地址）→ 发布 → 展商建会时能在下拉里选到；`DRAFT` 场馆不出现在展商列表、也不能靠猜 id 绑定。
- 展商选场馆后保存草稿、刷新页面仍在；提交审核 → 管理员通过 → 参会者可见会场位置。
- 参会者点击导航按钮能唤起 App 或网页并正确带起点终点；拒绝定位授权时出行方式按钮保持置灰，「复制地址」照常可用（用户选择，非降级）。
- 未绑定场馆的会议展示 `EmptyState`「未设置会场位置」，不报错、不留白。
- 断网或 JS API 加载失败时展示 `ErrorState` + 重试按钮，**不出现伪装成正常内容的降级卡片**。

## 5. 阶段二：2D 馆内地图（数据驱动几何 + 可选底图）

### 5.1 数据模型

五张表全部进 `schema.sql`（`CREATE TABLE IF NOT EXISTS`，每次启动执行，天然幂等）。**建表顺序必须按依赖方向**：`map_venues`（§4.3）→ `map_buildings` → `map_floors` → `map_shapes` → `map_occupancies`。MySQL 建表时校验外键目标已存在，顺序颠倒会在首次启动直接失败（`IF NOT EXISTS` 只保证重复执行安全，不能跳过外键检查）。

```sql
CREATE TABLE IF NOT EXISTS map_buildings (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  venue_id BIGINT NOT NULL,
  name VARCHAR(60) NOT NULL,                  -- 如「A 馆」
  footprint LONGTEXT NOT NULL,                -- JSON: [[lng,lat],...] GCJ-02 外墙多边形
  poi_lng DECIMAL(10,6) NOT NULL DEFAULT 0,   -- 高德已标注 POI 定位点（建筑名与导航落点）
  poi_lat DECIMAL(10,6) NOT NULL DEFAULT 0,
  poi_name VARCHAR(120) NOT NULL DEFAULT '',  -- POI 原始名称，未填写建筑名时自动带出
  status VARCHAR(20) NOT NULL DEFAULT 'DRAFT',
  sort INT NOT NULL DEFAULT 0,
  KEY map_building_venue(venue_id, sort),
  FOREIGN KEY(venue_id) REFERENCES map_venues(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS map_floors (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  building_id BIGINT NOT NULL,
  name VARCHAR(30) NOT NULL,                  -- 如「3F」
  level INT NOT NULL DEFAULT 0,               -- 越大越高，3D 叠放与排序用
  width_meters DECIMAL(10,2) NOT NULL,        -- 楼层物理宽（米）
  depth_meters DECIMAL(10,2) NOT NULL,        -- 楼层物理深（米）
  height_meters DECIMAL(6,2) NOT NULL DEFAULT 4.00,
  image LONGBLOB NULL,                        -- 可选底图：PNG/JPEG 原始字节，无图为 NULL
  image_type VARCHAR(30) NOT NULL DEFAULT '', -- 底图 MIME（image/png、image/jpeg），随 image 一起写
  status VARCHAR(20) NOT NULL DEFAULT 'DRAFT',
  created DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,  -- 换图即变，作 imageUrl 的缓存版本号
  KEY map_floor_building(building_id, level),
  FOREIGN KEY(building_id) REFERENCES map_buildings(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS map_shapes (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  floor_id BIGINT NOT NULL,
  kind VARCHAR(20) NOT NULL,                  -- WALL/ROOM/BOOTH/DOOR/STAIR/ELEVATOR/ESCALATOR/RESTROOM/ENTRANCE/SERVICE/OTHER
  name VARCHAR(80) NOT NULL DEFAULT '',
  geometry LONGTEXT NOT NULL,                 -- JSON: 见 §5.2 的几何原语
  availability VARCHAR(20) NOT NULL DEFAULT 'AVAILABLE',  -- 仅 BOOTH 有意义：AVAILABLE/MAINTENANCE
  note VARCHAR(500) NOT NULL DEFAULT '',
  sort INT NOT NULL DEFAULT 0,
  KEY map_shape_floor(floor_id, kind),
  FOREIGN KEY(floor_id) REFERENCES map_floors(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS map_occupancies (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  shape_id BIGINT NOT NULL,
  meeting_id BIGINT NOT NULL,                 -- exhibit_meetings.id，重复审核按此精确重建
  event_id BIGINT NULL,                       -- 审核通过后回填，供会议侧查询
  starts DATETIME NOT NULL,                   -- 小时粒度，整点
  ends DATETIME NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'EFFECTIVE',  -- EFFECTIVE/CANCELLED（无 PENDING，见 §5.3）
  created DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY map_occupancy_shape(shape_id, starts, ends),
  KEY map_occupancy_meeting(meeting_id),
  KEY map_occupancy_event(event_id),
  FOREIGN KEY(shape_id) REFERENCES map_shapes(id) ON DELETE CASCADE
);
```

加列（`Upgrade.java`）：

```java
column("talks", "map_shape_id", "BIGINT NULL");   // 议程绑定房间/展位，纯加列不建外键
```

设计取舍：

- **`map_occupancies.meeting_id` 不建外键**：`exhibit_meetings` 的行可能被清理，但占用记录是「谁在什么时候用过这个展位」的历史，不该随之消失；`status='CANCELLED'` 才是取消语义，不是删行。
- **`meeting_id` 与 `event_id` 必须并存**：前者用于「重复审核按 meeting 精确重建」，后者用于「会议侧按活动查展位」；只留其一都会让另一侧退化成全表扫描 + 字符串匹配。
- **`geometry` 用 `LONGTEXT` 存 JSON，不拆列**：形状种类多、点数不定，拆列会产生 `point_1_x` 这类不可扩展结构。服务端写接口校验时解析一次，读接口直接透传，前端不二次解析。
- **`map_floors.image` 是可选展示背景，不是几何，走二进制不走 base64**：`LONGBLOB` 存原始 PNG/JPEG 字节 + `image_type` 存 MIME，与 `replays.data`/`replays.type` 同构（项目已验证的媒体范式）。校验复用 `Store.image()` 的 `ImageIO` 内核（PNG/JPEG、宽高 ≤1600、可解码），入口改为原始字节（新增 `Store.imageBytes(byte[])` 共用内核）。它不参与命中、坐标换算与 3D 挤出，无图时退化为纯网格画布，两态都合法（故 `image` 为 `NULL` 而非 `NOT NULL DEFAULT ''`）。
- `width_meters`/`depth_meters` **必填**：没有物理尺寸就无法把百分比换算成米，也无法画比例尺、派生 3D。建楼层时必须填（编辑器按建筑轮廓估算默认值，兜底 100×100 米），**上传底图后须校准**（§5.4）。
- `availability` 只对 `BOOTH` 有意义，其他 `kind` 一律 `AVAILABLE`；后端只在 `kind='BOOTH'` 时接受 `MAINTENANCE`，避免「一个房间被标成维修中」这种无意义状态。

### 5.2 几何原语与图元类型

**基础原语只有三种**：

| 原语 | 结构 | 用于 |
|---|---|---|
| `polygon` | `{ "type":"polygon", "points":[[x,y],...] }` | 房间（矩形用 4 点退化）、展位（矩形/多边形）、建筑楼层外轮廓 |
| `segment` | `{ "type":"segment", "points":[[x1,y1],[x2,y2]] }` | 墙体（单段墙）、门洞（沿墙一段） |
| `point` | `{ "type":"point", "points":[[x,y]] }` | 点位型图元（楼梯/电梯/洗手间的锚点，渲染为固定图标） |

坐标一律**百分比**（0-100，x 与 y 各自独立轴，不是等比）；百分比 × `width_meters/depth_meters` = 米，是唯一换算入口。

**图元类型（`kind`）白名单**，共 11 种，每种绑定固定的原语与渲染方式：

| kind | 中文 | 原语 | 渲染 | 可被选中占用 | 可绑议程 |
|---|---|---|---|---|---|
| `WALL` | 墙体 | `segment` | 粗线（米制线宽，缩放不变粗） | 否 | 否 |
| `ROOM` | 房间/会议室 | `polygon` | 填充多边形 + 名称 | 否 | 是 |
| `BOOTH` | 展位 | `polygon` | 填充多边形 + 名称 + 占用着色 | **是** | 否 |
| `DOOR` | 门洞 | `segment` | 墙体上的短弧/缺口标记 | 否 | 否 |
| `STAIR` | 楼梯 | `point` | 内置楼梯图标 | 否 | 否 |
| `ELEVATOR` | 电梯 | `point` | 内置电梯图标 | 否 | 否 |
| `ESCALATOR` | 扶梯 | `point` | 内置扶梯图标 | 否 | 否 |
| `RESTROOM` | 洗手间 | `point` | 内置洗手间图标 | 否 | 否 |
| `ENTRANCE` | 入口 | `point` | 内置入口图标 | 否 | 否 |
| `SERVICE` | 服务台/签到台 | `point` | 内置服务台图标 | 否 | 否 |
| `OTHER` | 其他设施 | `point` | 通用图标 + 名称 | 否 | 否 |

**图标一律内置、不让主办方手画**：`point` 型图元只存锚点坐标，图标由前端按 `kind` 从 `unplugin-icons` 的 `i-mdi-*` 取（项目既有图标方案，禁止手写内联 SVG）。图标风格因此统一，主办方也不需要画图能力。

**文字一律是数据，不进图形**：楼层名、房间名、展位名、设施名全部来自 `map_floors.name` / `map_shapes.name`，渲染为独立 DOM 文字层；缩放时文字由 CSS 反向缩放保持字号，与图形清晰度解耦（§5.5）。

### 5.3 占用与时段

**占用是「展位 × 会议 × 时段」的三元关系**，不是展位的属性。

时段规则：

- **小时粒度**：`starts`/`ends` 必须落在整点，后端写接口校验 `getMinute()==0 && getSecond()==0`，且 `ends > starts`。
- **半开区间 `[starts, ends)`**：09:00-12:00 与 12:00-15:00 不冲突，比闭区间更符合时段语义，也避免边界重复计算。
- 冲突判定：`start < other.end AND end > other.start`，且两条记录均 `status='EFFECTIVE'`（`CANCELLED` 不参与）。
- 同一会议占多个时段是多条记录而非一条宽区间，这样部分取消更精确。

状态流转（**只有两个状态，没有 `PENDING`**）：

| 状态 | 何时 | 含义 |
|---|---|---|
| `EFFECTIVE` | 会议审核**通过**时按 payload 的 `booths` 插入 | 已生效，**锁定几何**，参与冲突提示与占用着色 |
| `CANCELLED` | 会议被驳回/撤回/删除，或 ADMIN 显式解除 | 已取消，不锁几何、不参与冲突 |

**为什么不设 `PENDING`**：展商提交审核时根本不写 `map_occupancies`（§5.6），提交期没有记录，`PENDING` 这一态永远不会被写入，只会让后续维护者误以为「有申请中的占用可以查」。`schema.sql` 默认值因此是 `'EFFECTIVE'`——只有审核通过才插行，插入即生效。附带好处是**申请期不锁几何**，两个展商可以先后申请同一展位，谁都不被卡死，这正是软提示的前提。

**软提示的实现**：

- 展商选展位时，前端用 `GET /api/map/occupancies?shapeIds=&from=&to=` 查该展位在所选时段内的已有 `EFFECTIVE` 占用，提示「该时段已有 X 会议占用，仍可提交，由主办方裁决」。
- **前端不阻止提交，后端 `validate` 也不因冲突拒绝**——冲突只在前端提示、在管理员审核页高亮。
- 管理员审核时看到冲突列表，自行决定通过或驳回，这是唯一的裁决点。

**为什么不做硬互斥**：硬互斥要求「申请即锁定」，锁定又要求「超时自动释放」（否则废弃申请永久占住展位），释放还要定时任务与通知——为一个展位冲突引入整套锁管理，成本远高于「管理员人工裁决」，而后者在本项目的会议审核链路里天然存在。

### 5.4 ADMIN 馆内编辑器（建图工具）

编辑器是批次 2 的工作量主体，组件实现为 `components/indoor-editor`，由**独立路由页** `pages/admin/venue-editor`（`/admin/venues/:id/map`）承载。场馆库列表页只提供「馆内地图」入口按钮做路由跳转，不在列表下方内嵌编辑器——编辑器持有绘制会话、历史栈与选中态，属「一页一职责」的独立资源页；把它塞进列表页会让筛选、翻页、删除等列表操作与编辑会话互相误伤。

版面三段：**工具条**（绘制工具：选择/墙体/矩形房间/多边形房间/展位/门/点位 → 网格吸附/显示网格 → 撤销/重做/完成绘制 → 缩小/放大/适配/预览 → 底图：上传或替换/显示或隐藏/清除）、**画布**（`viewBox` = 楼层米制尺寸，可选底图垫底 + 1 米网格 + 比例尺 + 吸附）、**右侧属性面板**（`name`/`kind`/`availability`/`note`/删除）。工具条按功能分四组，组间竖线分隔；纯图标按钮用 `.iconButton`（28×28 正方形），带文字的按钮用 `.textButton`（图标 + 文字，直接外显「预览」「上传底图/替换底图」），文字按钮不再挂重复按钮文字的 `title`，`title` 只用于承载禁用原因与图标释义。

**撤销与清空只作用于当前编辑会话**，不持久化撤销栈、不提供跨会话回滚（见 §7）。

**并发用乐观锁**：写接口带上次读到的 `updated` 时间戳，与库中当前值不一致则拒绝并提示「该楼层已被他人修改，请刷新」。场馆几何是低频单人操作，不做锁表、不做协同编辑（§7）。

**保存粒度**：编辑器按图元即时保存（每个操作一次 `POST/PUT /api/map/shapes`），不做整页批量提交。理由：画 200 个图元时整页提交一旦失败全丢；即时保存天然增量，失败只影响单个图元。

**编辑操作清单**（本节只列**要做**的七个工具，不做的事统一见 §7）：

| 工具 | 操作 | 产出 |
|---|---|---|
| 墙体 | 按住拖出一段，或连续点击接龙；双击 / 回车 / 右键 / 「完成绘制」结束 | `WALL` + `segment` 序列（每段一条） |
| 矩形房间 | 拖拽出矩形 | `ROOM` + `polygon`（4 点） |
| 多边形房间 | 连续点击落点，双击闭合 | `ROOM` + `polygon` |
| 展位 | 拖拽出矩形，或在已有房间内框选 | `BOOTH` + `polygon` |
| 门 | 在墙体附近点击，吸附到最近墙段并截取一段 | `DOOR` + `segment` |
| 点位 | 点击落点 + 选 `kind` | 七种点位型 `kind` + `point` |
| 选择 | 点中图元 → 右侧改属性；拖拽整体平移；拖拽角点改尺寸 | 更新几何 |

**楼层底图**（`map_floors.image` 的落地，ADMIN 最省力的建图方式）：

- 入口：楼层条右侧「底图：[上传|替换|清除|显示]」。**上传走独立二进制接口** `POST /api/map/floors/{id}/image`（`multipart/form-data`，字段名 `file`），不是 `PUT /api/map/floors/{id}` 的 JSON 字段——图片不进 JSON 体，这是硬约束。
- 后端按 `ReplayApi.upload` 同一套流程：`@RequestParam MultipartFile file` → 校验后缀与大小（PNG/JPEG，≤5MB）→ `file.getBytes()` → 复用 `ImageIO` 校验宽高 ≤1600 且可解码 → `UPDATE map_floors SET image=?, image_type=? WHERE id=?`。清除即 `image=NULL, image_type=''`。
- 前端用 `el-upload` 的 `:auto-upload="false"` + `on-change` 拿原始 `File`（与 `pages/exhibitor/live/index.vue` 的回放上传完全一致），组装 `FormData` 交给 `mapService`，**不做 `FileReader` 转 base64**。
- 读取走独立接口 `GET /api/map/floors/{id}/image`，返回 `ResponseEntity<ByteArrayResource>` + 图片 `Content-Type` + 长缓存，与 `ReplayApi.play` 同构。
- **JSON 里只带 `imageUrl`**（如 `/api/map/floors/12/image?v=<updated>`），浏览器 `<image href>` 与 three.js `TextureLoader` 都直接吃这个 URL。`v` 取该楼层 `updated` 时间戳，**换图即换 URL，天然破缓存**，不需要额外写缓存失效逻辑。
- **上传后必须校准尺寸**：位图像素比与米制尺寸必须匹配，否则垫图与图元错位。做法：上传后弹「这张图代表多少米宽 × 多少米深」，预填当前楼层米制尺寸，确认后按该尺寸把位图**拉伸铺满**整个 `viewBox`（不改像素、不裁切）。铺满的好处是位图与画布永远同域，图元坐标不需要额外换算；长宽比不符会轻微变形，但坐标一致性优先——图元都是 ADMIN 看着这张垫图点的，只要铺满规则固定，点出来的坐标永远对得上。提示文案写明「按所填尺寸铺满，可能轻微变形」。
- 底图只作参照，**不参与命中**：`<image>` 设 `pointer-events:none`（或直接置于几何层之下），点击永远落在 SVG 几何或画布本身。「显示」开关允许临时隐藏底图（对照纯几何是否画歪），只影响可见性，不改数据。

**卫星底图参照（仅建筑轮廓阶段）**：

- 画布右上角「参照底图」开关，开启后在画布**下方**叠一层只读 `AMap.Map`（`layers` 用 `AMap.TileLayer.Satellite` 或默认矢量），容器 `pointer-events:none` 不拦截绘制。复用 `amap-view` 的 `use-amap` loader 单例，但**不复用** `picker`/`viewer`——它们没有「底图」语义，硬塞进 `amap-view` 会让该组件同时承担「选点」「只读查看」「描点底图」三种职责。
- 只在**建筑轮廓绘制阶段**有意义（`map_buildings.footprint` 是经纬度）。楼层内部编辑用「米制画布 + 楼层底图 + 网格」：室内墙体在卫星图上根本看不见，卫星图在这里帮不上忙。
- 建筑轮廓绘制时画布坐标系临时切到「经纬度平面」（等距圆柱投影，够用），描完点存 GCJ-02 数组，再切回楼层米制画布。

**楼层物理尺寸的确定方式**（必须先于画墙）：

1. 建筑已有轮廓时，新建楼层弹窗默认开启「沿用建筑轮廓」开关，面宽/进深输入整体隐藏，改由轮廓外接矩形换算（经纬度跨度 → 米，用 `111320 * cos(lat)` 与 `110574` 近似），并在提示里给出换算结果；保存成功后**自动沿轮廓顶点生成一圈外墙图元**（顶点先剔首尾重复点与共线点，尺寸取整差值居中分摊，坐标向内 `inset` 收边距避开描边裁切），可撤销。
2. 建筑无轮廓、或 ADMIN 主动关掉该开关时，退回手填 `width_meters` / `depth_meters`（默认 100×100）。
3. 尺寸定了才能画墙——改尺寸会让已有百分比坐标全部错位，因此**已存在图元的楼层禁止改尺寸**（提示「请先清空图元或新建楼层」），编辑态不提供「沿用建筑轮廓」开关。

**画布参照层（禁止白板）**：

任何地图/画布类编辑组件都必须把**同级的其他对象**以弱化样式（低透明度、灰化、不可交互）一并渲染作为空间参照，禁止只画「当前正在编辑的那一个对象」：

- `footprint-picker`（新建/编辑建筑）：除当前轮廓外，同时弱化渲染同场馆其他建筑的轮廓与楼名（橙色描边 + 楼名标签），并与当前轮廓一起参与 `setFitView` 取景，便于判断边界是否重叠、位置是否错位。
- `indoor-editor`（楼层编辑）：把当前建筑 `footprint` 换算进楼层米制坐标，作为**楼体边界参照线**渲染在几何层之下（紫色虚线、`pointer-events:none`、不抢图元视觉权重），让用户知道房间画到哪儿就出楼了。换算规则：轮廓装得下则按真实米制居中，装不下（旧楼层手填尺寸小于建筑轮廓）则等比缩放进画布内并留边距——**参照图形溢出容器时必须缩放而非裁剪**，被裁掉的参照线等价于没画。描边宽度统一跟随 `--grid-hairline`（`1 / 缩放系数`），保证缩放时线宽恒为屏幕像素、不随米制放大成粗块。
- `amap-view` 的 `viewer`（B/C 端场馆地图）：同时渲染「点（POI 定位点）、轮廓（手描多边形）、名字（建筑名标签）」三者——有 POI 时只画落点气泡（气泡自带楼名、锚点即导航终点），无 POI 才在轮廓重心挂楼名标签，**不要两支都画**（同名标签必然重叠）；首屏取景必须等轮廓数据到达后再 `setFitView`，异步晚到的轮廓否则永远进不了视野。

### 5.5 只读渲染（`indoor-map`）

**渲染分层**（底图 + 几何 + 交互三层 SVG，文字与图标两层 DOM，顺序固定）：

```
<div class="viewport" style="transform: translate3d(x,y,0) scale(k)">
  <svg viewBox="0 0 W H">  ← 第 0 层（可选）：底图位图 <image> 铺满 viewBox
  <svg viewBox="0 0 W H">  ← 第 1 层：几何（墙体/房间/展位/门）
  <svg viewBox="0 0 W H">  ← 第 2 层：交互（热区、高亮、选中描边）
  <div class="labels">     ← 第 3 层：DOM 文字（反向缩放）
  <div class="pins">       ← 第 4 层：DOM 图标（反向缩放）
</div>
```

底图与几何**必须同处一个 `viewport` 变换容器内**：若底图单独放外层用 CSS `background-image` 铺，滚动缩放时会与几何错位。放在同一个 SVG `viewBox` 里（`<image x=0 y=0 width=W height=H preserveAspectRatio="none" href="{imageUrl}">`），两者共用同一套坐标与变换，永远对齐——`preserveAspectRatio="none"` 正是 §5.4「按所填尺寸铺满」的渲染实现。`href` 直接用楼层的 `imageUrl`，浏览器自行请求并缓存图片，前端不需要先取字节再转 data URL。底图层 `pointer-events:none`。

`W`/`H` 取 `width_meters`/`depth_meters`（米），因此 `viewBox` 里 1 单位 = 1 米，线宽、半径、间距全部按米写，缩放时 SVG 自动等比——**墙体不会因为放大而变粗**。

**为什么分两层 SVG**：几何层静态（数据变了才重绘），交互层频繁改（hover 高亮、选中描边）。合成一层会导致每次 hover 都重绘整层 `path`，200 个展位时明显掉帧。

**为什么文字和图标用 DOM**：SVG `text` 会跟 `scale` 一起放大，缩到 0.3 倍时糊成一团。DOM 层用 `transform: scale(1/k)` 反向抵消，字号恒定 12-14px，任何缩放级别都清晰。

**点选即置顶（持久化）**：图元被点选后要在同级里永久变成最上层，行为等价于「刚新建的图元」，**取消选中后也不能退回原位**。因此顺序不是渲染时的临时提序，而是落库的 `map_shapes.sort`：

- 渲染顺序 = `ORDER BY sort, id`，同一层内 `sort` 大的后画、压在上面。
- 新建图元时 `sort = 该楼层 MAX(sort)+1`，天然落在最上层。
- 点选图元时调用 `PUT /map/shapes/{id}/top`，把它的 `sort` 改成同层最大值 +1；编辑器在 `selectShape` 里触发（画布按下、右键、菜单「编辑」三条入口统一走它）。
- `layers/geometry.vue` 的 `raiseSelected(items)` 只在「选中期间」做一次同组提序，作为回包未到时的视觉兜底；真正的层级由 `sort` 决定。**只在同组内提序**：多边形与线段分属两个 `v-for`，跨组提序无意义；跨层顺序仍由分层固定，选中项不得越过交互层/文字层/图标层。

**为什么不用渲染层临时提序**：临时提序只在 `selectedId` 非零时生效，一点空白取消选中就退回原始位置、重新被压在下面，用户看到的是「置顶没生效」。层级是持久属性，必须持久化，与「新建即最上层」共用同一套 `sort` 语义。

**`use-map-pan-zoom`**（自研，无依赖）：

- 状态 `{ x, y, k }`，`k ∈ [0.2, 8]`。
- 滚轮缩放以**光标位置为锚点**，不是画布中心——以中心为锚点会让用户想放大的地方跑出视野。
- 拖拽平移用 `PointerEvent`（触摸屏可拖），双指缩放按两指距离比算 `k`、按中点算锚点。
- `fitToScreen`：初始 `k = min(容器宽 / W, 容器高 / H) * 0.95` 并居中，**必须在尺寸变化时重算**（§3.6）。
- 不做惯性滑动：室内地图面积小，惯性只带来「停不准」的负面体验。

**只读模式的功能**：

| 功能 | 说明 |
|---|---|
| 楼层切换 | 楼层条，仅列 `PUBLISHED` 楼层 |
| 图元点击 | 房间/展位/设施 → 信息卡（名称、`kind`、备注、占用状态） |
| 定位高亮 | 传入 `focusShapeId` 时自动居中放大并加呼吸描边 |
| 占用着色 | 展位按 `EFFECTIVE` 占用着色（占用=暖色、空闲=中性、维修=灰斜纹）；**只有传入时间窗才着色**，不传则全部中性 |
| 搜索 | 按名称过滤图元并列出结果，点选即定位 |
| 比例尺 | 左下角，按当前 `k` 显示「20 米」等动态刻度 |
| 底图显示 | 有 `imageUrl` 时垫最底层（第 0 层）；无图则纯网格背景，两态都不报错 |

**`focusShapeId` 的来源**：参会者从议程卡片点「地图导航」时，`talks.map_shape_id` 即目标图元；为空则只打开楼层不定位（不报错，议程不一定绑定了具体房间）。

### 5.6 展商选择与审核衔接

这是「展商只能选、不能建」的落地点。选择流程在展商建会表单的「会议地点」步骤内，与场馆选择同一步：

1. 选场馆（批次 1 已有）→ 若该场馆有 `PUBLISHED` 建筑，出现建筑下拉。
2. 选建筑 → 出现楼层下拉（仅 `PUBLISHED`）。
3. 选楼层 → 打开 `indoor-map` 只读模式，进入「选展位」子模式：`BOOTH` 可点，`MAINTENANCE` 置灰不可选，已被 `EFFECTIVE` 占用的**可点但标红**并展示冲突会议名；可多选。
4. 为每个选中的展位设时段（整点）：开始/结束两个 `datetime-local`，限制到整点。
5. 提交 → 随 payload 的 `booths` 数组提交。

payload 结构（`exhibit_meetings.payload` 内的新字段）：

```json
{
  "venueId": 3,
  "buildingId": 7,
  "floorId": 12,
  "booths": [
    { "shapeId": 88, "starts": "2027-03-01T09:00", "ends": "2027-03-01T12:00" },
    { "shapeId": 89, "starts": "2027-03-01T09:00", "ends": "2027-03-01T12:00" }
  ],
  "talks": [ { "id": 0, "title": "...", "room": "...", "mapShapeId": 41, "...": "..." } ]
}
```

- `buildingId`/`floorId` 是**冗余便利字段**（可由 `shapeId` 反查），存它是为了让「未选展位但选了楼层」的场景也能记住位置。
- `talks[].mapShapeId`：议程绑定到 `ROOM` 图元（会议室），展商在自己的议程列表里选「在哪个会议室」。

**后端校验**（`ExhibitApi.validate` 追加）：

```java
// 展位必须存在、kind=BOOTH、非维修中、属于所选楼层
// 用 count 而非 store.one：store.one 查不到抛 404「记录不存在」，
// 那是对「读一个不存在的资源」的语义，这里是表单校验失败，必须给出可读原因
// floorId 是冗余便利字段，缺省合法（optNum 空串返回 0），非空时才比对楼层
var floorId = optNum(d, "floorId");
for (var b : rows(d, "booths")) {
  var id = num(b, "shapeId");
  Api.check(store.count("SELECT COUNT(*) FROM map_shapes WHERE id=? AND kind='BOOTH'", id) > 0,
    "所选展位不存在或不是展位");
  Api.check(store.count("SELECT COUNT(*) FROM map_shapes WHERE id=? AND availability='MAINTENANCE'", id) == 0,
    "该展位正在维修，暂不可选");
  if (floorId > 0) {
    Api.check(store.count("SELECT COUNT(*) FROM map_shapes WHERE id=? AND floor_id=?", id, floorId) > 0,
      "展位不属于所选楼层");
  }
  var starts = date(b, "starts");
  var ends = date(b, "ends");
  Api.check(starts.getMinute() == 0 && starts.getSecond() == 0, "时段须为整点");
  Api.check(ends.isAfter(starts), "结束时间须晚于开始时间");
  Api.check(ends.isAfter(LocalDateTime.now()), "时段已过");
}
// 楼层/建筑/场馆必须 PUBLISHED（父级链路逐级校验）
```

**只校验合法性，不校验冲突**（软提示）：冲突查询另开只读端点，前端用它渲染提示：

```
GET /api/map/occupancies?shapeIds=88,89&from=...&to=...
→ [ { shapeId, meetingTitle, starts, ends, status } ]
```

**落库时机**：

- 展商提交（`POST /exhibitor/meetings`）时**不写 `map_occupancies`**，只存 payload。原因：此时会议还没过审，写进去就必须额外管理「未过审占用」的清理；而 payload 本来整条覆盖，天然没有残留问题。
- 管理员**通过**（`reviewMeeting`）时按 payload 的 `booths` **重建**占用——先 `UPDATE map_occupancies SET status='CANCELLED' WHERE meeting_id=?`（该会议此前通过过又被打回，旧占用要先释放），再按新数组插入 `status='EFFECTIVE'`。用「按 `meeting_id` 全量重建」而非「增量 diff」，是因为展商可能增删改任意一项，diff 逻辑复杂且易漏。
- 管理员**驳回**：`UPDATE map_occupancies SET status='CANCELLED' WHERE meeting_id=?`，驳回后会议可改 payload 重新提交。

**不做物理删除**：占用记录一律 `CANCELLED` 而非 `DELETE`——它是「谁在什么时候用过这个展位」的历史，删掉就查不到上次是谁用的；历史记录不参与冲突判定（§5.3 的 `status='EFFECTIVE'` 条件已排除）。

**审核页要展示的冲突信息**：`reviewList` 每条记录补充 `booths` 摘要（展位名 + 时段 + 是否冲突），让管理员一眼看出「这两个会议抢了同一个展位」。

### 5.7 接口

| 接口 | 方法 | 权限 | 用途 |
|---|---|---|---|
| `/api/map/venues/{id}/buildings` | GET | `auth.active`（非 ADMIN 只见 `PUBLISHED`） | 建筑列表 |
| `/api/map/buildings` | POST/PUT | `auth.admin` | 建/改建筑（含 `footprint` 描点结果） |
| `/api/map/buildings/{id}` | DELETE | `auth.admin` | 删建筑（受 §3.5 约束） |
| `/api/map/buildings/{id}/status` | PUT | `auth.admin` | 发布/停用 |
| `/api/map/buildings/{id}/floors` | GET | `auth.active`（非 ADMIN 只见 `PUBLISHED`） | 楼层列表 |
| `/api/map/floors` | POST/PUT | `auth.admin` | 建/改楼层（含物理尺寸，**不含底图**） |
| `/api/map/floors/{id}` | DELETE | `auth.admin` | 删楼层（受 §3.5 约束） |
| `/api/map/floors/{id}/status` | PUT | `auth.admin` | 发布/停用 |
| `/api/map/floors/{id}/image` | POST | `auth.admin` | **上传/替换底图**（`multipart/form-data`，字段 `file`；PNG/JPEG ≤5MB，宽高 ≤1600） |
| `/api/map/floors/{id}/image` | DELETE | `auth.admin` | **清除底图**（`image=NULL`） |
| `/api/map/floors/{id}/image` | GET | `auth.active` | **读取底图**（`ByteArrayResource` + 图片 `Content-Type`，长缓存） |
| `/api/map/floors/{id}/shapes` | GET | `auth.active`（非 ADMIN 只见 `PUBLISHED` 楼层下的图元） | 整层图元 + 该层 `imageUrl`（不含图片字节） |
| `/api/map/shapes` | POST/PUT | `auth.admin` | 建/改图元（即时保存） |
| `/api/map/shapes/{id}` | DELETE | `auth.admin` | 删图元（受 §3.5 约束） |
| `/api/map/shapes/{id}/availability` | PUT | `auth.admin` | 改 `AVAILABLE`/`MAINTENANCE` |
| `/api/map/shapes/{id}/top` | PUT | `auth.admin` | 图元置顶：`sort` 改成同层最大值 +1，取消选中后仍留在最上层 |
| `/api/map/occupancies?shapeIds=&from=&to=` | GET | `auth.active` | 查时段占用（只读，供软提示与着色） |
| `/api/map/occupancies/{id}/cancel` | POST | `auth.admin` | 解除占用（`EFFECTIVE`→`CANCELLED`） |

**读接口按角色裁剪 `PUBLISHED` 是服务端职责，不是前端过滤**：`GET .../shapes` 对非 ADMIN 加 `AND f.status='PUBLISHED'`（`JOIN map_floors`），否则展商拿到 `DRAFT` 楼层图元就是绕过发布流程。

**裁剪边界只到「被请求对象自身状态」**：`PUBLISHED` 判定针对被请求的楼层/建筑/图元本身，**不要额外要求父级必须是 `PUBLISHED`**，否则场馆一旦 `DISABLED`，其下已发布楼层的地图会连带打不开，与 §3.4「停用只挡新选」冲突。父级 `DISABLED` 的拦截点只有一个——**新选入口**（展商选场馆/建筑/楼层的下拉与 `POST` 校验），不是读接口。

**图元读接口一次返回整层**（`shapes` 与 `imageUrl` 一起），不按图元分页：一层图元量 100-500，一次传完（几十 KB）远优于分页的多次往返与渲染抖动。**底图字节不进这个响应**——只有 `imageUrl` 字符串（几百字节），图片由浏览器按 URL 单独请求并由 HTTP 缓存承接。这正是二进制链路的直接收益：整层响应体积与「有没有底图」无关。

**写接口的几何校验**（`MapApi` 内统一）：

- `polygon` 至少 3 点且不重复首点；`segment` 恰好 2 点；`point` 恰好 1 点。
- 坐标 `x`/`y ∈ [0,100]`，超出直接拒绝（防拖到画布外导致渲染溢出）。
- `kind` 必须在白名单内，且 `geometry.type` 与 `kind` 匹配（§5.2 表格）。
- `kind` 非 `BOOTH` 时 `availability` 强制 `AVAILABLE`。

### 5.8 前端落点

```
apps/pc/src/components/indoor-map/
├── index.vue            # 只读地图：楼层切换 + 五层渲染（底图/几何/交互/文字/图标）+ 信息卡
├── selected-card.vue    # 选中信息卡（2D 与 3D 共用一份，不写第二套）
├── use-map-pan-zoom.ts  # 平移缩放（锚点缩放、pointer 拖拽、双指、fitToScreen）
├── use-floor-data.ts    # 整层数据拉取与缓存（TanStack Query）
├── geometry.ts          # 百分比→米换算、path 生成、中心点、RenderShape
├── constants.ts         # KIND_LABEL / KIND_GEOMETRY / BOOTH_LABEL
├── icons.ts             # 点位图标（静态 import，不可用动态类名）
├── layers/
│   ├── backdrop.vue     # 第 0 层：底图 <image href=imageUrl>（无图时不渲染）
│   ├── geometry.vue     # 第 1 层：墙体/房间/展位/门
│   ├── interaction.vue  # 第 2 层：热区 + hover/选中/呼吸描边
│   ├── labels.vue       # 第 3 层：DOM 文字（反向缩放）
│   └── pins.vue         # 第 4 层：DOM 图标（反向缩放，i-mdi-*）
└── index.module.scss

apps/pc/src/components/indoor-editor/     # ADMIN 馆内编辑器
├── index.vue            # 画布 + 工具条 + 属性面板 + 楼层条
├── use-draw.ts          # 绘制状态机：idle → drawing → done
├── use-snap.ts          # 吸附（1 米网格 + 门吸附最近墙段）
├── geometry.ts          # 米↔百分比换算、命中测试、面积、kind 默认名
├── footprint-picker/    # 新建建筑用：卫星底图描轮廓 + POI 搜索定位（轮廓与定位点互补）
├── tools/               # 每种绘制工具一个策略（wall/room-rect/room-polygon/booth/door/pin），选择工具为默认态
└── index.module.scss

apps/pc/src/pages/admin/venues/            # 批次 1 建，批次 2 起只留「馆内地图」入口按钮（路由跳转 venue-editor）
apps/pc/src/pages/admin/venue-editor/      # 批次 2：独立路由页 /admin/venues/:id/map，承载 indoor-editor
apps/pc/src/pages/exhibitor/editor/        # 「会议地点」步骤追加 建筑/楼层/展位/时段 选择
apps/pc/src/pages/event-detail/            # 「地图导航」tab 内由 map-navigator 承载 indoor-map-panel（focusShapeId=talk.map_shape_id）
apps/pc/src/pages/exhibitor/detail/        # 同上，与参会者端共用同一份 map-navigator
```

**packages/api 三件套**：

```
packages/api/src/types/map/api.ts        # MapVenue/MapBuilding/MapFloor/MapShape/MapOccupancy/ShapeContext/GeoTip/GeoConfig…
packages/api/src/services/map/index.ts   # mapService：场馆/建筑/楼层/图元/占用的增删改查 + uploadFloorImage/clearFloorImage（FormData，同 live 回放上传）+ geo 代理（GeoConfig/GeoTips/Geocode/Regeo）
packages/api/src/query-key/map.ts        # MAP_QUERY_KEY：VENUES/VENUE/BUILDINGS/FLOORS/SHAPES/OCCUPANCIES/GEO_CONFIG/GEO_TIPS
```

`MAP_QUERY_KEY.SHAPES` 按楼层做 key 后缀：`[MAP_QUERY_KEY.SHAPES, floorId]`。切楼层是高频操作，按楼层分别缓存可避免每次切回都重新请求。

**写操作后的缓存失效**：编辑器每个图元保存后 `invalidateQueries([MAP_QUERY_KEY.SHAPES, floorId])`。不做本地乐观更新——几何是精确数据，乐观更新失败会留下错误图形，而重新拉整层只需一次几十 KB 的请求。

**展商选择器的交互细节**：

- 展位多选时，已选展位有明显选中描边 + 序号徽标（1、2、3…），与右侧列表序号对应。
- 每个已选展位一个时段行，默认继承会议起止时间并向下取整到整点（会议 09:30-16:20 → 默认 09:00-16:00）。
- 冲突提示用 `el-alert`（`type=warning`）列出「09:00-12:00 已有 XX 会议占用」，**不阻止提交**。

### 5.9 验收

- ADMIN 能建建筑（卫星底图描点得到 `footprint`）→ 建 3 层楼 → 上传底图并校准尺寸 → 画墙体/房间/展位/门/点位 → 逐层发布。
- 楼层底图：上传后按所填米制尺寸铺满画布，缩放平移时与图元始终对齐；隐藏底图后几何仍完整可读；清空后退化为纯网格，不报错。
- 底图走独立接口：`POST .../image` 收 `MultipartFile`，`GET` 返回正确 `Content-Type` 的图片字节；楼层 JSON 里只有 `imageUrl` 不含图片数据（网络面板可见图片是独立请求且第二次进入命中缓存）；替换底图后 URL 的 `v` 变化、画布立即显示新图（不出现旧图残留）。
- 楼层尺寸在已有图元时改动被拒绝，并给出明确原因。
- 展商只能看到 `PUBLISHED` 的建筑/楼层/展位；`DRAFT` 楼层不出现在下拉，直接请求其 `shapes` 也拿不到数据。
- 展商选展位 + 设时段 → 提交审核 → 管理员审核页看到展位与时段摘要与冲突高亮 → 通过后占用变 `EFFECTIVE`。
- 被 `EFFECTIVE` 占用的展位，ADMIN 拖动/删除/改尺寸被拒绝；改名称/备注/`availability` 允许。
- 重复审核同一会议（通过 → 驳回 → 再通过）不产生重复或残留占用记录。
- 参会者从议程卡片「地图导航」能定位到 `talk.map_shape_id` 对应房间；未绑定时只打开楼层不报错。
- 深链定位的信息卡：从议程卡片跳入后，**首帧**即同时出现侧栏高亮、定位描边与选中信息卡（2D 与 3D 一致，不得出现「有描边无信息卡」）。
- 深链尺度不被异步数据误判：带目的地的 URL（议程卡片跳转或直接刷新 `map=` 分享链接）落地后，画布必须停在**馆内**尺度；建筑列表晚于首帧返回时，尺度须自动校正过来，不得永久停在会场级（§3.6）。
- 取消目的地：再点同一目的地行（或切走 tab）后，侧栏高亮、定位描边、选中信息卡**三者同时清空**；2D/3D 表现一致，且手动点选图元的选中态不受影响。
- 统一组件在两种宽度下都正常渲染：`≥900px` 侧栏并排、`<900px` 侧栏折到地图下方且列表限高；同一页内 2D/3D 与场馆/馆内切换后不出现空白画布（§3.6）。
- 文字在任何缩放级别清晰（不是位图，也不是跟着缩放的 SVG text）。

## 6. 阶段三：3D 馆内（从 2D 派生）

### 6.1 范围与依赖

**只做四件事**：楼层按 `level` 叠层、图元按 `kind` 挤出高度、底图当地板贴图、轨道视角 + 点选。

**不做**：真实材质/光照/阴影调优、碰撞与漫游、剖切/爆炸视图、动画路径、第一人称行走。

**数据全部来自 2D，不新增任何 3D 专用表或接口**：楼层列表、图元几何、底图 `imageUrl` 全由 §5.7 的既有读接口提供，3D 只是同一份数据的第二种渲染方式。这样 2D 建图完成即 3D 可用，不存在「3D 数据要单独再录一遍」。

依赖新增（需用户同意）：`three`（进 `catalog:frontend`）。**动态 import 分包**，入口 bundle 不含 three。

### 6.2 从 2D 派生

**坐标换算**（唯一入口，与 §5.2 的百分比定义对齐）：

```
米x = x / 100 * width_meters
米y = y / 100 * depth_meters
three 坐标：X = 米x - width_meters / 2, Z = 米y - depth_meters / 2, Y 轴向上
```

减半宽半深是为了让每层以自身中心为原点，叠层时只需改 `Y`，不必再算水平偏移。

**楼层叠层**：每层一个 `Group`，`position.y = Σ(其下各层总高 + 层间空气)`。叠层视图需要「分层堆叠」的语义，每层体量由**楼板厚度 + 板顶净高 + 层间空气**三段构成，三段都取整栋楼短边的固定比例（`SLAB_RATIO = 0.03`、`INNER_RATIO = 0.08`、`LAYER_GAP_RATIO = 0.36`），不按各层真实 `height_meters`——真实层高在叠层视图里没有可读的信息价值，反而会让各层厚薄不一。楼板是薄板不是混凝土大板：3% 对三十米进深不到一米，屏幕上仍清晰可辨；层间空气必须大于楼板在屏幕上的投影高度（约 `进深 * tan(仰角)`），否则上层楼板会把下层整块盖住。这三个比例是**纯渲染参数**，不进数据库、不在编辑器里多一个待填字段。

**深度冲突**：层内空间整体沿 Y 上移 0.06m、网格线再上移 0.03m，避免楼板顶面与层底地板、网格线同平面导致 Z-fighting（表现为相机移动时地板闪）。同时相机近裁面取 `视距/200`（而不是贴 0）——透视相机深度精度约 `视距² / (近裁面 * 2^24)`，近裁面过小时百米视距处精度只剩一两厘米，与上述错开量同级，抖动仍会发生。

**图元挤出**（`kind` → 形态与高度）：

| kind | 3D 形态 | 高度 |
|---|---|---|
| `WALL` | `segment` 挤出为厚度 0.2m 的盒体 | 楼层 `height_meters` |
| `ROOM` | `polygon` 挤出为**地板片，不封顶** | 0.15m |
| `BOOTH` | `polygon` 挤出为矮体块，按占用状态着色 | 1.2m |
| `DOOR` | 不挤出，仅在地板留开口标记 | — |
| `point` 类（STAIR/ELEVATOR/ESCALATOR/RESTROOM/ENTRANCE/SERVICE/OTHER） | **地图图钉**：深蓝球形钉头 + 锥形钉身（锥尖贴地）+ `CSS2DObject` 名称标签 | 1.5m（钉头直径 0.64m） |

`ROOM` 不封顶是硬要求：封顶后从上往下看是一整块屋顶，看不见室内布局，而 3D 视角默认就是俯视。

**底图当地板贴图**：`TextureLoader` 直接吃 §5.4 的 `imageUrl`（带 `v` 版本参数，换图自动换 URL），贴到该层地板的 `PlaneGeometry` 上，UV 铺满。**不识别底图内容**，其上图元仍按结构化几何渲染（§3.3）。无底图的楼层用纯色 + 网格线，两态都合法。

**文字用 `CSS2DRenderer`**（three.js 自带，`three/examples/jsm/renderers/CSS2DRenderer.js`，不是新依赖）：楼层名、图元名渲染为 DOM 标签，随相机移动但字号恒定，与 §5.5 的 2D DOM 文字层同一思路——3D 里用 `Sprite` 贴文字会随距离糊掉。

**楼层名标签的锚点**：标签挂在各层 `Group` 下，`y` 取该层板顶高度，**水平位置每帧重算**——取屏幕右方向的水平分量（`cross(视线, up)`），再按楼板矩形在该方向上的支撑半径（`|rx|*半宽 + |rz|*半深`）把标签推到轮廓之外。三条硬约束：①不能用固定世界坐标，相机一绕方位固定点就滑进楼体里侧；②各层必须共用同一个水平半径（取所有层支撑半径的最大值），否则尺寸小的楼层标签会缩进别层轮廓投影里、且投影到屏幕不在同一条竖直线上；③每层标签的 `y` 必须是自己那层的板顶，不能所有层共用一个楼顶锚点靠 CSS 像素错行。

**拾取**：`Raycaster` 命中挤出体，`userData.shapeId` 即图元 id；**只对 `ROOM`/`BOOTH` 开拾取**，墙体不拾取（点到墙只想知道「这是墙」没有意义，反而挡住后面的房间）。

### 6.3 交互

- **轨道控制用 three 自带 `OrbitControls`**（`three/examples/jsm/controls/OrbitControls.js`），不自研：3D 的旋转/缩放/阻尼边界比 2D 平移复杂得多，自带实现已覆盖且随 three 一起分包。
- 限制：`minPolarAngle=0.1`、`maxPolarAngle=1.45`（禁止钻到地板以下）、`minDistance`/`maxDistance` 按建筑尺度给、`enablePan` 开但 `screenSpacePanning=false`（平移沿地面，不沿屏幕）。
- **楼层显隐**：楼层条与 2D 共用，默认「全部叠放」；可切单层。叠放时远端楼层用简化材质（去掉描边与文字），避免标签堆叠成噪点。
- **2D/3D 切换**：容器右上角 `el-segmented`，两态共用同一 `floorId` 与 `focusShapeId`；切换时保持定位——切到 3D 后相机飞向该图元，切回 2D 后仍高亮它（§5.5 的呼吸描边）。
- 信息卡与 2D 复用同一个组件与同一份字段，不写第二套。

### 6.4 性能与分包

- `const THREE = await import("three")`：vite 自动拆成独立 chunk，2D 用户不下载 3D 代码。
- **静态几何合批**：同 `kind`、同材质的 `BufferGeometry` 用 `mergeGeometries` 合并，一层 500 图元从 500 draw call 降到十余个。
- 只给**当前可见楼层**建几何；切楼层时释放旧 `BufferGeometry`（`dispose()`），否则反复切换会累积显存。
- `renderer.setPixelRatio(Math.min(devicePixelRatio, 2))`；`resize` 用 `ResizeObserver`，与 §3.6 同源。
- 容器 `display:none` 时停 `requestAnimationFrame`（隐藏后仍在渲染是纯浪费），可见时恢复。

### 6.5 前端落点

```
apps/pc/src/components/indoor-map-3d/
├── index.vue              # 容器：2D/3D 切换、楼层条、信息卡、失败态
├── three-loader.ts        # three + OrbitControls + CSS2DRenderer + mergeGeometries 单例加载（失败可重试）
├── use-three-scene.ts     # scene/camera/renderer/controls/raf 生命周期
├── use-build-geometry.ts  # 图元 → BufferGeometry（挤出 + 合批 + dispose + Raycaster 区间反查）
├── use-floor-stack.ts     # level → Y 偏移
└── index.module.scss
```

挂载点与 2D 相同：`event-detail` 与 `exhibitor/detail` 的「地图导航」tab 内、同一份 `map-navigator` 承载，由 `el-segmented` 切换（§3.6）。

### 6.6 验收

- 默认叠放显示全部 `PUBLISHED` 楼层，层序与 `level` 一致、无穿插重叠。
- 有底图的楼层地板显示该底图贴图；无底图的楼层显示纯色网格；两态都不报错。
- 点选房间/展位弹出信息卡，内容与 2D 信息卡一致。
- 2D/3D 切换保持当前楼层与 `focusShapeId` 定位，不重置视角。
- 构建产物中 three.js 位于独立 chunk，首屏（2D 页面）不加载它。
- 容器从 `display:none` 展开后不出现空白/黑屏，且恢复渲染循环。
- 3D 不新增任何后端表与接口。

## 7. 明确不做的事

集中列出所有被排除的能力，避免开发时反复追问「要不要顺手做」：

| 不做 | 原因 |
|---|---|
| 馆内导航与路径（无 `map_paths` 表、无 A* 寻路、无转向指引、无步行距离估算） | 馆内只做定位；路径需要路网拓扑与实时约束，成本与收益不成比例（§2.1） |
| 用位图当几何（把平面图截图当可点地图） | 无法命中、无法换算米制、无法派生 3D、无法校验重叠（§3.3、§5.1） |
| 从卫星图自动识别建筑轮廓 | 高德无该能力（§4.1）；自建 CV 模型远超本期范围 |
| 自由曲线/贝塞尔、旋转倾斜、布尔运算、图层管理、撤销栈持久化 | 编辑器只服务矩形/多边形/线段这三类原语（§5.4） |
| 多用户实时协同编辑 | 场馆几何是低频单人操作，乐观锁足够（§5.4） |
| 展位硬互斥与超时自动释放 | 冲突只做软提示，由管理员审核裁决（§5.3） |
| 展位全局 `OCCUPIED`/`RESERVED` 状态 | 占用是「展位 × 会议 × 时段」的派生结果，不是展位属性（§3.4） |
| 3D 真实材质/光照/阴影、碰撞漫游、剖切、动画路径、第一人称行走 | 3D 只做「叠层 + 挤出 + 轨道 + 点选」（§6.1） |
| 3D 专用数据表与接口 | 3D 全部从 2D 派生（§6.1） |
| 「无 key 也能跑」的降级 | 未配 `app.geo.*` 属部署错误，启动即失败（§4.5） |
| 复用 `TalkApi.module()` 的 `map` 分支做开关 | 该端点前端无调用方，改它不影响任何界面（§1） |

## 8. 落地要点（后端与工程约束）

### 8.1 写接口的校验顺序

所有地图写接口统一走同一顺序，避免「先落库再发现不合法」：

1. `Auth` 鉴权（写接口一律 `admin()`）。
2. 父级链路存在性（楼层 → 建筑 → 场馆逐级 `store.count`）。
3. 几何合法性（§5.7 的点数/范围/`kind` 与 `geometry.type` 匹配）。
4. **占用锁定校验**（§3.5）：目标图元在 `[now, ∞)` 内存在 `EFFECTIVE` 占用且操作会改动几何 → 拒绝，返回占用会议名列表。改名称/备注/`availability` 不走这一步。
5. 落库。

**锁定是后端校验，不是前端置灰**：前端置灰只是体验，绕过前端直接调接口也必须被拒。删除楼层/建筑/场馆同在第 4 步拦截（其下存在未到期 `EFFECTIVE` 占用即拒绝）。

### 8.2 数据落库的既有约束（沿用项目约定）

四条容易踩的项目约定，实现时逐条对照：

1. **新表进 `schema.sql`，加列进 `Upgrade.java` 的 `column()`**，二者不可互换（`Upgrade` 无建表能力，`schema.sql` 的 `CREATE TABLE IF NOT EXISTS` 不会给老表补列）。建表顺序必须按外键依赖（§5.1）。
2. **重建式落库必须幂等**：审核通过按 `meeting_id` 全量重建占用，重复执行结果一致（§5.6）。
3. **非外键列不在级联链上**：`talks.map_shape_id` 由 `column()` 添加、无外键，删楼层时须显式置 `NULL`，否则留下悬空 id。
4. **`ExhibitApi.view(r)` 回填必须同步**：新增 `venueId`/`buildingId`/`floorId`/`booths`/`talks[].mapShapeId` 都要在回填里拼回 `payload`（§4.3）。

另外两条写法约束：表单校验用 `store.count` 不用 `store.one`（§5.6）；可选整数字段用 `optNum` 不用 `num`（§4.4）。

### 8.3 依赖与分包

| 依赖 | 归属 | 阶段 | 说明 |
|---|---|---|---|
| `@amap/amap-jsapi-loader` | `catalog:frontend` | 批次 1 | 高德官方加载器，全应用单例（§4.6） |
| `three` | `catalog:frontend` | 批次 3 | 动态 import 独立 chunk，2D 页面不加载（§6.4） |

两项都需用户同意后才安装。2D 阶段（批次 2）**不新增任何前端依赖**：SVG、PointerEvent、`useElementSize`（`@vueuse/core` 已在依赖中）足够，平移缩放自研。

### 8.4 验证节奏

- 每完成一小块（如「楼层底图上传 → 读取 → 换图破缓存」）就用 Playwright MCP 在真实页面观察，不攒到最后一次性验证。
- 前端改动只对修改文件跑 lint/typecheck，不做全量。
- 后端改动后须先停旧进程再打包（jar 被运行中进程占用会让 `repackage` 失败）。