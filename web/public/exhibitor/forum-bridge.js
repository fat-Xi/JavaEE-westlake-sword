// 展商共享广场页面，保留既有展商导航和个人主页。
const forumBaseRender = render;
render = function () {
  forumBaseRender();
  $("#topnav").insertAdjacentHTML(
    "beforeend",
    `<button class="${page === "forum" ? "active" : ""}" onclick="go('forum')">热点广场</button>`,
  );
  if (page === "forum") {
    parent.postMessage({ type: "exhibitor-open-forum" }, location.origin);
    $("#app").innerHTML = "";
  }
  if (page === "profile") {
    parent.postMessage("exhibitor-open-profile", location.origin);
    $("#app").innerHTML = "";
  }
};
addEventListener("message", (e) => {
  if (e.origin !== location.origin || e.data?.type !== "forum-open-event")
    return;
  const m = meetings.find((m) => m.eventId === Number(e.data.id));
  if (m) {
    selected = m.id;
    go("detail");
  } else toast("这是其他展商的会议，可使用参会者账号查看公开会议详情。");
});
setTimeout(() => {
  const id = new URLSearchParams(parent.location.search).get("forumPost");
  if (id) {
    page = "forum";
    render();
    parent.postMessage(
      { type: "exhibitor-open-forum", postId: Number(id) },
      location.origin,
    );
  }
}, 1000);
