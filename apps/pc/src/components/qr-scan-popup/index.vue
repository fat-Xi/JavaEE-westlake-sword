<script setup lang="ts">
import { watchImmediate } from "@vueuse/core";
import { isEmpty } from "lodash-es";
import {
  humanizeScannerErr,
  LoadingContainer,
  unknownToError,
  useCameraQrScanner,
  useLazyFreeCameraStream,
  useScannerCameraList,
  useUploadQrScanner,
  type ExtendedCameraInfo,
  type QrCodeParser,
  type UseQrScannerErrorOptions,
} from "shared";
import { computed, nextTick, ref } from "vue";

import styles from "./index.module.scss";

const props = withDefaults(
  defineProps<{
    /** 二维码原始文本解析器 */
    parser: QrCodeParser<unknown>;
    /** 是否处于加载态 */
    loading?: boolean;
    /** 两次扫描之间的间隔(毫秒) */
    scanInterval?: number;
    /** 是否显示拍照识别入口 */
    capture?: boolean;
  }>(),
  {
    loading: false,
    scanInterval: undefined,
    capture: false,
  },
);

const emit = defineEmits<{
  /** 扫码成功 */
  success: [data: unknown];
  /** 扫码出错 */
  error: [message: Error];
}>();

/** 视频元素 */
const videoRef = ref<HTMLVideoElement | null>(null);

const { setCameraDeviceId, cameraDeviceId, hasTorch, isTorchOn, turnOnTorch, turnOffTorch } =
  useLazyFreeCameraStream();

// 摄像头列表
const {
  cameraList,
  isCameraApiSupported,
  isPermissionGranted,
  isCameraListUpdating,
  ensurePermissions,
} = useScannerCameraList();
/** 是否没有可用摄像头 */
const isNoCamera = computed(() => !isCameraListUpdating.value && isEmpty(cameraList.value));

/** 扫码弹层是否可见 */
const isVisible = defineModel<boolean>("show", { required: true });

/** 最后一个抛出的阻断性错误 */
const blockingError = ref<Error | null>(null);

/** 无摄像头权限，且请求摄像头权限失败 */
const isCameraPermissionRefused = ref(false);

/** 摄像头选择弹层是否可见 */
const isCameraPickerVisible = ref(false);

/** 视频元素是否可见 */
const isVideoVisible = computed(
  () => isPermissionGranted.value && !isNoCamera.value && !blockingError.value,
);

/** 扫码成功 */
const handleScanSuccess = (data: unknown) => {
  // 扫码弹层已关闭或处于加载态，忽略扫码结果
  if (!isVisible.value || props.loading) return;

  emit("success", data);
};

/** 错误处理 */
const handleError = (err: unknown, errOptions?: UseQrScannerErrorOptions) => {
  const { blocking = false } = errOptions || {};

  const safeErr = unknownToError(err);
  if (!safeErr) return;

  /** 转译 */
  const humanizedErr = humanizeScannerErr(safeErr);

  // 更新错误态
  if (blocking) {
    // 阻断性错误展示错误态
    console.error(err);
    blockingError.value = humanizedErr;
  } else {
    // 非阻断性错误 Toast 提示
    console.warn(err);
    ElMessage.error(humanizedErr.message);
  }

  emit("error", humanizedErr);
};

// 摄像头扫码
const {
  getStatus: getCameraScannerStatus,
  start: startCameraScanner,
  stop: stopCameraScanner,
  isCameraVideoPlayable,
  switchToIdle: pauseCameraScanner,
  switchToActive: resumeCameraScanner,
} = useCameraQrScanner(
  videoRef,
  {
    onSuccess: handleScanSuccess,
    onError: handleError,
    scanInterval: props.scanInterval,
  },
  props.parser,
);

// 上传图片扫码
const {
  requestUploadQrCodeImage,
  requestCaptureQrCodeImage,
  getStatus: getUploadQrScannerStatus,
} = useUploadQrScanner(
  {
    onSuccess: handleScanSuccess,
    onError: handleError,
  },
  props.parser,
);

/** 上传图片扫码 */
const handleUploadImageClick = async () => {
  try {
    if (isTorchOn.value) {
      // 尝试关闭手电筒
      await turnOffTorch();
    }
    pauseCameraScanner();
    await requestUploadQrCodeImage();
  } catch (err) {
    handleError(err);
  } finally {
    if (isVisible.value) {
      resumeCameraScanner();
    }
  }
};

/** 拍照识别扫码 */
const handleCaptureImageClick = async () => {
  try {
    if (isTorchOn.value) {
      await turnOffTorch();
    }
    pauseCameraScanner();
    await requestCaptureQrCodeImage();
  } catch (err) {
    handleError(err);
  } finally {
    if (isVisible.value) {
      resumeCameraScanner();
    }
  }
};

/** 扫码弹层打开 */
const handleScanPopupOpen = async () => {
  if (!videoRef.value) {
    await nextTick();
  }
  // 获取权限
  isCameraPermissionRefused.value = !(await ensurePermissions());
  // 重置状态
  blockingError.value = null;
  /**
   * 不可在此处启动摄像头扫码，否则会与 useScannerCameraList 竞争摄像头流，在部分设备上出错
   * 启动放在了 cameraList 和 isVisible 的监听器回调中
   */
};

/** 扫码弹层关闭（动画结束） */
const handleScanPopupClosed = () => {
  stopCameraScanner();
};

/** 点击切换摄像头 */
const handleSwitchCameraClick = () => {
  if (cameraList.value.length <= 2) {
    /** 另一个摄像头 */
    const anotherCamera = cameraList.value.find(
      (camera) => camera.deviceId !== cameraDeviceId.value,
    );
    // 无其他摄像头
    if (!anotherCamera) {
      ElMessage.error("无法连接其他摄像头");
      return;
    }
    setCameraDeviceId(anotherCamera.deviceId);
  } else {
    // 摄像头多于 2 个，显示选择弹层
    isCameraPickerVisible.value = true;
  }
};

/** 点击切换手电筒 */
const handleSwitchTorchClick = async () => {
  try {
    if (isTorchOn.value) {
      await turnOffTorch();
    } else {
      await turnOnTorch();
    }
  } catch (err) {
    handleError(err);
  }
};

/** 生成摄像头备注 */
const buildCameraSubname = (device: ExtendedCameraInfo) => {
  const list = [];
  switch (device.settings.facingMode) {
    case "user":
      list.push("前置摄像头");
      break;
    case "environment":
      list.push("后置摄像头");
      break;
  }
  if (typeof device.settings.torch === "boolean") {
    list.push("关联手电筒");
  }
  return list.join(" ");
};

/** 选择摄像头 */
const handleSelectCamera = (device: ExtendedCameraInfo) => {
  isCameraPickerVisible.value = false;
  setCameraDeviceId(device.deviceId);
};

/** 刷新页面 */
const handleReloadWindow = () => {
  window.location.reload();
};

// 监听状态，完成摄像头扫码初始化与启动
watchImmediate([cameraList, isCameraListUpdating, isVisible], () => {
  if (!isVisible.value) return;

  if (!cameraList.value[0])
    // 摄像头列表为空
    return;

  // 未指定摄像头或指定的摄像头不在列表中，则设置为第一个摄像头
  if (
    !cameraDeviceId.value ||
    !cameraList.value.some((camera) => camera.deviceId === cameraDeviceId.value)
  ) {
    setCameraDeviceId(cameraList.value[0].deviceId);
  }

  // 摄像头列表更新未结束，不启动扫码，以免竞争摄像头流
  if (isCameraListUpdating.value) return;

  // 重复启动
  if (getCameraScannerStatus() !== "off") return;

  // 启动摄像头扫码
  startCameraScanner();
});
</script>

<template>
  <el-dialog
    v-model="isVisible"
    :class="styles.dialog"
    title="扫码签到"
    width="min(560px, 94vw)"
    @open="handleScanPopupOpen"
    @closed="handleScanPopupClosed"
  >
    <LoadingContainer :class="styles.content" :loading="props.loading">
      <!-- 摄像头视频 -->
      <video
        v-show="isVideoVisible"
        ref="videoRef"
        :class="styles.video"
        autoplay
        muted
        playsinline
      ></video>

      <!-- 浏览器不支持提示 -->
      <div v-if="!isCameraApiSupported" :class="styles.state">
        <p>浏览器不支持扫码</p>
        <el-button type="primary" @click="handleUploadImageClick">上传图片</el-button>
      </div>
      <!-- 权限被拒绝提示 -->
      <div v-else-if="isCameraPermissionRefused" :class="styles.state">
        <p>扫码权限被拒绝，请检查设置</p>
        <el-button type="primary" @click="handleReloadWindow">刷新</el-button>
      </div>
      <!-- 获取权限中提示 -->
      <div v-else-if="!isPermissionGranted" :class="styles.permissionTip">
        <div>请在浏览器弹窗中允许使用摄像头</div>
      </div>
      <!-- 无摄像头提示 -->
      <div v-else-if="isNoCamera" :class="styles.state">
        <p>未找到可用摄像头</p>
        <el-button type="primary" @click="handleUploadImageClick">上传图片</el-button>
      </div>
      <!-- 阻断性的扫码错误 -->
      <div v-else-if="blockingError" :class="styles.state">
        <p>{{ blockingError.message }}</p>
      </div>
      <!-- 准备中提示 -->
      <div
        v-else-if="!isCameraVideoPlayable && getCameraScannerStatus() !== 'off'"
        :class="styles.loading"
      >
        正在连接摄像头...
      </div>

      <!-- 左下角按钮列表 -->
      <div :class="styles.leftBottom">
        <!-- 切换摄像头按钮 -->
        <el-button
          v-if="isPermissionGranted && (isCameraListUpdating || cameraList.length > 1)"
          :class="styles.btn"
          :loading="isCameraListUpdating"
          @click="handleSwitchCameraClick"
        >
          <template #icon>
            <i-mdi-camera-flip />
          </template>
        </el-button>

        <!-- 手电筒按钮 -->
        <el-button
          v-if="isPermissionGranted && hasTorch"
          :class="styles.btn"
          @click="handleSwitchTorchClick"
        >
          <template #icon>
            <i-mdi-flashlight-off v-if="isTorchOn" />
            <i-mdi-flashlight v-else />
          </template>
        </el-button>
      </div>

      <!-- 右下角按钮列表 -->
      <div :class="styles.rightBottom">
        <!-- 上传图片按钮 -->
        <el-button
          :class="styles.btn"
          :loading="getUploadQrScannerStatus() === 'pending'"
          @click="handleUploadImageClick"
        >
          <template #icon>
            <i-mdi-image />
          </template>
        </el-button>

        <!-- 拍照识别按钮 -->
        <el-button
          v-if="props.capture"
          :class="styles.btn"
          :loading="getUploadQrScannerStatus() === 'pending'"
          @click="handleCaptureImageClick"
        >
          <template #icon>
            <i-mdi-camera />
          </template>
        </el-button>
      </div>
    </LoadingContainer>
  </el-dialog>

  <!-- 摄像头选择弹层 -->
  <el-dialog
    v-model="isCameraPickerVisible"
    title="选择摄像头"
    width="min(420px, 90vw)"
    append-to-body
  >
    <ul :class="styles.cameraList">
      <li
        v-for="camera in cameraList"
        :key="camera.deviceId"
        :class="[styles.cameraItem, camera.deviceId === cameraDeviceId ? styles.current : '']"
        @click="handleSelectCamera(camera)"
      >
        <span>{{ camera.label || "摄像头" }}</span>
        <span :class="styles.muted" v-if="buildCameraSubname(camera)">{{ buildCameraSubname(camera) }}</span>
        <span v-if="camera.deviceId === cameraDeviceId" :class="styles.check">当前</span>
      </li>
    </ul>
  </el-dialog>
</template>