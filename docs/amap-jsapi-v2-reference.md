# 高德地图 API 开发参考（摘录版）

> 本文是 [map-navigation.md](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/docs/map-navigation.md) 阶段一（会场级导航）的开发配套参考，内容摘录自高德开放平台官方文档，只保留本项目实际会用到的部分。
>
> - 摘录时间：2026-12-23
> - 官方文档入口：<https://lbs.amap.com/api/javascript-api-v2/summary>
> - 抄录原则：**用到的一字不删（含参数表与返回字段），用不到的只留标题和链接**（见 §16）。抄录时对原文的「亲手试一试 / 下载完整代码 / 相关示例」等站内交互入口做了删减，接口参数、字段、代码示例、注意事项均保持原样。
> - 版本：JS API **2.0**（本文所有 JS 侧写法均为 2.0，1.x 写法不再适用，例如 `AMap.Autocomplete` 在 2.0 已改名为 `AMap.AutoComplete`）。

## 目录

- [0. 本项目用到的能力清单](#0-本项目用到的能力清单)
- [1. 准备与密钥](#1-准备与密钥)
- [2. 加载 JS API](#2-加载-js-api)
- [3. 基础类型与坐标系](#3-基础类型与坐标系)
- [4. 地图对象](#4-地图对象)
- [5. 事件系统](#5-事件系统)
- [6. 点标记 Marker](#6-点标记-marker)
- [7. 信息窗体 InfoWindow](#7-信息窗体-infowindow)
- [8. 插件机制](#8-插件机制)
- [9. 地理编码与逆地理编码](#9-地理编码与逆地理编码)
- [10. 输入提示与 POI 搜索](#10-输入提示与-poi-搜索)
- [11. 定位](#11-定位)
- [12. 坐标转换](#12-坐标转换)
- [13. 路线规划](#13-路线规划)
- [14. URI API：唤起高德导航](#14-uri-api唤起高德导航)
- [15. 错误码](#15-错误码)
- [16. 未抄录的官方文档清单](#16-未抄录的官方文档清单)
- [附录 A：本项目集成检查清单](#附录-a本项目集成检查清单)

---

## 0. 本项目用到的能力清单

| 本项目功能 | 用到的官方能力 | 本文位置 |
|---|---|---|
| 会场地图只读展示（`amap-view` viewer 模式） | `AMap.Map` + `AMap.Marker` + `AMap.InfoWindow` | §4 §6 §7 |
| 展商建会选点（`amap-view` picker 模式） | 地图点击事件 + 输入提示 + 逆地理编码回填 | §5 §9 §10 |
| 会场地址搜索联想 | 后端代理 Web 服务「输入提示」 | §10.2 |
| 地址 → 经纬度（保存会场） | 后端代理 Web 服务「地理编码」/ 前端 `AMap.Geocoder` | §9 |
| 经纬度 → 地址（点选回填） | 前端 `AMap.Geocoder.getAddress()` | §9.3 |
| 以当前定位为导航起点 | `AMap.Geolocation` | §11 |
| 一键唤起高德导航 | URI API `navigation` / `marker` | §14 |
| 浏览器 GPS 坐标纠正（**知识储备，本项目实际不调用**） | `AMap.convertFrom` | §12 |
| 后端把高德错误码翻译成中文 | JS 错误码表 + Web 服务错误码表 | §15 |
| 路径规划（可选，`/api/geo/route`） | Web 服务「步行 / 驾车 / 公交路径规划」 | §13.3 |

---

## 1. 准备与密钥

### 1.1 成为开发者并创建 key

1. 登录高德开放平台控制台，如果没有开发者账号，请注册开发者。
2. 进入应用管理，创建新应用，新应用中添加 key，**服务平台选择 Web端(JS API)**。
3. 创建成功后，可获取 **key** 和 **安全密钥**。

> **提示**：安全密钥机制旨在提升用户对 key 的安全有效管理，降低明文传输被窃取的风险。**2021年12月02日后创建的 key 必须配备安全密钥一起使用**。

### 1.2 两把 key 的分工（本项目约定）

| key | 平台类型 | 存放位置 | 说明 |
|---|---|---|---|
| JS API key | Web端(JS API) | 后端 `app.geo.js-key` → 由 `/api/geo/config` 下发前端 | 必然出现在浏览器，靠域名白名单 + `securityJsCode` 防护 |
| Web 服务 key | Web服务 | 后端 `app.geo.web-key`，**永不下发** | 只由后端 `GeoApi` 调用，绝不出现在前端包或接口响应 |
| 安全密钥 | 配合 JS key | 后端 `app.geo.js-security-code` → 随 `/api/geo/config` 下发 | 属高德设计限制，出现在前端不算泄漏 |

> **注意**：JS key 与 Web 服务 key **不可混用**。用 JS key 调 Web 服务接口会返回 `USERKEY_PLAT_NOMATCH`（10009）。

### 1.3 JS API 安全密钥使用（官方原文要点）

为了增强安全性，建议将安全密钥存储在服务器端，并通过服务器端生成地图 JS API 的请求 URL。这样可以避免将密钥直接以明文的方式暴露给 Web 端代码中，减少密钥被滥用的风险，如果只是便捷开发可以使用明文方式设置。

**方式一：通过代理服务器转发（强烈建议，安全）**

以 Nginx 反向代理为例，参考以下三个 location 配置，分别对应自定义地图、Web 服务，其中自定义地图如果没有使用到相关功能也可以不设置。需要将配置中的「你的安全密钥」替换为获取到的 `securityJsCode`。如果使用了多个 key，需要在代理设置中根据 key 来映射不同的安全密钥。

```nginx
server {
  listen       80;             # nginx 端口设置，可按实际端口修改
  server_name  127.0.0.1;      # nginx server_name 对应进行配置
  # 自定义地图如果没有使用到相关功能可以不设置，但是如果需要设置顺序要与示例一致
  # 自定义地图服务代理
  location /_AMapService/v4/map/styles {
    set $args "$args&jscode=你的安全密钥";
    proxy_pass https://webapi.amap.com/v4/map/styles;
  }
  # Web服务API 代理
  location /_AMapService/ {
    set $args "$args&jscode=你的安全密钥";
    proxy_pass https://restapi.amap.com/;
  }
}
```

JS API 使用 `<script>` 标签同步加载时，增加代理服务器设置脚本，设置代理服务器域名或地址。其中 `_AMapService` 为代理请求固定前缀，**不可省略或修改**。注意该设置必须是在 JS API 脚本加载之前进行，否则设置无效。

```html
<div id="container"></div>
<script type="text/javascript">
  window._AMapSecurityConfig = {
    serviceHost: "你的代理服务器域名或地址/_AMapService",
    // 例如：serviceHost:'http://1.1.1.1:80/_AMapService',
  };
</script>
<script
  type="text/javascript"
  src="https://webapi.amap.com/maps?v=2.0&key=你申请的key值"
></script>
<script type="text/javascript">
  // 地图初始化应该在地图容器 div 已经添加到 DOM 树之后
  var map = new AMap.Map("container", {
    zoom: 12,
  });
</script>
```

**方式二：明文设置（不建议在生产环境使用）**

```html
<div id="container"></div>
<script type="text/javascript">
  window._AMapSecurityConfig = {
    securityJsCode: "「你申请的安全密钥」",
  };
</script>
<script
  type="text/javascript"
  src="https://webapi.amap.com/maps?v=2.0&key=你申请的key值"
></script>
<script type="text/javascript">
  var map = new AMap.Map("container", {
    zoom: 12,
  });
</script>
```

> 本项目采用**方式二（明文 `securityJsCode`）**：`/api/geo/config` 运行时下发 `{ jsKey, securityCode, version }`，前端在 `AMapLoader.load()` 之前写入 `window._AMapSecurityConfig`。理由见方案 §4.3——不引入 Nginx 代理这一额外部署件，改用高德认可的明文方式 + 控制台域名白名单。

---

## 2. 加载 JS API

JS API 2.0 版本提供了两种方案引入：

1. 使用 JS API Loader 进行加载；
2. 以 `<script>` 标签的方式加载。

> **注意**：为避免地图数据协议和前端资源不匹配导致页面运行报错，**只允许在线加载 JS API，禁止进行本地转存、与其它代码混合打包等用法**。

### 2.1 使用 JS API Loader（推荐）

JS API Loader 是官方提供的 API 加载器，具有以下特性：

- 支持以 `<script>` 标签和 npm 包两种方式使用；
- 有效避免错误异步加载导致的 JS API 资源加载不完整问题；
- 对于加载混用多个版本 JS API 的错误用法给予报错处理；
- 对于不合法加载引用 JS API 给予报错处理；
- 支持指定 JS API 版本；
- 支持插件加载；
- **允许多次执行加载操作，网络资源不会重复请求**，便于大型工程模块管理；
- 支持 IE9 及以上的浏览器。

**npm 安装：**

```bash
npm i @amap/amap-jsapi-loader --save
```

**使用 NPM 安装 Loader，并设置 key 和安全密钥：**

```js
import AMapLoader from "@amap/amap-jsapi-loader";

window._AMapSecurityConfig = {
  securityJsCode: "「你申请的安全密钥」",
};

AMapLoader.load({
  key: "替换为你申请的 key", // 申请好的 Web 端开发者 Key，首次调用 load 时必填
  version: "2.0", // 指定要加载的 JS API 的版本，缺省时默认为 1.4.15
  plugins: ["AMap.Scale"], // 需要使用的插件列表，如比例尺 'AMap.Scale'，支持添加多个
})
  .then((AMap) => {
    var map = new AMap.Map("container"); // "container" 为 <div> 容器的 id
  })
  .catch((e) => {
    console.log(e);
  });
```

**`<script>` 标签加载 Loader：**

```html
<script src="https://webapi.amap.com/loader.js"></script>
<script type="text/javascript">
  window._AMapSecurityConfig = {
    securityJsCode: "「你申请的安全密钥」",
  };
  AMapLoader.load({
    key: "替换为你申请的 key",
    version: "2.0",
    plugins: ["AMap.Scale"],
    AMapUI: {
      // 是否加载 AMapUI，缺省不加载
      version: "1.1",
      plugins: ["overlay/SimpleMarker"],
    },
    Loca: {
      // 是否加载 Loca，缺省不加载
      version: "2.0",
    },
  })
    .then((AMap) => {
      var map = new AMap.Map("container");
      map.addControl(new AMap.Scale());
    })
    .catch((e) => {
      console.error(e);
    });
</script>
```

> 本项目用 npm 包方式，`@amap/amap-jsapi-loader` 进 `catalog:frontend`。注意官方「允许多次执行 load 不会重复请求」是 Loader 层面的保证，但**重复 `load()` 仍可能产生多个全局 AMap 实例并报「AMap 已存在」**，因此 `use-amap.ts` 仍以模块级 Promise 单例复用（见方案 §4.4）。

### 2.2 `<script>` 标签直接加载 JS API 脚本

**同步加载：**

```html
<!-- 需要设置元素的宽高样式 -->
<div id="container"></div>
<script type="text/javascript">
  window._AMapSecurityConfig = {
    securityJsCode: "「你申请的安全密钥」",
  };
</script>
<script
  type="text/javascript"
  src="https://webapi.amap.com/maps?v=2.0&key=你申请的key值"
></script>
<script type="text/javascript">
  // 地图初始化应该在地图容器 <div> 已经添加到 DOM 树之后
  var map = new AMap.Map("container", {
    zoom: 12,
  });
</script>
```

**异步加载：**

> **特别注意**：异步加载指的是通过 `appendChild()` 将 JS API 的 `<script>` 标签添加到页面中，或者给 `<script>` 标签添加了 `async` 属性的使用方式。这种使用场景下，JS API 不会阻塞页面其他内容的执行和解析，但是 JS API 的脚本解析将有可能发生在其他脚本资源执行之后，因此需要特别处理，以保证在 AMap 对象完整生成之后再调用 JS API 的相关接口，否则有可能报错。
>
> **提示**：异步回调函数的声明应该在 JS API 引入之前。

```js
<script>
  window._AMapSecurityConfig = {
    securityJsCode: "「你申请的安全密钥」",
  };
  // 声明异步加载回调函数
  window.onLoad = function () {
    var map = new AMap.Map("container");
  };
  var url = "https://webapi.amap.com/maps?v=2.0&key=你申请的key值&callback=onLoad";
  var jsapi = document.createElement("script");
  jsapi.charset = "utf-8";
  jsapi.src = url;
  document.head.appendChild(jsapi);
</script>
```

---

## 3. 基础类型与坐标系

### 3.1 经纬度 AMap.LngLat

经纬度是利用三维球面空间来描述地球上一个位置的坐标系统，每个经纬度坐标由经度 `lng` 和纬度 `lat` 两个分量组成。JS API 里用经纬度表示地图中心点 `center`、点标记位置 `position`、圆的中心点 `center`、折线和多边形的路径 `path`，以及其他所有表述实际位置的地方。

> **注意**：经纬度的有效范围为 [-180, 180]，纬度大约为 [-85, 85]。

JS API 支持的经纬度写法有两种，使用时**经度在前，纬度在后**，推荐使用标准写法：

```js
var position = new AMap.LngLat(116, 39); // 标准写法
var position = [116, 39]; // 简写
```

经纬度数组（如折线路径）：

```js
var path = [new AMap.LngLat(116, 39), new AMap.LngLat(116, 40), new AMap.LngLat(117, 39)]; // 标准写法
var path = [[116, 39], [116, 40], [117, 39]]; // 简写
var polyline = new AMap.Polyline({ path: path });
map.add(polyline);
```

**计算：**

```js
var lnglat1 = new AMap.LngLat(116, 39);
var lnglat2 = new AMap.LngLat(117, 39);
var distance = lnglat1.distance(lnglat2); // 计算 lnglat1 到 lnglat2 之间的实际距离(m)
var lnglat3 = lnglat1.offset(100, 50); // lnglat1 向东 100m、向北 50m 的位置的经纬度
```

> **特别说明**：高德地图采用 **GCJ-02** 坐标系，即火星坐标系。与 GPS 坐标系（WGS-84）存在一定偏移量。如果采集到的坐标数据为 GPS 坐标，需先通过 `AMap.convertFrom()` 进行坐标偏移后再制图或使用，才能和高德底图完全匹配。

### 3.2 像素点 AMap.Pixel

像素点由 x 和 y 两个分量组成，通常用来描述地图的容器坐标、地理像素坐标、点标记和信息窗体的锚点等。

```js
var offset = new AMap.Pixel(-16, -30);
var marker = new AMap.Marker({
  offset: offset,
  icon: "xxx.png",
});
map.add(marker);
```

### 3.3 像素尺寸 AMap.Size

像素尺寸由 `width` 和 `height` 两个分量构成，通常用来描述具有一定大小的对象，比如地图的尺寸、图标的尺寸等。

```js
var mapSize = map.getSize(); // 获取地图大小，返回的是地图容器的像素大小
var width = mapSize.width;
var height = mapSize.height;

var marker = new AMap.Marker({
  position: [116.405467, 39.907761],
  icon: new AMap.Icon({
    size: new AMap.Size(40, 50), // 图标的大小
    image: "https://webapi.amap.com/theme/v1.3/images/newpc/way_btn2.png",
    imageOffset: new AMap.Pixel(0, -60),
  }),
});
map.add(marker);
```

### 3.4 经纬度矩形边界 AMap.Bounds

经纬度矩形边界为一个矩形的经纬度范围，用西南角和东北角的两个经纬度来描述，分别代表边界的最小值和最大值。通常用来描述地图的当前边界、覆盖物的外包矩形边界、图片图层的覆盖范围等。

```js
var southWest = new AMap.LngLat(110, 20);
var northEast = new AMap.LngLat(120, 30);
var bounds = new AMap.Bounds(southWest, northEast);
map.setBounds(bounds);
```

---

## 4. 地图对象

### 4.1 创建与生命周期

地图对象生命周期分四个阶段：创建地图对象 → 地图加载完成 → 地图运行阶段 → 销毁地图对象。

**1、创建地图对象**：可通过传入初始化参数设置初始状态，例如中心点、地图视图模式、地图样式等。

```js
var map = new AMap.Map("container", {
  zoom: 10, // 地图级别
  center: [116.397428, 39.90923], // 地图中心点
  layers: [new AMap.TileLayer.Satellite()], // 设置图层，可设置成包含一个或多个图层的数组
  mapStyle: "amap://styles/whitesmoke", // 设置地图的显示样式
  viewMode: "2D", // 设置地图模式
});
```

> **提示**：创建多个地图只需加载一次 JS API。通过增加多个 HTML 容器，可创建多个地图对象。

**2、地图加载完成**：加载完成后触发 `complete` 事件，可在此事件中执行添加覆盖物、绑定交互事件、自动定位到某个城市等操作。

```js
map.on("complete", function () {
  // 地图图块加载完成后触发
});
```

**3、地图运行阶段**：指地图对象加载完成后、销毁前。此阶段可对地图进行缩放、平移、搜索等交互，也可添加图层和标记。

```js
var map = new AMap.Map("container");

const marker = new AMap.Marker({
  position: new AMap.LngLat(116.39, 39.9),
});
map.add(marker);

const clickHandler = function (e) {
  console.log("您在[ " + e.lnglat.getLng() + "," + e.lnglat.getLat() + " ]的位置点击了地图！");
};
map.on("click", clickHandler);
```

**4、销毁地图对象**：不再需要地图或在页面切换时，应销毁地图对象以释放资源。调用 `map.destroy()` 之前需解绑事件；调用后把地图对象赋值为 `null`，再清除地图容器的 DOM 元素，避免内存泄漏和性能问题。

```js
// 解绑地图的点击事件
map.off("click", clickHandler);
// 销毁地图，并清空地图容器
map.destroy();
// 地图对象赋值为 null
map = null;
// 清除地图容器的 DOM 元素
document.getElementById("container").remove();
```

> 本项目 `use-amap.ts` 卸载时只做 `map.off(...)` + `map.destroy()`，**不删除容器 DOM**（容器由 Vue 组件持有，Vue 自己会回收），也不重置模块级 loader Promise。

### 4.2 地图状态：中心点、缩放级别、视野

**设置地图中心点 setCenter()：**

```js
var position = new AMap.LngLat(116.681212, 39.852698);
map.setCenter(position); // 简写
// map.setCenter(position, false, 2000); // 另一种写法
```

`setCenter(center, immediately, duration)` 默认开启过渡动画：

- `center`：地图中心点的位置坐标。
- `immediately`：是否立即跳转到目标位置（`true` 立即跳转；`false` 在一段时间内平滑过渡）。
- `duration`：动画过渡时长，单位毫秒（`immediately` 为 `false` 时此参数才生效）。

**获取地图中心点 getCenter()：**

```js
var map = new AMap.Map("container", {
  center: [116.397686, 39.909154],
});
var currentCenter = map.getCenter().toJSON(); // [116.397686, 39.909154]
```

> **注意**：`getCenter()` 获取的是实时中心点数据。由于 `setCenter()` 默认有过渡效果，调用后立即 `getCenter()` 可能拿不到预期结果。应监听 `moveend` 事件后再获取。

**设置地图缩放级别 setZoom()：**

```js
map.setZoom(13); // 参数 zoom 可设范围：[2, 20]
// map.setZoom(13, false, 2000);
```

`setZoom(zoom, immediately, duration)` 参数含义同 `setCenter`。

**获取地图缩放级别 getZoom()：**

```js
var currentZoom = map.getZoom();
```

> **注意**：同样受过渡动画影响，需监听 `zoomend` 事件后再取值。

**同时设置中心点和缩放级别 setZoomAndCenter()：**

```js
map.setZoomAndCenter(14, [116.205467, 39.907761]);
// map.setZoomAndCenter(14, [116.205467, 39.907761], false, 2000);
```

`setZoomAndCenter(zoom, center, immediately, duration)` 参数含义同上。

**根据覆盖物范围调整视野 setFitView()：**

```js
map.setFitView(); // 无参数，默认包括所有覆盖物
map.setFitView([polyline, marker1]); // 简写，只包括指定覆盖物
// map.setFitView([polyline, marker1], false, [60, 60, 60, 60], 12); // 完整写法
```

`setFitView(overlays, immediately, avoid, maxZoom)` 四个参数均可缺省：

- `overlays`：地图视野上展示的覆盖物。
- `immediately`：是否需要动画过程。
- `avoid`：上下左右的像素避让宽度。
- `maxZoom`：地图的最大缩放级别。

### 4.3 地图交互开关

交互属性可在初始化 `AMap.Map()` 时配置开启和关闭；**不添加对应属性则默认为开启**。

**2D / 3D 模式 — PC 端：**

| 交互操作 | 作用 | 相关属性 | 可选值 |
|---|---|---|---|
| 鼠标滚轮 | 缩放地图 | `scrollWheel` | `true` \| `false` |
| 鼠标左键双击（右键双击） | 放大地图（缩小地图） | `doubleClickZoom` | `true` \| `false` |
| 鼠标拖动 | 移动地图 | `dragEnable` | `true` \| `false` |
| 键盘上、下、左、右 | 移动地图 | `keyboardEnable` | `true` \| `false` |

**2D / 3D 模式 — 移动端：**

| 交互操作 | 作用 | 相关属性 | 可选值 |
|---|---|---|---|
| 双指捏合 | 缩放地图 | `touchZoom` | `true` \| `false` |
| 单指滑动 | 移动地图 | `dragEnable` | `true` \| `false` |

**3D 模式 — PC 端：**

| 交互操作 | 作用 | 相关属性 | 可选值 |
|---|---|---|---|
| 鼠标右键 + 上下移动，或 Ctrl + 鼠标左键上下移动 | 改变地图倾角 | `pitchEnable` | `true` \| `false` |
| 鼠标右键 + 画圈移动，或 Ctrl + 鼠标左键画圈移动 | 改变地图旋转角度 | `rotateEnable` | `true` \| `false` |

**3D 模式 — 移动端：**

| 交互操作 | 作用 | 相关属性 | 可选值 |
|---|---|---|---|
| 双指在地图上转动 | 改变地图旋转角度 | `rotateEnable` | `true` \| `false` |
| 双指上下滑动 | 改变地图倾角 | `pitchEnable` | `true` \| `false` |

> 本项目 `viewer` 模式固定 `viewMode: "2D"`，关闭 `pitchEnable` / `rotateEnable`（无 3D 交互需求），保留 `scrollWheel` 与 `dragEnable` 便于查看。

### 4.4 容器尺寸与 resize

`resize` 事件在**地图容器尺寸改变后**触发，通常由浏览器窗口调整或 DOM 容器尺寸改变引起。**需要 `Map` 的 `resizeEnable` 开启时该事件才会正确触发。**

> 本项目特别注意：容器 `display:none` 时 `map.resize()` 无效，必须在容器可见后再调用。`blankFeature` / `agendaMap` 两个空白容器由 `v-if` 控制显隐，因此 `amap-view` 必须在 `ResizeObserver` 或「可见后」时机调用 `map.resize()`，不能把初始尺寸当常量。

---

## 5. 事件系统

### 5.1 事件绑定与解绑

和大多数类库使用方式相同，直接使用 Map、覆盖物对象的 `on`、`off` 方法：

```js
var map = new AMap.Map("container");
var clickHandler = function (e) {
  alert("您在[ " + e.lnglat.getLng() + "," + e.lnglat.getLat() + " ]的位置点击了地图！");
};

// 绑定事件
map.on("click", clickHandler);
// 解绑事件
map.off("click", clickHandler);
```

### 5.2 MapsEvent 对象

对 Map、覆盖物、叠加层对象的鼠标、触屏事件绑定回调时，会返回 `MapsEvent` 对象：

```js
map.on("click", function (ev) {
  var target = ev.target; // 触发事件的对象
  var lnglat = ev.lnglat; // 触发事件的地理坐标，AMap.LngLat 类型
  var pixel = ev.pixel; // 触发事件的像素坐标，AMap.Pixel 类型
  var type = ev.type; // 触发事件类型
});
```

> `picker` 模式的「点击落点」就是取 `ev.lnglat`，再 `geocoder.getAddress(ev.lnglat)` 反查地址回填。

### 5.3 地图事件分类

| 事件种类 | 事件名称 | 说明 |
|---|---|---|
| 地图加载完成 | `complete` | 地图图块加载完成后触发。此时可获取地图的各种状态（中心点、当前缩放等级等），也可添加依赖地图的组件或调用其他依赖地图的逻辑 |
| 地图缩放等级改变 | `zoomstart`、`zoomend` | 缩放等级变化时触发。可由鼠标、键盘操作产生，也可由 `setZoom`、`zoomIn`、`zoomOut` 触发 |
| 地图中心点移动 | `mapmove`、`movestart`、`moveend` | 地图平移（中心点改变）时触发。可由鼠标、键盘操作产生，也可由 `setCenter`、`panTo`、`panBy` 触发。平移交互持续进行或动画过程中 `mapmove` 会持续触发 |
| 地图容器尺寸改变 | `resize` | 容器大小改变后触发。需 `resizeEnable` 开启 |
| 鼠标、触屏交互 | `click`、`dblclick`、`mousemove`、`mouseover`、`mouseout`、`mouseup`、`mousedown`、`mousewheel`、`rightclick` | 和 DOM 事件类似。回调的 `MapsEvent` 中可获取鼠标所在的经纬度位置 |
| 触屏点击 | `touchstart`、`touchmove`、`touchend` | 仅在移动设备触屏时触发 |

### 5.4 覆盖物事件

| 事件种类 | 事件名称 | 说明 |
|---|---|---|
| Marker、Text 类对象发生移动 | `moving`、`moveend`、`movealong` | 仅在点标记 `Marker` 和文字标记 `Text` 移动时触发 |
| 矢量图形显示、隐藏 | `hide`、`show` | 调用 `show()`、`hide()` 方法后触发 |
| ContextMenu 打开关闭 | `open`、`close` | 调用 `open()`、`close()` 方法后触发 |
| 鼠标、触屏交互 | `click`、`dblclick`、`mousemove`、`mouseover`、`mouseout`、`mouseup`、`mousedown`、`mousewheel`、`rightclick` | 回调的 `MapsEvent` 中可获取鼠标所在的经纬度位置 |
| 触屏点击 | `touchstart`、`touchmove`、`touchend` | 仅在移动设备触屏时触发 |

---

## 6. 点标记 Marker

### 6.1 创建地图

```js
const map = new AMap.Map("container", {
  zoom: 10,
  center: [116.397428, 39.90923],
  mapStyle: "amap://styles/whitesmoke",
  viewMode: "2D",
});
```

### 6.2 添加 Marker 实例

> **提示**：如果不知道如何确认经纬度，前往「拾取坐标」工具。

```js
// 创建一个 Marker 实例
const marker = new AMap.Marker({
  position: new AMap.LngLat(116.39, 39.9), // 经纬度对象，也可以是经纬度构成的一维数组 [116.39, 39.9]
  title: "北京",
});
// 将创建的点标记添加到已有的地图实例
map.add(marker);
```

> **提示**：删除已有 Marker 对象使用 `map.remove(marker)`。

一次性添加多个 Marker 实例，只需放入数组：

```js
const markerList = [marker1, marker2, marker3];
map.add(markerList);
```

> **提示**：本示例仅展示点标记的添加，若需修改默认图标请参考「自定义点标记」。数据量在 **500 以内**推荐使用 `AMap.Marker`；数据量大于 500 推荐 `AMap.LabelMarker`（性能更好，但自定义 CSS 灵活性不如 `AMap.Marker`）。

### 6.3 给 Marker 添加事件

```js
marker.on("click", function (e) {
  alert("你点击了 Marker");
});
```

### 6.4 AMap.Marker 常用属性

| 参数/方法 | 说明 | 类型 |
|---|---|---|
| `position` | 点标记在地图上显示的位置 | 经纬度对象或经纬度构成的一维数组，例如 `AMap.LngLat(116.39,39.9)` 或 `[116.39, 39.9]` |
| `title` | 鼠标滑过点标记时的文字提示，不设置则无文字提示 | `String` |
| `offset` | 点标记显示位置偏移量，默认值 `[0,0]` | `Array` |

---

## 7. 信息窗体 InfoWindow

信息窗体在地图应用中是重要的信息展示工具，适用于地点信息展示等场景。

> **注意**：**一个地图实例每次只能打开一个信息窗体。**

### 7.1 默认信息窗体

默认信息窗体已有关闭按钮，只需设定 `content` 属性。`content` 是字符串拼接的 DOM 元素，样式可自定义。

```js
// 信息窗体的内容
var content = [
  "<div><b>高德软件有限公司</b>",
  "电话 : 010-84107000   邮编 : 100102",
  "地址 : 北京市望京阜通东大街方恒国际中心A座16层</div>",
];

// 创建 infoWindow 实例
var infoWindow = new AMap.InfoWindow({
  content: content.join("<br>"), // 传入字符串拼接的 DOM 元素
  anchor: "top-left",
});

// 打开信息窗体
infoWindow.open(map, map.getCenter());
```

### 7.2 锚点设置（anchor，自 v1.4.13 新增）

可选值：`'top-left'`、`'top-center'`、`'top-right'`、`'middle-left'`、`'center'`、`'middle-right'`、`'bottom-left'`、`'bottom-center'`、`'bottom-right'`，分别代表信息窗体在地图上展示位置的不同方位。

```js
var infoWindow = new AMap.InfoWindow({
  anchor: "top-left",
  content: "这是信息窗体！",
});

infoWindow.open(map, [116.401337, 39.907886]);
```

### 7.3 自定义信息窗体

把 `isCustom` 设为 `true`，信息窗体即变为自定义窗体。与默认窗体的不同在于：自定义窗体需要自己通过 `content` 实现关闭按钮及全部外观样式，同时需要通过 `offset` 指定锚点位置，`offset` 为相对于 content 下边缘中间点的位移。

```js
var content = [
  "<div class='info'>这是一个自定义窗体",
  "所以内容和样式你都可以自定义",
  "<img src='https://webapi.amap.com/images/sharp.png'></div>",
];

var infoWindow = new AMap.InfoWindow({
  isCustom: true,
  content: content.join("<br>"),
  offset: new AMap.Pixel(16, -45),
});

infoWindow.open(map, map.getCenter());
```

```css
.info {
  background-color: #fff;
  text-align: center;
  padding: 10px;
  position: relative;
  border: 1px solid #b9b9b9;
}
.info img {
  width: 30px;
  height: 23px;
  position: absolute;
  left: calc(50% - 15px);
  bottom: -23px;
}
```

> **提示**：关闭信息窗体使用 `infoWindow.close()`。自定义信息窗体的 `offset` 若为 `(0, 0)`，自定义内容默认以底部中部为基准点（若设置了 `anchor`，基准点为 `anchor` 设置的位置）与经纬度坐标对齐；设置为其他值则对齐位置相应改变。

### 7.4 信息窗体事件

支持 `open`（打开之后触发）、`close`（关闭之后触发）事件。

---

## 8. 插件机制

JS API 提供了众多插件，需要引入之后才能使用。

| 服务类 | 地图控件 | 矢量图形编辑工具 | 工具类 |
|---|---|---|---|
| `PlaceSearch` POI 搜索 | `ToolBar` 缩放工具条 | `PolylineEditor` 折线编辑器 | `MouseTool` 鼠标绘制 |
| `AutoComplete` 输入提示 | `Scale` 比例尺 | `PolygonEditor` 多边形编辑器 | `RangingTool` 测距 |
| `Driving`/`Transfer`/`Riding`/`Truck` 路线规划 | `ControlBar` 控制罗盘 | `RectangleEditor` 矩形编辑器 | |
| `Geocoder` 地理编码 | `Geolocation` 定位控件 | `CircleEditor` 圆形编辑器 | |
| `LineSearch` 公交线路 | `HawkEye` 鹰眼控件 | `EllipseEditor` 椭圆编辑器 | |
| `StationSearch` 公交站点 | `MapType` 图层切换控件 | `BezierCurveEditor` 贝塞尔曲线编辑器 | |

### 8.1 插件的使用流程

**创建地图：**

```js
const map = new AMap.Map("container", {
  zoom: 10,
  center: [116.397428, 39.90923],
  mapStyle: "amap://styles/whitesmoke",
  viewMode: "2D",
});
```

**引入插件（异步加载）**：在 JS API 加载完成后，需要使用某个插件时通过 `AMap.plugin` 按需引入，在回调之后使用插件功能。

```js
AMap.plugin("AMap.ToolBar", function () {
  // 在回调函数中实例化插件，并使用插件功能
});
```

**创建插件实例：**

```js
var toolbar = new AMap.ToolBar();
map.addControl(toolbar);
```

> **提示**：非特殊情况需避免重复创建多个实例，复用同一个实例即可。

**调用实例方法：**

```js
toolbar.hide();
```

### 8.2 插件加载方式

> **提示**：支持按需异步加载和同步加载，可同时引入多个插件。

**异步加载多个插件**：`AMap.plugin` 第一个参数用数组。

```js
AMap.plugin(["AMap.ToolBar", "AMap.Driving"], function () {
  var toolbar = new AMap.ToolBar();
  map.addControl(toolbar);
  var driving = new AMap.Driving();
  driving.search(/* 参数 */);
});
```

**`AMapLoader.load` 异步加载多个插件：**

```js
<script src="https://webapi.amap.com/loader.js"></script>
<script type="text/javascript">
  AMapLoader.load({
    key: "「你申请的应用 Key」",
    version: "2.0",
    plugins: ["AMap.ToolBar", "AMap.Scale"],
  }).then((AMap) => {
    const map = new AMap.Map("container");
    var toolbar = new AMap.ToolBar();
    map.addControl(toolbar);
    var scale = new AMap.Scale();
    map.addControl(scale);
  });
</script>
```

**同步预加载插件**：在 JS API 的 `<script>` 加载地址中添加 `plugin` 参数。

```html
<script type="text/javascript" src="https://webapi.amap.com/maps?v=2.0&key=你申请的key值&plugin=AMap.ToolBar"></script>
<script type="text/javascript">
  var map = new AMap.Map("mapContainer", {
    zoom: 12,
    center: [116.39, 39.9],
  });
  var toolbar = new AMap.ToolBar();
  map.addControl(toolbar);
</script>
```

**同步预加载多个插件**：`plugin` 参数中的插件名之间以英文逗号 `,` 分割。

```html
<script type="text/javascript" src="https://webapi.amap.com/maps?v=2.0&key=你申请的key值&plugin=AMap.ToolBar,AMap.Driving"></script>
```

> 本项目经 `AMapLoader.load({ plugins: [...] })` 一次性预载 `AMap.Geocoder`、`AMap.Geolocation`、`AMap.AutoComplete`、`AMap.PlaceSearch`（若启用），避免运行期多次 `AMap.plugin` 回调嵌套。

---

## 9. 地理编码与逆地理编码

在 JS API 中可调用地理编码/逆地理编码接口，实现地址描述信息与经纬度之间的转化。

- **正向地理编码**：用户输入某个地址描述信息，调用接口将其转换成经纬度。
- **逆向地理编码**：用户在地图上点选一个点，调用接口将其转换成地址描述信息。

### 9.1 JS 插件：AMap.Geocoder 正向地理编码

使用 `getLocation()` 方法。以获取北京市海淀区苏州街的坐标信息为例：

```js
// 引入插件，此示例采用异步引入
AMap.plugin("AMap.Geocoder", function () {
  var geocoder = new AMap.Geocoder({
    city: "010", // city 指定进行编码查询的城市，支持传入城市名、adcode 和 citycode
  });

  var address = "北京市海淀区苏州街";

  geocoder.getLocation(address, function (status, result) {
    if (status === "complete" && result.info === "OK") {
      // result 中对应详细地理坐标信息
      console.log(result);
    }
  });
});
```

> **批量地理编码**：`getLocation()` 方法参数传入为地址数组。

### 9.2 JS 插件：AMap.Geocoder 逆向地理编码

使用 `getAddress()` 方法。以获取坐标对应的地址信息为例：

```js
AMap.plugin("AMap.Geocoder", function () {
  var geocoder = new AMap.Geocoder({
    city: "010",
  });

  var lnglat = [116.396574, 39.992706];

  geocoder.getAddress(lnglat, function (status, result) {
    if (status === "complete" && result.info === "OK") {
      // result 为对应的地理位置详细信息
      console.log(result);
    }
  });
});
```

> **批量逆地理编码**：`getAddress()` 方法参数传入为 lnglat 对象数组。

> **关键判据**：JS 插件回调的 `status` 取值为 `'complete'` / `'no_data'` / `'error'`，与 Web 服务 API 的 `status: '1' | '0'` **完全不同**，不要混用判断逻辑。

### 9.3 Web 服务 API：地理编码

**服务地址：**

| URL | 请求方式 |
|---|---|
| `https://restapi.amap.com/v3/geocode/geo?parameters` | GET |

所有参数使用 `&` 分隔。输入参数和输出数据编码统一为 UTF-8。

**请求参数：**

| 参数名 | 含义 | 规则说明 | 是否必须 | 缺省值 |
|---|---|---|---|---|
| `key` | 高德 Key | 用户在高德地图官网申请 **Web 服务 API 类型** Key | 必填 | 无 |
| `address` | 结构化地址信息 | 规则遵循：国家、省份、城市、区县、城镇、乡村、街道、门牌号码、屋邨、大厦，如「北京市朝阳区阜通东大街6号」 | 必填 | 无 |
| `city` | 指定查询的城市 | 可选内容：指定城市的中文（如北京）、中文全拼（beijing）、citycode（010）、adcode（110000），**不支持县级市**。为空时会进行全国范围内的地址转换检索 | 可选 | 无（全国范围搜索） |
| `sig` | 数字签名 | 参考「数字签名获取和使用方法」 | 可选 | 无 |
| `output` | 返回数据格式类型 | `JSON`、`XML` | 可选 | `JSON` |
| `callback` | 回调函数 | 用户定义的函数名称，仅在 `output=JSON` 时有效 | 可选 | 无 |

**返回结果参数说明：**

| 名称 | 含义 | 规则说明 |
|---|---|---|
| `status` | 返回结果状态值 | `0` 表示请求失败；`1` 表示请求成功 |
| `count` | 返回结果数目 | 返回结果的个数 |
| `info` | 返回状态说明 | `status` 为 `0` 时返回具体错误原因，否则返回 `OK` |
| `geocodes` | 地理编码信息列表 | 结果对象列表，字段见下 |

`geocodes` 列表项字段：

| 字段 | 含义 | 规则说明 |
|---|---|---|
| `country` | 国家 | 国内地址默认返回中国 |
| `province` | 地址所在的省份名 | 例如：北京市。中国的四大直辖市也算作省级单位 |
| `city` | 地址所在的城市名 | 例如：北京市 |
| `citycode` | 城市编码 | 例如：010 |
| `district` | 地址所在的区 | 例如：朝阳区 |
| `street` | 街道 | 例如：阜通东大街 |
| `number` | 门牌 | 例如：6号 |
| `adcode` | 区域编码 | 例如：110101 |
| `location` | 坐标点 | 经度，纬度 |
| `level` | 匹配级别 | 参见下方「地理编码匹配级别列表」 |

> **提示**：部分返回值当值存在时以**字符串**类型返回；当值不存在时以**数组**类型返回（即空数组 `[]`）。解析时必须对两种类型都做兼容。

**服务示例：**

```
https://restapi.amap.com/v3/geocode/geo?address=北京市朝阳区阜通东大街6号&output=XML&key=<用户的key>
```

### 9.4 Web 服务 API：逆地理编码

**服务地址：**

| URL | 请求方式 |
|---|---|
| `https://restapi.amap.com/v3/geocode/regeo?parameters` | GET |

**请求参数：**

| 参数名 | 含义 | 规则说明 | 是否必须 | 缺省值 |
|---|---|---|---|---|
| `key` | 高德 Key | Web 服务 API 类型 Key | 必填 | 无 |
| `location` | 经纬度坐标 | **经度在前，纬度在后**，以 `,` 分割，**小数点后不要超过 6 位** | 必填 | 无 |
| `poitype` | 返回附近 POI 类型 | 需 `extensions=all` 才生效。仅支持传入 POI TYPECODE，多个用 `\|` 分隔 | 可选 | 无 |
| `radius` | 搜索半径 | 取值范围 `0~3000`，单位米 | 可选 | `1000` |
| `extensions` | 返回结果控制 | 默认 `base`（返回基本地址信息）；`all` 时返回基本地址信息、附近 POI、道路信息及道路交叉口信息 | 可选 | `base` |
| `roadlevel` | 道路等级 | 需 `extensions=all` 才生效。`0` 显示所有道路；`1` 过滤非主干道路 | 可选 | 无 |
| `sig` | 数字签名 | 参考「数字签名获取和使用方法」 | 可选 | 无 |
| `output` | 返回数据格式类型 | `JSON`、`XML` | 可选 | `JSON` |
| `callback` | 回调函数 | 仅在 `output=JSON` 时有效 | 可选 | 无 |
| `homeorcorp` | 是否优化 POI 返回顺序 | 需 `extensions=all` 才生效。`0` 不干扰排序；`1` 居家相关 POI 优先；`2` 公司相关 POI 优先 | 可选 | `0` |

**返回结果参数说明（`base` 级别所需部分）：**

| 名称 | 含义 | 规则说明 |
|---|---|---|
| `status` | 返回结果状态值 | `0` 失败；`1` 成功 |
| `info` | 返回状态说明 | `status` 为 `0` 时返回错误原因，否则 `OK` |
| `regeocode` | 逆地理编码列表 | 包含 `addressComponent` 等 |

`regeocode.addressComponent` 常用字段：

| 字段 | 含义 | 规则说明 |
|---|---|---|
| `country` | 坐标点所在国家名称 | 例如：中国 |
| `province` | 坐标点所在省名称 | 例如：北京市 |
| `city` | 坐标点所在城市名称 | **当城市是省直辖县时返回为空；北京、上海、天津、重庆四个直辖市时该字段返回为空** |
| `citycode` | 城市编码 | 例如：010 |
| `district` | 坐标点所在区 | 例如：海淀区 |
| `adcode` | 行政区编码 | 例如：110108 |
| `township` | 坐标点所在乡镇/街道 | 此街道为社区街道，不是道路信息。例如：燕园街道 |
| `towncode` | 乡镇街道编码 | 例如：110101001000 |
| `neighborhood` | 社区信息列表 | `name` 社区名称、`type` POI 类型 |
| `building` | 楼信息列表 | `name` 建筑名称、`type` 类型 |
| `streetNumber` | 门牌信息列表 | `street` 街道名称、`number` 门牌号、`location` 坐标点、`direction` 方位、`distance` 到请求坐标的距离（米） |
| `seaArea` | 所属海域信息 | 例如：渤海 |
| `businessAreas` | 经纬度所属商圈列表 | `businessArea`、`location`、`name`、`id`（商圈所在区域 adcode） |

> **提示**：同样存在「值存在时为字符串、不存在时为数组」的类型不一致问题。

**服务示例：**

```
https://restapi.amap.com/v3/geocode/regeo?output=xml&location=116.310003,39.991957&key=<用户的key>&radius=1000&extensions=all
```

### 9.5 地理编码匹配级别列表

| 匹配级别 | 示例 |
|---|---|
| 国家 | 中国 |
| 省 | 河北省、北京市 |
| 市 | 宁波市 |
| 区县 | 北京市朝阳区 |
| 开发区 | 亦庄经济开发区 |
| 乡镇 | 回龙观镇 |
| 村庄 | 三元村 |
| 热点商圈 | 上海市黄浦区老西门 |
| 道路 | 北京市朝阳区阜通东大街 |
| 道路交叉路口 | 北四环西路辅路/善缘街 |
| 兴趣点 | 北京市朝阳区奥林匹克公园(南门) |
| 门牌号 | 朝阳区阜通东大街6号 |
| 单元号 | 望京西园四区5号楼2单元 |
| 楼层 | 保留字段，建议兼容 |
| 房间 | 保留字段，建议兼容 |
| 公交地铁站点 | 海淀黄庄站 A1西北口 |
| 门址（新增） | 北京市朝阳区阜荣街10号 |
| 小巷（新增） | 保留字段，建议兼容 |
| 住宅区（新增） | 广西壮族自治区柳州市鱼峰区德润路华润凯旋门 |
| 未知 | 未确认级别的 POI |

> 本项目用途：`level` 用于提示匹配精度。匹配到「省 / 市」级别时地址过于粗糙，`picker` 应提示用户继续细化；匹配到「兴趣点 / 门牌号 / 门址」时可接受。

---

## 10. 输入提示与 POI 搜索

### 10.1 前端插件 AMap.AutoComplete

输入提示插件，可在输入框里输入文本片段即显示相关的匹配信息。支持设置搜索限制条件，如 POI 类型（`type`）和城市（`city`）。

> **注意**：JS API 2.0 输入提示插件名称由 `AMap.Autocomplete` **变更为 `AMap.AutoComplete`**。

```js
// 异步加载 AutoComplete 插件
AMap.plugin("AMap.AutoComplete", function () {
  var autoOptions = {
    city: "北京", // 限定城市
  };
  var autoComplete = new AMap.AutoComplete(autoOptions);
  // 根据关键字进行搜索，keyword 为搜索的关键词
  autoComplete.search(keyword, function (status, result) {
    // 搜索成功时，result 即是对应的匹配数据
    console.log(result);
  });
});
```

**使用默认 UI（自动监听输入框）：**

```js
AMap.plugin("AMap.AutoComplete", function () {
  var autoOptions = {
    input: "input_id", // "input_id" 替换为输入框实际 id
  };
  var autoComplete = new AMap.AutoComplete(autoOptions);
  // 无需再手动执行 search 方法，autoComplete 会根据传入 input 对应的 DOM 动态触发 search
});
```

> **提示**：需要自定义一个输入框 `<input id="input_id">`。

**AMap.AutoComplete 属性/方法：**

| 参数/方法 | 说明 | 类型 | 参数值描述 |
|---|---|---|---|
| `city` | 输入提示时限定城市 | `String` | 城市名（中文或中文全拼）、citycode、adcode |
| `input` | 指定一个 input 输入框，设定之后在输入文字将自动生成下拉选择列表 | `String` | 输入框 DOM 对象的 id 值，或直接传入输入框的 DOM 对象 |
| `search(keyword, callback)` | 根据输入关键字提示匹配信息 | `Function` | `keyword`：关键字；`callback`：搜索结果回调 |

### 10.2 后端代理：Web 服务 API 输入提示（本项目采用）

> 本项目 `GET /api/geo/tips` 代理此接口，前端不直接用 `AMap.AutoComplete` 的默认 UI——因为默认 UI 的样式无法与项目设计系统统一，且后端代理便于统一超时、错误翻译与日志。

**服务地址：**

| URL | 请求方式 |
|---|---|
| `https://restapi.amap.com/v3/assistant/inputtips?parameters` | GET |

**请求参数：**

| 参数名 | 含义 | 规则说明 | 是否必须 | 缺省值 |
|---|---|---|---|---|
| `key` | 请求服务权限标识 | Web 服务 API 类型 KEY | 必填 | 无 |
| `keywords` | 查询关键词 | — | 必填 | 无 |
| `type` | POI 分类 | 可传入多个分类，多个类型用 `\|` 分隔。可选值：POI 分类名称、分类代码。**强烈建议使用分类代码**，否则可能得到不符合预期的结果 | 可选 | 无 |
| `location` | 坐标 | 格式 `"X,Y"`（经度,纬度），**不可以包含空格**。可在此 location 附近优先返回搜索关键词信息，在 `city` 不为空时生效 | 可选 | 无 |
| `city` | 搜索城市 | 可选值：citycode、adcode，**不支持县级市**。填入后会尽量优先返回此城市数据，但不一定仅局限此城市；若仅需要某城市数据请用 `citylimit` | 可选 | 无（全国范围） |
| `citylimit` | 仅返回指定城市数据 | `true`/`false` | 可选 | `false` |
| `datatype` | 返回的数据类型 | 多种用 `\|` 分隔。可选值：`all`（所有）、`poi`（POI）、`bus`（公交站点）、`busline`（公交线路） | 可选 | `all` |
| `sig` | 数字签名 | 参考「数字签名获取和使用方法」 | 可选 | 无 |
| `output` | 返回数据格式类型 | `JSON`、`XML` | 可选 | `JSON` |
| `callback` | 回调函数 | 仅在 `output=JSON` 时有效 | 可选 | 无 |

**返回结果参数说明：**

| 参数名 | 含义 | 规则说明 |
|---|---|---|
| `status` | 返回状态 | `1` 成功；`0` 失败 |
| `info` | 返回的状态信息 | `status` 为 `0` 时返回错误原因，否则 `OK` |
| `count` | 返回结果总数目 | — |
| `tips` | 建议提示列表 | 列表项见下 |

`tips` 列表项字段：

| 字段 | 含义 | 规则说明 |
|---|---|---|
| `id` | 返回数据 ID | 若数据为 POI 类型返回 POI ID；bus 类型返回 bus id；busline 类型返回 busline id |
| `name` | tip 名称 | — |
| `district` | 所属区域 | 省+市+区（直辖市为「市+区」） |
| `adcode` | 区域编码 | 六位区县编码 |
| `location` | tip 中心点坐标 | **当搜索数据为 busline 类型时，此字段不返回** |
| `address` | 详细地址 | — |

> **重要**：`tips` 中可能出现 `location` 为空数组的条目（无坐标的纯地址提示），后端须过滤掉这类条目再返回前端，否则前端无法跳转定位。

**服务示例：**

```
https://restapi.amap.com/v3/assistant/inputtips?output=xml&city=010&keywords=招商银行&key=<用户的key>
```

### 10.3 前端插件 AMap.PlaceSearch（本项目暂不使用）

如需 POI 详情、周边搜索、范围搜索，可用 `AMap.PlaceSearch`：

```js
AMap.plugin("AMap.PlaceSearch", function () {
  var placeSearch = new AMap.PlaceSearch({ city: "010" });
  placeSearch.search("北京大学", function (status, result) {
    // 查询成功时，result 即对应匹配的 POI 信息
  });
});
```

`searchNearBy(keyword, center, radius, callback)` 周边搜索（半径取值范围 0-50000）；`searchInBounds(keyword, bounds, callback)` 范围搜索；`getDetails(poiid, callback)` 按 POI ID 查详情。

**与 AutoComplete 结合使用**：在 `select` 事件回调中调用 PlaceSearch 的查询方法：

```js
AMap.plugin(["AMap.AutoComplete", "AMap.PlaceSearch"], function () {
  var autoOptions = { city: "北京", input: "input" };
  var autocomplete = new AMap.AutoComplete(autoOptions);
  var placeSearch = new AMap.PlaceSearch({ city: "北京", map: map });
  autocomplete.on("select", function (e) {
    placeSearch.search(e.poi.name);
  });
});
```

---

## 11. 定位

### 11.1 地图初始化加载定位到当前城市

创建 `AMap.Map` 对象时如果没有传入 `center` 参数，地图将自动定位到所在城市并显示。

```js
var map = new AMap.Map("container", {
  zoom: 10,
});
```

> 本项目 `viewer` 模式**显式传入 `center`（会场坐标）**，不使用此自动定位，避免地图先跳到用户城市再跳到会场的两段抖动。

### 11.2 浏览器定位 AMap.Geolocation

```js
AMap.plugin("AMap.Geolocation", function () {
  var geolocation = new AMap.Geolocation({
    enableHighAccuracy: true, // 是否使用高精度定位，默认 true
    timeout: 10000, // 定位超时时间，默认无穷大
    offset: [10, 20], // 定位按钮停靠位置的偏移量
    zoomToAccuracy: true, // 定位成功后调整地图视野使定位位置及精度范围可见，默认 false
    position: "RB", // 定位按钮排放位置，RB 表示右下
  });

  geolocation.getCurrentPosition(function (status, result) {
    if (status == "complete") {
      onComplete(result);
    } else {
      onError(result);
    }
  });

  function onComplete(data) {
    // data 是具体的定位信息
  }

  function onError(data) {
    // 定位出错
  }
});
```

> **提示**：该接口融合了 HTML5 Geolocation、精确 IP 定位服务，以及安卓定位 SDK 定位。

### 11.3 IP 定位获取当前城市信息 AMap.CitySearch

只需城市级别定位时，`AMap.CitySearch` 比浏览器定位更快捷。

```js
AMap.plugin("AMap.CitySearch", function () {
  var citySearch = new AMap.CitySearch();
  citySearch.getLocalCity(function (status, result) {
    if (status === "complete" && result.info === "OK") {
      // 查询成功，result 即为当前所在城市信息
    }
  });
});
```

### 11.4 定位成功的必要条件与失败处理

**移动端**（手机、pad 及其它带 GPS 定位芯片的智能设备，系统含 iOS 和 Android）成功定位需满足：

- 系统 GPS 打开；
- 所使用的 App 或浏览器已获取定位权限；
- 对打开的页面允许使用定位。

> **HTTPS 安全限制**：iOS 10 以上系统和 Android 的一些版本已禁止在非 HTTPS 协议的域名下定位，请尽快将站点升级到 HTTPS。

> **注意**：即便满足上述前提，也不一定等于可以成功定位，定位还与当前位置（室内会影响 GPS 信息）、手机信号和定位权限等因素影响。

**PC**：因为 PC 设备大都缺少 GPS 芯片，PC 上的定位主要通过 IP 精准定位服务，**该服务的失败率在 5% 左右**。

> 本项目据此设计：定位失败不阻塞导航流程，直接走「无定位」分支（`marker` 链接）+ 面板提示「未获取定位，可复制地址后自行导航」。这是**用户可选择的替代路径，不是降级**。

---

## 12. 坐标转换

地球上同一个地理位置的经纬度，在不同坐标系中会存在少许偏移。国内常见三种坐标系：

| 名称 | 说明 |
|---|---|
| 火星坐标系 - GCJ-02 | 中国国内使用的被强制加密后的坐标体系，**高德坐标属于该种** |
| 地球坐标系 - WGS84 | 常见于 GPS 设备、Google 地图等国际标准的坐标体系 |
| 百度坐标系 - BD-09 | 百度地图所使用的坐标体系，在火星坐标系基础上又进行了一次加密处理 |

使用非高德坐标系时，需通过 `AMap.convertFrom()` 转换，以确保与高德地图坐标体系匹配。

```js
var gps = [116.3, 39.9]; // 需要转换的 gps 类型坐标
// 参数：需要转换的坐标或坐标组、坐标类型、转换成功后的回调
AMap.convertFrom(gps, "gps", function (status, result) {
  // status：complete 表示查询成功，no_data 为查询无结果，error 代表查询错误
  // 查询成功时，result.locations 即为转换后的高德坐标系
  if (status === "complete" && result.info === "ok") {
    var lnglats = result.locations; // 转换后的高德坐标 Array.<LngLat>
    console.log(lnglats);
  }
});
```

> **提示**：支持最多一次转换 40 对坐标组。

**AMap.convertFrom 参数说明：**

| 方法 | 说明 |
|---|---|
| `AMap.convertFrom(lnglat, type, cbk)` | `lnglat`：转换的坐标或者坐标组。`type`：坐标类型，支持 `"gps"`（GPS 原始坐标）、`"baidu"`（百度经纬度坐标）、`"mapbar"`（图吧经纬度坐标）。`cbk`：回调函数，转换成功后被调用 |

> **本项目的实际结论**：本项目定位一律用 `AMap.Geolocation`（§11.2），它返回的**已是 GCJ-02**，可直接喂给地图与 URI API，**全程不需要调用 `convertFrom`**。只有在直接读浏览器原生 `navigator.geolocation`（拿到的是 WGS-84）时才需要转换——本项目不这么用，故 `convertFrom` 只作为知识储备抄录在此。
>
> **两条铁律**：①坐标系全线统一 GCJ-02，混用 WGS-84 会出现数百米偏移；②**绝不要自己写偏移算法**（网上流传的「WGS-84 → GCJ-02」经验公式是近似值，与高德官方转换结果不一致），要转就用官方 `convertFrom`。重复转换会造成二次偏移，同样要避免。

---

## 13. 路线规划

> **本项目定位**：主路径是「唤起高德 App/网页」（§14 URI API），**不在自家页面里画路线**。本节保留是因为 `GeoApi` 预留了 `GET /api/geo/route`（方案 §4.3 表格），用于「不唤起外部应用、只显示路程与耗时摘要」的场景。若实现批次 1 时决定不做该端点，本节可整段跳过。

### 13.1 JS 插件：AMap.Driving / Walking / Transfer / Riding

路线规划方式有多种，包括驾车、公交、步行、骑乘和货车等，每种方式都有相对应的插件：`AMap.Driving`（驾车）、`AMap.Walking`（步行）、`AMap.Transfer`（公交）、`AMap.Riding`（骑行）、`AMap.TruckDriving`（货车，收费服务）。

**用经纬度获取驾车规划数据：**

```js
AMap.plugin("AMap.Driving", function () {
  var driving = new AMap.Driving({
    policy: 0, // 驾车路线规划策略，0 是速度优先的策略
  });
  var startLngLat = [116.379028, 39.865042]; // 起始点坐标
  var endLngLat = [116.427281, 39.903719]; // 终点坐标
  driving.search(startLngLat, endLngLat, function (status, result) {
    // status：complete 表示查询成功，no_data 为查询无结果，error 代表查询错误
    // 查询成功时，result 即为对应的驾车导航信息
  });
});
```

**用关键字获取驾车规划数据：**

```js
var points = [
  { keyword: "北京市地震局（公交站）", city: "北京" },
  { keyword: "亦庄文化园（地铁站）", city: "北京" },
];
driving.search(points, function (status, result) {});
```

**途经点**（`points` 数组首尾为起终点，中间为途经点，最多 16 个）：

```js
var opts = {
  waypoints: [[116.397455, 39.909187]], // 最多支持传入 16 个途经点
};
driving.search(startLngLat, endLngLat, opts, function (status, result) {});
```

**使用默认 UI**（`map` 指定绘制到哪张地图，`panel` 指定路线详情渲染到哪个 DOM id）：

```js
var driving = new AMap.Driving({
  policy: 0,
  map: map,
  panel: "my-panel",
});
```

> **注意**：`panel` 参数值为页面定义容器的 id 值 `<div id="my-panel"></div>`。

**AMap.Driving 常用属性/方法：**

| 参数/方法 | 说明 | 类型 |
|---|---|---|
| `policy` | 驾车路线规划策略 | `Number` |
| `map` | 展现结果的地图实例。指定后搜索结果的标注、线路等均会自动添加到此地图 | `AMap.Map` |
| `panel` | 结果列表的 HTML 容器 id 或容器元素，提供后结果列表在此容器中展示 | `String` \| `HTMLElement` \| `Boolean` |
| `search()` | 根据起点、终点和途经点（可选）坐标或名称，实现驾车路线规划 | `Function` |

### 13.2 Web 服务 API：步行路径规划

步行路径规划可规划 **100km 以内**的步行通勤方案。

| URL | 请求方式 |
|---|---|
| `https://restapi.amap.com/v3/direction/walking?parameters` | GET |

**请求参数：**

| 参数名 | 含义 | 规则说明 | 是否必须 | 缺省值 |
|---|---|---|---|---|
| `key` | 请求服务权限标识 | Web 服务 API 类型 KEY | 必填 | 无 |
| `origin` | 出发点 | `lon,lat`（经度,纬度），`,` 分割，**经纬度小数点不超过 6 位** | 必填 | 无 |
| `destination` | 目的地 | 规则同上 | 必填 | 无 |
| `origin_id` | 起点 POI ID | 起点为 POI 时建议填充，可提升路线规划准确性 | 可选 | 无 |
| `destination_id` | 目的地 POI ID | 目的地为 POI 时建议填充，可提升准确性 | 可选 | 无 |
| `sig` | 数字签名 | 参考「数字签名获取和使用方法」 | 可选 | 无 |
| `output` | 返回数据格式类型 | `JSON`、`XML` | 可选 | `JSON` |
| `callback` | 回调函数 | 仅在 `output=JSON` 时有效 | 可选 | 无 |

**服务示例：**

```
https://restapi.amap.com/v3/direction/walking?origin=116.434307,39.90909&destination=116.434446,39.90816&key=<用户的key>
```

**返回结果关键字段：**

| 名称 | 含义 | 规则说明 |
|---|---|---|
| `status` | 返回状态 | `1` 成功；`0` 失败 |
| `info` | 返回的状态信息 | `status` 为 `0` 时返回错误原因，否则 `OK` |
| `count` | 返回结果总数目 | — |
| `route.origin` | 起点坐标 | — |
| `route.destination` | 终点坐标 | — |
| `route.paths[].distance` | 起点和终点的步行距离 | 单位：米 |
| `route.paths[].duration` | 步行时间预计 | 单位：秒 |
| `route.paths[].steps[].instruction` | 路段步行指示 | — |
| `route.paths[].steps[].road` | 道路名称 | — |
| `route.paths[].steps[].distance` | 此路段距离 | 单位：米 |
| `route.paths[].steps[].orientation` | 方向 | — |
| `route.paths[].steps[].duration` | 此路段预计步行时间 | — |
| `route.paths[].steps[].polyline` | 此路段坐标点 | 坐标串 |
| `route.paths[].steps[].action` | 步行主要动作 | 见步行动作列表 |
| `route.paths[].steps[].assistant_action` | 步行辅助动作 | 见步行动作列表 |
| `route.paths[].steps[].walk_type` | 这段路是否存在特殊的方式 | `0` 普通道路、`1` 人行横道、`3` 地下通道、`4` 过街天桥、`5` 地铁通道、`6` 公园、`7` 广场、`8` 扶梯、`9` 直梯、`10` 索道、`11` 空中通道、`12` 建筑物穿越通道、`13` 行人通道、`14` 游船路线、`15` 观光车路线、`16` 滑道、`18` 扩路、`19` 道路附属连接线、`20` 阶梯、`21` 斜坡、`22` 桥、`23` 隧道、`30` 轮渡 |

### 13.3 Web 服务 API：驾车路径规划

| URL | 请求方式 |
|---|---|
| `https://restapi.amap.com/v3/direction/driving?parameters` | GET |

**请求参数（本项目会用到的部分）：**

| 参数名称 | 含义 | 规则说明 | 是否必须 | 缺省值 |
|---|---|---|---|---|
| `key` | 用户唯一标识 | 高德地图官网申请 | 是 | 无 |
| `origin` | 出发点 | 经度在前，纬度在后，`,` 分割，**小数点后不得超过 6 位**。格式为 `x1,y1\|x2,y2\|x3,y3`，允许传入多个起点用于计算车头角度，最多 3 个坐标对，每对之间距离必须超过 2m；规划时以最后一个坐标对为准 | 是 | 无 |
| `destination` | 目的地 | 经度在前，纬度在后，`,` 分割，小数点后不超过 6 位 | 是 | 无 |
| `originid` | 出发点 POI ID | 起点为 POI 时建议填充，可提升准确性 | 否 | 无 |
| `destinationid` | 目的地 POI ID | 终点为 POI 时建议填充 | 否 | 无 |
| `destinationtype` | 终点的 POI 类别 | 知道终点 POI 类别时建议填充 | 否 | 无 |
| `strategy` | 驾车选择策略 | 见下方策略说明 | 否 | `0` |
| `waypoints` | 途经点 | 经度纬度用 `,` 分割，坐标点之间用 `;` 分隔，**最大 16 个**。多个途经点按输入顺序规划 | 否 | 无 |
| `avoidpolygons` | 避让区域 | 支持 32 个避让区域，每个区域最多 16 个顶点；坐标点之间 `;` 分隔，区域之间 `\|` 分隔；避让区域不能超过 81 平方公里，否则失效 | 否 | 无 |
| `province` | 车牌省份缩写 | 用汉字填入，如「京」，用于判断是否限行 | 否 | 无 |
| `number` | 车牌字母与数字 | 填入除省份及标点之外的字母和数字（需大写），如 `NH1N11`，支持 6 位传统车牌和 7 位新能源车牌 | 否 | 无 |
| `cartype` | 车辆类型 | `0` 普通汽车（默认）、`1` 纯电动车、`2` 插电混动车 | 否 | `0` |
| `ferry` | 是否使用轮渡 | `0` 使用渡轮（默认）、`1` 不使用渡轮 | 否 | `0` |
| `roadaggregation` | 是否返回路径聚合信息 | `false` 不返回；`true` 返回，在 `steps` 上层增加 `roads` 做聚合 | 否 | `false` |
| `nosteps` | 是否返回 steps 字段内容 | `0` 正常返回；`1` 时 `steps` 为空 | 否 | `0` |
| `sig` | 数字签名 | 参考「数字签名获取和使用方法」，数字签名认证用户必填 | 否 | 无 |
| `output` | 返回数据格式类型 | `JSON`、`XML` | 否 | `JSON` |
| `callback` | 回调函数 | 仅在 `output=JSON` 时有效 | 否 | 无 |
| `extensions` | 返回结果控制 | `base` 返回基本信息；`all` 返回全部信息 | 是 | `base` |

**strategy 策略取值要点：**

- **10~20 的策略会返回多条路径规划结果**（高德地图 App 策略也包含在内，强烈建议从此区间选择）：
  - `10`：返回结果会躲避拥堵、路程较短、尽量缩短时间，与高德地图默认策略（不勾选任何策略）一致
  - `11`：返回三个结果，包含时间最短、距离最短、躲避拥堵（有更优算法，建议用 `10` 代替）
  - `12`：考虑路况，尽量躲避拥堵，与「躲避拥堵」策略一致
  - `13`：不走高速，与「不走高速」策略一致
  - `14`：尽可能规划收费较低甚至免费的路径，与「避免收费」策略一致
  - `15`：躲避拥堵且不走高速
  - `16`：不走高速且避免收费
  - `17`：躲避拥堵且避免收费
  - `18`：躲避拥堵、避免收费且不走高速
  - `19`：优先选择高速路，与「高速优先」策略一致
  - `20`：优先高速且考虑路况躲避拥堵
- **0~9 的策略仅返回一条路径规划结果**：
  - `0`：速度优先（此路线不一定距离最短）
  - `1`：费用优先，不走收费路段且耗时最少
  - `2`：常规最快，综合距离/耗时
  - `3`：速度优先且不走快速路（因策略迭代，建议使用 `13`）
  - `4`：躲避拥堵，但可能绕路、耗时较长
  - `5`：多策略（同时使用速度优先、费用优先、距离优先），会根据路况返回一至三条路径
  - `6`：速度优先且不走高速（不排除走其余收费路段）
  - `7`：费用优先，不走高速且避免所有收费路段
  - `8`：躲避拥堵和收费，可能走高速，考虑路况不走拥堵路线，但可能绕路且耗时较长
  - `9`：躲避拥堵和收费，不走高速

**服务示例：**

```
https://restapi.amap.com/v3/direction/driving?origin=116.481028,39.989643&destination=116.465302,40.004717&extensions=all&output=xml&key=<用户的key>
```

**返回结果关键字段：**

| 名称 | 含义 | 规则说明 |
|---|---|---|
| `status` | 结果状态值 | `1` 请求成功；`0` 请求失败 |
| `info` | 返回状态说明 | `status` 为 `0` 时返回错误原因，否则 `OK` |
| `count` | 驾车路径规划方案数目 | — |
| `route.origin` | 起点坐标 | `lon,lat`，小数点不超过 6 位 |
| `route.destination` | 终点坐标 | 同上 |
| `route.taxi_cost` | 打车费用 | 单位：元，**`extensions=all` 时才返回** |
| `route.paths[].distance` | 行驶距离 | 单位：米 |
| `route.paths[].duration` | 预计行驶时间 | 单位：秒 |
| `route.paths[].strategy` | 导航策略 | — |
| `route.paths[].tolls` | 此导航方案道路收费 | 单位：元 |
| `route.paths[].restriction` | 限行结果 | `0` 限行已规避或未限行（该路线无限行路段）；`1` 限行无法规避（该线路有限行路段） |
| `route.paths[].traffic_lights` | 红绿灯个数 | — |
| `route.paths[].toll_distance` | 收费路段距离 | — |
| `route.paths[].steps[].instruction` | 行驶指示 | — |
| `route.paths[].steps[].orientation` | 方向 | — |
| `route.paths[].steps[].road` | 道路名称 | — |
| `route.paths[].steps[].distance` | 此路段距离 | 单位：米 |
| `route.paths[].steps[].tolls` | 此段收费 | 单位：元 |
| `route.paths[].steps[].toll_distance` | 收费路段距离 | 单位：米 |
| `route.paths[].steps[].toll_road` | 主要收费道路 | — |
| `route.paths[].steps[].polyline` | 此路段坐标点串 | 格式 `116.481247,39.990704;116.481270,39.990726` |
| `route.paths[].steps[].action` | 导航主要动作 | 见驾车动作列表 |
| `route.paths[].steps[].assistant_action` | 导航辅助动作 | 见驾车动作列表 |
| `route.paths[].steps[].tmcs` | 驾车导航详细信息 | 含 `tmc` 对象 |
| `route.paths[].steps[].tmcs[].distance` | 此段路的长度 | 单位：米 |
| `route.paths[].steps[].tmcs[].status` | 此段路的交通情况 | 未知、畅通、缓行、拥堵、严重拥堵 |
| `route.paths[].steps[].tmcs[].polyline` | 此段路的轨迹 | 规格 `x1,y1;x2,y2` |
| `route.paths[].steps[].cities` | 路线途经行政区划 | `name`、`citycode`、`adcode`、`districts` |

> **提示**：由于道路/数据/算法的变更，很可能存在间隔一段时间后请求相同起终点的经纬度返回不同结果。因此 `/api/geo/route` **不缓存**（方案 §4.3）。

### 13.4 Web 服务 API：公交路径规划

| URL | 请求方式 |
|---|---|
| `https://restapi.amap.com/v3/direction/transit/integrated?parameters` | GET |

**请求参数（本项目会用到的部分）：**

| 参数名 | 含义 | 规则说明 | 是否必须 | 缺省值 |
|---|---|---|---|---|
| `key` | 请求服务权限标识 | Web 服务 API 类型 KEY | 必填 | 无 |
| `origin` | 出发点 | `lon,lat`，`,` 分割，小数点不超过 6 位 | 必填 | 无 |
| `destination` | 目的地 | 规则同上 | 必填 | 无 |
| `city` | 城市 / 跨城规划时的起点城市 | 城市名称 / citycode | 必填 | 无 |
| `cityd` | 跨城公交规划时的终点城市 | 城市名称 / citycode | 可选（**跨城必填**） | 无 |
| `extensions` | 返回结果详略 | `base`（默认）返回基本信息；`all` 返回全部信息 | 可选 | `base` |
| `strategy` | 公交换乘策略 | `0` 最快捷、`1` 最经济、`2` 最少换乘、`3` 最少步行、`5` 不乘地铁 | 可选 | `0` |
| `nightflag` | 是否计算夜班车 | `0` 不计算；`1` 计算 | 可选 | `0` |
| `date` | 出发日期 | 格式示例 `date=2014-3-19`。无需设置预计出发时间时**不要携带此参数** | 可选 | 无 |
| `time` | 出发时间 | 格式示例 `time=22:34`。同上，无需时不要携带 | 可选 | 无 |
| `sig` | 数字签名 | 参考「数字签名获取和使用方法」 | 可选 | 无 |
| `output` | 返回数据格式类型 | `JSON`、`XML` | 可选 | `JSON` |
| `callback` | 回调函数 | 仅在 `output=JSON` 时有效 | 可选 | 无 |

**返回结果关键字段：**

| 名称 | 含义 | 规则说明 |
|---|---|---|
| `status` | 返回状态 | `1` 成功；`0` 失败 |
| `info` | 返回的状态信息 | `status` 为 `0` 时返回错误原因，否则 `OK` |
| `count` | 公交换乘方案数目 | — |
| `route.origin` / `route.destination` | 起点 / 终点坐标 | — |
| `route.distance` | 起点和终点的步行距离 | 单位：米 |
| `route.taxi_cost` | 出租车费用 | 单位：元 |
| `route.transits[].cost` | 此换乘方案价格 | 单位：元 |
| `route.transits[].duration` | 此换乘方案预期时间 | 单位：秒 |
| `route.transits[].nightflag` | 是否夜班车 | `0` 非夜班车；`1` 夜班车 |
| `route.transits[].walking_distance` | 此方案总步行距离 | 单位：米 |
| `route.transits[].segments[].walking` | 此路段步行导航信息 | 见步行方案信息列表 |
| `route.transits[].segments[].bus` | 此路段公交导航信息 | 见公交方案信息列表 |
| `route.transits[].segments[].entrance` / `exit` | 地铁入口 / 出口 | 只在地铁路段有值，含 `name`、`location` |
| `route.transits[].segments[].railway` | 乘坐火车的信息 | 只在地铁路段有值 |

**公交方案信息列表（`bus.buslines[]`）关键字段：**

| 字段 | 含义 | 规则说明 |
|---|---|---|
| `departure_stop` | 此段起乘站信息 | 含 `name`、`id`、`location` |
| `arrival_stop` | 此段下车站 | 含 `name`、`id`、`location` |
| `name` | 公交路线名称 | 如「445路(南十里居--地铁望京西站)」 |
| `id` | 公交路线 id | — |
| `type` | 公交类型 | 如「地铁线路」 |
| `distance` | 公交行驶距离 | 单位：米 |
| `duration` | 公交预计行驶时间 | 单位：秒 |
| `polyline` | 此路段坐标集 | 坐标串，如 `116.481247,39.990704;116.481270,39.990726` |
| `start_time` / `end_time` | 首班车 / 末班车时间 | 格式 `0600` 代表 06:00 |
| `station_start_time` / `station_end_time` | 上车站点首班 / 末班时间 | 同上 |
| `via_num` | 此段途经公交站数 | — |
| `via_stops` | 此段途经公交站点列表 | 含 `name`、`id`、`location` |

---

## 14. URI API：唤起高德导航

> **这是本项目阶段一的导航主路径**。URI API 不属于 JS API，无需加载 JS 脚本，拼 URL 即可（PC 端与移动端通用）。

### 14.1 路径规划 URI（有起点、需要规划路线）

**服务地址：**

```
https://uri.amap.com/navigation
```

**适用终端**：移动端和 PC 端。

**参数说明：**

| 参数名称 | 示例值 | 参数说明 | 是否必选 | 备注 |
|---|---|---|---|---|
| `from` | `116.478346,39.997361,startpoint` | 起点经纬度坐标，格式 `lon,lat[,name]` | 是 | （1）`lon` 表示经度，`lat` 表示纬度；（2）起终点信息不可全为空，起点为空则自动传入用户当前的位置信息；（3）自动传入当前位置功能**只在移动端生效**；（4）`startpoint` 为地点名称，可自定义 |
| `to` | `116.3246,39.966577,endpoint` | 终点经纬度坐标，格式 `lon,lat[,name]` | 是 | （1）（2）（3）同上；（4）`endpoint` 为地点名称，可自定义 |
| `via` | `116.402796,39.936915,midwaypoint` | 途径点经纬度坐标，格式 `lon,lat[,name]`，**最多只支持添加一个途径点** | 否 | 途径点**只在驾车模式下有效** |
| `mode` | `car` | 出行方式：驾车 `mode=car`、公交 `mode=bus`、步行 `mode=walk`、骑行 `mode=ride` | 否 | 缺省 `mode=car`；骑行仅在移动端有效；骑行模式调起客户端仅对高德地图 App V8.0.0 以上版本支持 |
| `policy` | `1` | 当 `mode=car`（驾车）：`0` 推荐策略、`1` 避免拥堵、`2` 避免收费、`3` 不走高速（仅限移动端）。当 `mode=bus`（公交）：`0` 最佳路线、`1` 换乘少、`2` 步行少、`3` 不坐地铁 | 否 | 缺省 `policy=0` |
| `src` | `mypage` | 使用方来源信息 | 否 | 为保证服务质量建议填写 |
| `callnative` | `0` | 是否尝试调起高德地图 App 并在 App 中查看。`0` 不调起，`1` 调起 | 否 | （1）该参数**仅在移动端有效**，需要保证移动设备中安装了高德地图客户端（部分第三方平台内置浏览器无法成功调起，例如微信、QQ）；（2）Android 端通过 webview 实现的浏览器容器需要重写 `WebViewClient` 的 `shouldOverrideUrlLoading` 方法；（3）骑行模式下调起功能仅对高德地图 App V8.0.0 以上版本支持 |

> **本项目实际使用**：`from=<lng>,<lat>,<名称>&to=<lng>,<lat>,<会场名>&mode=car|bus|walk&policy=1&src=mypage&callnative=1`。
>
> **一个必须注意的点**：`coordinate` 参数**只出现在「单点标注」页（§14.2）的参数表，路径规划页的参数表中并没有它**（已逐字核对官方原文）。路径规划页不声明坐标系参数，默认即按高德坐标（GCJ-02）解释，因此本项目在这里**不传 `coordinate`**，只用官方文档化的参数，不依赖未文档化行为。

### 14.2 单点标注 URI（无起点定位，只标会场）

**服务地址：**

```
https://uri.amap.com/marker
```

**适用终端**：移动端和 PC 端。

**场景一：根据经纬度坐标标注地点**

| 参数名称 | 示例值 | 参数说明 | 是否必选 | 备注 |
|---|---|---|---|---|
| `position` | `121.287689,31.234527` | 位置点经纬度坐标，格式 `position=lon,lat` | 是 | `lon` 表示经度，`lat` 表示纬度 |
| `name` | `park` | 用户自定义显示名称 | 否 | — |
| `src` | `mypage` | 使用方来源信息 | 否 | 为保证服务质量建议填写 |
| `coordinate` | `gaode` | 坐标系参数。`coordinate=gaode` 表示高德坐标（gcj02 坐标），`coordinate=wgs84` 表示 wgs84 坐标（GPS 原始坐标） | 否 | **默认为高德坐标系（gcj02）** |
| `callnative` | `0` | 是否尝试调起高德地图 App。`0` 不调起，`1` 调起 | 否 | 该参数**仅在移动端有效** |

**场景二：根据 POI ID 标注地点**（不知道经纬度时，用 `poiid` 替代 `position`）

| 参数名称 | 示例值 | 参数说明 | 是否必选 | 备注 |
|---|---|---|---|---|
| `poiid` | `B0FFFAB6J2` | 被标注地点的 POI ID | 是 | 可在 www.amap.com 搜索该地点，从打开的详情页 URL 中获得 |
| `src` | `mypage` | 使用方来源信息 | 否 | 为保证服务质量建议填写 |
| `callnative` | `0` | 是否尝试调起高德地图 App | 否 | 该参数**仅在移动端有效** |

> **本项目不用 `poiid` 场景**：会场坐标由展商选点产生并落库（`venue_lng`/`venue_lat`），始终有精确经纬度，无需回查 POI ID。

### 14.3 本项目导航唤起决策表

| 场景 | 生成的 URI | 说明 |
|---|---|---|
| 有定位 + 有会场坐标 | `https://uri.amap.com/navigation?from=<lng>,<lat>,我的位置&to=<lng>,<lat>,<会场名>&mode=car&policy=1&src=mypage&callnative=1` | `mode` 按用户选择替换为 `bus` / `walk`；**不传 `coordinate`**（该页无此参数） |
| 无定位（未授权或被拒） + 有会场坐标 | `https://uri.amap.com/marker?position=<lng>,<lat>&name=<会场名>&src=mypage&coordinate=gaode&callnative=0` | 只标会场，不规划路线；`coordinate=gaode` 是此页**已文档化**的参数（§14.2）；面板同时提示「未获取定位，可复制地址后自行导航」 |
| 无会场坐标 | 不生成链接，按钮置灰 | 提示「该会议未设置会场位置」 |

> 两个 URI 的 `coordinate` 处理**不对称**，这是照官方文档来的，不是笔误：`marker` 页有 `coordinate`，`navigation` 页没有。写代码时别为了「看起来整齐」给 `navigation` 也塞一个。

> **不使用 `amapuri://` 私有 scheme**：它在 PC 浏览器无处理器会弹系统对话框，观感差。`uri.amap.com` + `callnative=1` 已能覆盖「装了 App 就唤起、没装就走网页」。

---

## 15. 错误码

高德存在**两套错误码体系**：JS API 侧返回 `info`（字符串），Web 服务侧返回 `infocode`（数字）+ `info`（字符串）。本项目的错误处理必须基于**字符串 `info`** 判断，因为 JS API 不返回数字码。

### 15.1 与本项目直接相关的错误码

| `infocode` | `info` | 含义 | 本项目处理方式 |
|---|---|---|---|
| `10000` | `OK` | 请求正常 | 正常返回数据 |
| `10001` | `INVALID_USER_KEY` | key 不正确或过期 | **ErrorState**：「地图服务密钥配置有误，请联系管理员」（不降级、不空态） |
| `10002` | `SERVICE_NOT_AVAILABLE` | 无权限使用该服务 / 接口路径拼错 | **ErrorState**，并在后端日志打出实际请求 URL 便于排查 |
| `10003` | `DAILY_QUERY_OVER_LIMIT` | 日访问量超限 | **ErrorState**：「地图服务今日配额已用尽，请明日再试」 |
| `10004` | `ACCESS_TOO_FREQUENT` | 单位时间（1 分钟）访问过于频繁 | 后端做**请求节流**（同一 IP 的 `/api/geo/*` 限流），避免打到高德；命中时返回 429，前端 ErrorState |
| `10005` | `INVALID_USER_IP` | IP 白名单未包含服务器出口 IP | **ErrorState**，部署问题，必须显式暴露 |
| `10006` | `INVALID_USER_DOMAIN` | 绑定域名无效 | **ErrorState**（JS API 常见，域名白名单未配好） |
| `10007` | `INVALID_USER_SIGNATURE` | 数字签名未通过 | **ErrorState**（若启用了 `sig` 但算法不对） |
| `10008` | `INVALID_USER_SCODE` | MD5 安全码未通过 | **ErrorState**（`securityJsCode` 配错） |
| `10009` | `USERKEY_PLAT_NOMATCH` | key 与绑定平台不符 | **ErrorState**，典型是「JS API key 拿去调 Web 服务」，本项目**双 key 分离**正是为避免此错 |
| `10011` | `NOT_SUPPORT_HTTPS` | 服务不支持 https | **ErrorState**，需提工单，非本项目可解 |
| `10012` | `INSUFFICIENT_PRIVILEGES` | 权限不足 | **ErrorState**：「当前密钥未开通该服务」 |
| `10013` | `USER_KEY_RECYCLED` | key 已被删除 | **ErrorState** |
| `10026` | `INVALID_REQUEST` | 账号被封禁 | **ErrorState** |
| `20000` | `INVALID_PARAMS` | 请求参数非法 | 后端应在调高德前做参数校验（经纬度范围、精度 ≤ 6 位小数），命中此码视为**后端 bug**，ErrorState + 日志 |
| `20001` | `MISSING_REQUIRED_PARAMS` | 缺少必填参数 | 同上，后端参数校验兜底 |
| `20003` | `UNKNOWN_ERROR` | 其他未知错误 | **ErrorState** |
| `20800` | `OUT_OF_SERVICE` | 规划点不在中国陆地范围 | **ErrorState**：「起点或会场不在服务范围内」 |
| `20801` | `NO_ROADS_NEARBY` | 规划点附近搜不到路 | **ErrorState**：「附近无可用道路，请改用地图 App 导航」 |
| `20802` | `ROUTE_FAIL` | 路线计算失败 | **ErrorState** |
| `20803` | `OVER_DIRECTION_RANGE` | 起终点距离过长 | **ErrorState**：「距离过长，无法规划」 |

### 15.2 关键约定：绝不用错误码冒充空态

| 情况 | 语义 | 呈现 |
|---|---|---|
| `status=1` 且结果数组为空（如 POI 搜索无匹配） | **业务上确实没有数据** | `EmptyState`（灰色，「未找到相关地点」） |
| `status=0`（任意 `infocode`） | **外部服务故障 / 配置错误** | `ErrorState`（红色，含「重试」按钮） |
| 后端未配置 `app.geo.*` | **部署错误** | 后端**启动即失败**（fail-fast），前端根本拿不到该响应 |
| 网络不可达 / 超时 | **外部服务故障** | `ErrorState` |

> 这条约定的意义：`EmptyState` 是合法业务结果，用户看到它不需要重试；`ErrorState` 是故障，必须让用户与运维都能看见。把 `INVALID_USER_KEY` 渲染成「未找到地点」，等于把部署事故伪装成正常业务，是**明令禁止**的做法（用户已在方案评审中明确否决）。

---

## 16. 未抄录的官方文档清单

以下为高德 JS API 2.0 官方文档全部 74 篇中**本阶段未抄录**的部分。抄录与否的唯一标准是：阶段一（会场级导航）是否直接用到。阶段二（2D 馆内地图）用自研 walk 方案，不依赖高德；阶段三（3D）同理。若未来需要，直接按链接查阅。

### 16.1 与本项目定位冲突，明确不用

| 文档 | 链接 | 不用的原因 |
|---|---|---|
| 3D 地图 | <https://lbs.amap.com/api/javascript-api-v2/guide/map/3d-map> | 阶段三的 3D 是**馆内楼层**，用 three.js 自建，与高德的 3D 城市地图无关；混用会让两套坐标与相机体系打架 |
| 世界地图 | <https://lbs.amap.com/api/javascript-api-v2/guide/map/world-map> | 业务只在国内办展 |
| 多语言地图 | <https://lbs.amap.com/api/javascript-api-v2/guide/map/englishmap> | 界面语言由自家 i18n 控制，不需要地图底图换语言 |
| 自定义地图（样式） | <https://lbs.amap.com/api/javascript-api-v2/guide/map/map-style> | 会场地图不需要定制底图配色，用默认样式即可 |
| 高德官方图层 | <https://lbs.amap.com/api/javascript-api-v2/guide/layers/official-layers> | 不需要路况、卫星、路网等业务图层 |
| 第三方标准图层（WMS） | <https://lbs.amap.com/api/javascript-api-v2/guide/layers/wms> | 无第三方 GIS 服务 |
| 使用自有数据添加图层（CanvasLayer） | <https://lbs.amap.com/api/javascript-api-v2/guide/layers/canvaslayer> | 馆内楼层图不走高德，见阶段二 |
| 自定义图层 | <https://lbs.amap.com/api/javascript-api-v2/guide/layers/customlayer> | 同上 |
| 简易行政区图 | <https://lbs.amap.com/api/javascript-api-v2/guide/layers/districtlayer> | 无行政区着色需求 |

### 16.2 覆盖物绘制与编辑（阶段一不需要画图形）

| 文档 | 链接 | 说明 |
|---|---|---|
| 折线 | <https://lbs.amap.com/api/javascript-api-v2/guide/amap-line/poly-line> | 不在自家页面画路线（导航走 URI API，见 §14） |
| 贝塞尔曲线 | <https://lbs.amap.com/api/javascript-api-v2/guide/amap-line/besizer-curve> | 无曲线绘制需求 |
| 贝塞尔曲线编辑插件 | <https://lbs.amap.com/api/javascript-api-v2/guide/amap-line/beziercurve-editor> | 同上 |
| 折线编辑插件 | <https://lbs.amap.com/api/javascript-api-v2/guide/amap-line/line-editor> | 同上 |
| 多边形绘制和编辑 | <https://lbs.amap.com/api/javascript-api-v2/guide/amap-polygon/polygon> | 无面编辑需求 |
| 圆形绘制和编辑 | <https://lbs.amap.com/api/javascript-api-v2/guide/amap-polygon/circle> | 同上 |
| 矩形绘制和编辑 | <https://lbs.amap.com/api/javascript-api-v2/guide/amap-polygon/rectangle> | 同上 |
| 椭圆形绘制和编辑 | <https://lbs.amap.com/api/javascript-api-v2/guide/amap-polygon/ellipse> | 同上 |
| 鼠标工具绘制矢量图形 | <https://lbs.amap.com/api/javascript-api-v2/guide/services/mouse-tool> | 展商只需点选一个点，不需画图形 |
| 鼠标工具距离面积测量 | <https://lbs.amap.com/api/javascript-api-v2/guide/services/mouse-tool-measure> | 同上 |
| 鼠标工具拉框缩放 | <https://lbs.amap.com/api/javascript-api-v2/guide/services/mouse-tool-scale> | 地图自带滚轮缩放 |
| 右键菜单 | <https://lbs.amap.com/api/javascript-api-v2/guide/overlays/context-menu> | 无右键菜单需求 |
| 地图控件 | <https://lbs.amap.com/api/javascript-api-v2/guide/overlays/toolbar> | 用默认控件集即可，不需要自定义控件组合 |

### 16.3 点标记进阶（阶段一只用默认 Marker + 自定义 Marker）

| 文档 | 链接 | 说明 |
|---|---|---|
| 点标记锚点位置 | <https://lbs.amap.com/api/javascript-api-v2/guide/amap-marker/marker-anchor-offset> | 已在 §6 内说明 `anchor`/`offset`，无需单独抄 |
| 圆形标记 | <https://lbs.amap.com/api/javascript-api-v2/guide/amap-marker/circle-marker> | 会场用默认水滴标记即可 |
| 文本点标记 | <https://lbs.amap.com/api/javascript-api-v2/guide/amap-marker/text-marker> | 文字标签放在 InfoWindow 里更清晰 |
| 灵活点标记 | <https://lbs.amap.com/api/javascript-api-v2/guide/amap-marker/elasticmarker> | 无拖拽/动画需求 |
| 海量点标记 | <https://lbs.amap.com/api/javascript-api-v2/guide/amap-massmarker/mass-marks> | 每张地图只有 1 个会场标记 |
| 海量标注 | <https://lbs.amap.com/api/javascript-api-v2/guide/amap-massmarker/label-marker> | 同上 |
| 点聚合 | <https://lbs.amap.com/api/javascript-api-v2/guide/amap-massmarker/marker-cluster> | 同上 |

### 16.4 其他服务插件（业务无关）

| 文档 | 链接 | 说明 |
|---|---|---|
| 站点查询与公交线路 | <https://lbs.amap.com/api/javascript-api-v2/guide/services/bus> | 导航交给高德 App，不需要自己查线路 |
| 行政区查询 | <https://lbs.amap.com/api/javascript-api-v2/guide/services/district-search> | 无行政区数据需求 |
| 天气 | <https://lbs.amap.com/api/javascript-api-v2/guide/services/weather> | 业务无关 |
| 轨迹纠偏 | <https://lbs.amap.com/api/javascript-api-v2/guide/services/grasp> | 无轨迹采集 |
| 距离、长度、面积（几何计算） | <https://lbs.amap.com/api/javascript-api-v2/guide/geometry/geometry> | 无测量需求 |
| 计算线面关系等 | <https://lbs.amap.com/api/javascript-api-v2/guide/geometry/geometry2> | 同上 |
| 坐标系转换（coord_trans） | <https://lbs.amap.com/api/javascript-api-v2/guide/transform/coord_trans> | 本项目只需 `convertFrom`（§12）；`coord_trans` 是批量离线转换工具，非运行时能力 |
| 浏览器辅助函数 | <https://lbs.amap.com/api/javascript-api-v2/guide/utils/browser> | 项目已有自己的工具层 |
| 其他辅助函数 | <https://lbs.amap.com/api/javascript-api-v2/guide/utils/util> | 同上 |
| 插件列表（全量） | <https://lbs.amap.com/api/javascript-api-v2/guide/abc/plugins-list> | 本项目只加载 §8 列出的插件，全量清单无需抄 |
| 地图组成和常用名词 | <https://lbs.amap.com/api/javascript-api-v2/guide/abc/components> | 概念性说明，读 §3 §4 已足够 |
| 覆盖物/图层管理 | <https://lbs.amap.com/api/javascript-api-v2/guide/map/map-layer> | 每张地图只有一个 Marker + 一个 InfoWindow，无批量管理需求 |

### 16.5 入门教程与版本类（内容已被正文章节覆盖）

| 文档 | 链接 | 说明 |
|---|---|---|
| 概述（summary） | <https://lbs.amap.com/api/javascript-api-v2/summary> | 入口页，正文各章节已覆盖其实际内容 |
| 快速上手 | <https://lbs.amap.com/api/javascript-api-v2/getting-started> | §2 已抄录加载方式 |
| 展示地图 | <https://lbs.amap.com/api/javascript-api-v2/tutorails/display-a-map> | §4 已抄录地图创建 |
| 添加点标记 | <https://lbs.amap.com/api/javascript-api-v2/tutorails/add-marker> | §6 已抄录 |
| 添加地图控件 | <https://lbs.amap.com/api/javascript-api-v2/tutorails/add-plugin> | §8 已抄录插件加载 |
| 添加多边形 | <https://lbs.amap.com/api/javascript-api-v2/tutorails/add-polygon> | 不画多边形 |
| 搜索地点 | <https://lbs.amap.com/api/javascript-api-v2/tutorails/search-poi> | §10 已抄录 |
| 规划路线 | <https://lbs.amap.com/api/javascript-api-v2/tutorails/car-dir> | §13 已抄录 |
| 展示图层 | <https://lbs.amap.com/api/javascript-api-v2/tutorails/display-a-layer> | 不用图层 |
| JS API 结合 React 使用 | <https://lbs.amap.com/api/javascript-api-v2/guide/abc/amap-react> | 本项目是 Vue |
| JS API 结合 Vue 使用 | <https://lbs.amap.com/api/javascript-api-v2/guide/abc/amap-vue> | 官方给的示例极简（只有挂载/销毁），本项目需按方案 §5 自己封装 `useAmap` 组合式函数，实现更完整 |
| 参考手册（完整 API 索引） | <https://lbs.amap.com/api/javascript-api-v2/documentation> | 类/方法/事件的完整索引，按需查；本文只抄项目实际调用的成员 |
| 升级指南（1.x → 2.0） | <https://lbs.amap.com/api/javascript-api-v2/update> | 本项目从零接入 2.0，无升级包袱 |
| 更新日志 | <https://lbs.amap.com/api/javascript-api-v2/changelog> | 排障时再查 |
| skill 使用教程 | <https://lbs.amap.com/api/javascript-api-v2/skill> | 面向 AI 辅助编码的说明，非接口文档 |

### 16.6 Web 服务 API 未抄录部分

已抄录：输入提示（`/v3/assistant/inputtips`，见 §10.2）、地理编码/逆地理编码（`/v3/geocode/geo`、`/v3/geocode/regeo`，见 §9）、步行/驾车/公交路径规划（见 §13）、错误码（见 §15）。

未抄录但可能后续用到的：

| 文档 | 链接 | 说明 |
|---|---|---|
| IP 定位 | <https://lbs.amap.com/api/webservice/guide/api/ipconfig> | 后端若要做「无 GPS 时的城市级兜底定位」可用；当前设计用浏览器定位，失败即提示，不引入 |
| 关键字搜索（POI） | <https://lbs.amap.com/api/webservice/guide/api/search> | 展商选点走输入提示已够；若将来要做「按关键词列出候选会场」再抄 |
| 周边搜索 | <https://lbs.amap.com/api/webservice/guide/api/search#around> | 无需求 |
| 多边形搜索 | <https://lbs.amap.com/api/webservice/guide/api/search#polygon> | 无需求 |
| ID 查询 | <https://lbs.amap.com/api/webservice/guide/api/search#id> | 无需求 |
| 静态地图 | <https://lbs.amap.com/api/webservice/guide/api/staticmaps> | 若详情页想放一张不带交互的会场缩略图可用；当前直接嵌 JS 地图 |
| 坐标转换（Web 服务） | <https://lbs.amap.com/api/webservice/guide/api/convert> | 与 JS 侧 `convertFrom` 等价，本项目在 JS 侧转换 |
| 批量请求接口 | <https://lbs.amap.com/api/webservice/guide/api/batch> | 无批量需求 |

> **URI API 说明**：URI API 独立于 JS API 与 Web 服务，官方入口在 <https://lbs.amap.com/api/uri-api/guide/travel/route>（路径规划）与 <https://lbs.amap.com/api/uri-api/guide/mobile-web/point>（单点标注），本文 §14 已完整抄录这两篇的可用参数。URI API 其余文档（如 `amapuri://` 私有 scheme 唤起、Android/iOS 原生唤起）本项目不用，故不抄录。

---

## 附录 A：本项目集成检查清单

开发阶段一前，逐项确认：

| # | 检查项 | 判定方式 |
|---|---|---|
| 1 | 后端 `.env` 中 `GEO_JS_KEY` / `GEO_SECURITY_CODE` / `GEO_WEB_KEY` 三项均已填（对应配置项 `app.geo.js-key` / `app.geo.js-security-code` / `app.geo.web-key`） | 缺任意一项，Spring Boot 启动直接抛 `IllegalStateException` 退出（`GeoApi` 的 `@PostConstruct` 校验） |
| 2 | `.env` 已被 `.gitignore` 排除 | `git check-ignore -v .env` 有输出 |
| 3 | 前端能从后端拿到 JS key（通过 `GET /api/geo/config`），而非硬编码在 `.env` 前端文件里 | 全局搜索 `key=` 无硬编码命中 |
| 4 | 高德控制台为该 JS key 配置了域名白名单（含 `localhost` 与生产域名） | 浏览器控制台无 `INVALID_USER_DOMAIN` |
| 5 | Web 服务 key 的平台类型是「Web服务」，不是「Web端(JS API)」 | 调 `/api/geo/geocode` 不返回 `USERKEY_PLAT_NOMATCH` |
| 6 | 会场表已加 `venue_lng` / `venue_lat` / `venue_address` 列 | `Upgrade.java` 的 `column()` 已执行，`DESC events` 可见 |
| 7 | 前端三态组件覆盖了「配置错误」「服务故障」「业务无数据」三种情况，且视觉可区分 | 手工把 `GEO_WEB_KEY` 改错，确认页面显示红色 ErrorState 而非空态 |
