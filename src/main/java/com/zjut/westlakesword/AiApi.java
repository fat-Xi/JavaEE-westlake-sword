package com.zjut.westlakesword;

import jakarta.servlet.http.HttpSession;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api")
public class AiApi {

  record Ask(String question) {}

  record Turn(String question, String answer) {}

  record PlatformAsk(
    String question,
    Long eventId,
    List<Turn> history,
    UUID conversationId
  ) {
    PlatformAsk(String question, Long eventId, List<Turn> history) {
      this(question, eventId, history, null);
    }

    PlatformAsk(String question, Long eventId) {
      this(question, eventId, List.of());
    }
  }

  record Reply(
    String mode,
    String answer,
    List<AiKnowledge.Source> sources,
    String notice,
    String model,
    String replyId,
    List<String> suggestions
  ) {
    Reply(
      String mode,
      String answer,
      List<AiKnowledge.Source> sources,
      String notice,
      String model
    ) {
      this(mode, answer, sources, notice, model, null, List.of());
    }
  }

  private record VoiceReply(
    long userId,
    Long eventId,
    Set<Long> additionalEventIds,
    String answer,
    Instant expiresAt
  ) {}

  private static final String VOICE_REPLIES =
    AiApi.class.getName() + ".voiceReplies";

  private final AiHistory history;
  private final Store store;
  private final Auth auth;
  private final AiKnowledge knowledge;
  private final AiModelClient client;
  private final AiParticipant participant;
  private final Set<Long> inFlight = ConcurrentHashMap.newKeySet();
  private final Semaphore slots = new Semaphore(4);
  private static final Logger LOG = LoggerFactory.getLogger(AiApi.class);

  public AiApi(
    Store store,
    Auth auth,
    AiKnowledge knowledge,
    AiModelClient client,
    AiParticipant participant
  ) {
    this(store, auth, knowledge, client, participant, null);
  }

  @org.springframework.beans.factory.annotation.Autowired
  public AiApi(
    Store store,
    Auth auth,
    AiKnowledge knowledge,
    AiModelClient client,
    AiParticipant participant,
    AiHistory history
  ) {
    this.history = history;
    this.store = store;
    this.auth = auth;
    this.knowledge = knowledge;
    this.client = client;
    this.participant = participant;
  }

  @GetMapping("/ai/events")
  public List<Map<String, Object>> events(HttpSession s) {
    auth.member(s);
    return store.db.queryForList(
      "SELECT e.id,e.title,e.place,e.starts,e.ends FROM events e JOIN joins j ON j.event_id=e.id WHERE j.user_id=? AND j.status='APPROVED' AND e.status='OPEN' ORDER BY e.starts DESC,e.id",
      auth.id(s)
    );
  }

  @GetMapping("/ai/status")
  public Map<String, Object> status(HttpSession s) {
    auth.member(s);
    return Map.of("configured", client.configured(), "model", client.model());
  }

  private void eligible(long id, HttpSession s) {
    auth.approved(s, id);
    store.one("SELECT id FROM events WHERE id=? AND status='OPEN'", id);
  }

  private static Reply refused() {
    return new Reply(
      "refused",
      "我可以协助解答参会服务问题。现有平台信息不足以回答这个具体问题，请补充会议名称或操作中遇到的提示；与参会无关的内容不在服务范围内。",
      List.of(),
      "",
      ""
    );
  }

  private static Reply fallback(
    List<AiKnowledge.Source> sources,
    boolean configured
  ) {
    StringBuilder text = new StringBuilder("检索到以下会议资料：");
    for (var source : sources)
      text
        .append("\n\n")
        .append(source.title())
        .append("\n")
        .append(source.excerpt());
    return new Reply(
      "faq",
      text.toString(),
      sources,
      configured
        ? "智能服务暂时不可用，已切换为资料检索结果。"
        : "智能问答暂不可用，以下为平台资料检索结果。",
      ""
    );
  }

  @PostMapping("/events/{id}/ai")
  public Reply ask(@PathVariable long id, @RequestBody Ask ask, HttpSession s) {
    return respond(id, ask.question(), s);
  }

  @PostMapping("/ai/ask")
  public Reply platformAsk(@RequestBody PlatformAsk ask, HttpSession s) {
    String question = Store.word(ask.question(), 500, "问题");
    return respond(ask.eventId(), question, ask.conversationId(), s, true);
  }

  record Title(String title) {}

  @GetMapping("/ai/conversations")
  public List<Map<String, Object>> conversations(HttpSession s) {
    auth.member(s);
    return store.db.queryForList(
      "SELECT id,title FROM ai_conversations WHERE user_id=? ORDER BY updated_at DESC,id DESC",
      auth.id(s)
    );
  }

  @PostMapping("/ai/conversations")
  public Map<String, String> create(@RequestBody Title input, HttpSession s) {
    auth.member(s);
    String id = UUID.randomUUID().toString();
    String title = AiIntent.redact(Store.word(input.title(), 100, "标题"));
    store.db.update(
      "INSERT INTO ai_conversations(id,user_id,title) VALUES (?,?,?)",
      id,
      auth.id(s),
      title
    );
    return Map.of("id", id, "title", title);
  }

  @PutMapping("/ai/conversations/{id}")
  public void rename(
    @PathVariable UUID id,
    @RequestBody Title input,
    HttpSession s
  ) {
    auth.member(s);
    history.check(auth.id(s), id);
    store.db.update(
      "UPDATE ai_conversations SET title=? WHERE user_id=? AND id=?",
      Store.word(input.title(), 100, "标题"),
      auth.id(s),
      id.toString()
    );
  }

  @PostMapping("/ai/conversations/delete")
  public int deleteSelected(@RequestBody Set<UUID> ids, HttpSession session) {
    auth.member(session);
    Api.check(!ids.isEmpty() && !ids.contains(null), "请选择需要删除的会话");
    var parameters = new ArrayList<Object>();
    parameters.add(auth.id(session));
    ids.forEach(id -> parameters.add(id.toString()));
    String placeholders = String.join(",", Collections.nCopies(ids.size(), "?"));
    return store.db.update(
      "DELETE FROM ai_conversations WHERE user_id=? AND id IN (" + placeholders + ")",
      parameters.toArray()
    );
  }

  @DeleteMapping("/ai/conversations/{id}")
  public void delete(@PathVariable UUID id, HttpSession s) {
    auth.member(s);
    store.db.update(
      "DELETE FROM ai_conversations WHERE user_id=? AND id=?",
      auth.id(s),
      id.toString()
    );
  }

  @GetMapping("/ai/conversations/{id}")
  public List<AiHistory.Item> messages(@PathVariable UUID id, HttpSession s) {
    auth.member(s);
    long user = auth.id(s);
    var items = history.read(user, id);
    List<AiHistory.Item> result = new ArrayList<>();
    for (int i = 0; i < items.size(); i++) {
      var item = items.get(i);
      if (i < items.size() - 10) result.add(item);
      else result.add(
        new AiHistory.Item(
          item.question(),
          item.eventId(),
          remember(item.reply(), user, item.eventId(), item.restricted(), s),
          item.restricted()
        )
      );
    }
    return result;
  }

  private void access(Long id, HttpSession s) {
    if (id == null) auth.member(s);
    else eligible(id, s);
  }

  @SuppressWarnings("unchecked")
  private Map<String, VoiceReply> voiceReplies(HttpSession session) {
    var replies = (Map<String, VoiceReply>) session.getAttribute(VOICE_REPLIES);
    if (replies == null) {
      replies = new LinkedHashMap<>();
      session.setAttribute(VOICE_REPLIES, replies);
    }
    return replies;
  }

  private Reply remember(
    Reply reply,
    long userId,
    Long eventId,
    Set<Long> additionalEventIds,
    HttpSession session
  ) {
    // Direct answers can include private records. Never register them with cloud TTS.
    if ("platform".equals(reply.mode())) return reply;
    String id = UUID.randomUUID().toString();
    synchronized (session) {
      try {
        var replies = voiceReplies(session);
        replies
          .values()
          .removeIf(value -> !value.expiresAt().isAfter(Instant.now()));
        if (replies.size() >= 10) replies.remove(
          replies.keySet().iterator().next()
        );
        replies.put(
          id,
          new VoiceReply(
            userId,
            eventId,
            additionalEventIds,
            reply.answer(),
            Instant.now().plusSeconds(900)
          )
        );
      } catch (IllegalStateException e) {
        throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "请先登录");
      }
    }
    return new Reply(
      reply.mode(),
      reply.answer(),
      reply.sources(),
      reply.notice(),
      reply.model(),
      id,
      reply.suggestions()
    );
  }

  String voiceAnswer(String id, HttpSession session) {
    VoiceReply reply;
    synchronized (session) {
      try {
        reply = voiceReplies(session).get(id);
      } catch (IllegalStateException e) {
        throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "请先登录");
      }
    }
    if (
      reply == null ||
      reply.userId() != auth.id(session) ||
      !reply.expiresAt().isAfter(Instant.now())
    ) {
      throw new ResponseStatusException(
        HttpStatus.NOT_FOUND,
        "回答已过期或不属于当前会话，请重新提问"
      );
    }
    access(reply.eventId(), session);
    for (long event : reply.additionalEventIds()) eligible(event, session);
    return reply.answer();
  }

  private Reply summary(String question, AiParticipant.Direct direct) {
    var sources = direct.sources();
    var links = sources.stream().limit(3).toList();
    if (client.configured()) {
      try {
        var answer = client.summarize(question, sources);
        if (answer.answerable()) return modelReply(answer, sources);
        return new Reply("platform", direct.answer(), links, "", "");
      } catch (AiModelClient.Unavailable e) {
        LOG.warn("AI provider unavailable ({})", e.getMessage());
      }
    }
    return new Reply(
      "faq",
      "暂时无法生成会议亮点总结。可以打开下方资料查看原文。",
      links,
      "",
      ""
    );
  }

  private Reply modelReply(
    AiModelClient.Answer answer,
    List<AiKnowledge.Source> sources
  ) {
    return new Reply(
      "model",
      answer.answer(),
      sources
        .stream()
        .filter(source -> answer.sourceIds().contains(source.id()))
        .toList(),
      "",
      client.model()
    );
  }

  // 本地生成追问，避免把查询结果传回模型。
  private List<String> followups(
    String question,
    String answer,
    boolean english
  ) {
    if (english) return List.of(
      "Show my schedule",
      "Which events can I register for?",
      "How do I check in?"
    );
    var candidates = new LinkedHashSet<String>();
    String text = question + " " + answer;
    if (text.matches("(?s).*(报名|审核|资料).*")) candidates.addAll(
      List.of(
        "报名需要哪些资料？",
        "在哪里查看报名审核进度？",
        "审核通过后怎么签到？"
      )
    );
    if (text.matches("(?s).*(签到|到场|票据).*")) candidates.addAll(
      List.of(
        "在哪里出示个人签到码？",
        "如何查看我的签到记录？",
        "重复签到会怎样？"
      )
    );
    if (text.matches("(?s).*(议程|日程|推荐|冲突).*")) candidates.addAll(
      List.of(
        "如何把议程加入个人日程？",
        "我的日程有没有时间冲突？",
        "如何查看议程时间和地点？"
      )
    );
    candidates.addAll(
      List.of(
        "在哪里查看我的报名记录？",
        "如何修改个人兴趣标签？",
        "如何查看个人日程？",
        "会议资料在哪里查看？"
      )
    );
    candidates.removeIf(q ->
      q
        .replaceAll("[？?。\\s]", "")
        .equals(question.replaceAll("[？?。\\s]", ""))
    );
    return candidates.stream().limit(3).toList();
  }

  // Resolve only within the same user's selected conference. Never trust client-supplied transcripts.
  private String previousTopic(
    long user,
    UUID conversation,
    Long event,
    String question
  ) {
    if (conversation == null) return "";
    history.check(user, conversation);
    if (
      !question.matches(
        "(?is).*(它|这个|这场|那场|刚才|上面|那.{0,12}呢|呢[？?]?$|\\b(it|that|there|its|those|them)\\b|^and\\b).*"
      )
    ) return "";
    var previous = store.db.queryForList(
      """
      SELECT m.question FROM ai_messages m JOIN ai_conversations c ON c.id=m.conversation_id
      WHERE c.user_id=? AND c.id=? AND m.event_id <=> ? ORDER BY m.id DESC LIMIT 3
      """,
      String.class,
      user,
      conversation.toString(),
      event
    );
    Collections.reverse(previous);
    return AiIntent.redact(String.join(" ", previous));
  }

  // Localize labels only. The model never sees the rows or whether the query matched.
  private String localizedList(AiIntent intent, AiParticipant.Direct result) {
    if (Set.of("zh", "en").contains(intent.language())) return result.answer();
    boolean list = switch (intent.action()) {
      case REGISTRATIONS, SCHEDULE, NOTIFICATIONS, CHECKINS, EVENTS, AVAILABLE,
        AGENDA, SPEAKERS, POLLS, MATERIALS, RECOMMEND -> true;
      default -> false;
    };
    if (!list || result.answer().contains("select an approved conference")) return result.answer();
    int start = result.answer().indexOf('\n');
    if (start < 0) return intent.empty().isBlank() ? result.answer() : intent.empty();
    return intent.heading().isBlank() ? result.answer() : intent.heading() + result.answer().substring(start);
  }

  private Reply respond(Long id, String input, HttpSession s) {
    return respond(id, input, null, s, false);
  }

  private Reply respond(
    Long id,
    String input,
    UUID conversation,
    HttpSession s,
    boolean classify
  ) {
    access(id, s);
    String question = Store.word(input, 500, "问题");
    long user = auth.id(s);
    if (!inFlight.add(user)) throw new ResponseStatusException(
      HttpStatus.TOO_MANY_REQUESTS,
      "已有问题正在处理中，请稍后再试"
    );
    boolean acquired = slots.tryAcquire();
    try {
      if (!acquired) throw new ResponseStatusException(
        HttpStatus.TOO_MANY_REQUESTS,
        "问答服务繁忙，请稍后再试"
      );
      Reply reply;
      String safe = AiIntent.redact(question);
      String topic = previousTopic(user, conversation, id, question);
      String prompt = topic.isBlank()
        ? safe
        : "Earlier questions (reference only): " +
          topic +
          "\nCurrent question: " +
          safe;
      boolean local =
        AiParticipant.privateRequest(question) ||
        AiParticipant.modelIdentity(question);
      AiIntent decision = local || !classify ? null : client.classify(prompt);
      boolean offline = decision == null;
      if (offline) decision = AiIntent.offline(safe);
      boolean en = decision.language().equals("en");
      String search = (safe + " " + decision.keywords() + " " + topic).strip();
      AiParticipant.Direct direct;
      if (
        local || (offline && decision.action() == AiIntent.Action.KNOWLEDGE)
      ) {
        direct = participant.direct(safe, user, client.model(), id);
      } else {
        String scopedQuestion = topic.isBlank() ? safe : safe + " " + topic;
        direct = participant.route(decision, scopedQuestion, user, id);
      }
      String modelQuestion = decision.language().equals("zh") ? prompt :
        prompt + "\nAnswer in the language with ISO code " + decision.language() + ".";
      var additionalEventIds =
        id == null && direct != null ? direct.eventIds() : Set.<Long>of();
      if (direct != null && direct.summarize()) {
        for (long event : additionalEventIds) eligible(event, s);
        reply = summary(modelQuestion, direct);
      } else if (direct != null) {
        reply = new Reply(
          direct.mode(),
          localizedList(decision, direct),
          direct.sources(),
          "",
          "model".equals(direct.mode()) ? client.model() : ""
        );
      } else {
        var selected =
          id == null
            ? List.<AiKnowledge.Source>of()
            : knowledge.search(id, search);
        var sources = participant.context(search, selected, id);
        if (sources.isEmpty()) reply = new Reply(
          "refused",
          "这个问题超出参会服务范围。我可以帮你查询会议、报名、个人日程、签到、资料及平台互动相关问题。",
          List.of(),
          "",
          ""
        );
        else if (!client.configured()) reply = fallback(
          sources.stream().limit(5).toList(),
          false
        );
        else {
          try {
            var answer = client.answer(modelQuestion, sources);
            reply = answer.answerable()
              ? modelReply(answer, sources)
              : refused();
          } catch (AiModelClient.Unavailable e) {
            LOG.warn("AI provider unavailable ({})", e.getMessage());
            reply = fallback(sources.stream().limit(5).toList(), true);
          }
        }
      }
      // 长请求结束前重新检查资格，报名被撤销或会议关闭后不再返回资料。
      access(id, s);
      for (long event : additionalEventIds) eligible(event, s);
      if (en && "refused".equals(reply.mode())) reply = new Reply(
        "refused",
        "I could not verify this from the available conference information. Please specify the event or session.",
        List.of(),
        "",
        ""
      );
      if (en && "faq".equals(reply.mode())) reply = new Reply(
        "faq",
        "Available reference materials" +
          reply.answer().replaceFirst("^检索到以下会议资料：", ""),
        reply.sources(),
        "AI unavailable. Showing original sources.",
        ""
      );
      var suggestions = decision.language().equals("ja")
        ? List.of("今日の予定は？", "参加登録した会議は？", "会議への登録方法は？")
        : followups(question, reply.answer(), en);
      reply = new Reply(
        reply.mode(),
        reply.answer(),
        reply.sources(),
        reply.notice(),
        reply.model(),
        null,
        suggestions
      );
      if (conversation != null) history.append(
        user,
        conversation,
        new AiHistory.Item(safe, id, reply, additionalEventIds)
      );
      return remember(reply, user, id, additionalEventIds, s);
    } finally {
      if (acquired) slots.release();
      inFlight.remove(user);
    }
  }
}
