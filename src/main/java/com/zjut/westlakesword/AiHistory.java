package com.zjut.westlakesword;

import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;

@Service
public class AiHistory {

  private final Store store;
  private final JsonMapper json = JsonMapper.builder().build();

  public AiHistory(Store store) {
    this.store = store;
  }

  record Item(
    String question,
    Long eventId,
    AiApi.Reply reply,
    Set<Long> restricted
  ) {}

  void check(long user, UUID id) {
    store.one(
      "SELECT id FROM ai_conversations WHERE user_id=? AND id=?",
      user,
      id.toString()
    );
  }

  List<Item> read(long user, UUID id) {
    check(user, id);
    var rows = store.db.queryForList(
      """
      SELECT m.* FROM ai_messages m JOIN ai_conversations c ON c.id=m.conversation_id
      WHERE c.user_id=? AND c.id=? ORDER BY m.id DESC LIMIT 50
      """,
      user,
      id.toString()
    );
    List<Item> items = new ArrayList<>();
    var allowed = new HashSet<>(
      store.db.queryForList(
        """
        SELECT e.id FROM events e JOIN joins j ON j.event_id=e.id
        WHERE j.user_id=? AND j.status='APPROVED' AND e.status='OPEN'
        """,
        Long.class,
        user
      )
    );
    for (var row : rows) {
      Long event = (Long) row.get("event_id");
      Set<Long> restricted = Set.copyOf(
        Arrays.asList(
          json.readValue((String) row.get("restricted_events"), Long[].class)
        )
      );
      if (
        (event != null && !allowed.contains(event)) ||
        !allowed.containsAll(restricted)
      ) continue;
      items.add(
        new Item(
          (String) row.get("question"),
          event,
          json.readValue((String) row.get("response"), AiApi.Reply.class),
          restricted
        )
      );
    }
    Collections.reverse(items);
    return items;
  }

  @Transactional
  public void append(long user, UUID id, Item item) {
    store.one(
      "SELECT id FROM ai_conversations WHERE user_id=? AND id=? FOR UPDATE",
      user,
      id.toString()
    );
    store.db.update(
      """
      INSERT INTO ai_messages(conversation_id,event_id,question,response,restricted_events)
      VALUES (?,?,?,?,?)
      """,
      id.toString(),
      item.eventId(),
      item.question(),
      json.writeValueAsString(item.reply()),
      json.writeValueAsString(item.restricted())
    );
    store.db.update(
      "UPDATE ai_conversations SET updated_at=NOW(3) WHERE id=?",
      id.toString()
    );
  }
}
