/** 报名/内容审核状态文本。 */
export const STATES = {
  PENDING: "待审核",
  APPROVED: "已通过",
  REJECTED: "已驳回",
  CANCELLED: "已取消",
  REMOVED: "已删除"
} as const;

/** 用户角色文本。 */
export const ROLES = {
  ADMIN: "管理员",
  STAFF: "工作人员",
  EXHIBITOR: "展商",
  USER: "参会者"
} as const;

/** 内容类型文本。 */
export const KINDS = {
  EXHIBIT: "展商展览",
  RESULT: "成果展示",
  NEWS: "资讯",
  COMMENT: "评论",
  WALL: "签名墙"
} as const;