<script setup lang="ts">
import { useMutation, useQuery } from "@tanstack/vue-query";
import { EXHIBITOR_QUERY_KEY } from "api/query-key";
import type { exhibitor as Exhibitor } from "api/types";
import type { UploadFile } from "element-plus";
import dayjs from "dayjs";
import { computed, ref } from "vue";
import { useRouter } from "vue-router";
import { EmptyState, ErrorState, LoadingContainer, useStoredUrlQuery } from "shared";

import { exhibitorService, liveService } from "../../../api";
import LiveStreamPanel from "../../../components/live-stream-panel/index.vue";
import MediaPlayer from "../../../components/media-player/index.vue";
import { EXHIBITOR_POLL_INTERVAL } from "../utils";
import LiveHistory from "./components/live-history/index.vue";
import { QUALITY_PRESETS, useLiveBroadcast } from "./composables/use-live-broadcast";
import type { QualityKey } from "./composables/use-live-broadcast";
import styles from "./index.module.scss";

/** 回放文件大小上限，与后端 ReplayApi 校验保持一致。 */
const REPLAY_LIMIT = 20 * 1024 * 1024;

const router = useRouter();

// 工作台由会议详情页携带 ?live={议程ID} 打开，类型化查询参数由 useStoredUrlQuery 统一管理。
const { urlQuery } = useStoredUrlQuery<{ live: number }>({ defaultValue: { live: 0 } });
const talkId = computed(() => urlQuery.value.live);

const {
  data: meetingsData,
  isPending: meetingsPending,
  error: meetingsError,
  refetch: refetchMeetings,
} = useQuery({
  queryKey: [EXHIBITOR_QUERY_KEY.MEETINGS] as const,
  queryFn: () => exhibitorService.Meetings(),
  staleTime: EXHIBITOR_POLL_INTERVAL,
  refetchInterval: EXHIBITOR_POLL_INTERVAL,
});

/** 当前议程所属会议：议程标题、时间与会场由会议数据提供。 */
const meeting = computed<Exhibitor.MeetingView | null>(
  () => (meetingsData.value ?? []).find((m) => m.talks.some((t) => t.id === talkId.value)) ?? null,
);
const talk = computed<Exhibitor.MeetingTalk | null>(
  () => meeting.value?.talks.find((t) => t.id === talkId.value) ?? null,
);

const qualityOptions = (Object.keys(QUALITY_PRESETS) as QualityKey[]).map((key) => ({
  key,
  ...QUALITY_PRESETS[key],
}));

const preview = ref<HTMLVideoElement | null>(null);

const {
  room,
  phase,
  error,
  statusError,
  statusText,
  broadcasting,
  localPreview,
  qualityKey,
  sourceMode,
  cameraLarge,
  cameraCorner,
  cameraAvailable,
  cameraMessage,
  startWithMicrophone,
  microphoneOn,
  microphonePending,
  microphoneMessage,
  toggleMicrophone,
  start,
  finish,
  refresh,
} = useLiveBroadcast(talkId, preview);

/** 开播提示：按画面来源说明浏览器会请求哪些权限。 */
const sourceTip = computed(() => {
  if (sourceMode.value === "camera") return "开播时浏览器会请求摄像头权限，麦克风可单独开关。";
  if (sourceMode.value === "both") return "先选择要共享的画面，再允许摄像头；开播后可调整小窗大小与位置。";
  return "开播后可选择共享屏幕、窗口或标签页，并可在共享窗口选择是否分享系统声音。";
});

const schedule = computed(() => {
  const t = talk.value;
  if (!t) return "";
  return `${dayjs(t.starts).format("YYYY/MM/DD HH:mm")} — ${dayjs(t.ends).format("HH:mm")}`;
});

const canStart = computed(
  () => Boolean(room.value?.inProgress) && Boolean(room.value?.reachable) && !room.value?.publishing,
);

/** 弹幕准入：与后端 LiveMessages.send 一致，存在未结束场次即代表直播已开启且在议程时段内。 */
const chatEnabled = computed(() => Boolean(room.value?.liveSessionId));

const { mutate: uploadReplay, isPending: uploading } = useMutation({
  mutationFn: (file: File) => liveService.UploadReplay(talkId.value, file),
  onSuccess: async () => {
    ElMessage.success("回放已上传，议程结束后参会者可以观看。");
    await refresh();
  },
  onError: (e: Error) => ElMessage.error(e.message),
});

function toggleCameraSize() {
  cameraLarge.value = !cameraLarge.value;
}

function backToDetail() {
  if (!meeting.value) {
    router.push({ name: "exhibit-home" });
    return;
  }
  router.push({ name: "exhibit-detail", query: { id: meeting.value.id } });
}

async function requestStop() {
  const starting = phase.value === "starting";
  try {
    await ElMessageBox.confirm(
      starting ? "取消后本次开播不会生效。" : "结束后观众将收到提醒，本场弹幕与时长会保存到直播记录。",
      starting ? "取消开播？" : "结束本场直播？",
      {
        confirmButtonText: starting ? "取消开播" : "结束直播",
        cancelButtonText: "继续直播",
        type: "warning",
      },
    );
  } catch {
    return;
  }
  await finish();
}

async function onReplayChange(uploadFile: UploadFile) {
  const file = uploadFile.raw;
  if (!file) return;
  if (!/\.(mp4|webm)$/i.test(file.name)) {
    ElMessage.error("请选择 MP4 或 WebM 文件");
    return;
  }
  if (file.size > REPLAY_LIMIT) {
    ElMessage.error("回放须为 20MB 以内的视频文件");
    return;
  }
  if (room.value?.hasReplay) {
    try {
      await ElMessageBox.confirm(`新文件「${file.name}」将替换这场议程的已有回放。`, "替换已有回放？", {
        confirmButtonText: "确认替换",
        cancelButtonText: "保留原回放",
        type: "warning",
      });
    } catch {
      return;
    }
  }
  uploadReplay(file);
}
</script>

<template>
  <div :class="styles.page">
    <div :class="styles.heading">
      <div>
        <span :class="styles.eyebrow">EXHIBITOR · LIVE STUDIO</span>
        <h1>{{ talk?.title || "议程直播工作台" }}</h1>
        <p :class="styles.muted">
          <template v-if="talk">{{ meeting?.title }} · {{ talk.room }} · {{ schedule }}</template>
          <template v-else>从会议详情的「直播和回放」选择议程进入直播工作台。</template>
        </p>
      </div>
      <el-button @click="backToDetail()">返回会议详情</el-button>
    </div>

    <LoadingContainer :loading="meetingsPending" text="正在读取议程…">
      <ErrorState :error="meetingsError" @btn-click="refetchMeetings()" />
      <EmptyState
        v-if="!talk"
        description="未找到这场议程"
        detail="请从会议详情的「直播和回放」进入直播工作台"
      >
        <template #extra>
          <el-button type="primary" @click="router.push({ name: 'exhibit-home' })">返回会议列表</el-button>
        </template>
      </EmptyState>

      <template v-else>
        <ErrorState :error="statusError" :show-btn="false" />

        <section :class="styles.controls">
          <div :class="styles.control">
            <label>画面来源</label>
            <el-select v-model="sourceMode" :disabled="room?.publishing" aria-label="画面来源">
              <el-option value="screen" label="共享屏幕" />
              <el-option value="camera" label="摄像头" />
              <el-option value="both" label="屏幕＋摄像头小窗" />
            </el-select>
          </div>

          <div :class="styles.control">
            <label>推流画质</label>
            <el-select v-model="qualityKey" :disabled="room?.publishing" aria-label="推流画质">
              <el-option
                v-for="option in qualityOptions"
                :key="option.key"
                :value="option.key"
                :label="`${option.label} · ${option.frameRate} fps`"
              />
            </el-select>
          </div>

          <div :class="styles.control">
            <label>麦克风</label>
            <el-button
              v-if="phase === 'live'"
              :type="microphoneOn ? 'success' : 'default'"
              :loading="microphonePending"
              @click="toggleMicrophone()"
            >
              {{ microphonePending ? "正在打开麦克风…" : microphoneOn ? "麦克风已开启" : "麦克风已关闭" }}
            </el-button>
            <el-checkbox v-else v-model="startWithMicrophone">开播时开启麦克风</el-checkbox>
          </div>

          <div :class="styles.actions">
            <el-button
              v-if="phase === 'idle'"
              type="primary"
              :disabled="!canStart"
              @click="start()"
            >
              开始直播
            </el-button>
            <el-button v-else type="danger" :disabled="phase === 'stopping'" @click="requestStop()">
              {{ phase === "starting" ? "取消开播" : "结束直播" }}
            </el-button>
          </div>
        </section>

        <p v-if="phase === 'idle' && !room?.publishing" :class="styles.tip">{{ sourceTip }}</p>
        <p v-if="cameraMessage" :class="styles.tip" role="status">{{ cameraMessage }}</p>
        <p v-if="error" :class="styles.error" role="alert">{{ error }}</p>
        <p v-if="microphoneMessage" :class="styles.error" role="status">{{ microphoneMessage }}</p>

        <LiveStreamPanel
          :talk-id="talkId"
          :live-session-id="room?.liveSessionId ?? null"
          :src="localPreview ? '' : room?.liveUrl ?? ''"
          :title="talk.title"
          :active="broadcasting"
          :can-send="true"
          :chat-enabled="chatEnabled"
          :status="statusText"
          :placeholder="localPreview ? '' : '等待举办方直播画面'"
        >
          <template v-if="phase === 'live' && cameraAvailable" #tools>
            <div :class="styles.cameraTools">
              <el-select v-model="cameraCorner" size="small" aria-label="摄像头小窗位置">
                <el-option value="bottom-right" label="右下角" />
                <el-option value="top-right" label="右上角" />
                <el-option value="bottom-left" label="左下角" />
                <el-option value="top-left" label="左上角" />
              </el-select>
              <el-button size="small" @click="toggleCameraSize()">
                {{ cameraLarge ? "缩小摄像头" : "放大摄像头" }}
              </el-button>
            </div>
          </template>

          <video
            v-if="localPreview"
            ref="preview"
            :class="styles.preview"
            muted
            autoplay
            playsinline
            :aria-label="sourceMode === 'camera' ? '摄像头画面预览' : sourceMode === 'both' ? '组合画面预览' : '共享画面预览'"
          ></video>
        </LiveStreamPanel>

        <LiveHistory :talk-id="talkId" :live-session-id="room?.liveSessionId ?? null" />

        <section :class="styles.replay">
          <div :class="styles.panelHeading">
            <div>
              <h2>议程回放</h2>
              <p :class="styles.muted">上传本地 MP4 / WebM（20MB 以内），议程结束后参会者即可观看。</p>
            </div>
            <el-upload
              :auto-upload="false"
              :show-file-list="false"
              accept=".mp4,.webm,video/mp4,video/webm"
              :on-change="onReplayChange"
            >
              <el-button :loading="uploading">{{ room?.hasReplay ? "替换回放" : "上传回放" }}</el-button>
            </el-upload>
          </div>
          <MediaPlayer
            v-if="room?.replayUrl"
            :src="room.replayUrl"
            :title="`${talk.title} 回放`"
          />
          <EmptyState
            v-else
            description="尚未上传回放"
            :detail="room?.hasReplay ? '已有回放，议程结束后可在会议详情观看' : '上传后议程结束即可在会议详情中观看'"
          />
        </section>
      </template>
    </LoadingContainer>
  </div>
</template>