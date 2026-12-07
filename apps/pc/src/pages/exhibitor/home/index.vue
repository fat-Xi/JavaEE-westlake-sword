<script setup>
import { useExhibitorWorkspace } from "../composables/use-exhibitor-workspace";

const {
  meetings,
  profile,
  query,
  filter,
  filteredMeetings,
  newId,
  meetingType,
  badgeClass,
  unread,
  time,
  openMeeting,
  newMeeting,
} = useExhibitorWorkspace();
</script>

<template>
  <section class="heading">
    <div>
      <span class="eyebrow">YOUR EVENTS · YOUR IMPACT</span>
      <h1>让每一次相聚，产生价值。</h1>
      <p>你好，{{ profile.nick }}。在这里管理你的会议与交流。</p>
    </div>
    <button class="primary" @click="newMeeting()">＋ 发布新的会议</button>
  </section>
  <div class="metrics">
    <div><strong>{{ meetings.length }}</strong>场会议</div>
    <div><strong>{{ meetings.filter((m) => m.status === '进行中').length }}</strong>场进行中</div>
    <div><strong>{{ meetings.filter((m) => m.status === '待审核').length }}</strong>场待审核</div>
  </div>
  <div class="row">
    <h2>我发布的会议</h2>
    <input class="search" v-model="query" placeholder="搜索会议名称或地点" aria-label="搜索会议" />
  </div>
  <nav class="filters">
    <button v-for="s in ['全部', '进行中', '未开始', '待审核', '已结束']" :key="s" :class="{ active: filter === s }" @click="filter = s">{{ s }}</button>
  </nav>
  <div class="grid">
    <article v-for="(m, i) in filteredMeetings" :key="m.id" class="card" :class="{ 'new-card': newId === m.id }" :style="{ animationDelay: i * 45 + 'ms' }">
      <div class="cover" :class="'t' + (i % 3)" @click="openMeeting(m.id)">
        <img v-if="m.cover" :src="m.cover" alt="会议封面" />
        <template v-if="!m.cover || m.coverTitle || m.meetingType">
          <small>{{ meetingType(m) }} / {{ new Date(m.starts).getFullYear() }}</small>
          <span class="cover-caption">{{ m.coverTitle || meetingType(m) + ' · 新视野' }}</span>
        </template>
      </div>
      <div class="card-body">
        <span class="badge" :class="badgeClass(m.status)">{{ m.status }}</span>
        <span v-if="unread(m)" class="badge pending">{{ unread(m) }} 条待回答</span>
        <h3>{{ m.title || '未命名会议' }}</h3>
        <p>{{ time(m.starts).slice(0, 16) }} · {{ m.place }}</p>
        <div class="row">
          <small>{{ m.capacity }} 人 · {{ (m.talks || []).length }} 个议程</small>
          <button class="primary" @click="openMeeting(m.id)">查看会议 ↗</button>
        </div>
      </div>
    </article>
    <div v-if="!filteredMeetings.length" class="empty wide">
      <h3>没有匹配的会议</h3>
      <p>试试其他状态，或发布你的第一场会议。</p>
    </div>
  </div>
</template>