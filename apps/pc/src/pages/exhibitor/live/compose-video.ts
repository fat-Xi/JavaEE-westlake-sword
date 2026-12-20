/** 推流画质预设：分辨率、帧率与码率上限。 */
export interface VideoQuality {
  label: string;
  width: number;
  height: number;
  frameRate: number;
  maxBitrate: number;
}

/** 摄像头小窗布局：角落位置与大小。 */
export interface CameraLayout {
  corner: "top-left" | "top-right" | "bottom-left" | "bottom-right";
  large: boolean;
}

export interface Composition {
  stream: MediaStream;
  ready: Promise<void>;
  stop: () => void;
}

function videoSource(stream: MediaStream) {
  const element = document.createElement("video");
  element.muted = true;
  element.playsInline = true;
  const track = stream.getVideoTracks()[0];
  if (!track) throw new Error("暂未获取到直播画面，请重新选择画面来源。");
  element.srcObject = new MediaStream([track]);
  return { element, track };
}

/** 按帧驱动重绘需要 canvas 捕获流的 requestFrame 能力，Safari 等实现可能缺失。 */
function hasRequestFrame(track: MediaStreamTrack): track is CanvasCaptureMediaStreamTrack {
  return "requestFrame" in track;
}

/** 将屏幕共享与摄像头画面合成为单路视频流，供 WebRTC 推流使用。 */
export function composeVideo(
  screenStream: MediaStream,
  cameraStream: MediaStream,
  quality: VideoQuality,
  layout: () => CameraLayout,
): Composition {
  const { width, height, frameRate } = quality;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const painting = canvas.getContext("2d", { alpha: false });
  if (!painting || !canvas.captureStream) {
    throw new Error("当前浏览器暂不支持组合画面，请用桌面版 Chrome 或 Edge。");
  }
  const ctx = painting;
  const screen = videoSource(screenStream);
  const camera = videoSource(cameraStream);
  let stream = canvas.captureStream(0);
  const first = stream.getVideoTracks()[0];
  if (!first) throw new Error("无法创建组合画面视频流，请用桌面版 Chrome 或 Edge。");
  let output = first;
  if (!hasRequestFrame(output)) {
    output.stop();
    stream = canvas.captureStream(frameRate);
    const track = stream.getVideoTracks()[0];
    if (!track) throw new Error("无法创建组合画面视频流，请用桌面版 Chrome 或 Edge。");
    output = track;
  }
  const outputTrack = output;
  let clock: Worker | undefined;
  let stopped = false;

  function draw() {
    const shared = screen.element;
    if (shared.readyState < 2) return;
    ctx.fillStyle = "#10192b";
    ctx.fillRect(0, 0, width, height);
    const fit = Math.min(width / shared.videoWidth, height / shared.videoHeight);
    const screenWidth = shared.videoWidth * fit;
    const screenHeight = shared.videoHeight * fit;
    ctx.drawImage(shared, (width - screenWidth) / 2, (height - screenHeight) / 2, screenWidth, screenHeight);

    const webcam = camera.element;
    if (camera.track.readyState === "live" && webcam.readyState >= 2) {
      const { corner, large } = layout();
      const insetWidth = Math.round(width * (large ? 0.43 : 0.24));
      const insetHeight = Math.round((insetWidth * 9) / 16);
      const gap = Math.round(height * 0.023);
      const x = corner.endsWith("left") ? gap : width - insetWidth - gap;
      const y = corner.startsWith("top") ? gap : height - insetHeight - gap;
      const cover = Math.max(insetWidth / webcam.videoWidth, insetHeight / webcam.videoHeight);
      const sw = insetWidth / cover;
      const sh = insetHeight / cover;
      ctx.save();
      ctx.beginPath();
      if (typeof ctx.roundRect === "function") ctx.roundRect(x, y, insetWidth, insetHeight, gap / 2);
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
    if (hasRequestFrame(outputTrack)) outputTrack.requestFrame();
  }

  const ready = Promise.all([screen.element.play(), camera.element.play()]).then(() => {
    if (stopped) return;
    draw();
    // 帧调度放在 Worker 中，避免与页面动画帧互相抢占。
    clock = new Worker(new URL("./composition-clock.ts", import.meta.url), { type: "module" });
    clock.onmessage = draw;
    clock.postMessage(frameRate);
  });

  return {
    stream,
    ready,
    stop() {
      stopped = true;
      clock?.terminate();
      outputTrack.stop();
      for (const { element } of [screen, camera]) {
        element.pause();
        element.srcObject = null;
      }
    },
  };
}