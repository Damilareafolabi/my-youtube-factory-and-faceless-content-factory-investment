import { Database, Save } from 'lucide-react';
import { useEffect, useState } from 'react';
import { apiFetch, formatUsd, getAuthHeaders, refreshAuthSession } from '../lib/api';
import { ApiConfig, CostSummaryResponse } from '../types';

export function CostManagementView({ costs }: { costs: CostSummaryResponse | null }) {
  if (!costs) {
    return (
      <div className="rounded-xl border border-white/10 bg-[#111115] p-6 text-sm text-zinc-400">
        Loading cost telemetry...
      </div>
    );
  }

  const pct =
    costs.summary.monthlyBudgetUsd > 0
      ? Math.min(100, Math.round((costs.summary.monthlyUsd / costs.summary.monthlyBudgetUsd) * 100))
      : 0;

  return (
    <div className="space-y-6">
      <div className="border-b border-white/10 pb-6">
        <h1 className="font-display text-2xl font-bold text-white">Cost Management & Budgets</h1>
        <p className="mt-1 text-sm text-zinc-400">
          Track actual Gemini, TTS, Image, and Veo provider costs per channel and enforce monthly spending caps.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-white/10 bg-[#111115] p-5">
          <p className="text-xs text-zinc-400">Daily Spend</p>
          <p className="mt-1.5 font-mono text-xl font-semibold text-white tabular-nums">
            {formatUsd(costs.summary.dailyUsd)}
          </p>
        </div>
        <div className="rounded-xl border border-white/10 bg-[#111115] p-5">
          <p className="text-xs text-zinc-400">7-Day Spend</p>
          <p className="mt-1.5 font-mono text-xl font-semibold text-white tabular-nums">
            {formatUsd(costs.summary.weeklyUsd)}
          </p>
        </div>
        <div className="rounded-xl border border-white/10 bg-[#111115] p-5">
          <p className="text-xs text-zinc-400">Monthly Spend</p>
          <p className="mt-1.5 font-mono text-xl font-semibold text-white tabular-nums">
            {formatUsd(costs.summary.monthlyUsd)}
          </p>
        </div>
        <div className="rounded-xl border border-white/10 bg-[#111115] p-5">
          <p className="text-xs text-zinc-400">Monthly Budget Cap</p>
          <p className="mt-1.5 font-mono text-xl font-semibold text-[#3B82F6] tabular-nums">
            ${costs.summary.monthlyBudgetUsd.toFixed(2)} ({pct}%)
          </p>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/5">
            <div
              className={`h-full ${pct >= 90 ? 'bg-red-500' : 'bg-[#3B82F6]'}`}
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="overflow-hidden rounded-xl border border-white/10 bg-[#111115]">
          <div className="border-b border-white/10 px-5 py-4">
            <h2 className="font-display text-sm font-semibold text-white">Spend by Channel</h2>
          </div>
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/10 font-mono text-zinc-400">
              <tr>
                <th className="px-5 py-3">Channel</th>
                <th className="px-5 py-3 text-right">Operations</th>
                <th className="px-5 py-3 text-right">Total USD</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {costs.byChannel.map((row) => (
                <tr key={row.channel_name}>
                  <td className="px-5 py-3 font-medium text-white">{row.channel_name}</td>
                  <td className="px-5 py-3 text-right font-mono text-zinc-300 tabular-nums">
                    {row.operations}
                  </td>
                  <td className="px-5 py-3 text-right font-mono text-white tabular-nums">
                    {formatUsd(row.total_usd)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="overflow-hidden rounded-xl border border-white/10 bg-[#111115]">
          <div className="border-b border-white/10 px-5 py-4">
            <h2 className="font-display text-sm font-semibold text-white">Spend by AI Provider</h2>
          </div>
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/10 font-mono text-zinc-400">
              <tr>
                <th className="px-5 py-3">Provider / Model</th>
                <th className="px-5 py-3 text-right">Calls</th>
                <th className="px-5 py-3 text-right">Total USD</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {costs.byProvider.map((row) => (
                <tr key={`${row.provider}-${row.model}`}>
                  <td className="px-5 py-3">
                    <p className="font-medium text-white">{row.provider}</p>
                    <p className="font-mono text-[11px] text-zinc-400">{row.model}</p>
                  </td>
                  <td className="px-5 py-3 text-right font-mono text-zinc-300 tabular-nums">
                    {row.operations}
                  </td>
                  <td className="px-5 py-3 text-right font-mono text-white tabular-nums">
                    {formatUsd(row.total_usd)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-white/10 bg-[#111115]">
        <div className="border-b border-white/10 px-5 py-4">
          <h2 className="font-display text-sm font-semibold text-white">Recent Cost Ledger</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/10 font-mono text-zinc-400">
              <tr>
                <th className="px-4 py-3">Operation</th>
                <th className="px-4 py-3">Channel</th>
                <th className="px-4 py-3">Model</th>
                <th className="px-4 py-3 text-right">Units</th>
                <th className="px-4 py-3 text-right">Cost</th>
                <th className="px-4 py-3">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {costs.logs.slice(0, 20).map((l) => (
                <tr key={l.id}>
                  <td className="px-4 py-2.5 text-white">{l.operation}</td>
                  <td className="px-4 py-2.5 text-zinc-300">{l.channel_name || 'Global'}</td>
                  <td className="px-4 py-2.5 font-mono text-zinc-400">{l.model}</td>
                  <td className="px-4 py-2.5 text-right font-mono text-zinc-300 tabular-nums">
                    {l.units} {l.unit_type}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-white tabular-nums">
                    {formatUsd(l.cost_usd)}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-zinc-400 tabular-nums">
                    {l.created_at.slice(0, 16)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function ApiConfigurationView({
  apiConfigs,
  onRefresh,
  isFounder = true,
}: {
  apiConfigs: ApiConfig[];
  onRefresh: () => void;
  isFounder?: boolean;
}) {
  const [quotasData, setQuotasData] = useState<import('../types').QuotasApiResponse | null>(null);
  const [envHealth, setEnvHealth] = useState<{
    geminiConfigured?: boolean;
    pixabayConfigured?: boolean;
    pexelsConfigured?: boolean;
    youtubeOAuthConfigured?: boolean;
  } | null>(null);
  const [checkingProjectId, setCheckingProjectId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadQuotas = () => {
    apiFetch<import('../types').QuotasApiResponse>('/api/quotas')
      .then(setQuotasData)
      .catch(() => undefined);
    fetch('/api/health', { credentials: 'same-origin' })
      .then((r) => r.json())
      .then(setEnvHealth)
      .catch(() => undefined);
  };

  useEffect(() => {
    if (!isFounder) return;
    loadQuotas();
  }, [isFounder]);

  if (!isFounder) {
    return (
      <div className="rounded-xl border border-white/10 bg-[#111115] p-6 text-xs text-zinc-300">
        <p className="font-display text-base font-bold text-white">Founder Infrastructure Controls</p>
        <p className="mt-1 text-zinc-400">
          Global Google AI project keys, provider quota caps, and routing controls are managed exclusively by the Founder Studio administrator.
        </p>
      </div>
    );
  }

  async function toggleProvider(cfg: ApiConfig) {
    await apiFetch(`/api/api-configs/${cfg.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ enabled: cfg.enabled !== 1 }),
    });
    onRefresh();
  }

  async function checkProjectConnectivity(projectId: string) {
    setCheckingProjectId(projectId);
    setStatusMsg(null);
    try {
      const res = await apiFetch<{ verified?: boolean; note?: string; error?: string }>(
        `/api/google-projects/${projectId}/check`,
        { method: 'POST', body: '{}' }
      );
      setStatusMsg(res.note || res.error || (res.verified ? 'Gemini project reachable.' : 'Connectivity check completed.'));
      loadQuotas();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Connectivity check failed.');
    } finally {
      setCheckingProjectId(null);
    }
  }

  async function toggleFreeOnly(quotaId: string, freeOnly: boolean) {
    await apiFetch(`/api/quotas/${quotaId}`, {
      method: 'PATCH',
      body: JSON.stringify({ free_only_mode: freeOnly ? 1 : 0 }),
    });
    loadQuotas();
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-white/10 pb-6">
        <p className="font-mono text-xs text-[#93C5FD]">
          1× GOOGLE CLOUD PROJECT POOLING · HONEST QUOTA TELEMETRY · OPTIONAL STOCK & OAUTH
        </p>
        <h1 className="mt-1 font-display text-2xl font-bold text-white">
          API Capacity & Provider Configuration
        </h1>
        <p className="mt-1 text-sm text-zinc-400">
          Google AI quotas are pooled at the Google Cloud Project level (1× capacity regardless of extra keys in the same project). Pixabay, Pexels, and YouTube OAuth remain optional.
        </p>
      </div>

      {statusMsg && (
        <div className="rounded-lg border border-[#3B82F6]/30 bg-[#3B82F6]/10 px-4 py-3 text-xs text-[#93C5FD]">
          {statusMsg}
        </div>
      )}

      {/* Optional Environment Readiness Strip */}
      {envHealth && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-white/10 bg-[#111115] p-4 text-xs">
            <p className="font-mono text-[11px] text-zinc-400">GEMINI API KEY</p>
            <p className={`mt-1 font-mono font-semibold ${envHealth.geminiConfigured ? 'text-emerald-400' : 'text-amber-300'}`}>
              {envHealth.geminiConfigured ? 'CONFIGURED' : 'NOT CONFIGURED'}
            </p>
          </div>
          <div className="rounded-xl border border-white/10 bg-[#111115] p-4 text-xs">
            <p className="font-mono text-[11px] text-zinc-400">PIXABAY STOCK (OPTIONAL)</p>
            <p className={`mt-1 font-mono font-semibold ${envHealth.pixabayConfigured ? 'text-emerald-400' : 'text-zinc-400'}`}>
              {envHealth.pixabayConfigured ? 'CONFIGURED' : 'OPTIONAL — UNSET'}
            </p>
          </div>
          <div className="rounded-xl border border-white/10 bg-[#111115] p-4 text-xs">
            <p className="font-mono text-[11px] text-zinc-400">PEXELS STOCK (OPTIONAL)</p>
            <p className={`mt-1 font-mono font-semibold ${envHealth.pexelsConfigured ? 'text-emerald-400' : 'text-zinc-400'}`}>
              {envHealth.pexelsConfigured ? 'CONFIGURED' : 'OPTIONAL — UNSET'}
            </p>
          </div>
          <div className="rounded-xl border border-white/10 bg-[#111115] p-4 text-xs">
            <p className="font-mono text-[11px] text-zinc-400">YOUTUBE READ-ONLY OAUTH</p>
            <p className={`mt-1 font-mono font-semibold ${envHealth.youtubeOAuthConfigured ? 'text-emerald-400' : 'text-zinc-400'}`}>
              {envHealth.youtubeOAuthConfigured ? 'CONFIGURED' : 'OPTIONAL — UNSET'}
            </p>
          </div>
        </div>
      )}

      {/* Google AI 1x Cloud Project Pool Cards */}
      {quotasData?.projects && quotasData.projects.length > 0 && (
        <div className="space-y-3">
          {quotasData.projects.map((proj) => (
            <div
              key={proj.id}
              className="space-y-3 rounded-xl border border-white/10 bg-[#111115] p-5 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
                <div>
                  <p className="font-mono text-[11px] text-[#93C5FD]">
                    {proj.display_name} · CAPACITY MULTIPLIER: {proj.quotaMultiplier}× (SHARED PROJECT POOL)
                  </p>
                  <p className="mt-0.5 text-zinc-400">{proj.quotaPoolingNote}</p>
                </div>
                <button
                  type="button"
                  onClick={() => checkProjectConnectivity(proj.id)}
                  disabled={checkingProjectId === proj.id}
                  className="shrink-0 whitespace-nowrap rounded-lg bg-[#3B82F6] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#2563EB] disabled:opacity-50"
                >
                  {checkingProjectId === proj.id ? 'Checking...' : 'Verify Gemini Connectivity'}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <p className="font-mono text-[10px] text-zinc-400">DAILY REQUESTS</p>
                  <p className="mt-1 font-mono text-sm font-semibold text-white tabular-nums">
                    {proj.usage.dailyRequests} / {proj.safeDailyRpdCap} safe cap
                  </p>
                </div>
                <div>
                  <p className="font-mono text-[10px] text-zinc-400">EST. REMAINING TODAY</p>
                  <p className="mt-1 font-mono text-sm font-semibold text-emerald-400 tabular-nums">
                    {proj.estimatedRemainingDailyRequests} reqs
                  </p>
                </div>
                <div>
                  <p className="font-mono text-[10px] text-zinc-400">PROVIDER QUOTA API</p>
                  <p className="mt-1 font-mono text-sm font-semibold text-amber-300 uppercase">
                    {proj.providerReportedInfo}
                  </p>
                </div>
                <div>
                  <p className="font-mono text-[10px] text-zinc-400">MONTHLY SPEND</p>
                  <p className="mt-1 font-mono text-sm font-semibold text-white tabular-nums">
                    ${proj.usage.monthlySpendUsd.toFixed(4)} / ${proj.monthly_spending_limit_usd.toFixed(2)}
                  </p>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Per-Model Quota Guardrails */}
      {quotasData?.quotas && quotasData.quotas.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-white/10 bg-[#111115]">
          <div className="border-b border-white/10 px-5 py-3.5">
            <h2 className="font-display text-sm font-semibold text-white">
              Model Quota Guardrails & Free-Tier Protection
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/10 font-mono text-zinc-400">
                <tr>
                  <th className="px-4 py-3">Model / Provider</th>
                  <th className="px-4 py-3">Key Status</th>
                  <th className="px-4 py-3 text-right">Today</th>
                  <th className="px-4 py-3 text-right">Safe Cap</th>
                  <th className="px-4 py-3 text-right">Free-Only Guard</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {quotasData.quotas.map((q) => (
                  <tr key={q.id}>
                    <td className="px-4 py-3">
                      <p className="font-medium text-white">{q.display_name}</p>
                      <p className="font-mono text-[11px] text-zinc-400">{q.model}</p>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px]">
                      <span className={q.keyConfigured ? 'text-emerald-400' : 'text-zinc-400'}>
                        {q.keyConfigured ? 'ACTIVE' : 'UNSET'}
                      </span>
                      {q.cooldownActive && <span className="ml-2 text-amber-300">· COOLDOWN</span>}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-zinc-300 tabular-nums">
                      {q.usage.dailyRequests}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-white tabular-nums">
                      {q.safeDailyRequestLimit}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => toggleFreeOnly(q.id, q.free_only_mode !== 1)}
                        className={`rounded px-2.5 py-1 text-[11px] font-medium ${
                          q.free_only_mode === 1
                            ? 'border border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
                            : 'border border-white/10 text-zinc-400'
                        }`}
                      >
                        {q.free_only_mode === 1 ? 'Free Only' : 'Paid Allowed'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-white/10 bg-[#111115]">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-white/10 font-mono text-zinc-400">
            <tr>
              <th className="px-5 py-3">Provider</th>
              <th className="px-5 py-3">Category</th>
              <th className="px-5 py-3">Active Model</th>
              <th className="px-5 py-3">Environment State</th>
              <th className="px-5 py-3 text-right">Routing</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {apiConfigs.map((cfg) => (
              <tr key={cfg.id}>
                <td className="px-5 py-3.5 font-medium text-white">{cfg.provider_name}</td>
                <td className="px-5 py-3.5 font-mono uppercase text-zinc-400">{cfg.category}</td>
                <td className="px-5 py-3.5 font-mono text-[#93C5FD]">{cfg.model_name}</td>
                <td className="px-5 py-3.5 font-mono text-zinc-300">{cfg.status}</td>
                <td className="px-5 py-3.5 text-right">
                  <button
                    onClick={() => toggleProvider(cfg)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                      cfg.enabled === 1
                        ? 'border border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
                        : 'border border-white/10 text-zinc-400'
                    }`}
                  >
                    {cfg.enabled === 1 ? 'Enabled' : 'Disabled'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function SystemSettingsView({ isFounder = true }: { isFounder?: boolean }) {
  const [settings, setSettings] = useState<Record<string, unknown>>({});
  const [saving, setSaving] = useState(false);
  const [downloadingBackup, setDownloadingBackup] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isFounder) return;
    apiFetch<Record<string, unknown>>('/api/settings').then(setSettings);
  }, [isFounder]);

  if (!isFounder) {
    return (
      <div className="rounded-xl border border-white/10 bg-[#111115] p-6 text-xs text-zinc-300">
        <p className="font-display text-base font-bold text-white">Founder System Settings</p>
        <p className="mt-1 text-zinc-400">
          Global worker concurrency, database backups, and platform-wide studio preferences are restricted to Founder Studio administrators.
        </p>
      </div>
    );
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSavedMsg(null);
    try {
      await apiFetch('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(settings),
      });
      setSavedMsg('System settings saved to persistent SQLite configuration.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDownloadBackup() {
    setDownloadingBackup(true);
    setSavedMsg(null);
    try {
      await refreshAuthSession(false);
      const res = await fetch('/api/system/backup-db', {
        headers: getAuthHeaders(),
        credentials: 'same-origin',
      });
      if (!res.ok) {
        throw new Error(`Backup download failed (${res.status})`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `simeonjr-factory-backup-${new Date().toISOString().slice(0, 10)}.db`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      setSavedMsg(err instanceof Error ? err.message : 'Backup download failed.');
    } finally {
      setDownloadingBackup(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-6">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">System Settings</h1>
          <p className="mt-1 text-sm text-zinc-400">
            Worker concurrency, budget safeguards, default render formats, and database backups.
          </p>
        </div>
        <button
          type="button"
          onClick={handleDownloadBackup}
          disabled={downloadingBackup}
          className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-[#111115] px-4 py-2 text-xs font-medium text-zinc-200 hover:bg-white/5 disabled:opacity-50"
        >
          <Database className="h-3.5 w-3.5" />
          {downloadingBackup ? 'Downloading Backup...' : 'Download SQLite Backup'}
        </button>
      </div>

      <form
        onSubmit={handleSave}
        className="grid grid-cols-1 gap-5 rounded-xl border border-white/10 bg-[#111115] p-6 md:grid-cols-2"
      >
        <div>
          <label className="block text-xs font-medium text-zinc-300">Monthly Budget Limit (USD)</label>
          <input
            type="number"
            min={1}
            step={1}
            value={Number(settings.monthly_budget_usd ?? 50)}
            onChange={(e) =>
              setSettings({ ...settings, monthly_budget_usd: Number(e.target.value) })
            }
            className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 font-mono text-sm text-white outline-none focus:border-[#3B82F6]"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-zinc-300">
            Max Concurrent Worker Jobs
          </label>
          <input
            type="number"
            min={1}
            max={4}
            value={Number(settings.max_concurrent_jobs ?? 1)}
            onChange={(e) =>
              setSettings({ ...settings, max_concurrent_jobs: Number(e.target.value) })
            }
            className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 font-mono text-sm text-white outline-none focus:border-[#3B82F6]"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-zinc-300">
            Storage Retention Days (0 = keep permanently)
          </label>
          <input
            type="number"
            min={0}
            value={Number(settings.storage_retention_days ?? 0)}
            onChange={(e) =>
              setSettings({ ...settings, storage_retention_days: Number(e.target.value) })
            }
            className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 font-mono text-sm text-white outline-none focus:border-[#3B82F6]"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-zinc-300">Owner / Studio Credit</label>
          <input
            value={String(settings.owner_name ?? 'Afolabi Oluwadamilare Simeon')}
            onChange={(e) => setSettings({ ...settings, owner_name: e.target.value })}
            className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none"
          />
        </div>

        <div className="flex items-center gap-3">
          <input
            id="auto-pause-budget"
            type="checkbox"
            checked={Boolean(settings.auto_pause_on_budget ?? true)}
            onChange={(e) => setSettings({ ...settings, auto_pause_on_budget: e.target.checked })}
            className="h-4 w-4 accent-[#3B82F6]"
          />
          <label htmlFor="auto-pause-budget" className="text-xs font-medium text-zinc-200">
            Automatically switch to Economy mode when monthly budget is reached
          </label>
        </div>

        <div className="flex items-center gap-3">
          <input
            id="ambient-bed"
            type="checkbox"
            checked={Boolean(settings.ambient_music_enabled ?? true)}
            onChange={(e) => setSettings({ ...settings, ambient_music_enabled: e.target.checked })}
            className="h-4 w-4 accent-[#3B82F6]"
          />
          <label htmlFor="ambient-bed" className="text-xs font-medium text-zinc-200">
            Mix low-volume ambient music bed beneath AI narration
          </label>
        </div>

        <div className="flex items-center justify-between pt-2 md:col-span-2">
          <span className="text-xs text-[#93C5FD]">{savedMsg || ''}</span>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-[#3B82F6] px-5 py-2 text-sm font-semibold text-white hover:bg-[#2563EB] disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </form>
    </div>
  );
}
