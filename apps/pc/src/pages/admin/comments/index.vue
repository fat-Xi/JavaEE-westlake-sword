<script setup lang="ts">
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { ADMIN_QUERY_KEY } from "api/query-key";
import { computed, ref } from "vue";

import { adminService } from "../../../api";
import { REFRESH_INTERVAL } from "../../../constants/refresh-interval";
import { badgeClass, normalizeAdminData, REVIEW_LABELS } from "../utils";

const queryClient = useQueryClient();
const { data: deskData } = useQuery({
  queryKey: [ADMIN_QUERY_KEY.DESK],
  queryFn: async () => {
    const [desk, analytics] = await Promise.all([adminService.Desk(), adminService.Analytics()]);
    return { desk, analytics };
  },
  staleTime: REFRESH_INTERVAL,
  refetchInterval: REFRESH_INTERVAL,
});
const data = computed(() => normalizeAdminData(deskData.value));

const meetingId = ref("");
const tab = ref("全部");

const reviewChoices = computed(() => {
  const ids = new Set(
    data.value.items
      .filter((i: any) => i.kind === "comments")
      .map((i: any) => i.event),
  );
  return data.value.meetings.filter((m: any) => ids.has(m.id));
});

const reviewRows = computed(() =>
  data.value.items.filter(
    (i: any) =>
      i.kind === "comments" &&
      String(i.event) === meetingId.value &&
      (tab.value === "全部" || i.status === tab.value),
  ),
);

function onMeetingChange() {
  tab.value = "全部";
}

const { mutateAsync: reviewAsync } = useMutation({
  mutationFn: (vars: { sourceId: number; pass: boolean; reason: string }) =>
    adminService.ReviewPost(vars.sourceId, { pass: vars.pass, reason: vars.reason }),
  onSuccess: async (_: void, vars: { sourceId: number; pass: boolean; reason: string }) => {
    await queryClient.invalidateQueries({ queryKey: [ADMIN_QUERY_KEY.DESK] });
    ElMessage.success(vars.pass ? "审核通过，已发送通知" : "已驳回并通知申请人");
  },
  onError: (e: Error) => ElMessage.error(e.message),
});

async function reviewItem(id: string | number, pass: boolean, reason = ""): Promise<boolean> {
  const item = data.value.items.find((i: any) => i.id === id);
  if (!item) {
    ElMessage.error("申请已改变，请刷新");
    return false;
  }
  try {
    await reviewAsync({ sourceId: item.sourceId, pass, reason });
    return true;
  } catch {
    return false;
  }
}

async function rejectItem(id: string | number): Promise<boolean> {
  let value: string;
  try {
    value = (
      await ElMessageBox.prompt("原因将发送给申请人。", "驳回申请", {
        inputType: "textarea",
        inputPlaceholder: "请输入驳回原因",
        inputValidator: (v: string) => {
          if (!v.trim()) return "请填写驳回原因";
          if (v.length > 200) return "最多200字";
          return true;
        },
        confirmButtonText: "确认驳回",
        cancelButtonText: "取消",
      })
    ).value;
  } catch {
    return false;
  }
  return await reviewItem(id, false, value.trim());
}

const { mutate: removePublishedCommentMutation } = useMutation({
  mutationFn: (id: number) => adminService.DeletePost(id, { reason: "删除已发布评论" }),
  onSuccess: async () => {
    await queryClient.invalidateQueries({ queryKey: [ADMIN_QUERY_KEY.DESK] });
    ElMessage.success("评论已删除");
  },
  onError: (e: Error) => ElMessage.error(e.message),
});

function removePublishedComment(id: number) {
  ElMessageBox.confirm("该评论及其回复将被删除。", "删除评论", {
    confirmButtonText: "确认删除",
    cancelButtonText: "取消",
  })
    .then(() => removePublishedCommentMutation(id))
    .catch(() => {});
}
</script>

<template>
  <div class="heading">
    <div>
      <span class="eyebrow">HUIXIANG · MANAGEMENT</span>
      <h1>{{ REVIEW_LABELS.comments[0] }}</h1>
      <p class="muted">{{ REVIEW_LABELS.comments[1] }}</p>
    </div>
  </div>
  <section class="panel">
    <template v-if="!reviewChoices.length">
      <div class="empty">
        <div class="symbol">◇</div>
        <h3>暂无需要审批的会议</h3>
        <p>新的申请将在对应会议下展示。</p>
      </div>
    </template>
    <template v-else>
      <div class="toolbar">
        <select v-model="meetingId" class="select-meeting" aria-label="选择会议" @change="onMeetingChange">
          <option value="">请选择会议</option>
          <option v-for="m in reviewChoices" :key="m.id" :value="String(m.id)">
            {{ m.title }} · {{ data.items.filter((i: any) => i.event === m.id && i.kind === "comments" && i.status === "待审核").length }} 条待审核
          </option>
        </select>
        <div v-if="meetingId" class="tabs">
          <button
            v-for="s in ['待审核', '已通过', '已驳回', '全部']"
            :key="s"
            :class="{ active: tab === s }"
            @click="tab = s"
          >
            {{ s }}
          </button>
        </div>
      </div>

      <div v-if="!meetingId" class="empty">
        <div class="symbol">◇</div>
        <h3>请先选择需要审核的会议</h3>
      </div>

      <template v-else>
        <div class="enter">
          <article v-for="i in reviewRows" :key="i.id" class="item">
            <div class="row">
              <div>
                <span class="avatar">{{ (i.author || "?").slice(0, 1) }}</span>
                <strong>{{ i.author }}</strong>
                <span class="badge">{{ i.role }}</span>
              </div>
              <span class="badge" :class="badgeClass(i.status)">{{ i.status }}</span>
            </div>
            <p v-if="i.talk" class="muted">
              议程：{{ data.talks.find((t: any) => t.id === i.talk)?.title }}
            </p>
            <h3>{{ i.body }}</h3>

            <p v-if="i.reason" class="notice">
              {{ i.status === "已删除" ? "删除理由" : "驳回原因" }}：{{ i.reason }}
            </p>

            <div class="form-actions">
              <template v-if="i.status === '待审核'">
                <button class="reject" @click="rejectItem(i.id)">驳回</button>
                <button class="accept" @click="reviewItem(i.id, true)">通过并公开</button>
              </template>
              <button
                v-if="i.status === '已通过'"
                class="reject"
                @click="removePublishedComment(Number(i.sourceId))"
              >
                删除评论
              </button>
            </div>
          </article>
          <div v-if="!reviewRows.length" class="empty">
            <div class="symbol">◇</div>
            <h3>当前没有匹配的申请</h3>
          </div>
        </div>
      </template>
    </template>
  </section>
</template>