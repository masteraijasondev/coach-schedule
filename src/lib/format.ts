import { formatInTimeZone } from "date-fns-tz";
import { TIMEZONE, CURRENCY_LABEL } from "@/lib/constants";
import type { LessonStatus, PayMode, RequestStatus } from "@/lib/types";

export function nestedStudentId(related: {
  lesson_students: { student_id: string } | { student_id: string }[] | null;
}): string | undefined {
  const link = related.lesson_students;
  if (!link) {
    return undefined;
  }
  if (Array.isArray(link)) {
    return link[0]?.student_id;
  }
  return link.student_id;
}

export function nestedStudentNames(related: {
  lesson_students:
    | { students: { name: string } | { name: string }[] | null }
    | { students: { name: string } | { name: string }[] | null }[]
    | null;
}): string[] {
  const links = related.lesson_students;
  if (!links) {
    return [];
  }
  const list = Array.isArray(links) ? links : [links];
  return list
    .map((link) => nestedStudentName(link))
    .filter((name): name is string => name != null && name.trim() !== "");
}

export function checkedInLabel({
  time,
  typeName,
  studentNames,
  withStatus = true,
}: {
  time?: string;
  typeName?: string | null;
  studentNames?: string[];
  withStatus?: boolean;
}): string {
  const students = (studentNames ?? [])
    .map((name) => name.trim())
    .filter((name) => name !== "")
    .join("、");
  const type = typeName?.trim() ?? "";
  const details = [withStatus ? "已簽到" : "", type, students]
    .filter(Boolean)
    .join(" · ");
  if (!time) {
    return details;
  }
  if (!details) {
    return time;
  }
  return withStatus ? `${time} ${details}` : `${time} · ${details}`;
}

export function nestedStudentName(related: {
  students: { name: string } | { name: string }[] | null;
}): string | null {
  if (!related.students) {
    return null;
  }
  if (Array.isArray(related.students)) {
    return related.students[0]?.name ?? null;
  }
  return related.students.name;
}

export function formatDateTime(iso: string): string {
  return formatInTimeZone(iso, TIMEZONE, "yyyy-MM-dd HH:mm");
}

export function formatDate(iso: string): string {
  return formatInTimeZone(iso, TIMEZONE, "yyyy-MM-dd");
}

export function formatMoney(amount: number): string {
  return `${CURRENCY_LABEL} $${Number(amount).toFixed(2)}`;
}

/** Sum HKD amounts in cents so the total is not a float drift. */
export function sumMoney(amounts: Iterable<number>): number {
  let cents = 0;
  for (const amount of amounts) {
    const value = Number(amount);
    if (!Number.isFinite(value)) {
      continue;
    }
    cents += Math.round(value * 100);
  }
  return cents / 100;
}

export function formatMoneyOrPending(
  amount: number | null | undefined,
): string {
  if (amount == null) {
    return "尚未填寫";
  }
  return formatMoney(Number(amount));
}

export function formatLessonSizeLabel(
  payMode: PayMode | undefined,
  actual: number | null | undefined,
  expected: number | null | undefined,
): string | null {
  if (payMode === "per_student") {
    if (actual === 1 || actual === 2 || actual === 3) {
      return `形式：1:${actual}`;
    }
    return null;
  }
  if (payMode === "per_head") {
    const label = formatHeadcount(actual, expected);
    return label ? `人數：${label}` : null;
  }
  return null;
}

export function formatAvailabilityTime(minutes: number): string {
  if (minutes === 1440) {
    return "24:00";
  }
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export function leaveWindowLabel(leave: {
  start_minute?: number | null;
  end_minute?: number | null;
  kind?: string | null;
}): string {
  const sick = leave.kind === "sick";
  if (leave.start_minute == null || leave.end_minute == null) {
    return sick ? "全日病假" : "放假";
  }
  const time = `${formatAvailabilityTime(leave.start_minute)}–${formatAvailabilityTime(leave.end_minute)}`;
  return sick ? `${time} 病假` : `${time} 小休`;
}

export function calendarAssignmentLabel(status: string): string {
  if (status === "assigned") {
    return "已派更，待簽到";
  }
  if (status === "completed") {
    return "已簽到";
  }
  return status;
}

export function calendarSlotLabel(released?: boolean | null): string {
  return released ? "暫無需要" : "待公司派更";
}

export function formatHeadcount(
  actual: number | null | undefined,
  expected: number | null | undefined,
): string | null {
  if (actual == null && expected == null) {
    return null;
  }
  if (expected != null && actual != null) {
    return `${actual} / ${expected}`;
  }
  if (actual != null) {
    return String(actual);
  }
  return `— / ${expected}`;
}

export function lessonStatusLabel(status: LessonStatus): string {
  switch (status) {
    case "open":
      return "開放申請";
    case "assigned":
      return "已派更，待簽到";
    case "completed":
      return "已簽到";
    case "cancelled":
      return "已取消";
    default:
      return status;
  }
}

export function requestStatusLabel(status: RequestStatus): string {
  switch (status) {
    case "pending":
      return "待審核";
    case "approved":
      return "已核准";
    case "rejected":
      return "已拒絕";
    default:
      return status;
  }
}
