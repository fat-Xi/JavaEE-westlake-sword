import { ref, watch } from "vue";

export function useEndNotice(current) {
  const notice = ref("");
  let watched;

  watch(current, ({ talkId, sessionId, playing, ended, title }) => {
    if (watched && watched.talkId !== talkId) {
      watched = undefined;
      notice.value = "";
    }
    if (watched && (ended || watched.sessionId !== sessionId)) {
      if (document.fullscreenElement) {
        void document.exitFullscreen().catch(() => {});
      }
      notice.value = watched.title;
      watched = undefined;
    }
    if (!ended && playing && sessionId) {
      watched = { talkId, sessionId, title };
    }
  });

  return notice;
}
