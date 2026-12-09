/** 后端 exhibitor 域接口返回 JDBC 行。 */
export type ExhibitorRows = any;

/**
 * 展商互动新增请求体（POST /exhibitor/meetings/{id}/interactions/{kind}）。
 * 载荷随 kind 变化：CHECK 为 { talk, starts, ends, talkId }、POLL 为问卷草稿、
 * ANSWER 为 { questionId, answer }，故用松散 Map 表达。
 */
export type CreateInteractionRequest = Record<string, any>;

/** 展商会议保存请求体（POST/PUT /exhibitor/meetings）。 */
export type MeetingSaveRequest = Record<string, any>;