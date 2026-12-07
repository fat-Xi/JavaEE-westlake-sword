<script setup>
import { useExhibitorWorkspace } from "../composables/use-exhibitor-workspace";

const {
  interactionTab,
  activeMeeting,
  checkOptions,
  checkForm,
  surveyDraft,
  unread,
  time,
  badgeClass,
  checkTimes,
  submitCheck,
  showCheck,
  withdrawInteraction,
  addQuestion,
  removeQuestion,
  addOption,
  removeOption,
  updateQuestionType,
  submitSurvey,
  releasePoll,
  submitAnswer,
  go,
} = useExhibitorWorkspace();
</script>

<template>
  <div v-if="activeMeeting">
    <div class="heading">
      <div>
        <button class="link" @click="go('detail')">← {{ activeMeeting.title }}</button>
        <h1>让互动，成为会议的一部分。</h1>
        <p>所有发布内容须经审核，审核通过后才会同步给参会者。</p>
      </div>
    </div>
    <nav class="tabs">
      <button :class="{ active: interactionTab === 0 }" @click="interactionTab = 0">发布签到</button>
      <button :class="{ active: interactionTab === 1 }" @click="interactionTab = 1">发布投票</button>
      <button :class="{ active: interactionTab === 2, dot: unread(activeMeeting) }" @click="interactionTab = 2">回答问题{{ unread(activeMeeting) ? ' · ' + unread(activeMeeting) : '' }}</button>
    </nav>

    <div v-if="interactionTab === 0" class="interactive-layout">
      <section class="panel">
        <template v-if="!activeMeeting.talks.length">
          <h2>发布议程签到</h2>
          <p class="empty">当前会议没有可发布签到的议程。</p>
        </template>
        <template v-else>
          <div class="section-title">
            <h2>发布议程签到</h2>
            <p>发布签到场次，审核后开放个人签到码，由工作人员扫码核销。</p>
          </div>
          <form v-if="checkOptions.length" @submit.prevent="submitCheck()">
            <label>对应议程
              <select v-model="checkForm.talk" @change="checkTimes()">
                <option v-for="({ t, i }) in checkOptions" :key="i" :value="i">{{ t.title }} · {{ time(t.starts) }}</option>
              </select>
            </label>
            <div class="hint">{{ activeMeeting.talks[checkForm.talk]?.room }} · {{ time(activeMeeting.talks[checkForm.talk]?.starts) }} — {{ time(activeMeeting.talks[checkForm.talk]?.ends) }}</div>
            <div class="form-grid">
              <label>签到开始时间<input type="datetime-local" v-model="checkForm.starts" required /></label>
              <label>签到结束时间<input type="datetime-local" v-model="checkForm.ends" required /></label>
            </div>
            <p class="muted">仅显示未结束议程；时间应在议程开始前2小时至结束之间。</p>
            <div class="footer-actions"><small>审批前不会生成可用入口</small><button class="primary">提交签到审核</button></div>
          </form>
          <p v-else class="empty">所有议程均已结束，暂无可发布的签到。</p>
        </template>
      </section>
      <section class="panel">
        <h2>签到发布记录</h2>
        <article v-for="c in activeMeeting.checks" :key="c.id" class="review-item">
          <div class="row"><h3>{{ activeMeeting.talks[c.talk]?.title }}</h3><span class="badge" :class="badgeClass(c.status)">{{ c.status }}</span></div>
          <p>{{ time(c.starts) }} — {{ time(c.ends) }}</p>
          <p v-if="c.status === '已通过'">已签到 {{ c.count || 0 }} 人 · 预计 {{ activeMeeting.capacity }} 人</p>
          <button v-if="c.status === '已通过'" @click="showCheck(c)">签到入口与结果</button>
          <button v-else-if="c.status === '待审核'" @click="withdrawInteraction('checks', c.id)">撤销审核</button>
          <small v-else>已退出审核队列，可重新发布</small>
        </article>
        <div v-if="!activeMeeting.checks.length" class="empty">暂无发布记录</div>
      </section>
    </div>

    <div v-else-if="interactionTab === 1" class="interactive-layout">
      <section class="panel">
        <h2>发布投票问卷</h2>
        <p class="muted">整份问卷提交管理员审核，通过后立即开放。</p>
        <form @submit.prevent="submitSurvey()">
          <label>投票标题<input v-model="surveyDraft.title" maxlength="120" required /></label>
          <label style="margin-top: 18px">截止时间<input type="datetime-local" v-model="surveyDraft.ends" :max="activeMeeting.ends.slice(0, 16)" required /></label>
          <p class="muted">提交即申请发布，管理员审核通过后自动上线。</p>
          <article v-for="(q, i) in surveyDraft.questions" :key="i" class="review-item">
            <div class="row">
              <h3>问题 {{ i + 1 }}</h3>
              <button type="button" :disabled="surveyDraft.questions.length === 1" @click="removeQuestion(i)">删除问题</button>
            </div>
            <label>问题标题<input v-model="q.title" required maxlength="120" /></label>
            <div class="form-grid">
              <label>题型
                <select v-model="q.type" @change="updateQuestionType(i)">
                  <option value="SINGLE">单选</option>
                  <option value="MULTI">多选</option>
                </select>
              </label>
              <label>填写要求
                <select v-model="q.required">
                  <option :value="true">必填</option>
                  <option :value="false">选填</option>
                </select>
              </label>
            </div>
            <div v-for="(o, j) in q.options" :key="j" class="row" style="gap: 10px; margin: 10px 0">
              <strong>{{ String.fromCharCode(65 + j) }}.</strong>
              <input :aria-label="'第' + (i + 1) + '题选项' + String.fromCharCode(65 + j)" v-model="q.options[j]" required maxlength="120" />
              <button type="button" :disabled="q.options.length <= 2" @click="removeOption(i, j)">删除</button>
            </div>
            <button type="button" @click="addOption(i)">＋ 添加选项</button>
            <template v-if="q.type === 'MULTI'">
              <div class="form-grid">
                <label>至少选择<input type="number" min="1" :max="q.options.length" v-model.number="q.min" required /></label>
                <label>至多选择<input type="number" :min="q.min" :max="q.options.length" v-model.number="q.max" required /></label>
              </div>
              <small>选填题可不作答；作答时仍需满足选择数量。</small>
            </template>
          </article>
          <button type="button" @click="addQuestion()">＋ 添加问题</button>
          <div class="footer-actions"><small>时间必须在会议时间内</small><button class="primary">提交整份问卷审核</button></div>
        </form>
      </section>
      <section class="panel">
        <h2>投票发布记录</h2>
        <article v-for="p in activeMeeting.polls" :key="p.id" class="review-item">
          <div class="row"><h3>{{ p.title }}</h3><span class="badge" :class="badgeClass(p.status)">{{ p.status }}</span></div>
          <p>{{ p.questions ? p.questions.length + ' 道题' : p.question }}</p>
          <p>{{ time(p.starts) }} — {{ time(p.ends) }}</p>
          <p v-if="p.reason" class="notice">{{ p.reason }}</p>
          <button v-if="p.status === '待审核'" @click="withdrawInteraction('polls', p.id)">撤销审核</button>
          <button v-else-if="p.status === '已通过' && p.release_mode === 'MANUAL' && !p.enabled" class="primary" @click="releasePoll(p.surveyId || p.id, !!p.surveyId)">手动开放</button>
          <details v-if="p.questions">
            <summary>查看问卷内容</summary>
            <template v-for="(q, i) in p.questions" :key="i">
              <h4>{{ q.title }} · {{ q.required ? '必填' : '选填' }} · {{ q.type === 'MULTI' ? '多选' : '单选' }}</h4>
              <p v-for="(o, j) in q.options" :key="j">{{ String.fromCharCode(65 + j) }}. {{ o }}</p>
            </template>
          </details>
        </article>
        <p v-if="!activeMeeting.polls.length" class="empty">暂无投票记录</p>
      </section>
    </div>

    <section v-else class="panel">
      <div class="section-title row">
        <div>
          <h2>让每个疑问，都得到回应。</h2>
          <p>{{ unread(activeMeeting) }} 条新问题待回答；回复审核通过后公开展示。</p>
        </div>
      </div>
      <article v-for="q in activeMeeting.questions" :key="q.id" class="review-item">
        <div class="row">
          <div>
            <small>{{ q.name }} · {{ q.time }} · {{ activeMeeting.talks[q.talk]?.title }}</small>
            <h3 style="margin-top: 8px">{{ q.body }}</h3>
          </div>
          <span class="badge" :class="badgeClass(q.status)">{{ q.status }}</span>
        </div>
        <form v-if="q.status === '待回答'" @submit.prevent="submitAnswer(q.id)">
          <textarea v-model="q.answer" required placeholder="给参会者一个清晰、具体的回答…" style="margin-top: 18px"></textarea>
          <div class="actions" style="justify-content: flex-end; margin-top: 12px"><button class="primary">提交回答审核</button></div>
        </form>
        <template v-else>
          <p class="pre">{{ q.answer }}</p>
          <button v-if="q.status === '待审核'" @click="withdrawInteraction('questions', q.id)">撤销审核</button>
          <small v-else>该回答已对参会者展示</small>
        </template>
      </article>
    </section>
  </div>
</template>