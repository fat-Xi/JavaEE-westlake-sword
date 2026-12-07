package com.zjut.westlakesword;

import jakarta.servlet.http.HttpSession;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/talks/{id}/live")
public class LiveMessages {

  private static final String MESSAGES = """
  SELECT m.id, m.body, m.created_at AS created,
    COALESCE(NULLIF(p.nick, ''), u.name) AS nick, u.role='EXHIBITOR' AS organizer
  FROM live_messages m JOIN users u ON u.id=m.user_id
  LEFT JOIN profiles p ON p.user_id=m.user_id
  WHERE m.talk_id=?
  """;

  private final Store store;
  private final Auth auth;

  public LiveMessages(Store store, Auth auth) {
    this.store = store;
    this.auth = auth;
  }

  record Message(Long sessionId, String body) {}

  @GetMapping("/messages")
  public List<Map<String, Object>> list(
    @PathVariable long id,
    @RequestParam(required = false) Long sessionId,
    @RequestParam(required = false) Long after,
    HttpSession session
  ) {
    var talk = store.one("SELECT event_id FROM talks WHERE id=?", id);
    authorize(talk, session, false);
    String current =
      MESSAGES +
      """
       AND m.live_session_id=(
         SELECT r.id FROM live_sessions r JOIN talks t ON t.id=r.talk_id
         JOIN events e ON e.id=t.event_id
         WHERE r.talk_id=? AND r.ended_at IS NULL AND (r.id=? OR ? IS NULL)
           AND t.live_on AND e.status='OPEN' AND t.starts<=NOW() AND t.ends>NOW()
       )
      """;
    if (after != null) {
      Api.check(after >= 0, "弹幕位置无效");
      return store.db.queryForList(
        current + " AND m.id>? ORDER BY m.id LIMIT 100",
        id,
        id,
        sessionId,
        sessionId,
        after
      );
    }
    var recent = new ArrayList<>(
      store.db.queryForList(
        current + " ORDER BY m.id DESC LIMIT 30",
        id,
        id,
        sessionId,
        sessionId
      )
    );
    Collections.reverse(recent);
    return recent;
  }

  @GetMapping("/records")
  public List<Map<String, Object>> records(
    @PathVariable long id,
    @RequestParam(required = false) Long before,
    HttpSession session
  ) {
    authorizeReview(id, session);
    var rows = new ArrayList<>(
      store.db.queryForList(
        """
        SELECT r.id,r.started_at,r.ended_at,r.end_estimated,
          TIMESTAMPDIFF(SECOND,r.started_at,r.ended_at) duration_seconds,
          (SELECT COUNT(*) FROM live_messages m WHERE m.live_session_id=r.id) message_count
        FROM live_sessions r
        WHERE r.talk_id=? AND r.ended_at IS NOT NULL AND r.id<?
        ORDER BY r.id DESC LIMIT 20
        """,
        id,
        before == null ? Long.MAX_VALUE : before
      )
    );
    if (rows.size() < 20 && (before == null || before > 0)) {
      long legacyCount = store.count(
        "SELECT COUNT(*) FROM live_messages WHERE talk_id=? AND live_session_id IS NULL",
        id
      );
      if (legacyCount > 0) rows.add(
        Map.of("id", 0L, "message_count", legacyCount)
      );
    }
    return rows;
  }

  @GetMapping("/records/{recordId}/messages")
  public List<Map<String, Object>> recordMessages(
    @PathVariable long id,
    @PathVariable long recordId,
    @RequestParam(defaultValue = "0") long after,
    HttpSession session
  ) {
    authorizeReview(id, session);
    Api.check(after >= 0, "弹幕位置无效");
    if (recordId != 0) {
      store.one(
        "SELECT id FROM live_sessions WHERE id=? AND talk_id=? AND ended_at IS NOT NULL",
        recordId,
        id
      );
      return store.db.queryForList(
        MESSAGES + " AND m.live_session_id=? AND m.id>? ORDER BY m.id LIMIT 50",
        id,
        recordId,
        after
      );
    }
    return store.db.queryForList(
      MESSAGES +
        " AND m.live_session_id IS NULL AND m.id>? ORDER BY m.id LIMIT 50",
      id,
      after
    );
  }

  private void authorizeReview(long id, HttpSession session) {
    var talk = store.one("SELECT event_id FROM talks WHERE id=?", id);
    if (!"ADMIN".equals(auth.role(session))) {
      auth.liveOrganizer(session, Store.num(talk, "event_id"));
    }
  }

  @PostMapping("/messages")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  @Transactional
  public void send(
    @PathVariable long id,
    @RequestBody Message message,
    HttpSession session
  ) {
    String body = Store.word(message.body(), 120, "弹幕");
    // Lock the room so a later cursor cannot overtake an uncommitted message.
    var talk = store.one(
      """
      SELECT t.event_id,r.id AS live_session_id,
        CASE WHEN t.live_on AND e.status='OPEN' AND t.starts<=NOW() AND t.ends>NOW()
          THEN 1 ELSE 0 END AS active
      FROM talks t JOIN events e ON e.id=t.event_id
      LEFT JOIN live_sessions r ON r.talk_id=t.id AND r.ended_at IS NULL
      WHERE t.id=? FOR UPDATE OF t
      """,
      id
    );
    authorize(talk, session, true);
    Api.check(Store.num(talk, "active") == 1, "直播开始后才能发送弹幕");
    if (
      !(talk.get("live_session_id") instanceof Number current) ||
      message.sessionId() == null ||
      current.longValue() != message.sessionId()
    ) throw new ResponseStatusException(
      HttpStatus.CONFLICT,
      "直播场次已变更，请刷新后发送"
    );
    long sender = auth.id(session);
    if (
      store.count(
        """
        SELECT COUNT(*) FROM live_messages
        WHERE talk_id=? AND user_id=? AND live_session_id=?
          AND created_at>NOW(3) - INTERVAL 2 SECOND
        """,
        id,
        sender,
        message.sessionId()
      ) > 0
    ) throw new ResponseStatusException(
      HttpStatus.TOO_MANY_REQUESTS,
      "发送太快，请稍后再试"
    );
    store.db.update(
      "INSERT INTO live_messages(talk_id,user_id,live_session_id,body) VALUES(?,?,?,?)",
      id,
      sender,
      message.sessionId(),
      body
    );
  }

  private void authorize(
    Map<String, Object> talk,
    HttpSession session,
    boolean sending
  ) {
    long event = Store.num(talk, "event_id");
    switch (auth.role(session)) {
      case "ADMIN" -> {
        if (sending) Auth.denied("管理员仅可查看直播互动");
      }
      case "EXHIBITOR" -> auth.liveOrganizer(session, event);
      default -> auth.approved(session, event);
    }
  }
}
