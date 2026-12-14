package com.zjut.westlakesword;

import jakarta.servlet.http.HttpSession;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.HashSet;
import java.util.Optional;
import java.util.Set;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

@RestController
@RequestMapping("/api/talks")
public class SrsLive {

  private static final String APP = "live";
  private static final int MAX_SEGMENT_BYTES = 8 * 1024 * 1024;
  private final Store store;
  private final Auth auth;
  private final URI httpOrigin;
  private final URI apiOrigin;
  private final JsonMapper json = JsonMapper.builder().build();
  private final HttpClient client = HttpClient.newBuilder()
    .connectTimeout(Duration.ofSeconds(2))
    .followRedirects(HttpClient.Redirect.NEVER)
    .build();

  public SrsLive(
    Store store,
    Auth auth,
    @Value("${app.live.srs-http-url}") URI httpOrigin,
    @Value("${app.live.srs-api-url}") URI apiOrigin
  ) {
    this.store = store;
    this.auth = auth;
    this.httpOrigin = httpOrigin;
    this.apiOrigin = apiOrigin;
  }

  record Publication(String answer, String resource) {}

  static String streamName(long talkId) {
    return "talk-" + talkId;
  }

  static String playlist(long talkId) {
    return "/api/talks/" + talkId + "/live/index.m3u8";
  }

  Publication publish(long id, String offer) {
    var request = HttpRequest.newBuilder(
      apiOrigin.resolve(
        "/rtc/v1/whip/?app=" + APP + "&stream=" + streamName(id)
      )
    )
      .timeout(Duration.ofSeconds(5))
      .header("Content-Type", "application/sdp")
      .POST(HttpRequest.BodyPublishers.ofString(offer))
      .build();
    try {
      var response = client.send(
        request,
        HttpResponse.BodyHandlers.ofInputStream()
      );
      try (var body = response.body()) {
        if (response.statusCode() != 201) {
          throw new ResponseStatusException(
            HttpStatus.BAD_GATEWAY,
            "直播服务未接受推流连接"
          );
        }
        var location = URI.create(
          response.headers().firstValue("location").orElse("")
        );
        String path = location.getRawPath();
        if (
          !Set.of("/rtc/v1/whip", "/rtc/v1/whip/").contains(path) ||
          location.getRawQuery() == null
        ) {
          throw new ResponseStatusException(
            HttpStatus.BAD_GATEWAY,
            "直播服务返回了无效会话"
          );
        }
        String resource = path + "?" + location.getRawQuery();
        String answer = new String(
          body.readNBytes(65537),
          StandardCharsets.UTF_8
        );
        if (
          resource.length() > 500 ||
          !answer.startsWith("v=0") ||
          answer.length() > 65536
        ) {
          close(resource);
          throw new ResponseStatusException(
            HttpStatus.BAD_GATEWAY,
            "直播服务返回了无效信令"
          );
        }
        return new Publication(answer, resource);
      }
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new ResponseStatusException(
        HttpStatus.SERVICE_UNAVAILABLE,
        "推流连接已中止"
      );
    } catch (IOException | IllegalArgumentException e) {
      throw new ResponseStatusException(
        HttpStatus.SERVICE_UNAVAILABLE,
        "直播服务暂不可用"
      );
    }
  }

  void close(String resource) {
    if (resource == null) return;
    try {
      client.send(
        HttpRequest.newBuilder(apiOrigin.resolve(resource))
          .timeout(Duration.ofSeconds(3))
          .DELETE()
          .build(),
        HttpResponse.BodyHandlers.discarding()
      );
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
    } catch (IOException ignored) {
      // 观看权限仍会关闭，残留连接由 SRS 超时释放。
    }
  }

  Optional<Set<String>> activeStreams() {
    try {
      byte[] body = fetch(
        apiOrigin.resolve("/api/v1/streams/?count=1000"),
        512 * 1024
      );
      var document = json.readTree(body);
      if (
        document.path("code").asInt(-1) != 0 ||
        !document.path("streams").isArray()
      ) {
        return Optional.empty();
      }
      Set<String> names = new HashSet<>();
      for (var stream : document.path("streams")) {
        if (
          APP.equals(stream.path("app").asString()) &&
          stream.path("publish").path("active").asBoolean()
        ) {
          names.add(stream.path("name").asString());
        }
      }
      return Optional.of(names);
    } catch (ResponseStatusException | tools.jackson.core.JacksonException e) {
      return Optional.empty();
    }
  }

  boolean ready(long talkId) {
    String stream = streamName(talkId);
    try {
      byte[] body = fetch(
        httpOrigin.resolve("/" + APP + "/" + stream + ".m3u8"),
        64 * 1024
      );
      return (
        validManifest(stream, body) &&
        new String(body, StandardCharsets.UTF_8)
          .lines()
          .filter(line -> isSegment(stream, line.strip()))
          .limit(3)
          .count() == 3
      );
    } catch (ResponseStatusException e) {
      return false;
    }
  }

  @GetMapping("/{id}/live/{file}")
  public ResponseEntity<byte[]> asset(
    @PathVariable long id,
    @PathVariable String file,
    HttpSession session
  ) {
    boolean manifest = "index.m3u8".equals(file);
    String stream = streamName(id);
    if (!manifest && !isSegment(stream, file)) {
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "直播资源不存在");
    }
    var talk = store.one(
      """
      SELECT t.event_id,t.live_url,
        CASE WHEN e.status='OPEN' AND t.live_on AND t.starts<=NOW() AND t.ends>NOW()
          THEN 1 ELSE 0 END AS playable
      FROM talks t JOIN events e ON e.id=t.event_id WHERE t.id=?
      """,
      id
    );
    String role = auth.role(session);
    if ("EXHIBITOR".equals(role)) {
      auth.liveOrganizer(session, Store.num(talk, "event_id"));
    } else if (!"ADMIN".equals(role)) {
      auth.approved(session, Store.num(talk, "event_id"));
    }
    if (
      !playlist(id).equals(talk.get("live_url")) ||
      Store.num(talk, "playable") == 0
    ) {
      throw new ResponseStatusException(
        HttpStatus.FORBIDDEN,
        "当前议程未开放直播"
      );
    }
    String upstream = manifest ? stream + ".m3u8" : file;
    byte[] body = fetch(
      httpOrigin.resolve("/" + APP + "/" + upstream),
      manifest ? 64 * 1024 : MAX_SEGMENT_BYTES
    );
    if (manifest && !validManifest(stream, body)) {
      throw new ResponseStatusException(
        HttpStatus.BAD_GATEWAY,
        "直播源返回了无效的播放列表"
      );
    }
    return ResponseEntity.ok()
      .cacheControl(CacheControl.noStore())
      .contentType(
        MediaType.parseMediaType(
          manifest ? "application/vnd.apple.mpegurl" : "video/mp2t"
        )
      )
      .body(body);
  }

  private static boolean isSegment(String stream, String file) {
    return file.matches(stream + "-[0-9]+\\.ts");
  }

  static boolean validManifest(String stream, byte[] body) {
    String content = new String(body, StandardCharsets.UTF_8);
    if (
      !content.startsWith("#EXTM3U\n") && !content.startsWith("#EXTM3U\r\n")
    ) {
      return false;
    }
    return content
      .lines()
      .map(String::strip)
      .allMatch(
        line ->
          line.isEmpty() ||
          (line.startsWith("#")
            ? !line.contains("URI=")
            : isSegment(stream, line))
      );
  }

  private byte[] fetch(URI url, int maxBytes) {
    var request = HttpRequest.newBuilder(url)
      .timeout(Duration.ofSeconds(3))
      .GET()
      .build();
    try {
      var response = client.send(
        request,
        HttpResponse.BodyHandlers.ofInputStream()
      );
      try (var body = response.body()) {
        if (response.statusCode() == 404) {
          throw new ResponseStatusException(
            HttpStatus.NOT_FOUND,
            "直播信号尚未就绪"
          );
        }
        if (response.statusCode() != 200) {
          throw new ResponseStatusException(
            HttpStatus.BAD_GATEWAY,
            "直播服务响应异常"
          );
        }
        byte[] data = body.readNBytes(maxBytes + 1);
        if (data.length > maxBytes) {
          throw new ResponseStatusException(
            HttpStatus.BAD_GATEWAY,
            "直播服务响应过大"
          );
        }
        return data;
      }
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new ResponseStatusException(
        HttpStatus.SERVICE_UNAVAILABLE,
        "直播请求已中止"
      );
    } catch (IOException e) {
      throw new ResponseStatusException(
        HttpStatus.SERVICE_UNAVAILABLE,
        "直播服务暂不可用"
      );
    }
  }
}
