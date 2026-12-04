package com.zjut.westlakesword;

import jakarta.servlet.http.HttpSession;
import java.time.LocalDateTime;
import java.util.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.json.JsonMapper;

/** 已审核问卷统一提交；整个事务校验通过才保存，允许选填题不作答。 */
@RestController
@RequestMapping("/api")
public class SurveyApi {

  private final Store store;
  private final Auth auth;
  private final JsonMapper json = JsonMapper.builder().build();

  public SurveyApi(Store store, Auth auth) {
    this.store = store;
    this.auth = auth;
  }

  static int number(Object v) {
    try {
      return Integer.parseInt(String.valueOf(v));
    } catch (Exception e) {
      return -1;
    }
  }

  @SuppressWarnings("unchecked")
  static List<Map<String, Object>> questions(Object value) {
    Api.check(
      value instanceof List<?> &&
        ((List<?>) value).size() >= 1 &&
        ((List<?>) value).size() <= 30,
      "请设计1至30个问题"
    );
    for (Object q : (List<?>) value)
      Api.check(q instanceof Map<?, ?>, "问题格式错误");
    return (List<Map<String, Object>>) value;
  }

  static void validateQuestions(Object value) {
    for (var q : questions(value)) {
      Store.word(Objects.toString(q.get("title"), ""), 120, "问题标题");
      Api.check(Set.of("SINGLE", "MULTI").contains(q.get("type")), "题型错误");
      Api.check(q.get("required") instanceof Boolean, "请设置是否必填");
      Object opts = q.get("options");
      Api.check(
        opts instanceof List<?> &&
          ((List<?>) opts).size() >= 2 &&
          ((List<?>) opts).size() <= 26,
        "每题设置2至26个选项"
      );
      var list = (List<?>) opts;
      for (Object o : list) Store.word(Objects.toString(o, ""), 120, "选项");
      Api.check(new HashSet<>(list).size() == list.size(), "选项不能重复");
      int min = number(q.get("min")),
        max = number(q.get("max"));
      Api.check(
        min >= 1 && max >= min && max <= list.size(),
        "选择数量范围不正确"
      );
      Api.check(
        !"SINGLE".equals(q.get("type")) || (min == 1 && max == 1),
        "单选题只能选择一项"
      );
    }
  }

  private Map<String, Object> owned(long meeting, long survey, HttpSession s) {
    Api.check("EXHIBITOR".equals(auth.role(s)), "仅展商可发布问卷");
    auth.need(s, "request");
    return store.one(
      "SELECT v.* FROM surveys v JOIN exhibit_meetings m ON m.event_id=v.event_id WHERE v.id=? AND m.id=? AND m.user_id=? AND m.status='APPROVED' FOR UPDATE",
      survey,
      meeting,
      auth.id(s)
    );
  }

  @PostMapping("/exhibitor/meetings/{meeting}/surveys/{id}/release")
  @Transactional
  public void release(
    @PathVariable long meeting,
    @PathVariable long id,
    HttpSession s
  ) {
    var v = owned(meeting, id, s);
    store.one(
      "SELECT id FROM events WHERE id=? AND status='OPEN' AND starts<=NOW() AND ends>NOW() FOR UPDATE",
      v.get("event_id")
    );
    var now = LocalDateTime.now();
    Api.check(
      "MANUAL".equals(v.get("release_mode")) &&
        !Boolean.TRUE.equals(v.get("enabled")),
      "问卷已开放或不是手动发布"
    );
    Api.check(
      !now.isBefore((LocalDateTime) v.get("starts")) &&
        now.isBefore((LocalDateTime) v.get("ends")),
      "不在问卷开放时间内"
    );
    store.db.update("UPDATE surveys SET enabled=TRUE,starts=? WHERE id=?", now, id);
    store.log(auth.id(s), "展商开放已审核问卷", id);
  }

  @GetMapping("/events/{event}/surveys")
  public List<Map<String, Object>> list(
    @PathVariable long event,
    HttpSession s
  ) {
    auth.approved(s, event);
    var rows = store.db.queryForList(
      "SELECT * FROM surveys WHERE event_id=? AND (enabled=TRUE OR release_mode='AUTO') ORDER BY id",
      event
    );
    for (var v : rows) {
      var qs = questions(
        json.readValue(String.valueOf(v.get("questions")), List.class)
      );
      var submissions = store.db.queryForList(
        "SELECT user_id,answers FROM survey_answers WHERE survey_id=?",
        v.get("id")
      );
      v.put(
        "submitted",
        submissions
          .stream()
          .anyMatch(x -> Store.num(x, "user_id") == auth.id(s))
      );
      v.put("people", submissions.size());
      for (int i = 0; i < qs.size(); i++) {
        var q = qs.get(i);
        var totals = new ArrayList<Integer>();
        for (Object o : (List<?>) q.get("options")) totals.add(0);
        List<?> mine = List.of();
        for (var r : submissions) {
          var a = json.readValue(String.valueOf(r.get("answers")), List.class);
          var picks = (List<?>) a.get(i);
          if (Store.num(r, "user_id") == auth.id(s)) mine = picks;
          for (Object n : picks) {
            int k = number(n);
            totals.set(k, totals.get(k) + 1);
          }
        }
        q.put("totals", totals);
        q.put("choice", mine);
      }
      v.put("questions", qs);
    }
    return rows;
  }

  record Answer(List<List<Integer>> answers) {}

  @PostMapping("/surveys/{id}/vote")
  @Transactional
  public void vote(
    @PathVariable long id,
    @RequestBody Answer input,
    HttpSession s
  ) {
    var v = store.one("SELECT * FROM surveys WHERE id=? FOR UPDATE", id);
    long event = Store.num(v, "event_id");
    auth.approved(s, event);
    store.one(
      "SELECT id FROM events WHERE id=? AND status='OPEN' AND starts<=NOW() AND ends>NOW()",
      event
    );
    var now = LocalDateTime.now();
    Api.check(
      Boolean.TRUE.equals(v.get("enabled")) &&
        !now.isBefore((LocalDateTime) v.get("starts")) &&
        now.isBefore((LocalDateTime) v.get("ends")),
      "问卷未开放或已结束"
    );
    Api.check(
      store.count(
        "SELECT COUNT(*) FROM survey_answers WHERE survey_id=? AND user_id=?",
        id,
        auth.id(s)
      ) == 0,
      "你已提交本问卷"
    );
    var qs = questions(
      json.readValue(String.valueOf(v.get("questions")), List.class)
    );
    Api.check(
      input.answers() != null && input.answers().size() == qs.size(),
      "提交的问题数量不匹配"
    );
    for (int i = 0; i < qs.size(); i++) {
      var q = qs.get(i);
      var picks = input.answers().get(i);
      Api.check(
        picks != null && new HashSet<>(picks).size() == picks.size(),
        "答案不能重复"
      );
      if (picks.isEmpty()) {
        Api.check(
          !Boolean.TRUE.equals(q.get("required")),
          "第" + (i + 1) + "题为必填题"
        );
        continue;
      }
      Api.check(
        picks.size() >= number(q.get("min")) &&
          picks.size() <= number(q.get("max")),
        "第" + (i + 1) + "题选择数量不符合要求"
      );
      for (Integer n : picks)
        Api.check(
          n != null && n >= 0 && n < ((List<?>) q.get("options")).size(),
          "选项不属于该问题"
        );
    }
    store.db.update(
      "INSERT INTO survey_answers(survey_id,user_id,answers) VALUES(?,?,?)",
      id,
      auth.id(s),
      json.writeValueAsString(input.answers())
    );
    store.log(auth.id(s), "提交会议问卷", id);
  }
}
