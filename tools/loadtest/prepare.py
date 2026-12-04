"""为新建的隔离压测库创建固定规模数据；拒绝操作正式库或重复初始化。"""

import base64, bcrypt, datetime, io, json, subprocess
from pathlib import Path
from PIL import Image

root = Path(__file__).resolve().parents[2]
cfg = json.loads((root / "tools/loadtest/local-run.json").read_text())
assert (
    cfg["database"].startswith("westlake_load_")
    and cfg["base"] == "http://127.0.0.1:8086/api"
)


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
            cfg["database"],
        ],
        input=s,
        encoding="utf-8",
        capture_output=True,
    )
    assert p.returncode == 0, p.stderr
    return p.stdout.strip()


assert sql("SELECT COUNT(*) FROM users") == "0", "测试库不是空库，拒绝重复初始化"


def q(v):
    return "'" + str(v).replace("\\", "\\\\").replace("'", "''") + "'"


h = bcrypt.hashpw(b"Load12345!", bcrypt.gensalt(prefix=b"2a")).decode()
commands = ["START TRANSACTION;"]
for name, role in [
    ("load_admin", "ADMIN"),
    ("load_staff", "STAFF"),
    ("load_exhibit", "EXHIBITOR"),
] + [(f"load_{i:03}", "USER") for i in range(cfg["users"])]:
    commands.append(
        f"INSERT INTO users(name,password,role,status) VALUES({q(name)},{q(h)},{q(role)},'APPROVED');"
    )
    commands.append(
        f"INSERT INTO profiles(user_id,nick,real_name,gender,email,phone,company,tags) SELECT id,{q(name)},'压测账号','未设置','load@example.com','00000000000','隔离压测','数据安全,AI安全' FROM users WHERE name={q(name)};"
    )
for i in range(30):
    commands.append(
        f"INSERT INTO events(title,place,starts,ends,capacity,content) VALUES('压测会议{i}','隔离测试会场',DATE_SUB(NOW(),INTERVAL 1 DAY),DATE_ADD(NOW(),INTERVAL 7 DAY),1000,'这是独立压测库中的会议数据，不是真实大会内容。');"
    )
    commands.append(
        "INSERT INTO event_info(event_id,views) VALUES(LAST_INSERT_ID(),0);"
    )
for name, capacity in [("容量竞争会议", 1), ("重复申请会议", 1000)]:
    commands.append(
        f"INSERT INTO events(title,place,starts,ends,capacity,content) VALUES({q(name)},'隔离测试',DATE_SUB(NOW(),INTERVAL 1 DAY),DATE_ADD(NOW(),INTERVAL 7 DAY),{capacity},'竞争条件验证');"
    )
commands.append(
    "INSERT INTO joins(user_id,event_id,status) SELECT u.id,e.id,'APPROVED' FROM users u CROSS JOIN events e WHERE u.role='USER' AND e.id<=30;"
)
commands.append(
    "INSERT INTO tickets(join_id,token) SELECT id,CONCAT('loadticket_',id,'_abcdefgh123456789') FROM joins;"
)
for i in range(100):
    commands.append(
        f"INSERT INTO talks(event_id,title,speaker,room,starts,ends,tags) VALUES({i%30+1},'压测议程{i}','嘉宾','A1',DATE_SUB(NOW(),INTERVAL 1 HOUR),DATE_ADD(NOW(),INTERVAL 7 DAY),'安全');"
    )
commands.append(
    "INSERT INTO attendance(talk_id,starts,ends,enabled,code) SELECT MIN(id),DATE_SUB(NOW(),INTERVAL 1 HOUR),DATE_ADD(NOW(),INTERVAL 1 DAY),TRUE,'load-code' FROM talks WHERE event_id=1;"
)
questions = [
    dict(
        title="选择关注方向",
        type="MULTI",
        required=True,
        min=2,
        max=3,
        options=["数据", "云", "AI", "其他"],
    ),
    dict(
        title="可选反馈",
        type="SINGLE",
        required=False,
        min=1,
        max=1,
        options=["线上", "线下"],
    ),
]
for i in range(10):
    commands.append(
        f"INSERT INTO surveys(event_id,title,starts,ends,enabled,release_mode,questions) VALUES(1,'压测问卷{i}',DATE_SUB(NOW(),INTERVAL 1 HOUR),DATE_ADD(NOW(),INTERVAL 1 DAY),TRUE,'AUTO',{q(json.dumps(questions,ensure_ascii=False))});"
    )
im = Image.new("RGB", (480, 270), (91, 78, 170))
buf = io.BytesIO()
im.save(buf, format="JPEG")
image = "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()
for i in range(500):
    images = json.dumps([image] if i % 3 == 0 else [])
    commands.append(
        f"INSERT INTO forum_posts(user_id,title,body,images,topic_id,status,created) SELECT id,'压测帖子{i}','隔离测试帖子正文，用于验证分页、搜索与详情读取。',{q(images)},{i%5+1},'OPEN',DATE_SUB(NOW(),INTERVAL {i} MINUTE) FROM users WHERE name='load_{i%120:03}';"
    )
commands.append(
    "INSERT INTO forum_comments(post_id,user_id,body) SELECT p.id,u.id,'隔离压测评论' FROM forum_posts p JOIN users u ON u.name IN ('load_001','load_002','load_003','load_004');"
)
commands.append(
    "INSERT INTO questions(event_id,user_id,body,status) SELECT 1,id,'如何查看会议资料','APPROVED' FROM users WHERE role='USER';"
)
commands.append("COMMIT;")
sql("\n".join(commands))
ids = {
    "user0": int(sql("SELECT id FROM users WHERE name='load_000'")),
    "staff": int(sql("SELECT id FROM users WHERE name='load_staff'")),
    "event": 1,
    "capacityEvent": 31,
    "applyEvent": 32,
    "attendance": int(sql("SELECT MIN(id) FROM attendance")),
    "survey": int(sql("SELECT MIN(id) FROM surveys")),
    "token": sql(
        "SELECT k.token FROM tickets k JOIN joins j ON j.id=k.join_id JOIN users u ON u.id=j.user_id WHERE u.name='load_000' AND j.event_id=1"
    ),
    "topic": int(sql("SELECT MIN(id) FROM forum_topics")),
}
cfg.update(ids)
(root / "tools/loadtest/local-run.json").write_text(json.dumps(cfg, indent=2))
print(
    "Prepared:",
    cfg["database"],
    "123 accounts, 32 meetings, 100 agendas, 500 posts, 2000 comments, 10 surveys",
)
