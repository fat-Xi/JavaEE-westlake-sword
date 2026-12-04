// 仅在会议互动内设计问卷，不向会议创建表单注入投票。
let surveyDraft = null;
function emptyQuestion() {
  return {
    title: "",
    type: "SINGLE",
    required: true,
    min: 1,
    max: 1,
    options: ["", ""],
  };
}
function updateQuestion(i, key, value) {
  const q = surveyDraft.questions[i];
  q[key] = value;
  if (key === "type" && value === "SINGLE") q.min = q.max = 1;
  if (key === "type") render();
}
function addQuestion() {
  if (surveyDraft.questions.length >= 30) return toast("最多30题");
  surveyDraft.questions.push(emptyQuestion());
  render();
}
function removeQuestion(i) {
  if (surveyDraft.questions.length <= 1) return toast("至少保留一道题");
  surveyDraft.questions.splice(i, 1);
  render();
}
function editOption(i, j, value) {
  surveyDraft.questions[i].options[j] = value;
}
function addOption(i) {
  const q = surveyDraft.questions[i];
  if (q.options.length >= 26) return toast("最多26个选项");
  q.options.push("");
  render();
}
function removeOption(i, j) {
  const q = surveyDraft.questions[i];
  if (q.options.length <= 2) return toast("至少两个选项");
  q.options.splice(j, 1);
  q.max = Math.min(q.max, q.options.length);
  q.min = Math.min(q.min, q.max);
  render();
}
pollPage = function (m) {
  if (!surveyDraft || surveyDraft.meeting !== m.id)
    surveyDraft = {
      meeting: m.id,
      title: "",
      starts: m.starts.slice(0, 16),
      ends: "",
      releaseMode: "AUTO",
      questions: [emptyQuestion()],
    };
  const d = surveyDraft;
  return `<div class="interactive-layout"><section class="panel"><h2>发布投票问卷</h2><p class="muted">整份问卷提交管理员审核，通过后立即开放。</p><form onsubmit="submitPoll(event)"><label>投票标题<input value="${esc(d.title)}" maxlength="120" required oninput="surveyDraft.title=this.value"></label><label style="margin-top:18px">截止时间<input type="datetime-local" value="${esc(d.ends)}" max="${esc(m.ends.slice(0, 16))}" required onchange="surveyDraft.ends=this.value"></label><p class="muted">提交即申请发布，管理员审核通过后自动上线。</p>${d.questions.map((q, i) => `<article class="review-item"><div class="row"><h3>问题 ${i + 1}</h3><button type="button" onclick="removeQuestion(${i})" ${d.questions.length === 1 ? "disabled" : ""}>删除问题</button></div><label>问题标题<input value="${esc(q.title)}" required maxlength="120" oninput="updateQuestion(${i},'title',this.value)"></label><div class="form-grid"><label>题型<select onchange="updateQuestion(${i},'type',this.value)"><option value="SINGLE" ${q.type === "SINGLE" ? "selected" : ""}>单选</option><option value="MULTI" ${q.type === "MULTI" ? "selected" : ""}>多选</option></select></label><label>填写要求<select onchange="updateQuestion(${i},'required',this.value==='true')"><option value="true" ${q.required ? "selected" : ""}>必填</option><option value="false" ${!q.required ? "selected" : ""}>选填</option></select></label></div>${q.options.map((o, j) => `<div class="row" style="gap:10px;margin:10px 0"><strong>${String.fromCharCode(65 + j)}.</strong><input aria-label="第${i + 1}题选项${String.fromCharCode(65 + j)}" value="${esc(o)}" required maxlength="120" oninput="editOption(${i},${j},this.value)"><button type="button" ${q.options.length <= 2 ? "disabled" : ""} onclick="removeOption(${i},${j})">删除</button></div>`).join("")}<button type="button" onclick="addOption(${i})">＋ 添加选项</button>${q.type === "MULTI" ? `<div class="form-grid"><label>至少选择<input type="number" min="1" max="${q.options.length}" value="${q.min}" required onchange="updateQuestion(${i},'min',Number(this.value))"></label><label>至多选择<input type="number" min="${q.min}" max="${q.options.length}" value="${q.max}" required onchange="updateQuestion(${i},'max',Number(this.value))"></label></div><small>选填题可不作答；作答时仍需满足选择数量。</small>` : ""}</article>`).join("")}<button type="button" onclick="addQuestion()">＋ 添加问题</button><div class="footer-actions"><small>时间必须在会议时间内</small><button class="primary">提交整份问卷审核</button></div></form></section><section class="panel"><h2>投票发布记录</h2>${m.polls.map((p) => `<article class="review-item"><div class="row"><h3>${esc(p.title)}</h3>${badge(p.status)}</div><p>${p.questions ? p.questions.length + " 道题" : esc(p.question)}</p><p>${time(p.starts)} — ${time(p.ends)}</p>${p.reason ? `<p class="notice">${esc(p.reason)}</p>` : ""}${p.status === "待审核" ? `<button onclick="withdrawInteraction('polls',${p.id})">撤销审核</button>` : p.status === "已通过" && p.release_mode === "MANUAL" && !p.enabled ? `<button class="primary" onclick="releasePoll(${p.surveyId || p.id},${!!p.surveyId})">手动开放</button>` : ""}${p.questions ? `<details><summary>查看问卷内容</summary>${p.questions.map((q) => `<h4>${esc(q.title)} · ${q.required ? "必填" : "选填"} · ${q.type === "MULTI" ? "多选" : "单选"}</h4>${q.options.map((o, j) => `<p>${String.fromCharCode(65 + j)}. ${esc(o)}</p>`).join("")}`).join("")}</details>` : ""}</article>`).join("") || '<p class="empty">暂无投票记录</p>'}</section></div>`;
};
submitPoll = function (e) {
  e.preventDefault();
  const m = active(),
    d = surveyDraft;
  d.starts = m.starts;
  d.releaseMode = "AUTO";
  if (
    new Date(d.starts) < new Date(m.starts) ||
    new Date(d.ends) > new Date(m.ends) ||
    new Date(d.ends) <= new Date()
  )
    return toast("投票时间须在会议时间内");
  action(async () => {
    d.starts = m.starts;
    d.releaseMode = "AUTO";
    await request(
      `/exhibitor/meetings/${selected}/interactions/POLL`,
      "POST",
      d,
    );
    surveyDraft = null;
    await reload();
    render();
    toast("整份问卷已提交审核");
  });
};
function releasePoll(id, survey) {
  action(async () => {
    await request(
      `/exhibitor/meetings/${selected}/${survey ? "surveys" : "polls"}/${id}/release`,
      "POST",
    );
    await reload();
    render();
    toast("投票已开放");
  });
}

const surveyDetail = detailContent;
detailContent = function (m, preview) {
  if (detailTab !== 5) return surveyDetail(m, preview);
  const surveys = m.polls.filter((p) => p.surveyId);
  const old = surveyDetail(
    { ...m, polls: m.polls.filter((p) => !p.surveyId) },
    preview,
  );
  return (
    (m.polls.some((p) => !p.surveyId) ? old : "") +
      surveys
        .map(
          (v) =>
            `<section class="section-block"><h2>${esc(v.title)}</h2><small>${v.people || 0} 人已提交</small>${v.questions.map((q, i) => `<article class="review-item"><h3>${i + 1}. ${esc(q.title)}</h3><small>${q.type === "MULTI" ? "多选" : "单选"} · ${q.required ? "必填" : "选填"} · 选择 ${q.min} 至 ${q.max} 项</small>${q.options.map((o, j) => `<div class="row"><span>${String.fromCharCode(65 + j)}. ${esc(o)}</span><strong>${q.totals?.[j] || 0} 票</strong></div>`).join("")}</article>`).join("")}</section>`,
        )
        .join("") || '<div class="empty">暂无已发布投票</div>'
  );
};

// 过滤签到议程时保留原数组索引，确保核销申请仍对应正确议程。
const filteredCheckBase = checkPage;
checkPage = function (m) {
  if (!m.talks.length)
    return '<section class="panel"><h2>发布议程签到</h2><p class="empty">当前会议没有可发布签到的议程。</p></section>';
  const options = m.talks
    .map((t, i) => ({ t, i }))
    .filter(({ t }) => new Date(t.ends) > new Date());
  let html = filteredCheckBase(m);
  const start = html.indexOf('<form onsubmit="submitCheck(event)">'),
    end = html.indexOf("</form>", start) + 7;
  if (!options.length)
    return (
      html.slice(0, start) +
      '<p class="empty">所有议程均已结束，暂无可发布的签到。</p>' +
      html.slice(end)
    );
  const first = options[0].t;
  const form = `<form onsubmit="submitCheck(event)"><label>对应议程<select name="talk" onchange="checkTimes(this.value)">${options.map(({ t, i }) => `<option value="${i}">${esc(t.title)} · ${time(t.starts)}</option>`).join("")}</select></label><div class="hint" id="talk-info">${esc(first.room)} · ${time(first.starts)} — ${time(first.ends)}</div><div class="form-grid"><label>签到开始时间<input name="starts" type="datetime-local" value="${esc(first.starts.slice(0, 16))}" required></label><label>签到结束时间<input name="ends" type="datetime-local" value="${esc(first.ends.slice(0, 16))}" required></label></div><p class="muted">仅显示未结束议程；时间应在议程开始前2小时至结束之间。</p><button class="primary">提交签到审核</button></form>`;
  return html.slice(0, start) + form + html.slice(end);
};
