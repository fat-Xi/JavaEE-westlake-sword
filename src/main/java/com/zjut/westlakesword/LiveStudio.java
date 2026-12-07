package com.zjut.westlakesword;

import jakarta.servlet.http.HttpSession;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/talks/{id}/live")
public class LiveStudio {

  private static final String TALK = """
  SELECT t.id,t.event_id,t.title,t.live_url,t.replay_url,p.token,p.resource,r.id AS live_session_id,
    CASE WHEN t.live_on THEN 1 ELSE 0 END AS enabled,
    CASE WHEN p.requested_at > NOW() - INTERVAL 30 SECOND AND NOT t.live_on THEN 1 ELSE 0 END AS pending,
    CASE WHEN e.status='OPEN' AND t.starts<=NOW() AND t.ends>NOW() THEN 1 ELSE 0 END AS in_progress,
    CASE WHEN t.ends<=NOW() THEN 1 ELSE 0 END AS ended
  FROM talks t JOIN events e ON e.id=t.event_id
  LEFT JOIN live_publications p ON p.talk_id=t.id
  LEFT JOIN live_sessions r ON r.talk_id=t.id AND r.ended_at IS NULL WHERE t.id=?
  """;

  private final Store store;
  private final Auth auth;
  private final SrsLive srs;
  private final LiveRecords records;

  public LiveStudio(Store store, Auth auth, SrsLive srs, LiveRecords records) {
    this.store = store;
    this.auth = auth;
    this.srs = srs;
    this.records = records;
  }

  record Status(
    String title,
    boolean inProgress,
    boolean enabled,
    boolean publishing,
    boolean reachable,
    Long liveSessionId,
    String liveUrl,
    String replayUrl,
    boolean hasReplay
  ) {}

  record Started(String answer, String token) {}

  record Lease(String token) {}

  @GetMapping("/status")
  public Status status(@PathVariable long id, HttpSession session) {
    var talk = store.one(TALK, id);
    boolean review = "ADMIN".equals(auth.role(session));
    if (!review) auth.liveOrganizer(session, Store.num(talk, "event_id"));
    var streams = srs.activeStreams();
    boolean publishing = streams
      .orElseGet(Set::of)
      .contains(SrsLive.streamName(id));
    boolean inProgress = Store.num(talk, "in_progress") == 1;
    boolean enabled = Store.num(talk, "enabled") == 1;
    String live = Objects.toString(talk.get("live_url"), "");
    if (
      !inProgress ||
      !enabled ||
      (SrsLive.playlist(id).equals(live) && (!publishing || !srs.ready(id)))
    ) {
      live = "";
    }
    String replay = Objects.toString(talk.get("replay_url"), "");
    return new Status(
      (String) talk.get("title"),
      inProgress,
      enabled,
      publishing,
      streams.isPresent(),
      enabled &&
        inProgress &&
        talk.get("live_session_id") instanceof Number idValue
        ? idValue.longValue()
        : null,
      live,
      Store.num(talk, "ended") == 1 ? replay : "",
      !replay.isBlank()
    );
  }

  @PostMapping(value = "/publish", consumes = "application/sdp")
  @Transactional
  public Started publish(
    @PathVariable long id,
    @RequestBody String offer,
    HttpSession session
  ) {
    var talk = organizerTalk(id, session);
    checkTime(talk);
    Api.check(
      offer.length() <= 65536 && offer.startsWith("v=0"),
      "直播信令无效"
    );
    var streams = srs
      .activeStreams()
      .orElseThrow(() ->
        new ResponseStatusException(
          HttpStatus.SERVICE_UNAVAILABLE,
          "直播服务暂不可用"
        )
      );
    if (
      Store.num(talk, "pending") == 1 ||
      streams.contains(SrsLive.streamName(id))
    ) {
      throw new ResponseStatusException(
        HttpStatus.CONFLICT,
        "该议程已有直播或正在连接"
      );
    }
    srs.close((String) talk.get("resource"));
    records.end(id, true);
    var publication = srs.publish(id, offer);
    String token = UUID.randomUUID().toString();
    try {
      store.db.update(
        """
        INSERT INTO live_publications(talk_id,token,resource,requested_at) VALUES(?,?,?,NOW())
        ON DUPLICATE KEY UPDATE token=VALUES(token),resource=VALUES(resource),requested_at=NOW()
        """,
        id,
        token,
        publication.resource()
      );
      store.db.update(
        "UPDATE talks SET live_url=?,live_on=FALSE WHERE id=?",
        SrsLive.playlist(id),
        id
      );
    } catch (RuntimeException e) {
      srs.close(publication.resource());
      throw e;
    }
    return new Started(publication.answer(), token);
  }

  @PutMapping("/publish")
  @Transactional
  public void confirm(
    @PathVariable long id,
    @RequestBody Lease lease,
    HttpSession session
  ) {
    var talk = organizerTalk(id, session);
    checkTime(talk);
    if (!holdsLease(talk, lease)) {
      throw new ResponseStatusException(
        HttpStatus.CONFLICT,
        "直播连接已变更，请重新开播"
      );
    }
    if (Store.num(talk, "enabled") == 0) {
      records.begin(id);
      store.db.update(
        "UPDATE talks SET live_on=TRUE,had_live=TRUE WHERE id=?",
        id
      );
      store.log(auth.id(session), "举办方开始直播", id);
    }
  }

  @DeleteMapping("/publish")
  @Transactional
  public void stop(
    @PathVariable long id,
    @RequestBody Lease lease,
    HttpSession session
  ) {
    var talk = organizerTalk(id, session);
    if (!holdsLease(talk, lease)) return;
    records.end(id, false);
    store.db.update("UPDATE talks SET live_on=FALSE WHERE id=?", id);
    store.db.update("DELETE FROM live_publications WHERE talk_id=?", id);
    store.log(auth.id(session), "举办方结束直播", id);
    srs.close((String) talk.get("resource"));
  }

  private Map<String, Object> organizerTalk(long id, HttpSession session) {
    var talk = store.one(TALK + " FOR UPDATE OF t", id);
    auth.liveOrganizer(session, Store.num(talk, "event_id"));
    return talk;
  }

  private static boolean holdsLease(Map<String, Object> talk, Lease lease) {
    return lease.token() != null && lease.token().equals(talk.get("token"));
  }

  private static void checkTime(Map<String, Object> talk) {
    if (Store.num(talk, "in_progress") == 0) {
      throw new ResponseStatusException(
        HttpStatus.CONFLICT,
        "仅进行中的议程可以开播"
      );
    }
  }
}
