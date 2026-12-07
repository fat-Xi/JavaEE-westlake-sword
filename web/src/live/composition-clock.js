self.onmessage = ({ data: frameRate }) => {
  setInterval(() => self.postMessage(null), 1000 / frameRate);
};
