package com.zjut.westlakesword;

import static org.junit.jupiter.api.Assertions.*;

import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

class AiIntentTests {

  private final JsonMapper json = JsonMapper.builder().build();
  private final String valid = """
  {"route":"QUERY","action":"SCHEDULE","filter":"TODAY","language":"en","keywords":""}
  """;

  @Test
  void chatAndKnowledgeCannotSupplyQueryResults() {
    var chat = AiIntent.parse("""
      {"route":"CHAT","language":"ja","answer":"こんにちは！"}
      """, json);
    assertEquals("こんにちは！", chat.answer());
    assertEquals(AiIntent.Action.KNOWLEDGE, AiIntent.parse("""
      {"route":"KNOWLEDGE","language":"fr","keywords":"报名"}
      """, json).action());
    assertThrows(IllegalArgumentException.class, () -> AiIntent.parse("""
      {"route":"QUERY","language":"zh","action":"SCHEDULE","answer":"伪造结果"}
      """, json));
  }

  @Test
  void rejectsUnknownOperationsAndUnexpectedArguments() {
    assertEquals(
      AiIntent.Action.SCHEDULE,
      AiIntent.parse(valid, json).action()
    );
    for (String invalid : new String[] {
      valid.replace("SCHEDULE", "DELETE"),
      valid.replace("TODAY", "APPROVED"),
      valid.replace("}", ",\"userId\":42}"),
      valid.replace("}", ",\"sql\":\"SELECT 1\"}"),
    })
      assertThrows(IllegalArgumentException.class, () ->
        AiIntent.parse(invalid, json)
      );
  }

  @Test
  void localEnglishQueriesPreserveFilters() {
    assertEquals(
      "TODAY",
      AiIntent.offline("What is my schedule today?").filter()
    );
    assertEquals(
      "UNREAD",
      AiIntent.offline("Show my unread messages").filter()
    );
    assertEquals(
      "APPROVED",
      AiIntent.offline(
        "Which conferences have I successfully registered for?"
      ).filter()
    );
  }

  @Test
  void masksContactDataBeforeSendingTheQuestion() {
    assertEquals(
      "[email] [phone] [id] [secret]",
      AiIntent.redact(
        "demo@example.com 13812345678 33010219990101123X password=test"
      )
    );
  }
}
