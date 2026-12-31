import { useLRURecord } from "../../../composables/use-lru-record";
import type { exhibitor as Exhibitor } from "api/types";

/** 展商会议编辑器草稿：会议视图的可编辑形态，仅 id 在新建时为空。 */
export type MeetingDraft = Omit<Exhibitor.MeetingView, "id"> & { id: number | null };

/** 展商会议编辑器的初始草稿结构 */
export function blankMeeting(): MeetingDraft {
  return {
    id: null,
    status: "预览",
    title: "",
    place: "",
    venueId: null,
    buildingId: null,
    floorId: null,
    booths: [],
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
    eventId: null,
    reason: null,
    checks: [],
    polls: [],
    pollDesigns: [],
    questions: [],
    comments: [],
    signatures: [],
    log: [],
  };
}

/** 会议对象深拷贝 */
export function cloneMeeting<T>(x: T): T {
  return JSON.parse(JSON.stringify(x)) as T;
}

/** 会议编辑器草稿：跨 editor / detail（预览）两页共享同一份响应式草稿 */
export function useEditorDraft() {
  const { LRURecordRef, storeLRURecord, deleteLRURecord } = useLRURecord<MeetingDraft>(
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
