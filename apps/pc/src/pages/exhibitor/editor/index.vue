<script setup>
import { onMounted } from "vue";

import { useExhibitorWorkspace } from "../composables/use-exhibitor-workspace";

const {
  steps,
  stepDescriptions,
  meetingTypeOptions,
  editor,
  step,
  editCategory,
  releaseIssue,
  releaseSteps,
  posterImages,
  time,
  stepTo,
  readImage,
  readPosters,
  movePoster,
  removePoster,
  openTalkDialog,
  removeTalk,
  openMaterialDialog,
  removeMaterial,
  preview,
  publish,
  newMeeting,
} = useExhibitorWorkspace();

onMounted(() => {
  if (!editor.value) newMeeting();
});
</script>

<template>
  <div v-if="editor">
    <div class="heading">
      <div>
        <span class="eyebrow">CREATE SOMETHING MEANINGFUL</span>
        <h1>{{ editor.id ? '修改会议' : '发布新的会议' }}</h1>
        <p>从一份想法，到一场值得参与的相聚。</p>
      </div>
    </div>
    <div class="editor">
      <aside class="sidebar">
        <button v-for="(s, i) in steps" :key="s" :class="{ active: step === i, 'preview-step': i === 4, 'publish-step': i === 5 }" @click="stepTo(i)">
          <span class="num">0{{ i + 1 }}</span>{{ s }}
        </button>
        <small>基础与详细信息必填<br />至少安排一个完整议程<br />审核通过后公开展示</small>
      </aside>
      <section class="panel screen-enter">
        <div class="section-title">
          <span class="eyebrow">STEP 0{{ step + 1 }}</span>
          <h2>{{ steps[step] }}</h2>
          <p>{{ stepDescriptions[step] }}</p>
        </div>

        <div v-if="step === 0" class="form-grid">
          <div class="upload" id="field-cover">
            <strong>封面图片 *</strong>
            <img v-if="editor.cover" :src="editor.cover" alt="封面预览" />
            <span v-else class="muted">＋ 选择本地图片</span>
            <input type="file" aria-label="封面图片" accept="image/png,image/jpeg,image/webp" @change="readImage($event, 'cover')" />
            <small>用于参会者首页卡片，建议横向图片。</small>
          </div>
          <div class="upload" id="field-poster">
            <strong>会议轮播海报 *</strong>
            <input type="file" multiple accept="image/png,image/jpeg,image/webp" aria-label="海报图片" @change="readPosters($event)" />
            <small>可分批添加1—8张，每张不超过5MB；按下列顺序展示在会议轮播中。</small>
            <div class="poster-list">
              <div v-for="(p, i) in posterImages(editor)" :key="i">
                <img :src="p" :alt="'海报' + (i + 1)" />
                <div class="actions">
                  <button type="button" :aria-label="'海报' + (i + 1) + '前移'" :disabled="i === 0" @click="movePoster(i, -1)">←</button>
                  <button type="button" :aria-label="'海报' + (i + 1) + '后移'" :disabled="i === posterImages(editor).length - 1" @click="movePoster(i, 1)">→</button>
                  <button type="button" @click="removePoster(i)">移除</button>
                </div>
              </div>
            </div>
          </div>
          <label id="field-coverTitle">封面标题（选填）<input maxlength="120" v-model="editor.coverTitle" placeholder="留空时显示：会议类型 · 新视野" /></label>
          <label>会议类型
            <select aria-label="会议类型" v-model="editor.meetingType">
              <option v-for="t in meetingTypeOptions" :key="t" :value="t">{{ t || '自动识别' }}</option>
            </select>
          </label>
          <label class="wide" id="field-title">会议标题 *<input v-model="editor.title" /></label>
          <label class="wide" id="field-place">会议地点 *<input v-model="editor.place" /></label>
          <label id="field-starts">开始时间 *<input type="datetime-local" v-model="editor.starts" /></label>
          <label id="field-ends">结束时间 *<input type="datetime-local" v-model="editor.ends" /></label>
          <label id="field-capacity">预计人数 *<input type="number" min="1" v-model="editor.capacity" /></label>
        </div>

        <div v-else-if="step === 1" class="form-grid">
          <label class="wide" id="field-content">会议介绍 *<textarea v-model="editor.content"></textarea></label>
          <div v-for="(f, i) in editor.features" :key="i" class="wide">
            <h3 style="margin: 15px 0">亮点 0{{ i + 1 }}</h3>
            <div class="form-grid">
              <label :id="'field-features-' + i + '-title'">亮点标题 *<input v-model="editor.features[i].title" /></label>
              <label :id="'field-features-' + i + '-body'">亮点说明 *<input v-model="editor.features[i].body" /></label>
            </div>
          </div>
        </div>

        <template v-else-if="step === 2">
          <div class="row">
            <h3>已添加 {{ editor.talks.length }} 个议程</h3>
            <button class="primary" @click="openTalkDialog(-1)">＋ 添加议程</button>
          </div>
          <div id="field-talks">
            <article v-for="(t, i) in editor.talks" :key="i" class="list-row">
              <span class="time">{{ t.starts.slice(11) }}</span>
              <div>
                <h3>{{ t.title }}</h3>
                <p>{{ time(t.starts) }} — {{ time(t.ends) }}<br />{{ t.room }} · 嘉宾：{{ t.speaker }}<br />{{ t.tags }}</p>
              </div>
              <div class="actions">
                <button @click="openTalkDialog(i)">修改</button>
                <button class="danger" @click="removeTalk(i)">删除</button>
              </div>
            </article>
            <div v-if="!editor.talks.length" class="empty">
              <h3>还没有安排议程</h3>
              <p>至少添加一个完整议程，才能预览和提交会议。</p>
            </div>
          </div>
        </template>

        <template v-else-if="step === 3">
          <nav class="tabs material-tabs">
            <button v-for="t in ['展商介绍', '会议资讯', '成果展示']" :key="t" :class="{ active: editCategory === t }" @click="editCategory = t">{{ t }} · {{ editor.materials.filter((m) => m.type === t).length }}</button>
          </nav>
          <div class="row">
            <h3>{{ editCategory }}</h3>
            <button class="primary" @click="openMaterialDialog(-1)">＋ 添加{{ editCategory }}</button>
          </div>
          <p class="muted">资料按所选分类展示在参会者的“展商内容”栏目，随会议一起审核。</p>
          <template v-for="(m, i) in editor.materials" :key="i">
            <article v-if="m.type === editCategory" class="list-row">
              <div>
                <span class="badge">{{ m.type }}</span>
                <h3>{{ m.title }}</h3>
                <p>{{ m.product }} · {{ m.files.length }} 个附件</p>
              </div>
              <div class="actions">
                <button @click="openMaterialDialog(i)">修改</button>
                <button @click="removeMaterial(i)">删除</button>
              </div>
            </article>
          </template>
          <div v-if="!editor.materials.some((m) => m.type === editCategory)" class="empty">该分类暂无资料，点击右侧按钮添加。</div>
        </template>

        <div v-else-if="step === 4" class="release">
          <div class="success-mark">{{ releaseIssue ? '…' : '✓' }}</div>
          <h2>{{ releaseIssue ? '还有信息需要完善' : '准备好让这场相聚发生了吗？' }}</h2>
          <p class="muted">会议与议程、资料将一并送审。</p>
          <div class="steps">
            <p v-for="(item, i) in releaseSteps" :key="i">
              <span class="check">{{ item.ok ? '✓' : '○' }}</span>{{ item.label }}<template v-if="item.label === '会议议程'"> · {{ editor.talks.length }} 个</template>
            </p>
          </div>
          <div v-if="editor.id && editor.status === '未开始'" class="notice">提交修改后会议将重新进入待审核，审核通过前不对参会者展示新版本。</div>
          <div class="actions" style="justify-content: center">
            <button @click="preview()">查看效果预览</button>
            <button class="primary" @click="publish()">{{ editor.id ? '提交修改并送审' : '发布会议并送审' }} →</button>
          </div>
          <p><small>待审核期间可以撤销审核；未提交修改不会保存。</small></p>
        </div>

        <div v-if="step < 4" class="footer-actions">
          <small>* 为必填项</small>
          <div class="actions">
            <button v-if="step > 0" @click="stepTo(step - 1)">上一步</button>
            <button class="primary" @click="stepTo(step + 1)">{{ step === 3 ? '效果预览 ↗' : '下一步 →' }}</button>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>