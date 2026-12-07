<script setup lang="ts">
import { onMounted } from "vue";

import { useTopicForum } from "./composables/use-topic-forum";
import "./base.css";

const {
  user,
  view,
  go,
  edit,
  topics,
  topic,
  filterTopic,
  sort,
  onSortChange,
  scope,
  toggleScope,
  queryInput,
  searchFeed,
  feed,
  when,
  open,
  openPost,
  withdraw,
  deletePost,
  page,
  totalPages,
  run,
  load,
  hotTopics,
  editorOpen,
  editing,
  events,
  uploadImages,
  removeImage,
  savePost,
  init,
} = useTopicForum();

onMounted(init);
</script>

<template>
  <div v-if="user" class="forum">
    <div class="row heading">
      <div>
        <span class="eyebrow">HUIXIANG · COMMUNITY</span>
        <h1>热点广场</h1>
        <p class="muted">分享参会见闻，交流行业观点。</p>
      </div>
      <button v-if="user.role !== 'ADMIN'" class="primary" @click="edit()">＋ 发布帖子</button>
    </div>

    <nav v-if="user.role === 'ADMIN'" class="tabs">
      <button :class="{ active: view === 'feed' }" @click="go('feed')">公开广场</button>
      <button :class="{ active: view === 'admin' }" @click="go('admin')">广场管理</button>
    </nav>

    <div class="layout">
      <div>
        <section class="panel">
          <form class="row" @submit.prevent="searchFeed">
            <input
              v-model="queryInput"
              name="q"
              style="flex: 1; min-width: 140px"
              placeholder="搜索标题或正文"
            />
            <button>搜索</button>
          </form>
          <div class="feed-filter">
            <div class="topic-buttons">
              <button :class="{ active: !topic }" @click="filterTopic(0)">全部话题</button>
              <button
                v-for="t in topics"
                :key="t.id"
                :class="{ active: topic === t.id }"
                @click="filterTopic(t.id)"
              >
                {{ t.name }}
              </button>
            </div>
            <div class="sort-buttons">
              <select aria-label="排序" v-model="sort" @change="onSortChange">
                <option value="latest">最新发布</option>
                <option value="hot">互动热度</option>
                <option value="recommend">为我推荐</option>
              </select>
              <button :class="{ active: scope === 'following' }" @click="toggleScope">
                只看关注
              </button>
            </div>
          </div>
          <small v-if="sort === 'recommend'"
            >根据兴趣标签与已读话题排序；没有记录时按最新发布展示。</small
          >
        </section>

        <article v-for="p in feed.rows" :key="p.id" class="post">
          <div class="row">
            <div class="author">
              <img class="avatar" :src="p.avatar || '/avatar.svg'" alt="头像" />
              <div>
                <strong>{{ p.nick }}</strong>
                <span v-if="p.author_role === 'EXHIBITOR'" class="badge">认证展商</span>
                <br /><small>{{ when(p.created) }}</small>
              </div>
            </div>
            <div>
              <span v-if="p.featured" class="tag">精选</span>
              <span
                v-if="p.pin_until && new Date(p.pin_until) > new Date()"
                class="tag"
                >置顶</span
              >
              <span class="tag">{{ p.topic }}</span>
            </div>
          </div>
          <h2>{{ p.title }}</h2>
          <p class="snippet">{{ p.body }}</p>
          <p v-if="p.event_id" class="linked-meeting">
            <span class="badge">关联会议</span>
            <button class="text" @click="open(p.event_id)">{{ p.event_title }} ↗</button>
          </p>
          <div class="images">
            <img
              v-for="(src, i) in p.images.slice(0, 3)"
              :key="i"
              :src="src"
              alt="帖子图片"
              loading="lazy"
            />
          </div>
          <div class="row">
            <small>{{ p.views }} 阅读账号 · {{ p.likes }} 点赞 · {{ p.comments }} 评论</small>
            <div class="actions">
              <button v-if="p.status === 'OPEN'" @click="openPost(p.id)">查看原文</button>
              <template v-if="Number(p.user_id) === user.id">
                <button v-if="p.status === 'PENDING' || p.editing" @click="withdraw(p.id)">
                  撤回审核
                </button>
                <button v-else @click="edit(p.id)">编辑</button>
                <button class="danger" @click="deletePost(p.id)">删除</button>
              </template>
            </div>
          </div>
        </article>

        <section v-if="!feed.rows.length" class="panel empty">
          暂无匹配内容，试试其他话题或关键词。
        </section>

        <div class="row">
          <button :disabled="page <= 1" @click="page--; run(load)">上一页</button>
          <small>{{ page }} / {{ totalPages }} · {{ feed.total }} 条</small>
          <button :disabled="page * 12 >= feed.total" @click="page++; run(load)">下一页</button>
        </div>
      </div>

      <aside class="sidebar">
        <section class="panel">
          <h3>近7天热门话题</h3>
          <template v-if="hotTopics.length">
            <p v-for="(t, i) in hotTopics" :key="t.id">
              <button class="text" @click="filterTopic(t.id)">{{ Number(i) + 1 }}. {{ t.name }}</button>
              <br /><small>{{ t.posts }} 帖子 · {{ t.likes }} 点赞 · {{ t.comments }} 评论</small>
            </p>
          </template>
          <p v-else class="muted">暂无热门话题，欢迎分享第一条内容。</p>
        </section>
      </aside>
    </div>

    <el-dialog
      v-model="editorOpen"
      :title="editing?.id ? '修改帖子' : '发布帖子'"
      width="min(760px, 95vw)"
    >
      <p class="muted">请勿发布未获授权的会议资料；内容将由管理员审核。</p>
      <form @submit.prevent="savePost">
        <label>
          标题
          <input v-model="editing.title" maxlength="120" required />
        </label>
        <label>
          正文
          <textarea v-model="editing.body" maxlength="10000" required></textarea>
        </label>
        <label>
          话题
          <select v-model="editing.topicId" required>
            <option v-for="t in topics" :key="t.id" :value="t.id">{{ t.name }}</option>
          </select>
        </label>
        <label>
          关联会议（可选）
          <select v-model="editing.eventId">
            <option value="">不关联会议</option>
            <option v-for="e in events" :key="e.id" :value="e.id">{{ e.title }}</option>
          </select>
        </label>
        <label>
          配图（最多6张，每张5MB以内）
          <input
            type="file"
            accept="image/png,image/jpeg"
            multiple
            @change="uploadImages"
          />
        </label>
        <div class="images form-images">
          <div v-for="(src, i) in editing.images" :key="i">
            <img :src="src" alt="已选配图" />
            <button type="button" @click="removeImage(i)">移除</button>
          </div>
        </div>
        <div class="row">
          <button type="button" @click="editorOpen = false">取消</button>
          <button class="primary">提交审核</button>
        </div>
      </form>
    </el-dialog>
  </div>
</template>