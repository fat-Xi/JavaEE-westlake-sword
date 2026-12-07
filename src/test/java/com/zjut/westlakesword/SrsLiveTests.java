package com.zjut.westlakesword;

import static org.junit.jupiter.api.Assertions.*;

import com.sun.net.httpserver.HttpServer;
import jakarta.servlet.http.HttpSession;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.web.server.ResponseStatusException;

class SrsLiveTests {

  private static final String MANIFEST = """
  #EXTM3U
  #EXT-X-TARGETDURATION:2
  #EXTINF:2.0,
  talk-7-0.ts
  """;
  private final AtomicInteger mediaRequests = new AtomicInteger();
  private HttpServer server;
  private SrsLive live;
  private boolean playable = true;
  private boolean approved = true;
  private String role = "USER";
  private String manifest = MANIFEST;

  @BeforeEach
  void start() throws IOException {
    server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext("/api/v1/streams/", exchange -> {
      byte[] body = """
      {"code":0,"streams":[
        {"name":"talk-7","app":"live","publish":{"active":true}},
        {"name":"talk-8","app":"live","publish":{"active":false}},
        {"name":"talk-9","app":"other","publish":{"active":true}}
      ]}
      """.getBytes(StandardCharsets.UTF_8);
      try (exchange) {
        exchange.sendResponseHeaders(200, body.length);
        exchange.getResponseBody().write(body);
      }
    });
    server.createContext("/live/", exchange -> {
      mediaRequests.incrementAndGet();
      byte[] body = switch (exchange.getRequestURI().getPath()) {
        case "/live/talk-7.m3u8" -> manifest.getBytes(StandardCharsets.UTF_8);
        case "/live/talk-7-0.ts" -> new byte[] { 1, 2, 3 };
        default -> null;
      };
      try (exchange) {
        if (body == null) {
          exchange.sendResponseHeaders(404, -1);
        } else {
          exchange.sendResponseHeaders(200, body.length);
          exchange.getResponseBody().write(body);
        }
      }
    });
    server.start();
    URI origin = URI.create(
      "http://127.0.0.1:" + server.getAddress().getPort()
    );
    Store store = new Store(null) {
      @Override
      public Map<String, Object> one(String sql, Object... args) {
        return Map.of(
          "event_id",
          9L,
          "live_url",
          SrsLive.playlist(7),
          "playable",
          playable ? 1 : 0
        );
      }
    };
    Auth auth = new Auth(store) {
      @Override
      public void approved(HttpSession session, long eventId) {
        assertEquals(9L, eventId);
        if (!approved) Auth.denied("未通过报名");
      }

      @Override
      public String role(HttpSession session) {
        return role;
      }
    };
    live = new SrsLive(store, auth, origin, origin);
  }

  @AfterEach
  void stop() {
    server.stop(0);
  }

  @Test
  void servesOnlyTheTalkPlaylistAndItsSegments() {
    var session = new MockHttpSession();
    var playlist = live.asset(7, "index.m3u8", session);
    assertEquals(
      "application/vnd.apple.mpegurl",
      playlist.getHeaders().getContentType().toString()
    );
    assertEquals("no-store", playlist.getHeaders().getCacheControl());
    assertEquals(
      MANIFEST,
      new String(playlist.getBody(), StandardCharsets.UTF_8)
    );
    var segment = live.asset(7, "talk-7-0.ts", session);
    assertEquals(
      "video/mp2t",
      segment.getHeaders().getContentType().toString()
    );
    assertArrayEquals(new byte[] { 1, 2, 3 }, segment.getBody());
    assertEquals(
      HttpStatus.NOT_FOUND,
      assertThrows(ResponseStatusException.class, () ->
        live.asset(7, "talk-8-0.ts", session)
      ).getStatusCode()
    );
    assertEquals(2, mediaRequests.get());
  }

  @Test
  void checksEligibilityAndTheLiveSwitchForEveryAsset() {
    var session = new MockHttpSession();
    approved = false;
    assertEquals(
      HttpStatus.FORBIDDEN,
      assertThrows(ResponseStatusException.class, () ->
        live.asset(7, "index.m3u8", session)
      ).getStatusCode()
    );
    approved = true;
    playable = false;
    assertEquals(
      HttpStatus.FORBIDDEN,
      assertThrows(ResponseStatusException.class, () ->
        live.asset(7, "talk-7-0.ts", session)
      ).getStatusCode()
    );
    assertEquals(0, mediaRequests.get());
  }

  @Test
  void adminCanReviewAnOpenStreamWithoutAttendeeRegistration() {
    approved = false;
    role = "ADMIN";
    assertEquals(
      HttpStatus.OK,
      live.asset(7, "index.m3u8", new MockHttpSession()).getStatusCode()
    );
    assertEquals(
      java.util.Set.of("talk-7"),
      live.activeStreams().orElseThrow()
    );
  }

  @Test
  void waitsForEnoughSegmentsBeforeOfferingPlayback() {
    assertFalse(live.ready(7));
    manifest += "#EXTINF:2.0,\ntalk-7-1.ts\n#EXTINF:2.0,\ntalk-7-2.ts\n";
    assertTrue(live.ready(7));
  }

  @Test
  void rejectsPlaylistsThatReferenceResourcesOutsideTheTalk() {
    assertTrue(
      SrsLive.validManifest("talk-7", MANIFEST.getBytes(StandardCharsets.UTF_8))
    );
    for (String line : new String[] {
      "https://example.test/talk-7-0.ts",
      "../talk-7-0.ts",
      "talk-8-0.ts",
      "#EXT-X-KEY:METHOD=AES-128,URI=\"https://example.test/key\"",
    }) {
      assertFalse(
        SrsLive.validManifest(
          "talk-7",
          ("#EXTM3U\n" + line).getBytes(StandardCharsets.UTF_8)
        )
      );
    }
  }
}
