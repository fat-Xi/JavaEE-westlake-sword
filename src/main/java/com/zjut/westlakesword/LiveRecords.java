package com.zjut.westlakesword;

import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

@Service
public class LiveRecords {

  private final Store store;
  private final SrsLive srs;
  private final TransactionTemplate transactions;

  public LiveRecords(
    Store store,
    SrsLive srs,
    TransactionTemplate transactions
  ) {
    this.store = store;
    this.srs = srs;
    this.transactions = transactions;
  }

  void begin(long talkId) {
    store.db.update("INSERT INTO live_sessions(talk_id) VALUES(?)", talkId);
  }

  // The caller holds the talk lock, which also serializes publishing and messages.
  void end(long talkId, boolean estimated) {
    store.db.update(
      """
      UPDATE live_sessions r JOIN talks t ON t.id=r.talk_id
      SET r.ended_at=GREATEST(r.started_at,LEAST(t.ends,IF(?,r.last_seen_at,NOW(3)))),
        r.end_estimated=?
      WHERE r.talk_id=? AND r.ended_at IS NULL
      """,
      estimated,
      estimated,
      talkId
    );
  }

  @Scheduled(fixedDelay = 10000, initialDelay = 10000)
  public void reconcile() {
    var running = store.db.queryForList(
      """
      SELECT r.id,r.talk_id,
        CASE WHEN e.status='OPEN' AND t.starts<=NOW() AND t.ends>NOW()
          THEN 1 ELSE 0 END AS in_progress
      FROM live_sessions r JOIN talks t ON t.id=r.talk_id
      JOIN events e ON e.id=t.event_id
      WHERE r.ended_at IS NULL
      """
    );
    if (running.isEmpty()) return;

    var active = srs.activeStreams();
    for (var record : running) {
      long talkId = Store.num(record, "talk_id");
      long recordId = Store.num(record, "id");
      boolean present = active
        .map(names -> names.contains(SrsLive.streamName(talkId)))
        .orElse(false);
      if (present && Store.num(record, "in_progress") == 1) {
        store.db.update(
          "UPDATE live_sessions SET last_seen_at=NOW(3) WHERE id=? AND ended_at IS NULL",
          recordId
        );
      } else {
        boolean signalMissing = active.isPresent() && !present;
        transactions.executeWithoutResult(status ->
          reconcileEnd(talkId, recordId, signalMissing)
        );
      }
    }
  }

  private void reconcileEnd(long talkId, long recordId, boolean signalMissing) {
    if (
      store.db
        .queryForList("SELECT id FROM talks WHERE id=? FOR UPDATE", talkId)
        .isEmpty()
    ) return;
    var rows = store.db.queryForList(
      """
      SELECT p.resource,
        CASE WHEN e.status='OPEN' AND t.starts<=NOW() AND t.ends>NOW()
          THEN 1 ELSE 0 END AS in_progress,
        CASE WHEN r.last_seen_at<=NOW(3) - INTERVAL 20 SECOND
          THEN 1 ELSE 0 END AS stale
      FROM live_sessions r JOIN talks t ON t.id=r.talk_id
      JOIN events e ON e.id=t.event_id
      LEFT JOIN live_publications p ON p.talk_id=t.id
      WHERE t.id=? AND r.id=? AND r.ended_at IS NULL
      """,
      talkId,
      recordId
    );
    if (rows.isEmpty()) return;
    var row = rows.get(0);
    boolean inProgress = Store.num(row, "in_progress") == 1;
    if (inProgress && (!signalMissing || Store.num(row, "stale") == 0)) return;
    end(talkId, inProgress);
    store.db.update("UPDATE talks SET live_on=FALSE WHERE id=?", talkId);
    store.db.update("DELETE FROM live_publications WHERE talk_id=?", talkId);
    srs.close((String) row.get("resource"));
  }
}
