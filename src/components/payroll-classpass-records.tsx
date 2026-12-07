import { formatDateTime } from "@/lib/format";

export function PayrollClassPassRecords({ records }: {
  records: { id: string; starts_at: string; status: string }[];
}) {
  if (!records.length) return null;
  return (
    <section className="my-4 rounded-lg border border-stone-200 p-4">
      <h3 className="font-semibold">ClassPass 課堂紀錄</h3>
      <p className="mt-1 text-sm text-stone-600">款項由系統外處理，以下課堂不計入本期薪酬。</p>
      <ul className="mt-2 divide-y divide-stone-100">
        {records.map(row => <li key={row.id} className="flex justify-between gap-3 py-2 text-sm">
          <span>{formatDateTime(row.starts_at)} · {row.status === "completed" ? "已簽到" : "待簽到"}</span>
          <span className="shrink-0">系統發放 HK$0</span>
        </li>)}
      </ul>
    </section>
  );
}
