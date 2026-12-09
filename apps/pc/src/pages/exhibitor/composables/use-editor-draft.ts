import { useLRURecord } from "../../../composables/use-lru-record";

/** 展商会议编辑器的初始草稿结构 */
export function blankMeeting() {
  return {
    id: null,
    status: "预览",
    title: "",
    place: "",
    starts: "",
    ends: "",
    capacity: "",
    cover: "",
    poster: "",
    posters: [],
    coverTitle: "",
    meetingType: "",
    content: "",
    features: [
      { title: "", body: "" },
      { title: "", body: "" },
      { title: "", body: "" },
    ],
    talks: [],
    materials: [],
    checks: [],
    polls: [],
    questions: [],
    log: [],
  };
}

/** 会议草稿深拷贝（与原单例 clone 行为一致） */
export function cloneMeeting(x: any) {
  return JSON.parse(JSON.stringify(x));
}

/** 会议编辑器草稿：跨 editor / detail（预览）两页共享同一份响应式草稿 */
export function useEditorDraft() {
  const { LRURecordRef, storeLRURecord, deleteLRURecord } = useLRURecord<any>(
    "exhibitorEditor",
    "draft",
    blankMeeting(),
  );
  return {
    editor: LRURecordRef,
    storeEditorDraft: storeLRURecord,
    deleteEditorDraft: deleteLRURecord,
  };
}