export {};

// 独立 Worker：按目标帧率向主线程发帧信号，避免与页面动画帧互相抢占。
declare const self: {
  onmessage: ((event: MessageEvent<number>) => void) | null;
  postMessage(message: null): void;
};

self.onmessage = ({ data }) => {
  setInterval(() => self.postMessage(null), 1000 / data);
};