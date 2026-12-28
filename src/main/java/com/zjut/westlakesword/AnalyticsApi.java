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
        "SELECT DATE_FORMAT(MIN(started),'%Y-%m-%d') day,COUNT(*) visits,COUNT(DISTINCT user_id) visitors,ROUND(AVG(active_seconds)) average FROM analytics_visits GROUP BY DATE(started) ORDER BY DATE(started)"
      )
    );
    d.put("forum",store.one("SELECT (SELECT COUNT(*) FROM forum_posts WHERE status='OPEN') posts,(SELECT COUNT(DISTINCT user_id) FROM forum_posts WHERE status='OPEN') authors,(SELECT COUNT(*) FROM forum_comments WHERE status='OPEN') comments,(SELECT COUNT(*) FROM forum_actions WHERE kind='LIKE') likes,(SELECT COUNT(*) FROM forum_reports WHERE status='PENDING') pending_reports"));
    return d;
  }

  @GetMapping("/admin/operations")
  public Map<String,Object> operations(@RequestParam(defaultValue="30") String period,HttpSession session) {
    auth.admin(session);
    LocalDate today=LocalDate.now();
    LocalDate from=switch(period) {
      case "7" -> today.minusDays(6);
      case "30" -> today.minusDays(29);
      case "6m" -> today.minusMonths(6).plusDays(1);
      case "12m" -> today.minusMonths(12).plusDays(1);
      case "all" -> LocalDate.of(1970,1,1);
      default -> throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.BAD_REQUEST);
    };
    LocalDate end=today.plusDays(1);
    String bucket=Set.of("6m","12m","all").contains(period)?"%Y-%m":"%Y-%m-%d";
    return Map.of(
      "traffic",store.db.queryForList("SELECT DATE_FORMAT(day,?) day,SUM(views) views FROM site_views WHERE day>=? AND day<? GROUP BY 1 ORDER BY 1",bucket,from,end),
      "joins",store.one("SELECT COUNT(*) total,COALESCE(SUM(status='APPROVED'),0) approved,COALESCE(SUM(status='PENDING'),0) pending,COALESCE(SUM(status='REJECTED'),0) rejected FROM joins WHERE created>=? AND created<?",from,end),
      "attendance",store.one("SELECT COUNT(*) marks,COUNT(DISTINCT user_id) people FROM marks WHERE checked>=? AND checked<?",from,end),
      "submissions",store.count("SELECT COUNT(*) FROM survey_answers WHERE created>=? AND created<?",from,end),
      "topics",store.db.queryForList("""
        SELECT t.id,t.name,
          (SELECT COUNT(*) FROM forum_posts p WHERE p.topic_id=t.id AND p.status='OPEN' AND p.created>=? AND p.created<?) posts,
          (SELECT COUNT(*) FROM forum_comments c JOIN forum_posts p ON p.id=c.post_id WHERE p.topic_id=t.id AND p.status='OPEN' AND c.status='OPEN' AND c.created>=? AND c.created<?) comments,
          (SELECT COUNT(*) FROM forum_actions a JOIN forum_posts p ON p.id=a.post_id WHERE p.topic_id=t.id AND p.status='OPEN' AND a.kind='LIKE' AND a.created>=? AND a.created<?) likes
        FROM forum_topics t ORDER BY t.id
        """,from,end,from,end,from,end),
      "forum",store.one("""
        SELECT
          (SELECT COUNT(DISTINCT user_id) FROM forum_posts
            WHERE status='OPEN' AND created>=? AND created<?) authors,
          (SELECT COUNT(*) FROM forum_actions a JOIN forum_posts p ON p.id=a.post_id
            WHERE p.status='OPEN' AND a.kind='SAVE' AND a.created>=? AND a.created<?) saves
        """,from,end,from,end),
      "pendingReports",store.count("SELECT COUNT(*) FROM forum_reports WHERE status='PENDING'")
    );
  }
}
