package com.zjut.westlakesword;

import org.springframework.boot.CommandLineRunner;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;

/** 增量升级保留原有数据；每个字段检查后再添加，支持重复启动。 */
@Component
@Order(-10)
public class Upgrade implements CommandLineRunner {

  private final Store store;

  public Upgrade(Store store) {
    this.store = store;
  }

  void column(String table, String name, String type) {
    if (
      store.count(
        "SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name=? AND column_name=?",
        table,
        name
      ) == 0
    ) {
      store.db.execute(
        "ALTER TABLE " + table + " ADD COLUMN " + name + " " + type
      );
    }
  }

  public void run(String... args) {
    column("polls", "release_mode", "VARCHAR(10) NOT NULL DEFAULT 'AUTO'");
    column("polls", "heading", "VARCHAR(120) NOT NULL DEFAULT ''");
    column("events", "cover", "MEDIUMTEXT");
    column("events", "poster", "MEDIUMTEXT");
    column("events", "posters", "LONGTEXT");
    column("events", "cover_title", "VARCHAR(120) NOT NULL DEFAULT ''");
    column("events", "meeting_type", "VARCHAR(30) NOT NULL DEFAULT ''");
    column("events", "features", "TEXT");
    // 会场级场馆绑定；为空表示会议未设置会场位置。
    column("events", "venue_id", "BIGINT NULL");
    column("requests", "poll_title", "VARCHAR(120) NOT NULL DEFAULT ''");
    // 议程绑定馆内房间/展位图元；为空表示议程未绑定具体位置。
    column("talks", "map_shape_id", "BIGINT NULL");
    column("questions", "talk_id", "BIGINT NULL");
    column("questions", "featured", "BOOLEAN NOT NULL DEFAULT FALSE");
    column("questions", "closed", "BOOLEAN NOT NULL DEFAULT FALSE");
    if (
      store.count(
        "SELECT COUNT(*) FROM information_schema.table_constraints WHERE constraint_schema=DATABASE() AND table_name='questions' AND constraint_name='fk_questions_talk'"
      ) == 0
    ) {
      // 早期版本允许移除已有提问的议程，保留这些提问为全会提问。
      store.db.update(
        "UPDATE questions q LEFT JOIN talks t ON t.id=q.talk_id SET q.talk_id=NULL WHERE q.talk_id IS NOT NULL AND t.id IS NULL"
      );
      store.db.execute(
        "ALTER TABLE questions ADD CONSTRAINT fk_questions_talk FOREIGN KEY(talk_id) REFERENCES talks(id)"
      );
    }
    // 建筑定位点取高德已标注 POI，而非从手描轮廓推断重心；旧数据默认 0 表示尚未选点。
    column("map_buildings", "poi_lng", "DECIMAL(10,6) NOT NULL DEFAULT 0");
    column("map_buildings", "poi_lat", "DECIMAL(10,6) NOT NULL DEFAULT 0");
    column("map_buildings", "poi_name", "VARCHAR(120) NOT NULL DEFAULT ''");
    column("posts", "anonymous", "BOOLEAN NOT NULL DEFAULT FALSE");
    column("posts", "font", "VARCHAR(20) NOT NULL DEFAULT 'sans'");
    column("posts", "reply_to_id", "BIGINT NULL");
    if (
      store.count(
        "SELECT COUNT(*) FROM information_schema.table_constraints WHERE constraint_schema=DATABASE() AND table_name='posts' AND constraint_name='fk_posts_reply'"
      ) == 0
    ) store.db.execute(
      "ALTER TABLE posts ADD CONSTRAINT fk_posts_reply FOREIGN KEY(reply_to_id) REFERENCES posts(id) ON DELETE SET NULL"
    );
    column("users", "status", "VARCHAR(20) NOT NULL DEFAULT 'APPROVED'");
    column("users", "reason", "VARCHAR(200) NOT NULL DEFAULT ''");
    column("profiles", "real_name", "VARCHAR(40) NOT NULL DEFAULT ''");
    column("profiles", "gender", "VARCHAR(10) NOT NULL DEFAULT '未设置'");
    column("profiles", "email", "VARCHAR(120) NOT NULL DEFAULT ''");
    column("profiles", "avatar", "MEDIUMTEXT");
    column("talks", "live_url", "VARCHAR(500) NOT NULL DEFAULT ''");
    column("talks", "replay_url", "VARCHAR(500) NOT NULL DEFAULT ''");
    column("talks", "live_on", "BOOLEAN NOT NULL DEFAULT FALSE");
    column("talks", "had_live", "BOOLEAN NOT NULL DEFAULT FALSE");
    column("logs", "ref_type", "VARCHAR(30) NULL");
    column("logs", "ref_id", "BIGINT NULL");
    // 通知的跳转目标由独立字段承载，禁止从正文正则反解主键。
    column("notes", "ref_type", "VARCHAR(30) NULL");
    column("notes", "ref_id", "BIGINT NULL");
    // 历史展商会议日志（旧格式 detail 形如「对象#id · 标题」）回填会议关联。
    store.db.update(
      "UPDATE logs SET ref_type='meeting', ref_id=CAST(SUBSTRING_INDEX(SUBSTRING_INDEX(detail,' ·',1),'#',-1) AS UNSIGNED) WHERE ref_type IS NULL AND action IN ('展商会议提交审核','撤销会议审核','驳回展商会议','审核发布展商会议')"
    );
    column("live_messages", "live_session_id", "BIGINT NULL");
    if (
      store.count(
        "SELECT COUNT(*) FROM information_schema.table_constraints WHERE constraint_schema=DATABASE() AND table_name='live_messages' AND constraint_name='fk_live_message_session'"
      ) == 0
    ) store.db.execute(
      """
      ALTER TABLE live_messages
      ADD KEY live_message_session(live_session_id,id),
      ADD CONSTRAINT fk_live_message_session FOREIGN KEY(live_session_id) REFERENCES live_sessions(id) ON DELETE CASCADE
      """
    );
    // Older versions only recorded the start of the active publication handshake.
    store.db.update(
      """
      INSERT INTO live_sessions(talk_id,started_at)
      SELECT t.id,p.requested_at FROM talks t JOIN live_publications p ON p.talk_id=t.id
      LEFT JOIN live_sessions r ON r.talk_id=t.id AND r.ended_at IS NULL
      WHERE t.live_on AND r.id IS NULL
      """
    );
    column("files", "data", "LONGBLOB");
    column("request_files", "data", "LONGBLOB");
    column("requests", "news", "TEXT");
    column("requests", "result", "TEXT");
    column("requests", "exhibit", "TEXT");
    column("requests", "image", "MEDIUMTEXT");
    if (
      store.count(
        "SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='posts' AND column_name='image' AND data_type='mediumtext'"
      ) == 0
    ) store.db.execute("ALTER TABLE posts MODIFY image MEDIUMTEXT");
  }
}