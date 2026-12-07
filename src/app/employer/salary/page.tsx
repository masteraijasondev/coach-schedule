import Link from "next/link";
import { Panel } from "@/components/ui";
import { requireEmployer } from "@/lib/auth";
import {
  parsePayrollPeriodParam,
  payrollPeriodBoundsIso,
  payrollPeriodLabel,
  lessonDayKey,
  payrollPeriodForDate,
  shiftMonth,
} from "@/lib/calendar";
import { isClassPassRecord } from "@/lib/payroll-classpass";

import { ResyncAirtablePayButton } from "@/components/resync-airtable-pay-button";
import {
  hourlyRateOrNull,
  periodPayTotals,
  type PayShift,
} from "@/lib/expected-pay";
import { EmphasizedText } from "@/components/data-value";
import { formatMoney } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";

type Props = {
  searchParams: Promise<{ month?: string }>;
};

export default async function EmployerSalaryPage({ searchParams }: Props) {
  await requireEmployer();
  const params = await searchParams;
  const period = parsePayrollPeriodParam(params.month);
  const { start, end } = payrollPeriodBoundsIso(period);

  const supabase = await createClient();
  const [{ data: coaches, error: e1 }, { data: lessons, error: e2 }, { data: lessonTypes, error: e3 }, { data: claims, error: e4 }] =
    await Promise.all([
      supabase
        .from("profiles")
        .select("id, full_name, hourly_rate_hkd")
        .eq("role", "coach")
        .eq("active", true)
        .order("full_name"),
      supabase
        .from("lessons")
        .select("lesson_types(name), lesson_students(students(name)), coach_id, lesson_type_id, earned_amount_hkd, starts_at, ends_at, status")
        .in("status", ["completed", "assigned"])
        .gte("starts_at", start)
        .lt("starts_at", end)
        .not("coach_id", "is", null),
      supabase.from("lesson_types").select("id, name, pay_mode"),
      supabase.from("expense_claims").select("coach_id, amount_hkd").eq("period", period).eq("status", "submitted"),
    ]);

  if (e1 || e2 || e3 || e4) throw new Error("未能載入完整出糧資料");
  const expenses = new Map<string, number>();
  for (const claim of claims ?? []) expenses.set(claim.coach_id, (expenses.get(claim.coach_id) ?? 0) + Number(claim.amount_hkd));
  const external = new Map<string, number>();
  const payModeByType = new Map(
    (lessonTypes ?? []).map((type) => [type.id, type.pay_mode]),
  );
  const wagesByCoach = new Map<string, Map<string, number>>();
  const shiftsByCoach = new Map<string, PayShift[]>();
  for (const lesson of lessons ?? []) {
    if (!lesson.coach_id) continue;
    if (isClassPassRecord(lesson)) {
      external.set(lesson.coach_id, (external.get(lesson.coach_id) ?? 0) + 1);
      continue;
    }
    if (
      lesson.status === "completed" &&
      payrollPeriodForDate(lessonDayKey(lesson.starts_at)) === period
    ) {
      const byType = wagesByCoach.get(lesson.coach_id) ?? new Map<string, number>();
      const typeId = lesson.lesson_type_id;
      byType.set(typeId, (byType.get(typeId) ?? 0) + Number(lesson.earned_amount_hkd ?? 0));
      wagesByCoach.set(lesson.coach_id, byType);
    }
    const shifts = shiftsByCoach.get(lesson.coach_id) ?? [];
    if (lesson.status === "assigned" || lesson.status === "completed") {
      shifts.push({
        coachId: lesson.coach_id,
        startsAt: lesson.starts_at,
        endsAt: lesson.ends_at,
        status: lesson.status,
        earnedAmountHkd:
          lesson.earned_amount_hkd == null
            ? null
            : Number(lesson.earned_amount_hkd),
        payMode: payModeByType.get(lesson.lesson_type_id) ?? null,
        lessonTypeId: lesson.lesson_type_id,
      });
      shiftsByCoach.set(lesson.coach_id, shifts);
    }
  }

  const activeCoachIds = new Set((coaches ?? []).map((person) => person.id));
  const grandTotal = [...wagesByCoach.entries()].reduce((sum, [coachId, byType]) => {
    if (!activeCoachIds.has(coachId)) {
      return sum;
    }
    return sum + [...byType.values()].reduce((typeSum, amount) => typeSum + amount, 0);
  }, 0);
  const expectedByCoach = new Map(
    (coaches ?? []).map((person) => [
      person.id,
      periodPayTotals(
        shiftsByCoach.get(person.id) ?? [],
        hourlyRateOrNull(person.hourly_rate_hkd),
        period,
      ).expected,
    ]),
  );
  const expenseTotal = (coaches ?? []).reduce((n, c) => n + (expenses.get(c.id) ?? 0), 0);
  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-2xl font-semibold">出糧總覽</h1>
          <p className="text-sm text-stone-600"><EmphasizedText figure text={payrollPeriodLabel(period)} /></p></div>
        <nav aria-label="結算期" className="flex gap-4 text-sm underline">
          <Link href={`?month=${shiftMonth(period,-1)}`}>上期</Link>
          <Link href={`?month=${shiftMonth(period,1)}`}>下期</Link>
        </nav>
      </header>
      <section data-tour="employer-salary-totals" className="rounded-xl bg-stone-900 p-5 text-white">
        <p className="text-sm">本期預計發放總額</p>
        <p className="my-1 text-3xl font-semibold tabular-nums">{formatMoney(grandTotal + expenseTotal)}</p>
        <p className="text-sm">已確認薪酬 {formatMoney(grandTotal)} ＋ 已提交報銷 {formatMoney(expenseTotal)}</p>
        <p className="mt-2 text-xs text-stone-300">未計待簽到工作。報銷按提交金額列示，請於過數前核對。</p>
      </section>
      <Panel title="同事明細">
        <ul className="divide-y divide-stone-200">
          {(coaches ?? []).map(person => {
            const salary = [...(wagesByCoach.get(person.id)?.values() ?? [])].reduce((a,b) => a+b,0);
            const expense = expenses.get(person.id) ?? 0;
            const count = external.get(person.id);
            const estimate = expectedByCoach.get(person.id);
            return <li key={person.id}>
              <Link href={`/employer/salary/${person.id}?month=${period}`} className="block rounded-lg px-2 py-4 hover:bg-stone-50 focus-visible:outline">
                <div className="flex justify-between gap-3 font-semibold"><span>{person.full_name}</span><span>{formatMoney(salary + expense)} ›</span></div>
                <p className="mt-1 text-sm text-stone-600">薪酬 {formatMoney(salary)} · 報銷 {formatMoney(expense)}</p>
                {estimate != null && estimate > 0 && <p className="text-xs text-stone-500">另有待簽到估算 {formatMoney(estimate)}</p>}
                {count && <p className="mt-1 text-xs text-stone-600">ClassPass {count} 堂 · 系統發放 HK$0</p>}
              </Link>
            </li>;
          })}
          {!coaches?.length && <li className="py-3 text-sm">暫無在職教練</li>}
        </ul>
      </Panel>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link className="text-sm underline" href={`/employer/expenses?month=${period}`}>核對本期報銷單據</Link>
        <ResyncAirtablePayButton period={period} />
      </div>
    </div>
  );
}
