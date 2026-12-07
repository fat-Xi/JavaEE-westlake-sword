<script setup>
import { onBeforeUnmount, onMounted } from "vue";

import { useExhibitorWorkspace } from "../../pages/exhibitor/composables/use-exhibitor-workspace";
import "../../pages/exhibitor/base.css";

const w = useExhibitorWorkspace();

const {
  page,
  go,
  newMeeting,
  profile,
  loadError,
  signOut,
  modal,
  modalOpen,
  modalTitle,
  activeMeeting,
  closeModal,
  saveTalk,
  saveMaterial,
  materialImage,
  addFiles,
  time,
  init,
  dispose,
} = w;

onMounted(init);
onBeforeUnmount(dispose);
</script>

<template>
  <div class="exhibitor-app">
    <header>
      <a class="brand" href="#" @click.prevent="go('home')"><img src="/logo.png" alt="会享" />会享<span>展商工作台</span></a>
      <nav>
        <button :class="{ active: ['home', 'detail', 'interaction'].includes(page) }" @click="go('home')">我发布的会议</button>
        <button :class="{ active: page === 'editor' }" @click="newMeeting()">发布新的会议</button>
        <button :class="{ active: page === 'ai' }" @click="go('ai')">AI 助手</button>
        <button @click="go('forum')">热点广场</button>
      </nav>
      <div class="account-group">
        <button class="account" @click="go('profile')">
          <span class="avatar">
            <img v-if="profile.avatar" :src="profile.avatar" alt="头像" />
            <template v-else>{{ profile.realName.slice(0, 1) }}</template>
          </span>
          <span>{{ profile.nick }}</span>
        </button>
        <button class="logout" @click="signOut()">退出</button>
      </div>
    </header>

    <main v-if="loadError" class="empty">{{ loadError }}</main>
    <router-view v-else />

    <el-dialog v-model="modalOpen" :title="modalTitle" width="min(740px, 94vw)">
      <template v-if="modal.kind === 'talk'">
        <form @submit.prevent="saveTalk()">
          <div class="form-grid">
            <label>议程标题 *<input v-model="modal.talk.title" required /></label>
            <label>会场 *<input v-model="modal.talk.room" required /></label>
            <label>开始时间 *<input type="datetime-local" v-model="modal.talk.starts" required /></label>
            <label>结束时间 *<input type="datetime-local" v-model="modal.talk.ends" required /></label>
            <label>嘉宾 *<input v-model="modal.talk.speaker" required /></label>
            <label>兴趣标签 *<input v-model="modal.talk.tags" required /></label>
          </div>
          <p class="muted">议程时间须在会议时间范围内；标签以顿号或逗号分隔。</p>
          <div class="footer-actions">
            <button type="button" @click="closeModal()">取消</button>
            <button class="primary">保存议程</button>
          </div>
        </form>
      </template>

      <template v-else-if="modal.kind === 'material' && modal.materialDraft">
        <form @submit.prevent="saveMaterial()">
          <div class="form-grid">
            <label>内容类型
              <select v-model="modal.materialDraft.type">
                <option v-for="x in ['展商介绍', '会议资讯', '成果展示']" :key="x" :value="x">{{ x }}</option>
              </select>
            </label>
            <label>标题 *<input v-model="modal.materialDraft.title" required /></label>
            <label class="wide">简介 / 产品说明<input v-model="modal.materialDraft.product" /></label>
            <label class="wide">正文 *<textarea v-model="modal.materialDraft.body" required></textarea></label>
            <label>配图<input type="file" accept="image/*" @change="materialImage($event)" />
              <span v-if="modal.materialDraft.image"><small>已选择图片，可重新上传替换</small></span>
            </label>
            <label>附件<input type="file" multiple @change="addFiles($event)" /><small>支持PDF、PPT、PPTX、DOCX、TXT，单个附件不超过2MB。</small></label>
          </div>
          <div v-for="(f, i) in modal.materialDraft.files" :key="i" class="file-item">
            <span>▤ {{ f.name }} <small>{{ f.size }}</small></span>
            <button type="button" class="link" @click="modal.materialDraft.files.splice(i, 1)">移除</button>
          </div>
          <div class="footer-actions">
            <button type="button" @click="closeModal()">取消</button>
            <button class="primary">保存资料</button>
          </div>
        </form>
      </template>

      <template v-else-if="modal.kind === 'check' && modal.check">
        <h3>{{ activeMeeting.talks[modal.check.talk]?.title }}</h3>
        <p>{{ time(modal.check.starts) }} — {{ time(modal.check.ends) }}</p>
        <div class="row">
          <div>
            <canvas id="attendance-qr"></canvas>
            <p><a id="qr-download" download="签到入口.png">下载签到入口码</a></p>
          </div>
          <div>
            <h1>{{ modal.check.count || 0 }}<small> / {{ activeMeeting.capacity }} 人</small></h1>
            <p>各议程签到人数由工作人员核销后统计</p>
          </div>
        </div>
        <p class="hint">展商发布签到，参会者出示个人码，由工作人员核销。</p>
      </template>
    </el-dialog>
  </div>
</template>