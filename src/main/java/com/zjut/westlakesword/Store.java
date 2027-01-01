package com.zjut.westlakesword;

import java.util.*;
import org.springframework.http.HttpStatus;

import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

/** 简单数据库工具：用户输入始终通过 SQL 参数传递。 */
@Component
public class Store {

  public final MybatisDb db;

  public Store(MybatisDb db) {
    this.db = db;
  }

  public Map<String, Object> one(String sql, Object... args) {
    var rows = db.queryForList(sql, args);
    if (rows.isEmpty()) throw new ResponseStatusException(
      HttpStatus.NOT_FOUND,
      "记录不存在"
    );
    return rows.get(0);
  }

  public long count(String sql, Object... args) {
    return db.queryForObject(sql, Long.class, args);
  }

  public static long num(Map<String, Object> row, String key) {
    return ((Number) row.get(key)).longValue();
  }

  public static String word(String value, int max, String label) {
    Api.check(
      value != null && !value.isBlank() && value.length() <= max,
      label + "不能为空且最多" + max + "字"
    );
    return value.trim();
  }

  public static String url(String value) {
    if (value == null || value.isBlank()) return "";
    Api.check(value.length() <= 500, "链接太长");
    var uri = java.net.URI.create(value);
    Api.check(
      Set.of("http", "https").contains(
        uri.getScheme() == null ? "" : uri.getScheme()
      ) &&
        uri.getHost() != null,
      "链接仅支持http或https"
    );
    return value;
  }

  /** 只接受有限大小的 PNG/JPEG 位图内容；历史 URL 由调用方单独保留。 */
  public static String image(String value) {
    if (value == null || value.isBlank()) return "";
    Api.check(
      value.length() <= 8000000 &&
        (value.startsWith("data:image/png;base64,") ||
          value.startsWith("data:image/jpeg;base64,")),
      "请从本地选择 PNG/JPEG 图片"
    );
    try {
      byte[] bytes = Base64.getDecoder().decode(
        value.substring(value.indexOf(',') + 1)
      );
      imageBytes(bytes);
    } catch (java.io.IOException | IllegalArgumentException e) {
      Api.check(false, "图片内容无效");
    }
    return value;
  }

  /** 校验原始 PNG/JPEG 字节：可解码且宽高均在 64~1600 之间，返回 MIME。 */
  public static String imageBytes(byte[] bytes) throws java.io.IOException {
    var input = javax.imageio.ImageIO.createImageInputStream(
      new java.io.ByteArrayInputStream(bytes)
    );
    try (input) {
      var readers = javax.imageio.ImageIO.getImageReaders(input);
      Api.check(readers.hasNext(), "图片格式无法识别");
      var reader = readers.next();
      try {
        reader.setInput(input);
        Api.check(
          reader.getWidth(0) <= 1600 && reader.getHeight(0) <= 1600,
          "图片尺寸过大"
        );
        Api.check(
          reader.getWidth(0) >= 64 && reader.getHeight(0) >= 64,
          "图片尺寸过小，请选择不小于 64×64 的图片"
        );
        Api.check(reader.read(0) != null, "图片内容无效");
        String format = reader.getFormatName().toLowerCase();
        Api.check(
          format.contains("png") || format.contains("jpeg") || format.contains("jpg"),
          "请选择 PNG/JPEG 图片"
        );
        return format.contains("png") ? "image/png" : "image/jpeg";
      } finally {
        reader.dispose();
      }
    }
  }

  public void log(long user, String action, Object detail) {
    db.update(
      "INSERT INTO logs(user_id,action,detail) VALUES(?,?,?)",
      user,
      action,
      describe(action, String.valueOf(detail))
    );
  }

  /** 记录一条关联业务对象的操作日志；refType 标识对象类型，refId 标识对象主键。 */
  public void log(long user, String action, String refType, long refId) {
    db.update(
      "INSERT INTO logs(user_id,action,detail,ref_type,ref_id) VALUES(?,?,?,?,?)",
      user,
      action,
      "",
      refType,
      refId
    );
  }

  // 保留原始编号，并为后续日志补充可读业务对象；不记录凭据或正文。
  private String describe(String action, String detail) {
    String table = null,
      column = "title";
    if (action.contains("问卷")) table = "surveys";
    else if (action.contains("投票")) table = "polls";
    else if (action.contains("会议") && action.contains("展商")) {
      table = "exhibit_meetings";
      column = "JSON_UNQUOTE(JSON_EXTRACT(payload,'$.title'))";
    } else if (action.contains("议程") && !action.contains("签到")) table =
      "talks";
    else if (action.contains("活动")) table = "events";
    if (table != null && detail.matches("[0-9]+")) {
      var names = db.queryForList(
        "SELECT " + column + " label FROM " + table + " WHERE id=?",
        Long.parseLong(detail)
      );
      if (!names.isEmpty()) detail =
        "对象#" + detail + " · " + names.get(0).get("label");
    }
    if (action.contains("核销") && detail.matches("[0-9]+:[0-9]+")) {
      String[] ids = detail.split(":");
      var rows = db.queryForList(
        "SELECT t.title,u.name FROM attendance a JOIN talks t ON t.id=a.talk_id JOIN users u ON u.id=? WHERE a.id=?",
        Long.parseLong(ids[1]),
        Long.parseLong(ids[0])
      );
      if (!rows.isEmpty()) detail =
        "签到场次#" +
        ids[0] +
        " · 议程：" +
        rows.get(0).get("title") +
        " · 参会者：" +
        rows.get(0).get("name");
    }
    return detail.length() > 500 ? detail.substring(0, 500) : detail;
  }

  public void note(long user, String body) {
    note(user, body, null, null);
  }

  public void note(long user, String body, String refType, Long refId) {
    // 保留有效通知，长评论/提问避免超过数据库字段长度导致审核回滚。
    if (body.codePointCount(0, body.length()) > 500) body =
      body.substring(0, body.offsetByCodePoints(0, 499)) + "…";
    db.update(
      "INSERT INTO notes(user_id,body,ref_type,ref_id) VALUES(?,?,?,?)",
      user,
      body,
      refType,
      refId
    );
  }
}