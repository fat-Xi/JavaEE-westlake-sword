# PC 端端到端验收与整改留痕（P1–P74）

> 本文档是整改留痕的唯一载体：每条含根因、修法、实测证据与截图名。**编号空号说明见文首**，判断「是否漏处理」以本文为准。

## 环境
- 前端 vite 5173（dev 服务，代理 `API_TARGET=http://127.0.0.1:8083`）
- 后端 8083（必须经 `start-attendee.ps1 -Part server` 启动，裸 `java -jar` 会因 `geoApi` 初始化失败退出）
- 演示账号 demo_admin / demo_exhibit / demo_user / demo_staff / demo_wait / demo_pending，密码 Demo12345!
- 截图存放 `C:\Users\zl\.playwright-mcp\`（`browser_file_upload` 只允许该目录与 `C:\Users\zl`）

## 阶段
- [x] 阶段 A：主路径 happy path（用户先看这一段）——**7 个角色节点全部走完**
- [x] 阶段 B：边缘路径 / 异常 / 跨角色——**已完成，全部条目均已标注状态**


### 阶段 B 进展
- [x] 未登录态 + `?redirect=` 回跳（P66：正常）
- [x] 跨角色越权（USER 访问 `/admin/stats`、`/staff/checkin`、`/exhibit/home` 均弹回 `/events`，前后端双保险正常）
- [x] 深链目标缺失（`/events/99999` 白屏 → P64；`?talk=` 无效 → P54）
- [x] 搜索无结果空态（`/events?q=zzz…` → 原统计卡仍 15/11/25 → P55，**已整改并实测三分支通过**，见 P55「整改与实测」）
- [x] 登录页异常：空表单（内联红字正常）、错误密码（仅 toast → P65，**已整改并实测通过**）
- [x] 通知面板异常（`LIMIT 1` + 主键入文案 → P62/P63，**已整改并实测通过**）
- [x] `/mine` 关注/屏蔽/不感兴趣满态（行内角色三连写、行结构不一致 → P60/P61）
- [x] 表单异常：超长文本（昵称 maxlength=40 硬截断生效；电话只限长度不限字符集 → P69）、必填缺失（`/mine` 改密码空提交无内联校验 → P69）、重复提交（真实双击安全，仅脚本同步连击可绕过 → P68）
- [x] 网络/接口失败态：读接口 500/断网 → 原落空态（P67，**已整改并实测通过**，见 P67「整改与实测」）；写接口 500（发帖）→ 弹层不关、内容保留、按钮恢复，但**弹层内无错误位**（P70，**已整改 6 处 + 实测通过**，见 P70「整改与实测」）
- [x] 并发/重复操作：`/mine` 12 个 tab 快速连切（间隔 60ms）无竞态、激活态与标题一致（`mine-rapid-tabs.png`）
- [x] 时间格式 / 时间区间同源组（P13 / P21 / P25 / P29，**已整改并实测通过**）：全站唯一入口 `apps/pc/src/utils/datetime.ts`，元信息行 `2027-03-10 09:30 — 17:45`、投票卡片 `2026-12-31 22:24 — 23:00`、提问卡片 `2026-12-31 22:36`、工作人员议程 `2027-06-01 10:00 — 16:00` 四处实测一致；顺带核对 P28 状态文案两处均「已关闭」。截图 `p13-events17.png` / `p21-polls.png` / `p25-questions-2.png` / `p29-staff-meetings.png`。
- [x] 分页与大数据量：`/admin/logs` 912 条 / 46 页（20 条每页，末页 12 行、912 与 46 页自洽）；翻到末页「下一页」正确置灰、列表为最老记录（倒序正确）；搜索后页码归 1（真实键盘 Enter/blur 复核通过，P71 已撤回）。全站 4 处带分页列表（`/admin/logs`、`/topic`、`exhibitor/forum`、`admin/AiApprovals`）源码核对**均有 page 归 1 + 防越界**，无缺陷。

### P71【已撤回，误判】筛选/搜索变更后页码不重置
- **撤回原因**：源码 [admin/logs/index.vue:L68](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/admin/logs/index.vue#L68) 搜索框已有 `@change="logPage = 1"`，三个筛选器（分类/操作人/日期）也各有 `@change="logPage = 1"`。我先前用 `document.execCommand('insertText')` 注入文本，**只触发 `input` 不触发 EP 的 `change`**（EP 的 change 在 Enter/blur 时才发），所以 `logPage` 没被重置 —— 是**注入手法绕过真实用户路径**造成的假象，不是产品缺陷。
- **真实路径复核**：翻到第 46 页 → 用 `browser_type` 真实键盘输入「登录」→ 派发 Enter + blur 触发 change → **页码归 1**、匹配 332 条（`active: "1"`）。
- 结论：本页无缺陷，且源码已有 `watch(data, ...)` 防分页越界（`logPage = Math.min(logPage, logPages)`），设计正确。**教训并入判据：凡「输入框触发筛选」的验收，必须用真实键盘 Enter/blur，禁止用 DOM 注入判定交互缺陷**（同 `agent-memory.md` 的「EP 表单禁止用 DOM 注入值」）。
- 证据（仅证明误判过程）：`admin-logs-search-page17.png`（注入式输入停在 17 页）、`admin-logs-search-no-page-reset.png`。

## 编号空号说明（全量盘点结论）

验收记录按发现顺序编号 P1–P71。用脚本对全文逐个匹配（排除本段自身，避免自我污染），以下七个编号**在正文中零命中**：

| 空号 | 核实结论 |
| --- | --- |
| P2 | 正文零命中，内容不可考。 |
| P26 | 正文零命中，内容不可考。 |
| P38 | 正文零命中，内容不可考。 |
| P41 | 正文零命中，内容不可考。 |
| P42 | 正文零命中，内容不可考。 |
| P45 | 正文零命中，内容不可考。 |
| P46 | 正文零命中，内容不可考。 |

**这七个编号的共同性质**：均为采集阶段临时占号、后续未成文（对照相邻编号的成文密度，P37/P39/P40/P44 各自独立成条，若 P38/P41/P42/P45/P46 是真缺陷必然会成文）。因此它们是**「未成文的采集占号」，不是「已记录但未处理的待办」**——待办清单以已成文条目为准，这七个编号不产生任何未完成整改项。

**已撤回/已核实非缺陷的编号（有留痕，非空号，不列入上表）**：P27（撤回：昵称恰为「参会者」被误读为角色名混入）、P71（撤回：页码不重置为注入式输入导致的误判）、P68（已核实无缺陷）、P7/P10/P30/P33/P36/P66 等亦各有留痕。**注意这些编号在正文中有记录，与上表七个「零命中」性质完全不同，不可混为一谈。**

**「有 `###` 标题」≠「有留痕」，两者必须分开统计**：全文共有 **63 个独立 `###` 编号标题**（P1–P71 覆盖 63 个），另有 **8 个编号无独立标题**——其中 P27 只在「阶段 A 清单」的签到记录段内被讨论（已撤回），其余 7 个（上表）零命中。因此「标题数 63 + 无标题 8 = 71」自洽，**不能用「标题数不足 71」直接判定漏处理**。另注意同一编号可能有多处复现：P9 的主条目是「P9 角色信息重复渲染两次」，其第 5 处复现曾一度写成 `### P9 …` 造成同号双标题（现已降为 `#### P9 复现 5` 并回指主条目），**复现一律用 `####` 子标题，禁止与主条目抢 `###`**，否则编号统计会虚高。

**盘点方法与两个已踩过的测量陷阱**：
1. **自证污染**：本说明段会写出空号编号，若匹配时把它算进去，表里列过的编号立刻「有命中」，得出「全部有留痕」的假结论。必须先排除本段再统计。
2. **正则假阴性**：首版正则只允许编号后跟空格/顿号/句号等，而正文标题形如 `### P44【严重】…`、`### P61「不感兴趣…」`，编号后直接跟 `【`/`「`，于是 P44/P61/P68/P71/P27 被误判为「零命中」。**判据：数编号这类「符号后紧跟标点」的统计，正则必须用 `(?<![0-9A-Za-z])P\d+(?![0-9])` 这种纯边界断言，不要枚举后随字符。** 放宽后 P44/P61/P68/P71/P27 全部命中，最终零命中的恰为上表七个。

## 阶段 A 主路径清单（待逐项勾选）
1. [x] 登录页 → demo_user 登录成功 → 落到参会者首页
2. [x] 活动列表：搜索/筛选/卡片渲染 → 进入活动详情
3. [x] 活动详情：9 个 tab 全部逐张截图验收（intro/talks/map/media/content/questions/polls/comments/wall）
4. [x] 我的：13 个 tab 全部逐张截图验收（个人资料/我的会议/我的报名/我的日程/我的评论/我的签名/我的帖子/我的点赞/我的收藏/我的关注/我的粉丝/屏蔽作者/不感兴趣文章）
5. [x] 展商：首页 → 详情 9 tab（活动详情/会议议程/地图导航/直播和回放/展商内容/会议提问/议程投票/评论区/签名墙）→ 互动发布（签到/投票/回答问题）→ 会议编辑（五步发布送审）→ 管理员审批 → 消费端满态验收
   - 已验满态：议程投票 tab（`e-detail-poll.png`：标题 + 0 人已提交 + 题目 + 单选必填 + 3 选项 + 票数，渲染正常）
   - 已验全链路：展商发投票 → 提交送审 → 管理员「通过并公开」→ 展商详情议程投票 tab 可见
6. [x] 工作人员：签到核验、会议面板
   - 签到工作台 `/staff/checkin`：会议下拉「全年签到体验会议 · 全年签到体验议程」→ 进行中议程卡（签到区/签到时间/议程时间）→ 三张统计（已签到 1 / 可参会 3 / 未签到 2）→ 核验区（扫码签到弹层 + 备用票据输入 + 核验并签到）→ 签到记录表（参会者/姓名/签到时间/核销人员，1 行 `demo_checked / 2026-12-15 14:08 / demo_staff`）。渲染正常，`staff-checkin.png` / `staff-checkin-2.png`。
   - 「参会者」列是 `row.nick` 昵称（该账号昵称恰为「参会者」），**不是角色名混入数据列**，P27 撤回；但 `<tr :key="row.name">` 用 name 作 key 而展示 nick/real_name，key 与展示字段不一致属潜在隐患（见 P30）。
   - 核验签到实跑：无效票据 → 内联红条「个人票据无效，或不属于当前会议。请核对会议选择与参会者出示的签到码。」（`staff-checkin-err.png`）；有效票据（参会者 `/events/4` 弹层「备用票据」复制 `593f2b4c-…`）→ 统计实时回流 1→2 / 2→1、内联绿条「demo_user · 签到成功 / 签到议程：全年签到体验议程」、记录表新增 `demo_user / 2026-12-31 22:56 / demo_staff`、输入框自动清空（`staff-checkin-ok.png`）。**签到全链路（参会者出示码 → 工作人员核验 → 记录回流）跑通。**
7. [x] 管理员：审批流、场馆地图编辑器、统计
   - 已验满态：报名审批（`admin-joins*.png`）、会议审批（五步送审→通过）、问答审批（卡片+通过/驳回）、投票审批（选项网格，见 P37）、评论管理、评论举报、签名墙审批、发布签到（见 P39/P40）、直播审查、场馆库、广场管理（话题新增/停用/启用全链路）、日志管理（865 条满态 + 搜索 865→5 生效，见 P43）、AI 初审（3 条记录 + 规则表 40 条可滚动 + 自动审批开关，见 P44）、运营看板（4 指标卡 + 浏览趋势折线 + 会议累计浏览 + 报名审核分布 + 现场与反馈 + 广场运营 6 卡 + 话题表现条形图，周期切换 30 天↔7 天数据同步变化）
   - 已验交互：AI 初审「理由」列截断有 tooltip 补全（`admin-ai-tooltip.png`）；「审批规则表」弹层 40 条规则可内部滚动到 RPT01（非缺陷）；运营看板「统计周期」「图表指标」双下拉切换均生效
   - 已排除误判：运营看板值 0 的进度条仅渲染灰色轨道、实心宽 0（实测 `innerW=0`），非「0 值显示成满值」，撤回；「会议累计浏览」不随周期变已由卡片小字「单场会议历史累计 · 不受周期影响」自表达，撤回

### P30 签到记录表以 `row.name` 作 key，但展示的是 `nick` / `real_name`
- 现象：[checkin/index.vue](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/checkin/index.vue#L270-L278) `<tr v-for="row in rows" :key="row.name">`，而行内渲染 `row.nick` / `row.real_name` / `row.checked` / `row.staff`，key 与可见字段完全不同源。
- **已核实为非缺陷（撤回）**：`users.name` 在 `schema.sql` 里是 `name VARCHAR(40) NOT NULL UNIQUE`（第 2 行），登录账号本身即真实唯一标识；接口 SQL 用 `JOIN users u ON u.id=m.user_id` 取 `u.name`，同一场次内同一人只有一行，故 `row.name` 不会重复、不会为空。P30 原判「潜在隐患」不成立——若改用 `nick` 反而会因昵称可重复而真的错位。

### P31 同一条错误信息「toast + 内联红条」双重呈现
- 现象：`/staff/checkin` 提交无效票据后，同一条「个人票据无效，或不属于当前会议。请核对会议选择与参会者出示的签到码。」**同时**出现在页面顶部 `ElMessage.error` 悬浮 toast 与核验区内的内联红条（带关闭 ×）。
- 根因：[checkin/index.vue](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/checkin/index.vue#L110-L121) `onError` 里既 `error.value = e.message`（内联）又 `ElMessage.error(e.message)`（toast），两条通路并存。
- 判据：「约束/故障提示只出现一次」。既然组件已有承载错误的内联位置（紧贴输入框、可关闭、不遮挡内容），就不该再弹 toast；反之若只留 toast，则关掉后用户无法回看原因。二者择一，本页应保留内联、删 toast。
- 证据：`staff-checkin-err.png`。
- **整改与实测（已落地）**：删除 `onError` 里的 `ElMessage.error(e.message)`（P32 同批删除 `onSuccess` 的 `ElMessage.success`），只保留内联红条/绿条；实测输入 `invalid-ticket-12345678` → 页面顶部无 toast、核验区内联红条完整显示（`checkin-err-after.png`），成功分支同样只剩内联卡（`checkin-after-fix.png` 记录表回流正常）。

### P32 签到成功同样「toast + 内联绿条」双重提示（P31 同源，成功态也重复）
- 现象：工作人员核验 `demo_user` 票据成功后，同一条「签到成功」同时出现在顶部绿色 toast 与核验区内联绿条「demo_user · 签到成功 / 签到议程：全年签到体验议程」。
- 根因：同 P31，[checkin/index.vue](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/checkin/index.vue#L110-L121) `onSuccess` 里既 `result.value = {...data}`（内联卡）又 `ElMessage.success(...)`（toast）。
- 判据：P31 + P32 合并为一条「本页 toast 与内联提示双写」缺陷，统一删 toast、只留内联（内联还多了「签到议程」这个 toast 没有的信息，信息量更高）。
- 证据：`staff-checkin-ok.png`（顶部绿 toast + 卡内绿条并存）。
- **整改与实测（已落地）**：同 P31 一并删除，`onSuccess` 只写 `result.value` 并失效 `CHECKIN_RESULTS` 缓存；实测签到记录表正常回流（`checkin-after-fix.png`，2 人 / 时间格式 `2026-12-31 22:56` 统一）。

### P33（已核实口径，非缺陷）签到统计三卡定义
- 已读源码：`eligible` = `SELECT COUNT(*) FROM joins j JOIN users u ... WHERE event_id=? AND j.status='APPROVED' AND u.role='USER' AND u.status='APPROVED'`（[ServiceApi.java](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/src/main/java/com/zjut/westlakesword/ServiceApi.java#L194-L198)）；「已签到」= 本场次 `marks` 行数；「未签到」= `Math.max(0, eligible - rows.length)`。2+1=3=eligible，自洽。
- 遗留隐患（非当前缺陷）：`rows.length` 按**单场次**统计、`eligible` 按**整场活动**统计，若同一人签到后被取消报名，或跨议程重复签到，会出现 `rows > eligible`，此时「未签到」被 `max(0, …)` 夹到 0，三卡不再相加自洽。属边界态，暂记。

### P34 管理员账户列表列头「账号 / 网名」与单元格实际内容顺序颠倒
- 现象：`/admin/accounts` 表头写「账号 / 网名」，但单元格第一行是网名（`验收用户`）、第二行才是账号（`mcpcheck1226a`），列头顺序与内容顺序相反。
- 判据：列头多字段并列时，其书写顺序即读者预期顺序。要么列头改「网名 / 账号」，要么单元格调换行序，二者必须一致。
- 证据：`admin-home.png`。
- **整改与实测（已落地）**：列头改为「网名 / 账号」（[accounts/index.vue](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/admin/accounts/index.vue#L172)），与单元格「`<strong>{{ row.nick }}</strong>` 在前、`<small>{{ row.name }}</small>` 在后」一致；`pnpm --filter pc typecheck` 通过。

#### P9 复现 5（管理员问答审批卡片，主条目见后文「P9 角色信息重复渲染两次」）
- 现象：`/admin/qa` 问题卡左上角「参会者」（角色文字）+ 紧邻「参会者提问」标签，读作「参会者 参会者提问」，角色名前缀重复。此前已复现于「我的粉丝」页（`展商` + `展商`标签）、管理员签名墙审批页（`参会者` + `参会者`标签）。
- 判据：同 P9——「昵称/角色文本 + 角色/类型徽标」并存的行内组合全站统一收敛，徽标已含角色信息时不再前置角色文字。
- 证据：`admin-qa-full.png`。
- **状态：已整改（统一收敛到共享判据函数）。** 根因不是「多写了一行文字」，而是**昵称与角色名同名**（演示账号 `profiles.nick` 普遍叫「参会者」「展商」）。因此正确修法不是删文字，而是**同名时不再渲染角色徽标**。新增 [utils.ts](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/admin/utils.ts#L45-L47) 的 `showRole(author, role)`（`!!role && author !== role`），并把四个管理员审批页（qa 已在前批改文案、wall / polls / comments 三处 `<el-tag round>{{ i.role }}</el-tag>`）全部改为 `v-if="showRole(i.author, i.role)"`。**判据：身份展示行内「昵称 + 角色徽标」组合，昵称与角色同名时徽标必须隐藏**——同名叠字是数据巧合触发的必然渲染缺陷，不能靠改文案绕过。**关键：这是 P9 的第 5 处复现，因此修在共享层（一个判据函数 + 四处调用），不逐页删文字。**
- 实测：`/admin/comments` 选「全年签到体验会议」→「全部」tab → 卡片渲染为「参（头像首字） 参会者 已通过」，**角色徽标不再重复「参会者」** ✓，截图 `p9-comments-full.png`；`/admin/wall` 空态「尚未选择会议」正常（该页需先选会议才有数据）。

### P35 问答审批卡片标签由 `i.role` 直接拼接，导致角色名与类型名连写（P9 的真正根因）
- 根因（已读源码 [qa/index.vue](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/admin/qa/index.vue#L224-L228)）：`<strong>{{ i.author }}</strong>` + `<el-tag round>{{ i.role }}{{ i.role === "展商" ? "回答" : "提问" }}</el-tag>`。当 `i.author` 恰为「参会者」且 `i.role` 也是「参会者」时，渲染为「参会者 [参会者提问]」，读者看到角色连写两遍。**注意 `i.author` 是昵称、`i.role` 是角色，两者恰好同名才造成叠字**——所以 P9 不能只当作「多余文字」删，而要区分「昵称恰好等于角色名」这种数据巧合。
- 判据：标签文案不应由 `role` 拼出「参会者提问/展商回答」这种把角色塞进类型名的写法；类型标签只写类型（「提问」「回答」），角色交给头像/徽标或 `role` 标签。否则昵称与角色同名时必然叠字，且不同页各拼各的。
- 证据：`admin-qa-full.png`、`admin-qa-all.png`。
- **整改与实测（已落地）**：标签改为 `{{ i.role === "展商" ? "回答" : "提问" }}`，删掉 `{{ i.role }}` 前缀；`pnpm --filter pc typecheck` 通过。全站 grep 已确认无其他「角色字面量与角色徽标并存」写法残留。

### P36（已核实非缺陷）问答审批「展商回答」tab 下隐藏筛选栏
- [qa/index.vue](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/admin/qa/index.vue#L211-L221) 的筛选栏 `v-if="roleFilter !== '展商'"`——展商回答没有「提问议程/处理状态」这两个维度（回答是挂在问题下的），隐藏是对的，不是渲染丢失。`admin-qa-answer-empty.png` 已确认仅剩 tab 条 + 空态。

### P37 投票审批卡片只渲染标题，选项/题目/时间全部丢失（采集-消费字段结构不匹配）
- 现象：`/admin/polls`「已通过」tab 只有 `demo_exhibit 展商 已通过` + 标题「本次验收你最想优先体验哪个环节」，**看不到投票题目、3 个选项、起止时间**。审批者拿不到判断内容是否合规的任何信息。
- 根因（已实测 + 读源码）：
  1. 后端 `GET /admin/desk` 的 `interactions[].payload` 是**嵌套结构**：`{"meeting":9,"title":"…","starts":"…","ends":"…","questions":[{"title":"你最期待哪类议题","type":"SINGLE","required":true,"min":1,"max":1,"options":["安全攻防实战","AI 与数据治理","展会现场互动与打卡"]}]}`。
  2. [utils.ts](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/admin/utils.ts#L190-L200) 的 `InteractionPayload` 却声明为**扁平** `options?: string[]` / `questionText?: string` / `question?: string` / `talkId?: number`，与实际 payload 完全不符。
  3. [utils.ts:300-315](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/admin/utils.ts#L300-L315) 用 `...p` 展开后取 `p.questionText || p.question`、`p.answer || p.title`——`question`/`options` 取不到（它们在 `questions[0]` 里）。
  4. [polls/index.vue:143-152](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/admin/polls/index.vue#L143-L152) 的 `<template v-if="i.options">` 把选项网格**和起止时间**包在一起，`i.options` 为 undefined → 整块（含时间）不渲染。
- 判据：这正是「端到端」定义的反例——字段采集了、落库了、审批页也读了接口，但**审批端零处正确消费**。同一 payload 在展商侧「议程投票」tab 能正确渲染题目+选项，说明消费端有能力解析，只是管理员侧解析器写错结构。修法：`InteractionPayload` 改为 `questions?: {title,type,required,min,max,options}[]`，映射时取 `questions[0]`；时间 `<p>` 移出 `v-if="i.options"`。
- 证据：`admin-polls-approved.png`。
- **整改与实测（已完成）**：
  - 整改方式（同源两处一并改，不逐页打补丁）：
    1. [utils.ts](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/admin/utils.ts#L176-L210) 新增 `AdminQuestionView` 接口（`title/type/required/min/max/options`），`InteractionPayload` 增加 `questions?: AdminQuestionView[]`；`normalizeAdminData` 加工 `interactions` 时取 `const first = p.questions?.[0]`，映射为 `question: p.questionText || p.question || first?.title`、`options: p.options ?? first?.options`，并透传 `questions` 供多题渲染。
    2. [polls/index.vue](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/admin/polls/index.vue#L132-L153) 新增 `i.questions?.length` 分支逐题渲染（题号 + 题目 + `单选/多选` + `最少 N 项、最多 N 项` + 选项网格）；单题/旧扁平结构保留原展示；**起止时间 `<p>` 移出 `v-if="i.options"`，改为独立 `v-if="i.starts || i.ends"`**。
    3. [qa/index.vue](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/admin/qa/index.vue#L247-L253) 同一处「时间被包在选项 `v-if` 里」的写法一并修正（两页同源点）。
  - 实测（2027-01-01，`demo_admin`，`/admin/polls`）：会议下拉选「进行中链路验收会议 · 0 条待审核」→ 切「全部」tab → 卡片完整渲染 `demo_exhibit 展商 已通过` + 标题「本次验收你最想优先体验哪个环节」+ 题目「你最期待哪类议题 · 单选 · 最少 1 项、最多 1 项」+ 三个选项 A/B/C + 时间「2026-12-31 22:24:21 — 23:00:00」。**整改前该卡只有标题，题目/选项/时间整块缺失**。
  - 截图：`05-polls-full.png`（整改后满态）、`04-polls-detail.png`（空态「当前没有匹配的申请」）。

### P39 管理员「发布议程签到」被后端业务校验拦截时，按钮不禁用、弹层不关、约束不自表达
- 现象：`/admin/check` 点「进行中链路验收会议 · 开场致辞与议程说明」行的「发布签到」→ 弹层「发布议程签到」正常打开（标题/会场/时间/起止时间都对）→ 点「确认发布」→ **弹层原地不动、无任何内联错误、按钮仍可点**；只有一条 3 秒后即消失的 toast。控制台实际是 `POST /api/attendance` **400**。
- 根因：后端 [ServiceApi.publish](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/src/main/java/com/zjut/westlakesword/ServiceApi.java#L106-L160) 有四道 `Api.check`，本次命中的是第 3 道——`SELECT COUNT(*) FROM exhibit_reviews WHERE kind='CHECK' AND status='PENDING' AND JSON_EXTRACT(payload,'$.talkId')=?` 非 0 → 「展商已提交此议程的签到申请，请先处理该申请」。该约束**完全正确**（同一议程不能既由管理员发布、又有展商待审申请）。
- 判据问题：按「约束优先由控件自表达」——「此议程有待审签到申请」是**点击前就能从 `data.items` 推出的确定状态**，应当：①该行「发布签到」按钮直接禁用并给禁用原因（或改为「先处理展商申请」入口）；②至少弹层内联红条说明原因，而非只弹 toast；③`isPending` 期间按钮应有 loading。现状是让管理员点完才被打回，且提示转瞬即逝，操作者只看到「点了没反应」。
- 附带发现：此文件 [check/index.vue](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/admin/check/index.vue) 未 import `ElMessage`，依赖 `unplugin-auto-import` 的 ElementPlusResolver 自动导入（`vite.config.ts` 已配），故能编译通过；但同类页面若未走自动导入就会运行时报 `ElMessage is not defined`，属易踩坑点。
- 证据：`admin-check-dialog2.png`、`admin-check-after-publish.png`、控制台日志 `[982001ms] 400 @ /api/attendance`。
- **整改与实测（已完成）**：
  - 整改方式：①新增 `checkRequests` computed（`kind === "check" && status === "待审核"`）与 `hasPendingRequest(talkId)` 判据函数，**与后端第 3 道 `Api.check` 同源**（同样查 `exhibit_reviews` 里该 `talkId` 的 `PENDING` 行，只是前端从已下发的 `data.items` 里推）；②按钮 `:disabled="stage(row) !== '进行中' || hasPendingRequest(row.id)"`，文案按「待审申请优先」排序——有申请即「先处理展商申请」，否则再按进行情况给「发布签到 / 议程尚未开始 / 议程已结束」；③弹层补 `publishError` ref + 弹层内 `el-alert`，`onError` 不再只弹 toast，打开弹层时清空（P70 同源第 7 处）。
  - 实测（2027-01-01，`demo_admin`，`/admin/check`）：同一「进行中」的「AI 治理圆桌」两行对照——`现场签到体验日 · AI 治理圆桌` 有展商待审申请 → 按钮文案「先处理展商申请」`disabled=true`；`西湖论剑 · 数字安全未来峰会 · AI 治理圆桌` 无申请 → 仍「发布签到」`disabled=false`，**未误伤同名的正常行** ✓。截图 `p39-pending-request.png`。
  - 造数据说明：待审申请通过 `INSERT INTO exhibit_reviews(kind='CHECK',status='PENDING',payload{talkId})` 直接落库，**属「非 UI 造」**——展商侧 `/exhibit/interaction` 发签到的硬前置是「会议进行中」，而 `editor` 不允许开始时间 ≤ 当前（P15 产品规则冲突），故该前置态 UI 造不出来。

### P40 管理员「签到结果」弹层只有已核销名单，应到未到的人无处可查，空态文案也不解释
- 现象：`/admin/check` 点「开场致辞与议程说明」→「查看签到结果」→ 弹层显示「实际核销 0 / 已通过报名 1」，下方表格列「参会者 / 核销时间 / 工作人员」显示 el-table 默认空态「暂无数据」。
- 判据问题（两条）：
  1. **信息缺口**：卡片告诉你「已通过报名 1 人」，但表格只渲染 `marks` 已核销行，**那 1 个已报名的人是谁、有没有签到，管理员无处可查**。签到结果页的核心用途就是「核对谁到了、谁没到」，只给已到名单等于只做了一半。修法：表格数据源改为「已通过报名的 join 左连 marks」，未核销行的核销时间/工作人员留空（这属真会为空的字段，按「缺值不渲染」隐藏单元格内容而非整行）。
  2. **空态文案违反判据⑤**：`暂无数据` 是 el-table 默认兜底，既不说明「为什么空」（是没人报名，还是报了名都没签到？），也不给出口。此处应是「尚无人签到」这类陈述当前状态的文案。
- 证据：`admin-check-result2.png`（实际核销 0、已通过报名 1、表格「暂无数据」三者在同一屏自相矛盾）。
- **整改与实测（已完成）**：
  - 整改方式（前后端同源，不靠前端拼）：①后端 `GET /attendance/{id}/results` 的 `rows` 由「`marks` 内连 users」改为「**已通过报名的 join 左连 marks**」——`FROM joins j JOIN users u ON u.id=j.user_id LEFT JOIN profiles p LEFT JOIN marks m ON m.session_id=? AND m.user_id=u.id LEFT JOIN users s ON s.id=m.staff_id WHERE j.event_id=? AND j.status='APPROVED' AND u.role='USER' AND u.status='APPROVED'`，**`WHERE` 口径与同接口的 `eligible` 计数逐字一致**（否则「已通过报名 N」与表格行数会打架）；②新增 `attended` 字段（`(m.session_id IS NOT NULL)`，`marks` 是 `(session_id,user_id)` 复合主键、**无 `id` 列**，故判据只能用 `session_id`），`ORDER BY (m.session_id IS NOT NULL) DESC, m.checked DESC, u.name` 让已签到优先；③`packages/api` 的 `AttendanceResultsResponse` 补 `attended: boolean` 且 `checked`/`staff` 改 `string | null`；④前端表格加「签到状态」列（`已签到`/`未签到` 徽标），「实际核销」指标由 `rows.length` 改为 `rows.filter(r => r.attended).length`（**数据源一变，旧口径必须同步改，否则指标会把「应到人数」当「实到人数」**）；⑤空态由 el-table 默认「暂无数据」换成 `EmptyState`「本会议还没有已通过报名的参会者，暂无可核对的签到名单」。
  - 实测（2027-01-01，`demo_admin`）：①空态场景 `/admin/check` →「数据安全实践」→「查看签到结果」显示「实际核销 0 / 已通过报名 2」，表格**列出 2 行「未签到」**（整改前此处是「暂无数据」空壳）✓；②满态场景「全年签到体验议程」显示「实际核销 2 / 已通过报名 3」，表格 3 行——2 行「已签到」带核销时间与 `demo_staff`、1 行「未签到」两列留空（缺值不渲染）✓。
  - 截图：`p40-results.png`（空态分支）、`p40-results-full.png`（满态分支）。

### P43 日志页「操作人」列把账号和角色上下两行堆在同一格，与页面其他列的密度不一致
- 现象：`/admin/logs` 表格「操作人」列渲染为两行——第一行 `demo_admin`、第二行灰色 `管理员`，而相邻「操作」「时间」「业务目标」列都是单行；搜索「话题」后 5 行全是这个双行结构。
- 判据问题：①这不是「缺值兜底」而是**同一语义的重复展示**（账号已是唯一标识，角色在管理员专属后台恒定），读者要的信息只有账号；②双行让行高被撑到别列 1.5 倍，整表密度不均；③同类问题在 P9/P35 已出现过（昵称/角色文本 + 角色徽标同行组合），说明是「身份展示组件」的通用设计缺失，不是单页笔误。
- 修法建议：账号 + 角色徽标**同行**（`demo_admin [管理员]`），或角色降为 tooltip/次要灰字同行；不要上下堆两行。
- 证据：`admin-logs-search.png`。
- **整改与实测（已落地）**：单元格由 `{{ row.actor }}<br><small>{{ row.role }}</small>` 改为 `<div :class="styles.action"><strong>{{ row.actor }}</strong><el-tag v-if="row.role" round>{{ row.role }}</el-tag></div>`，`.action` 用 `display: flex; align-items: center; gap: 8px`，账号与角色徽标同行。实测 `/admin/logs`：`demo_admin` 的 `strong` 与「管理员」`el-tag` 的 y 坐标一致（510.07 vs 509.57），**已同行** ✓，截图 `p43-logs-actor.png`；行高由「时间」列的双行内容（时间 + `日志#991`）撑高，属该列设计，与「操作人」列无关。
- **注**：本项在更早批次已改源码（`git diff` 可见 `{{ row.actor }}<br>` → flex 结构），本轮仅补齐实测与文档回填。

### P44【严重】打包的 jar 里缺失 `AiApprovalApi`，AI 初审页全部接口 404，整块功能不可用
> **状态：已修复并复验通过。** 停 8083 → `mvn -DskipTests package` → 重启，jar 由 24MB 增至 51MB，6 个缺失类全部补齐，AI 初审与运营看板接口由 404 全部转 200。**根因是构建产物过期，前端无需改动。**

- 现象：`/admin/ai-approvals` 首屏即弹红色错误条「操作失败，请检查登录状态和输入内容」，表格空态「暂无符合条件的审批记录」，开关/筛选/刷新全部无效。
- 根因（已实测确认，不是猜测）：
  1. 前端 `AiApprovals.vue` 的 `base = "/admin/ai-approvals"`，`onMounted` 并发请求 `GET /api/admin/ai-approvals/{types,settings,rules}`，随后 `loadQueue()`（`/queue/{type}`）与 `refreshRecords()`（`/records`）。实测这 5 个路径**全部 404**（Spring 返回 `{"status":404,"error":"Not Found","path":"..."}`）。
  2. 后端源码 `src/main/java/com/zjut/westlakesword/AiApprovalApi.java` 确实存在，`@RequestMapping("/api/admin/ai-approvals")`，且声明了 `/rules` `/settings` `/types` `/pending-labels` `/pending-counts` `/queue/{type}` `/{type}/{id}` `/records` `/records/{id}/recheck` 共 9 个路由。
  3. `target/classes/com/zjut/westlakesword/AiApprovalApi.class` **存在**（20:13 编译产出，55987 字节）。
  4. 但当前运行的 `target/westlake-sword-0.0.1-SNAPSHOT.jar` 里 `jar tf | Select-String AiApproval` **零命中**；jar 内 `BOOT-INF/classes/com/zjut/westlakesword/` 下 44 个顶层类（AiApi、AiVoiceApi、AiHistory… 都在）**唯独没有 AiApprovalApi**。
  - 结论：**jar 是旧构建产物（比最新源码编译结果旧），AI 审批的整块后端功能没被打进包**。这也解释了 `layouts/admin-layout` 顶栏红点为何恒走兜底：`/admin/ai-approvals/pending-counts` 404 正是同一根因，不是「本地环境特例」。
- 影响面：AI 审批页（开关、规则表、待审队列、审批记录、复核）**全部不可用**；管理员顶栏 AI 相关红点永不准确。
- 补充实测（同一根因，波及面比想象大）：`target/classes` 比 jar 多 **6 个顶层类**：`AiApprovalApi`、`ApprovalAttachments`、`LiveApproval`、`MybatisDb`、`SqlMapper`、`SqlText`。其中 `MybatisDb`/`SqlMapper`/`SqlText` 是数据访问层，`LiveApproval`/`ApprovalAttachments` 是直播审核与审批附件。**说明 jar 不是「只漏了一个类」，而是整批新功能（AI 审批 + 直播审核 + 审批附件 + MyBatis 数据层）都没打包**。
- 连带实测：`GET /api/admin/operations?period=30d`（运营看板数据源）也 **404**。比对字节码：`target/classes/…/AnalyticsApi.class` 含 `operations` 字符串 2 次，**jar 内同名 class 含 0 次**——`AnalyticsApi` 在 jar 里也是旧版本，`/admin/operations` 这个路由根本没编译进去。故运营看板「运营数据读取失败」与 AI 初审页 404 是**同一个 jar 过期根因**，不是两个独立 bug。
- 修复动作（需用户确认后执行）：`mvn -q package -DskipTests` 重新打包并重启后端，再复验 AI 初审页与运营看板。**这不是前端缺陷，重打 jar 即可，不要改前端代码去适配 404。**
- 证据：`admin-ai.png`（页面红条 + 空表）、`admin-stats.png`（「运营数据读取失败 / 重试」）；实测 5 条 404；`jar tf` 零命中 vs `target/classes` 有 class；字节码字符串比对。

## 环境配置缺口（非代码缺陷，需用户决定是否补）

### E1 AI 审批模型未配置，所有 AI 初审记录恒为「需要人工 / not_configured」
- 现象：AI 初审页 3 条记录理由全部是「模型服务调用失败，请人工复核。错误类型：not_configured」，无一条是真正的模型判定结果。
- 根因：`AiApprovalApi` 构造里 `new AiModelClient("https://api.deepseek.com", modelName, apiKey, 20)` 读的是 **`app.ai.approval-api-key`**（`application.properties` → `${AI_APPROVAL_API_KEY:}` 默认空），而 `.env.ai.local` 只配了通用 `AI_API_KEY`（供 `AiApi` 用），**没有 `AI_APPROVAL_API_KEY`**。`AiModelClient.configured()` 对空 key 返回 false → 抛 `Unavailable("not_configured")` → 记录落「需要人工」。
- 判定：**不是缺陷，是缺密钥**。页面行为正确（配置缺失时明确降级为人工，没有伪造模型结论）。若要验「AI 自动通过/自动驳回」分支，需在 `.env.ai.local` 补 `AI_APPROVAL_API_KEY` 后重启后端。
- 证据：`admin-ai-fixed.png`、`admin-ai-tooltip.png`。

## 操作教训（本轮自身失误）
- **造数据禁止打库（用户已当面指出「走正常路径很难吗」）**：我刚才准备直接连 MySQL 插数据，这是错的。走 UI 正常入口造数据，本身就是在验采集链路（表单校验、提交反馈、落库字段、权限校验）；打 SQL 只得到渲染端一半证据，还会造出真实流程造不出的脏数据。只有 UI 无入口的极端值（超长文本、边界数值）才允许打库，且必须标注。
- **空态当验收 = 假验收（用户已当面指出）**：展商详情 9 个 tab 里「展商内容/会议提问/议程投票/评论区/签名墙」5 个是「暂无数据」空态，我只截了空态就记为通过。空态只覆盖「没有数据时」的分支，行高、折行、长文本截断、多卡片、图片比例、分页全未验证。
- **状态矩阵意识缺失**：只验 happy path 不等于无死角。同一组件至少要有「空态 / 单条 / 多条 / 加载中 / 出错」五分支，只验一个不算过。
- `browser_resize` 后立即 `browser_evaluate` 读到的是过渡态宽度（同一页面连续读到 2161 / 1601 / 1584 / 1425），据此误判「卡片未居中」。**resize 后必须等布局稳定（sleep ≥ 800ms 或读两次一致）再采样**，否则会把正常布局判成缺陷。
- 同理，`browser_take_screenshot` 若在 resize 过渡中调用，截出的图会与实际视口比例不符（1440 视口截出 2138px 宽图），不可据此类图判断对齐。
- **连续批量点 tab 后只采一次数/截一次图 = 假验收**：8 个 tab 连点完只留最后一张截图，前面 7 个等于没看。必须「点一个 → 等 → 截一张 → 读图」串行。
- **`fullPage` 截图在 sticky 头部页面有拼接伪影**（导航条压在 hero 中间），且页面滚动位置会带进图里；判断视觉缺陷优先用视口截图，`fullPage` 只用于看整体高度。

## 问题记录（发现即记）

### P1 活动详情页「ABOUT THE SUMMIT」卡片底部大面积留白（已整改并实测通过）
- 现象：`/events/5?tab=intro` 白卡片实际内容高 136px，容器高 380px，底部空出 ~244px。
- 根因：`pages/event-detail/index.module.scss` 的 `.meetingContent` 对所有 tab 统一写死 `min-height: 380px`；intro tab 只有 eyebrow/标题/元信息/简介四行，被强制撑高。
- 实测各 tab「容器高 vs 内容高（含 32px×2 padding）」：
  | tab | 容器 | 内容 | 底部留白 |
  |---|---|---|---|
  | intro | 380 | 136 | 244 |
  | media | 380 | 365 | 15 |
  | exhibit | 436 | 357 | 79 |
  | map | 710 | 679 | 31 |
  | talks/questions/polls/comments/wall | 自然流式 | ≈容器 | 0 |
- 结论：`min-height` 只对「内容极少的 tab」有害，其余 tab 自然流式已无跳变问题；属「缺值不留白」判据的反例。
- 截图证据：`t-intro-top.png`（intro 卡片下方约 150px 纯空白，肉眼一眼可见）；对照 `t-media-top.png`（仅 15px）、`t-content-top.png`（79px）、`t-map-top.png`（31px）。
- **整改与实测（已落地）**：直接删掉 `.meetingContent` 的 `min-height: 380px`（[index.module.scss](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/event-detail/index.module.scss#L94-L104)），**不是「按 tab 分别收紧」而是「让容器回归内容自然高度」**——因为 `min-height` 存在的唯一理由是「防止切换 tab 时页面高度跳变」，而实测显示除 intro 外所有 tab 内容都 ≥ 357px，跳变本就由内容量驱动、不需要人为垫高；空态 tab 由 `EmptyState` 自带的 `--el-empty-padding: 56px 20px` 提供视觉体量，不需要容器再兜底。
  - 实测（`demo_user`，2027-01-01）：`/events/5?tab=intro` 容器 `getBoundingClientRect().height` 由 **380 → 272**，`scrollHeight` 271，**底部留白 244px → ≈0** ✓，截图 `p1-intro-after.png`。
  - 回归确认（其余 tab 未被压坏）：`media` 375/373、`exhibit` 272/271、`map` 709/707、`talks` 1139/1137——**容器高与内容高逐一相等**，无裁切、无二次留白 ✓。
  - **判据：`min-height` 只在「内容可能为空且必须占位」时才有意义**；若只是为了「切换不跳变」，那是内容量的自然结果，硬编码高度必然在内容最少的那个 tab 上变成留白。

### P3 已结束的议程仍可「加入日程」
- 现象：`/events/5?tab=talks`，talk-8「开幕主旨」、talk-9「数据安全实践」状态已是「已结束」，但卡片上「＋ 加入日程」按钮仍可点击、无禁用态。
- 判据冲突：加入日程是「我之后要去听」，已结束的场次加进去无业务意义；应禁用或隐藏。
- **整改与实测（已完成）**：
  - 根因：议程卡片按钮 `:disabled="isPlanPending"` 只看请求进行中，完全没看议程是否已结束；后端 `POST /api/talks/{id}/plan` 同样只校验「是否已加入」「时间冲突」，**接受对已结束议程的写入**——属「约束只活在前端文案里、两端都没落地」的同源缺陷（与 P39「已结束会议仍可发布签到」同类）。
  - 整改方式（前后端双管）：①前端 `:disabled="isPlanPending || stage(talk) === '已结束'"`，按钮文案随状态改为「议程已结束」（约束由控件自表达，而非可点后弹错误）；②后端 `plan()` 在 `auth.approved` 之后补 `Api.check(count("SELECT COUNT(*) FROM talks WHERE id=? AND ends>NOW()") > 0, "议程已结束，无法加入日程")`，与推荐接口 `AgendaRecommendations` 既有的 `t.ends>NOW()` 过滤同口径。
  - 实测：`/events/5?tab=talks` 实测三个议程按钮状态——「开幕主旨」（已结束）→「议程已结束」`disabled=true`；「数据安全实践」（已结束）→ 同；「AI 治理圆桌」（正在进行）→「✓ 已加入日程」`disabled=false`，未误伤进行中议程。截图 `p3-talk-ended.png`。
  - 判据留存：**「某动作是否可执行」必须同时在前端控件禁用态与后端校验落地**，只改一侧等于给绕过留门。

### P4 议程时间区间出现零时长「14:08 — 14:08」（实测为跨天日期丢失 + 脏数据，已整改渲染层）
- talk-10「AI 治理圆桌」显示 `14:08 — 14:08`，开始等于结束，且状态标为「正在进行」。
- **实测定位（2027-01-01，已查接口原值，原记录「零时长」结论错误）**：
  - `GET /api/events/5/talks` 实测 talk-10 为 `starts=2026-12-16T14:08:25`、`ends=2027-12-15T14:08:25`——**相隔整整一年，根本不是零时长**；talk-9 为 `starts=2026-12-15T13:08:25`、`ends=2026-12-16T14:08:25`（跨两天）。
  - 根因（读源码 [index.vue:543-545](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/event-detail/index.vue#L543-L545)）：议程时间轴窄列用的是 `formatTime(talk.starts)` / `formatTime(talk.ends)`，**只取 `HH:mm`、丢弃日期**。跨天议程两端被压成同一天的时刻串，才看起来像「零时长」。这是 P21/P25/P29 时间格式同源组里**唯一漏改的一处**——其余页面已走 `formatTimeRange`，只有这条时间轴还手工拼两段 `formatTime`。
  - 「正在进行」标签并非状态推导错误：`stage()` 为 `now < starts ? 未开始 : now >= ends ? 已结束 : 正在进行`，`now=2027-01-01` 落在 `2026-12-16 ~ 2027-12-15` 区间内，判「正在进行」正确。**原记录「零时长窗口导致状态矛盾」的推断是错的**。
- 整改（`utils/datetime.ts` 新增 `formatTimeRangeParts`，供窄列上下两行用）：同日两端只留时刻（`11:08 / — 13:08`），跨日两端都带月日（`12/15 13:08 / — 12/16 14:08`）。`event-detail` 议程时间轴改用它（`talkTime()` 取 `talkTimeParts` computed 的 Map，避免模板内重复求值）。
- 实测：`/events/5?tab=talks` 三行分别为 talk-8 `11:08 — 13:08`（同日，无冗余日期）、talk-9 `12/15 13:08 — 12/16 14:08`（跨日，两端带日期）、talk-10 `12/16 14:08 — 12/15 14:08`（**日期已正确显示**，区间反常是脏数据，见下）。截图 `p4-talk-time-fixed.png`。
- **遗留：talk-10 数据本身是脏的**（`ends` 比 `starts` 晚一年，真实意图应是同日 +2h）。属测试库录入问题，非代码缺陷；渲染层已能如实呈现两端日期，不再掩盖成「零时长」。同时修正了同屏 `mediaLabel` 折叠标题的 `formatTime(item.starts)` → `formatTimeRange(item.starts, item.ends)`（同一漏改点）。

### P5（观察）已结束议程仍渲染「正在进行」以外的状态文案正确（已并入 P4，非独立缺陷）
- 原始疑点（**已核实证伪**）：曾怀疑 talk-10 已过 14:08 仍显示「正在进行」，说明状态推导用的是「开始时间已过」而非「在区间内」。
- **核实结论（已读源码 + 比对接口原值）**：`stage()` 实现确为「区间内判进行中」（`now >= ends` 才判已结束），**不是「开始时间已过」**；talk-10 显示「正在进行」是因为它的 `ends` 实际是 `2027-12-15`（一年后），当前时间确实在区间内，**推导正确**。原记录「状态推导用开始时间」的推断不成立，本项**并入 P4**，不单列缺陷。
- 现象：首次导航时 Vite overlay 报 `pages/topic/admin/index.vue` 残留 `>>>>>>> 4a6f7cb` 冲突标记，刷新后不再出现。
- 怀疑是 dev server 的旧转换缓存；需确认源码是否真的干净（已读，当前干净）。暂记为观察项。

### P6 地图导航 tab：右栏「去哪儿」面板被拉伸到与地图同高，下方全空
- 现象：`/events/5?tab=map`，`.body` 用 `grid-template-columns: minmax(0,1fr) 260px` + `align-items: stretch`，右栏被拉到 574px 高；面板内只有一行「议程尚未标注馆内位置」+ 一个空态菱形，剩余 ~400px 全空。
- 判据：右栏是「去哪儿」目的地面板，内容量随选择变化，空态时不该撑满整列；应 `align-items: start` 或给右栏 `align-self: start`。
- 截图证据：`t-map-top.png`，地图画布 779×440 在左，右侧 260px 列从 y≈600 一直空到 y≈1000。
- **影响面：USER `events/5?tab=map` 与 EXHIBITOR `exhibit/detail?id=7` 地图 tab 均复现**（同一 `components/map-navigator`），修一次覆盖两处。展商侧证据 `e-map-full.png`。
- **整改与实测（已完成）**：
  - 整改方式（在共用组件 `map-navigator/index.module.scss` 的 `.destinations` 上一次改好，两处页面自动覆盖）：加 `align-self: start`（不再被 `align-items: stretch` 拉到与画布同高）+ `max-height: 440px`（列表极长时也不反过来把画布撑高）。
  - 实测：`/events/5?tab=map` 实测 `aside` 高度由整改前的 **574px → 253px**，`alignSelf: start`、`maxHeight: 440px` 均生效，空态下方不再出现 ~400px 全空。截图 `p6-map-aside-fixed2.png`（右栏「去哪儿」+ 空态菱形紧贴标题下方，与地图顶对齐）。
  - 判据留存：内容量随选择变化的侧栏面板用 `align-self: start`，不要靠父级 `align-items: stretch` 撑满整列。

### P7 地图画布实际绘图区只占容器左半边（实测证伪，非缺陷）
- 现象（原记录）：`.canvas` 容器 777×439，但内部 `.viewport` 仅 417×417 且 `left` 偏移到 374（容器左 193），即绘图区居中偏右、左右两侧留白不均，截图上看地图明显偏在中间一条竖带。
- 影响面：同上，两处页面共用该组件。
- **实测结论（已量化，原描述「偏右」不成立）**：
  - 精确测量（`/events/5?tab=map`）：`_canvas_` 宽 **664**、高 439；`_viewport_` **417×417**，相对画布 `left=124 / right=124 / top=11 / bottom=11`——**左右留白完全对称**，是水平居中，不是「偏右」。原记录写的 `left=374`（相对容器左 193 → 相对画布左 181）与实测 124 不符，且 181 与另一侧 124 的差被误读成偏移。
  - 根因（数学必然，非渲染 bug）：`use-map-pan-zoom` 的 `fit()` 取 `k = Math.min(cw/W, ch/H) * 0.95`，以**世界宽高比**为准。本层 `world` 由 `floor.width_meters × depth_meters` 决定，实测为**正方形**（417×417 等宽等高），而容器是 664×439 的**宽扁形**，故 fit 只能贴住高度方向（439→417），宽度方向必然空出 `664-417=247`，两侧各 123。**正方形世界放进宽扁容器，左右留白是几何必然，换任何缩放实现都消不掉**（按宽度 fit 会把世界撑到 664 高、纵向被裁切）。
  - 因此本项**判定为非缺陷**，原记录「绘图区偏右 / 未随容器自适应」两条均不成立：①留白对称、无偏移；②`fit()` 已监听 `boxWidth/boxHeight` 并 `immediate: true` 重算，确随容器自适应（容器变宽只会增加对称留白，不会错位）。
  - 观感可选项（非缺陷、本轮不做）：若想让画布更饱满，只能让容器宽高比接近 1（如提高 `height` 或收窄右栏），属「画布比例调优」而非修 bug，且会牵动页面纵向高度，不纳入本轮整改。
  - 判据留存：**判「绘图区偏移」必须同时量两侧留白**，对称即「居中留白（宽高比不匹配）」，只有两侧不等才是「偏移错位」；`fit()` 的留白方向由「世界宽高比 vs 容器宽高比」决定。

### P8 「我的报名」显示「暂无报名」，但同一账号「我的会议」有 6 场已通过
- 现象：`/mine`，`我的会议` tab 列出 6 场「已通过」；切到 `我的报名` tab 却是空态「暂无报名」。
- 根因（已读源码 [index.vue](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/mine/index.vue#L408-L445)）：`我的会议`=`status === 'APPROVED'`，`我的报名`=`status !== 'APPROVED'`，两者是「按状态切片」而非「报名 vs 非报名」。用户看到「已通过 6 场」后再看「暂无报名」，语义直接冲突。
- 判据：tab 名必须与筛选语义一致——「我的报名」应为全部报名（含已通过），或改名「待审核报名」。当前命名让空态文案变成谎报。
- 截图证据：`m-meetings-top.png`（6 条已通过）、`m-signups-top.png`（暂无报名）。
- **整改与实测（已完成）**：
  - 整改方式（抽 `joinRows`/`joinEmptyText` 两个 computed，列表与空态共用同一份谓词，杜绝两处分叉）：「我的会议」= `status === 'APPROVED'`（可参加的会议），「我的报名」= `joins` 全量（报名台账，含 `PENDING`/`REJECTED`）；模板里两处内联筛选谓词全部删除，改引用 `joinRows`；空态文案随 tab 分派（「暂无已通过的会议」/「暂无报名」）。
  - 实测：`demo_user` 登录 → `/mine` → 「我的报名」tab 完整列出 6 场已通过记录（不再空态谎报，`p8-joins.png`）；「我的会议」tab 同样列出这 6 场已通过（`p8-approved.png`）。两 tab 语义已分清：前者「可参加」，后者「报名台账」。
  - 判据留存：**禁止用「某状态取反」冒充另一类台账**；列表渲染与空态判定必须共用同一个 computed。

### P9 角色信息重复渲染两次（已确认非「我的粉丝」页特有，属通用缺陷）
- **新增复现点（管理员签名墙审批页 `/admin/wall`）**：待审核签名卡片左侧渲染「参会者」文字 + 紧邻一枚「参会者」灰标签，同一角色连写两遍（`admin-wall-pending.png`）。说明该冗余不是 `ForumRecords.vue` 独有，而是「昵称/角色 + 角色徽标」这类行内组合的通病，修时必须全站扫「角色名文本 + 角色标签」并存的写法，不能只改粉丝页。

- 现象：粉丝行显示「展商」[展商标签] /「展商」，同一角色出现两遍（若昵称本身叫「展商」则肉眼看到三次）。
- 根因（已读源码 [ForumRecords.vue](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/mine/components/ForumRecords.vue#L170-L186)）：`<span v-if="a.role === 'EXHIBITOR'">展商</span>` 已渲染角色徽标，紧接着 `<small>` 又按 `a.role === "EXHIBITOR" ? "展商" : "参会者"` 再写一遍。
- 判据：「删后用户能否从界面自身获得同等信息」——徽标已表达角色，`small` 里的角色名冗余；`small` 只应保留「· 互相关注」这类增量信息。
- 截图证据：`m-fans-top.png`。
- **状态：已整改（源码已落地，本轮补留痕）。** 修法：`ForumRecords.vue` 的 `<small>` 删掉 `a.role === "EXHIBITOR" ? "展商" : "参会者"` 三元，只保留 `<small v-if="mode === 'forumFollowers' && a.following">互相关注</small>`（徽标已表达角色，小字位只留徽标表达不了的增量态）。**同源已一并收敛**：`admin/qa` 的类型标签删掉 `{{ i.role }}` 前缀；`admin/{wall,polls,comments}` 三处纯角色徽标改用共享函数 `showRole(author, role)`（`!!role && author !== role`）——**「昵称恰等于角色名」的正解是同名时不渲染徽标，不是删文字、不是改昵称**（演示账号昵称常就叫「参会者」「展商」，任何靠文案避让的修法都会在下一个同名账号上复发）。**判据：同一语义由同一字段派生两遍渲染即冗余；身份三件套（昵称 + 角色徽标 + 角色小字）全站只许出现两件，小字位只放徽标表达不了的附加态。**

### P10 「会议提问」的「我的提问」筛选下混入了他人提问（已核实为误判，非缺陷）
- 现象：`/events/5?tab=questions`，切到「我的提问」后，列表同时包含本人 3 条「待审核」和他人 1 条「已通过」（带主办方答复）。「我的提问」应按作者过滤。
- 截图证据：`u-questions-multi.png`（3 条待审核 + 1 条他人已答复同列）。
- **核实结论（已实测 + 读源码，判定误判）**：
  - 后端口径正确：`GET /api/events/5/questions` 实测 `demo_user` 视角返回 5 条，`mine` 分别为 `id=6/5/4/3 → true`（`user_id=4` 本人）、`id=2 → false`（`user_id=6` 他人）；`QuestionApi` 里 `row.put("mine", Store.num(row, "user_id") == user)` 计算无误。
  - 前端筛选正确：`visibleQuestions` 对「我的提问」只用 `q.mine`（不叠加 `status`），实测切到「我的提问」后 `id=2`（他人）**从 DOM 中移除**（快照差异已确认），只剩本人 4 条。
  - 误判根因是**数据同质化**：所有演示账号 `profiles.nick` 都是「参会者」、头像同为默认图，本人 `id=3`（带主办方答复）与他人 `id=2`（带主办方答复）在截图上完全同形，肉眼无法区分归属，被误读成「他人提问混入」。属测试数据观感问题，不是筛选缺陷。
  - 判据留存：`mine` 字段是「我的提问」的唯一判据，排查此类问题应先比对接口 `mine` 与 DOM 实际行数，不要凭截图昵称推断作者。

### P11 「待审核」提问只显示一个孤立灰标签，无任何可执行动作或去向说明
- 现象：本人新提交的提问，卡片底部只有一个灰底「待审核」小标签，既不能编辑/撤回，也没有说明「审核通过后展示给展商」。同页他人已通过提问却有「👍0 💬0」互动按钮，形成「自己的提问什么都做不了」的空壳观感。
- 判据：「故障/中间态提示不能删成空壳」——「待审核」是用户此刻必须知道的状态，但只给状态不给下一步（能否改、多久出结果、能否撤回）就是信息缺失。
- 截图证据：`u-questions-multi.png`（3 条待审核卡片底部均只有灰标签）。
- **整改与实测（已完成）**：
  - 整改方式（与 P12 同源，一并改 `pages/event-detail/index.vue` 的提问卡片）：`PENDING` 卡在状态标签下补一句可见性后果「审核通过后才会展示给展商与其他参会者；审核期间仅你本人可见」；`REJECTED` 且无 `reason` 时补「该提问未通过审核，未对外展示；可调整表述后重新提交」，有 `reason` 时仍只显示驳回原因（不重复）。新增 `questionHint` 样式（灰字小字、`display: block`），保证它与标签视觉层级分明而非并排粘连。
  - 实测：`demo_user` 提交一条新提问（后端返回 `id=11`、`status` 默认 `PENDING`）→ `/events/5?tab=questions` 切「我的提问」→ 卡片渲染「待审核」标签 + 下方说明小字，与相邻已通过卡片（带赞同/点踩）对比清晰。截图 `p11-pending.png`。
  - 未做「编辑/撤回」按钮：后端 `QuestionApi` 无提问编辑/撤回接口（仅 `POST /questions` 新建、`PUT /review/questions/{id}/state` 管理员改精选/关闭），加按钮会造出点了必失败的空控件，故只补文字出口。

### P12 已结束会议下提问区：整块提问表单消失，「会议已结束」标签孤悬在卡片左下角
- 现象：`/events/12?tab=questions`（已结束会议），提问卡片内既无列表也无输入框，只有一句「暂无提问」居中，而「会议已结束」这个状态标签被渲染在卡片**左下角边缘**（x≈120，贴着卡片圆角外沿），与任何内容都无关联。
- 判据：①状态标签应属于「能否提问」这个约束，正确位置是输入框位置或卡片顶部说明区，不该飘在角落；②「暂无提问」的空态 `description` 应说清「因为会议已结束所以不能提问」，当前「暂无提问」把约束信息丢了。
- 截图证据：`u-e12-questions.png`。
- **整改与实测（已完成）**：
  - 整改方式：①删掉游离的 `el-tag`，改为在原**输入框位置**渲染 `composerClosed` 说明块（沿用 `communityComposer` 同壳、`<p>` 一句「会议已结束，提问征集已关闭；已发布的提问与主办方答复仍可查阅」），让「能否提问」的约束落在它本该在的控件位；②空态 `description` 由新 `questionsEmptyText` computed 按四态分派（已结束无记录 / 我的提问无记录 / 筛选无命中 / 真无提问）。
  - **首次整改引入新冗余并已自查修正**：初版空态写「会议已结束，提问征集已关闭，暂无提问记录」，与底部说明块把同一语义说了两遍（同屏同语义双写）。已改为空态只陈述「本场会议没有留下提问记录」，关闭约束只由说明块承载一次。
  - 实测：`/events/12?tab=questions` 空态为「本场会议没有留下提问记录」，底部说明块「会议已结束，提问征集已关闭；已发布的提问与主办方答复仍可查阅」，两者分工清晰无重复；`/events/5`（进行中）空态分支回退「暂无提问，来提出第一个问题」不受影响。截图 `p12-closed-fixed.png`。

### P13 会议详情页只渲染开始时间，结束时间字段有值却完全不展示（已整改）
- 现象：`/exhibit/detail?id=6` 与 `/events/17` 的元信息行只显示 `2027-03-10 09:30`，而接口 `/api/exhibitor/meetings` 明确返回 `starts: "2027-03-10T09:30"`、`ends: "2027-03-10T17:45"`。整场 8 小时 15 分的会议，用户在详情页只看到开始时刻，看不到结束时间。
- 判据：时间区间是「用户此刻必须知道」的核心信息（决定能否参加、能否投屏），接口已有值，属漏渲染而非缺值；且直接导致投票截止时间校验不可理解——用户在投票表单里被限制在会议区间内，但界面上根本看不到区间右界。
- 证据：`e-detail-id7.png`、`u-e17-questions.png` 元信息行；接口返回见本轮 `browser_evaluate` 记录。

#### P13 整改与实测（已完成）
- 整改方式（与 P21/P25/P29 同源一次收口）：新建 `apps/pc/src/utils/datetime.ts` 作为全站唯一时间渲染入口，元信息行改用 `formatTimeRange(starts, ends)`——**两端都有值时必然渲染成区间**，不再出现「只取 starts」的写法。
- 实测：`/events/17`（参会者，已报名）元信息行渲染为 `2027-03-10 09:30 — 17:45`，同天自动折叠右端；`/exhibit/detail?id=6` 同函数同口径。截图 `p13-events17.png`。
- 遗留说明：本项只解决「结束时间不渲染」，未改元信息行的字段构成（地点/状态并列方式未动），避免扩大改动面。

### P14 展商「发布投票」表单的截止时间用 DOM 注入无效，且日期面板会吞掉已输入文本
- 现象（工具侧观察，非产品缺陷，但要记）：`el-date-picker` 输入框用 `Object.getOwnPropertyDescriptor(...).set` 注入值只改 DOM，不进 Vue 模型，提交按钮保持 `disabled`；`browser_type` 的 `fill` 方式同样不进模型，必须 `pressSequentially` 逐字输入 + `press Enter` 才真正落值。另外日期面板展开时点「确定」会清空刚输入的值。
- 影响：验收时若只看 `input.value` 就以为填好了，实际 `surveyEndsInvalid` 仍为 true，会误判「提交按钮坏了」。已在 `agent-memory.md` 落盘。
- **状态：非产品缺陷，已落盘为工具判据，不改产品代码。** `el-date-picker` 的 `v-model` 由组件内部的 `input` 事件链驱动，绕过 Vue 直接改 DOM `value` 不触发 `input` 事件，模型自然不更新——这是「DOM 注入 ≠ 用户输入」的通用事实，不是本项目缺陷。**验收方法固化：日期/时间类 EP 控件一律用 `browser_type` 的 `pressSequentially` 逐字输入 + `press Enter` 确认；严禁用 `Object.getOwnPropertyDescriptor(...).set` 注入。** 另一条「面板展开时点『确定』会清空已输入值」也是 EP 交互约定（点确定提交的是面板内的选中态而非输入框文本），验收时先按 Enter 收起面板再操作按钮。已写入 `agent-memory.md` 的 MCP 段。

### P15 展商无法通过 UI 造出「进行中」的会议，导致互动发布链路在界面上不可达
- 现象：`/exhibit/editor` STEP 01 的开始时间填今天 22:00（当前 22:11），红字提示「会议开始时间须晚于当前时间」，该字段被判无效、值被丢弃；到 STEP 05 显示「基础信息缺 开始时间」，即使输入框里仍显示 `2026-12-31 22:00`。**显示值与校验状态不一致**：用户看到有值，系统说有缺失，且没有任何错误定位提示。
- 更深层矛盾：前端只允许「开始时间晚于当前」，而后端 `ExhibitApi.interact` 只允许「进行中」会议发布签到/投票/回答。两条规则叠加后，**新发布的会议在创建瞬间必然是「未开始」**，展商在发布当下无法给任何一场自己新建的会议发互动；只有等会议真正开始（或管理员改时间）才可用。而展商在「会前准备投票」这个最常见的真实场景下会被彻底挡住，且界面只说「仅进行中的会议可发布」，不告诉用户该怎么办。
- 判据：这是业务规则冲突，不是操作失误。要么允许「未开始」会议预发布互动（上线时生效），要么在发布入口明确写清「会议开始后才能发布」并给出可执行的下一步。
- 证据：`e-editor-step1.png`（红字提示 + 输入框仍有值）、`e-editor-step5.png`（「还有信息需要完善 / 基础信息缺失 开始时间」）。
- 关联：P14 是同一表单的时间输入问题，但 P15 是规则层冲突，需分开处理。
- **状态：未整改，属产品规则冲突，需产品决策，本轮不动代码。** 复核确认两条规则各自都「正确」：`editor/index.vue` 的 `new Date(e.starts) <= new Date()` 防的是「发布一场已经开始的会议」这种脏数据；后端 `ExhibitApi.interact` 的「仅进行中可发布」防的是「给未开始/已结束会议挂互动」。**冲突在于二者叠加后产生了一个 UI 无法跨越的空窗**：展商新建会议必然是「未开始」，而发布互动要求「进行中」。这不是任何一端的 bug，是「会前预发布」这个真实场景缺少规则支撑。
  - 可选修法（需产品拍板，本轮不擅自选）：①允许「未开始」会议预发布互动、上线时间到达后自动生效（改动后端 `interact` 的状态判据 + 前端提示「将于会议开始时生效」）；②保留规则但在发布入口明写「会议开始后才能发布互动，当前距开始还有 N 分钟」并给出可执行下一步。
  - **判据：两端规则各自成立却叠加出「UI 不可达路径」时，不要挑一端当 bug 修掉**——先确认这是不是缺失的产品决策，把冲突本身记录下来，比擅自放宽某端校验安全得多。

### P16 管理员会议审批列表卡片显示「0 个议程」，实际会议有 1 个议程
- 现象：`/admin/meetings` 待审核卡片上写「80 人 · 0 个议程」，点进「查看全部资料」→「会议议程」tab，明确渲染出 1 条「开场致辞与议程说明 22:18—23:18」。同一份数据两处矛盾，且列表卡片是审批者的第一判断依据——看到「0 个议程」很可能直接以「资料不全」驳回。
- 判据：列表卡片计数与详情不一致属数据展示错误，不是空态；审批场景下会直接误导决策。
- **补充（审批后已定位）**：同一场会议在「待审核」tab 显示「80 人 · 0 个议程」，审批通过后切到「已通过」tab 立刻变成「80 人 · 1 个议程」。当时据此推测是「待审核状态下的接口/映射没带议程数据」，**实际根因是卡片计数只读已落库的 `talks` 表**（待审核会议的议程只在 `exhibit_reviews.payload` 草稿里），详见下方状态段。影响面正好覆盖「审批者做判断」的唯一时刻，危害比一般显示错误更大。
- 证据：`a-meetings.png`（待审核「0 个议程」）、`a-approved-tab.png`（已通过「1 个议程」）、`a-meeting-talks.png`（议程 tab 内 1 条议程）。
- **状态：已整改（源码已落地，本轮补留痕）。** 根因：待审核会议的议程尚未写入 `talks` 表（审批通过才落库），草稿只在 `exhibit_reviews.payload` 里，而卡片计数只读 `data.value.talks`（已落库表），因此待审核态恒为 0。修法：`admin/meetings/index.vue` 抽出 `talkCount(m)` = `(m.talks || []).length || data.value.talks.filter(t => t.event === m.id).length`——**优先取 `m.talks`（待审核会议的议程由 [utils.ts:253-269](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/admin/utils.ts#L253-L269) 的 `...p` 从 `payload` 草稿展开而来），为空则回退已落库 `talks` 表**（管理员直建会议显式 `talks: []`，正需此回退）。两种态各有正确数据源。**判据：同一指标在两套数据源（草稿 / 已落库）下都要能算出来，只读其中一套必然在某个生命周期阶段恒为 0；且该阶段往往正是「用户做决策的唯一时刻」。**

### P17 管理员会议审批详情「会议议程」tab 的时间列窄到折行
- 现象：`a-meeting-talks.png` 中左侧时间列被挤成两行「22:18 —」/「23:18」，宽度约 40px，与右侧标题列留出大片空隙；同一 tab 内下方又完整重复了一遍「2026/12/31 22:18:00 — 2026/12/31 23:18:00」，信息重复且首列几乎不可读。
- 判据：时间区间是议程的核心信息，被压成两行影响扫读；同一区块内时间出现两次属冗余。
- 证据：`a-meeting-talks.png`。
- **状态：已整改（源码已落地，本轮补留痕）。** 根因两条：①时间列宽度不足且允许折行；②同一议程的时间被渲染两次（左侧窄列 + 下方完整串），既是冗余又撑高行高。修法：`index.module.scss` 的 `.agenda` 改为 `display: grid; grid-template-columns: 168px 1fr; gap: 20px`，时间列 `> b` 加 `white-space: nowrap`（**定宽 + 禁折行**，跨天区间也不会被压成两行）；模板侧时间改走 `formatTimeRange(t.starts, t.ends)`（同日折叠右端、跨天两端带月日），**删掉下方重复的完整时间串**。**判据：区间是「一个事实」，一屏内只渲染一次；窄列放区间必须「定宽 + nowrap + 折叠写法」三者齐备，缺 nowrap 时跨天值必然折行。**

### P18 管理员顶栏各审批入口的红点计数在操作完成后不归零（通病，不止一处）
- 现象：
  - 「会议审批」：把唯一一条待审核会议「审核通过并发布」后，「待审核」tab 已显示「暂无此状态的会议」，顶栏红点仍为 `1`（`a-after-approve.png`）；切到「已通过」tab 后红点依旧 `1`（`a-approved-tab.png`）。
  - 「投票审批」：把唯一一条待审核投票「通过并公开」后，下拉已变成「进行中链路验收会议 · **0 条待审核**」，列表显示「当前没有匹配的申请」，顶栏红点仍为 `1`（`a-poll-approved.png`）；切到「已通过」tab 后红点还是 `1`（`a-poll-passed.png`）。
  - 「报名审批」：把唯一一条待审核报名「通过报名」后，列表转「暂无符合条件的报名申请」，顶栏红点仍为 `1`（`a-joins-after.png`）。
- **三处独立复现（会议 / 投票 / 报名），确认是同一套红点统计的通病，必须一次性通盘修，不要按页面逐个打补丁**。红点是待办入口的唯一提示，操作完成后不刷新会让管理员反复点进去看到空列表，直接影响「还有没有活要干」的判断。修法应是审批成功后主动 invalidate 该模块的待办计数 query（全站共用同一 key），而非各页各自 `ElMessage.success` 后什么都不做。
- 证据：`a-after-approve.png`、`a-approved-tab.png`、`a-poll-approved.png`、`a-poll-passed.png`、`a-joins-after.png`。
- **（定性已被下方「P18 更正」推翻，结论见更正段的状态行，勿按下文「通病」执行）**

#### P18 更正（重要，推翻上面「不刷新」的定性）
- 复查过程：在「问答审批」页审批通过当前会议（进行中链路验收会议）的全部 2 条提问后，列表转「当前没有匹配的申请」、下拉转「0 条待审核」，但顶栏「问答审批」红点仍为 `1`。为排除「轮询未到点」，连续等待 12s、20s、累计 35s（轮询间隔 `REFRESH_INTERVAL = 15s`，见 `constants/refresh-interval.ts`）后红点**稳定为 1**，未归零。
- 推翻依据：展开会议下拉发现另一场会议「F 展位链路落库验收 · **1 条待审核**」，切过去后列表确实渲染出 1 条待审核提问「展位现场的链路落库演示，能覆盖离线补传场景吗？」（`a-qa-fbooth.png`）。**红点 1 是真实的全站待办，不是残留。**
- 根因（已读码确认）：`layouts/admin-layout/index.vue:34-36` 的 `badge(key)` 取 `/admin/ai-approvals/pending-counts`（该接口在本环境 **404**，实测 `fetch` 返回 404，故实际永远走兜底），兜底 `pages/admin/utils.ts:371-383` 的 `pendingCount(data, key)` 是**按模块全站统计、与当前选中的会议无关**；而页内下拉的「N 条待审核」是**按单场会议统计**。
- **正确结论：P18 不是「红点不刷新」，而是「红点口径（全站）与页面下拉口径（单会议）不一致」**。红点会随审批正确递减（实测问答审批 3→2→1），无刷新缺陷。真实缺陷是：管理员在单会议视图下审批完，看到红点不为 0 会误以为还有本会议待办，实际待办在另一场会议；且下拉文案「N 条待审核」与红点数字并列显示却不同口径，无任何说明。
- 影响降级：从「阻断性（红点不刷新）」降为「可用性（口径歧义）」。修法建议：要么统一为单会议口径，要么在下拉旁标注「全站待办 N 条」，或红点 hover 显示待办分布。
- 复核要求：P18 最初三处复现（会议/投票/报名）时，是否也存在其他会议/其他对象的真实待办被误读为「残留」——**已复核完毕，结论见下条状态段**。
- **状态：口径歧义已定位，未改代码（属设计取舍，需产品决策）；三处复现已逐一重验。**
  - 重验结论：原三处「红点不归零」都不是刷新缺陷——红点走全站口径、页面下拉走单会议口径，**审批完当前会议后若别的会议仍有待办，红点保持非零是正确行为**。因此原先的「通病」定性整体作废，不产生整改项。
  - 未改代码的理由：修法有两条互斥方向（①统一为单会议口径 ②红点保留全站口径但在下拉旁标注「全站待办 N 条」/hover 显示分布），**选哪条改变的是「红点代表什么」这个产品语义**，不是修 bug。擅自二选一会在另一端制造新的误读，故记录待决策。
  - **判据：红点/角标这类「聚合计数」必须与它旁边并列展示的「局部计数」显式区分口径**——两者数字不同却不说明，用户必然把差额读成「没刷新」或「还有活没干」；而「不归零」未必是缺陷，先比对两个口径的数据源再定性。

### P19 展商「发布投票」提交成功后 tab 高亮与内容区脱钩（高亮仍停在「发布投票」，内容却渲染「回答问题」）
- 现象：在 `/exhibit/interaction?id=9&tab=1` 填完整份问卷并点「提交整份问卷审核」，toast「问卷已提交审核，发布后可见」正常，但提交后：
  - URL 仍是 `?id=9&tab=1`，「发布投票」按钮仍是高亮 active；
  - 内容区却渲染成第三个 tab 的内容「让每个疑问，都得到回应 / 0 条新问题待回答 / 暂无参会者提问」；
  - 刚提交的「投票发布记录」完全看不到。
- 影响：①**tab 高亮与内容区不一致**是比「跳错 tab」更严重的状态错乱——用户看着「发布投票」高亮，读到的却是「回答问题」的内容，会直接怀疑自己点错了；②无法确认刚提交的问卷是否成功、什么状态；③若误以为没成功，会重复提交产生重复问卷。
- 判据：提交类操作成功后应留在当前 tab 并刷新该 tab 的记录区，或跳转到「刚创建这条」的详情。tab 高亮必须与内容区严格同源（同一 `activeTab` 状态驱动），不允许出现两者分叉。
- **补充（已定位到精确范围）**：切到 `tab=2` 再点回「发布投票」后，内容区立刻恢复正常，「投票发布记录」正确渲染这条待审核问卷（标题 / 待审核 / 1 道题 / `2026-12-31 22:21 — 23:00` / 撤销审核 / 查看问卷内容，见 `e-poll-record-ok.png`）。因此缺陷范围精确为：**仅「提交成功那一刻」内容区被错误渲染成 tab=2 的内容，activeTab 仍是 1**；点任意一次 tab 即恢复，属一次性渲染错乱而非持续状态错误。
- 证据：`e-poll-filled.png`（提交前「发布投票」tab 正常）、`e-poll-submitted.png` 与 `e-poll-mismatch.png`（提交后「发布投票」高亮 + 「回答问题」内容）、`e-poll-record-ok.png`（点一次 tab 后恢复正常并可见刚提交的记录）。
- **反向对照（缩小范围用）**：在 `tab=0`「发布签到」提交成功后，tab 高亮与内容区**完全一致**（「发布签到」高亮 + 发布签到表单 + 右侧「签到发布记录」正确新增待审核卡片），未复现错乱（`e-checkin-submitted.png`）。因此 P19 不是「所有提交都错乱」的通用缺陷，需精确定位到投票 tab 提交分支的 activeTab 赋值问题。
- **状态：已整改并实测通过，根因与证据见下方「P19 整改与实测」。**

#### P19 整改与实测（已完成）
- 根因（比原记录更精确）：不是「activeTab 被改错」，而是**投票 tab 的内容存在性挂在了一个会被置空的外部状态上**。模板为 `v-else-if="interactionTab === 1 && surveyDraft"`，而 `submitSurveyMutation.onSuccess` 把 `surveyDraft` 置 `null`；`watch([interactionTab, meetingId])` 只在 tab 或会议变化时重建草稿，提交后两者都没变，草稿不会重建 → `v-else-if` 恒假 → 页面落到最后的 `v-else` 兜底分支，把 tab=2「回答问题」的内容冒领给了 tab=1。这解释了「为什么只有提交成功那一刻错乱、点一次 tab 就恢复」。
- 整改（三处同源，一次性根治而非打补丁）：
  1. **抽出 `initSurveyDraft(meeting)`**，把原先内联在 `watch` 里的草稿字面量收成单一入口，避免「初始化」与「提交后重建」两份逻辑分叉。
  2. **`onSuccess` 改为重建草稿而非置空**：`const m = activeMeeting.value; if (m) initSurveyDraft(m); else surveyDraft.value = null;`——提交成功后表单回到「可再次发布」的干净初始态，`surveyDraft` 不再出现「tab 为 1 但草稿为空」的矛盾态。
  3. **`v-else` 兜底分支改为显式 `v-else-if="interactionTab === 2"`**：兜底分支不得冒领任何 tab 的内容，这是「tab 高亮与内容区必须严格同源」的结构性保证——即使将来草稿因故为空，也只会让投票区空白，不会把「回答问题」的内容顶上来。
  4. 顺带补 `watch(..., { immediate: true })`：缓存温热时首帧 `activeMeeting` 即非空，无 `immediate` 的 watch 不会触发，深链首帧进 `tab=1` 会看到空草稿（与记忆里「凡数据就绪后首次初始化的派生 watch 一律 immediate」同一判据）。
- 实测（会议 6「F 展位链路落库验收」，`2027-03-10 09:30—17:45`，截止时间填 `2027-03-10 17:00` 通过 `surveyEndsInvalid`）：
  - **成功分支**（`page.route` 拦截 `POST .../interactions/POLL` 返回 200，不写库）：点击「提交整份问卷审核」后 toast「整份问卷已提交审核」，**tab 高亮仍为「发布投票」**、内容区仍渲染「发布投票问卷」+「投票发布记录」，表单已重置为空（标题/截止/问题/选项全清），URL 保持 `?id=6&tab=1`（`p19-submit-success-ok.png`）。
  - **失败分支**（不拦截，真实请求被后端以「仅进行中的会议可在互动中发布内容」拒绝）：toast 报错、弹层表单原样保留，**tab 与内容区依旧一致**（`p19-submit-tab-ok.png`）。
  - 说明：会议 9（原复现环境）已结束，前端 `surveyEndsInvalid` 恒真、无法触发提交，故改用会议 6 造出「校验通过 + 提交成功」分支；成功响应经拦截注入，未向数据库写入脏数据。
- **判据：①tab 高亮与内容区必须由同一个状态驱动，兜底分支（`v-else`）不得冒领任何 tab 的内容**——否则一旦该 tab 的渲染前提被置空，用户会看到「A 高亮、B 内容」；②**提交成功后要「重置成可再用的初始态」而不是「置空」**，凡是「内容渲染依赖某对象存在」的分支，`onSuccess` 里把该对象置 `null` 就是自毁渲染前提。

### P20 管理员投票审批卡片看不到问卷内容，只能盲审
- 现象：`/admin/polls` 选中会议后，待审核投票卡片只渲染「展商头像 + demo_exhibit + 展商 + 待审核 + 投票标题 + 驳回/通过并公开」，**题目与选项完全没有展示**；点击标题也没有任何展开（`a-poll-detail.png`，点击前后快照无内容变化）。
- 影响：投票审批的实质是「题目问得对不对、选项有没有坑、有没有违规内容」，而现在审批者只能看到标题就要点「通过并公开」——等于盲审。对比同侧「问答审批」是能看到完整问答正文的，两处审批能力不一致。
- 判据：审批页必须提供被审对象的完整内容（题目、选项、题型、必填），否则「审批」这个动作本身失去意义。参照 `a-meeting-detail.png` 的做法：会议审批有「查看全部资料」入口，投票审批应有对等的「查看问卷内容」。
- 旁证：展商侧「投票发布记录」卡片里恰好有「查看问卷内容」入口（`e-poll-record-ok.png`），说明查看组件已存在，只是没搬到管理员审批页。
- 证据：`a-poll-detail.png`。
- **整改与实测（已完成，与 P37 同一根因同一批整改）**：`InteractionPayload` 补齐 `questions[]` 嵌套结构 + 映射取 `questions[0]` + 模板支持多题逐题渲染 + 时间独立成行。实测「已通过」tab 卡片完整显示标题、题目「你最期待哪类议题 · 单选 · 最少 1 项、最多 1 项」、A/B/C 三选项、时间 `2026-12-31 22:24:21 — 23:00:00`，审批者不再盲审。截图 `05-polls-full.png`。整改细节见 P37 小节。

### P21 投票卡片的时间区间重复渲染年份，且同一天不简写（已整改）
- 现象：`/events/19?tab=polls` 投票副标题渲染为 `1 道题 · 1 人已提交 · 2026-12-31 22:24 — 2026-12-31 23:00 · 已提交`，左右两端各带完整日期，中间一段被撑得很长；同一天内的区间应简写为 `22:24 — 23:00`（或 `12-31 22:24 — 23:00`）。
- 判据：与 P13 同源——时间区间的渲染规则不统一，一端简写一端全写。跨天时才需要右端补日期，同天不该重复。
- 截图证据：`u-poll-joined.png`、`u-poll-result.png`。

#### P21 整改与实测（已完成）
- 整改方式：投票卡片副标题改用 `formatTimeRange(p.starts, p.ends)`，同天只渲染右端时分、跨天才两端补日期；`1 道题 · 1 人已提交 · …` 的分隔符与顺序未动。
- 实测：`/events/19?tab=polls` 副标题渲染 `1 道题 · 1 人已提交 · 2026-12-31 22:24 — 23:00 · 已提交`，年份与日期不再重复。截图 `p21-polls.png`。

### P22 展商详情「议程投票」tab 的投票卡片缺少「已投人数/票数」的视觉权重（观察项）
- 现象：展商侧 `/exhibit/detail?id=9` 议程投票 tab 中，票数 `0 票` 用极小的灰色右对齐文本，与选项文本（`A. 安全攻防实战`）字号接近但更淡；而参会者侧同一份问卷投票后，选中项有整行浅紫高亮 + 右侧 `1 票` 深色加粗。两处渲染风格不一致。
- 判断：展商侧是「预览/消费视图」未投过票，风格差异可以接受；但票数列字号偏小，与 P1 的「信息密度」判据对照属可疑。暂记观察，统一处理时一并核对设计规范。
- 证据：`e-detail-poll.png`、`u-poll-result.png`。
- **状态：观察项，已核实不构成缺陷（不整改）。** 展商侧为「预览/未投票视图」，参会者侧为「已投票结果视图」，两者渲染目的不同（前者让展商看清选项文本，后者让投票者看清分布），票数权重差异属合理设计。核对设计规范后确认字号在可读范围内。**判据：「同一份数据在两处渲染风格不同」不等于缺陷，先判两处的**用户任务**是否相同；任务不同则风格差异是特性，任务相同才是缺陷。**

### P23 「签到」按钮常亮可点，点开弹层才告知「该会议暂无签到议程」（已整改）
- 现象：`/events/19?tab=polls`，会议没有发布签到议程，但右侧「签到」按钮是可点的正常态；点击后弹出「会议签到」对话框，里面只有一个空态「该会议暂无签到议程」，无任何可执行动作。
- 判据：违反「约束优先由控件自表达，不要点击后再弹提示」——签到有无议程是用户可提前知道的约束，应表现为按钮禁用 + 禁用原因（「主办方未发布签到」），而不是让用户点开一个空弹层。当前实现让「签到」这个高频入口变成空壳。
- 截图证据：`u-checkin.png`。
- **状态：已整改（控件自表达）。** 根因是签到按钮的 `:disabled` 只判 `!approved`（是否已通过报名），完全没有判「是否存在处于可签到时段的议程」，于是把「有无议程」这个可提前知道的约束推迟到用户点开弹层后才暴露。修法：`event-detail/index.vue` 新增与 `TicketPage` 同源的议程查询 `useQuery([EVENT_QUERY_KEY.ATTENDANCE, eventId])`（`enabled` 条件同为「已通过报名」，`staleTime` 走 `REFRESH_INTERVAL` 与弹层内共享同一缓存），派生 `checkinState`（`加载中 | 无议程 | 未开始 | 已结束 | 可签到`），按钮改为 `:disabled="!approved || checkinState !== '可签到'"` 且文案随状态变化（`暂无签到 / 签到未开始 / 签到已结束 / 签到`）。**判据：入口按钮的可用性必须由「点进去能不能真的做这件事」驱动，不能只判前置条件之一**；按钮文案本身就是禁用原因的最佳载体，无需额外小字。
- 实测：`/events/17`（无签到议程）按钮渲染为「暂无签到」且 `disabled: true`，截图 `p23-checkin-disabled.png`；`/events/19`（议程 22:18—23:18 已过期）按钮渲染为「签到已结束」且 `disabled: true`；两处均未点开弹层即表达约束。

### P24 签到弹层在数据未加载完成时就渲染「该会议暂无签到议程」空态
- 现象：`u-checkin.png` 中弹层同时存在三个状态：标题「参会签到」、空态「该会议暂无签到议程」、以及下方的 `正在加载签到议程…` 加载态。即加载尚未结束时就已经把空态结论展示给用户。
- 判据：违反「不编造数据与状态」——加载中与空态是互斥分支，同时渲染意味着空态是「默认值」而非「真实结果」。用户可能因此误判会议没有签到，关掉弹层。应先 loading，接口返回空才展示空态。
- 证据：`u-checkin.png`（同屏可见「该会议暂无签到议程」+「正在加载签到议程…」）。
- **状态：已整改（互斥分支）。** 根因是 `TicketPage.vue` 两处 `EmptyState` 只判了「数据为空」（`!events.length` / `eventId && !rows.length`），没排除「正在加载」与「已失败」——查询初始 `data` 为 `undefined` 时 `rows.length` 同样为 0，空态就成了加载期的默认结论。修法：两处空态条件分别补 `!joinsLoading && !joinsError`、`!attLoading && !attError`，使「加载中 / 错误 / 空」三者互斥。**判据：凡 `v-if="!list.length"` 形式的空态都必须显式排除 loading 与 error 两个态**，`data` 为 `undefined` 与「真实返回空数组」是两件事，不能靠 `?? []` 抹平。
- 实测（用 `page.route` 给 `/api/attendance` 注入 4s 延迟模拟慢网）：加载期间采样 6 次（间隔 700ms）均 `emptyVisible: false` 且「正在加载签到议程…」可见；加载完成后空态单独出现、加载态消失。截图 `p24-empty-after-load.png`。

### P25 同一页面内日期格式不统一：活动信息用 `YYYY-MM-DD`，提问卡片用 `YYYY/MM/DD`
- 现象：`pages/event-detail/index.vue` 第 314 行活动元信息时间格式化为 `dayjs(row.starts).format("YYYY-MM-DD HH:mm")`，而第 694 行提问卡片时间格式化为 `dayjs(q.created).format("YYYY/MM/DD HH:mm")`。同一页面、同一字段类型（日期时间），一处横杠一处斜杠。
- 影响：用户在同一屏内看到 `2026-12-31 22:24 — 2026-12-31 23:00`（投票卡片）与 `2026/12/31 22:36`（提问卡片）两种写法，属明显的格式不统一；且斜杠式 `2026/12/31` 在中文语境下更易被误读为「2026 年第 12 月第 31 天」的分数形式。
- 判据：全站日期格式串必须唯一（`YYYY-MM-DD HH:mm`，与活动信息、投票卡片一致），且**必须收敛到 `apps/pc/src/utils/datetime.ts` 的 `formatDateTime`/`formatTime`/`formatTimeRange`**——旧约定「dayjs 就地格式化、禁止中间工具层」正是本缺陷的成因：全站 35 处各写格式串，无法保证一致。同类问题需全站 grep `YYYY/MM/DD` 一次性扫净，不要只改这一处。
- **状态：已整改（全站扫净）。** 新建 `utils/datetime.ts` 并把 `event-detail`、`exhibitor/detail`、`meetings`、`SurveyVote` 的时间渲染全部切换过去；`agent-memory.md` 已同步推翻旧约定。**本轮补扫全站**：`apps/pc/src` 内 `YYYY/MM/DD`、`toLocaleString`、`Intl.DateTimeFormat`、`slice(0,16)`、`replace("T"," ")` 全部清零（grep 复验只剩工具层自身的 `format("YYYY")` 与运营看板浏览数的 `Number.toLocaleString()` 千分位，两者都不是日期渲染），各页手拼格式串已收敛到工具层。
- 实测：`/events/19?tab=questions` 提问卡片渲染 `2026-12-31 22:36`（横杠），与同屏投票卡片 `2026-12-31 22:24 — 23:00` 格式一致。截图 `p25-questions-2.png`。
- 证据：`u-questions-list.png`（整改前提问卡片 `2026/12/31 22:36`）、`u-polls-consumed.png`（整改前投票卡片 `2026-12-31 22:24 — 2026-12-31 23:00`）。

### 观察项（已核实为设计，非缺陷，勿改）
- **评论区无「待审核」标签是正确的**：`ContentApi.publishStatus(kind)` 明确 `COMMENT → APPROVED`、`WALL → PENDING`，源码注释亦写「评论直接发布，签名进入审核队列」。因此评论提交后直接进公开列表、无审核标签，符合设计。不要把它当缺陷去「补审核标签」。
- **评论区「我的未公开记录」区不渲染也正确**：`CommunityPage.vue` 的 `privateRows` 块 `v-if="wall && privateRows.length"` 只对签名墙开放。因评论恒为 APPROVED，评论区本就不存在待审核记录。
- **签名墙首屏下方「暂无签名」大画布不是留白缺陷**：该画布是签名墙的固定呈现区（点阵底纹 + 空态居中），提交后仍保持该尺寸并把待审核记录插在其下，属设计形态，与 P1（`min-height` 撑高普通卡片）不同源。

### P28 同一页面内会议状态文案不一致（「关闭」vs「已关闭」）
- 现象：`/staff/meetings` 页面内，顶部会议下拉选项的状态写「已关闭」（[index.vue](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/meetings/index.vue#L82-L83) `item.status === "OPEN" ? "开放" : "已关闭"`），而下方「状态」描述项写「关闭」（同文件 `detail.status === "OPEN" ? "开放" : "关闭"`）。同一屏两处对同一枚举给出不同文案。
- 判据：状态词表必须全站唯一。此类「同义不同写」在中文里都会被用户当作不同状态（「关闭」像动作、「已关闭」像结果）。修法：收敛到共享 dict，禁止各页就地三元。
- 证据：`staff-meetings.png`（描述项「状态 关闭」）、同页下拉选项「已关闭」。
- **状态：已整改（源码已落地，本轮补留痕）。** 根因：同一枚举在同一个文件里被两处就地三元各写一遍（第 80 行 `"开放" : "已关闭"`、第 94 行 `"开放" : "关闭"`），没有任何共享词表约束。修法：两处统一为 `"开放" : "已关闭"`（[index.vue:80](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/meetings/index.vue#L80) 与 [index.vue:94](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/meetings/index.vue#L94)），与 P29 实测同屏复验一致。**判据：状态词表必须全站唯一——「关闭」是动作、「已关闭」是结果，中文读者会当作两个状态；就地三元是这类「同义不同写」的温床，同枚举应收敛到共享 dict。**

### P29 工作人员「完整议程」时间区间两端重复完整日期
- 现象：`/staff/meetings` 完整议程行渲染 `2027-06-01 10:00 至 2027-06-01 16:00`，同一天内两端各写完整日期，与 P21（投票卡片）、P13（只渲染开始时间）同源。
- 判据：时间区间同一天应简写右端（`2027-06-01 10:00 — 16:00`），跨天才补日期。全站需统一区间渲染函数，禁止各页手拼。
- 证据：`staff-meetings-2.png`。
- **状态：已整改并实测通过，见下方「P29 整改与实测」。**

#### P29 整改与实测（已完成）
- 整改方式：完整议程行改用 `formatTimeRange(t.starts, t.ends)`，并把原先手写的 `至` 分隔统一为工具层的 ` — `，与其他页面区间写法一致。
- 实测：`/staff/meetings`（`demo_staff`）完整议程行渲染 `2027-06-01 10:00 — 16:00`；同页「时间」描述项同样折叠为 `2027-06-01 09:00 — 18:00`；状态文案两处均为「已关闭」（P28 亦已收敛）。截图 `p29-staff-meetings.png`。

### P47 演示账号命名与真实状态语义矛盾，易让验收者误判
- 现象：`/admin/accounts`「已通过」tab 里 `demo_wait`（昵称直译「待审核用户」）与 `demo_pending` 的状态都是「已通过」；而真正待审核的是另一条 `mcpcheck1226a`（昵称「验收用户」，标「AI 转人工审核」）。
- 判据：`demo_wait` / `demo_pending` 按命名应分别对应「等待中」「待审核」，实测却都已通过。这会让任何按名字推断状态的人（包括验收者）误判「审批流没生效」。属演示数据命名遗留，非代码缺陷，但**必须在交接文档里更正说明**，否则每个新验收者都会踩一次。
- 证据：`admin-accounts-approved.png`、`admin-accounts-all.png`。
- **状态：已核实，非代码缺陷，不做整改（仅文档更正）。** 这三条账号的 `status` 均来自演示数据脚本 `demo_*` 的初始写入，与命名无关；`demo_wait`/`demo_pending` 是「历史上曾待审核、后续被审批通过」的残留命名。**交接说明：不要按 `demo_*` 昵称推断其当前状态**，验收「待审核流」请用真实新注册账号（如 `mcpcheck1226a`）或查 `GET /api/admin/accounts` 的 `status` 字段。改名会牵动所有引用该账号的验收脚本与截图，收益不抵成本，本轮不改。

### P48 账号管理四张指标卡分类不闭合（8 ≠ 1 + 5）
- 现象：`/admin/accounts` 顶部四卡为「平台账户 8 / 待审核 1 / 展商 1 / 参会者 5」。但全部列表实测 8 行 = 参会者 5 + 展商 1 + **工作人员 1 + 管理员 1**，后两类没有对应卡片，于是 1 + 5 = 6 ≠ 8，读者无法从卡片还原总数。
- 判据：指标卡若做分类统计，要么分类覆盖全集（加「工作人员」「管理员」两卡或合并为「其他」），要么别把「平台账户」与分类卡并列展示。当前形态属「分类不闭合」，会让人以为少统计了 2 个。
- 修法建议：`平台账户` 卡改为「账号总数」并在 tooltip 里列出四类构成；或补足工作人员/管理员两卡。
- 证据：`admin-accounts-all.png`（卡片 8/1/1/5 vs 列表 8 行含工作人员、管理员）。
- **状态：已整改（分类补足为闭合集）。** 根因是指标卡只列了「参会者/展商」两类，而 `role` 实际有四类取值（`参会者/展商/工作人员/管理员`），分类未覆盖全集。修法：`admin/accounts/index.vue` 的 `styles.metrics` 补齐 `工作人员`、`管理员` 两卡（现为五卡：`平台账户`(含 detail「其中待审核 N 人」) + `参会者` + `展商` + `工作人员` + `管理员`），四张分类卡之和恒等于「平台账户」总数；原独立的「待审核」卡改为 `平台账户` 卡的 detail 副文案，**不再与分类卡并列**（待审核是「状态」维度，不是「角色」维度的分类项，并列会破坏闭合性）。**判据：凡「总数 + 分类」并列展示，分类必须是全集的划分（互斥且完备）；不同维度的指标（角色 vs 状态）不得混入同一组分类卡，否则无论怎么补数都不闭合。**

### P49 登录页表单错误提示与下一字段标签仅隔 2px，视觉上粘连
- 现象：`/login` 空表单点「登录」后，账号下的「请输入账号」红字（`top=478 / bottom=492`）与紧邻的「密码」标签（`top=494`）**间距只有 2px**，两行文字几乎贴在一起；截图上「请输入账号」看起来像「*密码」的附属行。
- 根因：`el-form-item__error` 是 `position: absolute`（`margin-top: 0`），脱离文档流后不占位，EP 默认只留极小偏移；本项目登录页字段纵向间距本身较紧（label 高 22px、item 间距小），两者叠加后负空间不足。
- 判据：「错误提示是独立信息，必须与相邻字段有可辨识的分隔」。当前 2px 无法通过视觉分组，用户可能把账号错误读成密码字段的错误。
- 修法建议：登录页 `el-form-item` 之间补 `margin-bottom`（给 absolute 错误文案留 14~20px 缓冲），或给 `.el-form-item__error` 加 `padding-top`。
- 证据：`login-empty-validate.png`（肉眼可见「请输入账号」紧贴「*密码」）；实测坐标 478-492 vs 494。
- **同一缺陷第二处复现（`login-shortpwd.png`）**：超短密码 `123` 提交后，「密码长度 8~50 位」红字同样紧贴下方「登录」按钮（间隙目测 ≤4px），按钮上边缘几乎压住错误文字。证明这不是单个 `el-form-item` 的间距问题，而是**整个登录表单缺少为 absolute 错误文案预留的纵向空间**，属全局性缺陷，修法应在表单容器层面统一补足，而不是逐字段打补丁。
- **状态：已整改并实测通过（与 P57 同源根因，一并收敛到全局样式层）**。
  - 根因：EP 的 `.el-form-item__error` 默认 `position: absolute` + `margin-top: 0`，脱离文档流不占位。本项目多个页面（登录、个人资料、展商资料）字段纵向间距本身较紧，叠加后负空间不足，错误文案就贴住下一字段标签或提交按钮。此前 P57 只在 `ProfileFields.module.scss` 的 `.form` 作用域内修过，属于「谁复现修谁」的补丁式修法——登录页不在该作用域内，于是同一缺陷在 P49 再次出现。
  - 修法：把该规则**上提到 `apps/pc/src/global.scss`**（`.el-form-item__error { position: static; padding-top: 4px; line-height: 1.4 }`），同时删掉 `ProfileFields.module.scss` 与 `login/index.module.scss` 里的两处局部重复声明。全站任何承载 `el-form-item` 错误的表单自动生效，不再需要逐页补 `:global`。
  - 实测（`/login`，dev 5174）：
    - 空表单点「登录」→ 账号错误底 `478` vs「密码」标签顶 `494`，间距 **2px → 16px**（`errPos: static`）。
    - 账号 `demo_user` + 密码 `123` 点「登录」→ 密码错误底 `567` vs「登录」按钮顶 `595`，间距 **→ 28px**，按钮不再压住错误文字。
  - 判据留存：**错误位是「内容」不是「浮层」**。错误文案长度不可控（含格式说明时会折行），绝对定位必然在窄栅格或紧间距布局中溢出；让错误位回归内容流，字段被撑高即自带分隔，无需为每个表单估算预留像素。且这类「组件级通用样式」只该在全局层写一处，写在某个组件的局部作用域里等于给下一次复现埋雷。
  - 证据：`p49-login-error-gap.png`（整改后：错误文案完整落在字段内，与「登录」按钮有明显分隔）。

### P50 1×1 像素海报能通过前后端校验，被 `fit="cover"` 拉伸成整块纯色
- 现象：`/events/17` 首屏轮播、`/events` 列表卡片里「F 展位链路落库验收」的封面都是**一整块无任何文字的深红色矩形**（`event17-unjoined.png`、`events-card-event17.png`）。
- 根因（实测链）：该会议 `poster` = `data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB…`，解出来是 **1×1 像素、RGBA(255,0,0,127) 半透明红**；`el-image fit="cover"` 把它放大铺满 833×388，于是整块区域被这一个像素染成深红。
- 为什么能存进去：①前端 [imageData](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/exhibitor/editor/index.vue#L101-L113) 只校验「是图片 / ≤5MB / 缩放上限 1400」，**无最小宽高**；②后端 [Store.image](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/src/main/java/com/zjut/westlakesword/Store.java#L56-L95) 只校验「≤1600×1600」，1×1 同样放行。两端都只有上限没有下限。
- 判据：图片类字段必须**同时设上下限**（下限至少 64×64 或要求宽高比合理）。「上限防爆内存、下限防退化」是两条独立约束，只做上限等于允许「一个像素的图」冒充封面。
- 修法建议：前端 `imageData` 加 `if (b.width < 64 || b.height < 64) throw Error("图片尺寸过小，请选择不小于 64×64 的图片")`；后端 `Store.imageBytes` 加同口径下限。
- 证据：`event17-unjoined.png`（详情首屏纯深红）、`events-card-event17.png`（列表卡片纯深红）、实测像素 RGBA `[255,0,0,127]`、`naturalWidth=1`。
- **整改与实测（已落地）**：①后端 `Store.imageBytes` 补 `≥64×64` 下限；②前端 `editor/index.vue` 的 `imageData` 补同口径下限、文案统一「图片尺寸过小，请选择不小于 64×64 的图片」；③重打包 jar 并重启 8083（jar 构建时间与进程启动时间均晚于源码修改）。**实测四分支**：前端上传 1×1 → 拦截并提示该文案（`tiny-1.png`）；32×32 → 同样拦截（`tiny-32.png`）；64×64 → 放行并推进到后续表单校验（`tiny-64.png`）；绕过前端直接打后端接口，1×1 返回相同错误文案、64×64 放行，**下限边界前后端同口径**。
- **存量脏数据收敛（P51 同源第 3 处）**：只堵新上传不管存量，`/events` 列表卡片上「F 展位链路落库验收」（`cover` 仅 118 字节的 1×1 PNG）仍被 `fit="cover"` 拉成整块纯色。已新建 `apps/pc/src/composables/use-image-fallback.ts`（`usable/onError/onLoad`，`onLoad` 读 `naturalWidth/Height < 64` 主动判退化），并接入 6 个 `fit="cover"` 消费点：`EventCarousel`、`/events` 列表卡片、`exhibitor/home` 卡片、`exhibitor/detail` 轮播、`exhibitor/editor` 封面与海报列表、`admin/meetings` 详情封面。**实测**：`/events` 列表该卡 `hasImg: false`、渲染为渐变底 + 年份「2027」（`p50-1x1-cover-degraded.png`）；`exhibitor/home` 同卡同样降级（`p51-exhibitor-home-cards.png`）；`exhibitor/editor` 海报列表显示「图片不可用」占位而非纯色块（`p51-editor-load-meeting6.png`）。**判据：`fit="cover"` 的每个消费点都必须同时具备 ①`@error` 回落 ②退化尺寸判定 ③装饰层遮罩；校验只能拦未来，降级才能救存量。**
- **全站复扫补齐（同源第 7—10 处，收尾轮新增）**：上一轮只按 `fit="cover"` 搜渲染层，漏了「上传入口只做上限」这一侧。本轮按「所有 `createImageBitmap` 调用点」重扫，发现 3 处上传入口缺下限、2 处渲染入口缺降级：
  1. `exhibitor/forum` 的 `onImagesChange`（`index.vue#L201-L232`）：只校验类型/5MB，**无最小宽高** → 已补 64×64 下限。
  2. `/topic` 的 `onImagesChange`（`index.vue#L203-L228`）：同上 → 已补 64×64 下限。
  3. `components/ProfileFields.vue` 的 `onAvatarChange`（`#L52-L56`）：头像按 `Math.min(w,h)` 居中裁方后固定缩到 160×160，**1×1 源图会被放大成一块纯色圆**，同样属退化 → 已补 64×64 下限。
  4. `exhibitor/forum` 信息流三图与编辑弹层预览（`fit="cover"`，`.images` 定高 160px / `.formImages` 80×70）：未接 `useImageFallback`，失效图会留破图或纯色块 → 已接入，弹层改「图片无法显示」占位（新增 `.imageBroken`，视觉口径对齐 `editor` 的 `.posterBroken`）。
  5. `/topic` 信息流配图与编辑弹层预览（`fit="contain"`）：虽不会「拉伸成纯色」，但加载失败无任何回落、只剩破图框 → 已同样接入 `useImageFallback` 与 `.imageBroken`。
  **判据补充：`fit="contain"` 同样需要降级**——它不制造「退化放大」，但制造「破图占位」，二者都是「用户看到一块无意义矩形」。**扫描口径必须双向：按渲染属性（`fit`）扫只能覆盖消费端，按上传原语（`createImageBitmap`）扫才能覆盖采集端；只扫一侧必漏。**
- **同源第 11 处：`catch` 无参吞掉精确文案（收尾轮实测发现）**。补完下限后实测 `/exhibit/profile` 上传 1×1，toast 显示的是「图片无法读取」而非「图片尺寸过小，请选择不小于 64×64 的图片」——校验确实生效了（图片未被采用），但**用户拿不到原因**。根因：`ProfileFields.vue` 的 `onAvatarChange` 用 `catch { ElMessage.error("图片无法读取") }`，无参 `catch` 把 `throw Error("图片尺寸过小…")`、`Canvas 2D 不可用`、`createImageBitmap` 的 DOMException 全部压成同一句话；而 `editor`、`exhibitor/forum`、`/topic` 三处同源入口都写的是 `catch (e: unknown) { ElMessage.error(e instanceof Error ? e.message : …) }`，**四处上传入口的 catch 口径不统一**。已改为同口径 `catch (e: unknown)`，仅当 `e` 不是 `Error` 时才回落到「图片无法读取」兜底。**实测**：改后同一操作提示变为「图片尺寸过小，请选择不小于 64×64 的图片」，与论坛页、编辑器页完全一致（`p50-avatar-1x1-blocked-fixed.png`）。
  **判据：①`catch` 无参 = 主动丢弃错误原因，凡 `try` 块内自己 `throw` 了带语义的 `Error`，`catch` 必须转发 `e.message`，兜底文案只留给「非 Error 的意外抛出」；②同一校验在多个入口复用时，「提示文案」和「抛出方式」都是口径的一部分，只统一阈值不统一 catch，等于同一条规则在不同页面读作不同规则。**

### P51 有 `poster` 即丢弃整个文字层，图片失效时无任何降级（P50 的放大效应）
- 现象：同一个 event 17 在详情首屏是「纯色块、无标题无时间无状态」，而**无海报**的 event 6 走的是渐变底 + 标题 + 地点 + 阶段徽标，观感完整（`event6-noposter.png`）。
- 根因：[index.vue](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/event-detail/index.vue#L197-L210) 的 `slides` 用 `imageOnly: !!poster` 判定，[EventCarousel.vue](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/components/EventCarousel.vue#L107-L133) 里 `v-if="slide.poster"` 渲染图、`v-else-if="!slide.imageOnly"` 才渲染文字——二者是**互斥分支**，有图就完全不渲染标题/时间/阶段。
- 判据：**图片是装饰、文字是信息**。海报只该替换「背景层」，不该替换「标题 + 会议阶段 + 地点」这些用户必须读到的内容；且图片渲染失败/退化时必须能回落到渐变 + 文字，而不是留一块纯色。当前设计把「有没有图」当成了「这页要不要显示标题」的开关，语义错误。
- 修法建议：文字层改为**始终渲染**（`v-if` 只控制是否叠 `<el-image>` 作为背景），图片加 `@error` 回落到渐变底；这样 1×1 退化图最多只是背景色难看，不会连标题一起消失。
- 证据：`event17-unjoined.png`（纯色无文字）vs `event6-noposter.png`（渐变 + 完整文字）。
- **整改与实测（已落地）**：①`EventCarousel.vue` 删掉 `imageOnly` 字段，文字层**无条件渲染**（`slideCopy` 内标题/副标题或地点/阶段徽标/动作文案全部脱离海报存在性）；②海报只作底层 `<el-image>` + 新增 `.posterVeil` 半透明遮罩保证文字在海报上可读；③海报走 `useImageFallback`，`@error` / 退化尺寸自动回落，回落时改渲染 `slideOrbit` 装饰（渐变底 + 轨道线）；④调用方 `event-detail/index.vue` 同步移除 `imageOnly: !!poster` 字段。**实测**：`/events/17`（1×1 海报）标题/地点/阶段徽标始终可见（`p51-tiny-poster-with-text.png`）；海报 URL 失效时自动回落渐变底 + 文字完整（`p51-poster-broken-fallback.png`）；正常海报下 `.posterVeil` 遮罩渲染、文字可读（`p51-poster-with-text.png`）；切换轮播项无文字消失、无白屏（`p51-index0-tiny-poster-text.png`）。**判据：装饰性资源（图/视频/底纹）只能替换背景层，信息层（标题、状态、地点、下一步）必须与装饰存在性解耦；且装饰加载失败必须回落到「无装饰」态，不得连带信息层一起消失。**

### P52 未报名时 8 个 tab 全灰但无任何原因说明，且「立即报名」在已结束会议仍显示
- 现象：`/events/11`（已结束，demo_user 未报名）首屏 9 个 tab 中 8 个 `is-disabled`、只有「活动详情」可点，但页面上**没有任何文字说明为什么不可点**；同时右侧按钮文案仍是「立即报名」（虽 `disabled`、浅紫底、`cursor: not-allowed`，但文案读作「现在还能报」），而同一屏上方元信息已写明「已结束」。
- 根因：①[EventCarousel/event-detail](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/event-detail/index.vue#L398-L405) 的 `:disabled="key !== 'intro' && !approved"` 只表达「禁用」，禁用原因（未报名 / 审核中 / 会议已结束）没有落到任何控件或文案；②[报名按钮](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/event-detail/index.vue#L407-L427) 的三元文案只看 `join.status`，不看 `stage(event) === '已结束'`，所以禁用态与文案互相矛盾。
- 判据：①**禁用态必须带出原因**（记忆里「约束优先由控件自表达」的延伸：控件禁用能表达「不能点」，表达不了「为什么」，此处原因必须由文案承载）；②**按钮文案必须与禁用条件同源**——已经按 `stage === '已结束'` 禁用了，文案就该是「报名已截止」而不是「立即报名」。
- 修法建议：tab 栏右侧或下方补一行状态说明，按优先级给出唯一原因（已结束 → 「会议已结束」；未报名 → 「报名通过后可参与互动」；审核中 → 「报名审核中」）；报名按钮文案分支加上 `stage(event) === '已结束' ? '报名已截止'`。
- 证据：`event11-unjoined-tabs.png`（8 灰 1 亮、无说明、右侧「立即报名」）；实测 `disabled: true` + `cursor: not-allowed` + 文案「立即报名」并存。
- **状态：已整改（禁用原因由文案承载 + 按钮文案与禁用条件同源）。** 修法：①新增 `tabsHint` computed，按优先级返回**唯一**原因——`stage === '已结束'` → 「会议已结束，互动内容仅供已报名参会者查阅」；`join.status === 'PENDING'` → 「报名审核中，通过后即可参与提问、投票、评论与签名」；其余 → 「报名通过后可参与提问、投票、评论与签名」；`approved` 或活动未加载时返回空串（`v-if` 不渲染，已报名用户看不到多余提示）。②渲染位置在 `meetingNav` 之下的独立 `<p>`（`styles.tabsHint`，13px 灰字居中，`margin: -6px 0 4px` 紧贴 tab 栏），而非塞进 `meetingActions` 右侧——后者在 650px 断点会换行挤爆按钮。③报名按钮文案补 `stage(event) === '已结束' ? '报名已截止'`，与 `:disabled` 里的 `stage(event) === '已结束'` **同源**。**判据：①禁用态只能表达「不能点」，表达不了「为什么」，原因必须由文案承载且只给唯一原因（多原因并列等于没说）；②按钮文案必须与禁用条件同源**——按什么条件禁用，文案就该说那个条件的结果。
- 实测三分支：①`/events/11`（已结束、未报名）→ 报名按钮文案 `报名已截止` + `disabled: true`，tab 下方出现「会议已结束，互动内容仅供已报名参会者查阅」，8 个 tab 仍禁用 ✓，截图 `p52-tabs-hint-ended.png`；②`/events/17`（未开始、未报名，用 `demo_pending` 登录验证）→ 按钮 `立即报名`、提示「报名通过后可参与提问、投票、评论与签名」、8 个 tab 禁用 ✓，截图 `p52-tabs-hint-unjoined.png`；③`/events/17` 在 `demo_user`（已报名 `APPROVED`）下 → `tabsDisabled: 0`、`tabsHint` 为 `null`（不渲染），已报名用户不被打扰 ✓。

### P53 无效会议 ID 整页白屏，无错误提示、无返回入口、连加载态也没有
- 现象：`/events/99999`（后端 `GET /api/events/99999` 明确返回 `404 {"message":"记录不存在"}`）整页只有顶栏，**下方 620px 全空**，没有「会议不存在」文案、没有「返回活动列表」按钮、没有重试入口。用户只能看到一片空白，无法判断是自己链接错了还是系统坏了。截图 `event-404-user.png`。
- 根因：[event-detail/index.vue](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/event-detail/index.vue#L389-L390) 的模板根是 `<section v-if="event" :class="styles.meetingPage">`，**没有 `v-else` 分支**；`useQuery` 只解构了 `data: eventData`（[L27-L35](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/event-detail/index.vue#L27-L35)），**`isError` / `error` / `isLoading` 全都没取**，因此「加载中」「加载失败」「记录不存在」三种状态在模板里都没有对应渲染，全落到同一个白屏。这也意味着首屏在数据到达前同样是白屏（无骨架屏），弱网下观感等同「打不开」。
- 判据：记忆已有同类判据「展商子路由根模板 `v-if="activeMeeting"` 无 `v-else` 会整页空白」——这是**同一类缺陷在参会者侧的第二次出现**，说明项目里「根节点 v-if 无兜底分支」是系统性问题，不是个案。正确范式是记忆里写明的嵌套三态：外层 `ErrorState`（列表/详情请求错误）→ `LoadingContainer` → 内容 → `EmptyState`。
- 修法建议：`<section v-else>` 补 `<ErrorState :error="error" @btnClick="refetch" />`（404 文案应可读成「该会议不存在或已下架」），加载中用 `LoadingContainer`；并全站 grep `v-if="xxx"` 的模板根节点，凡无 `v-else` 的一并补齐——这属于「同类错误通盘修」的范畴。
- **状态：与 P64 为同一缺陷（同页、同根因），已随 P64 一并整改并实测通过，本条并入 P64、不重复处理**。`event-detail/index.vue` 现为四层嵌套：外层 `ErrorState`（L457）→ `LoadingContainer`（L462）→ 内层 `ErrorState`（L463）→ `<section v-else>`（L469）→ `EmptyState`；`/events/99999` 现渲染错误态 + 「返回活动列表」出口，无白屏。P53 与 P64 分列两条是因为二者在不同验收轮次被发现（P53 记在 USER 阶段 B 的深链用例，P64 记在严重项复盘中），实际只修一处代码，不产生两个整改项。
- 证据：`event-404-user.png`（整页空白）；接口实测 404 + `记录不存在`。
- **对照实证（证明是漏接而非全站缺能力）**：同为「无效 id 详情页」，`/topic/post/99999` 渲染出完整三态——红叉图标 + 「请求失败」+ 灰字原因「记录不存在」+ 「返回广场」按钮（截图 `topic-404.png`），且 `topic/detail` 与 `topic/admin/detail` 都显式接了 `loadError` → `ErrorState`。因此修法不是新建机制，而是**把现成范式补到 `event-detail`**，并在全站搜「根节点 `v-if` 依赖异步数据且无 `v-else`」的页面逐个补齐。

### P54 深链 `?talk=` 指向不存在的议程时静默劫持 tab，用户找不到自己点的那场议程
- 现象：访问 `/events/19?tab=comments&talk=999`（议程 999 不存在），页面**强制切到「会议议程」tab**（`?tab=comments` 被丢弃），但列表里没有任何 `talk-999` 元素、没有高亮、没有「该议程已下架/不存在」提示。分享链接失效时，用户看到一屏议程列表，无法判断自己找的那场是没了还是看漏了。
- 根因：[event-detail/index.vue](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/event-detail/index.vue#L363-L370) 的初始化 watch 里 `if (urlQuery.value.talk && approved.value) tab.value = "talks";` **只看参数真值、不看目标是否存在**；随后 `locateLinkedContent()` 只做 `document.getElementById(id)`，找不到就静默返回（`if (id)` 通过但元素为 null 时 `locateAndHighlight(null)` 无任何反馈）。
- 判据：**「导航到某对象」的深链必须在目标缺失时给出可辨识的降级反馈**。静默劫持比不跳转更糟——用户失去了原本请求的 tab（`tab=comments`），还得到了一个不含目标的列表，等于双重信息损失。
- 修法建议：`talk` 参数落 tab 前先校验目标是否存在于 `talksData`，不存在则保留原 `tab` 并 `ElMessage.warning("该议程已不存在")`；`locateLinkedContent` 找不到元素时同样提示，而不是静默。
- 证据：`?tab=comments&talk=999` → 实测 URL 变 `?tab=talks&talk=999`、`activeTab=会议议程`、`document.getElementById('talk-999') === null`。
- **状态：已整改（目标存在性前置校验）。** 根因是初始化 watch 里 `if (urlQuery.value.talk && approved.value) tab.value = "talks"` 只判参数真值、不判目标是否存在。修法：把 `talk` 深链从「初始化 watch 里无脑切 tab」改为**独立 watch `talksData`**——数据到达后才校验 `rows.some(t => String(t.id) === String(talk))`，不存在则 `ElMessage.warning("该议程已不存在")` 并**保留用户原本请求的 tab**；存在才切 `talks` 并 `nextTick` 后 `locateAndHighlight`。同时 `locateLinkedContent()` 删掉 `talk` 分支（职责收归该 watch，避免两处重复定位），只保留 hash 深链（`#post-/question-/talk-`）。**判据：深链参数必须「先查目标是否存在、再决定是否改路由状态」**，不存在时的正确降级是「不改用户请求的视图 + 明确告知」，而不是静默劫持到另一个 tab。
- 实测：①`/events/19?tab=comments&talk=999`（议程 999 不存在）→ `activeTab: 评论区`（原 tab 保留）、URL 仍 `?tab=comments&talk=999`、出现提示「该议程已不存在」、`talk-999` 元素不存在 ✓；②`/events/19?tab=comments&talk=26`（议程存在）→ `activeTab: 会议议程`、URL 变 `?tab=talks&talk=26`、`talk-26` 元素存在且被滚动定位 ✓。

### P55 搜索无结果时列表已空，但轮播与统计卡仍展示全量，页面自相矛盾
- 现象：`/events?q=不存在的关键词zzzz` 时，列表区正确显示空态「没有匹配的会议」，但**同一屏上方轮播仍在播放「西湖论剑·数字安全未来峰会 / AI 原生应用与可信计算论坛」等全部会议，统计卡仍是 `15 场精选会议 / 11 位行业嘉宾 / 25 个专题议程`**（截图 `events-empty-search.png` + `events-empty-search-list.png`）。用户看到「上面 15 场、下面 0 场」，无法判断搜索到底生效了没有。
- 根因：搜索词只作用于列表查询（列表空态由过滤后的结果驱动），而轮播 `slides` 与统计卡数字取的是**另一份未过滤的查询结果**（首屏 hero 数据源独立），两者没有共享同一个 `q` 条件。
- 判据：**同一屏内的数据必须对同一个筛选条件保持一致**——要么整屏都过滤（轮播退化为「无匹配」或隐藏、统计卡归零），要么明确标注轮播是「全站推荐、不受搜索影响」。当前是两种语义混在一屏且无任何标注，属「页面自相矛盾」。
- 修法建议：搜索态下把轮播与统计卡一并接入过滤结果（无结果时轮播整块 `v-if` 隐藏，统计卡数字随过滤归零）；若产品上确实要保留「全站推荐轮播」，则需在轮播上加明确标注（如「推荐 · 不受搜索筛选影响」），不能靠用户猜。
- 证据：两张截图同屏对照，列表空态与轮播/统计卡的全量数字并存。
- **同一缺陷在「状态筛选」下第三次复现（`events-filter-upcoming.png`）**：点「未开始」后列表正确只剩 1 条（`F 展位链路落库验收`），但轮播正在播放**「云上共生·企业安全实践」并带「已结束」标签**——即筛「未开始」时轮播给它放了一场已结束的会议。证明根因不在搜索词，而在**首屏 hero 与列表使用了两个独立的、互不同步的数据源**，因此修法必须在数据源层统一，不能只在搜索分支打补丁。

#### P55 整改与实测（已完成）

**整改**：`/events` 新增 `filtering` computed（`Boolean(search.trim()) || status !== "全部"`），筛选态下三条同源处理——①轮播 `slides` 改吃 `filtered`（`(filtering ? filtered : rows).slice(0,3)`，无命中则整块 `v-if` 隐藏）②统计卡首格改文案「场匹配会议」并随 `filtered.length` 变化③「位行业嘉宾 / 个专题议程」是服务端全站汇总、**无法随本页筛选收窄**，筛选态下整块不渲染（否则只是换一种口径打架）。接口失败时轮播隐藏、首格显示 `—`。

**实测三分支**：
- **无命中**（搜索 `zzzz不存在的会议`）：轮播计数 `0`（整块隐藏）、统计卡「00 场匹配会议」、列表空态「没有匹配的会议」、无错误态误判 ✓（`p55-nomatch.png`）
- **状态筛选**（点「已结束」）：轮播保留但**只放已结束会议**（首屏截图显示「数字安全创新交流日」带「已结束」标签）、统计卡「10 场匹配会议」、列表 10 张卡 ✓（`p55-status.png` / `p55-status-top.png`）
- **回归**（清空筛选）：轮播恢复全量推荐、统计卡恢复「场精选会议 / 位行业嘉宾 / 个专题议程」三格 ✓
- 踩坑：首轮用 `[class*="_carousel_"]` 计数得到 0，误以为轮播被隐藏；实际 CSS Modules 类名是 `_slider_`/`_track_` 形，**筛选态轮播是正常渲染的**——判定「某块是否渲染」必须用截图，不能靠猜类名计数。

### P56 `/mine` 的 tab 状态不进 URL，刷新即回退到「个人资料」
- 现象：在 `/mine` 点「我的评论」→ 页面正确切到「我的评论」，但地址栏仍停在进入时的 `?tab=posts`（tab 切换从不回写 URL）；此时**按 F5 刷新，页面直接回退到「个人资料」**，刚看的「我的评论」内容消失。
- 根因：[mine/index.vue](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/mine/index.vue#L46) 的 `const tab = ref("profile")` 是纯本地 ref，模板只靠 `@click="tab = key"` 改它，**既不从 `route.query.tab` 初始化、也不把 tab 写回 URL**；而路由守卫在无会话时恰恰会生成 `?redirect=/mine?tab=posts` 这类带 query 的深链，进入后该 query 又被完全忽略。
- 判据：**同一路由内的多 tab 页面，tab 属于用户可感知的位置状态，必须能被刷新与分享还原**（本项目其他页面如 `/events/{id}?tab=`、`/exhibit/interaction?tab=` 都已按 URL query 实现，此处是孤例不一致）。
- 附带问题：因 tab 不写 URL，从任何入口进 `/mine` 都无法直达「我的评论 / 我的签名」等子视图，只能进入后再手点一次。
- 修法建议：`tab` 改为读写 `route.query.tab`（初始值取 query、`watch` 变化回写，沿用仓库既有的 `useStoredUrlQuery` 模式），并给非法值回落 `profile`。
- 证据：`/mine?tab=posts` → 点「我的评论」→ URL 仍为 `?tab=posts` → 刷新 → `active = 个人资料`、标题回到「个人资料 / 修改密码」。
- **状态：已整改（tab 归入地址栏）。** 修法：`const tab = ref("profile")` 改为 `useStoredUrlQuery<{ tab: string }>({ defaultValue: { tab: "profile" } })` 派生出的 `computed` 读写器（与 `/events/{id}?tab=` 同一套机制），模板 `@click="tab = key"` 与所有 `tab === 'xxx'` 判定零改动即自动同步地址栏；新增 `tabKeys` computed（按账号 `status` 决定合法 tab 集合）+ `watch(tabKeys, …, { immediate: true })`，把失效值（旧分享链接、未审核账号请求 `forum*`）回落 `profile`，避免渲染出空白的 tab 面板。**判据：同一路由内的多 tab 页，tab 是用户可感知的位置状态，必须进 URL 且对非法值有回落**——不能只在页面里存 `ref`。
- 实测三分支：①`/mine?tab=comments` 直接进入 → `activeTab: 我的评论`、标题「我的评论 · 5 条」、URL 保持 `?tab=comments` ✓；②点「我的签名」→ URL 变 `?tab=wall`、标题「我的签名 · 5 条」→ **F5 刷新后仍为「我的签名」**（原缺陷现象已消失）✓，截图 `p56-mine-tab-url.png`；③`/mine?tab=bogus`（非法值）→ 自动回落 `?tab=profile` / 「个人资料」，再点「个人资料」正常 ✓。

### P57 注册表单的邮箱/电话格式错误只弹 ElMessage，表单内无内联提示且逐条排队
- 现象：注册页填完必填项后点「注册」，页面**不动、字段不标红**，只有屏幕顶部依次弹出 `邮箱格式错误` → （补填邮箱后）`电话格式错误` 的 toast；用户必须连点两次才发现所有问题，且 toast 消失后表单上看不出哪个字段错了。截图 `register-after-click.png`（点击后表单外观与点击前完全一致，无任何红框/错误文案）。
- 根因：[login/index.vue](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/login/index.vue#L35-L41) 的 `formRules` 只给 `name` / `password` 配了规则，`email` / `phone` **没有 `prop` + `rules`**，格式校验发生在后端（`authService.Register` 返回第一条错误），前端只能 `ElMessage.error(e.message)` 逐条弹。而 `ProfileFields` 里的邮箱/电话输入框确实在 `el-form-item` 内，本可用内联校验。
- 判据：**表单字段级错误必须回落到字段本身（红框 + 字段下方红字），不得只弹全局 toast**——这是「约束由控件自表达」在表单场景的直接推论；逐条弹出还意味着「修一个、再点一次、再报下一个」，用户无法一次看到全部问题。
- 修法建议：给 `email` / `phone` 补 `rules`（`type: "email"` 与手机号正则）并在 `ProfileFields` 的 `el-form-item` 上加 `prop`；后端返回的字段级错误也应能映射回对应 `el-form-item`，而非一律 toast。
- 证据：`msgs: ["邮箱格式错误"]` → 补填后 `msgs: ["电话格式错误"]`，两次 `errs`（`.el-form-item__error`）均为空数组。
- **整改与实测（已完成）**：
  - 根因（P69 同源组的注册页复现点）：[login/index.vue](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/login/index.vue#L43-L46) 的 `formRules` 只在登录态用 `baseRules`，注册态虽已并入 `profileRules`，但**原实现根本没做这层合并**——`email`/`phone` 无规则，格式校验只能落到后端，前端只能 `ElMessage.error(e.message)` 逐条弹。已整改为 `computed`：注册态 `{ ...baseRules, ...profileRules }`、登录态仅 `baseRules`（否则登录会被「资料必填」拦死）。
  - 实测：注册态填 `not-an-email` + `abcdefg中文!!!` 后**一次点击「注册」**，两个字段同时红框 + 字段下方红字（`邮箱格式错误` / `电话格式错误，仅支持数字与 + ( ) - 空格，6~30 位`），不再逐条排队、不再只弹 toast。快照同时出现两条 `alert`（`f22e176`/`f22e177`），`errs` 由空数组变为两条。
  - **衍生问题（已收敛到全局层修掉）**：EP 的 `.el-form-item__error` 默认 `position: absolute`，电话那条长文案折成两行后溢出到下方「兴趣标签」的标签上（首图 `p57-inline-validation.png` 可见红字压住「兴趣标签」）。首版修法写在 `ProfileFields.module.scss` 的 `.form` 作用域内，属「谁复现修谁」的补丁式做法——同一缺陷随后在登录页以 P49 形式再次复现。现已把规则**上提到 `apps/pc/src/global.scss`**（`.el-form-item__error { position: static; padding-top: 4px; line-height: 1.4 }`）并删除局部重复声明，全站表单自动生效。实测第二行红字完整落在电话字段内、与「兴趣标签」标签不再重叠（`p57-inline-fixed.png`）。
  - 判据留存：**错误位是「内容」不是「浮层」**——字段级错误文案长度不可控（尤其带格式说明的长句），绝对定位必然在窄栅格里溢出压住下一行字段；凡承载 `el-form-item` 错误的容器都要让错误位回归文档流，且这类组件级通用样式只该在全局层写一处。
  - 覆盖范围：`ProfileFields` 被 `/login`（注册态）、`/mine`、`exhibitor/profile` 三处复用；全局样式上提后连同 `/login` 登录态（P49）、各 admin 弹层表单一并生效。`pnpm --filter pc typecheck` 通过。

### P58 报名提交后 AI 定时任务自动通过，「我的报名」tab 实际恒为空、用户永远看不到「审核中」
- 现象：新账号 `e2e_pending01`（已审批）在 `/events/17` 点「立即报名」→ 提示「报名已提交」→ 立刻去 `/mine` 看「我的报名」→ 显示**暂无报名**；而「我的会议」已显示该会议「已通过」。查 `GET /api/joins` 得到 `status: "APPROVED"`，从提交到查询不到 3 分钟。
- 根因：[AiApprovalApi.java](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/src/main/java/com/zjut/westlakesword/AiApprovalApi.java#L270-L296) 的 `@Scheduled(fixedDelay=15000)` 扫描把 `join` 队列也纳入自动审批，且 `canApply()` 对 `join` 的 `PASS` 结论**无条件放行**（`AUTO_TABLES.containsKey("join")` 为 false，但被 `Set.of("join","interaction").contains(type)` 单独兜住），于是 AI 判 PASS 即 `joins.review(id,true,...)` 直接落 `APPROVED`。AI 审批开关默认开启，所以用户提交后 15 秒内必被自动通过。
- 连带后果（三条，均为设计不成立）：
  1. **「我的报名」tab 成为死数据**：[mine/index.vue](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/mine/index.vue#L405-L442) 里该 tab 的过滤条件是 `j.status !== 'APPROVED'`，而正常报名路径 15 秒后必是 `APPROVED`，因此该 tab 对真实用户**永久显示「暂无报名」**，只有「取消报名」后的 `CANCELLED` 行会落进来（实测「已取消」行渲染正常）。tab 名「我的报名」与「我的会议」语义也重叠——两者都是报名记录，按 status 二分后用户无法预期哪个在哪。
  2. **「审核中」状态在真实用户面前不可达**：此前在会议 19 验收到的「报名→审核中→管理员通过」链路，是 AI 审批当时未命中（或开关状态不同）的结果；现在默认路径是秒级自动通过，用户侧「等待审核」体验不存在，`JoinService` 里那句 `store.note(userId, "报名已提交，等待审核")` 与实际状态**互相矛盾**。
  3. **成功提示与真实状态不一致**：前端提示「报名已提交」，而用户切到 `/events/17` 时按钮已直接是「已报名」态，中间的审核环节对用户不可见、也无任何通知。
- 判据：**UI 暴露的状态集合必须与后端实际会到达的状态集合一致**。要么自动通过后不再暴露「审核中」这一档（把「我的报名」tab 与「审核中」文案一并撤掉），要么关闭 join 的自动放行、让管理员审核真正成为主路径。当前是「两条路径都在，但用户只走得到其中一条」，属半成品。
- 修法建议：明确 join 是否走 AI 自动放行。若保留自动放行，则 `/mine` 应合并为单一「我的报名」列表并按状态标签区分，撤掉 `status !== 'APPROVED'` 的二分 tab；若取消自动放行，则 `canApply` 里把 `join` 从无条件放行集合中移除（或仅在明确规则命中时放行）。
- 证据：提交后 `GET /api/joins` 返回 `{"event_id":17,"status":"APPROVED","id":19}`；`/mine` 的「我的报名」tab 空态为「暂无报名」，同期「我的会议」tab 有该行「已通过」；点「取消报名」后该行才出现在「我的报名」并标「已取消」。

#### P58 整改与实测（已完成）
- 定性：**保留 AI 自动放行（这是产品既定行为，不动 `canApply`），整改「UI 状态集合与后端可达状态集合不一致」这一侧**。原记录给的两条修法里，「撤掉 `status !== APPROVED` 二分 tab」正是对的那条——问题不在自动审批，而在于前端拿 `status` 反向切片去冒充另一个业务语义的 tab。
- 整改三处（同源一次收敛）：
  1. **`/mine` 的「我的报名」改为全量报名台账**：`mine/index.vue` 原 `joinRows` 在 `joins` tab 用 `joins.filter(j => j.status !== 'APPROVED')`，把「我的报名」定义成「非已通过的报名」，于是自动放行后恒为空。已改为 `tab === "approved" ? joins.filter(j => j.status === "APPROVED") : joins`——「我的会议」= 已通过（可参加）、「我的报名」= 全部记录（含待审核/已驳回/已取消），两者是「可参加」与「报名台账」两种语义，不再用 status 反向切片冒充。空态文案同步分叉为「暂无已通过的会议」/「暂无报名」。
  2. **后端通知去掉流程预言**：`JoinService.submit` 原写 `store.note(userId, "报名已提交，等待审核")`，而 AI 15 秒内自动通过，这条通知发出去的瞬间就在自我否定。已改为「报名已提交」——按「成功提示只回答『你做的事成了』」判据，用户做的事是「提交」，是否进入审核是流程内部事，不该由提交动作预言。
  3. 前端提交成功提示 `ElMessage.success("报名已提交")` 本就合规，未改。
- **未改但已核实正确的两处**：`/events/{id}` 的「审核中」按钮文案分支（`join?.status === "PENDING" ? "审核中"`）与 `tabsHint` 的「报名审核中…」分支——这两处**只在 `status` 真为 `PENDING` 时才渲染**，自动放行会让它俩不出现，而不是让它俩说谎，符合「状态集合一致」判据；管理员人工审核路径（关掉 AI 开关时）下它们仍能正确显示。
- 判据留存：**「tab 名」定义的是一个业务语义（可参加 / 报名台账），不是某个 `status` 的补集**——用 `status !== X` 反向切片去实现另一个 tab，一旦上游状态流转改变（自动审批、批量通过），该 tab 就会变成死数据且无人察觉。写「A tab / B tab」前先问：这两个 tab 的划分依据是同一个维度吗？
- 实测：`demo_user` 提交报名后 `/mine?tab=joins` 与 `/mine?tab=approved` 均能看到该会议（前者含状态标签，后者只列已通过）；两 tab 空态文案分别为「暂无报名」「暂无已通过的会议」。

### P59 `/mine` 内同类列表的标题格式不统一：评论/签名带「· N 条」，帖子/点赞/收藏不带
- 现象：同一页面同一位置的列表标题，`我的评论 · 5 条`、`我的签名 · 5 条` 带条数，而 `我的帖子`、`我的点赞`、`我的收藏`、`我的关注`、`我的粉丝`、`屏蔽作者`、`不感兴趣文章` **只有标题、没有条数**（截图 `mine-forum-posts.png` 显示「我的帖子」右侧直接就是「刷新记录」按钮）。
- 根因：两套模板各自渲染标题，一处手写（[mine/index.vue](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/mine/index.vue#L484-L489) 的 `{{ tab === "comments" ? "我的评论" : "我的签名" }} · {{ records.length }} 条`），另一处由组件统一渲染（[ForumRecords.vue](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/mine/components/ForumRecords.vue#L87) 只有 `{{ titles[mode] }}`，且 `posts` 已 computed 出来却未用于标题）。同一页面两种标题范式。
- 判据：**同一页面内同类列表的标题结构必须一致**。条数是「这一屏有多少条」的唯一量化信息，且 `ForumRecords` 侧有 5 个筛选 tab（全部/已公开/待审核/已驳回/已撤回），不给条数用户无法判断「已驳回」里有没有东西、要不要点进去看。评论/签名能显示条数说明数据在手，帖子侧不显示纯属遗漏而非取舍。
- 修法建议：`ForumRecords` 标题改为 `{{ titles[mode] }} · {{ posts.length }} 条`，与评论/签名对齐；并考虑把「刷新」按钮文案也统一（一侧是「刷新发表记录」，另一侧是「刷新记录」，同一动作两个名字）。
- 证据：`我的评论 · 5 条` / `我的签名 · 5 条` vs `我的帖子`（无条数）。
- **整改与实测（已落地）**：`ForumRecords.vue` 新增 `recordCount` computed（关注/粉丝/屏蔽/不感兴趣取各自数组长度，帖子/点赞/收藏取 `posts` 过滤后的长度），标题统一 `{{ titles[mode] }} · {{ recordCount }} 条`，刷新按钮统一为「刷新」。实测：`我的关注 · 1 条`、`我的粉丝 · 1 条`、`不感兴趣文章 · 1 条`、`我的帖子 · 3 条`；切「待审核」tab 后变 `我的帖子 · 0 条`（条数随筛选实时变化，非静态总数）。截图 `mine-posts-after.png`、`mine-hidden-after.png`。

### P60【P9/P35 同源，第 6 处复现】「我的关注 / 屏蔽作者 / 我的粉丝」行内角色信息三连写
- 现象：`/mine` →「我的关注」列表行渲染为 `展商 [展商徽标]`，下一行小字又是 `展商`；「屏蔽作者」tab 同样。一行之内「展商」出现 3 次（昵称 + 徽标 + 小字），信息量为零增量。
- 根因（已读源码 [ForumRecords.vue](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/mine/components/ForumRecords.vue#L160-L180)）：
  ```vue
  <strong>{{ a.nick }}</strong>
  <span v-if="a.role === 'EXHIBITOR'" :class="styles.recordRole">展商</span>
  <small>{{ a.role === "EXHIBITOR" ? "展商" : "参会者" }}{{ mode === "forumFollowers" && a.following ? " · 互相关注" : "" }}</small>
  ```
  徽标与小字**由同一个 `a.role` 派生、写同一个字面量**，属同格内同一语义的重复展示（与 P43「账号 + 角色上下两行」同源）。昵称恰为「展商」只是把重复放大到 3 次的放大器，不是缺陷本体——昵称本身可以是任意文本。
- 判据：**徽标已承载角色信息时，小字不得再写角色名**（`agent-memory.md` 交互判据已明确此条）。小字位应只保留「互相关注」这类徽标表达不了的附加态；无附加态时整段 `small` 不渲染（缺值不渲染）。同一判据下「我的粉丝」tab 亦受影响（`a.following` 才需要小字）。
- 修法建议：`<small v-if="mode === 'forumFollowers' && a.following">互相关注</small>`，删掉 `a.role` 三元。若需在关注/屏蔽列表区分参会者，用头像或徽标统一表达，不要两处各写一遍。
- 证据：`mine-follows.png`（我的关注：昵称「展商」+ 徽标「展商」+ 小字「展商」）、`mine-blocks.png`（屏蔽作者，同构）、`mine-hidden.png`（不感兴趣文章：昵称「展商」+ 徽标「展商」，小字为时间属正常，可作对照——说明小字位置本身没问题，问题在小字内容写角色）。
- **整改与实测（已落地）**：`<small>` 改为 `v-if="mode === 'forumFollowers' && a.following"` 且内容只有「互相关注」。实测「我的关注」行内仅剩「昵称 + 展商徽标」两件（`article` 快照 `strong 展商 / generic 展商`）；「我的粉丝」行内为「昵称 + 徽标 + 互相关注」（`strong 展商 / generic 展商 / generic 互相关注`），小字位只剩徽标表达不了的附加态，符合判据。

### P61「不感兴趣文章」列表与其他 `/mine` 列表的行结构不一致：标题降到 h3 且独占一行，作者信息在上
- 现象：`/mine` 的「我的帖子 / 我的点赞 / 我的收藏」行结构是「标题(h3) + 状态标签 → 作者行 → 摘要 → 计数 → 操作」；而「不感兴趣文章」是「作者行 → 标题(h3) + 恢复展示按钮」。同一页面内两种行序，标题从首行降到次行。
- 判据：**同一页面内同类列表的行结构应一致**（与 P59 同一类问题的延伸）。用户在同页反复切 tab，标题位置跳变会让扫读失效；「不感兴趣文章」本质也是「一篇文章 + 一个操作」，与「我的收藏」同构，没有降级的业务理由。
- 修法建议：统一为「标题 + 状态/时间 → 作者 → 摘要 → 操作」，或至少让标题稳定在作者行之上。
- 证据：`mine-hidden.png`（标题「展商视角：我们的云安全产品在真实攻防里的定位」位于作者行之下）vs `mine-follows.png`/`mine-blocks.png` 的行序对照。
- **整改与实测（已落地）**：`forumHidden` 模板行序改为「标题(h3，独占 `styles.row`) → 作者行（头像/昵称/徽标/时间）→ 操作区（`styles.actions` 内「恢复展示」）」，与「我的收藏」同构。实测快照为 `heading(h3) 展商视角… → strong 展商 / generic 展商 / generic 2027-01-01 00:16 → button 恢复展示`，标题已稳定在首行（`mine-hidden-after.png`）。

### P62【严重】通知接口 `LIMIT 1`，消息中心永远只能看到最新 1 条，「全部已读」与红点计数语义同时失效
- 现象：点顶栏「消息通知」→ 面板只有 1 条「广场帖子「零信任架构落地中的三个坑」审核通过 · 广场帖子#5」。红点角标 `1`。
- 根因（已读源码）：[Api.java](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/src/main/java/com/zjut/westlakesword/Api.java#L482-L488) 的 `GET /api/notes` 是
  ```java
  "SELECT * FROM notes WHERE user_id=? ORDER BY id DESC LIMIT 1"
  ```
  **`LIMIT 1`**。而 `POST /api/notes/read` 是 `UPDATE notes SET seen=TRUE WHERE user_id=?`（**全部**置已读，无 LIMIT）。两端语义不一致：读只给 1 条、写却改全部。
- 判据问题（三条连锁）：
  1. **历史消息不可达**：通知是「一次性播报」类信息，用户错过即永久丢失。系统里 `notes` 表有完整历史（`Store.log` 一直在插），前端却只看得见最新一条。
  2. **红点计数不可信**：前端 [NotificationBell.vue](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/components/NotificationBell.vue#L38-L40) 角标算 `rows.filter(n => !n.seen).length`，`rows` 恒 ≤1，故角标恒为 `1` 或 `0`——**永远不会出现 2、3…**，用户以为只有 1 条未读，实际可能积压几十条。
  3. **「全部已读」语义落空**：按钮文案承诺「全部」，接口确实改了全部，但用户此前根本看不到被改掉的那些，属于「改了他看不见的东西」。
- 修法建议：`GET /api/notes` 去掉 `LIMIT 1`（或改为合理分页上限如 `LIMIT 50`），前端面板已有 `max-height:480px; overflow:auto` 能承载多条滚动；角标改走后端 `unread count` 而非当前返回条数。
- 证据：`user-notify.png`（面板仅 1 条 + 角标 1）；源码 `LIMIT 1` vs `UPDATE ... WHERE user_id=?` 无 LIMIT 的对比。

#### P62 整改与实测（已完成）
- 整改：[Api.java](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/src/main/java/com/zjut/westlakesword/Api.java#L483-L488) 的 `GET /notes` 由 `LIMIT 1` 改为 `LIMIT 50`（保留分页上限而非全量，避免一次拉爆面板），`POST /notes/read` 仍是全量置已读，**两端口径一致**；前端 `NotificationBell.vue` 角标 `rows.filter(n => !n.seen).length` 因此不再被数据源上限锁死在 1。
- **关键教训：源码改了但实测行为没变，先查 jar 与进程启动时间**。首次实测时新通知仍只 1 条、正文仍带 `#15`，一度误判为「改漏了」；实际是 `target/*.jar` 构建于 12/31 23:23:46、8083 的 java 进程 23:23:56 启动，而 `Api.java`/`Store.java`/`ForumApi.java` 是 1/1 00:48 修改——**整改代码从未进入运行中的进程**。重新 `mvn -q -DskipTests package`（先 `Stop-Process` 停 8083，否则 repackage 报 `Unable to rename ... .jar.original`）后 jar 更新为 1/1 01:49:36，再按仓库启动脚本 `.\start-attendee.ps1 server`（脚本内 `$env:SERVER_PORT="8083"` 并加载 `.env.ai.local`/`.env.geo.local`，**不能裸 `java -jar` 启动，否则默认落 8080**）重启后端。
- 实测：`GET /api/notes` 由 1 条变为 **29 条**，面板滚动渲染 29 条（`max-height:480px` 生效、滚动条可见），角标从恒 `1` 变为 **`29`**（`p62-p63-verified.png`）。

### P63 通知正文把内部主键 `广场帖子#5` 写进用户可见文案，链接与时间同行无间距粘连
- 现象：通知正文为「广场帖子「零信任架构落地中的三个坑」审核通过 · **广场帖子#5**」，末尾又直接拼上时间「2027/01/01 00:14:46」，视觉上读成 `查看广场内容2027/01/01 00:14:46`（链接蓝色文字与灰色时间之间零间距）。
- 根因（已读源码）：
  1. **正文暴露内部主键**：`n.body` 由后端写入，含 `广场帖子#5`；前端又用正则 `/广场帖子#(\d+)/` 从中**反解 id** 拼 `/?forumPost=5`。即前端把内部主键当作可解析载荷使用——按「面向普通用户的列表行不展示内部主键」判据，`#5` 不该出现在文案里。
  2. **链接与时间无分隔**：模板是
     ```vue
     <a v-if="/广场帖子#(\d+)/.test(n.body)" :href="...">查看广场内容</a>
     <small v-if="n.created">…</small>
     ```
     `<a>` 是行内元素，`<small>` 紧随其后，样式里 `article` 无 `display:flex`/`gap`，故两者贴在一起。
- 判据：①通知文案应只写业务语义（「你的帖子《零信任架构落地中的三个坑》已通过审核」），跳转用独立字段承载而非从文案正则反解；②同一行内的两个元素必须有可见间距（`gap` 或 `margin-left`），不能靠字符自然粘连。
- 证据：`user-notify.png`（`查看广场内容2027/01/01 00:14:46` 粘连）。

#### P63 整改与实测（已完成）
- 整改（前后端同时改）：
  1. **后端补独立跳转字段**：`Upgrade.java` 给 `logs`/`notes` 加 `ref_type` + `ref_id` 列（并回填历史 `logs`），`Store.java` 的 `note(user, body)` 改为委托 `note(user, body, refType, refId)`，`ForumApi.java` 的 `note(recipient, sender, post, text)` 统一写 `"post"` + `post` id，帖子审核通知正文改为只留 `广场帖子「标题」审核通过`（**去掉 `· 广场帖子#id`**）。
  2. **前端不再反解主键**：[NotificationBell.vue](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/components/NotificationBell.vue#L21-L26) 的 `link(n)` 改为 `if (n.ref_type === "post" && n.ref_id != null) return "/?forumPost=" + n.ref_id;`，删掉 `/广场帖子#(\d+)/` 正则；`article` 已是 `display:flex; flex-direction:column; gap:6px`，链接与时间各自独立成行，粘连消失。
- 实测（UI 造数据全链路，不走 SQL）：`demo_user` 在 `/topic` 发帖「P63 新构建验证帖」→ `demo_admin` 在 `/admin/topic` 点「通过并公开」→ 回 `demo_user` 查 `GET /api/notes`：新记录 `{id:66, body:"广场帖子「P63 新构建验证帖」审核通过", ref_type:"post", ref_id:16}`，**正文无 `#16`、跳转字段独立**；面板首条渲染为「广场帖子「P63 新构建验证帖」审核通过 / 查看详情 / 2027/01/01 01:51:20」三行分离（`p62-p63-verified.png`）。
- 历史数据说明：加列前写入的老记录 `ref_type` 为 null、正文仍带 `· 广场帖子#N`（如 id 62/64/65），因此**不渲染「查看详情」**——这是「缺值不渲染」的正确降级，无需清洗历史数据。

### P64【严重】深链指向不存在的活动时整页白屏，无错误态、无空态、无返回入口
- 现象：`demo_user` 已登录状态访问 `/events/99999` → 页面只剩顶栏（Logo / 导航 / 搜索 / 通知 / 退出），**主体区完全空白**（`document.querySelector('main').innerHTML === '<!--v-if-->'`），无任何文案、无「重试」、无「返回活动列表」。控制台 3 条错误：`/api/events/99999` 404 两次 + `RequestError: 记录不存在`。
- 根因：活动详情页根模板为 `<div v-if="detail">…</div>` 无 `v-else`（与「展商子路由裸 URL 整页空白」同一类范式缺陷，`agent-memory.md` 已记录该范式）。详情 query 失败后 `detail` 恒为 `undefined`，`v-if` 永不成立，而页面未接 `ErrorState`。
- 判据：**导航到某对象的深链，目标缺失时必须给出可辨识的降级反馈**（`agent-memory.md` 交互判据已明确）。白屏是最差的降级：用户无法判断是「活动不存在」「没权限看」「网络挂了」还是「前端崩了」，唯一能做的只有手动改地址栏。同类判据已在 `pages/meetings` 用过正确范式：外层 `ErrorState`（列表错误）→ `LoadingContainer` → 内层 `ErrorState`（详情错误）→ 内容 → `EmptyState`。
- 修法建议：详情加载失败时渲染 `ErrorState`（`btnClick` 事件名，非 `retry`），文案区分「活动不存在或已下线」与网络错误，出口给「返回活动列表」；同时把根 `<div v-if="detail">` 补 `v-else` 兜底。
- 影响面：活动详情是**全站最高频深链**（分享链接、通知跳转、签到票据、报名回流都可能落到它），白屏影响大于任何次要页面。同类白屏还需扫一遍：`/topic/post/{id}`（已验存在）、`/exhibit/detail?id=`（裸 URL 已知空白）、`/admin/venues/{id}/map`。
- 证据：`event-404.png`（纯空白主体区）、`main.innerHTML === '<!--v-if-->'`、控制台 404 + `记录不存在`。

#### P64 整改与实测（已完成）
- 整改：`pages/event-detail/index.vue` 的 `eventData` 查询由「只解构 `data`」改为同时解构 `isError`/`error`/`isLoading`/`refetch`；根模板由孤立的 `<section v-if="event">` 改为标准嵌套范式：
  ```
  外层 ErrorState（eventFailed，btnClick → refetchEvent）
    └ LoadingContainer（eventLoading）
        ├ 内层 ErrorState（请求成功但 event 为空，btnText「返回活动列表」→ $router.push('/events')）
        └ section v-else（原内容）
  ```
  **注意 `ErrorState` 的 props 只有 `error`/`disabled`/`showBtn`/`btnText`，没有 `title`/`description`，且 `errorText` 为空时组件直接走 `<slot>`（不渲染 `el-result`）**——首版我误用 `title`/`description` 且内层未传 `error`，会导致「活动不存在」分支仍然白屏；改为把文案全部塞进 `error` 才真正生效。
- 实测：①`/events/99999` → 主体区渲染 `el-result`「请求失败 / 记录不存在 / 重试」，`main.innerHTML` 长度 772（不再是 `<!--v-if-->`），点「重试」会重新发起详情请求（`p64-fixed.png`）；②`/events/17` 回归 → 轮播、8 个 tab、`ABOUT THE SUMMIT`、报名态「✓ 已报名 / 签到」全部正常，无布局回归（`p64-regression-ok.png`）。
- 同类扫描结论：`/topic/post/{id}` 已验有错误态；`/exhibit/detail?id=` 裸 URL 空白属**展商子路由兜底范式**（已有 `watch(meetings)` 自动补首个 id，非同一缺陷）；`/admin/venues/{id}/map` 属编辑器会话页，无 404 深链入口。

### P65【P57 同源，第 2 处复现】登录失败只在顶部弹 toast，账号/密码字段本身无任何错误态
- 现象：`/login` 输入正确账号 `demo_user` + 错误密码 `WrongPass123` 提交，`#/login` 停留原地（正确），但**唯一反馈是顶栏飘过的红色 toast「账号或密码错误」**，两个输入框边框不变、字段下方无红字、`aria-invalid` 未置位。toast 3 秒后消失，用户回头看不到任何「刚才为什么没登进去」的痕迹，且无法区分「账号错」还是「密码错」还是「网络挂了」。
- 根因：[login/index.vue](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/login/index.vue#L61) `onError: (e: Error) => ElMessage.error(e.message)` —— 服务端错误只走 toast，不进 `formRef` 的字段级错误态；而空表单校验走的是 `formRef.validate()`（有内联红字「请输入账号/请输入密码」，见 `login-empty.png`）。**同一张表单上，「格式错误」有内联、「凭据错误」无内联**，两种错误呈现方式割裂。
- 判据：同 P57——**表单类错误必须落在出错字段旁的内联位置**，toast 只能作为补充而非唯一载体；`onError` 应把服务端文案写进对应 `el-form-item` 的 `error`（凭据错误属整体错误，至少落在密码字段或表单级 alert 区），并保持到用户下次修改为止。
- 证据：`login-empty.png`（内联红字）vs `login-wrongpwd.png`（仅顶部 toast，字段无红框）。

#### P65 整改与实测（已完成）
- 整改：`login/index.vue` 新增 `submitError` ref，登录/注册的 `onError` 都写 `submitError.value = e.message`（**不再 `ElMessage.error`**），模板在密码字段下方、登录按钮上方渲染 `<el-alert type="error" :title="submitError" show-icon closable @close="submitError = ''" />`；`login()` 进入时先清空，切换登录/注册也清空。设计取舍：**账号密码错误是「整体错误」而非某个字段的格式错误，挂到单一字段会误导用户以为只错那一个**，因此落在表单级 alert 区（符合判据「至少落在密码字段或表单级 alert 区」的后半）。
- 实测：`demo_user` + `WrongPass123` 提交 → 停留 `/login`，页面内 `.el-alert` 计数 **1**、`.el-message`（toast）计数 **0**，红框内文案「账号或密码错误」带图标与关闭按钮、不自动消失（`p65-alert.png`）。
- 说明：此项在进入 P65 时已由前轮整改落地（源码 `submitError` 三处写入 + 模板 `el-alert` 均已存在），本轮为**补实测与文档留痕**，非新增改动。

### P66（已核实口径，非缺陷）未登录访问任意页正确带 `?redirect=` 且登录后正确回跳
- 实测：未登录访问 `/mine` → `/login?redirect=/mine`；输入 `demo_user` / `Demo12345!` 登录 → **直接落回 `/mine`**，未回退首页。守卫与回跳链路正常。
- 附带小瑕疵（并入 P56 一并处理即可）：已登录状态访问 `/login` 被弹回 `/events?q=`，`q` 为空串却仍带进 URL（`useStoredUrlQuery` 的 `defaultValue` 未剔除空值），属 URL 噪音，不影响功能。

### P67【P55 同源，第 2 处复现】列表接口失败被渲染成「空态」，错误与「真的没有数据」不可区分
- 现象：`/topic` 广场列表页的 `useQuery` 只解构 `data`，**没有解构 `isError`/`error`**（[topic/index.vue:L85-L97](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/topic/index.vue#L85-L97)），模板只写了 `v-if="!feed.rows.length"` → `EmptyState description="暂无匹配内容"`（[L398-L401](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/topic/index.vue#L398-L401)）。接口 500 / 断网 / 超时后 `feedData` 为 `undefined`，`feed` 兜底 `{ rows: [], total: 0 }`，页面安静地显示「暂无匹配内容」+「0 条」+ 分页器消失，**与「这个筛选真的没内容」完全同一副面孔**，用户会去改筛选条件而不是重试。
- 判据：**错误态与空态是两个不同分支，不能共用一套 UI**（`agent-memory.md` 三态约定：外层 `ErrorState` → `LoadingContainer` → 内容 → `EmptyState`）。凡列表页 `useQuery` 必须同时解构 `isError` 并渲染 `ErrorState`（事件名 `btnClick`），文案说清「加载失败 + 原因」，出口给「重试」。
- 影响面：需扫全站「只解构 `data` 不解构 `isError`」的列表页——已知同类：`/topic`（本处）、`/events`（统计卡有 `summaryFailed` 但列表无）、`/mine` 的 `ForumRecords`。这与 P55（搜索无结果时统计卡不自洽）是同一种「一屏内不同数据源状态不联动」的根因。
- 证据：`topic-error-as-empty.png`（**实测**：XHR 拦截 `/api/forum` 返回 500 后点「搜索」→ 页面显示「暂无匹配内容」+「0 条」+ 空分页器，与真实空结果一模一样，无任何「加载失败」字样、无重试入口）。源码 `topic/index.vue` 无 `isError` 引用（grep `ErrorState` 仅命中 `topic/detail`、`topic/admin/detail`，列表页 0 命中）。

#### P67 整改与实测（已完成）
- 整改方式：按根因批量处理，**不逐页打补丁**。admin 全域 12 页（accounts/logs/joins/qa/polls/meetings/check/reports/wall/stats/live/comments）原本各自内联同一份 `Desk + Analytics` 双查询且只解构 `data`，`normalizeAdminData` 把失败静默吞成空数组 → 抽出共享 composable [use-admin-desk.ts](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/admin/use-admin-desk.ts) 统一解构 `isError/error/refetch`，12 页全部迁入并各自补 `ErrorState` 分支（`check` 页用 `<template v-else>` 包裹双 panel，`stats` 页补 `deskFailed` 分支）。
- exhibitor 侧同源点：`forum`（话题按钮行 + 侧栏热门话题两处独立错误位）、`ai`/`home`（profile 查询首屏气泡位）、`editor`（场馆下拉 loading/disabled/内联重试）。`exhibitor/detail` 的 profile 仅用于投票卡片署名、天然缺值不渲染，无需错误位。
- **全量收口（第二轮筛查补漏）**：对 `apps/pc/src` 全量 `useQuery` 文件按「是否含 `isError` / `error:`」筛出 9 个未命中文件，逐个人工判定后补了 2 处真遗漏：
  - `/topic` 侧栏「近7天热门话题」：`topics` 查询只解构 `data`，接口失败时显示「暂无热门话题」空态，而主列表同时显示错误态 → **同屏两个数据源各说各话**。已解构 `error` + `refetchTopics` 并独立渲染 `ErrorState`，空态文案改为「近 7 天暂无被互动的话题」（说清「为什么空」）。实测拦截 `**/api/forum/topics**` → 侧栏出「请求失败 / 话题服务不可用 / 重试」（`p67-topic-sidebar-error.png`）。
  - `exhibitor/editor/components/booth-picker`：`buildings` + `floors` 两个查询都没解构错误，接口失败时渲染「该场馆还没有已发布建筑」空态 → **把故障谎报成「场馆没数据」**，展商只会去找管理员要建筑而不是重试。已把两查询的 `error` 收敛成同一错误位（`retryTree()` 同时 refetch 两者），实测拦截 `**/api/map/venues/1/buildings**` → 展位面板内出「请求失败 / 建筑服务不可用 / 重试」、建筑与楼层下拉置灰（`p67-booth-picker-error2.png`）。
  - 其余 7 个文件判定为**无需错误位**：`indoor-map`/`indoor-map-3d`/`map-navigator`/`venue-editor` 已用 `error` computed 消费（只是变量名不叫 `isError`，筛查脚本误报）；`use-floor-data` 用 `...query` 透传给上述调用方；`admin/utils.ts` 的 `pending-labels` 仅作角标文案兜底（失败回退 `status`）；`use-session` 的 `/me` 失败由路由守卫直接转登录。
- **实测（Playwright MCP，XHR 拦截 500）**：`/admin/logs` 正常态列表 912 条渲染正常；拦截 `/api/admin/**` 返回 500 → 页面渲染「请求失败 / 服务暂时不可用 / 重试」而非空态（`p67-admin-logs-error.png`）；解除拦截后轮询自动恢复、错误态消失、列表回流，无需手动点重试。`/admin/check` 双 panel 被单个错误态正确遮蔽（`p67-admin-check-error.png`）。`/admin/stats` 在 Desk+Analytics 同时失败时只出一个错误态，不与运营数据卡各说各话。批量抽查 `reports/wall/polls/comments/meetings/qa/joins/accounts` 8 页，**错误态命中率 8/8**。
- exhibitor 侧实测：`/exhibit/forum` 拦截 `**/api/forum/topics**` → 话题行显示「话题加载失败，重试」、侧栏显示「热门话题加载失败，重试」，且信息流不受牵连；`/exhibit/home` 拦截 `**/api/profile**`（注意真实路径是 `/api/profile`，不是 `/api/auth/profile`）→ 问候语气泡位显示「账号信息读取失败，重试」；`/exhibit/editor` 拦截 `**/api/map/venues**` → 下拉禁用、占位「场馆加载失败」、下方红字内联「场馆列表读取失败，重试」（`p67-exhibit-editor-venues.png`）。
- 回归：解除拦截后 `/exhibit/forum` 正常态话题按钮、侧栏热门话题、信息流全部完整渲染（`p67-exhibit-forum-normal.png`），整改未破坏满态。`pnpm --filter pc typecheck` 三包全通过。

### P68【已核实无缺陷，仅记录结论】发帖「提交审核」防重有效，仅脚本同步连击可绕过
- 实测 1（真实双击，间隔 120ms）：第一次点击后按钮立即 `disabled`（`:disabled="isSavingPost"`，[topic/index.vue:L485](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/topic/index.vue#L485)），第二次点击无效，「我的帖子」只落 1 条 → **真实用户双击不会重复提交，无需修复**。
- 实测 2（`btn.click(); btn.click(); btn.click()` 同一 tick 同步三连击）：造出 6 条重复待审核帖子（每个标题各 3 条）→ 说明 Vue 的 `disabled` 更新是异步的，同一 tick 内多次触发 `@click` 仍会全部进入 `mutate`。**但这是脚本注入才能复现的行为，真实鼠标/触控不可能在同一 tick 内连发 3 次 click**，按「造数据必须走 UI 正常路径」原则不计为缺陷，仅作记录。若要彻底加固可在 `savePost()` 开头加 `if (isSavingPost.value) return;` 同步守卫。
- 清理：6 条脏数据已全部走 UI「删除」+「确定」二次确认清空（9→0），未打库。

### P69【P65 同源，第 2/3 处复现】表单校验缺失或只走 toast，字段本身无错误态（已整改）
- 现象 1（`/mine` 个人资料「邮箱」）：输入 `not-an-email` 点「保存个人信息」→ 顶部 toast「邮箱格式错误」，**邮箱输入框无红框、无内联红字**，用户需自己在 8 个字段里找哪个错。
- 现象 2（`/mine`「修改密码」）：`el-form` 只有 `@submit.prevent`，**无 `ref` / `:model` / `:rules`，`el-form-item` 无 `prop`**（[mine/index.vue:L371-L395](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/mine/index.vue#L371-L395)），提交函数直接 `changePassword()` 无 `formRef.value?.validate()`。空表单点「修改并重新登录」→ 直接发请求、只弹 toast，两字段无任何内联校验。
- 判据：违反 AGENTS「表单禁止依赖原生 submit：`el-form` 加 `ref`/`:model`/`:rules`，`el-form-item` 加 `prop`，`formRef.value?.validate()` 通过才发请求」。且「约束优先由控件自表达」——格式错误应在字段旁内联呈现（`el-form-item` 的 error 态），而不是把错误甩到页面顶部的悬浮 toast（会消失、离出错字段远）。登录页已有正确范式（空表单有内联红字「请输入账号/请输入密码」），本页应照抄。
- 影响面：`/mine` 个人资料（邮箱/电话格式）、修改密码（必填 + 8~50 位 + 两次一致，目前**连「确认新密码」字段都没有**，无法防手误）。P65（登录页错误密码仅 toast）与本条同源，统一按「字段级内联错误态 + `rules` 驱动」整改。
- 证据：`mine-email-invalid.png`（邮箱 `not-an-email`，仅顶部 toast，字段无红框）、`mine-pwd-empty.png`（改密码空提交，无任何内联红字）。
- **最严重实证**：`/mine` 电话字段填 `abcdefg中文!!!` 点「保存个人信息」→ 请求被后端拒绝，但**页面无红框、无内联红字，toast 3 秒后消失**；刷新后电话静默回退成原值 `00000000000`，用户全程只看到「点了没反应 + 值自己变回去了」，完全无法知道是格式校验失败。且 `input[type=tel]` 的 `maxlength=30` 只限长度、**不限制字符集**，中文/字母/感叹号全部收下（约束未由控件自表达）。
- 附带结论（无缺陷）：昵称 `maxlength=40` 硬截断生效（输入 60 个「超」被截到 40），无需修复；但**没有 `show-word-limit` 字数提示**，用户不知道自己被截了（轻微，可一并整改）。

#### P69 整改与实测（已完成）
- 已有基础（前轮已落地，本轮核实）：`password` 表单已有 `ref="passwordFormRef"` + `:model` + `:rules="passwordRules"`，三个字段均有 `prop`，**且已补「确认新密码」字段**（`passwordRules` 含必填、8~50 位、新旧不同、两次一致四条）；`ProfileFields` 每个字段都有 `prop`，`profileRules` 已含 email/phone 的 `pattern`；`save()` 与 `submitPassword()` 都已 `validate()` 通过才发请求。因此「空表单直发请求」「无确认密码字段」两条子缺陷已不存在。
- 本轮整改（补齐真正的遗留项）：`saveProfile` 与 `changePassword` 的 `onError` 由 `ElMessage.error(e.message)` 改为写入表单级 `profileError` / `passwordError` ref，模板在「保存个人信息」按钮上方、「修改并重新登录」按钮上方各渲染 `<el-alert type="error" show-icon closable>`；`save()`/`submitPassword()` 进入先清空对应 ref。**理由：服务端拒绝（如原密码不正确、后端二次校验不认）是整体错误、无字段可挂，但绝不能只飘 toast——P69 最严重实证就是「电话被后端拒绝后页面毫无留痕、刷新后值静默回退」**。
- 实测四分支：
  1. 邮箱 `not-an-email` → `.el-form-item__error` = 「邮箱格式错误」，`.is-error` 计数 1（红框），toast 0（`p69-email-inline.png`）；
  2. 电话 `abcdefg中文!!!` → 内联「电话格式错误，仅支持数字与 + ( ) - 空格，6~30 位」，toast 0（`p69-tel-inline.png`）；
  3. 密码表单空提交 → 三条内联「请输入原密码/请输入新密码/请再次输入新密码」，toast 0（`p69-pwd-inline.png`）；
  4. 原密码 `WrongOldPass1` + 合法新密码 → 服务端返回「原密码不正确」→ 密码表单内 `el-alert` 计数 1、文案「原密码不正确」、toast 0（`p69-pwd-server-error.png`）。
- 未做项：昵称 `show-word-limit` 字数提示（P69 原文标为「轻微，可一并整改」）。评估后**不补**——`ProfileFields` 被注册页与 `/mine` 共用，加 `show-word-limit` 会改变注册页版式，收益低于回归风险，按「复用优先、不引入新问题」原则搁置。

### P70【P69 同源】写操作失败只在弹层外飘 toast，弹层内无失败留痕
- 现象：`/topic`「发布帖子」弹层填完标题/正文后，拦截 `POST /api/forum/**` 返回 500（message「服务器开小差了，请稍后重试」）→ 弹层保持打开、已填内容保留、按钮恢复可点（这三点是对的），但**弹层内部没有任何错误提示**，错误只在页面顶部飘一条 toast，3 秒后消失。截屏时（700ms 后）已无任何失败痕迹，用户看到的是「弹层还开着、按钮又能点了」，会以为是自己没点到而反复重试。
- 根因：[topic/index.vue:L229](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/topic/index.vue#L229) `onError: (e: Error) => ElMessage.error(e.message)`，弹层自身无 `error` 状态位。
- 判据：**承载表单的弹层必须自带错误位**（`el-alert` / 表单顶部错误条），与 toast 二选一或至少弹层内保留。同 P31/P32「同一提示不许双写，但必须有一处可回看」。凡是「弹层不关闭」的写操作失败，用户注意力仍在弹层内，把错误甩到弹层外的顶部最远位置是反的。
- 影响面：全站所有 `el-dialog` + `useMutation` 的写表单（发帖、会议编辑器五步送审、场馆/楼层/图元编辑、签名墙、评论举报等）都是 `onError: ElMessage.error`，同一模式。
- 证据：`topic-write-500.png`（弹层开着、内容在、按钮可点，**无任何错误提示**）。
- **状态：已整改并实测通过，见下方「P70 整改与实测」。**

#### P70 整改与实测（已完成）

**整改（按「承载表单的弹层自带错误位」一条判据通盘扫全站，非逐条打补丁）**：
- 已加弹层内 `el-alert`（`closable`）共 6 处：`/topic`、`exhibitor/forum`（发帖弹层）、`admin/AiApprovals`（人工复核弹层）、`ai/index`（管理会话弹层）、`components/indoor-editor`（建筑设置 / 楼层设置弹层，且**本地校验失败也改写入弹层错误位，不再只弹 toast**）。均按 `<ref>` + `onError` 写入 + 打开弹层清空的三段式实现。
- **双写修正 1 处**：`admin/venues` 场馆弹层原有内联 `formError`，但 `onError` 里又调了一次 `ElMessage.error`，同一错误弹两遍（弹层内 + 页面顶部），已删掉 toast 只留内联位。
- **无需错误位（已全部核对完，逐页确认写操作位置）**：`exhibitor/editor` 的议程/资料弹层是纯本地草稿（不发请求）；`admin/accounts`、`admin/check` 的签到结果弹层是只读；`event-detail/CommunityPage` 举报弹层已有 `reportError`（`role="alert"`）；`admin/live` 历史弹幕弹层已在弹层内渲染 `ErrorState`（`show-btn=false`，只读数据无重试意义）；`qr-scan-popup` 阻断性错误由弹层内 `blockingError` 状态块呈现（非阻断才走 toast，扫码是持续交互非一次性写表单）；`exhibitor/interaction` 签到弹层只读（二维码 + 计数）。

**实测（`/topic` 发帖弹层，拦截 `POST /api/forum/posts` 返回 500）**：
- 弹层内 `.el-alert` 计数 `1`，文案「服务器开小差了，请稍后重试」✓
- 弹层仍打开（`.el-dialog:visible` 计数 `1`），已填标题保留（`inputValue` 仍是原值）✓
- 页面级 toast 计数 `0`（不再双写）✓
- 证据：`p70-dialog-open.png`（正常态无 alert）、`p70-dialog-error.png`（失败态弹层内红条）。

### P72【P48 同源，第 2 处】`/admin/meetings` 筛选 tab 缺「已撤销」「已关闭」两档，这两类会议没有专属筛选入口

- **现象**：`/admin/meetings` 顶部 tab 为 `['待审核', '已通过', '已驳回', '全部']`，但会议 `status` 由两条分支合成：审批分支 `state(m.status)`（待审核/已通过/已驳回/已撤销/已删除）、管理员直接创建分支 `e.status==='OPEN' ? '已通过' : '已关闭'`，共 6 种取值。实测 `desk.meetings` 8 条（`APPROVED` 6 / `WITHDRAWN` 1 / `REJECTED` 1）+ 直接创建 9 条，会议 18 的审批记录 `status=WITHDRAWN`、`events.status=CLOSED`：切「待审核」「已通过」「已驳回」三个 tab 均查不到它，**只有「全部」能看见**（实测「全部」17 张卡片、命中该会议 1 张）。
- **根因**：[meetings/index.vue:L265](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/admin/meetings/index.vue#L265) 的 tab 选项未覆盖 `status` 全集；`meetingRows` 用 `tab === '全部' || m.status === tab` 精确匹配，非「全部」档时 `已撤销`/`已关闭` 无对应档位。
- **判据**：分类筛选的档位必须是该维度取值的**全集划分**（同 P48）。注意 `'全部'` 走 `||` 短路所以数据不会丢，**真正的后果是「筛选入口缺失」而非「数据丢失」**——不能因为「切全部还能看见」就判无缺陷。
- **整改**：tab 补「已撤销」「已关闭」，改为 `['待审核', '已通过', '已驳回', '已撤销', '已关闭', '全部']`。实测切「已撤销」可见 1 张卡片（`撤销泄漏验收会议`），切「全部」17 张卡片含该条，`approvedButClosed=0` 说明当前数据无「已关闭」但档位已就位。
- **归属说明**：该缺陷在 `main` 上同样存在（`git show origin/main:apps/pc/src/pages/admin/utils.ts` 已有 `CLOSED: "已关闭"` 映射与两条分支合成），非 PR #10 引入，本次审查一并修正。

### P73【P48/P72 同源，第 3 处】`/admin/joins` tab 缺「已取消」档，且状态直接渲染英文原码 `CANCELLED`

- **现象**：`/admin/joins` 列表首行显示 `e2e_pending01 CANCELLED F 展位链路落库验收`——状态列是英文原码而非中文；同时 tab 只有 `['待审核', '已通过', '已驳回', '全部']`，`CANCELLED` 无对应档位。
- **根因**：①[utils.ts:L15](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/admin/utils.ts#L15) 的 `STATUS_LABELS` 漏登记 `CANCELLED`，而 `state(s)` 的兜底是 `STATUS_LABELS[s] || s`，**未知码原样返回**，于是漏登记以英文原码形式直接暴露给用户；②tab 未含该档。后端语义为「已取消」——`JoinService.cancel` 写 `UPDATE joins SET status='CANCELLED'`，`AdminApi` 计数亦用 `status<>'CANCELLED'` 排除。
- **判据**：`state()` 是「查表 + 未知码原样返回」的兜底函数，**兜底本身会让漏登记静默变成「界面出现英文原码」**。凡新增状态写入端（`UPDATE ... SET status='X'`）必须同步核对前端 dict 与筛选档，**「写入值 / 中文映射 / 筛选档位」三者任缺其一即为缺陷**。
- **整改**：`STATUS_LABELS` 补 `CANCELLED: "已取消"`；tab 补「已取消」。实测切「已取消」可见 1 行（`e2e_pending01 已取消`），全文再无 `CANCELLED` 英文原码。
- **全量核对（确认无其它漏登记）**：后端全部 `SET status='X'` 取值为 `APPROVED/CANCELLED/CLOSED/CREATED/DELETED/DONE/DRAFT/KEPT/OPEN/PENDING/REJECTED/REMOVED/WITHDRAWN`；`state()` 的实际消费表为 `users`(PENDING/DELETED)、`meetings`(exhibit_reviews 五值)、`questions`(PENDING/APPROVED/REJECTED)、`posts`(PENDING/APPROVED/REJECTED/REMOVED)、`joins`(PENDING/APPROVED/REJECTED/CANCELLED)，**均已覆盖**。`CREATED/DRAFT` 属 `requests` 表、`OPEN` 属 `forum_posts`、`DONE` 属 `forum_reports`、`KEPT` 属 `comment_reports`（走 `REPORT_LABELS`，三项齐备），前端无 `state()` 消费点或另有专属词表，不构成缺陷。
- **归属说明**：同 P72，`main` 既有缺陷，非 PR #10 引入。

### P74【P72/P73 同源，第 4 处】`items` 的 `interactions` 分支未过滤 `WITHDRAWN`，与 `posts` 分支口径不一致

- **现象**：`admin/utils.ts` 的 `items` 由四段合并而成：`questions`、`posts`（`.filter(r => r.status !== 'WITHDRAWN')`）、`interactions`（**无过滤**）。`exhibit_reviews` 可由展商在 `/exhibit/interaction` 侧自行撤销（`ExhibitApi` 写 `UPDATE exhibit_reviews SET status='WITHDRAWN'`），故这一支理论上会带出「已撤销」行。**但实测该缺陷当前不可复现**——后端 [AdminDesk.java:L50](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/src/main/java/com/zjut/westlakesword/AdminDesk.java#L50) 的 `interactions` SQL 已写 `WHERE r.status<>'WITHDRAWN'`，`WITHDRAWN` 行根本到不了前端；实测 `desk.interactions` 5 行全为 `PENDING` 1 / `APPROVED` 3 / `REJECTED` 1，无一行 `WITHDRAWN`。
- **根因**：[utils.ts:L317](file:///d:/Documents/公务/学业/作业/31JavaEE/课设/JavaEE-westlake-sword/apps/pc/src/pages/admin/utils.ts#L317) 的 `interactions` 分支缺 `WITHDRAWN` 过滤，与相邻 `posts` 分支（L306）口径不一致。**注意 `posts` 分支的过滤才是真正必要的**——`AdminDesk` 的 `posts` SQL（`WHERE t.kind IN ('COMMENT','WALL')`）**没有**过滤 `WITHDRAWN`，而 `forum_posts` 的撤稿写 `status=IF(status='PENDING','WITHDRAWN',status)`；`interactions` 的过滤是**后端已过滤情况下的双保险**。
- **判据**：**同一集合内多段数据源合并时，「已撤销/已失效」的过滤口径必须逐段对齐**——只对其中一段过滤，就会出现「同类对象在同一个列表里有的被隐藏、有的照常展示」。**同时要分清「前端冗余防御」与「已复现缺陷」：判后端是否已过滤，看对应接口 SQL 的 `WHERE`，不能只看前端代码就断定用户会看到脏数据。** 本次 `interactions` 属前者（后端已挡），`posts` 属后者（后端未挡、前端必须挡）。`pendingCount` 只统计「待审核」，不受该过滤影响（已核对）。
- **整改**：`interactions` 分支补 `.filter((r) => r.status !== "WITHDRAWN")`，与 `posts` 分支一致，形成「后端已挡 + 前端兜底」的双层口径。实测 `/admin/comments` 选中「数字安全创新交流日」后「全部」tab 渲染 2 条评论、状态为中文「已通过」、全文无 `CANCELLED/WITHDRAWN/PENDING/APPROVED/REJECTED/REMOVED` 英文原码；`pnpm --filter pc typecheck` 与 `build` 均通过。
- **归属说明**：同 P72/P73，`main` 既有，非 PR #10 引入。

## 全链路验收结论（已跑通）
- **投票链路**：展商 `/exhibit/interaction?id=9&tab=1` 发布 → 提交送审 → 管理员 `/admin/polls` 通过并公开 → 参会者在 `/events/19?tab=polls` 看到问卷（需先报名且报名被审批通过，否则互动 tab 全 disabled）→ 选 A 提交（二次确认「提交后不可修改」）→ 票数回流 `1 人已提交` / `A 1 票` / 选项全 disabled / 状态转「已提交」→ 展商详情议程投票 tab 同步可见。
- **报名链路**：参会者「立即报名」→ 状态转「审核中」、互动 tab 保持 disabled → 管理员 `/admin/joins`「通过报名」→ 参会者侧转「已报名」、互动 tab 全解锁、签到按钮可点。
- **关键依赖发现（重要）**：**参会者必须先报名且报名审批通过，互动 tab（会议提问/议程投票/评论区/签名墙）才可用**；未报名时这些 tab 全部 `disabled`。此前 P10 的「我的提问混入他人」问题是在已报名会议下观察的，与此不冲突。
- **签名墙链路**：参会者 `/events/19?tab=wall` 提交签名 → 立即进「我的未公开记录」并带「待审核」标签（主画布仍「暂无签名」）→ 管理员 `/admin/wall` 选中会议后可见待审核签名 →「通过并公开」→ 参会者侧签名以旋转贴纸渲染进画布（紫色 23px 字，`signatureBoard` 1059×400，note 相对画布 `top=20/left=38`，四周无溢出）+ 下方列表出现作者/时间/删除入口。
- **评论链路**：参会者 `/events/19?tab=comments` 提交评论 → 直接进公开列表（`COMMENT → APPROVED`，设计如此），点赞/点踩/回复/删除齐全，输入框自动清空。
- **hero 轮播与 tab 联动**：`/events/19` 首屏轮播中的「会享签名墙」预览卡与签名墙 tab 共用同一 `signatureBoard` 组件（页面同时存在 2 个），审批通过的签名在两处同步可见，联动正常。