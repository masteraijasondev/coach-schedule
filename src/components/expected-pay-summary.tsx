import { DataValue } from "@/components/data-value";
import { formatMoney, sumMoney } from "@/lib/format";

export function formatExpectedPay(expected: number | null): string {
  return expected == null ? "—" : formatMoney(expected);
}

export function ExpectedPaySummary({
  confirmed,
  expected,
  reimbursement,
  compact = false,
  tour,
}: {
  confirmed: number;
  /** Unregistered hourly estimate only; summary shows confirmed + this as 預期合計. */
  expected: number | null;
  /** Submitted expense claims for the same payroll period. */
  reimbursement?: number;
  compact?: boolean;
  tour?: string;
}) {
  const confirmedClass = compact
    ? "text-base font-bold tabular-nums tracking-tight"
    : "text-2xl font-bold tabular-nums tracking-tight";
  const labelClass = "text-sm text-stone-600";
  const pending =
    expected != null && Number.isFinite(expected) && expected > 0
      ? expected
      : null;
  const projected =
    pending == null
      ? null
      : Math.round((confirmed + pending) * 100) / 100;
  const payout =
    reimbursement == null ? null : sumMoney([confirmed, reimbursement]);

  return (
    <div data-tour={tour} className="text-right">
      <p className={labelClass}>已確認薪金</p>
      <p className={confirmedClass}>{formatMoney(confirmed)}</p>
      {payout == null ? null : (
        <>
          <p className={labelClass}>
            ＋ 報銷 <DataValue figure>{formatMoney(reimbursement ?? 0)}</DataValue>
          </p>
          <p className={`${labelClass} mt-1`}>＝ 最終出糧</p>
          <p className={confirmedClass}>{formatMoney(payout)}</p>
        </>
      )}
      {projected == null ? null : (
        <p className={labelClass}>
          預期合計（已確認＋未簽到薪金）{" "}
          <DataValue figure>{formatMoney(projected)}</DataValue>
        </p>
      )}
    </div>
  );
}
