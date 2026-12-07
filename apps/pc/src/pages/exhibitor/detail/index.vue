<script setup>
import { useExhibitorWorkspace } from "../composables/use-exhibitor-workspace";

const {
  previewing,
  displayMeeting,
  slides,
  slidePosition,
  slidePaused,
  badgeClass,
  signatureNotes,
  time,
  moveSlide,
  chooseSlide,
  go,
  backToEditor,
  tabs,
  detailTab,
  selectDetail,
  editMeeting,
  withdrawMeeting,
  unread,
  openInteraction,
  agendaStatus,
  toggleAgenda,
  toggleMap,
  mapShown,
  liveMedia,
  materialFilter,
  profile,
  normalPolls,
  approvedNormalPolls,
  surveyPolls,
  pollTotal,
  pollValue,
  pollPercent,
} = useExhibitorWorkspace();
</script>

<template>
  <div v-if="displayMeeting">
    <div v-if="previewing" class="preview-band">
      <span>效果预览 · 与参会者会议页面同步</span>
      <button @click="backToEditor()">← 返回修改</button>
    </div>
    <button v-else class="link" @click="go('home')">← 我发布的会议</button>

    <div class="meeting-stage">
      <section class="event-carousel" aria-label="会议轮播" @mouseenter="slidePaused = true" @mouseleave="slidePaused = false" @focusin="slidePaused = true" @focusout="slidePaused = false">
        <article
          v-for="(s, i) in slides"
          :key="i"
          tabindex="0"
          role="button"
          :aria-label="s.title"
          @click="chooseSlide(i)"
          @keydown.enter="chooseSlide(i)"
          :class="['feature-slide', slidePosition(i, slides.length), 'tone-' + (s.target === 7 ? 2 : s.target)]"
        >
          <img v-if="s.image" class="slide-image" :src="s.image" :alt="'会议海报' + (i + 1)" />
          <template v-else-if="s.target === 7">
            <h2>{{ displayMeeting.status === '未开始' ? '期待与你相聚' : s.title }}</h2>
            <div class="wall-board" v-html="signatureNotes(displayMeeting.signatures || [])"></div>
          </template>
          <template v-else>
            <div class="slide-orbit"></div>
            <div class="slide-copy">
              <span class="eyebrow">WESTLAKE SUMMIT / {{ new Date(displayMeeting.starts).getFullYear() }}</span>
              <h1>{{ s.title }}</h1>
              <p>{{ s.target === 1 ? '安排你的参会之旅' : displayMeeting.place }}</p>
              <span v-if="s.target === 0" class="badge" :class="badgeClass(displayMeeting.status)">{{ displayMeeting.status }}</span>
              <p>{{ s.target === 1 ? '查看议程 ↓' : '查看活动详情 ↓' }}</p>
            </div>
          </template>
        </article>
        <button class="carousel-arrow left" aria-label="上一张" @click="moveSlide(-1)">‹</button>
        <button class="carousel-arrow right" aria-label="下一张" @click="moveSlide(1)">›</button>
      </section>
    </div>

    <div class="meeting-nav">
      <button v-for="(t, i) in tabs" :key="t" class="tab-button" :class="{ active: detailTab === i }" @click="selectDetail(i)">{{ t }}</button>
      <div class="actions">
        <template v-if="!previewing">
          <button v-if="displayMeeting.status === '已驳回'" class="primary" @click="editMeeting()">修改会议</button>
          <template v-else-if="displayMeeting.status !== '已结束'">
            <template v-if="['未开始', '待审核'].includes(displayMeeting.status)">
              <button class="primary" @click="editMeeting()">修改会议</button>
              <button v-if="displayMeeting.status === '待审核'" @click="withdrawMeeting()">撤销审核</button>
            </template>
            <button v-else class="teal" :class="{ dot: unread(displayMeeting) }" @click="openInteraction(0)">互动{{ unread(displayMeeting) ? ' · ' + unread(displayMeeting) : '' }}</button>
          </template>
        </template>
      </div>
    </div>

    <section :key="detailTab" class="panel detail-body screen-enter">
      <template v-if="detailTab === 0">
        <span class="eyebrow">ABOUT THE SUMMIT</span>
        <h2>{{ displayMeeting.title }}</h2>
        <p class="muted">{{ time(displayMeeting.starts) }} · {{ displayMeeting.place }} · 预计 {{ displayMeeting.capacity }} 人</p>
        <div class="feature-grid">
          <article v-for="f in displayMeeting.features" :key="f.title" class="feature"><h3>{{ f.title }}</h3><p>{{ f.body }}</p></article>
        </div>
        <p class="pre">{{ displayMeeting.content }}</p>
      </template>

      <template v-else-if="detailTab === 1">
        <h2>{{ displayMeeting.status === '未开始' ? '提前了解议程，安排参会计划。' : '把感兴趣的议程，加入日程。' }}</h2>
        <article v-for="(t, i) in displayMeeting.talks" :key="t.id || i" class="prototype-timeline">
          <div class="agenda-time"><b>{{ t.starts.slice(11, 16) }}</b><br /><small>— {{ t.ends.slice(11, 16) }}</small></div>
          <div>
            <span class="badge">{{ agendaStatus(t) }}</span>
            <h3>{{ t.title }}</h3>
            <p>{{ t.room }} · 嘉宾：{{ t.speaker }} · {{ t.tags }}</p>
            <div class="actions">
              <button @click="toggleAgenda(i)">{{ t.saved ? '✓ 已加入日程' : '＋ 加入日程' }}</button>
              <button @click="toggleMap(i)">{{ mapShown[i] ? '收起地图 ↑' : '地图导航 ↗' }}</button>
            </div>
            <div class="agenda-map" v-show="mapShown[i]"></div>
          </div>
        </article>
      </template>

      <template v-else-if="detailTab === 2">
        <span class="eyebrow">LIVE &amp; REPLAY</span>
        <h2>不错过每一个精彩瞬间。</h2>
        <details v-for="t in displayMeeting.talks" :key="t.id" class="review-item">
          <summary>{{ t.title }} · {{ t.starts.slice(11, 16) }}</summary>
          <video v-if="liveMedia(displayMeeting, t).kind === 'video'" controls preload="none" style="width: 100%; max-height: 500px" :src="liveMedia(displayMeeting, t).url"></video>
          <iframe v-else-if="liveMedia(displayMeeting, t).kind === 'iframe'" :src="liveMedia(displayMeeting, t).url" :title="t.title" style="width: 100%; height: 460px; border: 0" sandbox="allow-scripts allow-same-origin allow-presentation" allowfullscreen referrerpolicy="no-referrer"></iframe>
          <div v-else class="empty">
            <h3>{{ liveMedia(displayMeeting, t).ended ? (t.had_live ? '回放待管理员发布' : '会议未开放直播，暂无回放') : liveMedia(displayMeeting, t).live ? '直播未开启' : '议程未开始，直播未开启' }}</h3>
          </div>
        </details>
      </template>

      <template v-else-if="detailTab === 3">
        <h2>从展台，到真实应用。</h2>
        <nav class="filters">
          <button v-for="s in ['展商介绍', '会议资讯', '成果展示']" :key="s" :class="{ active: materialFilter === s }" @click="materialFilter = s">{{ s }}</button>
        </nav>
        <template v-for="(x, i) in (displayMeeting.materials || []).filter((m) => m.type === materialFilter)" :key="i">
          <article class="review-item">
            <h3>{{ x.title }}</h3>
            <p>{{ x.product }}</p>
            <details>
              <summary>查看资料 ↗</summary>
              <img v-if="x.image" class="preview-attachment" :src="x.image" alt="资料图片" />
              <p class="pre">{{ x.body }}</p>
              <div v-for="(f, j) in x.files" :key="j" class="file-item">
                <span>▤ {{ f.name }} · {{ f.size }}</span>
                <a v-if="f.data" :download="f.name" :href="f.data">下载</a>
                <button v-else class="link" @click="ElMessage.info('演示附件名称；实际上传的本地文件可下载预览。')">演示附件</button>
              </div>
            </details>
          </article>
        </template>
        <div v-if="!(displayMeeting.materials || []).some((m) => m.type === materialFilter)" class="empty">暂无这类资料。</div>
      </template>

      <template v-else-if="detailTab === 4">
        <div class="interaction-feed">
          <div class="row">
            <h2>每个问题，都值得认真回答。</h2>
            <button v-if="displayMeeting.status === '进行中' && !previewing" class="teal" :class="{ dot: unread(displayMeeting) }" @click="openInteraction(2)">回答问题 · {{ unread(displayMeeting) }}</button>
          </div>
          <article v-for="q in displayMeeting.questions" :key="q.id" class="comment-card">
            <span class="avatar">{{ q.name.slice(0, 1) }}</span>
            <div>
              <strong>{{ q.name }}</strong>
              <small>　{{ q.time }} · {{ (displayMeeting.talks || [])[q.talk]?.title }}</small>
              <p>{{ q.body }}</p>
              <span class="badge" :class="badgeClass(q.status)">{{ q.status }}</span>
              <p v-if="q.answer" class="reply">展商回复：{{ q.answer }}{{ q.status === '待审核' ? '（审核通过后公开）' : '' }}</p>
            </div>
          </article>
          <div v-if="!displayMeeting.questions.length" class="empty">暂无会议提问。</div>
        </div>
      </template>

      <template v-else-if="detailTab === 5">
        <template v-if="normalPolls.length">
          <template v-if="approvedNormalPolls.length">
            <template v-for="p in approvedNormalPolls" :key="p.id">
              <h2 class="poll-title">{{ p.title }}</h2>
              <small>{{ profile.nick }} · {{ time(p.ends) }} 截止 · {{ pollTotal(p) }} 人参与</small>
              <h3 style="margin-top: 25px">{{ p.question }}</h3>
              <div v-for="(o, i) in p.options" :key="i" class="result-option">
                <div class="row"><span>{{ o }}</span><strong>{{ pollValue(p, i) }} 票 · {{ pollPercent(p, i) }}%</strong></div>
                <progress :max="pollTotal(p) || 1" :value="pollValue(p, i)"></progress>
              </div>
              <p class="muted">展商查看统计结果，不参与投票。</p>
            </template>
          </template>
          <div v-else class="empty"><h3>暂无投票结果</h3><p>投票审核通过后将在这里展示选项与实时统计。</p></div>
        </template>
        <section v-for="v in surveyPolls" :key="v.id" class="section-block">
          <h2>{{ v.title }}</h2>
          <small>{{ v.people || 0 }} 人已提交</small>
          <article v-for="(q, i) in v.questions" :key="i" class="review-item">
            <h3>{{ i + 1 }}. {{ q.title }}</h3>
            <small>{{ q.type === 'MULTI' ? '多选' : '单选' }} · {{ q.required ? '必填' : '选填' }} · 选择 {{ q.min }} 至 {{ q.max }} 项</small>
            <div v-for="(o, j) in q.options" :key="j" class="row"><span>{{ String.fromCharCode(65 + j) }}. {{ o }}</span><strong>{{ q.totals?.[j] || 0 }} 票</strong></div>
          </article>
        </section>
        <div v-if="!normalPolls.length && !surveyPolls.length" class="empty">暂无已发布投票</div>
      </template>

      <template v-else-if="detailTab === 6 || detailTab === 7">
        <div class="interaction-feed">
          <h2>{{ detailTab === 7 ? '让相遇，留下回响。' : '在交流中，让观点碰撞。' }}</h2>
          <div v-if="detailTab === 7" class="wall-board" v-html="signatureNotes(displayMeeting.signatures || [])"></div>
          <article v-for="r in (detailTab === 7 ? displayMeeting.signatures : displayMeeting.comments) || []" :key="r.id" class="comment-card">
            <img class="avatar" :src="r.avatar || '/avatar.svg'" alt="头像" />
            <div>
              <strong>{{ r.nick }}</strong>
              <small>　{{ time(r.created) }}</small>
              <p v-if="detailTab === 7" :class="'font-' + (['sans', 'serif', 'hand', 'bold', 'round', 'brush'].includes(r.font) ? r.font : 'sans')">{{ r.body }}</p>
              <p v-else>{{ r.body }}</p>
              <span v-if="r.product" class="badge">{{ r.product }}</span>
            </div>
          </article>
          <div v-if="!((detailTab === 7 ? displayMeeting.signatures : displayMeeting.comments) || []).length" class="empty">暂无公开记录</div>
        </div>
      </template>
    </section>

    <details v-if="!previewing" style="margin-top: 20px">
      <summary class="muted">操作记录 · {{ (displayMeeting.log || []).length }} 条</summary>
      <p v-for="(l, i) in displayMeeting.log || []" :key="i" class="muted">{{ l.time }}　{{ l.text }}</p>
    </details>
  </div>
</template>