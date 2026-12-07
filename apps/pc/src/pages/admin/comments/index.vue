<script setup>
import { useAdminWorkspace } from "../composables/use-admin-workspace";

const {
  reviewLabels,
  page,
  reviewChoices,
  meetingId,
  onMeetingChange,
  db,
  tab,
  roleFilter,
  qaTalkFilter,
  questionTalks,
  qaStateFilter,
  questionStates,
  reviewRows,
  badgeClass,
  manageQuestion,
  reject,
  review,
  removePublishedComment,
  fmt,
} = useAdminWorkspace();
</script>

<template>
  <div class="heading">
    <div>
      <span class="eyebrow">HUIXIANG · MANAGEMENT</span>
      <h1>{{ reviewLabels.comments[0] }}</h1>
      <p class="muted">{{ reviewLabels.comments[1] }}</p>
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
            {{ m.title }} · {{ db.items.filter((i) => i.event === m.id && i.kind === page && i.status === "待审核").length }} 条待审核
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
        <template v-if="page === 'qa'">
          <div class="tabs">
            <button
              v-for="r in ['全部', '参会者', '展商']"
              :key="r"
              :class="{ active: roleFilter === r }"
              @click="roleFilter = r"
            >
              {{ r === "参会者" ? "参会者提问" : r === "展商" ? "展商回答" : "全部申请" }}
            </button>
          </div>
          <div v-if="roleFilter !== '展商'" class="toolbar">
            <label>
              提问议程
              <select v-model="qaTalkFilter">
                <option value="ALL">全部议程</option>
                <option value="0">全会提问</option>
                <option v-for="t in questionTalks" :key="t.id" :value="String(t.id)">{{ t.title }}</option>
              </select>
            </label>
            <label>
              处理状态
              <select v-model="qaStateFilter">
                <option v-for="[v, l] in questionStates" :key="v" :value="v">{{ l }}</option>
              </select>
            </label>
          </div>
        </template>

        <div class="enter">
          <article v-for="i in reviewRows" :key="i.id" class="item">
            <div class="row">
              <div>
                <span class="avatar">{{ (i.author || "?").slice(0, 1) }}</span>
                <strong>{{ i.author }}</strong>
                <span class="badge">
                  {{ i.role }}{{ page === "qa" ? (i.role === "展商" ? "回答" : "提问") : "" }}
                </span>
              </div>
              <span class="badge" :class="badgeClass(i.status)">{{ i.status }}</span>
            </div>
            <p v-if="i.talk" class="muted">
              议程：{{ db.talks.find((t) => t.id === i.talk)?.title }}
            </p>
            <p v-if="i.question" class="note">
              {{ page === "qa" ? "原问题" : "投票题目" }}：{{ i.question }}
            </p>
            <h3>{{ i.body }}</h3>

            <template v-if="page === 'qa' && i.source === 'question'">
              <p class="muted">
                {{ i.votes || 0 }} 人赞同{{ i.featured ? " · 精选" : "" }}{{ i.closed ? " · 已关闭" : "" }}
              </p>
              <template v-if="i.status === '已通过'">
                <p v-if="i.answer" class="note">主办方答复：{{ i.answer }}</p>
                <div class="form-actions">
                  <button @click="manageQuestion(i.id, 'featured')">{{ i.featured ? "取消精选" : "设为精选" }}</button>
                  <button @click="manageQuestion(i.id, 'closed')">{{ i.closed ? "重新开放问题" : "关闭问题" }}</button>
                  <button class="reject" @click="reject('qa', i.id)">下架问题</button>
                </div>
              </template>
            </template>

            <template v-if="i.options">
              <div class="grid">
                <div v-for="(o, n) in i.options" :key="n" class="feature">
                  {{ String.fromCharCode(65 + n) }} · {{ o }}
                </div>
              </div>
              <p class="muted">{{ fmt(i.starts) }} — {{ fmt(i.ends) }}</p>
            </template>

            <p v-if="i.reason" class="notice">
              {{ i.status === "已删除" ? "删除理由" : "驳回原因" }}：{{ i.reason }}
            </p>

            <div class="form-actions">
              <template v-if="i.status === '待审核'">
                <button class="reject" @click="reject(page, i.id)">驳回</button>
                <button class="accept" @click="review(page, i.id, true)">通过并公开</button>
              </template>
              <button
                v-if="page === 'comments' && i.status === '已通过'"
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