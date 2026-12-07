/// <reference types="vite/client" />

declare module "*.vue" {
  import type { DefineComponent } from "vue";
  const component: DefineComponent;
  export default component;
}

declare module "qrcode" {
  const QRCode: {
    toCanvas(canvas: HTMLCanvasElement, text: string, opts?: Record<string, unknown>): Promise<void>;
  };
  export default QRCode;
}