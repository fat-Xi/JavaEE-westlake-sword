<script setup lang="ts">
import { onMounted } from "vue";

import { useTopicForum } from "../composables/use-topic-forum";
import "../base.css";

const {
  user,
  loadError,
  closeDetail,
  detail,
  when,
  relation,
  open,
  toggle,
  share,
  report,
  moderate,
  comments,
  replyTo,
  sendComment,
  commentBody,
  commentPage,
  reloadComments,
  deleteComment,
  init,
} = useTopicForum();

onMounted(init);
</script>

<template>
  <div v-if="user" class="forum">
    <template v-if="loadError">
      <section class="panel empty">
        <h2>帖子暂不可查看</h2>
        <p>{{ loadError }}</p>
        <button @click="closeDetail">返回广场</button>
      </section>
    </template>

    <template v-else-if="detail">
      <button @click="closeDetail">← 返回广场</button>
      <article class="panel detail">
        <div class="row">
          <div class="author">
            <img class="avatar" :src="detail.avatar || '/avatar.svg'" alt="头像" />
            <div>
              <strong>{{ detail.nick }}</strong>
              <span v-if="detail.author_role === 'EXHIBITOR'" class="badge">认证展商</span>
              <br /><small>{{ when(detail.created) }}</small>
            </div>
          </div>
          <div v-if="detail.user_id !== user.id" class="actions">
            <button @click="relation(detail.user_id, 'FOLLOW', !detail.following)">
              {{ detail.following ? "已关注" : "＋ 关注" }}
            </button>
            <button @click="relation(detail.user_id, 'BLOCK', true)">屏蔽作者</button>
          </div>
        </div>
        <h1>{{ detail.title }}</h1>
        <span class="tag">{{ detail.topic }}</span>
        <span v-if="detail.featured" class="tag">精选</span>
        <p class="body">{{ detail.body }}</p>
        <div class="images">
          <a
            v-for="(src, i) in detail.images"
            :key="i"
            :href="src"
            target="_blank"
            rel="noopener"
          >
            <img :src="src" alt="帖子配图" />
          </a>
        </div>
        <section v-if="detail.event_id" class="panel">
          <strong>关联会议：{{ detail.event_title }}</strong>
          <p class="muted">会议服务仍受原报名审核限制。</p>
          <button @click="open(detail.event_id)">查看会议 →</button>
        </section>
        <div class="actions">
          <button @click="toggle(detail.id, 'LIKE', !detail.liked)">
            {{ detail.liked ? "♥ 已点赞" : "♡ 点赞" }} {{ detail.likes }}
          </button>
          <button @click="toggle(detail.id, 'SAVE', !detail.saved)">
            {{ detail.saved ? "已收藏" : "收藏" }}
          </button>
          <button @click="share(detail.id)">分享</button>
          <button @click="report(detail.id)">举报</button>
          <button @click="toggle(detail.id, 'HIDE', true)">不感兴趣</button>
          <template v-if="user.role === 'ADMIN'">
            <button @click="moderate(detail.id, false)">精选 / 置顶</button>
            <button class="danger" @click="moderate(detail.id, true)">移除帖子</button>
          </template>
        </div>
      </article>

      <section class="panel">
        <div class="row">
          <h2>评论 · {{ comments.total }}</h2>
          <button v-if="replyTo" @click="replyTo = null">取消回复</button>
        </div>
        <form v-if="user.role !== 'ADMIN'" @submit.prevent="sendComment">
          <label>
            {{ replyTo ? "回复评论#" + replyTo : "发表观点" }}
            <textarea
              v-model="commentBody"
              maxlength="500"
              required
              placeholder="友善交流，尊重不同观点"
            ></textarea>
          </label>
          <button class="primary">发布评论</button>
        </form>
        <template v-if="comments.rows.length">
          <article
            v-for="c in comments.rows"
            :key="c.id"
            class="comment"
            :id="'comment-' + c.id"
          >
            <div class="author">
              <img class="avatar" :src="c.avatar || '/avatar.svg'" alt="头像" />
              <div>
                <strong>{{ c.nick }}</strong><br /><small>{{ when(c.created) }}</small>
              </div>
            </div>
            <small v-if="c.reply_to">回复 {{ c.reply_to }}</small>
            <p class="body">{{ c.body }}</p>
            <div class="actions">
              <button @click="replyTo = c.id">回复</button>
              <button @click="report(detail.id, c.id)">举报</button>
              <button v-if="c.user_id === user.id" @click="deleteComment(c.id)">删除</button>
            </div>
          </article>
        </template>
        <p v-else class="empty">还没有评论，来分享你的观点。</p>
        <div class="row">
          <button :disabled="commentPage === 1" @click="commentPage--; reloadComments()">上一页</button>
          <small>第 {{ commentPage }} 页</small>
          <button
            :disabled="commentPage * 20 >= comments.total"
            @click="commentPage++; reloadComments()"
          >
            下一页
          </button>
        </div>
      </section>
    </template>
  </div>
</template>