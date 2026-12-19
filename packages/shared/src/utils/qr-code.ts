/** 二维码解析器：把扫码得到的原始文本解析为业务数据，解析失败抛错 */
export type QrCodeParser<TData> = (rawText: string) => TData;

export interface UseQrScannerErrorOptions {
  /** 是否是阻断性错误 */
  blocking?: boolean;
}

/** 扫码 Composable 的通用配置 */
export interface UseQrScannerOptions<TData> {
  /** 扫码成功回调 */
  onSuccess?: (data: TData) => void;
  /** 出错回调 */
  onError?: (err: unknown, errOptions?: UseQrScannerErrorOptions) => void;
}

/** 转译可能与视频或摄像头相关的错误 */
export const humanizeScannerErr = (err: Error) => {
  let humanizedMsg: string;
  switch (err.name) {
    case "NotAllowedError":
    case "PermissionDeniedError":
      humanizedMsg = "获取摄像头权限失败，请检查设置";
      break;
    case "NotFoundError":
    case "DevicesNotFoundError":
    case "OverconstrainedError":
      humanizedMsg = "连接摄像头失败，请刷新重试";
      break;
    case "NotReadableError":
      humanizedMsg = "无法播放摄像头画面";
      break;
    case "AbortError":
      humanizedMsg = "摄像头画面播放中断";
      break;
    case "TrackStartError":
      humanizedMsg = "摄像头被占用";
      break;
    default:
      return err;
  }
  return new Error(humanizedMsg, { cause: err });
};

/** 统一解析二维码原始文本，是所有扫码入口（摄像头 / 图片上传）的唯一解析入口 */
export const parseQrCodeRawText = <TData>(
  rawText: string,
  parser: QrCodeParser<TData>
): TData => {
  const text = rawText.trim();
  if (!text) throw new Error("未识别到二维码内容");
  return parser(text);
};