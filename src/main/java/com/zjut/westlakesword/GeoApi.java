package com.zjut.westlakesword;

import jakarta.annotation.PostConstruct;
import jakarta.servlet.http.HttpSession;
import java.net.URI;
import java.net.http.*;
import java.time.Duration;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

/**
 * 高德地图接入：JS API 运行时配置下发，以及地址/坐标查询的后端代理。
 * Web 服务 key 只留在后端，绝不出现在任何响应体。
 */
@RestController
@RequestMapping("/api/geo")
public class GeoApi {

  private final Auth auth;
  private final String webKey;
  private final String jsKey;
  private final String securityCode;
  private final JsonMapper json = JsonMapper.builder().build();
  private final HttpClient http = HttpClient.newBuilder()
    .connectTimeout(Duration.ofSeconds(5))
    .followRedirects(HttpClient.Redirect.NEVER)
    .build();
  // 静态查询结果按查询串缓存，容量有界避免长期运行后无限增长。
  private final Map<String, Cache> cache = Collections.synchronizedMap(
    new LinkedHashMap<>(256, 0.75f, true) {
      @Override
      protected boolean removeEldestEntry(Map.Entry<String, Cache> eldest) {
        return size() > 2000;
      }
    }
  );

  record Cache(long at, Map<String, Object> body) {}

  public GeoApi(
    Auth auth,
    @Value("${app.geo.web-key:}") String webKey,
    @Value("${app.geo.js-key:}") String jsKey,
    @Value("${app.geo.js-security-code:}") String securityCode
  ) {
    this.auth = auth;
    this.webKey = webKey.strip();
    this.jsKey = jsKey.strip();
    this.securityCode = securityCode.strip();
  }

  // 地图是会场级的核心功能，缺前端 key 属部署配置错误，必须在启动期暴露而不是运行期报错。
  @PostConstruct
  void requireKeys() {
    if (jsKey.isEmpty()) throw new IllegalStateException(
      "缺少 app.geo.js-key（环境变量 GEO_JS_KEY）"
    );
    if (securityCode.isEmpty()) throw new IllegalStateException(
      "缺少 app.geo.js-security-code（环境变量 GEO_SECURITY_CODE）"
    );
  }

  @GetMapping("/config")
  public Map<String, Object> config(HttpSession s) {
    auth.active(s);
    return Map.<String, Object>of(
      "jsKey",
      jsKey,
      "securityCode",
      securityCode,
      "version",
      "2.0"
    );
  }

  /** 输入提示：按关键词联想地点，不缓存（联想结果随时段与城市变化）。 */
  @GetMapping("/tips")
  public Map<String, Object> tips(
    @RequestParam String keywords,
    @RequestParam(required = false, defaultValue = "") String city,
    HttpSession s
  ) {
    auth.active(s);
    String kw = keywords == null ? "" : keywords.trim();
    Api.check(kw.length() >= 2 && kw.length() <= 60, "请至少输入2个字再搜索");
    var body = fetch(
      "https://restapi.amap.com/v3/assistant/inputtips",
      "keywords=" + enc(kw) + "&city=" + enc(city == null ? "" : city.trim())
    );
    Object raw = body.get("tips");
    var tips = new ArrayList<Map<String, Object>>();
    if (raw instanceof List<?> list) for (Object o : list) {
      if (!(o instanceof Map<?, ?> m)) continue;
      Object location = m.get("location");
      if (!(location instanceof String loc) || loc.isBlank()) continue;
      String[] pair = loc.split(",");
      if (pair.length != 2) continue;
      var tip = new LinkedHashMap<String, Object>();
      tip.put("id", Objects.toString(m.get("id"), ""));
      tip.put("name", Objects.toString(m.get("name"), ""));
      tip.put("district", Objects.toString(m.get("district"), ""));
      tip.put("address", Objects.toString(m.get("address"), ""));
      tip.put("lng", pair[0]);
      tip.put("lat", pair[1]);
      tips.add(tip);
    }
    return Map.<String, Object>of("ok", true, "data", tips);
  }

  /** 地址 → 经纬度；同一地址与城市组合缓存 24 小时。 */
  @GetMapping("/geocode")
  public Map<String, Object> geocode(
    @RequestParam String address,
    @RequestParam(required = false, defaultValue = "") String city,
    HttpSession s
  ) {
    auth.active(s);
    String addr = address == null ? "" : address.trim();
    String c = city == null ? "" : city.trim();
    Api.check(addr.length() >= 2 && addr.length() <= 200, "请填写完整地址");
    String key = "geo:" + addr + "|" + c;
    var cached = cached(key);
    if (cached != null) return cached;
    var body = fetch(
      "https://restapi.amap.com/v3/geocode/geo",
      "address=" + enc(addr) + "&city=" + enc(c)
    );
    Object raw = body.get("geocodes");
    if (!(raw instanceof List<?> list) || list.isEmpty()) throw unavailable(
      "未找到该地址，请在地图上直接选点"
    );
    Object first = list.get(0);
    if (!(first instanceof Map<?, ?> m)) throw unavailable("未找到该地址");
    String location = Objects.toString(m.get("location"), "");
    String[] pair = location.split(",");
    if (pair.length != 2) throw unavailable("地址解析结果无效");
    var out = new LinkedHashMap<String, Object>();
    out.put("lng", pair[0]);
    out.put("lat", pair[1]);
    out.put("formatted", Objects.toString(m.get("formatted_address"), addr));
    out.put("city", Objects.toString(m.get("city"), c));
    var resp = Map.<String, Object>of("ok", true, "data", out);
    cache.put(key, new Cache(System.currentTimeMillis(), resp));
    return resp;
  }

  /** 经纬度 → 结构化地址；按保留 6 位小数的坐标缓存 24 小时。 */
  @GetMapping("/regeo")
  public Map<String, Object> regeo(
    @RequestParam double lng,
    @RequestParam double lat,
    HttpSession s
  ) {
    auth.active(s);
    Api.check(
      lng >= 73 && lng <= 136 && lat >= 3 && lat <= 54,
      "坐标超出可用范围"
    );
    String key = String.format(Locale.ROOT, "regeo:%.6f,%.6f", lng, lat);
    var cached = cached(key);
    if (cached != null) return cached;
    var body = fetch(
      "https://restapi.amap.com/v3/geocode/regeo",
      String.format(Locale.ROOT, "location=%.6f,%.6f", lng, lat)
    );
    Object raw = body.get("regeocode");
    if (!(raw instanceof Map<?, ?> rg)) throw unavailable("地址解析结果无效");
    Object comp = rg.get("addressComponent");
    var out = new LinkedHashMap<String, Object>();
    out.put("formatted", Objects.toString(rg.get("formatted_address"), ""));
    if (comp instanceof Map<?, ?> c) {
      out.put("province", Objects.toString(c.get("province"), ""));
      out.put("city", Objects.toString(c.get("city"), ""));
      out.put("district", Objects.toString(c.get("district"), ""));
      out.put(
        "address",
        Objects.toString(c.get("township"), "") +
          Objects.toString(c.get("streetNumber"), "")
      );
    }
    var resp = Map.<String, Object>of("ok", true, "data", out);
    cache.put(key, new Cache(System.currentTimeMillis(), resp));
    return resp;
  }

  private Map<String, Object> cached(String key) {
    var hit = cache.get(key);
    if (hit == null) return null;
    if (System.currentTimeMillis() - hit.at() > 24 * 3600 * 1000L) {
      cache.remove(key);
      return null;
    }
    return hit.body();
  }

  // 代理调用统一超时与失败翻译：不吞错误、不返回空数据冒充成功。
  @SuppressWarnings("unchecked")
  private Map<String, Object> fetch(String endpoint, String query) {
    if (webKey.isEmpty()) throw unavailable(
      "高德 Web 服务 key 未配置，请在地图上直接选点"
    );
    try {
      var request = HttpRequest.newBuilder(
        URI.create(endpoint + "?" + query + "&key=" + enc(webKey))
      )
        .timeout(Duration.ofSeconds(5))
        .header("Accept", "application/json")
        .GET()
        .build();
      var response = http.send(
        request,
        HttpResponse.BodyHandlers.ofString()
      );
      if (response.statusCode() != 200) throw unavailable("高德服务不可用");
      Object parsed = json.readValue(response.body(), Map.class);
      if (!(parsed instanceof Map<?, ?> m)) throw unavailable("高德服务响应异常");
      if (!"1".equals(Objects.toString(m.get("status"), ""))) throw unavailable(
        "高德服务返回错误：" + Objects.toString(m.get("info"), "未知原因")
      );
      return (Map<String, Object>) m;
    } catch (ResponseStatusException e) {
      throw e;
    } catch (Exception e) {
      throw unavailable("高德服务不可用");
    }
  }

  private static ResponseStatusException unavailable(String message) {
    return new ResponseStatusException(HttpStatus.BAD_GATEWAY, message);
  }

  private static String enc(String value) {
    return java.net.URLEncoder.encode(value, java.nio.charset.StandardCharsets.UTF_8);
  }
}
