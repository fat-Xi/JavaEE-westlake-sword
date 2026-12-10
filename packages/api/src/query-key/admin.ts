export const ADMIN_QUERY_KEY = {
  /** 管理端工作台聚合数据（GET /admin/desk + GET /admin/analytics） */
  DESK: "adminDesk",
  /** 签到场次核销结果（GET /attendance/{id}/results），需拼场次 id */
  ATTENDANCE_RESULTS: "attendanceResults"
} as const;