"use client";

import { Alert } from "@/components/alert";
import { buttonTone } from "@/components/button-styles";
import { LoadingSpinner } from "@/components/loading-spinner";
import { resyncAirtableLessonPayAction } from "@/actions/lesson-pay";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";

type Props = {
  period: string;
  coachId?: string;
};

export function ResyncAirtablePayButton({ period, coachId }: Props) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [pending, startTransition] = useTransition();
  const scopeLabel = coachId ? "此同事" : "全部同事";

  function run() {
    setError(null);
    setSummary(null);
    dialog.current?.close();
    startTransition(async () => {
      try {
        const result = await resyncAirtableLessonPayAction({
          period,
          ...(coachId ? { coachId } : {}),
        });
        if (!result.ok) {
          setError(result.error);
          return;
        }
        const { updated, unchanged, skipped } = result.data;
        setSummary(
          `已更新 ${updated} 堂 · 無需改 ${unchanged} · 略過 ${skipped}`,
        );
        router.refresh();
      } catch (err) {
        console.error("[ResyncAirtablePayButton]", { error: err });
        setError("跟 Airtable 重算失敗");
      }
    });
  }

  return (
    <div className="space-y-2">
      <button type="button" aria-haspopup="dialog" disabled={pending} className={buttonTone.secondary}
        onClick={() => { setSummary(null); setError(null); dialog.current?.showModal(); }}>
        {pending ? <LoadingSpinner size="sm" label="重算中…" /> : "跟 Airtable 重算 PT／MIIT"}
      </button>
      <dialog ref={dialog} className="salary-sync-dialog" aria-label="跟 Airtable 重算 PT／MIIT">
        <h3>跟 Airtable 重算 PT／MIIT</h3>
        <p>會用而家 Airtable 學費 × 分成，覆寫 {period} 結算期{scopeLabel}已簽到 PT／MIIT 課堂嘅學費同人工。確定要繼續？</p>
        <div><button autoFocus type="button" className={buttonTone.secondary} onClick={() => dialog.current?.close()}>返回</button>
        <button type="button" className={buttonTone.primary} onClick={run}>確定重算</button></div>
      </dialog>
      {summary ? (
        <Alert variant="filled" severity="success">
          {summary}
        </Alert>
      ) : null}
      {error ? (
        <Alert variant="filled" severity="error">
          {error}
        </Alert>
      ) : null}
    </div>
  );
}

