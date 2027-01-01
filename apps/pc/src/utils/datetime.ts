import dayjs from "dayjs";
import timezone from "dayjs/plugin/timezone";
import utc from "dayjs/plugin/utc";

dayjs.extend(utc);
dayjs.extend(timezone);

const DATE_TIME = "YYYY-MM-DD HH:mm";
const DATE_TIME_SECONDS = "YYYY-MM-DD HH:mm:ss";
const DATE = "YYYY-MM-DD";
const MONTH_DAY = "MM/DD";
const MONTH_DAY_TIME = "MM/DD HH:mm";
const MONTH_DAY_TIME_SECONDS = "MM/DD HH:mm:ss";
const TIME = "HH:mm";
const TIME_SECONDS = "HH:mm:ss";
const BEIJING_ZONE = "Asia/Shanghai";

export function formatDate(value?: string | null) {
  if (!value) return "";
  const parsed = dayjs(value);
  if (!parsed.isValid()) return "";
  return parsed.format(DATE);
}

export function formatDateTime(value?: string | null, withSeconds = false) {
  if (!value) return "";
  const parsed = dayjs(value);
  if (!parsed.isValid()) return "";
  return parsed.format(withSeconds ? DATE_TIME_SECONDS : DATE_TIME);
}

/**
 * 后端 DATETIME 无时区标记时按北京时间解析，用于跨时区机器上仍显示北京时间。
 */
export function formatBeijingDateTime(value?: string | null, withSeconds = true) {
  if (!value) return "";
  const iso = value.replace(" ", "T");
  const tagged = /(?:Z|[+-]\d\d:\d\d)$/.test(iso) ? iso : iso + "+08:00";
  const parsed = dayjs(tagged);
  if (!parsed.isValid()) return value;
  return parsed.tz(BEIJING_ZONE).format(withSeconds ? DATE_TIME_SECONDS : DATE_TIME);
}

export function formatTime(value?: string | null, withSeconds = false) {
  if (!value) return "";
  const parsed = dayjs(value);
  if (!parsed.isValid()) return "";
  return parsed.format(withSeconds ? TIME_SECONDS : TIME);
}

export function formatYear(value?: string | null) {
  if (!value) return "";
  const parsed = dayjs(value);
  if (!parsed.isValid()) return "";
  return parsed.format("YYYY");
}

export function formatMonthDay(value?: string | null) {
  if (!value) return "";
  const parsed = dayjs(value);
  if (!parsed.isValid()) return "";
  return parsed.format(MONTH_DAY);
}

export function formatMonthDayTime(value?: string | null, withSeconds = false) {
  if (!value) return "";
  const parsed = dayjs(value);
  if (!parsed.isValid()) return "";
  return parsed.format(withSeconds ? MONTH_DAY_TIME_SECONDS : MONTH_DAY_TIME);
}

export function formatTimeRange(
  starts?: string | null,
  ends?: string | null,
  withSeconds = false,
) {
  const start = starts ? dayjs(starts) : null;
  const end = ends ? dayjs(ends) : null;
  const startValid = start?.isValid() ?? false;
  const endValid = end?.isValid() ?? false;

  if (!startValid && !endValid) return "";
  if (!startValid) return formatDateTime(ends, withSeconds);
  if (!endValid) return formatDateTime(starts, withSeconds);

  const tail = end!.format(withSeconds ? TIME_SECONDS : TIME);
  const sameDay = start!.isSame(end!, "day");
  const head = formatDateTime(starts, withSeconds);
  return `${head} — ${sameDay ? tail : formatDateTime(ends, withSeconds)}`;
}

/**
 * 时间区间拆成首尾两段，供窄列上下两行展示：同日只留时刻，跨日两端都带月日，
 * 避免跨天议程被压成「14:08 — 14:08」这种看似零时长的写法。
 */
export function formatTimeRangeParts(
  starts?: string | null,
  ends?: string | null,
  withSeconds = false,
) {
  const start = starts ? dayjs(starts) : null;
  const end = ends ? dayjs(ends) : null;
  const startValid = start?.isValid() ?? false;
  const endValid = end?.isValid() ?? false;

  if (!startValid && !endValid) return { head: "", tail: "" };
  if (!startValid) return { head: "", tail: formatDateTime(ends, withSeconds) };
  if (!endValid) return { head: formatDateTime(starts, withSeconds), tail: "" };

  const sameDay = start!.isSame(end!, "day");
  return {
    head: sameDay
      ? formatTime(starts, withSeconds)
      : formatMonthDayTime(starts, withSeconds),
    tail: sameDay
      ? formatTime(ends, withSeconds)
      : formatMonthDayTime(ends, withSeconds),
  };
}