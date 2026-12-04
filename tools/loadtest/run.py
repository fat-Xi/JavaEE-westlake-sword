"""隔离环境并发一致性与HTTP闭环负载；JSONL结果实时写入本地backups。
用法：python tools/loadtest/run.py --stage-seconds 60 --soak-seconds 600
"""

import argparse, collections, concurrent.futures, datetime, json, os, random, statistics, subprocess, threading, time
from pathlib import Path
import requests, psutil

ROOT = Path(__file__).resolve().parents[2]
CFG = json.loads((ROOT / "tools/loadtest/local-run.json").read_text())
BASE = CFG["base"]
DB = CFG["database"]
OUT = Path(CFG["output"])
assert (
    DB.startswith("westlake_load_") and BASE == "http://127.0.0.1:8086/api"
), "拒绝向正式环境压测"
parser = argparse.ArgumentParser()
parser.add_argument("--resume", action="store_true")
parser.add_argument("--stage-seconds", type=int, default=60)
parser.add_argument("--soak-seconds", type=int, default=600)
args = parser.parse_args()
if args.stage_seconds <= 0 or args.soak_seconds <= 0:
    parser.error("测试时长必须大于 0")
headers = {"X-App-Request": "1", "Content-Type": "application/json"}
lock = threading.Lock()
phase = "setup"
metrics = []
checks = []
stopping = threading.Event()


def sql(s):
    p = subprocess.run(
        [
            "mysql",
            "-u",
            "root",
            "--default-character-set=utf8mb4",
            "-N",
            "-B",
            "-D",
            DB,
        ],
        input=s,
        encoding="utf-8",
        capture_output=True,
    )
    assert p.returncode == 0, p.stderr
    return p.stdout.strip()


def session(name):
    s = requests.Session()
    s.trust_env = False
    s.headers.update(headers)
    r = s.post(
        BASE + "/login", json={"name": name, "password": "Load12345!"}, timeout=15
    )
    assert r.status_code == 200, (name, r.status_code, r.text)
    return s


sessions = []
for i in range(CFG["users"]):
    sessions.append(session(f"load_{i:03}"))
admin = session("load_admin")
staff = session("load_staff")


def clone(s):
    c = requests.Session()
    c.trust_env = False
    c.headers.update(headers)
    c.cookies.update(s.cookies)
    return c


java_pid = None
# 定位仅本测试端口的进程，绝不终止其他服务。
for c in psutil.net_connections(kind="tcp"):
    if c.laddr and c.laddr.port == 8086 and c.status == "LISTEN":
        java_pid = c.pid
        break
assert java_pid, "找不到隔离服务"
java = psutil.Process(java_pid)
mysql = next(
    p
    for p in psutil.process_iter(["name"])
    if (p.info["name"] or "").lower() == "mysqld.exe"
)
java.cpu_percent()
mysql.cpu_percent()
psutil.cpu_percent()
generator = psutil.Process()
generator.cpu_percent()
start = time.time()


def monitor():
    while not stopping.wait(2):
        row = {
            "at": time.time(),
            "phase": phase,
            "java_cpu_cores_percent": java.cpu_percent(),
            "java_rss_mb": java.memory_info().rss / 1048576,
            "java_threads": java.num_threads(),
            "mysql_cpu_cores_percent": mysql.cpu_percent(),
            "mysql_rss_mb": mysql.memory_info().rss / 1048576,
            "system_cpu_percent": psutil.cpu_percent(),
            "available_mb": psutil.virtual_memory().available / 1048576,
            "generator_cpu": generator.cpu_percent(),
        }
        try:
            row["db_active"] = int(
                sql(
                    "SELECT COUNT(*) FROM information_schema.PROCESSLIST WHERE DB=DATABASE() AND COMMAND<>'Sleep'"
                )
                or 0
            )
            row["db_connections"] = int(
                sql(
                    "SELECT COUNT(*) FROM information_schema.PROCESSLIST WHERE DB=DATABASE()"
                )
                or 0
            )
        except Exception as e:
            row["monitor_error"] = str(e)[:120]
        with lock:
            metrics.append(row)
        with (OUT / "resources.jsonl").open("a") as f:
            f.write(json.dumps(row) + "\n")


thread = threading.Thread(target=monitor, daemon=True)
thread.start()


def burst(name, sources, path, data, n=20, method="POST"):
    barrier = threading.Barrier(n)

    def worker(i):
        s = clone(sources[i % len(sources)])
        barrier.wait()
        t = time.perf_counter()
        try:
            r = s.request(
                method,
                BASE + (path(i) if callable(path) else path),
                json=data(i) if callable(data) else data,
                timeout=20,
            )
            return {
                "code": r.status_code,
                "ms": (time.perf_counter() - t) * 1000,
                "body": r.json() if r.content else {},
            }
        except Exception as e:
            return {"code": 0, "ms": (time.perf_counter() - t) * 1000, "error": str(e)}

    with concurrent.futures.ThreadPoolExecutor(n) as pool:
        rows = list(pool.map(worker, range(n)))
    return rows


def check(name, rows, assertion, detail):
    assertion()
    row = {
        "name": name,
        "statuses": dict(collections.Counter(r["code"] for r in rows)),
        "detail": detail,
        "max_ms": round(max((r["ms"] for r in rows), default=0), 2),
    }
    checks.append(row)
    print("CHECK", json.dumps(row, ensure_ascii=False), flush=True)
    (OUT / "consistency.json").write_text(
        json.dumps(checks, ensure_ascii=False, indent=2), encoding="utf-8"
    )


def ensure(value, msg="数据库不变量失败"):
    assert value, msg


if not args.resume:
    phase = "consistency"
    rows = burst(
        "same apply",
        [sessions[0]],
        f"/events/{CFG['applyEvent']}/join",
        {"channel": "direct"},
    )
    check(
        "同一用户20次并发报名",
        rows,
        lambda: (
            ensure(sum(r["code"] == 200 for r in rows) == 1),
            ensure(all(r["code"] in [200, 400] for r in rows)),
            ensure(
                sql(
                    f"SELECT COUNT(*) FROM joins WHERE user_id={CFG['user0']} AND event_id={CFG['applyEvent']}"
                )
                == "1"
            ),
        ),
        "只创建一份待审核报名",
    )
    for i in range(20):
        ensure(
            sessions[i]
            .post(
                BASE + f"/events/{CFG['capacityEvent']}/join",
                json={"channel": "direct"},
            )
            .status_code
            == 200
        )
    jids = [
        int(x)
        for x in sql(
            f"SELECT id FROM joins WHERE event_id={CFG['capacityEvent']} ORDER BY id"
        ).splitlines()
    ]
    rows = burst(
        "capacity",
        [admin],
        lambda i: "/admin/joins/" + str(jids[i]),
        {"pass": True, "reason": ""},
    )
    check(
        "20人争抢最后1个审核名额",
        rows,
        lambda: (
            ensure(sum(r["code"] == 200 for r in rows) == 1),
            ensure(all(r["code"] in [200, 400] for r in rows)),
            ensure(
                sql(
                    f"SELECT COUNT(*) FROM joins WHERE event_id={CFG['capacityEvent']} AND status='APPROVED'"
                )
                == "1"
            ),
        ),
        "容量1，最终通过人数恰好1",
    )
    rows = burst(
        "scan",
        [staff],
        "/attendance/scan",
        {"sessionId": CFG["attendance"], "token": CFG["token"]},
    )
    check(
        "相同个人码20次并发核销",
        rows,
        lambda: (
            ensure(all(r["code"] == 200 for r in rows)),
            ensure(sum(not r["body"].get("duplicate") for r in rows) == 1),
            ensure(
                sql(
                    f"SELECT COUNT(*) FROM marks WHERE session_id={CFG['attendance']} AND user_id={CFG['user0']}"
                )
                == "1"
            ),
        ),
        "一条核销，其他19次明确重复",
    )
    for invalid in [[[], []], [[0], []], [[0, 1, 2, 3], []], [[0, 9], []]]:
        ensure(
            sessions[0]
            .post(BASE + f"/surveys/{CFG['survey']}/vote", json={"answers": invalid})
            .status_code
            == 400
        )
    ensure(sql("SELECT COUNT(*) FROM survey_answers") == "0")
    rows = burst(
        "survey",
        [sessions[0]],
        f"/surveys/{CFG['survey']}/vote",
        {"answers": [[0, 1], []]},
    )
    check(
        "同一问卷20次并发提交",
        rows,
        lambda: (
            ensure(sum(r["code"] == 200 for r in rows) == 1),
            ensure(all(r["code"] in [200, 400] for r in rows)),
            ensure(
                sql(
                    f"SELECT COUNT(*) FROM survey_answers WHERE survey_id={CFG['survey']} AND user_id={CFG['user0']}"
                )
                == "1"
            ),
        ),
        "整份一次保存，选填留空，非法请求未写入",
    )
    for kind in ["LIKE", "SAVE"]:
        rows = burst(
            kind,
            [sessions[1]],
            "/forum/posts/1/action",
            {"kind": kind, "enabled": True},
        )
        check(
            "同一帖子20次并发" + kind,
            rows,
            lambda kind=kind: (
                ensure(all(r["code"] == 200 for r in rows)),
                ensure(
                    sql(
                        f"SELECT COUNT(*) FROM forum_actions WHERE post_id=1 AND kind='{kind}'"
                    )
                    == "1"
                ),
            ),
            "唯一键与幂等写入，计数不翻倍",
        )
    r = sessions[0].post(
        BASE + "/forum/posts",
        json={
            "title": "并发审核专用帖",
            "body": "独立压测内容",
            "images": [],
            "topicId": CFG["topic"],
            "eventId": None,
        },
    )
    ensure(r.status_code == 200)
    pid = r.json()["id"]
    rows = burst(
        "review",
        [admin],
        f"/forum/admin/posts/{pid}/review",
        {"pass": True, "reason": ""},
    )
    check(
        "同一帖子20次并发审核",
        rows,
        lambda: (
            ensure(sum(r["code"] == 200 for r in rows) == 1),
            ensure(all(r["code"] in [200, 400] for r in rows)),
            ensure(sql(f"SELECT status FROM forum_posts WHERE id={pid}") == "OPEN"),
        ),
        "只批准一次，其余提示状态已处理",
    )
    # 模型固定800ms延迟；same-user与global slots分开验证，普通接口同时采样。
    rows = burst(
        "ai same",
        [sessions[0]],
        "/ai/ask",
        {"question": "我的账号怎么修改密码", "eventId": None},
        n=20,
    )
    check(
        "AI同一用户并发保护",
        rows,
        lambda: (
            ensure(sum(r["code"] == 200 for r in rows) == 1),
            ensure(all(r["code"] in [200, 429] for r in rows)),
        ),
        "1个处理，其余429；使用本地模拟模型",
    )
    rows = burst(
        "ai global",
        sessions[:20],
        "/ai/ask",
        {"question": "我的账号怎么修改密码", "eventId": None},
        n=20,
    )
    check(
        "AI全局4槽限流",
        rows,
        lambda: (
            ensure(1 <= sum(r["code"] == 200 for r in rows) <= 4),
            ensure(any(r["code"] == 429 for r in rows)),
            ensure(all(r["code"] in [200, 429] for r in rows)),
        ),
        "最多4个处理，其他429；不测真实外部模型",
    )
else:
    checks = json.loads((OUT / "consistency.json").read_text(encoding="utf-8"))
# 暖机及后续使用的固定业务目标。
workloads = [
    ("event_list", "GET", "/events", None),
    ("forum_list", "GET", "/forum/posts?sort=latest", None),
    ("event_detail", "GET", "/events/1", None),
    ("forum_detail", "GET", "/forum/posts/1", None),
    ("comments", "GET", "/forum/posts/1/comments", None),
    ("surveys", "GET", "/events/1/surveys", None),
    ("my_plans", "GET", "/my/plans", None),
    ("forum_like", "POST", "/forum/posts/2/action", {"kind": "LIKE", "enabled": True}),
]
weights = [20, 25, 15, 10, 10, 8, 7, 5]


def percentile(values, p):
    if not values:
        return 0
    a = sorted(values)
    i = (len(a) - 1) * p
    lo = int(i)
    hi = min(lo + 1, len(a) - 1)
    return a[lo] + (a[hi] - a[lo]) * (i - lo)


results = (
    json.loads((OUT / "summary.json").read_text(encoding="utf-8"))["phases"]
    if args.resume
    else []
)


def load_phase(name, concurrency, duration, pause=0.2):
    global phase
    phase = name
    t0 = time.monotonic()
    deadline = t0 + duration
    allrows = []
    guard = threading.Lock()

    def worker(i):
        s = clone(sessions[i])
        rng = random.Random(20261204 + i)
        rows = []
        while time.monotonic() < deadline:
            endpoint, method, path, data = rng.choices(workloads, weights)[0]
            begin = time.perf_counter()
            try:
                r = s.request(method, BASE + path, json=data, timeout=15)
                code = r.status_code
                err = "" if code == 200 else r.text[:160]
                if code == 200 and r.content:
                    r.json()
            except Exception as e:
                code = 0
                err = str(e)[:160]
            rows.append(
                {
                    "endpoint": endpoint,
                    "code": code,
                    "ms": (time.perf_counter() - begin) * 1000,
                    "error": err,
                }
            )
            if pause:
                time.sleep(pause)
        with guard:
            allrows.extend(rows)

    with concurrent.futures.ThreadPoolExecutor(concurrency) as pool:
        list(pool.map(worker, range(concurrency)))
    elapsed = time.monotonic() - t0
    lat = [r["ms"] for r in allrows]
    bad = [r for r in allrows if r["code"] != 200]
    row = {
        "phase": name,
        "users": concurrency,
        "requested_seconds": duration,
        "elapsed_seconds": round(elapsed, 2),
        "requests": len(lat),
        "errors": len(bad),
        "error_rate": len(bad) / max(1, len(lat)),
        "rps": len(lat) / elapsed,
        "mean_ms": statistics.mean(lat) if lat else 0,
        "p50_ms": percentile(lat, 0.5),
        "p95_ms": percentile(lat, 0.95),
        "p99_ms": percentile(lat, 0.99),
        "max_ms": max(lat, default=0),
        "statuses": dict(collections.Counter(r["code"] for r in allrows)),
        "endpoints": {},
    }
    for endpoint, _, _, _ in workloads:
        subset = [r for r in allrows if r["endpoint"] == endpoint]
        row["endpoints"][endpoint] = {
            "requests": len(subset),
            "errors": sum(r["code"] != 200 for r in subset),
            "p95_ms": percentile([r["ms"] for r in subset], 0.95),
        }
    row["error_samples"] = bad[:8]
    results.append(row)
    (OUT / "summary.json").write_text(
        json.dumps(
            {
                "config": CFG,
                "checks": checks,
                "phases": results,
                "started": start,
                "updated": time.time(),
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )
    with (OUT / ("requests-" + name + ".jsonl")).open("w", encoding="utf-8") as f:
        for r in allrows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    print(
        "PHASE",
        json.dumps(
            {k: v for k, v in row.items() if k not in ["endpoints", "error_samples"]},
            ensure_ascii=False,
        ),
        flush=True,
    )


for n in [10, 30, 50, 100]:
    if "users_" + str(n) not in [r["phase"] for r in results]:
        load_phase("users_" + str(n), n, args.stage_seconds)
load_phase("soak_30users", 30, args.soak_seconds, pause=0.5)
load_phase("recovery_10users", 10, 30)
phase = "completed"
stopping.set()
thread.join(5)
# 全部负载结束后再次核对写入不变量。
final = {
    "capacity_approved": int(
        sql("SELECT COUNT(*) FROM joins WHERE event_id=31 AND status='APPROVED'")
    ),
    "marks": int(sql("SELECT COUNT(*) FROM marks")),
    "survey_answers": int(sql("SELECT COUNT(*) FROM survey_answers")),
    "duplicate_actions": int(
        sql(
            "SELECT COUNT(*) FROM (SELECT user_id,post_id,kind,COUNT(*) n FROM forum_actions GROUP BY user_id,post_id,kind HAVING n>1) d"
        )
    ),
    "db_connections": int(
        sql("SELECT COUNT(*) FROM information_schema.PROCESSLIST WHERE DB=DATABASE()")
    ),
}
ensure(
    final["capacity_approved"] == 1
    and final["marks"] == 1
    and final["survey_answers"] == 1
    and final["duplicate_actions"] == 0
)
hardware = {
    "logical_cpus": psutil.cpu_count(),
    "ram_gb": psutil.virtual_memory().total / 1073741824,
    "java_pid": java_pid,
    "mysql_pid": mysql.pid,
}
(OUT / "final.json").write_text(
    json.dumps(
        {
            "final_invariants": final,
            "hardware": hardware,
            "seconds": time.time() - start,
        },
        indent=2,
    )
)
print("DONE", json.dumps(final), flush=True)
