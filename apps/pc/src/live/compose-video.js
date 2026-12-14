function videoSource(stream) {
  const element = document.createElement("video");
  element.muted = true;
  element.playsInline = true;
  const track = stream.getVideoTracks()[0];
  if (!track) throw new Error("暂未获取到直播画面，请重新选择画面来源。");
  element.srcObject = new MediaStream([track]);
  return { element, track };
}

export function composeVideo(screenStream, cameraStream, quality, layout) {
  const { width, height, frameRate } = quality;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx || !canvas.captureStream) {
    throw new Error("当前浏览器暂不支持组合画面，请用桌面版 Chrome 或 Edge。");
  }
  const screen = videoSource(screenStream);
  const camera = videoSource(cameraStream);
  let stream = canvas.captureStream(0);
  let output = stream.getVideoTracks()[0];
  if (!output.requestFrame) {
    output.stop();
    stream = canvas.captureStream(frameRate);
    output = stream.getVideoTracks()[0];
  }
  let clock;
  let stopped = false;

  function draw() {
    const shared = screen.element;
    if (shared.readyState < 2) return;
    ctx.fillStyle = "#10192b";
    ctx.fillRect(0, 0, width, height);
    const fit = Math.min(
      width / shared.videoWidth,
      height / shared.videoHeight,
    );
    const screenWidth = shared.videoWidth * fit;
    const screenHeight = shared.videoHeight * fit;
    ctx.drawImage(
      shared,
      (width - screenWidth) / 2,
      (height - screenHeight) / 2,
      screenWidth,
      screenHeight,
    );

    const webcam = camera.element;
    if (camera.track.readyState === "live" && webcam.readyState >= 2) {
      const { corner, large } = layout();
      const insetWidth = Math.round(width * (large ? 0.43 : 0.24));
      const insetHeight = Math.round((insetWidth * 9) / 16);
      const gap = Math.round(height * 0.023);
      const x = corner.endsWith("left") ? gap : width - insetWidth - gap;
      const y = corner.startsWith("top") ? gap : height - insetHeight - gap;
      const cover = Math.max(
        insetWidth / webcam.videoWidth,
        insetHeight / webcam.videoHeight,
      );
      const sw = insetWidth / cover;
      const sh = insetHeight / cover;
      ctx.save();
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(x, y, insetWidth, insetHeight, gap / 2);
      else ctx.rect(x, y, insetWidth, insetHeight);
      ctx.clip();
      ctx.drawImage(
        webcam,
        (webcam.videoWidth - sw) / 2,
        (webcam.videoHeight - sh) / 2,
        sw,
        sh,
        x,
        y,
        insetWidth,
        insetHeight,
      );
      ctx.restore();
      ctx.strokeStyle = "#ffffffdb";
      ctx.lineWidth = Math.max(2, height / 360);
      ctx.stroke();
    }
    output.requestFrame?.();
  }

  const ready = Promise.all([
    screen.element.play(),
    camera.element.play(),
  ]).then(() => {
    if (stopped) return;
    draw();
    // Keep frame scheduling independent of the page's animation loop.
    clock = new Worker(new URL("./composition-clock.js", import.meta.url), {
      type: "module",
    });
    clock.onmessage = draw;
    clock.postMessage(frameRate);
  });
  return {
    stream,
    ready,
    stop() {
      stopped = true;
      clock?.terminate();
      output.stop();
      for (const { element } of [screen, camera]) {
        element.pause();
        element.srcObject = null;
      }
    },
  };
}
