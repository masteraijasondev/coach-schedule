import "./payroll.css";
import { PayrollDisclosure } from "./payroll-disclosure";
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


import { ResyncAirtablePayButton } from "@/components/resync-airtable-pay-button";
import {
  hourlyRateOrNull,
  expectedAssignedAmount,
  type PayShift,
} from "@/lib/expected-pay";
import { DataValue } from "@/components/data-value";
import { attendanceSuffix, formatMoney, formatDateTime, nestedStudentNames } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";

type PayrollLesson = {
  id:string; coach_id:string|null; lesson_type_id:string; starts_at:string; ends_at:string;
  assigned_starts_at:string|null; assigned_ends_at:string|null; split_from_lesson_id:string|null;
  earned_amount_hkd:number|null; headcount:number|null; status:"completed"|"assigned";
  lesson_students:{students:{name:string}|{name:string}[]|null}[];
};
type Props = {
  searchParams: Promise<{ month?: string }>;
};

export default async function EmployerSalaryPage({ searchParams }: Props) {
  await requireEmployer();
  const params = await searchParams;
  const period = parsePayrollPeriodParam(params.month);
  const { start, end } = payrollPeriodBoundsIso(period);

  const supabase = await createClient();
  const [{ data: coaches, error: coachesError }, { data: lessons }, { data: lessonTypes, error: typesError }, { data: rates, error: ratesError }, { data: claims, error: claimsError }] =
    await Promise.all([
      supabase
        .from("profiles")
        .select("id, full_name, hourly_rate_hkd, pay_ratio, staff_kind")
        .eq("role", "coach")
        .eq("active", true)
        .order("full_name"),
      (async () => {
        const page = (offset: number) => supabase.from("lessons")
          .select("id, coach_id, lesson_type_id, earned_amount_hkd, headcount, starts_at, ends_at, assigned_starts_at, assigned_ends_at, split_from_lesson_id, status, lesson_students(students(name))")
          .in("status", ["completed", "assigned"])
          .gte("starts_at", start).lt("starts_at", end)
          .not("coach_id", "is", null)
          .order("starts_at").order("id").range(offset, offset + 499);
        const all: PayrollLesson[] = [];
        for (;;) {
          const { data, error } = await page(all.length).returns<PayrollLesson[]>();
          if (error) throw error;
          if (!data.length) break;
          all.push(...data);
        }
        return { data: all };
      })(),
      supabase.from("lesson_types").select("id, name, pay_mode"),
      supabase.from("coach_rates").select("coach_id, lesson_type_id, amount_hkd"),
      supabase.from("expense_claims").select("id, coach_id, amount_hkd, note").eq("period", period).eq("status", "submitted"),
    ]);

  if (coachesError) throw coachesError;
  if (typesError) throw typesError;
  if (claimsError) throw claimsError;
  const reimbursements = new Map<string, number>();
  for (const claim of claims ?? []) reimbursements.set(claim.coach_id, (reimbursements.get(claim.coach_id) ?? 0) + Number(claim.amount_hkd ?? 0));
  const expensesHref = `/employer/expenses?month=${period}`;
  const typeName = new Map((lessonTypes ?? []).map((type) => [type.id, type.name]));
  const payModeByType = new Map(
    (lessonTypes ?? []).map((type) => [type.id, type.pay_mode]),
  );
  const checkins = new Map<string, typeof lessons>();
  const wagesByCoach = new Map<string, Map<string, number>>();
  const shiftsByCoach = new Map<string, PayShift[]>();
  for (const lesson of lessons ?? []) {
    if (!lesson.coach_id) continue;
    if (
      lesson.status === "completed" &&
      payrollPeriodForDate(lessonDayKey(lesson.starts_at)) === period
    ) {
      const rows = checkins.get(lesson.coach_id) ?? [];
      rows.push(lesson);
      checkins.set(lesson.coach_id, rows);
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
  if (ratesError) throw ratesError;
  type Bucket = { name: string; known: number; unknown: number; amount: number };
  const allGroups = new Map<string, Bucket>();
  const pendingByCoach = new Map((coaches ?? []).map(person => {
    const rateMap = new Map((rates ?? []).filter(r => r.coach_id === person.id)
      .map(r => [r.lesson_type_id, hourlyRateOrNull(r.amount_hkd)] as const));
    const pending = (shiftsByCoach.get(person.id) ?? []).filter(r => r.status === "assigned");
    const groups = new Map<string, Bucket>();
    for (const shift of pending) {
      const id = shift.lessonTypeId ?? "";
      const amount = expectedAssignedAmount(shift, hourlyRateOrNull(person.hourly_rate_hkd), rateMap);
      for (const map of [groups, allGroups]) {
        const g = map.get(id) ?? {name:typeName.get(id) ?? "未分類工作",known:0,unknown:0,amount:0};
        if (amount == null) g.unknown++; else { g.known++; g.amount += amount; }
        map.set(id,g);
      }
    }
    return [person.id, {count:pending.length, groups:[...groups.values()]}] as const;
  }));
  const sumKnown = (groups: readonly Bucket[]) => groups.reduce((n,g)=>n+g.amount,0);
  const excluded = (groups: readonly Bucket[]) => {
    const items = groups.filter(g => g.unknown).map(g => `${g.name} ${g.unknown} 節`);
    return items.length ? <small className="excluded-note">未含 {items.join("、")}</small> : null;
  };
  function workLabel(name: string) {
    const fixed: Record<string, number> = {"admin":0,"pt":1,"小組訓練":2,"classpass pt":3,"miit":4,"hyrox":5};
    const key = name.trim().toLowerCase();
    const color = fixed[key] ?? (Array.from(key).reduce((v,c)=>(v*31+c.charCodeAt(0))>>>0,0)%6);
    return <span className={`work-label tone-${color}`}>{name}</span>;
  }
  const breakdown = (groups: readonly Bucket[], labels = true) => groups.length ? groups.map(g=><div className={g.unknown ? "work-type-line has-tbc" : "work-type-line"} key={g.name}>
    {labels ? workLabel(g.name) : g.name} {g.known + g.unknown} 節 · {g.known ? formatMoney(g.amount) : "TBC"}{g.known && g.unknown ? `（另有 ${g.unknown} 節 TBC）` : ""}
  </div>) : "—";
  const allPending = [...allGroups.values()];
  const grandB = (coaches ?? []).reduce((sum,c)=>sum+(reimbursements.get(c.id) ?? 0),0);
  const grandC = grandTotal + grandB;
  const prev = shiftMonth(period, -1);
  const next = shiftMonth(period, 1);

  return (
    <PayrollDisclosure key={period}>
      <span id="payroll-top" tabIndex={-1} aria-label="本期薪資" />
      <Panel title={`本期薪資 | ${period} 結算期（${payrollPeriodLabel(period)}）`}>
        <div className="payroll-toolbar">
        <nav className="period-nav" aria-label="切換結算期">
          <Link
            href={`/employer/salary?month=${prev}`}
            className="text-sm text-stone-600 underline"
          >
            ‹ 上一結算期
          </Link>
          <Link
            href={`/employer/salary?month=${next}`}
            className="text-sm text-stone-600 underline"
          >
            下一結算期 ›
          </Link>
        </nav>
        <div className="payroll-resync">
          <ResyncAirtablePayButton period={period} />
        </div>
        </div>
        <div id="salary-summary" data-period={period} data-tour="employer-salary-totals" className="overflow-x-auto">
          <table className="w-full text-right text-sm tabular-nums">
            <thead><tr>{["同事","工作紀錄","已簽到金額 (A)","報銷金額 (B)","目前金額 (C)","待計金額 (D)","預期金額 (E)"].map(h=><th scope="col" key={h} className="whitespace-nowrap p-2">{h}</th>)}</tr></thead>
            <tbody>{(coaches ?? []).map((person,i) => {
              const checked = checkins.get(person.id) ?? [];
              const a = checked.reduce((sum,r)=>sum+Number(r.earned_amount_hkd ?? 0),0);
              const b = reimbursements.get(person.id) ?? 0;
              const c = a + b;
              const p = pendingByCoach.get(person.id)!;
              return <tr key={person.id} data-row={i} data-staff-kind={person.staff_kind} data-claims={JSON.stringify((claims ?? []).filter(c=>c.coach_id===person.id).map(c=>({id:c.id,amount:Number(c.amount_hkd),note:c.note}))) } className="border-t border-stone-200">
                <th scope="row" className="p-2 text-left">{person.full_name}</th><td className="record-action"><button type="button" aria-expanded={false} aria-controls={`salary-detail-${person.id}`} data-toggle-record={`salary-detail-${person.id}`} className="salary-row-link" aria-label={`${person.full_name}本期工作紀錄`}><svg aria-hidden="true" focusable="false" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"><path d="M6 4h7M6 8h7M6 12h7M2.5 4h.5M2.5 8h.5M2.5 12h.5"/></svg>工作紀錄</button></td>
                <td>{formatMoney(a)}</td>
                <td><Link href={expensesHref} className="underline">{formatMoney(reimbursements.get(person.id) ?? 0)}</Link></td>
                <td>{formatMoney(c)}</td>
                <td className="text-slate-500"><small className="pending-caption">待簽到 {p.count} 節</small>{p.count ? breakdown(p.groups, false) : null}</td>
                <td>{formatMoney(c + sumKnown(p.groups))}{excluded(p.groups)}</td>
              </tr>;
            })}</tbody>
            <tfoot className="bg-slate-50 font-semibold"><tr><th scope="row">全體合計</th><td></td>
              <td>{formatMoney(grandTotal)}</td>
              <td><Link href={expensesHref} className="underline">{formatMoney(grandB)}</Link></td>
              <td>{formatMoney(grandC)}</td>
              <td>{allPending.length && !allPending.some(g=>g.known) ? "TBC" : formatMoney(sumKnown(allPending))}{excluded(allPending)}</td>
              <td>{formatMoney(grandC + sumKnown(allPending))}{excluded(allPending)}</td>
            </tr></tfoot>
          </table>
        </div>
          {(coaches ?? []).map((person,i) => {
            const byType = wagesByCoach.get(person.id) ?? new Map<string, number>();
            const rows = checkins.get(person.id) ?? [];
            const completedByType = new Map<string, number>();
            for (const row of rows) {
              completedByType.set(row.lesson_type_id, (completedByType.get(row.lesson_type_id) ?? 0) + 1);
            }
            const pendingRows = lessons.filter(r => r.coach_id === person.id && r.status === "assigned");
            const pendingRates = new Map((rates ?? []).filter(r => r.coach_id === person.id).map(r => [r.lesson_type_id, hourlyRateOrNull(r.amount_hkd)] as const));
            const pendingGroups = pendingByCoach.get(person.id)?.groups ?? [];
            const total = [...byType.values()].reduce((sum, amount) => sum + amount, 0);
            return (
              <section key={person.id} data-record={i} id={`salary-detail-${person.id}`} tabIndex={-1} hidden className="mt-5 border-t pt-4">
                <header className="record-header"><h2><button type="button" data-toggle-record={`salary-detail-${person.id}`} aria-controls={`salary-detail-${person.id}`} aria-expanded="true"><span>{person.full_name} · 本期工作紀錄</span><span>收起紀錄</span></button></h2></header>
                <section className="salary-subsection" aria-labelledby={`subtotal-${i}`}>
                  <h3 id={`subtotal-${i}`}>工種小計</h3>
                    <div className="overflow-x-auto"><table className="work-subtotals" aria-label={`${person.full_name}工種小計`}>
                      <thead><tr>{["工種","已簽到節數","計算方式","小計"].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
                      <tbody>{[...completedByType].map(([id,n]) => {
                  const entries = rows.filter(r => r.lesson_type_id === id);
                  const missing = entries.filter(r => r.earned_amount_hkd == null).length;
                  const mode = payModeByType.get(id);
                  const ratio = hourlyRateOrNull(person.pay_ratio);
                  const share = ratio != null && ratio > 0 ? `教練分成 ${Number((ratio * 100).toFixed(2))}%` : "教練分成比例";
                  const rate = hourlyRateOrNull((rates ?? []).find(r => r.coach_id === person.id && r.lesson_type_id === id)?.amount_hkd);
                  const hourly = rate ?? hourlyRateOrNull(person.hourly_rate_hkd);
                  const formula = /^ClassPass\b/i.test(typeName.get(id) ?? "") ? "只記錄堂數，薪資另計"
                    : mode === "per_hour" ? `工時 × 時薪${hourly == null ? "" : " " + formatMoney(hourly)}`
                    : mode === "per_student" ? `學生學費合計 × ${share}`
                    : mode === "per_head" ? `預約學費合計 × ${share}（缺價按人頭費率）`
                    : mode === "per_session" ? `節數 × 每節定額${rate == null ? "" : " " + formatMoney(rate)}`
                    : "未有計薪設定";
                  return <tr key={id} data-slip-name={typeName.get(id) ?? "工作"} data-slip-missing={missing} data-slip-mode={mode} data-slip-amount={byType.get(id) ?? 0} data-slip-sessions={n} data-slip-students={entries.reduce((sum,r)=>sum+Math.max(r.lesson_students?.length ?? 0,Number(r.headcount ?? 0)),0)} data-slip-hours={Number(entries.reduce((sum,r)=>sum+(Date.parse(r.ends_at)-Date.parse(r.starts_at))/3600000,0).toFixed(2))}>
                    <th scope="row">{workLabel(typeName.get(id) ?? "工作")}</th>
                    <td>{n} 節</td>
                    <td>{formula}</td>
                    <td>{missing < n ? formatMoney(byType.get(id) ?? 0) : "待計"}{missing > 0 && missing < n ? `（另有 ${missing} 節待計）` : ""}</td>
                  </tr>;
                })}</tbody>
                      <tfoot><tr><th scope="row">已簽到合計</th><td>{rows.length} 節</td><td>各工種小計相加</td><td>{formatMoney(total)}</td></tr>
                      <tr><th scope="row">待簽到估算</th><td>{pendingRows.length} 節</td><td>{breakdown(pendingGroups, false)}</td><td>{pendingRows.length && !pendingGroups.some(g=>g.known) ? "TBC" : formatMoney(sumKnown(pendingGroups))}{excluded(pendingGroups)}</td></tr></tfoot>
                    </table></div>
                    <p className="text-xs text-slate-500">費率及分成按現有設定顯示；小計按簽到紀錄計算。</p>
                </section>
                <section className="salary-subsection" aria-labelledby={`checkins-${i}`}>
                  <h3 id={`checkins-${i}`}>逐節簽到紀錄</h3>
                  {rows.length === 0 ? <p>此結算期尚無已簽到工作</p> : (
                    <div className="overflow-x-auto"><table className="work-subtotals">
                      <caption className="sr-only">{person.full_name} 本期簽到明細，時間為香港時間</caption>
                      <thead><tr>
                        {["日期／工作時間", "時數(小時)", "工種", "學生", "本項薪資"].map(label => <th key={label} scope="col">{label}</th>)}
                      </tr></thead>
                      <tbody>{rows.map(row => {
                        const from = formatDateTime(row.starts_at);
                        const to = formatDateTime(row.ends_at);
                        const hours = (Date.parse(row.ends_at) - Date.parse(row.starts_at)) / 3600000;
                        return <tr key={row.id}>
                          <td className="work-datetime">{from}–{from.slice(0,10) === to.slice(0,10) ? to.slice(11) : to}{attendanceSuffix(row, rows)}</td>
                          <td>{Number.isFinite(hours) && hours >= 0 ? Number(hours.toFixed(2)) : "—"}</td>
                          <td>{workLabel(typeName.get(row.lesson_type_id) ?? "工作")}</td>
                          <td>{nestedStudentNames(row).join("、") || "—"}</td>
                          <td><DataValue figure>{row.earned_amount_hkd == null ? "未有金額" : formatMoney(Number(row.earned_amount_hkd))}</DataValue></td>
                        </tr>;
                      })}</tbody>
                    <tfoot><tr><th scope="row" colSpan={4}>已簽到小計 · {rows.length} 節</th>
                      <td>{rows.every(r => r.earned_amount_hkd == null) ? "待計" : formatMoney(total)}{rows.some(r => r.earned_amount_hkd == null) && <small className="excluded-note">未含 {rows.filter(r => r.earned_amount_hkd == null).length} 節待計金額</small>}</td></tr></tfoot>
                    </table></div>
                )}
                </section>
                <section className="salary-subsection" aria-labelledby={`pending-${i}`}>
                <h3 id={`pending-${i}`}>待簽到紀錄</h3>
                {pendingRows.length ? <div className="overflow-x-auto"><table className="work-subtotals" aria-label={`${person.full_name}待簽到明細`}>
                  <thead><tr>{["日期／工作時間","時數(小時)","工種","學生","估算金額"].map(h=><th key={h} scope="col">{h}</th>)}</tr></thead>
                  <tbody>{pendingRows.map(r=>{
                    const start = formatDateTime(r.starts_at), end = formatDateTime(r.ends_at);
                    const amount = expectedAssignedAmount({startsAt:r.starts_at,endsAt:r.ends_at,payMode:payModeByType.get(r.lesson_type_id),lessonTypeId:r.lesson_type_id}, hourlyRateOrNull(person.hourly_rate_hkd),pendingRates);
                    return <tr key={r.id}><td className="work-datetime">{start}–{start.slice(0,10)===end.slice(0,10)?end.slice(11):end}</td><td>{Number(((Date.parse(r.ends_at)-Date.parse(r.starts_at))/3600000).toFixed(2))}</td><td>{workLabel(typeName.get(r.lesson_type_id) ?? "工作")}</td><td>{nestedStudentNames(r).join("、") || (typeName.get(r.lesson_type_id)?.trim().toLowerCase() === "admin" ? "—" : "TBC")}</td><td>{amount == null ? "TBC" : formatMoney(amount)}</td></tr>;
                  })}</tbody>
                  <tfoot><tr><th scope="row" colSpan={4}>待簽到估算合計 · {pendingRows.length} 節</th><td>{pendingGroups.some(g=>g.known) ? formatMoney(sumKnown(pendingGroups)) : "TBC"}{excluded(pendingGroups)}</td></tr></tfoot>
                </table></div> : <p className="text-sm text-slate-500">本期沒有待簽到工作</p>}
                </section>
              </section>
            );
          })}
          {(coaches ?? []).length === 0 ? (
            <p>沒有帳號</p>
          ) : null}

      </Panel>
    <a hidden className="payroll-to-top" href="#payroll-top" aria-label="返回頂部" title="返回頂部">↑</a>
    </PayrollDisclosure>
  );
}

