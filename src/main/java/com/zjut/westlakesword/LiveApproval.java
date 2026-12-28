package com.zjut.westlakesword;

import jakarta.servlet.http.HttpSession;
import java.util.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.transaction.annotation.Transactional;

/** 直播申请独立于会议审核，开播接口仍需核验授权与议程时间。 */
@RestController
@RequestMapping("/api")
public class LiveApproval {
  private final Store store;
  private final Auth auth;
  public LiveApproval(Store store, Auth auth) { this.store=store; this.auth=auth; }

  @GetMapping("/exhibitor/live-applications")
  public List<Map<String,Object>> mine(HttpSession session) {
    auth.need(session,"request");
    return store.db.queryForList("""
      SELECT t.id,t.title,t.starts,t.ends,e.title AS event_title,e.id AS event_id,
        COALESCE(a.status,'NONE') AS approval_status,COALESCE(a.reason,'') AS reason
      FROM talks t JOIN events e ON e.id=t.event_id
      JOIN exhibit_meetings m ON m.event_id=e.id AND m.user_id=? AND m.status='APPROVED'
      LEFT JOIN live_approvals a ON a.talk_id=t.id
      WHERE e.status='OPEN' AND e.starts<=NOW() AND e.ends>NOW()
        AND t.starts<=NOW() AND t.ends>NOW() ORDER BY t.starts
      """,auth.id(session));
  }

  @PostMapping("/exhibitor/live-applications/{id}")
  @Transactional
  public void apply(@PathVariable long id,HttpSession session) {
    var t=store.one("SELECT t.event_id FROM talks t JOIN events e ON e.id=t.event_id WHERE t.id=? AND e.status='OPEN' AND e.starts<=NOW() AND e.ends>NOW() AND t.starts<=NOW() AND t.ends>NOW() FOR UPDATE",id);
    auth.liveOrganizer(session,Store.num(t,"event_id"));
    Api.check(store.count("SELECT COUNT(*) FROM live_approvals WHERE talk_id=? AND status IN ('PENDING','APPROVED')",id)==0,"已申请或已通过审核，请勿重复提交");
    store.db.update("INSERT INTO live_approvals(talk_id,user_id) VALUES(?,?) ON DUPLICATE KEY UPDATE user_id=VALUES(user_id),status='PENDING',reason='',requested_at=NOW(),reviewed_at=NULL",id,auth.id(session));
    store.log(auth.id(session),"提交直播申请",id);
  }

  @GetMapping("/admin/live-applications")
  public List<Map<String,Object>> list(HttpSession session) {
    auth.admin(session);
    return store.db.queryForList("SELECT a.*,t.title,t.starts,t.ends,e.title AS event_title,u.name FROM live_approvals a JOIN talks t ON t.id=a.talk_id JOIN events e ON e.id=t.event_id JOIN users u ON u.id=a.user_id ORDER BY (a.status='PENDING') DESC,a.requested_at DESC");
  }
  record Decision(boolean pass,String reason) {}
  @PostMapping("/admin/live-applications/{id}")
  @Transactional
  public void review(@PathVariable long id,@RequestBody Decision d,HttpSession session) {
    auth.admin(session);
    applyReview(id,d,auth.id(session));
  }

  void applyReview(long id,Decision d,long operator) {
    Api.check(d.pass() || (d.reason()!=null && !d.reason().isBlank()),"驳回请填写原因");
    Api.check(d.reason()==null || d.reason().length()<=500,"原因过长");
    int count=store.db.update("UPDATE live_approvals SET status=?,reason=?,reviewed_at=NOW() WHERE talk_id=? AND status='PENDING'",d.pass()?"APPROVED":"REJECTED",d.pass()?"":d.reason(),id);
    Api.check(count==1,"申请已处理或不存在");
    store.log(operator,d.pass()?"通过直播申请":"驳回直播申请",id);
  }
}
