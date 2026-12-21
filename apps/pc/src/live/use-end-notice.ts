import { ref, watch } from "vue";

export function useEndNotice(current: () => {
  talkId?: number | null;
  sessionId?: number | null;
  playing: boolean;
  ended: boolean;
  title?: string;
}) {
  const notice = ref("");
  let watched: { talkId?: number | null; sessionId: number; title: string } | undefined;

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
      watched = { talkId, sessionId, title: title ?? "当前直播" };
    }
  });

  return notice;
}
