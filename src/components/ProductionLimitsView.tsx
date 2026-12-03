import { AlertTriangle, Clock, RefreshCw, Save, ShieldCheck } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';
import { ProductionLimitsStatus } from '../types';

function formatCountdown(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (d > 0) return `${d}d ${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m`;
  return `${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m ${String(sec).padStart(2, '0')}s`;
}

export function ProductionLimitsView({
  onRefresh,
  isFounder = true,
}: {
  onRefresh: () => void;
  isFounder?: boolean;
}) {
  const [status, setStatus] = useState<ProductionLimitsStatus | null>(null);
  const [form, setForm] = useState<Record<string, number | string | boolean>>({});
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [, setTick] = useState(0);

  const loadLimits = useCallback(async () => {
    try {
      const data = await apiFetch<ProductionLimitsStatus>('/api/limits');
      setStatus(data);
      setForm({
        daily_long_max: data.config.daily_long_max,
        daily_short_max: data.config.daily_short_max,
        daily_total_max: data.config.daily_total_max,
        weekly_long_max: data.config.weekly_long_max,
        weekly_short_max: data.config.weekly_short_max,
        weekly_total_max: data.config.weekly_total_max,
        monthly_long_max: data.config.monthly_long_max,
        monthly_short_max: data.config.monthly_short_max,
        monthly_total_max: data.config.monthly_total_max,
        yearly_long_max: data.config.yearly_long_max,
        yearly_short_max: data.config.yearly_short_max,
        yearly_total_max: data.config.yearly_total_max,
        timezone: data.config.timezone,
        enabled: data.config.enabled === 1,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to load production limits.',
      });
    }
  }, []);

  useEffect(() => {
    loadLimits();
  }, [loadLimits]);

  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    try {
      const updated = await apiFetch<ProductionLimitsStatus>('/api/limits', {
        method: 'PUT',
        body: JSON.stringify({
          ...form,
          enabled: form.enabled ? 1 : 0,
          reason: reason.trim() || 'Owner manual ceiling update',
        }),
      });
      setStatus(updated);
      setReason('');
      setNotice({
        type: 'ok',
        text: 'Strict production limits saved and audited in SQLite.',
      });
      onRefresh();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to save limits.',
      });
    } finally {
      setSaving(false);
    }
  }

  const periods = status
    ? [
        status.periods.daily,
        status.periods.weekly,
        status.periods.monthly,
        status.periods.yearly,
      ]
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-6">
        <div>
          <p className="font-mono text-xs text-[#93C5FD]">
            GLOBAL CEILING CONTROLLER · TIMEZONE: {status?.config.timezone || 'Africa/Lagos'}
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold text-white">
            Production Limits & Reset Schedule
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Strict calendar-bound production caps enforced across manual runs, batch automation, source-video jobs, and scheduled autopilot.
          </p>
        </div>
        <button
          type="button"
          onClick={loadLimits}
          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/10 bg-[#111115] px-3 py-2 text-xs text-zinc-200 hover:bg-white/5"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh Status
        </button>
      </div>

      {status?.primaryLockBanner && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
          <div className="space-y-1">
            <p className="font-mono font-bold text-amber-300">
              {status.primaryLockBanner.title} · Resets in{' '}
              {formatCountdown(status.primaryLockBanner.countdownSeconds)}
            </p>
            <p>{status.primaryLockBanner.message}</p>
            <p className="font-mono text-[11px] text-amber-200/80">
              Next window opens: {status.primaryLockBanner.nextResetLocal}
            </p>
          </div>
        </div>
      )}

      {notice && (
        <div
          className={`rounded-lg border px-4 py-3 text-xs ${
            notice.type === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
              : 'border-red-500/30 bg-red-500/10 text-red-200'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* Live Period Usage Cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
        {periods.map((p) => (
          <div
            key={p.period}
            className={`rounded-xl border p-5 ${
              p.lockedAny
                ? 'border-amber-500/40 bg-amber-500/5'
                : 'border-white/10 bg-[#111115]'
            }`}
          >
            <div className="flex items-center justify-between font-mono text-xs">
              <span className="font-semibold uppercase text-white">{p.label}</span>
              <span className={p.lockedAny ? 'text-amber-300' : 'text-emerald-400'}>
                {p.lockedAny ? 'LOCKED' : 'OPEN'}
              </span>
            </div>
            <p className="mt-2 font-mono text-2xl font-bold text-white tabular-nums">
              {p.totalUsed} / {p.totalMax}
            </p>
            <p className="mt-1 font-mono text-[11px] text-zinc-400 tabular-nums">
              Long: {p.longUsed}/{p.longMax} · Shorts: {p.shortUsed}/{p.shortMax}
            </p>
            <p className="mt-2 flex items-center gap-1 font-mono text-[11px] text-zinc-500 tabular-nums">
              <Clock className="h-3 w-3" />
              Reset: {formatCountdown(p.countdownSeconds)}
            </p>
          </div>
        ))}
      </div>

      {/* Editable Strict Ceiling Matrix */}
      <form
        onSubmit={handleSave}
        className="space-y-5 rounded-xl border border-white/10 bg-[#111115] p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
          <div>
            <h2 className="font-display text-base font-semibold text-white">
              Configure Strict Period Ceilings
            </h2>
            <p className="text-xs text-zinc-400">
              Changes take effect immediately across all workspaces and background workers.
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-zinc-200">
            <input
              type="checkbox"
              checked={Boolean(form.enabled)}
              onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
              className="h-4 w-4 accent-[#3B82F6]"
            />
            Enforce Global Limits
          </label>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
          {(
            [
              ['Daily', 'daily'],
              ['Weekly', 'weekly'],
              ['Monthly', 'monthly'],
              ['Yearly', 'yearly'],
            ] as const
          ).map(([title, prefix]) => (
            <div key={prefix} className="space-y-3 rounded-lg border border-white/10 bg-[#09090B] p-4">
              <p className="font-mono text-xs font-semibold uppercase text-[#93C5FD]">
                {title} Limits
              </p>
              <div>
                <label className="block text-[11px] text-zinc-400">Max Long (16:9)</label>
                <input
                  type="number"
                  min={0}
                  value={Number(form[`${prefix}_long_max`] ?? 0)}
                  onChange={(e) =>
                    setForm({ ...form, [`${prefix}_long_max`]: Number(e.target.value) })
                  }
                  className="mt-1 w-full rounded border border-white/10 bg-[#111115] px-2.5 py-1.5 font-mono text-xs text-white outline-none focus:border-[#3B82F6]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-400">Max Shorts (9:16)</label>
                <input
                  type="number"
                  min={0}
                  value={Number(form[`${prefix}_short_max`] ?? 0)}
                  onChange={(e) =>
                    setForm({ ...form, [`${prefix}_short_max`]: Number(e.target.value) })
                  }
                  className="mt-1 w-full rounded border border-white/10 bg-[#111115] px-2.5 py-1.5 font-mono text-xs text-white outline-none focus:border-[#3B82F6]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-400">Max Combined Total</label>
                <input
                  type="number"
                  min={0}
                  value={Number(form[`${prefix}_total_max`] ?? 0)}
                  onChange={(e) =>
                    setForm({ ...form, [`${prefix}_total_max`]: Number(e.target.value) })
                  }
                  className="mt-1 w-full rounded border border-white/10 bg-[#111115] px-2.5 py-1.5 font-mono text-xs text-white outline-none focus:border-[#3B82F6]"
                />
              </div>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-zinc-300">Calendar Reset Timezone</label>
            <input
              value={String(form.timezone ?? 'Africa/Lagos')}
              onChange={(e) => setForm({ ...form, timezone: e.target.value })}
              className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 font-mono text-xs text-white outline-none focus:border-[#3B82F6]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-300">Audit Note / Reason</label>
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Increasing weekly output after quota upgrade"
              className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white outline-none focus:border-[#3B82F6]"
            />
          </div>
        </div>

        <div className="flex items-center justify-between gap-3">
          {!isFounder ? (
            <p className="font-mono text-[11px] text-amber-300">
              READ-ONLY VIEW · Global production limits can only be edited by the Founder Studio administrator.
            </p>
          ) : (
            <span />
          )}
          <button
            type="submit"
            disabled={saving || !isFounder}
            className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-[#3B82F6] px-5 py-2 text-xs font-semibold text-white hover:bg-[#2563EB] disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Saving Limits...' : 'Save Production Limits'}
          </button>
        </div>
      </form>

      {/* Audit Log */}
      <div className="overflow-hidden rounded-xl border border-white/10 bg-[#111115]">
        <div className="flex items-center gap-2 border-b border-white/10 px-5 py-4">
          <ShieldCheck className="h-4 w-4 text-emerald-400" />
          <h2 className="font-display text-sm font-semibold text-white">
            Production Limit Audit Ledger
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/10 font-mono text-zinc-400">
              <tr>
                <th className="px-4 py-3">Timestamp</th>
                <th className="px-4 py-3">Actor</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {(status?.auditLogs || []).length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-6 text-center text-zinc-500">
                    No limit adjustments recorded yet.
                  </td>
                </tr>
              ) : (
                (status?.auditLogs || []).map((log) => (
                  <tr key={log.id}>
                    <td className="px-4 py-2.5 font-mono text-zinc-400 tabular-nums">
                      {log.created_at.slice(0, 19).replace('T', ' ')}
                    </td>
                    <td className="px-4 py-2.5 text-white">{log.actor}</td>
                    <td className="px-4 py-2.5 font-mono text-[#93C5FD]">{log.action}</td>
                    <td className="px-4 py-2.5 text-zinc-300">{log.reason}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
