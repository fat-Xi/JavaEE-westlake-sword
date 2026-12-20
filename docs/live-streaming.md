# 举办方直播与议程回放

举办方在浏览器中分享画面。Spring Boot 核对会议归属和议程时间，将浏览器的 WebRTC 信令转发给 SRS。SRS 将视频转为 HLS，平台对播放列表和每个分片再次校验权限。

## 本机启动

启动 MySQL 后，在项目根目录运行 SRS 和 Spring Boot。

~~~powershell
docker compose -f infra/srs/compose.yml up -d
mvn spring-boot:run
~~~

另开一个 PowerShell，在项目的 `web` 目录启动 Vite，再访问 `http://127.0.0.1:5173`。

~~~powershell
pnpm install --frozen-lockfile
pnpm dev
~~~

## 角色操作

- **举办方**进入「我发布的会议」，打开本人已审核通过的会议，从「直播和回放」进入议程工作台。开播前可选推流画质、屏幕共享或摄像头。共享屏幕时可叠加摄像头小窗，直播中可调整小窗和切换麦克风。点击「结束直播」并确认后，工作台保留本场直播的起止时间、时长和弹幕。回放支持上传 20 MB 以内的 MP4 或 WebM。
- **参会者**报名通过后，在会议的「直播与回放」栏目观看并发送本场弹幕。收到直播结束提示后，可在同一栏目查看已发布的回放。
- **管理员**在「直播审查」选择会议及议程，进入直播间查看画面、弹幕和历史记录。开播、关播和回放上传接口只对所属举办方开放。

首次信号接入后，SRS 还需生成 HLS 分片。参会页面的媒体栏目约每 5 秒更新状态。请用本机地址或 HTTPS 打开举办方工作台，屏幕共享和摄像头需要举办方在浏览器弹窗中授权。

| 推流画质 | 分辨率上限 | 帧率上限 | 视频码率上限 |
|---|---|---|---|
| 省流 480p | 854 × 480 | 15 fps | 600 kbps |
| 标准 720p（默认） | 1280 × 720 | 20 fps | 1.2 Mbps |
| 高清 1080p | 1920 × 1080 | 24 fps | 2.5 Mbps |

档位作用于当前议程的推流及观众看到的同一画质。修改档位需要重新开播，实际画面尺寸取决于共享源的大小和宽高比。

## 环境变量

| 变量 | 本机默认值 | 用途 |
|---|---|---|
| `SRS_HTTP_URL` | `http://127.0.0.1:18080` | Spring Boot 读取 SRS 的 HLS 资源 |
| `SRS_API_URL` | `http://127.0.0.1:1985` | Spring Boot 转发直播信令及查询状态 |
| `SRS_RTC_BIND` | `127.0.0.1` | Docker 在宿主机监听 WebRTC 的 UDP 和 TCP 8000 |
| `SRS_RTC_CANDIDATE` | `127.0.0.1` | SRS 告知浏览器的媒体连接地址 |

跨机器开播时，需要用 HTTPS 提供平台页面，将 WebRTC 的 UDP 与 TCP 8000 绑定到受控网络，并设置发布端可访问的 SRS 地址。本机试播如遇媒体连接超时，可用独立的桌面 Edge 或 Chrome 打开开播页。HLS 媒体口和管理 API 保留在私网，观众通过平台登录会话播放。

## 接口

| 接口 | 用途 |
|---|---|
| `GET /api/talks/{id}/live/status` | 举办方或管理员查看直播状态 |
| `POST /api/talks/{id}/live/publish` | 该议程举办方协商浏览器推流会话 |
| `PUT /api/talks/{id}/live/publish` | 举办方确认连接，开放参会观看 |
| `DELETE /api/talks/{id}/live/publish` | 举办方结束本次推流并关闭观看 |
| `GET /api/events/{id}/media` | 报名通过的参会者读取议程媒体状态 |
| `GET /api/events/live` | 获取活动列表中的直播标记 |
| `GET /api/talks/{id}/live/messages` | 读取当前直播的弹幕 |
| `POST /api/talks/{id}/live/messages` | 报名通过的参会者或所属举办方发送当前直播弹幕 |
| `GET /api/talks/{id}/live/records` | 所属举办方与管理员查看历史直播记录 |
| `GET /api/talks/{id}/live/records/{recordId}/messages` | 所属举办方与管理员查看指定场次的弹幕 |
| `GET /api/talks/{id}/live/index.m3u8` | 经过权限校验的 HLS 播放列表 |
| `GET /api/talks/{id}/live/talk-{id}-{seq}.ts` | 经过权限校验的 HLS 分片 |
| `POST /api/talks/{id}/replay` | 该议程举办方上传回放 |
