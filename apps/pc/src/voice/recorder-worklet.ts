// 在 AudioWorkletGlobalScope 中运行；registerProcessor 与 sampleRate 是该作用域的全局量。
declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(
  name: string,
  processorCtor: new () => AudioWorkletProcessor,
): void;

class VoiceRecorder extends AudioWorkletProcessor {
  private frame = new Int16Array(1600);
  private used = 0;
  private samples = 0;
  private phase = 0;
  private sum = 0;
  private count = 0;
  private recording = true;

  constructor() {
    super();
    this.port.onmessage = ({ data }) => {
      if (data === "finish") this.finish();
    };
  }

  flush() {
    if (!this.used) return;
    const pcm = this.frame.slice(0, this.used).buffer;
    this.port.postMessage(pcm, [pcm]);
    this.used = 0;
  }

  finish() {
    if (!this.recording) return;
    this.recording = false;
    this.flush();
    this.port.postMessage("finished");
  }

  process(inputs: Float32Array[][]) {
    if (!this.recording) return false;
    const input = inputs[0]?.[0];
    if (!input) return true;
    // Convert the device's sample rate to mono 16 kHz PCM in 100 ms frames.
    for (const sample of input) {
      this.sum += sample;
      this.count++;
      this.phase += 16000;
      if (this.phase < sampleRate) continue;
      const average = Math.max(-1, Math.min(1, this.sum / this.count));
      this.frame[this.used++] = average < 0 ? average * 32768 : average * 32767;
      this.phase -= sampleRate;
      this.sum = 0;
      this.count = 0;
      if (this.used === this.frame.length) this.flush();
      if (++this.samples === 30 * 16000) {
        this.finish();
        return false;
      }
    }
    return true;
  }
}

registerProcessor("voice-recorder", VoiceRecorder);