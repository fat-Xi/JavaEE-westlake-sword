/** 字段拓展的 MediaDeviceInfo，包含首个视频轨道的 MediaTrackSettings */
export interface ExtendedCameraInfo extends Omit<MediaDeviceInfo, "toJSON"> {
  /** 摄像头首个视频轨道的参数 */
  settings: MediaTrackSettings;
}