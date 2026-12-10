<script setup lang="ts">
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { ADMIN_QUERY_KEY } from "api/query-key";
import dayjs from "dayjs";
import { computed, onMounted, ref, watch } from "vue";

import { adminService } from "../../../api";
import { REFRESH_INTERVAL } from "../../../constants/refresh-interval";
import { badgeClass, normalizeAdminData, posterImages } from "../utils";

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

const tab = ref("待审核");
const detailId = ref<string | number | null>(null);
const detailTab = ref(0);

const { mutate: trackVisit } = useMutation({
  mutationFn: (page: string) => adminService.Visit({ page }),
  onError: () => {},
});
onMounted(() => {
  trackVisit("admin/meetings");
});

const meetingRows = computed(() =>
  data.value.meetings.filter((m) => tab.value === "全部" || m.status === tab.value),
);

const currentMeeting = computed(() => data.value.meetings.find((m) => m.id === detailId.value));

function openMeetingDetail(id: string | number) {
  detailId.value = id;
  detailTab.value = 0;
}

const { mutateAsync: reviewAsync } = useMutation({
  mutationFn: (vars: { requestId: number; pass: boolean; reason: string }) =>
    adminService.ReviewMeeting(vars.requestId, { pass: vars.pass, reason: vars.reason }),
  onSuccess: async (_: void, vars: { requestId: number; pass: boolean; reason: string }) => {
    await queryClient.invalidateQueries({ queryKey: [ADMIN_QUERY_KEY.DESK] });
    ElMessage.success(vars.pass ? "审核通过，已发送通知" : "已驳回并通知申请人");
  },
  onError: (e: Error) => ElMessage.error(e.message),
});

async function reviewMeeting(id: string | number, pass: boolean, reason = "") {
  const m = data.value.meetings.find((m) => m.id === id);
  if (!m) {
    ElMessage.error("会议申请已改变，请刷新");
    return;
  }
  try {
    await reviewAsync({ requestId: Number(m.requestId), pass, reason });
    detailId.value = null;
  } catch {
    // 错误已由 onError 提示
  }
}

async function rejectMeeting(id: string | number) {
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
    return;
  }
  await reviewMeeting(id, false, value.trim());
}

// 数据刷新后清理失效的会议详情，避免停留在已删除的会议。
watch(data, () => {
  if (detailId.value && !data.value.meetings.some((m) => m.id === detailId.value))
    detailId.value = null;
});
</script>

<template>
  <template v-if="detailId && currentMeeting">
    <button class="link" @click="detailId = null">← 返回会议审批</button>
    <div class="heading">
      <div>
        <span class="eyebrow">HUIXIANG · MANAGEMENT</span>
        <h1>{{ currentMeeting.title }}</h1>
        <p class="muted">{{ currentMeeting.owner }} 提交 · 全部资料随会议一起审核</p>
      </div>
      <span class="badge" :class="badgeClass(currentMeeting.status)">{{ currentMeeting.status }}</span>
    </div>
    <section class="panel">
      <div class="tabs" style="margin-bottom: 25px">
        <button
          v-for="(n, i) in ['基础信息', '详细信息', '会议议程', '展商资料']"
          :key="n"
          :class="{ active: detailTab === i }"
          @click="detailTab = i"
        >
          {{ n }}
        </button>
      </div>

      <template v-if="detailTab === 0">
        <img
          v-if="currentMeeting.cover"
          :src="currentMeeting.cover"
          alt="会议封面"
          style="width: 100%; max-height: 240px; object-fit: cover; border-radius: 18px"
        />
        <div
          v-for="[k, v] in [
            ['会议标题', currentMeeting.title],
            ['展商', currentMeeting.owner],
            ['会议类型', currentMeeting.meetingType || '自动识别'],
            ['封面标题', currentMeeting.coverTitle],
            ['地点', currentMeeting.place],
            ['开始时间', dayjs(currentMeeting.starts).format('YYYY/MM/DD HH:mm:ss')],
            ['结束时间', dayjs(currentMeeting.ends).format('YYYY/MM/DD HH:mm:ss')],
            ['预计人数', currentMeeting.capacity + ' 人'],
          ]"
          :key="k"
          class="info"
        >
          <span>{{ k }}</span><strong>{{ v }}</strong>
        </div>
        <template v-if="posterImages.length">
          <h3>轮播海报 · {{ posterImages.length }} 张</h3>
          <div class="grid">
            <img
              v-for="(v, i) in posterImages"
              :key="i"
              :src="v"
              :alt="'海报' + (Number(i) + 1)"
              style="width: 100%; border-radius: 16px"
            />
          </div>
        </template>
      </template>

      <template v-else-if="detailTab === 1">
        <h2>会议介绍</h2>
        <p class="pre">{{ currentMeeting.body }}</p>
        <div class="grid">
          <article v-for="(f, i) in currentMeeting.features || []" :key="i" class="feature">
            <h3>{{ f.title }}</h3>
            <p>{{ f.body }}</p>
          </article>
        </div>
      </template>

      <template v-else-if="detailTab === 2">
        <div v-for="(t, i) in currentMeeting.talks || []" :key="i" class="agenda">
          <b>{{ dayjs(t.starts).format("HH:mm") }}<br /><small>— {{ dayjs(t.ends).format("HH:mm") }}</small></b>
          <div>
            <h3>{{ t.title }}</h3>
            <p>{{ t.room }} · {{ t.speaker }} · {{ t.tags }}</p>
            <small>{{ dayjs(t.starts).format("YYYY/MM/DD HH:mm:ss") }} — {{ dayjs(t.ends).format("YYYY/MM/DD HH:mm:ss") }}</small>
          </div>
        </div>
        <div v-if="!(currentMeeting.talks || []).length" class="empty">
          <div class="symbol">◇</div>
          <h3>尚未填写议程</h3>
        </div>
      </template>

      <template v-else-if="detailTab === 3">
        <article
          v-for="(r, i) in currentMeeting.materials || []"
          :key="i"
          class="item"
        >
          <span class="badge">{{ r.type }}</span>
          <h3>{{ r.title }}</h3>
          <p>{{ r.product }}</p>
          <p class="pre">{{ r.body }}</p>
          <img
            v-if="r.image"
            :src="r.image"
            style="max-width: 100%; max-height: 240px"
            alt="资料配图"
          />
          <p v-for="(f, j) in r.files || []" :key="j">
            <a :href="f.data" :download="f.name">↓ {{ f.name }}</a>
          </p>
        </article>
        <div v-if="!(currentMeeting.materials || []).length" class="empty">
          <div class="symbol">◇</div>
          <h3>暂无展商资料</h3>
        </div>
      </template>
    </section>

    <section class="panel row">
      <div>
        <strong>审核结论</strong>
        <p>{{ currentMeeting.reason || "通过后同步发布会议、议程和资料。" }}</p>
      </div>
      <div v-if="currentMeeting.status === '待审核'" class="actions">
        <button class="reject" @click="rejectMeeting(currentMeeting.id)">驳回并说明原因</button>
        <button class="accept" @click="reviewMeeting(currentMeeting.id, true)">审核通过并发布</button>
      </div>
      <span v-else class="badge" :class="badgeClass(currentMeeting.status)">{{ currentMeeting.status }}</span>
    </section>
  </template>

  <template v-else>
    <div class="heading">
      <div>
        <span class="eyebrow">HUIXIANG · MANAGEMENT</span>
        <h1>从完整资料，到安心发布。</h1>
        <p class="muted">查看展商提交的全部会议内容，通过后同步公开。</p>
      </div>
    </div>
    <div class="toolbar">
      <div class="tabs">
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
    <div class="grid enter">
      <article v-for="m in meetingRows" :key="m.id" class="card">
        <div class="cover">
          <small>{{ m.type }} / {{ m.starts ? dayjs(m.starts).format("YYYY") : "-" }}</small>
          <h2>{{ m.coverTitle }}</h2>
        </div>
        <div class="card-body">
          <span class="badge" :class="badgeClass(m.status)">{{ m.status }}</span>
          <h3>{{ m.title }}</h3>
          <p>{{ m.owner }} · {{ m.place }}</p>
          <p>{{ dayjs(m.starts).format("YYYY/MM/DD HH:mm:ss") }} — {{ dayjs(m.ends).format("YYYY/MM/DD HH:mm:ss") }}</p>
          <div class="row">
            <small>{{ m.capacity }} 人 · {{ data.talks.filter((t) => t.event === m.id).length }} 个议程</small>
            <button @click="openMeetingDetail(m.id)">查看全部资料 ↗</button>
          </div>
        </div>
      </article>
    </div>
    <div v-if="!meetingRows.length" class="empty">
      <div class="symbol">◇</div>
      <h3>暂无此状态的会议</h3>
      <p>新的申请将在对应会议下展示。</p>
    </div>
  </template>
</template>