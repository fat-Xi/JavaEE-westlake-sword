package com.zjut.westlakesword;

import jakarta.servlet.http.HttpSession;
import java.time.*;
import java.util.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

/** 服务端计时，15秒采样；隐藏或60秒无操作的页面不累计活跃时长。 */
@RestController
@RequestMapping("/api")
public class AnalyticsApi {

  private final Store store;
  private final Auth auth;

  public AnalyticsApi(Store store, Auth auth) {
    this.store = store;
    this.auth = auth;
  }

  record Pulse(String tab, String page, boolean active) {}

  @PostMapping("/analytics/pulse")
  @Transactional
  public void pulse(@RequestBody Pulse p, HttpSession s) {
    long user = auth.id(s);
    Api.check(
      p.tab() != null && p.tab().matches("[a-zA-Z0-9_-]{16,60}"),
      "访问标识错误"
    );
    String page = Store.word(p.page(), 80, "页面");
    var rows = store.db.queryForList(
      "SELECT * FROM analytics_visits WHERE user_id=? AND tab_id=? ORDER BY id DESC LIMIT 1 FOR UPDATE",
      user,
      p.tab()
    );
    LocalDateTime now = LocalDateTime.now();
    if (
      rows.isEmpty() ||
      Duration.between(
        (LocalDateTime) rows.get(0).get("last_seen"),
        now
      ).toMinutes() >= 30
    ) {
      store.db.update(
        "INSERT INTO analytics_visits(user_id,tab_id,page,was_active) VALUES(?,?,?,?)",
        user,
        p.tab(),
        page,
        p.active()
      );
      return;
    }
    var row = rows.get(0);
    long elapsed = Math.max(
      0,
      Duration.between((LocalDateTime) row.get("last_seen"), now).getSeconds()
    );
    long seconds =
      p.active() && Boolean.TRUE.equals(row.get("was_active")) && elapsed <= 25
        ? elapsed
        : 0;
    store.db.update(
      "UPDATE analytics_visits SET active_seconds=active_seconds+?,last_seen=?,was_active=?,page_count=page_count+?,page=? WHERE id=?",
      seconds,
      now,
      p.active(),
      Objects.equals(row.get("page"), page) ? 0 : 1,
      page,
      row.get("id")
    );
  }

  @GetMapping("/admin/analytics")
  public Map<String, Object> overview(HttpSession s) {
    auth.admin(s);
    var d = new HashMap<String, Object>();
    d.put(
      "engagement",
      store.one(
        "SELECT COUNT(*) visits,COUNT(DISTINCT user_id) visitors,COALESCE(SUM(active_seconds),0) seconds,COALESCE(AVG(active_seconds),0) average,COALESCE(SUM(page_count),0) pages,DATE_FORMAT(MIN(started),'%Y-%m-%d %H:%i') since FROM analytics_visits"
      )
    );
    d.put(
      "today",
      store.one(
        "SELECT COUNT(*) visits,COUNT(DISTINCT user_id) visitors,COALESCE(AVG(active_seconds),0) average FROM analytics_visits WHERE started>=CURDATE()"
      )
    );
    d.put(
      "online",
      store.count(
        "SELECT COUNT(DISTINCT user_id) FROM analytics_visits WHERE last_seen>=DATE_SUB(NOW(),INTERVAL 45 SECOND) AND was_active=TRUE"
      )
    );
    d.put(
      "pvPeriods",
      store.one(
        "SELECT COALESCE(SUM(CASE WHEN day>=DATE_SUB(CURDATE(),INTERVAL 7 DAY) AND day<CURDATE() THEN views ELSE 0 END),0) current,COALESCE(SUM(CASE WHEN day>=DATE_SUB(CURDATE(),INTERVAL 14 DAY) AND day<DATE_SUB(CURDATE(),INTERVAL 7 DAY) THEN views ELSE 0 END),0) previous,COALESCE(SUM(CASE WHEN day>=DATE_SUB(DATE_SUB(CURDATE(),INTERVAL 1 YEAR),INTERVAL 7 DAY) AND day<DATE_SUB(CURDATE(),INTERVAL 1 YEAR) THEN views ELSE 0 END),0) yearly,DATE_FORMAT(MIN(day),'%Y-%m-%d') since FROM site_views"
      )
    );
    d.put(
      "joins",
      store.one(
        "SELECT COUNT(*) total,COALESCE(SUM(status='APPROVED'),0) approved,COALESCE(SUM(status='PENDING'),0) pending,COALESCE(SUM(status='REJECTED'),0) rejected FROM joins"
      )
    );
    d.put(
      "attendance",
      store.one(
        "SELECT COUNT(*) marks,COUNT(DISTINCT user_id) people FROM marks"
      )
    );
    d.put(
      "surveys",
      store.one(
        "SELECT (SELECT COUNT(*) FROM surveys) questionnaires,(SELECT COUNT(*) FROM survey_answers) submissions,(SELECT COUNT(DISTINCT user_id) FROM survey_answers) people"
      )
    );
    d.put(
      "roles",
      store.db.queryForList(
        "SELECT u.role,COUNT(*) visits,COUNT(DISTINCT a.user_id) visitors,COALESCE(AVG(a.active_seconds),0) average FROM analytics_visits a JOIN users u ON u.id=a.user_id GROUP BY u.role"
      )
    );
    d.put(
      "recentVisits",
      store.db.queryForList(
        "SELECT DATE_FORMAT(MIN(started),'%m-%d') day,COUNT(*) visits,COUNT(DISTINCT user_id) visitors,ROUND(AVG(active_seconds)) average FROM analytics_visits WHERE started>=DATE_SUB(CURDATE(),INTERVAL 6 DAY) GROUP BY DATE(started) ORDER BY DATE(started)"
      )
    );
    d.put("forum",store.one("SELECT (SELECT COUNT(*) FROM forum_posts WHERE status='OPEN') posts,(SELECT COUNT(DISTINCT user_id) FROM forum_posts WHERE status='OPEN') authors,(SELECT COUNT(*) FROM forum_comments WHERE status='OPEN') comments,(SELECT COUNT(*) FROM forum_actions WHERE kind='LIKE') likes,(SELECT COUNT(*) FROM forum_reports WHERE status='PENDING') pending_reports"));
    return d;
  }
}
