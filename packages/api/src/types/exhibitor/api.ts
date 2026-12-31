/**
 * exhibitor 域返回类型，字段与后端 ExhibitApi.java 的 view()/submit() 方法对应。
 * 会议视图顶层字段来自 payload JSON（camelCase），嵌套集合来自 JDBC 行（snake_case），
 * 时间字段已由后端序列化为字符串。
 */

/** 会议亮点（validate 要求恰好 3 个）。 */
export interface MeetingFeature {
  title: string;
  body: string;
}

/** 议程（talks 表；enrich 后 starts/ends 为字符串，带收藏标记 saved 与直播回放字段）。 */
export interface MeetingTalk {
  id?: number;
  event_id?: number;
  title: string;
  speaker: string;
  room: string;
  starts: string;
  ends: string;
  tags: string;
  saved?: boolean;
  live_url?: string;
  replay_url?: string;
  live_on?: boolean;
  had_live?: boolean;
  /** 议程绑定的馆内会议室图元 id；未绑定为 null */
  mapShapeId?: number | null;
}

/** 已选展位与占用时段（payload 的 booths 项，已通过会议以库中占用回填）。 */
export interface MeetingBooth {
  shapeId: number;
  starts: string;
  ends: string;
}

/** 会议资料附件（base64 内联，size 为前端展示用大小字符串）。 */
export interface MeetingMaterialFile {
  name: string;
  data: string;
  size?: string;
}

/** 会议资料（type 取值：展商介绍/会议资讯/成果展示）。 */
export interface MeetingMaterial {
  type: string;
  title: string;
  body: string;
  product: string;
  image: string;
  files: MeetingMaterialFile[];
}

/** 签到（attendance 表 + 打卡人数 count + 议程索引 talk；送审记录合并后带驳回原因 reason）。 */
export interface MeetingCheck {
  id: number;
  talk_id: number;
  starts: string;
  ends: string;
  enabled: boolean;
  code: string;
  count: number;
  status: string;
  talk: number;
  reason?: string;
  talkId?: number;
  talkTitle?: string;
}

/** 问卷问题（surveys.questions JSON 数组元素，enrich 后补充 totals/choice）。 */
export interface SurveyQuestion {
  title: string;
  type: string;
  required: boolean;
  options: string[];
  min: number;
  max: number;
  totals?: number[];
  choice?: number[];
}

/** 投票/问卷（polls 表 + question/options/results；surveys 合并进同一集合）。 */
export interface MeetingPoll {
  id: number;
  event_id?: number;
  title: string;
  question: string;
  options: string[];
  results: number[];
  status: string;
  starts?: string;
  ends?: string;
  enabled?: boolean;
  heading?: string;
  release_mode?: string;
  surveyId?: number;
  questions?: SurveyQuestion[];
  people?: number;
  reason?: string;
}

/** 提问（questions 表 + 回答者 name + 议程索引 talk + 时间 time；回答送审时附 reviewId）。 */
export interface MeetingQuestion {
  id: number;
  event_id?: number;
  user_id?: number;
  talk_id?: number | null;
  body: string;
  answer: string;
  status: string;
  name: string;
  talk: number;
  time: string;
  reviewId?: number;
}

/** 评论/签名墙（posts 表行 + 匿名化后的 nick/avatar）。 */
export interface MeetingComment {
  id: number;
  event_id?: number;
  user_id?: number;
  reply_to_id?: number | null;
  kind: string;
  title: string;
  body: string;
  url?: string;
  image?: string;
  product?: string;
  status?: string;
  reason?: string;
  created?: string;
  anonymous?: boolean;
  font?: string;
  nick: string;
  avatar?: string | null;
}

/** 会议操作记录行（前端展示 time/text 两列）。 */
export interface MeetingLogEntry {
  time: string;
  text: string;
}

/** GET /exhibitor/meetings 单个会议视图（view() 返回）。 */
export interface MeetingView {
  title: string;
  place: string;
  starts: string;
  ends: string;
  capacity: string | number;
  content: string;
  cover: string;
  poster: string;
  posters: string[];
  coverTitle: string;
  meetingType: string;
  features: MeetingFeature[];
  talks: MeetingTalk[];
  materials: MeetingMaterial[];
  /** 会场绑定的场馆 id；为空表示只填了文本地点、未选场馆。 */
  venueId?: number | null;
  /** 会场绑定的建筑 id（冗余便利字段，可由展位反查）。 */
  buildingId?: number | null;
  /** 会场绑定的楼层 id（冗余便利字段）。 */
  floorId?: number | null;
  /** 已选展位与占用时段。 */
  booths?: MeetingBooth[];
  id: number;
  eventId: number | null;
  status: string;
  reason: string | null;
  checks: MeetingCheck[];
  polls: MeetingPoll[];
  pollDesigns?: unknown[];
  questions: MeetingQuestion[];
  comments: MeetingComment[];
  signatures: MeetingComment[];
  log: MeetingLogEntry[];
}

/** POST /exhibitor/meetings 提交结果（{ id }）。 */
export interface SaveMeetingResult {
  id: number;
}

/** 展商互动新增：签到请求体（CHECK）。 */
export interface InteractionCheckRequest {
  talk: number;
  starts: string;
  ends: string;
  talkId: number;
}

/** 展商互动新增：投票问卷请求体（POLL，含整份问卷 questions）。 */
export interface InteractionPollRequest {
  meeting: number;
  title: string;
  starts: string;
  ends: string;
  releaseMode: string;
  questions: SurveyQuestion[];
}

/** 展商互动新增：提问回答请求体（ANSWER）。 */
export interface InteractionAnswerRequest {
  questionId: number;
  answer: string;
}

/**
 * 展商互动新增请求体（POST /exhibitor/meetings/{id}/interactions/{kind}）。
 * 载荷随 kind 变化，用可辨识联合表达，禁止松散 Map。
 */
export type CreateInteractionRequest =
  | InteractionCheckRequest
  | InteractionPollRequest
  | InteractionAnswerRequest;

/** 展商会议保存请求体（POST/PUT /exhibitor/meetings，对应后端 validate 的 payload 字段）。 */
export interface MeetingSaveRequest {
  id?: number | null;
  title: string;
  place: string;
  content: string;
  capacity: number | string;
  cover: string;
  poster: string;
  posters: string[];
  coverTitle: string;
  meetingType: string;
  starts: string;
  ends: string;
  features: MeetingFeature[];
  talks: MeetingTalk[];
  materials: MeetingMaterial[];
  /** 会场绑定的场馆 id（选填）。 */
  venueId?: number | null;
  /** 会场绑定的建筑 id（选填）。 */
  buildingId?: number | null;
  /** 会场绑定的楼层 id（选填）。 */
  floorId?: number | null;
  /** 已选展位与占用时段（选填）。 */
  booths?: MeetingBooth[];
}
