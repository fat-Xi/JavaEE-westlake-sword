package com.zjut.westlakesword;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;

@SpringBootTest
@Transactional
class MybatisTests {
  @Autowired MybatisDb db;
  @Test void bindingAndTypes() {
    var row=db.queryForList("SELECT ? value, '?' literal, CAST(NULL AS CHAR) `empty`, ? bytes, NOW() date", "x' OR 1=1 --",new byte[]{1,2,3}).get(0);
    assertEquals("x' OR 1=1 --",row.get("value"));
    assertEquals("?",row.get("literal"));
    assertTrue(row.containsKey("empty"));assertNull(row.get("empty"));
    assertArrayEquals(new byte[]{1,2,3},(byte[])row.get("bytes"));
    assertInstanceOf(java.time.LocalDateTime.class,row.get("date"));
    assertNull(db.queryForObject("SELECT NULL",String.class));
  }
  @Test void generatedIdAndLockRead() {
    long before=db.queryForObject("SELECT COUNT(*) FROM forum_topics",Long.class);
    db.update("INSERT INTO forum_topics(name,active) VALUES(?,TRUE)","mybatis rollback test");
    long id=db.queryForObject("SELECT LAST_INSERT_ID()",Long.class);
    assertTrue(id>0);
    assertEquals("mybatis rollback test",db.queryForObject("SELECT name FROM forum_topics WHERE id=? FOR UPDATE",String.class,id));
    db.update("UPDATE forum_topics SET name=? WHERE id=?","changed",id);
    assertEquals("changed",db.queryForObject("SELECT name FROM forum_topics WHERE id=?",String.class,id));
    assertEquals(before+1,db.queryForObject("SELECT COUNT(*) FROM forum_topics",Long.class));
  }
}
