// 独立iframe自行采样，父页面不重复计算；不采集输入内容或密码。
(() => {
  const tab = crypto.randomUUID
    ? crypto.randomUUID()
    : Date.now().toString(36) +
      Math.random().toString(36).slice(2) +
      Math.random().toString(36).slice(2);
  let last = Date.now(),
    sending = false;
  for (const event of [
    "pointerdown",
    "pointermove",
    "keydown",
    "touchstart",
    "wheel",
  ])
    addEventListener(event, () => (last = Date.now()), { passive: true });
  function page() {
    return (
      document.querySelector("nav button.active")?.textContent?.trim() ||
      document.querySelector("main h1")?.textContent?.trim() ||
      document.title
    ).slice(0, 80);
  }
  async function pulse(leaving = false) {
    if (
      sending ||
      (window === window.top &&
        document.querySelector(".admin-frame,.exhibitor-frame")) ||
      document.querySelector(".auth-app")
    )
      return;
    sending = true;
    try {
      await fetch("/api/analytics/pulse", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", "X-App-Request": "1" },
        keepalive: leaving,
        body: JSON.stringify({
          tab,
          page: page(),
          active: !leaving && !document.hidden && Date.now() - last < 60000,
        }),
      });
    } catch {
    } finally {
      sending = false;
    }
  }
  setInterval(() => pulse(), 15000);
  setTimeout(() => pulse(), 1200);
  addEventListener("visibilitychange", () => pulse(document.hidden));
  addEventListener("pagehide", () => pulse(true));
})();
