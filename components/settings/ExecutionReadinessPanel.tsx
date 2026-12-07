'use client';
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useSession } from '@/components/SessionProvider';
import { useLocale } from '@/lib/i18n/client';

// Proposed VI/EN copy, pending BA review. No client execution authority.
const copy = {
  vi: { title: 'Điều kiện thực thi ngân sách', warning: 'Thực thi vẫn bị chặn. Kiểm tra này chỉ đọc điều kiện cục bộ; chưa xác minh môi trường chạy thật hoặc biên nhận độc lập.', check: 'Kiểm tra chỉ đọc', loading: 'Đang kiểm tra…', error: 'Không thể kiểm tra. Hãy kiểm tra phiên Admin và thử lại.', summary: 'Đã kiểm tra cục bộ. Chưa đủ bằng chứng để thực thi.', details: 'Chi tiết điều kiện và bằng chứng còn thiếu', database: 'Ledger cục bộ', marker: 'Dấu đăng ký', schema: 'Schema', enrollment: 'Đối chiếu domain (không xác nhận tài khoản)', missing: 'Chưa có', available: 'Có', unavailable: 'Không kiểm tra được', not_checked: 'Chưa kiểm tra', compatible: 'Khớp schema đã khai báo', incompatible: 'Không khớp schema đã khai báo', unverified: 'Chưa xác minh', domain_verified: 'Khớp domain cục bộ', offline: 'Test mã nguồn offline không xác minh mount chung, toàn bộ writer, transport hoặc biên nhận thật.' },
  en: { title: 'Budget execution prerequisites', warning: 'Execution remains blocked. This inspection reads local prerequisites only; live runtime and independent receipts are unverified.', check: 'Inspect read-only', loading: 'Inspecting…', error: 'Inspection unavailable. Check your Admin session and try again.', summary: 'Local inspection complete. Execution evidence is still missing.', details: 'Prerequisites and missing evidence', database: 'Local ledger', marker: 'Enrollment marker', schema: 'Schema', enrollment: 'Domain match (does not verify an account)', missing: 'Missing', available: 'Available', unavailable: 'Unavailable', not_checked: 'Not checked', compatible: 'Matches declared schema', incompatible: 'Does not match declared schema', unverified: 'Unverified', domain_verified: 'Local domain matches', offline: 'Offline code tests do not verify shared storage, all writers, live transport or receipts.' },
};
type Local = { database: 'missing' | 'available' | 'unavailable'; marker: 'missing' | 'available' | 'unavailable'; schema: 'not_checked' | 'compatible' | 'incompatible'; enrollment: 'unverified' | 'domain_verified' };
const blockers = ['canonical_mount_shared_across_all_writers_unqualified', 'runtime_rest_proxy_single_attempt_unqualified', 'outside_writer_exclusion_unqualified', 'exact_business_canary_scope_not_supplied'] as const;
export default function ExecutionReadinessPanel() {
  const locale = useLocale(); const labels = copy[locale]; const { user, loading } = useSession();
  const [busy, setBusy] = useState(false); const [error, setError] = useState(false); const [local, setLocal] = useState<Local | null>(null);
  const pending = useRef(false);
  async function inspect() {
    if (pending.current) return;
    pending.current = true; setBusy(true); setError(false); setLocal(null);
    const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), 7000);
    try {
      const response = await fetch('/api/automation/execution-readiness', { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: '{}', signal: controller.signal });
      const result = await response.json();
      const x = result.local;
      if (!response.ok || result.executionAllowed !== false || result.status !== 'integration_blocked' || !x ||
        !['missing', 'available', 'unavailable'].includes(x.database) || !['missing', 'available', 'unavailable'].includes(x.marker) ||
        !['not_checked', 'compatible', 'incompatible'].includes(x.schema) || !['unverified', 'domain_verified'].includes(x.enrollment)) throw new Error('UNAVAILABLE');
      setLocal({ database: x.database, marker: x.marker, schema: x.schema, enrollment: x.enrollment });
    } catch { setError(true); }
    finally { clearTimeout(timer); pending.current = false; setBusy(false); }
  }
  if (loading || user?.role !== 'super_admin' || user.id.startsWith('seo_')) return null;
  return <section aria-label={labels.title} aria-busy={busy} className="space-y-3 rounded-xl border border-border bg-card p-4 text-card-foreground">
    <h3 className="font-semibold">{labels.title}</h3>
    <p className="text-sm text-muted-foreground">{labels.warning}</p>
    <Button type="button" variant="outline" disabled={busy} onClick={() => void inspect()}>{labels.check}</Button>
    {busy && <p role="status">{labels.loading}</p>}
    {error && <p role="alert" className="text-destructive">{labels.error}</p>}
    {local && <><p role="status">{labels.summary}</p><details className="text-sm"><summary className="cursor-pointer">{labels.details}</summary>
      <dl className="my-3 grid gap-2 sm:grid-cols-2">{(['database', 'marker', 'schema', 'enrollment'] as const).map(key => <div key={key}><dt className="text-muted-foreground">{labels[key]}</dt><dd>{labels[local[key]]}</dd></div>)}</dl>
      <p>{labels.offline}</p><ul className="mt-2 space-y-1">{blockers.map(code => <li key={code}><code className="break-all text-xs">{code}</code></li>)}</ul>
    </details></>}
  </section>;
}
