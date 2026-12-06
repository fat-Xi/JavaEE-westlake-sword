/** 数据库 TIMESTAMP 显示为 "YYYY-MM-DD HH:mm"（原 api.js 的 time）。 */
export function formatTime(value: string | null | undefined): string {
  return value ? String(value).replace("T", " ").slice(0, 16) : "—";
}

/** 发表时间按 Asia/Shanghai 本地化（原 api.js 的 postedTime）。 */
export function formatPostedTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).format(date);
}