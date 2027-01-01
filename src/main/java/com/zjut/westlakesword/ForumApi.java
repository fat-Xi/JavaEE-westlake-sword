package com.zjut.westlakesword;

import jakarta.servlet.http.HttpSession;
import java.time.LocalDateTime;
import java.util.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.json.JsonMapper;

/** 广场公开内容与待审修订分离。所有归属、状态、会议可见性由服务端校验。 */
@RestController
@RequestMapping("/api/forum")
public class ForumApi {

  final Store store;
  final Auth auth;
  final JsonMapper json = JsonMapper.builder().build();

  public ForumApi(Store store, Auth auth) {
    this.store = store;
    this.auth = auth;
  }

  long user(HttpSession s) {
    auth.active(s);
    Api.check(
      Set.of("USER", "EXHIBITOR", "ADMIN").contains(auth.role(s)),
      "当前角色不可使用热点广场"
    );
    return auth.id(s);
  }

  void writer(HttpSession s) {
    user(s);
    Api.check(
      Set.of("USER", "EXHIBITOR").contains(auth.role(s)),
      "管理员通过管理入口处理内容"
    );
  }

  Map<String, Object> post(long id) {
    return store.one(
      "SELECT * FROM forum_posts WHERE id=? AND status<>'DELETED' FOR UPDATE",
      id
    );
  }

  void owner(Map<String, Object> p, HttpSession s) {
    Api.check(Store.num(p, "user_id") == user(s), "只能管理自己的帖子");
  }

  Map<String, Object> publicPost(long id, HttpSession s) {
    user(s);
    var p = post(id);
    Api.check("OPEN".equals(p.get("status")), "帖子未公开或已移除");
    return p;
  }

  void note(long recipient, long sender, long post, String text) {
    if (recipient != sender) store.note(recipient, text, "post", post);
  }

  record Form(
    String title,
    String body,
    List<String> images,
    long topicId,
    Long eventId
  ) {}

  Form validate(Form f, HttpSession s) {
    Store.word(f.title(), 120, "标题");
    Store.word(f.body(), 10000, "正文");
    Api.check(f.images() != null && f.images().size() <= 6, "最多6张图片");
    for (String image : f.images()) Store.image(image);
    store.one(
      "SELECT id FROM forum_topics WHERE id=? AND active=TRUE",
      f.topicId()
    );
    if (f.eventId() != null) {
      store.one(
        "SELECT id FROM events WHERE id=? AND status='OPEN'",
        f.eventId()
      );
      Api.check(
        "USER".equals(auth.role(s))
          ? store.count(
              "SELECT COUNT(*) FROM joins WHERE user_id=? AND event_id=? AND status='APPROVED'",
              auth.id(s),
              f.eventId()
            ) > 0
          : store.count(
              "SELECT COUNT(*) FROM exhibit_meetings WHERE user_id=? AND event_id=? AND status='APPROVED'",
              auth.id(s),
              f.eventId()
            ) > 0,
        "只能关联已获准参会或本人举办的会议"
      );
    }
    return f;
  }

  String draft(Form f) {
    return json.writeValueAsString(f);
  }

  @PostMapping("/posts")
  @Transactional
  public Map<String, Object> create(@RequestBody Form f, HttpSession s) {
    writer(s);
    validate(f, s);
    store.db.update(
      "INSERT INTO forum_posts(user_id,title,body,images,topic_id,event_id) VALUES(?,?,?,?,?,?)",
      auth.id(s),
      f.title().trim(),
      f.body().trim(),
      json.writeValueAsString(f.images()),
      f.topicId(),
      f.eventId()
    );
    long id = store.db.queryForObject("SELECT LAST_INSERT_ID()", Long.class);
    store.log(auth.id(s), "广场发帖送审", id);
    return Map.of("id", id);
  }

  @PutMapping("/posts/{id}")
  @Transactional
  public void edit(@PathVariable long id, @RequestBody Form f, HttpSession s) {
    writer(s);
    validate(f, s);
    var p = post(id);
    owner(p, s);
    Api.check(
      !"PENDING".equals(p.get("status")) && p.get("draft") == null,
      "请先撤回待审申请再修改"
    );
    if ("OPEN".equals(p.get("status"))) store.db.update(
      "UPDATE forum_posts SET draft=?,reason='',updated=NOW() WHERE id=?",
      draft(f),
      id
    );
    else store.db.update(
      "UPDATE forum_posts SET title=?,body=?,images=?,topic_id=?,event_id=?,status='PENDING',reason='',updated=NOW() WHERE id=?",
      f.title(),
      f.body(),
      json.writeValueAsString(f.images()),
      f.topicId(),
      f.eventId(),
      id
    );
    store.log(auth.id(s), "广场修改送审", id);
  }

  @PostMapping("/posts/{id}/withdraw")
  @Transactional
  public void withdraw(@PathVariable long id, HttpSession s) {
    var p = post(id);
    owner(p, s);
    Api.check(
      "PENDING".equals(p.get("status")) || p.get("draft") != null,
      "没有待审核申请"
    );
    store.db.update(
      "UPDATE forum_posts SET draft=NULL,status=IF(status='PENDING','WITHDRAWN',status),updated=NOW() WHERE id=?",
      id
    );
    store.log(auth.id(s), "广场撤回审核", id);
  }

  @DeleteMapping("/posts/{id}")
  @Transactional
  public void remove(@PathVariable long id, HttpSession s) {
    var p = post(id);
    owner(p, s);
    erase(id);
    store.log(auth.id(s), "广场作者删除帖子", id);
  }

  void erase(long id) {
    store.db.update(
      "UPDATE forum_posts SET status='DELETED',draft=NULL WHERE id=?",
      id
    );
    store.db.update("DELETE FROM forum_actions WHERE post_id=?", id);
    store.db.update(
      "UPDATE forum_comments SET status='DELETED' WHERE post_id=?",
      id
    );
    store.db.update(
      "UPDATE forum_reports SET status='DONE',decision='帖子已移除' WHERE post_id=? AND status='PENDING'",
      id
    );
  }

  String authorSql =
    "SELECT p.*,t.name topic,COALESCE(NULLIF(pr.nick,''),u.name) nick,COALESCE(pr.avatar,'') avatar,u.role author_role,e.title event_title FROM forum_posts p JOIN users u ON u.id=p.user_id JOIN forum_topics t ON t.id=p.topic_id LEFT JOIN profiles pr ON pr.user_id=u.id LEFT JOIN events e ON e.id=p.event_id ";

  void decorate(Map<String, Object> p, long uid, boolean mine) {
    long id = Store.num(p, "id");
    p.put(
      "images",
      json.readValue(String.valueOf(p.get("images")), List.class)
    );
    p.put(
      "likes",
      store.count(
        "SELECT COUNT(*) FROM forum_actions WHERE post_id=? AND kind='LIKE'",
        id
      )
    );
    p.put(
      "saves",
      store.count(
        "SELECT COUNT(*) FROM forum_actions WHERE post_id=? AND kind='SAVE'",
        id
      )
    );
    p.put(
      "comments",
      store.count(
        "SELECT COUNT(*) FROM forum_comments WHERE post_id=? AND status='OPEN'",
        id
      )
    );
    p.put(
      "liked",
      store.count(
        "SELECT COUNT(*) FROM forum_actions WHERE post_id=? AND user_id=? AND kind='LIKE'",
        id,
        uid
      ) > 0
    );
    p.put(
      "saved",
      store.count(
        "SELECT COUNT(*) FROM forum_actions WHERE post_id=? AND user_id=? AND kind='SAVE'",
        id,
        uid
      ) > 0
    );
    p.put(
      "following",
      store.count(
        "SELECT COUNT(*) FROM forum_follows WHERE user_id=? AND author_id=?",
        uid,
        p.get("user_id")
      ) > 0
    );
    p.put("editing", p.get("draft") != null);
    if (!mine) {
      p.remove("draft");
      p.remove("reason");
    } else if (p.get("draft") != null) p.put(
      "draft",
      json.readValue(String.valueOf(p.get("draft")), Map.class)
    );
  }

  @GetMapping("/posts")
  public Map<String, Object> list(
    @RequestParam(defaultValue = "1") int page,
    @RequestParam(defaultValue = "") String q,
    @RequestParam(defaultValue = "0") long topic,
    @RequestParam(defaultValue = "latest") String sort,
    @RequestParam(defaultValue = "") String scope,
    HttpSession s
  ) {
    long uid = user(s);
    Api.check(page >= 1 && page <= 10000 && q.length() <= 100, "筛选条件错误");
    var args = new ArrayList<Object>();
    args.add(uid);
    args.add(uid);
    String where =
      " WHERE p.status='OPEN' AND NOT EXISTS(SELECT 1 FROM forum_blocks b WHERE b.user_id=? AND b.author_id=p.user_id) AND NOT EXISTS(SELECT 1 FROM forum_actions a WHERE a.user_id=? AND a.post_id=p.id AND a.kind='HIDE')";
    if (!q.isBlank()) {
      where += " AND (p.title LIKE ? OR p.body LIKE ?)";
      args.add("%" + q + "%");
      args.add("%" + q + "%");
    }
    if (topic > 0) {
      where += " AND p.topic_id=?";
      args.add(topic);
    }
    if (scope.equals("following")) {
      where +=
        " AND EXISTS(SELECT 1 FROM forum_follows f WHERE f.user_id=? AND f.author_id=p.user_id)";
      args.add(uid);
    }
    String order = "p.created DESC";
    if (sort.equals("hot")) order =
      "((SELECT COUNT(*) FROM forum_actions a WHERE a.post_id=p.id AND a.kind='LIKE')*2+(SELECT COUNT(*) FROM forum_comments c WHERE c.post_id=p.id AND c.status='OPEN')*3) DESC,p.created DESC";
    if (sort.equals("recommend")) {
      where += "";
      order =
        "(CASE WHEN t.name IN (SELECT ft.name FROM forum_reads fr JOIN forum_posts fp ON fp.id=fr.post_id JOIN forum_topics ft ON ft.id=fp.topic_id WHERE fr.user_id=" +
        uid +
        ") THEN 2 ELSE 0 END + CASE WHEN EXISTS(SELECT 1 FROM profiles x WHERE x.user_id=" +
        uid +
        " AND x.tags<>'' AND (x.tags LIKE CONCAT('%',t.name,'%') OR t.name LIKE CONCAT('%',x.tags,'%'))) THEN 3 ELSE 0 END) DESC,p.created DESC";
    }
    long total = store.count(
      "SELECT COUNT(*) FROM forum_posts p" + where,
      args.toArray()
    );
    args.add((page - 1) * 12);
    var rows = store.db.queryForList(
      authorSql +
        where +
        " ORDER BY (p.pin_until>NOW()) DESC,p.featured DESC," +
        order +
        " LIMIT 12 OFFSET ?",
      args.toArray()
    );
    for (var p : rows) decorate(p, uid, false);
    return Map.of("rows", rows, "total", total, "page", page);
  }

  @GetMapping("/posts/{id}")
  @Transactional
  public Map<String, Object> detail(@PathVariable long id, HttpSession s) {
    publicPost(id, s);
    long uid = auth.id(s);
    int fresh = store.db.update(
      "INSERT IGNORE INTO forum_reads(user_id,post_id) VALUES(?,?)",
      uid,
      id
    );
    if (fresh > 0) store.db.update(
      "UPDATE forum_posts SET views=views+1 WHERE id=?",
      id
    );
    var p = store.one(authorSql + " WHERE p.id=?", id);
    decorate(p, uid, false);
    return p;
  }

  @PostMapping("/posts/{id}/action")
  @Transactional
  public void action(
    @PathVariable long id,
    @RequestBody Toggle t,
    HttpSession s
  ) {
    writer(s);
    publicPost(id, s);
    Api.check(
      Set.of("LIKE", "SAVE", "HIDE").contains(t.kind()),
      "操作类型错误"
    );
    if (t.enabled()) store.db.update(
      "INSERT IGNORE INTO forum_actions(user_id,post_id,kind) VALUES(?,?,?)",
      auth.id(s),
      id,
      t.kind()
    );
    else store.db.update(
      "DELETE FROM forum_actions WHERE user_id=? AND post_id=? AND kind=?",
      auth.id(s),
      id,
      t.kind()
    );
  }

  record Toggle(String kind, boolean enabled) {}

  record Comment(String body, Long parentId) {}

  @GetMapping("/posts/{id}/comments")
  public Map<String, Object> comments(
    @PathVariable long id,
    @RequestParam(defaultValue = "1") int page,
    HttpSession s
  ) {
    publicPost(id, s);
    Api.check(page >= 1 && page <= 10000, "页码错误");
    var rows = store.db.queryForList(
      "SELECT c.*,COALESCE(NULLIF(p.nick,''),u.name) nick,COALESCE(p.avatar,'') avatar,COALESCE(NULLIF(pp.nick,''),pu.name) reply_to FROM forum_comments c JOIN users u ON u.id=c.user_id LEFT JOIN profiles p ON p.user_id=u.id LEFT JOIN forum_comments pc ON pc.id=c.parent_id LEFT JOIN users pu ON pu.id=pc.user_id LEFT JOIN profiles pp ON pp.user_id=pu.id WHERE c.post_id=? AND c.status='OPEN' ORDER BY c.id DESC LIMIT 20 OFFSET ?",
      id,
      (page - 1) * 20
    );
    return Map.of(
      "rows",
      rows,
      "total",
      store.count(
        "SELECT COUNT(*) FROM forum_comments WHERE post_id=? AND status='OPEN'",
        id
      )
    );
  }

  @PostMapping("/posts/{id}/comments")
  @Transactional
  public void comment(
    @PathVariable long id,
    @RequestBody Comment c,
    HttpSession s
  ) {
    writer(s);
    var p = publicPost(id, s);
    Store.word(c.body(), 500, "评论");
    Long recipient = null;
    if (c.parentId() != null) recipient = Store.num(
      store.one(
        "SELECT user_id FROM forum_comments WHERE id=? AND post_id=? AND status='OPEN'",
        c.parentId(),
        id
      ),
      "user_id"
    );
    store.db.update(
      "INSERT INTO forum_comments(post_id,user_id,parent_id,body) VALUES(?,?,?,?)",
      id,
      auth.id(s),
      c.parentId(),
      c.body().trim()
    );
    note(Store.num(p, "user_id"), auth.id(s), id, "你的帖子收到新评论");
    if (recipient != null && recipient != Store.num(p, "user_id")) note(
      recipient,
      auth.id(s),
      id,
      "你的广场评论收到回复"
    );
    store.log(auth.id(s), "广场发表评论", id);
  }

  @DeleteMapping("/comments/{id}")
  @Transactional
  public void deleteComment(@PathVariable long id, HttpSession s) {
    user(s);
    var c = store.one("SELECT * FROM forum_comments WHERE id=?", id);
    Api.check(Store.num(c, "user_id") == auth.id(s), "只能删除自己的评论");
    store.db.update(
      "UPDATE forum_comments SET status='DELETED' WHERE id=?",
      id
    );
    store.log(auth.id(s), "广场作者删除评论", id);
  }

  @PostMapping("/authors/{id}/relation")
  @Transactional
  public void relation(
    @PathVariable long id,
    @RequestBody Toggle t,
    HttpSession s
  ) {
    writer(s);
    long uid = user(s);
    Api.check(uid != id, "不能对自己操作");
    store.one(
      "SELECT id FROM users WHERE id=? AND status='APPROVED' AND role IN ('USER','EXHIBITOR')",
      id
    );
    Api.check(Set.of("FOLLOW", "BLOCK").contains(t.kind()), "关系类型错误");
    String table = t.kind().equals("FOLLOW") ? "forum_follows" : "forum_blocks";
    if (t.enabled()) store.db.update(
      "INSERT IGNORE INTO " + table + "(user_id,author_id) VALUES(?,?)",
      uid,
      id
    );
    else store.db.update(
      "DELETE FROM " + table + " WHERE user_id=? AND author_id=?",
      uid,
      id
    );
  }

  record Report(Long commentId, String reason) {}

  @PostMapping("/posts/{id}/report")
  @Transactional
  public void report(
    @PathVariable long id,
    @RequestBody Report r,
    HttpSession s
  ) {
    writer(s);
    publicPost(id, s);
    Store.word(r.reason(), 200, "举报原因");
    if (r.commentId() != null) store.one(
      "SELECT id FROM forum_comments WHERE id=? AND post_id=? AND status='OPEN'",
      r.commentId(),
      id
    );
    Api.check(
      store.count(
        "SELECT COUNT(*) FROM forum_reports WHERE user_id=? AND post_id=? AND COALESCE(comment_id,0)=? AND status='PENDING'",
        auth.id(s),
        id,
        r.commentId() == null ? 0 : r.commentId()
      ) == 0,
      "该内容已举报"
    );
    store.db.update(
      "INSERT INTO forum_reports(user_id,post_id,comment_id,reason) VALUES(?,?,?,?)",
      auth.id(s),
      id,
      r.commentId(),
      r.reason()
    );
    store.log(auth.id(s), "广场举报内容", id);
  }

  @GetMapping("/topics")
  public List<Map<String, Object>> topics(HttpSession s) {
    user(s);
    return store.db.queryForList(
      "SELECT t.*, (SELECT COUNT(*) FROM forum_posts p WHERE p.topic_id=t.id AND p.status='OPEN' AND p.created>=DATE_SUB(NOW(),INTERVAL 7 DAY)) posts, (SELECT COUNT(*) FROM forum_actions a JOIN forum_posts p ON p.id=a.post_id WHERE p.topic_id=t.id AND p.status='OPEN' AND a.kind='LIKE' AND a.created>=DATE_SUB(NOW(),INTERVAL 7 DAY)) likes,(SELECT COUNT(*) FROM forum_comments c JOIN forum_posts p ON p.id=c.post_id WHERE p.topic_id=t.id AND p.status='OPEN' AND c.status='OPEN' AND c.created>=DATE_SUB(NOW(),INTERVAL 7 DAY)) comments FROM forum_topics t WHERE active=TRUE ORDER BY (posts+likes*2+comments*3) DESC,t.id"
    );
  }

  @GetMapping("/events")
  public List<Map<String, Object>> events(HttpSession s) {
    long uid = user(s);
    if ("USER".equals(auth.role(s))) return store.db.queryForList(
      "SELECT e.id,e.title FROM events e JOIN joins j ON j.event_id=e.id WHERE e.status='OPEN' AND j.status='APPROVED' AND j.user_id=?",
      uid
    );
    return store.db.queryForList(
      "SELECT e.id,e.title FROM events e JOIN exhibit_meetings m ON m.event_id=e.id WHERE m.user_id=? AND m.status='APPROVED' AND e.status='OPEN'",
      uid
    );
  }

  @GetMapping("/mine")
  public Map<String, Object> mine(HttpSession s) {
    long uid = user(s);
    var rows = store.db.queryForList(
      authorSql +
        " WHERE p.status<>'DELETED' AND (p.user_id=? OR EXISTS(SELECT 1 FROM forum_actions a WHERE a.post_id=p.id AND a.user_id=? AND a.kind IN ('LIKE','SAVE')) OR EXISTS(SELECT 1 FROM forum_comments c WHERE c.post_id=p.id AND c.user_id=? AND c.status='OPEN')) ORDER BY p.updated DESC",
      uid,
      uid,
      uid
    );
    for (var p : rows) {
      boolean own = Store.num(p, "user_id") == uid;
      if (!own && !"OPEN".equals(p.get("status"))) p.clear();
      else decorate(p, uid, own);
    }
    rows.removeIf(Map::isEmpty);
    var d = new HashMap<String, Object>();
    d.put("posts", rows);
    d.put(
      "summary",
      store.one(
        "SELECT (SELECT COUNT(*) FROM forum_actions a JOIN forum_posts p ON p.id=a.post_id WHERE p.user_id=? AND p.status='OPEN' AND a.kind='LIKE') likes,(SELECT COUNT(*) FROM forum_follows f WHERE f.author_id=?) followers,(SELECT COUNT(*) FROM forum_posts WHERE user_id=? AND status<>'DELETED') posts",
        uid,
        uid,
        uid
      )
    );
    d.put(
      "comments",
      store.db.queryForList(
        "SELECT c.*,p.title,p.user_id author_id,COALESCE(NULLIF(pr.nick,''),u.name) author_nick,COALESCE(pr.avatar,'') author_avatar,u.role author_role FROM forum_comments c JOIN forum_posts p ON p.id=c.post_id JOIN users u ON u.id=p.user_id LEFT JOIN profiles pr ON pr.user_id=u.id WHERE c.user_id=? AND c.status='OPEN' AND p.status='OPEN' ORDER BY c.id DESC",
        uid
      )
    );
    d.put(
      "follows",
      store.db.queryForList(
        "SELECT f.author_id,COALESCE(NULLIF(p.nick,''),u.name) nick,COALESCE(p.avatar,'') avatar,u.role FROM forum_follows f JOIN users u ON u.id=f.author_id LEFT JOIN profiles p ON p.user_id=u.id WHERE f.user_id=?",
        uid
      )
    );
    d.put(
      "followers",
      store.db.queryForList(
        "SELECT f.user_id author_id,COALESCE(NULLIF(p.nick,''),u.name) nick,COALESCE(p.avatar,'') avatar,u.role,EXISTS(SELECT 1 FROM forum_follows x WHERE x.user_id=? AND x.author_id=f.user_id) following FROM forum_follows f JOIN users u ON u.id=f.user_id LEFT JOIN profiles p ON p.user_id=u.id WHERE f.author_id=? ORDER BY f.created DESC",
        uid,
        uid
      )
    );
    d.put(
      "blocks",
      store.db.queryForList(
        "SELECT f.author_id,COALESCE(NULLIF(p.nick,''),u.name) nick,COALESCE(p.avatar,'') avatar,u.role FROM forum_blocks f JOIN users u ON u.id=f.author_id LEFT JOIN profiles p ON p.user_id=u.id WHERE f.user_id=?",
        uid
      )
    );
    d.put(
      "hidden",
      store.db.queryForList(
        "SELECT p.id,p.title,p.user_id,COALESCE(NULLIF(pr.nick,''),u.name) nick,COALESCE(pr.avatar,'') avatar,u.role author_role,p.created FROM forum_actions a JOIN forum_posts p ON p.id=a.post_id JOIN users u ON u.id=p.user_id LEFT JOIN profiles pr ON pr.user_id=u.id WHERE a.user_id=? AND a.kind='HIDE' AND p.status='OPEN'",
        uid
      )
    );
    return d;
  }

  @GetMapping("/admin")
  public Map<String, Object> admin(HttpSession s) {
    auth.admin(s);
    var rows = store.db.queryForList(
      authorSql +
        " WHERE p.status<>'DELETED' AND (p.status='PENDING' OR p.draft IS NOT NULL) ORDER BY p.updated"
    );
    for (var p : rows) decorate(p, auth.id(s), true);
    return Map.of(
      "pending",
      rows,
      "reports",
      store.db.queryForList(
        "SELECT r.*,p.title,u.name reporter,c.body comment_body FROM forum_reports r JOIN forum_posts p ON p.id=r.post_id JOIN users u ON u.id=r.user_id LEFT JOIN forum_comments c ON c.id=r.comment_id ORDER BY r.status='PENDING' DESC,r.id DESC"
      ),
      "topics",
      store.db.queryForList("SELECT * FROM forum_topics ORDER BY id"),
      "stats",
      store.one(
        "SELECT (SELECT COUNT(*) FROM forum_posts WHERE status='OPEN') posts,(SELECT COUNT(DISTINCT user_id) FROM forum_posts WHERE status='OPEN') authors,(SELECT COUNT(*) FROM forum_comments WHERE status='OPEN') comments,(SELECT COUNT(*) FROM forum_actions WHERE kind='LIKE') likes,(SELECT COUNT(*) FROM forum_actions WHERE kind='SAVE') saves,(SELECT COUNT(*) FROM forum_reports WHERE status='PENDING') reports"
      )
    );
  }

  record Decision(boolean pass, String reason) {}

  @PostMapping("/admin/posts/{id}/review")
  @Transactional
  public void review(
    @PathVariable long id,
    @RequestBody Decision r,
    HttpSession s
  ) {
    auth.admin(s);
    applyReview(id, r, auth.id(s));
  }

  void applyReview(long id, Decision r, long operator) {
    var p = store.one("SELECT * FROM forum_posts WHERE id=? FOR UPDATE", id);
    Api.check(
      "PENDING".equals(p.get("status")) || p.get("draft") != null,
      "没有待审申请"
    );
    if (!r.pass()) Store.word(r.reason(), 200, "驳回原因");
    if (r.pass()) {
      if (p.get("draft") != null) {
        var f = json.readValue(String.valueOf(p.get("draft")), Form.class);
        store.db.update(
          "UPDATE forum_posts SET title=?,body=?,images=?,topic_id=?,event_id=? WHERE id=?",
          f.title(),
          f.body(),
          json.writeValueAsString(f.images()),
          f.topicId(),
          f.eventId(),
          id
        );
      }
      store.db.update(
        "UPDATE forum_posts SET status='OPEN',draft=NULL,reason='',updated=NOW() WHERE id=?",
        id
      );
    } else store.db.update(
      "UPDATE forum_posts SET status=IF(status='PENDING','REJECTED',status),draft=NULL,reason=?,updated=NOW() WHERE id=?",
      r.reason(),
      id
    );
    store.note(
      Store.num(p, "user_id"),
      "广场帖子「" +
        p.get("title") +
        "」" +
        (r.pass() ? "审核通过" : "被驳回：" + r.reason()),
      "post",
      id
    );
    store.log(
      operator,
      r.pass() ? "广场审核通过" : "广场驳回申请",
      id + " · " + Objects.toString(r.reason(), "")
    );
  }

  record Moderation(
    String reason,
    boolean remove,
    boolean featured,
    LocalDateTime pinUntil
  ) {}

  @PostMapping("/admin/posts/{id}/moderate")
  @Transactional
  public void moderate(
    @PathVariable long id,
    @RequestBody Moderation m,
    HttpSession s
  ) {
    auth.admin(s);
    var p = post(id);
    if (m.remove()) {
      Store.word(m.reason(), 200, "移除原因");
      erase(id);
      store.note(
        Store.num(p, "user_id"),
        "广场帖子「" + p.get("title") + "」已移除：" + m.reason(),
        "post",
        id
      );
    } else {
      Api.check(
        m.pinUntil() == null ||
          m.pinUntil().isBefore(LocalDateTime.now().plusDays(31)),
        "置顶最多30天"
      );
      store.db.update(
        "UPDATE forum_posts SET featured=?,pin_until=? WHERE id=?",
        m.featured(),
        m.pinUntil(),
        id
      );
    }
    store.log(
      auth.id(s),
      "广场内容管理",
      id + " · " + Objects.toString(m.reason(), "精选/置顶调整")
    );
  }

  record Topic(String name, boolean active) {}

  @PostMapping("/admin/topics")
  @Transactional
  public void topic(@RequestBody Topic t, HttpSession s) {
    auth.admin(s);
    Store.word(t.name(), 30, "话题名称");
    store.db.update(
      "INSERT INTO forum_topics(name,active) VALUES(?,?) ON DUPLICATE KEY UPDATE active=?",
      t.name().trim(),
      t.active(),
      t.active()
    );
    store.log(auth.id(s), "广场话题维护", t.name());
  }

  record ReportDecision(boolean remove, String reason) {}

  @PostMapping("/admin/reports/{id}")
  @Transactional
  public void handle(
    @PathVariable long id,
    @RequestBody ReportDecision d,
    HttpSession s
  ) {
    auth.admin(s);
    applyReport(id, d, auth.id(s));
  }

  void applyReport(long id, ReportDecision d, long operator) {
    Store.word(d.reason(), 200, "处理说明");
    var r = store.one("SELECT * FROM forum_reports WHERE id=? FOR UPDATE", id);
    Api.check("PENDING".equals(r.get("status")), "举报已处理");
    var targetPost = post(Store.num(r, "post_id"));
    long recipient =
      r.get("comment_id") == null
        ? Store.num(targetPost, "user_id")
        : Store.num(
            store.one(
              "SELECT user_id FROM forum_comments WHERE id=?",
              r.get("comment_id")
            ),
            "user_id"
          );
    if (d.remove()) {
      if (r.get("comment_id") == null) erase(Store.num(r, "post_id"));
      else store.db.update(
        "UPDATE forum_comments SET status='DELETED' WHERE id=?",
        r.get("comment_id")
      );
      note(
        recipient,
        operator,
        Store.num(r, "post_id"),
        "广场内容举报处理：" + d.reason()
      );
    }
    store.db.update(
      "UPDATE forum_reports SET status='DONE',decision=? WHERE id=?",
      d.reason(),
      id
    );
    note(
      Store.num(r, "user_id"),
      operator,
      Store.num(r, "post_id"),
      "举报已处理：" + d.reason()
    );
    store.log(operator, "广场举报处理", id + " · " + d.reason());
  }
}