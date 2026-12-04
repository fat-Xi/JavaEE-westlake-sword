"""从实测 JSON 生成需求方可阅读的 Markdown，不用预置或编造性能数据。"""

import hashlib
import json
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
cfg = json.loads((ROOT / "tools/loadtest/local-run.json").read_text(encoding="utf-8"))
out = Path(cfg["output"])


def read(name):
    return json.loads((out / name).read_text(encoding="utf-8"))


summary = read("summary.json")
final = read("final.json")
extra = read("extra.json")
phases = summary["phases"]
assert len(phases) >= 6, "持续和恢复阶段未完成，不生成完整测试报告"
resources = [
    json.loads(line) for line in (out / "resources.jsonl").read_text().splitlines()
]
total = sum(item["requests"] for item in phases)
errors = sum(item["errors"] for item in phases)
passed = errors == 0 and all(item["passed"] for item in extra.values())
hardware = final["hardware"]
report = [
    "# 项目并发与负载测试报告",
    "",
    f"测试日期：{datetime.now():%Y-%m-%d}（Asia/Shanghai）；运行编号：`{cfg['run']}`。",
    "",
    f"本轮结论：{'已完成的测试全部通过' if passed else '存在失败，见以下实测结果'}。混合负载共 **{total:,} 次请求**，错误 **{errors:,} 次**。结论只适用于本机、当前数据规模和以下负载模型，未测出系统极限容量。",
    "",
    "## 测试环境与隔离",
    "",
    f"- Windows 本机；{hardware['logical_cpus']} 个逻辑 CPU，内存 {hardware['ram_gb']:.2f} GiB。",
    "- Java 21、Spring Boot 4.1.1、MySQL 9.7；测试 JVM 为 `-Xms256m -Xmx1024m`。",
    f"- 独立后端 `127.0.0.1:8086`，专用数据库 `{cfg['database']}`；正式演示数据库不用于压测。",
    "- 压测程序、应用和 MySQL 同机；MySQL 实例与演示服务共用，因此结果受其他本机负载影响。",
    "- 模拟模型在 `127.0.0.1:18087`，固定约 800ms 延迟；不调用真实付费 AI。",
    "- 数据：123 账号、32 会议、100 议程、3,600 已通过报名、500 帖子、2,000 初始评论、10 问卷；部分帖子带小型测试图片。",
    "- 本轮不修改业务代码，不删除演示数据，不进行 Git 提交。",
    "",
    "## 方法",
    "",
    "使用 Python requests 的闭环 HTTP 工作线程，真实登录并携带各账号会话。阶梯每档 60 秒，单线程每次请求后思考 200ms；持续阶段 30 线程、600 秒、思考 500ms；恢复阶段 10 线程、30 秒。每次请求最长等待 15 秒。100 线程并不等于已经验证 100 个真实浏览器同时在线的全部操作。",
    "",
    "混合比例：会议列表 20%、广场列表 25%、会议详情 15%、帖子详情 10%、评论读取 10%、问卷读取 8%、个人日程 7%、幂等点赞 5%。它主要衡量读负载；新增评论、答卷和登录另外测量。",
    "",
    "## 阶梯、持续与恢复实测",
    "",
    "| 阶段 | 线程数 | 实际秒数 | 请求数 | RPS | P95/ms | P99/ms | 最大/ms | 错误数 |",
    "|---|---:|---:|---:|---:|---:|---:|---:|---:|",
]
labels = {"soak_30users": "持续运行", "recovery_10users": "恢复观察"}
for item in phases:
    report.append(
        f"| {labels.get(item['phase'], item['phase'])} | {item['users']} | {item['elapsed_seconds']:.2f} | {item['requests']:,} | {item['rps']:.2f} | {item['p95_ms']:.2f} | {item['p99_ms']:.2f} | {item['max_ms']:.2f} | {item['errors']} |"
    )
report += [
    "",
    "RPS 为实际完成请求数除以实际时长；P95 表示 95% 请求不慢于该时间。这里的错误指混合负载非 200 或请求异常；下方冲突检查中预期的 400、429 不属于负载错误。",
    "",
    "## 并发一致性",
    "",
    "以下均在 HTTP 请求结束后查询数据库核验，并通过断言；相同签到码的重复请求按接口约定返回 200 与 duplicate 标记。",
    "",
    "| 场景 | 20 个并发请求的 HTTP 状态分布 | 核验结果 | 最大耗时/ms |",
    "|---|---|---|---:|",
]
for item in summary["checks"]:
    statuses = "；".join(f"{key} × {value}" for key, value in item["statuses"].items())
    report.append(
        f"| {item['name']} | {statuses} | {item['detail']} | {item['max_ms']:.2f} |"
    )
report += [
    "",
    "问卷冲突测试之前还验证：必填空白、少于最少选项、多于最多选项、越界选项均返回 400，且没有生成答卷；合法提交时允许选填题留空。",
    "",
    "持续负载结束后的再次核验：",
    "",
    f"- 最后一个名额最终批准 {final['final_invariants']['capacity_approved']} 人。",
    f"- 同一人员签到记录 {final['final_invariants']['marks']} 条。",
    f"- 补充答卷测试前，问卷并发提交产生 {final['final_invariants']['survey_answers']} 份答卷。",
    f"- 点赞/收藏重复唯一键组合 {final['final_invariants']['duplicate_actions']} 组。",
    "",
    "## 补充写入与隔离测试",
    "",
    "| 场景 | 请求数 | 错误数 | P95/ms | 实际核验 |",
    "|---|---:|---:|---:|---|",
]
names = {
    "comment_writes": "30 线程各新增 10 条评论",
    "distinct_survey_answers": "30 个不同用户同时答卷",
    "login_20users": "20 线程各登录 5 次",
    "ordinary_during_ai": "4 个 AI 处理槽占满时查询会议",
}
for name, item in extra.items():
    detail = (
        f"新增 {item['database_increase']} 条数据库记录"
        if "database_increase" in item
        else "HTTP 全部成功"
    )
    if name == "ordinary_during_ai":
        detail = f"4 个 AI 请求状态 {item['ai_statuses']}；额外 AI 请求 {item['extra_ai_status']}；普通查询不被限流"
    report.append(
        f"| {names.get(name, name)} | {item['requests']} | {item['errors']} | {item['p95_ms']:.2f} | {'通过' if item['passed'] else '失败'}：{detail} |"
    )
report += [
    "",
    "## 资源观察",
    "",
    "每约 2 秒采样，CPU/内存为进程值，不是 Java 堆分析。",
    "",
]
for name in ("users_100", "soak_30users"):
    samples = [row for row in resources if row["phase"] == name]
    if not samples:
        continue
    rss = [row["java_rss_mb"] for row in samples]
    report += [
        f"- {labels.get(name, name)}：JVM 常驻内存 {min(rss):.1f}–{max(rss):.1f} MB；线程峰值 {max(row['java_threads'] for row in samples)}；测试库连接峰值 {max(row.get('db_connections', 0) for row in samples)}（包含监控查询自身）。",
        f"- {labels.get(name, name)}：JVM CPU 单核口径峰值 {max(row['java_cpu_cores_percent'] for row in samples):.1f}%，整机 CPU 峰值 {max(row['system_cpu_percent'] for row in samples):.1f}%。",
    ]
report += [
    "",
    "CPU 单核口径 100% 约为占满一个逻辑核，多核可超过 100%。短时间 RSS 变化不能据此判断内存泄漏；10 分钟运行不等于通过数小时或数天耐久性测试。",
    "",
    "## 限制与下一步",
    "",
    "- 当前证据是：这套本机配置在上述混合负载下完成了 100 线程的短测和 30 线程的 10 分钟持续测试。未测试超过 100 线程，也未进行固定到达率或无思考时间的极限测试。",
    "- 不覆盖真实手机摄像头、浏览器渲染、海报资源加载、视频带宽、大附件上传、真实外部 AI 延迟/质量、网络抖动和数据库故障恢复。",
    "- 初始数据规模较小，测试图片较小；不能将结果直接用于大数据量或公网部署的容量承诺。",
    "- 上线前应使用独立压测机与目标部署环境、接近实际的数据量和行为分布，再进行更长时间测试并明确错误率、P95 与资源余量目标。",
    "",
    "## 证据与复现",
    "",
    f"原始证据目录：`backups/loadtest/{cfg['run']}/`（本地保留，Git 忽略）。包含 summary.json、consistency.json、resources.jsonl、逐请求 JSONL、final.json、extra.json 与后端日志。",
    "",
    "运行说明见 [tools/loadtest/README.md](../tools/loadtest/README.md)。本轮测试库保留供复查，正式数据库保持独立；测试后端与模拟模型可关闭，不影响原服务。",
]
if not (out / "requests-users_10.jsonl").exists():
    report += [
        "",
        "本轮执行记录：第一档完成后脚本结果路径拼接出错；修复后保留第一档聚合结果和一致性结果，继续后续阶段。第一档没有逐请求 JSONL，其余阶段有；四档不是同一次不间断运行，10 分钟持续阶段本身是连续的。",
    ]
server_log = out / "server.log"
if server_log.exists():
    diagnostics = [
        line
        for line in server_log.read_text(
            encoding="utf-8", errors="replace"
        ).splitlines()
        if " WARN " in line or " ERROR " in line
    ]
    if diagnostics:
        report += [
            "",
            "### 后端日志中的警告/错误",
            "",
            "以下为原始日志摘录，未因测试通过而忽略：",
            "",
            "```text",
            *diagnostics[:20],
            "```",
            "",
            "本轮出现的连接池 housekeeper 延迟警告发生在后续负载开始前的中断间隔，原因未定位；后续连续负载未再记录同类警告。如实际部署反复出现，应排查机器休眠、调度资源不足或时钟变化。",
        ]
jar = Path(cfg.get("jar", ROOT / "target/westlake-sword-0.0.1-SNAPSHOT.jar"))
if jar.exists():
    report += [
        "",
        f"测试 jar SHA-256：`{hashlib.sha256(jar.read_bytes()).hexdigest()}`。",
    ]
path = ROOT / "docs" / f"loadtest-report-{cfg['run']}.md"
path.parent.mkdir(exist_ok=True)
path.write_text("\n".join(report) + "\n", encoding="utf-8")
print(path)
