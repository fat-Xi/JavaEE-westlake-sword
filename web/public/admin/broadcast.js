// 管理员选择会议和议程，进入直播审查页面。
let broadcastEventId = "",
  broadcastTalkId = "";

function broadcast() {
  const meetings = raw.events ?? [];
  const talks = db.talks.filter(
    (talk) => String(talk.event) === broadcastEventId,
  );
  const talk = talks.find((row) => String(row.id) === broadcastTalkId);
  return (
    title("直播审查", "选择议程，查看举办方直播及已发布的回放。") +
    `<section class="panel broadcast-panel">
      <div class="form-grid">
        <label>会议
          <select onchange="broadcastEventId=this.value;broadcastTalkId='';render()">
            <option value="">选择会议</option>
            ${meetings.map((row) => `<option value="${row.id}" ${String(row.id) === broadcastEventId ? "selected" : ""}>${esc(row.title)}</option>`).join("")}
          </select>
        </label>
        <label>议程
          <select onchange="broadcastTalkId=this.value;render()" ${talks.length ? "" : "disabled"}>
            <option value="">选择议程</option>
            ${talks.map((row) => `<option value="${row.id}" ${String(row.id) === broadcastTalkId ? "selected" : ""}>${esc(row.title)}</option>`).join("")}
          </select>
        </label>
      </div>
      ${
        talk
          ? `<article class="item"><h2>${esc(talk.title)}</h2>
        <p class="muted">${fmt(talk.starts)} 至 ${fmt(talk.ends)} · ${stage(talk)}</p>
        <a href="/?live=${talk.id}" target="_top">进入直播审查</a>
        </article>`
          : `<p class="muted">${broadcastEventId && !talks.length ? "此会议暂无议程。" : "请选择议程。"}</p>`
      }
    </section>`
  );
}
