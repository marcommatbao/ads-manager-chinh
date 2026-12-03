"use client";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { useLocale } from "@/lib/i18n/client";

// Proposed disclosure wording (VI/EN), pending BA review.
const messages = {
  vi: {
    history: (count: number) => `Lịch sử đối soát Teams (${count} bản ghi trên trang)`,
    previous: "Trang trước", next: "Trang sau", title: "Đối soát thông báo Teams", loading: "Đang tải…", refresh: "Tải lại", error: "Không thể tải hoặc ghi trạng thái. Tải lại trước khi thử tiếp.",
    ready: "Sổ ghi nhận sẵn sàng", not_provisioned: "Chưa khởi tạo", ledger_missing: "Mất sổ đã khởi tạo — chặn gửi. Cần khôi phục bản sao lưu.", unavailable: "Sổ lỗi, thiếu dấu khởi tạo hoặc không ghi được — chặn gửi.",
    warning: "HTTP được chấp nhận chưa chứng minh thẻ đã xuất hiện trên Teams. Chưa rõ kết quả vẫn bị chặn. Đối soát chỉ ghi kết luận của người kiểm tra, không giải phóng hoặc gửi lại.",
    confirm: "Tôi đã xác minh đây là lần khởi tạo đầu tiên trên volume bền vững dùng chung và giữ nguyên lịch sử cũ. Nếu cả sổ lẫn dấu khởi tạo đã mất, phải khôi phục bản sao lưu trước.",
    provision: "Khởi tạo sổ — không gửi thông báo", empty: "Chưa có bản ghi.", accepted: "HTTP chấp nhận; chưa xác minh Teams", claimed: "Chưa rõ kết quả — cần kiểm tra", delivered: "Người kiểm tra xác nhận đã nhận", not_delivered: "Người kiểm tra xác nhận chưa nhận — vẫn chặn gửi lại",
    reason: "Nguồn kiểm tra", channel_checked: "Đã kiểm tra kênh", workflow_checked: "Đã kiểm tra workflow", provider_evidence: "Bằng chứng nhà cung cấp", evidence: "Mã phiếu/bằng chứng (3–120 ký tự; không chứa URL, dữ liệu cá nhân hoặc bí mật)", record: "Ghi kết luận", saved: "Đã ghi; không gửi thông báo.", totals: "Tổng trạng thái gốc", outcomes: "Kết luận mới nhất", limit: "Mỗi trang có tối đa 100 bản ghi; số đếm áp dụng toàn sổ.",
  },
  en: {
    history: (count: number) => `Teams reconciliation history (${count} records on this page)`,
    previous: "Previous page", next: "Next page", title: "Teams notification reconciliation", loading: "Loading…", refresh: "Refresh", error: "Unable to read or save. Refresh before retrying.",
    ready: "Ledger ready", not_provisioned: "Not provisioned", ledger_missing: "Provisioned ledger missing — sends blocked. Restore a backup.", unavailable: "Ledger invalid, marker missing or storage unwritable — sends blocked.",
    warning: "HTTP acceptance does not prove a card appeared in Teams. Unknown outcomes remain blocked. Reconciliation records a human conclusion; it never releases or resends.",
    confirm: "I verified this is first-use setup on the shared persistent volume and legacy history is preserved. If both ledger and marker were lost, restore a backup first.",
    provision: "Provision ledger — no messages sent", empty: "No records yet.", accepted: "HTTP accepted; Teams delivery unverified", claimed: "Unknown outcome — review required", delivered: "Human confirmed delivered", not_delivered: "Human confirmed not delivered — resend still blocked",
    reason: "Evidence source", channel_checked: "Channel checked", workflow_checked: "Workflow checked", provider_evidence: "Provider evidence", evidence: "Ticket/evidence ID (3–120 characters; no URLs, personal data or secrets)", record: "Record conclusion", saved: "Recorded; no messages sent.", totals: "Original state totals", outcomes: "Latest conclusions", limit: "Up to 100 records per page; counts cover the entire ledger.",
  },
};
type Row = { key: string; record_id: number | null; event: string; state: "claimed" | "accepted"; claimed_at: number; accepted_at: number | null; revision: number; conclusion: "delivered" | "not_delivered" | null; audit: { revision: number; recorded_at: number; conclusion: "delivered" | "not_delivered"; reason: "channel_checked" | "workflow_checked" | "provider_evidence"; evidence: string }[] };
type Status = { readiness: "ready" | "not_provisioned" | "ledger_missing" | "unavailable"; ledgerId?: string; counts?: { state: "claimed" | "accepted"; count: number }[]; outcomes?: { conclusion: "delivered" | "not_delivered"; count: number }[]; rows?: Row[] };
const endpoint = "/api/settings/notifications/claims";
export function TeamsClaims() {
  const locale = useLocale(); const t = messages[locale];
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState<Status>(); const [busy, setBusy] = useState(true); const [error, setError] = useState(false); const [denied, setDenied] = useState(false); const [confirmed, setConfirmed] = useState(false); const [saved, setSaved] = useState(false);
  const load = useCallback(async () => {
    setBusy(true); setError(false);
    try { const res = await fetch(`${endpoint}?offset=${offset}`, { cache: "no-store" }); if ([401,403].includes(res.status)) { setDenied(true); return; } if (!res.ok) throw Error(); setData(await res.json()); }
    catch { setError(true); } finally { setBusy(false); }
  }, [offset]);
  useEffect(() => { const timer = setTimeout(() => void load(), 0); return () => clearTimeout(timer); }, [load]);
  async function mutate(body: unknown) {
    setBusy(true); setError(false); setSaved(false);
    try { const res = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); if (!res.ok) throw Error(); setSaved(true); setConfirmed(false); await load(); }
    catch { setError(true); } finally { setBusy(false); }
  }
  if (denied) return null;
  return <section className="rounded-lg border p-4 space-y-3 min-w-0 break-words" aria-label={t.title} aria-busy={busy}>
    <h2 className="font-semibold">{t.title}</h2><p className="text-sm">{t.warning}</p>
    <Button variant="outline" disabled={busy} onClick={() => void load()}>{busy ? t.loading : t.refresh}</Button>
    {error && <p role="alert" className="text-red-700">{t.error}</p>}
    {saved && <p role="status">{t.saved}</p>}
    {data && <p role="status">{t[data.readiness]}</p>}
    {data?.readiness === "not_provisioned" && <div className="space-y-2"><label className="flex gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />{t.confirm}</label><Button disabled={busy || !confirmed || error} onClick={() => void mutate({ operation: "provision", confirmation: "FIRST_USE_PERSISTENT_VOLUME" })}>{t.provision}</Button></div>}
    {data?.readiness === "ready" && <>
      <p className="text-sm">{t.totals}: {data.counts?.map(c => `${t[c.state]}: ${c.count}`).join("; ") || "0"}</p>
      <p className="text-sm">{t.outcomes}: {data.outcomes?.map(c => `${t[c.conclusion]}: ${c.count}`).join("; ") || "0"}</p><p className="text-xs">{t.limit}</p>
      <details className="min-w-0 space-y-3">
      <summary className="cursor-pointer rounded text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2">{t.history(data.rows?.length ?? 0)}</summary>
      {!data.rows?.length && <p>{t.empty}</p>}
      <div className="flex flex-wrap gap-2"><Button variant="outline" disabled={busy || offset === 0} onClick={() => setOffset(Math.max(0, offset - 100))}>{t.previous}</Button><Button variant="outline" disabled={busy || (data.rows?.length ?? 0) < 100 || offset >= 1000000} onClick={() => setOffset(offset + 100)}>{t.next}</Button></div>
      {data.rows?.map(row => <details key={row.key} className="border-t pt-3 space-y-2 text-sm min-w-0 break-words">
        <summary className="cursor-pointer rounded focus-visible:outline-2 focus-visible:outline-offset-2">{new Date(row.claimed_at).toLocaleString(locale)} · {row.event} · ID: {row.record_id ?? "—"} · <code>{row.key.slice(0,16)}</code> · {t[row.state]}{row.conclusion && <> · {t[row.conclusion]}</>}</summary>
        {row.accepted_at && <p>{t.accepted}: {new Date(row.accepted_at).toLocaleString(locale)}</p>}
        {row.audit.map(a => <p key={a.revision}>#{a.revision} · {new Date(a.recorded_at).toLocaleString(locale)} · {t[a.conclusion]} · {t[a.reason]} · {a.evidence}</p>)}
        <form className="flex flex-wrap gap-2 items-end" onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget); void mutate({ key: row.key, ledgerId: data.ledgerId, expectedState: row.state, expectedRevision: row.revision, conclusion: f.get("conclusion"), reason: f.get("reason"), evidence: f.get("evidence") }); }}>
          <label className="min-w-0 w-full"><span className="sr-only">{t.record}</span><select name="conclusion" required defaultValue="" className="border rounded p-2 w-full min-w-0"><option value="" disabled>{t.record}</option><option value="delivered">{t.delivered}</option><option value="not_delivered">{t.not_delivered}</option></select></label>
          <label className="min-w-0 w-full">{t.reason}<select name="reason" className="border rounded p-2 block w-full min-w-0"><option value="channel_checked">{t.channel_checked}</option><option value="workflow_checked">{t.workflow_checked}</option><option value="provider_evidence">{t.provider_evidence}</option></select></label>
          <label className="grow min-w-0 w-full">{t.evidence}<input required name="evidence" minLength={3} maxLength={120} pattern={"[A-Za-z][A-Za-z0-9_.:\\-]{2,119}"} className="border rounded p-2 w-full" /></label>
          <Button disabled={busy || error} type="submit">{t.record}</Button>
        </form>
      </details>)}
      </details>
    </>}
  </section>;
}
