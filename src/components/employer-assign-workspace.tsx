"use client";

import {
  employerCancelLeaveByIdAction,
  restoreReleasedAvailabilityAction,
} from "@/actions/availability";
import { cancelLessonAction, undoCheckInAction } from "@/actions/lessons";
import { CalendarLegend, EMPLOYER_CALENDAR_LEGEND } from "@/components/calendar-legend";
import { DataValue } from "@/components/data-value";
import { EmployerAssignForm } from "@/components/employer-assign-form";
import { EmployerDirectAssignForm } from "@/components/employer-direct-assign-form";
import { ServerActionButton } from "@/components/server-action-button";
import { WeekTimeGrid, eventPosition } from "@/components/week-time-grid";
import {
  availabilityWeekStart,
  availabilitySegments,
  isFullDayLeave,
  lessonMinutesInHongKong,
  overlappingLesson,
  shiftAvailabilityWeek,
  subtractMinuteRanges,
  takeCompletedLessonOnce,
} from "@/lib/calendar";
import {
  isModifiedClick,
  replaceCalendarHref,
  scrollToCalendarDay,
  useCalendarSelection,
} from "@/lib/calendar-history";
import { employerCalendarHref } from "@/lib/employer-href";
import { attendanceLabels, calendarAssignmentLabel, calendarSlotLabel, checkedInLabel, formatAvailabilityTime } from "@/lib/format";
import { weekGridRange } from "@/lib/week-grid";
import Link from "next/link";
import type { MouseEvent } from "react";

type AvailabilitySlot = {
  id: string;
  available_date: string;
  start_minute: number;
  end_minute: number;
  released?: boolean;
};

type SlotSelection = {
  date: string;
  startMinute: number;
  slotEndMinute: number;
};

type LeaveSlot = {
  id?: string;
  leave_date: string;
  start_minute?: number | null;
  end_minute?: number | null;
  kind?: string | null;
};

type WeekLesson = {
  id: string;
  starts_at: string;
  ends_at: string;
  assigned_starts_at?: string | null;
  assigned_ends_at?: string | null;
  split_from_lesson_id?: string | null;
  status?: string;
  lesson_type_name?: string;
  student_names?: string[];
};

export function EmployerAssignWorkspace({
  coachId,
  coachName,
  month,
  week,
  weekEnd,
  days,
  today,
  prevWeekHref,
  nextWeekHref,
  currentWeekHref,
  isCurrentWeek,
  slots,
  leaves,
  lessons,
  selectedDay,
  selectedSlot,
  view,
  nowMinute,
  onWeekNavigate,
}: {
  coachId: string;
  coachName: string;
  month: string;
  week: string;
  weekEnd: string;
  days: string[];
  today: string;
  prevWeekHref: string;
  nextWeekHref: string;
  currentWeekHref: string;
  isCurrentWeek: boolean;
  slots: AvailabilitySlot[];
  leaves: LeaveSlot[];
  lessons: WeekLesson[];
  selectedDay?: string;
  selectedSlot?: SlotSelection | null;
  view?: "month" | "week";
  nowMinute: number | null;
  onWeekNavigate?: (
    week: string,
    href: string,
    event: MouseEvent<HTMLAnchorElement>,
  ) => void;
}) {
  const [selection, setSelection] = useCalendarSelection(
    month,
    {
      day: selectedSlot?.date ?? selectedDay ?? week,
      coachId,
      slotStart: selectedSlot?.startMinute ?? null,
      slotEnd: selectedSlot?.slotEndMinute ?? null,
    },
    false,
  );
  const liveSlot =
    selection.slotStart != null && selection.slotEnd != null
      ? {
          date: selection.day,
          startMinute: selection.slotStart,
          slotEndMinute: selection.slotEnd,
        }
      : null;
  const fullDayLeaveByDate = new Map(
    leaves
      .filter(isFullDayLeave)
      .map((leave) => [leave.leave_date, leave.kind === "sick"] as const),
  );
  const { start: gridStart, end: gridEnd } = weekGridRange([
    ...slots,
    ...leaves.flatMap((leave) =>
      leave.start_minute != null && leave.end_minute != null
        ? [{ start_minute: leave.start_minute, end_minute: leave.end_minute }]
        : [],
    ),
    ...lessons.map((lesson) => {
      const range = lessonMinutesInHongKong(lesson.starts_at, lesson.ends_at);
      return {
        start_minute: range.startMinute,
        end_minute: range.endMinute,
      };
    }),
  ]);
  const byDate = new Map<string, AvailabilitySlot[]>();
  for (const slot of slots) {
    const list = byDate.get(slot.available_date) ?? [];
    list.push(slot);
    byDate.set(slot.available_date, list);
  }

  const openSlot =
    liveSlot != null &&
    !fullDayLeaveByDate.has(liveSlot.date) &&
    !leaves.some(
      (leave) =>
        leave.leave_date === liveSlot.date &&
        !isFullDayLeave(leave) &&
        (leave.start_minute ?? 0) < liveSlot.slotEndMinute &&
        (leave.end_minute ?? 0) > liveSlot.startMinute,
    ) &&
    slots.some(
      (slot) =>
        !slot.released &&
        slot.available_date === liveSlot.date &&
        slot.start_minute <= liveSlot.startMinute &&
        slot.end_minute >= liveSlot.slotEndMinute &&
        !overlappingLesson(
          liveSlot.date,
          liveSlot.startMinute,
          liveSlot.slotEndMinute,
          lessons,
        ),
    );

  function selectSlot(
    event: MouseEvent<HTMLAnchorElement>,
    date: string,
    start: number,
    end: number,
  ) {
    if (isModifiedClick(event)) {
      return;
    }
    event.preventDefault();
    setSelection({
      day: date,
      coachId,
      slotStart: start,
      slotEnd: end,
    });
    replaceCalendarHref(
      `${employerCalendarHref({
        month,
        day: date,
        coach: coachId,
        week: availabilityWeekStart(date),
        slotStart: start,
        slotEnd: end,
        view,
      })}#day`,
    );
    scrollToCalendarDay();
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href={prevWeekHref}
          className="text-sm text-stone-600 underline"
          onClick={(event) =>
            onWeekNavigate?.(
              shiftAvailabilityWeek(week, -1),
              prevWeekHref,
              event,
            )
          }
        >
          上週
        </Link>
        <p className="min-w-0 flex-1 text-center text-sm">
          {coachName} · <DataValue figure>{week}</DataValue>
          {" – "}
          <DataValue figure>{weekEnd}</DataValue>
        </p>
        <Link
          href={nextWeekHref}
          className="text-sm text-stone-600 underline"
          onClick={(event) =>
            onWeekNavigate?.(
              shiftAvailabilityWeek(week, 1),
              nextWeekHref,
              event,
            )
          }
        >
          下週
        </Link>
      </div>
      {!isCurrentWeek ? (
        <Link
          href={currentWeekHref}
          className="text-sm text-stone-600 underline"
          onClick={(event) =>
            onWeekNavigate?.(
              availabilityWeekStart(),
              currentWeekHref,
              event,
            )
          }
        >
          返回本週
        </Link>
      ) : null}
      <p className="text-sm text-slate-700">
        請先點選可返工色塊派更或標為暫無需要。放假或小休以灰色顯示，病假以紅色顯示。
      </p>
      <CalendarLegend items={EMPLOYER_CALENDAR_LEGEND} />
      <WeekTimeGrid
        days={days}
        today={today}
        selectedDay={selection.day}
        gridStart={gridStart}
        gridEnd={gridEnd}
        nowMinute={days.includes(today) ? nowMinute : null}
        allDay={(date) => {
          if (!fullDayLeaveByDate.has(date)) {
            return null;
          }
          const sick = fullDayLeaveByDate.get(date);
          return (
            <p
              className={`rounded-sm px-1 py-1 text-center text-xs font-medium ${
                sick
                  ? "bg-red-100 text-red-950"
                  : "bg-stone-300 text-stone-800"
              }`}
            >
              {sick ? "全日病假" : "放假"}
            </p>
          );
        }}
        events={(date) => {
          if (fullDayLeaveByDate.has(date)) {
            return null;
          }
          const dayTimedLeaves = leaves.filter(
            (leave) => leave.leave_date === date && !isFullDayLeave(leave),
          );
          const breakBlocks = dayTimedLeaves.map((leave) => {
            const start = leave.start_minute ?? 0;
            const end = leave.end_minute ?? 0;
            const sick = leave.kind === "sick";
            const { top, height } = eventPosition(
              start,
              end,
              gridStart,
              gridEnd,
            );
            const label = `${formatAvailabilityTime(start)}–${formatAvailabilityTime(end)}`;
            const absenceLabel = sick ? "病假" : "小休";
            return (
              <div
                key={leave.id ?? `${date}-${start}`}
                title={`${label} ${absenceLabel}`}
                className={`absolute right-0.5 left-0.5 z-[2] overflow-visible rounded-sm border px-1 py-0.5 text-left text-xs font-medium ${
                  sick
                    ? "border-red-400 bg-red-100 text-red-950"
                    : "border-stone-400 bg-stone-300 text-stone-800"
                }`}
                style={{ top, height }}
              >
                <span className="font-bold tabular-nums">{label}</span>
                <span className="mt-0.5 block truncate">{absenceLabel}</span>
                {leave.id && date >= today ? (
                  <ServerActionButton
                    action={employerCancelLeaveByIdAction.bind(null, leave.id)}
                    confirmMessage={
                      sick
                        ? "確定撤銷病假？已取消的派更同可返工時間會一併恢復。"
                        : "確定撤銷放假？已取消的可返工時間會一併恢復。"
                    }
                    confirmLabel={sick ? "確定撤銷病假" : "確定撤銷放假"}
                    confirmVariant={sick ? "sickQuiet" : "leaveQuiet"}
                    className="mt-1 min-h-8 w-full rounded-sm border border-current/30 bg-white/80 px-1 py-0.5 text-[10px] text-stone-900 disabled:opacity-60"
                  >
                    {sick ? "撤銷病假" : "撤銷放假"}
                  </ServerActionButton>
                ) : null}
              </div>
            );
          });
          const sickBlocks = dayTimedLeaves
            .filter((leave) => leave.kind === "sick")
            .map((leave) => ({
              start: leave.start_minute ?? 0,
              end: leave.end_minute ?? 0,
            }));
          const seenCompleted = new Set<string>();
          const availabilityBlocks = (byDate.get(date) ?? []).flatMap((slot) => {
            if (slot.released) {
              const { top, height } = eventPosition(
                slot.start_minute,
                slot.end_minute,
                gridStart,
                gridEnd,
              );
              const label = `${formatAvailabilityTime(slot.start_minute)}–${formatAvailabilityTime(slot.end_minute)}`;
              return [
                <div
                  key={slot.id}
                  title={`${label} ${calendarSlotLabel(true)}`}
                  className="absolute right-0.5 left-0.5 z-[1] overflow-visible rounded-sm border border-stone-300 bg-stone-200 px-1 py-0.5 text-left text-xs font-medium text-stone-700"
                  style={{ top, height }}
                >
                  <span className="font-bold tabular-nums">{label}</span>
                  <span className="mt-0.5 block truncate">
                    {calendarSlotLabel(true)}
                  </span>
                  <ServerActionButton
                    action={restoreReleasedAvailabilityAction.bind(null, slot.id)}
                    className="mt-1 min-h-8 w-full rounded-sm border border-amber-400 bg-amber-50 px-1 py-0.5 text-[10px] text-amber-950 disabled:opacity-60"
                  >
                    恢復待派更
                  </ServerActionButton>
                </div>,
              ];
            }
            const openRanges = subtractMinuteRanges(
              [{ start: slot.start_minute, end: slot.end_minute }],
              sickBlocks,
            );
            return openRanges.flatMap((range) =>
              availabilitySegments(date, range.start, range.end, lessons)
              .filter((segment) => takeCompletedLessonOnce(segment, seenCompleted))
              .map((segment) => {
            const pending = segment.lesson?.status === "assigned";
            const confirmed = segment.lesson?.status === "completed";
            const selected =
              liveSlot?.date === date &&
              liveSlot.startMinute === segment.startMinute &&
              liveSlot.slotEndMinute === segment.endMinute;
            const { top, height } = eventPosition(
              segment.startMinute,
              segment.endMinute,
              gridStart,
              gridEnd,
            );
            const label = `${formatAvailabilityTime(segment.startMinute)}–${formatAvailabilityTime(segment.endMinute)}`;
            const statusLabel = pending
              ? calendarAssignmentLabel("assigned")
              : checkedInLabel({
                  typeName: segment.lesson?.lesson_type_name,
                  studentNames: segment.lesson?.student_names,
                  attendance: attendanceLabels(segment.lesson, lessons),
                });
            const className = selected
              ? "border-stone-900 bg-stone-900 text-white"
              : pending
                ? "border-dashed border-emerald-400 bg-emerald-100 text-emerald-950"
                : confirmed
                  ? "border-sky-400 bg-sky-100 text-sky-950"
                  : "border-amber-300 bg-amber-100 text-amber-950 hover:bg-amber-200";
            const key = `${slot.id}-${segment.startMinute}-${segment.endMinute}`;
            if (pending || confirmed) {
              return (
                <div
                  key={key}
                  title={`${label} ${statusLabel}`}
                  className={`absolute right-0.5 left-0.5 z-[1] overflow-visible rounded-sm border px-1 py-0.5 text-left text-xs font-medium ${className}`}
                  style={{ top, height }}
                >
                  <span className="font-bold tabular-nums">{label}</span>
                  <span className="mt-0.5 block">{statusLabel}</span>
                  {segment.lesson ? (
                    <ServerActionButton
                      action={
                        pending
                          ? cancelLessonAction.bind(null, segment.lesson.id)
                          : undoCheckInAction.bind(null, segment.lesson.id)
                      }
                      confirmMessage={
                        pending
                          ? "確定撤銷呢次派更？該時段會變回空閒，不再顯示待公司派更。"
                          : "確定撤銷簽到？會回到待簽到，本次薪資不會計算。"
                      }
                      confirmLabel={pending ? "確定撤銷派更" : "確定撤銷簽到"}
                      confirmVariant={pending ? "slot" : "confirmedQuiet"}
                      className="mt-1 min-h-8 w-full rounded-sm border border-current/30 bg-white/80 px-1 py-0.5 text-[10px] text-stone-900 disabled:opacity-60"
                    >
                      {pending ? "撤銷派更" : "撤銷簽到"}
                    </ServerActionButton>
                  ) : null}
                </div>
              );
            }
            return (
              <Link
                key={key}
                href={`${employerCalendarHref({
                  month,
                  day: date,
                  coach: coachId,
                  week: availabilityWeekStart(date),
                  slotStart: segment.startMinute,
                  slotEnd: segment.endMinute,
                  view,
                })}#day`}
                onClick={(event) =>
                  selectSlot(event, date, segment.startMinute, segment.endMinute)
                }
                title={`${label} 待公司派更`}
                className={`absolute right-0.5 left-0.5 z-[1] overflow-hidden rounded-sm border px-1 py-0.5 text-left text-xs font-medium ${className}`}
                style={{ top, height }}
              >
                <span className="font-bold tabular-nums">{label}</span>
                <span className="mt-0.5 block truncate">待公司派更</span>
              </Link>
            );
              }),
            );
          });
          return [...breakBlocks, ...availabilityBlocks];
        }}
      />
      {openSlot && liveSlot ? (
        <section id="day" className="scroll-mt-4">
          <EmployerAssignForm
            coachId={coachId}
            coachName={coachName}
            date={liveSlot.date}
            startMinute={liveSlot.startMinute}
            slotEndMinute={liveSlot.slotEndMinute}
            clearHref={employerCalendarHref({
              month,
              day: liveSlot.date,
              coach: coachId,
              week: availabilityWeekStart(liveSlot.date),
              view,
            })}
          />
        </section>
      ) : null}
      <div className="border-t border-stone-200 pt-4">
        <EmployerDirectAssignForm
          coaches={[{ id: coachId, full_name: coachName }]}
          date={
            days.includes(selection.day)
              ? selection.day
              : days.includes(today)
                ? today
                : week
          }
          dateOptions={days}
          selectedCoachId={coachId}
        />
      </div>
    </div>
  );
}
