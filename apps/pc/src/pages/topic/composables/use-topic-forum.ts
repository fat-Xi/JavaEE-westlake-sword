import { computed, nextTick, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";

import { api } from "../../../api";
import { useAppContext } from "../../../composables/use-app-context";
import { forumTarget } from "../../../composables/use-session";

let forum: any = null;

function createTopicForum() {
  const route = useRoute();
  const router = useRouter();
  const { user, open } = useAppContext();

  const when = (v: any) =>
    v ? new Date(v).toLocaleString("zh-CN", { hour12: false }) : "";

  const topics = ref<any[]>([]);
  const events = ref<any[]>([]);
  const feed = ref<any>({ rows: [], total: 0 });
  const detail = ref<any>(null);
  const comments = ref<any>({ rows: [], total: 0 });
  const loadError = ref("");

  const page = ref(1);
  const commentPage = ref(1);
  const sort = ref("latest");
  const scope = ref("");
  const topic = ref(0);
  const query = ref("");
  const queryInput = ref("");
  const replyTo = ref<any>(null);
  const busy = ref(false);

  const editing = ref<any>({ title: "", body: "", images: [], topicId: null, eventId: "" });
  const editorOpen = ref(false);
  const commentBody = ref("");

  // 视图由路由派生：/topic/admin 为管理视图，其余为公开信息流。
  const view = computed(() =>
    router.currentRoute.value.name === "topic-admin" ? "admin" : "feed",
  );
  const admin = ref<any>({ stats: {}, pending: [], reports: [], topics: [] });
  const newTopicName = ref("");

  const hotTopics = computed(() =>
    topics.value
      .filter((t: any) => Number(t.posts) + Number(t.likes) + Number(t.comments) > 0)
      .slice(0, 8),
  );
  const totalPages = computed(() =>
    Math.max(1, Math.ceil(feed.value.total / 12)),
  );
  const pendingList = computed(() =>
    admin.value.pending.map((p: any) => {
      const d = p.draft || {
        title: p.title,
        body: p.body,
        images: p.images,
        topicId: p.topic_id,
        eventId: p.event_id,
      };
      return { id: p.id, nick: p.nick, isRevision: !!p.draft, draft: d };
    }),
  );

  async function run(work: () => Promise<void>) {
    if (busy.value) return;
    busy.value = true;
    try {
      await work();
    } catch (e: any) {
      ElMessage.error(e.message);
    } finally {
      busy.value = false;
    }
  }

  async function load() {
    topics.value = await api("/forum/topics");
    if (view.value === "admin") {
      admin.value = await api("/forum/admin");
    } else {
      feed.value = await api(
        `/forum/posts?page=${page.value}&sort=${sort.value}&scope=${scope.value}&topic=${topic.value}&q=${encodeURIComponent(query.value)}`,
      );
    }
  }

  // 帖子详情通过 /topic/post/:id 路由承载；openPost/openComment 只做路由跳转。
  function openPost(id: any) {
    router.push({ name: "topic-post", params: { id: String(id) } });
  }

  function openComment(postId: any, commentId: any) {
    router.push({
      name: "topic-post",
      params: { id: String(postId) },
      query: { comment: String(commentId) },
    });
  }

  async function loadPost(id: any) {
    await run(async () => {
      try {
        detail.value = await api("/forum/posts/" + id);
      } catch (e: any) {
        detail.value = null;
        loadError.value = e.message;
        return;
      }
      commentPage.value = 1;
      comments.value = await api(`/forum/posts/${id}/comments?page=1`);
      replyTo.value = null;
      window.scrollTo(0, 0);
    });
  }

  async function locateComment(postId: any, commentId: any) {
    await run(async () => {
      let pageNo = 1;
      while (pageNo <= Math.ceil(detail.value.comments / 20) + 1) {
        const data = await api(`/forum/posts/${postId}/comments?page=${pageNo}`);
        if (data.rows.some((c: any) => c.id === commentId)) {
          comments.value = data;
          commentPage.value = pageNo;
          await nextTick();
          const node = document.getElementById("comment-" + commentId);
          node?.scrollIntoView({ block: "center" });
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

  async function reloadComments() {
    await run(async () => {
      comments.value = await api(
        `/forum/posts/${detail.value.id}/comments?page=${commentPage.value}`,
      );
    });
  }

  async function sendComment() {
    const body = commentBody.value;
    await run(async () => {
      await api(`/forum/posts/${detail.value.id}/comments`, "POST", {
        body,
        parentId: replyTo.value,
      });
      replyTo.value = null;
      commentPage.value = 1;
      comments.value = await api(`/forum/posts/${detail.value.id}/comments`);
      commentBody.value = "";
      ElMessage.success("评论已发布");
    });
  }

  async function toggle(id: any, kind: string, enabled: boolean) {
    await run(async () => {
      await api(`/forum/posts/${id}/action`, "POST", { kind, enabled });
      if (kind === "HIDE") {
        detail.value = null;
        await load();
      } else if (detail.value) {
        detail.value = await api("/forum/posts/" + id);
      } else {
        await load();
      }
    });
  }

  async function relation(id: any, kind: string, enabled: boolean) {
    await run(async () => {
      if (kind === "BLOCK") {
        try {
          await ElMessageBox.confirm(
            "屏蔽后广场信息流不再显示该作者，可在我的记录中恢复。",
            "屏蔽作者",
          );
        } catch {
          return;
        }
      }
      await api(`/forum/authors/${id}/relation`, "POST", { kind, enabled });
      if (kind === "BLOCK") {
        detail.value = null;
        await load();
      } else if (detail.value) {
        detail.value.following = enabled;
      } else {
        await load();
      }
    });
  }

  async function share(id: any) {
    const url = location.origin + "/?forumPost=" + id;
    try {
      await navigator.clipboard.writeText(url);
      ElMessage.success("帖子链接已复制");
    } catch {
      await ElMessageBox.prompt("复制失败，请手动复制链接", "复制帖子链接", {
        inputValue: url,
      }).catch(() => {});
    }
  }

  async function report(id: any, commentId: any = null) {
    let reason = "";
    try {
      reason = (await ElMessageBox.prompt("请说明举报原因（最多200字）", "举报")).value;
    } catch {
      return;
    }
    if (!reason?.trim()) return;
    await run(async () => {
      await api(`/forum/posts/${id}/report`, "POST", { reason, commentId });
      ElMessage.success("举报已提交，等待管理员处理");
    });
  }

  async function deleteComment(id: any) {
    try {
      await ElMessageBox.confirm("删除自己的这条评论？", "删除评论");
    } catch {
      return;
    }
    await run(async () => {
      await api("/forum/comments/" + id, "DELETE");
      comments.value = await api(
        `/forum/posts/${detail.value.id}/comments?page=${commentPage.value}`,
      );
    });
  }

  async function withdraw(id: any) {
    await run(async () => {
      await api(`/forum/posts/${id}/withdraw`, "POST");
      await load();
      ElMessage.success("已撤回，可修改后重新提交");
    });
  }

  async function deletePost(id: any) {
    try {
      await ElMessageBox.confirm("删除帖子及其评论、收藏等关联展示？", "删除帖子");
    } catch {
      return;
    }
    await run(async () => {
      await api("/forum/posts/" + id, "DELETE");
      detail.value = null;
      await load();
    });
  }

  async function edit(id: any) {
    await run(async () => {
      if (id) {
        const data = await api("/forum/mine");
        const p = data.posts.find((x: any) => x.id === id);
        editing.value = {
          id,
          title: p.title,
          body: p.body,
          images: p.images,
          topicId: p.topic_id,
          eventId: p.event_id ?? "",
        };
      } else {
        editing.value = {
          title: "",
          body: "",
          images: [],
          topicId: topics.value[0]?.id,
          eventId: "",
        };
      }
      events.value = await api("/forum/events");
      editorOpen.value = true;
    });
  }

  function removeImage(i: number) {
    editing.value.images.splice(i, 1);
  }

  async function uploadImages(input: any) {
    const files = [...input.files];
    try {
      if (files.length + editing.value.images.length > 6) throw Error("最多6张图片");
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
        canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        bitmap.close();
        editing.value.images.push(canvas.toDataURL("image/jpeg", 0.85));
      }
    } catch (e: any) {
      ElMessage.error(e.message);
    } finally {
      input.value = "";
    }
  }

  async function savePost() {
    const data = {
      title: editing.value.title,
      body: editing.value.body,
      images: editing.value.images,
      topicId: Number(editing.value.topicId),
      eventId: editing.value.eventId ? Number(editing.value.eventId) : null,
    };
    await run(async () => {
      await api(
        "/forum/posts" + (editing.value.id ? "/" + editing.value.id : ""),
        editing.value.id ? "PUT" : "POST",
        data,
      );
      editorOpen.value = false;
      detail.value = null;
      await load();
      ElMessage.success("已提交审核");
    });
  }

  function searchFeed() {
    query.value = queryInput.value.trim();
    page.value = 1;
    run(load);
  }

  function filterTopic(id: any) {
    topic.value = id;
    page.value = 1;
    detail.value = null;
    run(load);
  }

  function onSortChange() {
    page.value = 1;
    run(load);
  }

  function toggleScope() {
    scope.value = scope.value ? "" : "following";
    page.value = 1;
    run(load);
  }

  function go(v: string) {
    detail.value = null;
    replyTo.value = null;
    page.value = 1;
    if (v === "admin") router.push({ name: "topic-admin" });
    else router.push({ name: "topic" });
  }

  async function review(id: any, pass: boolean) {
    let reason = "";
    if (!pass) {
      try {
        reason = (await ElMessageBox.prompt("请输入驳回原因", "驳回")).value;
      } catch {
        return;
      }
    }
    if (!pass && !reason?.trim()) return;
    await run(async () => {
      await api(`/forum/admin/posts/${id}/review`, "POST", { pass, reason });
      await load();
      ElMessage.success("审核完成，已通知作者");
    });
  }

  async function moderate(id: any, remove: boolean) {
    const data: any = { remove, reason: "", featured: false, pinUntil: null };
    if (remove) {
      try {
        data.reason = (await ElMessageBox.prompt("移除原因", "移除帖子")).value;
      } catch {
        return;
      }
      if (!data.reason?.trim()) return;
    } else {
      try {
        await ElMessageBox.confirm("设为精选？取消则为普通内容", "设为精选");
        data.featured = true;
      } catch {
        data.featured = false;
      }
      let days;
      try {
        days = (
          await ElMessageBox.prompt("置顶天数：0取消置顶，1至30天", "置顶", {
            inputValue: "0",
          })
        ).value;
      } catch {
        return;
      }
      const n = Number(days);
      if (!Number.isInteger(n) || n < 0 || n > 30) {
        ElMessage.error("请输入0至30");
        return;
      }
      if (n) {
        const d = new Date(Date.now() + n * 86400000);
        data.pinUntil = new Date(d.getTime() - d.getTimezoneOffset() * 60000)
          .toISOString()
          .slice(0, 19);
      }
    }
    await run(async () => {
      await api(`/forum/admin/posts/${id}/moderate`, "POST", data);
      detail.value = null;
      router.push({ name: "topic-admin" });
      await load();
    });
  }

  async function handleReport(id: any, remove: boolean) {
    let reason = "";
    try {
      reason = (await ElMessageBox.prompt("填写处理说明，将通知相关用户", "处理举报")).value;
    } catch {
      return;
    }
    if (!reason?.trim()) return;
    await run(async () => {
      await api(`/forum/admin/reports/${id}`, "POST", { remove, reason });
      await load();
    });
  }

  async function addTopic() {
    const name = newTopicName.value;
    await run(async () => {
      await api("/forum/admin/topics", "POST", { name, active: true });
      newTopicName.value = "";
      await load();
    });
  }

  async function topicState(name: string, active: boolean) {
    await run(async () => {
      await api("/forum/admin/topics", "POST", { name, active });
      await load();
    });
  }

  function closeDetail() {
    detail.value = null;
    loadError.value = "";
    replyTo.value = null;
    router.push({ name: "topic" });
  }

  function resetToFeed() {
    detail.value = null;
    loadError.value = "";
    replyTo.value = null;
    page.value = 1;
    commentPage.value = 1;
    sort.value = "latest";
    scope.value = "";
    topic.value = 0;
    query.value = "";
    queryInput.value = "";
    if (router.currentRoute.value.name !== "topic") {
      router.push({ name: "topic" });
    } else {
      run(load);
    }
  }

  // 消费 forumTarget 后由 init 主动清空，避免 closeDetail 回到 /topic 时重复定位残留目标。
  let targetHandled = false;

  async function init() {
    try {
      if (view.value === "admin") {
        await load();
        return;
      }
      if (router.currentRoute.value.name === "topic-post") {
        const id = Number(route.params.id);
        await loadPost(id);
        if (route.query.comment) await locateComment(id, Number(route.query.comment));
        return;
      }
      const t = forumTarget.value;
      if (t.editId) {
        await load();
        await edit(t.editId);
        targetHandled = true;
        forumTarget.value = {};
      } else if (t.postId) {
        targetHandled = true;
        forumTarget.value = {};
        if (t.commentId) openComment(t.postId, t.commentId);
        else openPost(t.postId);
      } else if (typeof route.query.forumPost === "string") {
        const id = Number(route.query.forumPost);
        if (Number.isInteger(id) && id > 0) {
          openPost(id);
        } else {
          await load();
        }
      } else {
        await load();
      }
    } catch (e: any) {
      loadError.value = e instanceof Error ? e.message : "加载失败";
    }
  }

  // showForum() 每次写入新对象：非空目标定位帖子/编辑，清空目标则回到默认信息流。
  watch(forumTarget, (t) => {
    if (targetHandled) {
      targetHandled = false;
      return;
    }
    if (t.postId || t.editId) init();
    else resetToFeed();
  });

  return {
    user,
    when,
    topics,
    events,
    feed,
    detail,
    comments,
    loadError,
    page,
    commentPage,
    sort,
    scope,
    topic,
    query,
    queryInput,
    replyTo,
    busy,
    editing,
    editorOpen,
    commentBody,
    view,
    admin,
    newTopicName,
    hotTopics,
    totalPages,
    pendingList,
    run,
    load,
    openPost,
    openComment,
    loadPost,
    locateComment,
    reloadComments,
    sendComment,
    toggle,
    relation,
    share,
    report,
    deleteComment,
    withdraw,
    deletePost,
    edit,
    removeImage,
    uploadImages,
    savePost,
    searchFeed,
    filterTopic,
    onSortChange,
    toggleScope,
    go,
    review,
    moderate,
    handleReport,
    addTopic,
    topicState,
    closeDetail,
    resetToFeed,
    init,
    open,
  };
}

export function useTopicForum() {
  if (!forum) forum = createTopicForum();
  return forum;
}