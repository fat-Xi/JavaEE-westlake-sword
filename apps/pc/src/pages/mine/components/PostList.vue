<script setup lang="ts">
// 评论区、签名墙和个人记录统一展示作者与时间，不泄露邮箱、电话等资料。
import { formatDateTime } from "@/utils/datetime";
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
          <strong>{{ row.nick }}</strong>
          <time v-if="row.created" :datetime="row.created" title="发表时间">{{
            formatDateTime(row.created)
          }}</time>
          <span v-if="showStatus" :class="styles.tag">{{ states[row.status] }}</span>
        </div>
        <p v-if="showMeeting && row.event_title" :class="styles.postMeeting">
          所属会议：{{ row.event_title }}
        </p>
        <h3>{{ row.title }}</h3>
        <p :class="styles.pre">{{ row.body }}</p>
        <p v-if="showStatus && row.status === 'REJECTED'" :class="styles.postReason">
          未公开<span v-if="row.reason"> · 驳回原因：{{ row.reason }}</span>
        </p>
        <el-button
          v-if="showMeeting && row.event_status === 'OPEN'"
          @click="emit('open', row.event_id)"
        >
          查看所属会议
        </el-button>
      </div>
    </article>
  </div>
</template>