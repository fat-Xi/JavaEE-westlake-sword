<script setup lang="ts">
// 评论区、签名墙和个人记录统一展示作者与时间，不泄露邮箱、电话等资料。
import dayjs from "dayjs";
import type { user as User } from "api/types";
import { states } from "../../../api";
import styles from "./PostList.module.scss";
defineProps<{
  rows?: User.PostMineRow[];
  showMeeting?: boolean;
  showStatus?: boolean;
}>();
const emit = defineEmits(["open"]);
</script>
<template>
  <div>
    <article
      v-for="row in rows"
      :key="row.id"
      :class="styles.communityPost"
      :data-post-id="row.id"
    >
      <el-avatar
        :class="styles.avatar"
        :size="44"
        :src="row.avatar || '/avatar.svg'"
      />
      <div :class="styles.postBody">
        <div :class="styles.postMeta">
          <strong>{{ row.nick || "参会者" }}</strong>
          <time :datetime="row.created" title="发表时间（北京时间）">{{
            row.created ? dayjs(row.created).format("YYYY/MM/DD HH:mm") : "-"
          }}</time>
          <span v-if="showStatus" :class="styles.tag">{{ states[row.status] }}</span>
        </div>
        <p v-if="showMeeting" :class="styles.postMeeting">
          所属会议：{{ row.event_title }}
        </p>
        <h3>{{ row.title }}</h3>
        <p :class="styles.pre">{{ row.body }}</p>
        <p v-if="showStatus && row.status === 'PENDING'" :class="styles.muted">
          仅本人可见，审核通过后在会议中公开展示。
        </p>
        <p v-if="showStatus && row.status === 'REJECTED'" :class="styles.postReason">
          未公开 · 驳回原因：{{ row.reason || "请联系管理员" }}
        </p>
        <el-button
          v-if="showMeeting && row.event_status === 'OPEN'"
          @click="emit('open', row.event_id)"
        >
          查看所属会议
        </el-button>
        <small v-else-if="showMeeting" :class="styles.muted"
          >会议已关闭，发表记录仍保留。</small
        >
      </div>
    </article>
  </div>
</template>