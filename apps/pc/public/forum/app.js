// 广场只渲染服务端数据；输出用户文本统一转义。
const $ = (s) => document.querySelector(s),
  esc = (v) =>
    String(v ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
let me,
  topics = [],
  events = [],
  feed = { rows: [], total: 0 },
  mine = {},
  admin = {},
  detail = null,
  comments = { rows: [], total: 0 },
  page = 1,
  commentPage = 1,
  sort = "latest",
  scope = "",
  topic = 0,
  query = "",
  view = new URLSearchParams(location.search).get("view") || "feed",
  replyTo = null,
  busy = false;
const status = {
  PENDING: "待审核",
  OPEN: "已公开",
  REJECTED: "已驳回",
  WITHDRAWN: "已撤回",
  DELETED: "已移除",
};
const when = (v) =>
  v ? new Date(v).toLocaleString("zh-CN", { hour12: false }) : "";
async function api(path, method = "GET", data) {
  const r = await fetch("/api" + path, {
    method,
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", "X-App-Request": "1" },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  const t = await r.text();
  let value = {};
  try {
    value = t ? JSON.parse(t) : {};
  } catch {}
  if (!r.ok) throw Error(value.message || "操作失败，请重试");
  return value;
}
function toast(s) {
  $("#toast").textContent = s;
  $("#toast").classList.add("show");
  setTimeout(() => $("#toast").classList.remove("show"), 3500);
}
async function run(work) {
  if (busy) return;
  busy = true;
  try {
    await work();
  } catch (e) {
    toast(e.message);
  } finally {
    busy = false;
  }
}
function avatar(p) {
  return `<img class="avatar" src="${esc(p.avatar || "/avatar.svg")}" alt="头像">`;
}
async function load() {
  topics = await api("/forum/topics");
  if (view === "mine") mine = await api("/forum/mine");
  else if (view === "admin") admin = await api("/forum/admin");
  else
    feed = await api(
      `/forum/posts?page=${page}&sort=${sort}&scope=${scope}&topic=${topic}&q=${encodeURIComponent(query)}`,
    );
  render();
}
function go(v) {
  view = v;
  detail = null;
  replyTo = null;
  page = 1;
  history.replaceState(null, "", location.pathname + "?view=" + v);
  run(load);
}
async function openPost(id) {
  await run(async () => {
    try {
      detail = await api("/forum/posts/" + id);
    } catch (e) {
      detail = null;
      $("#app").innerHTML =
        `<section class="panel empty"><h2>帖子暂不可查看</h2><p>${esc(e.message)}</p><button onclick="go('feed')">返回广场</button></section>`;
      return;
    }
    commentPage = 1;
    comments = await api(`/forum/posts/${id}/comments?page=1`);
    replyTo = null;
    render();
    history.replaceState(null, "", location.pathname + "?post=" + id);
    if (parent !== window)
      parent.postMessage({ type: "forum-scroll", top: 0 }, location.origin);
    else window.scrollTo(0, 0);
  });
}
function card(p, personal = false) {
  return `<article class="post"><div class="row"><div class="author">${avatar(p)}<div><strong>${esc(p.nick)}</strong> ${p.author_role === "EXHIBITOR" ? '<span class="badge">认证展商</span>' : ""}<br><small>${when(p.created)}</small></div></div><div>${p.featured ? '<span class="tag">精选</span>' : ""}${p.pin_until && new Date(p.pin_until) > new Date() ? '<span class="tag">置顶</span>' : ""} <span class="tag">${esc(p.topic)}</span></div></div><h2>${esc(p.title)}</h2><p class="snippet">${esc(p.body)}</p>${p.event_id ? `<p class="linked-meeting"><span class="badge">关联会议</span> <button class="text" onclick="openEvent(${p.event_id})">${esc(p.event_title)} ↗</button></p>` : ""}<div class="images">${p.images
    .slice(0, 3)
    .map((src) => `<img src="${esc(src)}" alt="帖子图片" loading="lazy">`)
    .join(
      "",
    )}</div>${personal ? `<p><span class="badge">${status[p.status]}</span> ${p.editing ? '<span class="tag">修改待审核，原文仍公开</span>' : ""}</p>${p.reason ? `<p class="notice">${esc(p.reason)}</p>` : ""}` : ""}<div class="row"><small>${p.views} 阅读账号 · ${p.likes} 点赞 · ${p.comments} 评论</small><div class="actions">${p.status === "OPEN" ? `<button onclick="openPost(${p.id})">查看原文</button>` : ""}${Number(p.user_id) === me.id ? `${p.status === "PENDING" || p.editing ? `<button onclick="withdraw(${p.id})">撤回审核</button>` : `<button onclick="edit(${p.id})">编辑</button>`}<button class="danger" onclick="deletePost(${p.id})">删除</button>` : ""}</div></div></article>`;
}
function nav() {
  return `<div class="row heading"><div><span class="eyebrow">HUIXIANG · COMMUNITY</span><h1>热点广场</h1><p class="muted">分享参会见闻，交流行业观点。</p></div>${me.role !== "ADMIN" ? '<button class="primary" onclick="edit()">＋ 发布帖子</button>' : ""}</div>${me.role === "ADMIN" ? `<nav class="tabs"><button onclick="go('feed')">公开广场</button><button onclick="go('admin')">广场管理</button></nav>` : ""}`;
}
function sidebar() {
  return `<aside class="sidebar"><section class="panel"><h3>近7天热门话题</h3>${
    topics
      .filter((t) => Number(t.posts) + Number(t.likes) + Number(t.comments) > 0)
      .slice(0, 8)
      .map(
        (t, i) =>
          `<p><button class="text" onclick="filterTopic(${t.id})">${i + 1}. ${esc(t.name)}</button><br><small>${t.posts} 帖子 · ${t.likes} 点赞 · ${t.comments} 评论</small></p>`,
      )
      .join("") || '<p class="muted">暂无热门话题，欢迎分享第一条内容。</p>'
  }</section></aside>`;
}
function render() {
  if (detail) return renderDetail();
  $("#app").innerHTML =
    nav() +
    (view === "admin"
      ? adminPage()
      : `<div class="layout"><div><section class="panel"><form class="row" onsubmit="event.preventDefault();searchFeed(this)"><input name="q" style="flex:1;min-width:140px" placeholder="搜索标题或正文" value="${esc(query)}"><button>搜索</button></form><div class="feed-filter"><div class="topic-buttons"><button class="${!topic ? "active" : ""}" onclick="filterTopic(0)">全部话题</button>${topics.map((t) => `<button class="${topic === t.id ? "active" : ""}" onclick="filterTopic(${t.id})">${esc(t.name)}</button>`).join("")}</div><div class="sort-buttons"><select aria-label="排序" onchange="sort=this.value;page=1;run(load)"><option value="latest" ${sort === "latest" ? "selected" : ""}>最新发布</option><option value="hot" ${sort === "hot" ? "selected" : ""}>互动热度</option><option value="recommend" ${sort === "recommend" ? "selected" : ""}>为我推荐</option></select><button class="${scope === "following" ? "active" : ""}" onclick="scope=scope?'':'following';page=1;run(load)">只看关注</button></div></div>${sort === "recommend" ? "<small>根据兴趣标签与已读话题排序；没有记录时按最新发布展示。</small>" : ""}</section>${feed.rows.map((p) => card(p)).join("") || '<section class="panel empty">暂无匹配内容，试试其他话题或关键词。</section>'}<div class="row"><button ${page <= 1 ? "disabled" : ""} onclick="page--;run(load)">上一页</button><small>${page} / ${Math.max(1, Math.ceil(feed.total / 12))} · ${feed.total} 条</small><button ${page * 12 >= feed.total ? "disabled" : ""} onclick="page++;run(load)">下一页</button></div></div>${sidebar()}</div>`);
}
function searchFeed(form) {
  query = form.q.value.trim();
  page = 1;
  run(load);
}
function filterTopic(id) {
  topic = id;
  view = "feed";
  page = 1;
  detail = null;
  run(load);
}
function renderDetail() {
  const p = detail;
  $("#app").innerHTML =
    `<button onclick="detail=null;run(load)">← 返回广场</button><article class="panel detail"><div class="row"><div class="author">${avatar(p)}<div><strong>${esc(p.nick)}</strong> ${p.author_role === "EXHIBITOR" ? '<span class="badge">认证展商</span>' : ""}<br><small>${when(p.created)}</small></div></div>${p.user_id !== me.id ? `<div class="actions"><button onclick="relation(${p.user_id},'FOLLOW',${!p.following})">${p.following ? "已关注" : "＋ 关注"}</button><button onclick="relation(${p.user_id},'BLOCK',true)">屏蔽作者</button></div>` : ""}</div><h1>${esc(p.title)}</h1><span class="tag">${esc(p.topic)}</span>${p.featured ? ' <span class="tag">精选</span>' : ""}<p class="body">${esc(p.body)}</p><div class="images">${p.images.map((src) => `<a href="${esc(src)}" target="_blank" rel="noopener"><img src="${esc(src)}" alt="帖子配图"></a>`).join("")}</div>${p.event_id ? `<section class="panel"><strong>关联会议：${esc(p.event_title)}</strong><p class="muted">会议服务仍受原报名审核限制。</p><button onclick="openEvent(${p.event_id})">查看会议 →</button></section>` : ""}<div class="actions"><button onclick="toggle(${p.id},'LIKE',${!p.liked})">${p.liked ? "♥ 已点赞" : "♡ 点赞"} ${p.likes}</button><button onclick="toggle(${p.id},'SAVE',${!p.saved})">${p.saved ? "已收藏" : "收藏"}</button><button onclick="share(${p.id})">分享</button><button onclick="report(${p.id})">举报</button><button onclick="toggle(${p.id},'HIDE',true)">不感兴趣</button>${me.role === "ADMIN" ? `<button onclick="moderate(${p.id},false)">精选 / 置顶</button><button class="danger" onclick="moderate(${p.id},true)">移除帖子</button>` : ""}</div></article><section class="panel"><div class="row"><h2>评论 · ${comments.total}</h2>${replyTo ? `<button onclick="replyTo=null;renderDetail()">取消回复</button>` : ""}</div>${me.role !== "ADMIN" ? `<form onsubmit="sendComment(event)"><label>${replyTo ? "回复评论#" + replyTo : "发表观点"}<textarea name="body" maxlength="500" required placeholder="友善交流，尊重不同观点"></textarea></label><button class="primary">发布评论</button></form>` : ""}${comments.rows.map((c) => `<article class="comment" id="comment-${c.id}"><div class="author">${avatar(c)}<div><strong>${esc(c.nick)}</strong><br><small>${when(c.created)}</small></div></div>${c.reply_to ? `<small>回复 ${esc(c.reply_to)}</small>` : ""}<p class="body">${esc(c.body)}</p><div class="actions"><button onclick="replyTo=${c.id};renderDetail()">回复</button><button onclick="report(${p.id},${c.id})">举报</button>${c.user_id === me.id ? `<button onclick="deleteComment(${c.id})">删除</button>` : ""}</div></article>`).join("") || '<p class="empty">还没有评论，来分享你的观点。</p>'}<div class="row"><button ${commentPage === 1 ? "disabled" : ""} onclick="commentPage--;reloadComments()">上一页</button><small>第 ${commentPage} 页</small><button ${commentPage * 20 >= comments.total ? "disabled" : ""} onclick="commentPage++;reloadComments()">下一页</button></div></section>`;
}
async function reloadComments() {
  await run(async () => {
    comments = await api(
      `/forum/posts/${detail.id}/comments?page=${commentPage}`,
    );
    renderDetail();
  });
}
async function sendComment(e) {
  e.preventDefault();
  const body = new FormData(e.target).get("body");
  await run(async () => {
    await api(`/forum/posts/${detail.id}/comments`, "POST", {
      body,
      parentId: replyTo,
    });
    replyTo = null;
    commentPage = 1;
    comments = await api(`/forum/posts/${detail.id}/comments`);
    renderDetail();
    toast("评论已发布");
  });
}
async function toggle(id, kind, enabled) {
  await run(async () => {
    await api(`/forum/posts/${id}/action`, "POST", { kind, enabled });
    if (kind === "HIDE") {
      detail = null;
      await load();
    } else if (detail) {
      detail = await api("/forum/posts/" + id);
      renderDetail();
    } else await load();
  });
}
async function relation(id, kind, enabled) {
  await run(async () => {
    if (
      kind === "BLOCK" &&
      !confirm("屏蔽后广场信息流不再显示该作者，可在我的记录中恢复。")
    )
      return;
    await api(`/forum/authors/${id}/relation`, "POST", { kind, enabled });
    if (kind === "BLOCK") {
      detail = null;
      await load();
    } else if (detail) {
      detail.following = enabled;
      renderDetail();
    } else await load();
  });
}
function openEvent(id) {
  parent.postMessage({ type: "forum-open-event", id }, location.origin);
}
async function share(id) {
  const url = location.origin + "/?forumPost=" + id;
  try {
    await navigator.clipboard.writeText(url);
    toast("帖子链接已复制");
  } catch {
    prompt("复制帖子链接", url);
  }
}
async function report(id, commentId = null) {
  const reason = prompt("请说明举报原因（最多200字）");
  if (!reason?.trim()) return;
  await run(async () => {
    await api(`/forum/posts/${id}/report`, "POST", { reason, commentId });
    toast("举报已提交，等待管理员处理");
  });
}
async function deleteComment(id) {
  if (!confirm("删除自己的这条评论？")) return;
  await run(async () => {
    await api("/forum/comments/" + id, "DELETE");
    comments = await api(
      `/forum/posts/${detail.id}/comments?page=${commentPage}`,
    );
    renderDetail();
  });
}
async function deleteMineComment(id) {
  if (!confirm("删除评论？")) return;
  await run(async () => {
    await api("/forum/comments/" + id, "DELETE");
    await load();
  });
}
async function withdraw(id) {
  await run(async () => {
    await api(`/forum/posts/${id}/withdraw`, "POST");
    await load();
    toast("已撤回，可修改后重新提交");
  });
}
async function deletePost(id) {
  if (!confirm("删除帖子及其评论、收藏等关联展示？")) return;
  await run(async () => {
    await api("/forum/posts/" + id, "DELETE");
    detail = null;
    await load();
  });
}
let editing = null;
async function edit(id) {
  await run(async () => {
    if (id) {
      const data = await api("/forum/mine");
      const p = data.posts.find((p) => p.id === id);
      editing = {
        id,
        title: p.title,
        body: p.body,
        images: p.images,
        topicId: p.topic_id,
        eventId: p.event_id,
      };
    } else
      editing = {
        title: "",
        body: "",
        images: [],
        topicId: topics[0]?.id,
        eventId: null,
      };
    events = await api("/forum/events");
    $("#editor").innerHTML =
      `<h2>${id ? "修改帖子" : "发布帖子"}</h2><p class="muted">请勿发布未获授权的会议资料；内容将由管理员审核。</p><form onsubmit="savePost(event)"><label>标题<input name="title" maxlength="120" required value="${esc(editing.title)}"></label><label>正文<textarea name="body" maxlength="10000" required>${esc(editing.body)}</textarea></label><label>话题<select name="topicId" required>${topics.map((t) => `<option value="${t.id}" ${Number(editing.topicId) === t.id ? "selected" : ""}>${esc(t.name)}</option>`).join("")}</select></label><label>关联会议（可选）<select name="eventId"><option value="">不关联会议</option>${events.map((e) => `<option value="${e.id}" ${Number(editing.eventId) === e.id ? "selected" : ""}>${esc(e.title)}</option>`).join("")}</select></label><label>配图（最多6张，每张5MB以内）<input type="file" accept="image/png,image/jpeg" multiple onchange="uploadImages(this)"></label><div id="form-images" class="images form-images"></div><div class="row"><button type="button" onclick="$('#editor').close()">取消</button><button class="primary">提交审核</button></div></form>`;
    drawImages();
    $("#editor").showModal();
  });
}
function drawImages() {
  $("#form-images").innerHTML = editing.images
    .map(
      (src, i) =>
        `<div><img src="${esc(src)}" alt="已选配图"><button type="button" onclick="editing.images.splice(${i},1);drawImages()">移除</button></div>`,
    )
    .join("");
}
async function uploadImages(input) {
  const files = [...input.files];
  try {
    if (files.length + editing.images.length > 6) throw Error("最多6张图片");
    for (const file of files) {
      if (
        !["image/png", "image/jpeg"].includes(file.type) ||
        file.size > 5 * 1024 * 1024
      )
        throw Error("请选择5MB以内的PNG/JPEG");
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      canvas
        .getContext("2d")
        .drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      editing.images.push(canvas.toDataURL("image/jpeg", 0.85));
    }
    drawImages();
  } catch (e) {
    toast(e.message);
  } finally {
    input.value = "";
  }
}
async function savePost(e) {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target)),
    data = {
      title: f.title,
      body: f.body,
      images: editing.images,
      topicId: Number(f.topicId),
      eventId: f.eventId ? Number(f.eventId) : null,
    };
  await run(async () => {
    await api(
      "/forum/posts" + (editing.id ? "/" + editing.id : ""),
      editing.id ? "PUT" : "POST",
      data,
    );
    $("#editor").close();
    view = "feed";
    detail = null;
    await load();
    toast("已提交审核");
  });
}
function adminPage() {
  const st = admin.stats;
  return `<section class="panel"><h2>广场运营</h2><div class="metrics">${[
    ["公开帖子", st.posts],
    ["发帖账号", st.authors],
    ["评论", st.comments],
    ["点赞", st.likes],
    ["收藏", st.saves],
    ["待处理举报", st.reports],
  ]
    .map(([n, v]) => `<div><small>${n}</small><strong>${v}</strong></div>`)
    .join(
      "",
    )}</div><h3>话题互动分布 · 最近7天</h3>${topics.map((t) => `<p>${esc(t.name)}：${t.posts} 帖子 / ${t.likes} 赞 / ${t.comments} 评论</p>`).join("")}</section><section class="panel"><h2>待审帖子 / 修订 · ${admin.pending.length}</h2>${
    admin.pending
      .map((p) => {
        const d = p.draft || {
          title: p.title,
          body: p.body,
          images: p.images,
          topicId: p.topic_id,
          eventId: p.event_id,
        };
        return `<article class="comment"><h3>${esc(d.title)} ${p.draft ? '<span class="tag">公开帖修改</span>' : ""}</h3><small>${esc(p.nick)} · 话题#${d.topicId} · ${d.eventId ? "关联会议#" + d.eventId : "不关联会议"}</small><p class="body">${esc(d.body)}</p><div class="images">${d.images.map((src) => `<img src="${esc(src)}" alt="待审核配图">`).join("")}</div><div class="actions"><button class="primary" onclick="review(${p.id},true)">通过并公开</button><button class="danger" onclick="review(${p.id},false)">驳回</button></div></article>`;
      })
      .join("") || '<p class="empty">暂无待审申请</p>'
  }</section><section class="panel"><h2>内容举报</h2>${admin.reports.map((r) => `<article class="comment"><strong>${esc(r.title)} ${r.comment_id ? "· 评论#" + r.comment_id : ""}</strong><p>${esc(r.reporter)}：${esc(r.reason)}</p>${r.comment_body ? `<p class="body">被举报评论：${esc(r.comment_body)}</p>` : ""}${r.status === "PENDING" ? `<div class="actions"><button onclick="openPost(${r.post_id})">查看内容</button><button onclick="handleReport(${r.id},false)">保留内容</button><button class="danger" onclick="handleReport(${r.id},true)">移除内容</button></div>` : `<small>已处理：${esc(r.decision)}</small>`}</article>`).join("") || '<p class="muted">暂无举报</p>'}</section><section class="panel"><h2>话题维护</h2><form class="row" onsubmit="addTopic(event)"><input name="name" maxlength="30" placeholder="新话题名称" required><button>新增话题</button></form>${admin.topics.map((t) => `<p>${esc(t.name)} · ${t.active ? "启用" : "停用"} <button onclick="topicState('${encodeURIComponent(t.name).replaceAll("'", "%27")}',${!t.active})">${t.active ? "停用" : "启用"}</button></p>`).join("")}</section>`;
}
async function review(id, pass) {
  const reason = pass ? "" : prompt("请输入驳回原因");
  if (!pass && !reason?.trim()) return;
  await run(async () => {
    await api(`/forum/admin/posts/${id}/review`, "POST", { pass, reason });
    await load();
    toast("审核完成，已通知作者");
  });
}
async function moderate(id, remove) {
  let data = { remove, reason: "", featured: false, pinUntil: null };
  if (remove) {
    data.reason = prompt("移除原因");
    if (!data.reason?.trim()) return;
  } else {
    data.featured = confirm("设为精选？取消则为普通内容");
    const days = prompt("置顶天数：0取消置顶，1至30天", "0");
    if (days === null) return;
    const n = Number(days);
    if (!Number.isInteger(n) || n < 0 || n > 30) return toast("请输入0至30");
    if (n) {
      const d = new Date(Date.now() + n * 86400000);
      data.pinUntil = new Date(d - d.getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 19);
    }
  }
  await run(async () => {
    await api(`/forum/admin/posts/${id}/moderate`, "POST", data);
    detail = null;
    view = "admin";
    await load();
  });
}
async function handleReport(id, remove) {
  const reason = prompt("填写处理说明，将通知相关用户");
  if (!reason?.trim()) return;
  await run(async () => {
    await api(`/forum/admin/reports/${id}`, "POST", { remove, reason });
    await load();
  });
}
async function addTopic(e) {
  e.preventDefault();
  await run(async () => {
    await api("/forum/admin/topics", "POST", {
      name: e.target.elements.namedItem("name").value,
      active: true,
    });
    await load();
  });
}
async function topicState(name, active) {
  await run(async () => {
    await api("/forum/admin/topics", "POST", {
      name: decodeURIComponent(name),
      active,
    });
    await load();
  });
}
(async () => {
  try {
    me = await api("/me");
    if (
      !["USER", "EXHIBITOR", "ADMIN"].includes(me.role) ||
      me.status !== "APPROVED"
    )
      throw Error("身份审核通过后可进入广场");
    topics = await api("/forum/topics");
    const id = Number(new URLSearchParams(location.search).get("post"));
    const params = new URLSearchParams(location.search);
    if (params.has("edit")) {
      await load();
      await edit(Number(params.get("edit")));
    } else if (id && params.has("comment"))
      await openComment(id, Number(params.get("comment")));
    else if (id) await openPost(id);
    else {
      if (view === "mine") view = "feed";
      await load();
    }
  } catch (e) {
    $("#app").innerHTML =
      `<section class="panel empty">${esc(e.message)}</section>`;
  }
})();

async function openComment(postId, commentId) {
  await openPost(postId);
  if (!detail) return;
  await run(async () => {
    let pageNo = 1;
    while (pageNo <= Math.ceil(detail.comments / 20) + 1) {
      const data = await api(`/forum/posts/${postId}/comments?page=${pageNo}`);
      if (data.rows.some((c) => c.id === commentId)) {
        comments = data;
        commentPage = pageNo;
        renderDetail();
        const node = document.getElementById("comment-" + commentId);
        if (parent !== window && node)
          parent.postMessage(
            {
              type: "forum-scroll",
              top: node.getBoundingClientRect().top + window.scrollY,
            },
            location.origin,
          );
        else node?.scrollIntoView({ block: "center" });
        node?.animate(
          [{ background: "#ece4ff" }, { background: "transparent" }],
          { duration: 1800, iterations: 2 },
        );
        break;
      }
      pageNo++;
    }
  });
}

// 内容、图片和换页高度变化同步到承载页，避免内层滚动条和固定空白区域。
if (parent !== window && new URLSearchParams(location.search).has("embedded")) {
  document.documentElement.classList.add("embedded-forum");
  let scheduled = false,
    lastHeight = 0;
  const measure = () => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      const node = document.querySelector("main");
      const h = Math.ceil(node.getBoundingClientRect().height);
      if (h !== lastHeight) {
        lastHeight = h;
        parent.postMessage(
          { type: "forum-height", height: h },
          location.origin,
        );
      }
    });
  };
  new ResizeObserver(measure).observe(document.querySelector("main"));
  addEventListener("load", measure);
  measure();
}
