"use client";
import Script from "next/script";
import { useEffect, type ReactNode } from "react";

export function PayrollDisclosure({children}: {children: ReactNode}) {
  useEffect(() => {
    window.dispatchEvent(new Event("ssf-payroll-ready"));
    const top = document.getElementById("payroll-top");
    const link = document.querySelector<HTMLAnchorElement>(".payroll-to-top");
    if (!top || !link) return;
    const observer = new IntersectionObserver(() => {
      link.hidden = top.getBoundingClientRect().bottom >= 0;
    });
    observer.observe(top);
    return () => observer.disconnect();
  }, []);
  return <div className="payroll space-y-6" onClick={event => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest("a,input,#salary-summary td:nth-child(n+8)")) return;
    const trigger = target.closest<HTMLButtonElement>("button[data-toggle-record]") ??
      target.closest("tr[data-row]")?.querySelector<HTMLButtonElement>("button[data-toggle-record]");
    if (!trigger) return;
    const root = event.currentTarget;
    const id = trigger.dataset.toggleRecord;
    const open = root.dataset.activeRecord === id ? "" : id ?? "";
    root.dataset.activeRecord = open;
    root.querySelectorAll<HTMLElement>("[data-record]").forEach(panel => {
      panel.hidden = panel.id !== open;
    });
    root.querySelectorAll<HTMLButtonElement>(".salary-row-link").forEach(button => {
      button.setAttribute("aria-expanded", String(button.dataset.toggleRecord === open));
    });
  }}>{children}<Script src="/payroll/payslips-v1.js" strategy="afterInteractive" /></div>;
}
