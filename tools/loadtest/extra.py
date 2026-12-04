"""主负载结束后运行：真实新增评论写入，以及 AI 繁忙时的普通查询隔离。"""

import concurrent.futures
import json
import statistics
import subprocess
import threading
import time
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parents[2]
CFG = json.loads((ROOT / "tools/loadtest/local-run.json").read_text(encoding="utf-8"))
BASE = CFG["base"]
assert BASE == "http://127.0.0.1:8086/api" and CFG["database"].startswith(
    "westlake_load_"
)
OUT = Path(CFG["output"])
HEADERS = {"X-App-Request": "1", "Content-Type": "application/json"}


def sql(query):
    result = subprocess.run(
        [
            "mysql",
            "-u",
            "root",
            "--default-character-set=utf8mb4",
            "-N",
            "-B",
            "-D",
            CFG["database"],
        ],
        input=query,
        encoding="utf-8",
        capture_output=True,
        check=True,
    )
    return int(result.stdout.strip())


def login(index):
    client = requests.Session()
    client.trust_env = False
    client.headers.update(HEADERS)
    response = client.post(
        BASE + "/login",
        json={"name": f"load_{index:03}", "password": "Load12345!"},
        timeout=15,
    )
    response.raise_for_status()
    return client


clients = [login(i) for i in range(40)]
report = {}


def summarize(rows):
    latency = sorted(row[1] for row in rows)
    return {
        "requests": len(rows),
        "errors": sum(row[0] != 200 for row in rows),
        "mean_ms": statistics.mean(latency),
        "p95_ms": latency[int((len(latency) - 1) * 0.95)],
        "max_ms": max(latency),
        "statuses": {
            str(code): sum(row[0] == code for row in rows)
            for code in set(row[0] for row in rows)
        },
    }


# 每个线程独占 Session；真实写入会生成评论、通知和审计日志。
before = sql("SELECT COUNT(*) FROM forum_comments")
barrier = threading.Barrier(30)
stamp = str(time.time_ns())


def comments(index):
    client = clients[index]
    rows = []
    barrier.wait()
    for seq in range(10):
        started = time.perf_counter()
        response = client.post(
            BASE + "/forum/posts/1/comments",
            json={"body": f"隔离并发写入 {stamp}-{index}-{seq}", "parentId": None},
            timeout=15,
        )
        rows.append((response.status_code, (time.perf_counter() - started) * 1000))
    return rows


started = time.perf_counter()
with concurrent.futures.ThreadPoolExecutor(30) as pool:
    rows = [row for batch in pool.map(comments, range(30)) for row in batch]
report["comment_writes"] = summarize(rows)
report["comment_writes"]["elapsed_seconds"] = time.perf_counter() - started
report["comment_writes"]["database_increase"] = (
    sql("SELECT COUNT(*) FROM forum_comments") - before
)
report["comment_writes"]["passed"] = (
    report["comment_writes"]["errors"] == 0
    and report["comment_writes"]["database_increase"] == 300
)

# 不同用户同时提交同一问卷，验证真实答卷新增，而非仅测重复请求。
answer_before = sql("SELECT COUNT(*) FROM survey_answers WHERE survey_id=2")
answer_barrier = threading.Barrier(30)


def answer(index):
    answer_barrier.wait()
    started = time.perf_counter()
    response = clients[index].post(
        BASE + "/surveys/2/vote", json={"answers": [[0, 1], []]}, timeout=15
    )
    return response.status_code, (time.perf_counter() - started) * 1000


with concurrent.futures.ThreadPoolExecutor(30) as pool:
    rows = list(pool.map(answer, range(30)))
report["distinct_survey_answers"] = summarize(rows)
report["distinct_survey_answers"]["database_increase"] = (
    sql("SELECT COUNT(*) FROM survey_answers WHERE survey_id=2") - answer_before
)
report["distinct_survey_answers"]["passed"] = (
    report["distinct_survey_answers"]["errors"] == 0
    and report["distinct_survey_answers"]["database_increase"] == 30
)


# 登录接口包含 BCrypt 校验，单独测量，避免混入普通查询的延迟统计。
def login_load(index):
    client = requests.Session()
    client.trust_env = False
    client.headers.update(HEADERS)
    rows = []
    for _ in range(5):
        started = time.perf_counter()
        response = client.post(
            BASE + "/login",
            json={"name": f"load_{index:03}", "password": "Load12345!"},
            timeout=15,
        )
        rows.append((response.status_code, (time.perf_counter() - started) * 1000))
    client.close()
    return rows


with concurrent.futures.ThreadPoolExecutor(20) as pool:
    rows = [row for batch in pool.map(login_load, range(20)) for row in batch]
report["login_20users"] = summarize(rows)
report["login_20users"]["passed"] = report["login_20users"]["errors"] == 0


# 先让四个不同用户占用模拟 AI 的处理槽，再同时查询普通业务。
def ai(index):
    return (
        clients[index]
        .post(
            BASE + "/ai/ask",
            json={"question": "我的账号怎么修改密码", "eventId": None},
            timeout=15,
        )
        .status_code
    )


def ordinary(index):
    started = time.perf_counter()
    response = clients[index + 4].get(BASE + "/events", timeout=15)
    return response.status_code, (time.perf_counter() - started) * 1000


with concurrent.futures.ThreadPoolExecutor(40) as pool:
    active_ai = [pool.submit(ai, i) for i in range(4)]
    time.sleep(0.15)
    ordinary_jobs = [pool.submit(ordinary, i) for i in range(30)]
    rejected = pool.submit(ai, 39)
    rows = [job.result() for job in ordinary_jobs]
    report["ordinary_during_ai"] = summarize(rows)
    report["ordinary_during_ai"]["ai_statuses"] = [job.result() for job in active_ai]
    report["ordinary_during_ai"]["extra_ai_status"] = rejected.result()
report["ordinary_during_ai"]["passed"] = (
    report["ordinary_during_ai"]["errors"] == 0
    and report["ordinary_during_ai"]["ai_statuses"] == [200] * 4
    and report["ordinary_during_ai"]["extra_ai_status"] == 429
)
(OUT / "extra.json").write_text(
    json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8"
)
print(json.dumps(report, ensure_ascii=False, indent=2))
assert all(
    item["passed"] for item in report.values()
), "补充测试存在失败，查看 extra.json"
