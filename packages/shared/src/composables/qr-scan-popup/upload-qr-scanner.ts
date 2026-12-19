import { useFileDialog } from "@vueuse/core";
import { scan } from "qr-scanner-wechat";
import { ref } from "vue";

import {
  parseQrCodeRawText,
  type QrCodeParser,
  type UseQrScannerOptions
} from "../../utils/qr-code";

export type UseUploadQrScannerOptions<TData> = UseQrScannerOptions<TData>;

/** 图片上传扫码 Composable 的状态
 * - idle 闲置
 * - pending 等待用户选择文件，此时重复调用会被忽略 */
export type UseUploadQrScannerStatus = "idle" | "pending";

/** 图片上传扫码 */
export const useUploadQrScanner = <TData>(
  options: UseUploadQrScannerOptions<TData> = {},
  /** 二维码原始文本解析器 */
  parser: QrCodeParser<TData>
) => {
  // 初始化参数
  const { onSuccess: emitSuccess = (_) => undefined, onError: emitError = (_) => undefined } =
    options;

  /** 图片上传扫码 Composable 的状态 */
  const status = (() => {
    const statusValue = ref<UseUploadQrScannerStatus>("idle");
    return {
      /** 获取图片上传扫码 Composable 的状态 */
      get: () => statusValue.value,
      /** 设置图片上传扫码 Composable 的状态 */
      set: (newStatus: UseUploadQrScannerStatus) => (statusValue.value = newStatus)
    } as const;
  })();

  /** 尝试扫描图片文件中的二维码 */
  const scanImageFile = async (file: File) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    try {
      image.decoding = "async";
      image.src = url;
      // 等待图片加载
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = (err) => reject(new Error("图片加载失败", { cause: err }));
      });
      // 尝试扫描二维码
      const result = await scan(image);
      if (!result.text) {
        throw new Error("未识别到二维码");
      }
      // 解析原始文本（解析失败抛错，由外层统一 emitError）
      emitSuccess(parseQrCodeRawText(result.text, parser));
    } finally {
      URL.revokeObjectURL(url);
    }
  };

  /** 绑定文件选择器并返回打开函数 */
  const createFilePicker = (dialogOptions: { accept?: string; capture?: string }) => {
    const { open, onChange, onCancel, reset } = useFileDialog({
      accept: "image/*",
      multiple: false,
      ...dialogOptions
    });

    // 监听选择文件
    onChange(async (files) => {
      try {
        const file = files?.[0];
        if (!file) return;
        // 尝试扫描文件中的二维码
        await scanImageFile(file);
      } catch (err) {
        emitError(err);
      } finally {
        reset();
        status.set("idle");
      }
    });

    // 监听取消选择文件
    onCancel(() => {
      status.set("idle");
    });

    return open;
  };

  // 从相册 / 文件选择二维码图片
  const openImageDialog = createFilePicker({});
  // 直接调起后置摄像头拍照
  const openCaptureDialog = createFilePicker({ capture: "environment" });

  /** 请求用户上传二维码图片 */
  const requestUploadQrCodeImage = () => {
    try {
      if (status.get() !== "idle") return;
      status.set("pending");

      // 打开文件选择器
      openImageDialog();
    } catch (err) {
      status.set("idle");
      emitError(err);
    }
  };

  /** 请求用户拍照识别二维码 */
  const requestCaptureQrCodeImage = () => {
    try {
      if (status.get() !== "idle") return;
      status.set("pending");

      // 打开拍照选择器
      openCaptureDialog();
    } catch (err) {
      status.set("idle");
      emitError(err);
    }
  };

  return {
    getStatus: status.get,
    requestUploadQrCodeImage,
    requestCaptureQrCodeImage
  };
};