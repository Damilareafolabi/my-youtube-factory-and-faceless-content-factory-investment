import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  Plus,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useState } from 'react';
import { apiFetch, formatBytes } from '../lib/api';
import { downloadPrivateAsset } from '../lib/downloads';
import { PolicyComplianceReport, PolicyReference, VideoRecord } from '../types';

interface Props {
  videos: VideoRecord[];
  policyReferences: PolicyReference[];
  onRefresh: () => void;
}

export function PolicyComplianceView({ videos, policyReferences, onRefresh }: Props) {
  const [busyVideoId, setBusyVideoId] = useState<string | null>(null);
  const [downloadMsg, setDownloadMsg] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [newCategory, setNewCategory] = useState('Monetisation & Originality');
  const [newSummary, setNewSummary] = useState('');
  const [savingRef, setSavingRef] = useState(false);

  async function handleRecheck(videoId: string) {
    setBusyVideoId(videoId);
    try {
      await apiFetch(`/api/videos/${videoId}/recheck-policy`, { method: 'POST' });
      onRefresh();
    } finally {
      setBusyVideoId(null);
    }
  }

  async function handleDownloadPolicyReport(video: VideoRecord) {
    setDownloadMsg(`Downloading policy report for ${video.title}...`);
    try {
      await downloadPrivateAsset({
        videoId: video.id,
        asset: 'policy-report',
        title: video.title,
        onProgress: (p) => {
          setDownloadMsg(`Downloading policy report (${formatBytes(p.loadedBytes)})...`);
        },
      });
      setDownloadMsg(null);
    } catch (err) {
      setDownloadMsg(err instanceof Error ? err.message : 'Policy report download failed.');
    }
  }

  async function handleAddReference(e: React.FormEvent) {
    e.preventDefault();
    if (!newTitle.trim() || !newUrl.trim()) return;
    setSavingRef(true);
    try {
      await apiFetch('/api/policy-references', {
        method: 'POST',
        body: JSON.stringify({
          title: newTitle.trim(),
          url: newUrl.trim(),
          category: newCategory.trim() || 'Platform Policy',
          summary: newSummary.trim(),
          checked_date: new Date().toISOString().slice(0, 10),
        }),
      });
      setNewTitle('');
      setNewUrl('');
      setNewSummary('');
      onRefresh();
    } finally {
      setSavingRef(false);
    }
  }

  async function handleRefreshCheckedDate(refItem: PolicyReference) {
    await apiFetch(`/api/policy-references/${refItem.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ checked_date: new Date().toISOString().slice(0, 10) }),
    });
    onRefresh();
  }

  return (
    <div className="space-y-8">
      <div className="border-b border-white/10 pb-6">
        <div className="flex items-center gap-2 text-xs font-medium text-[#3B82F6]">
          <ShieldCheck className="h-4 w-4" />
          Pre-Download Integrity & Compliance Engine
        </div>
        <h1 className="mt-1 font-display text-2xl font-bold text-white">
          Policy Compliance & Provenance Audits
        </h1>
        <p className="mt-1 text-sm text-zinc-400">
          Every production is evaluated for originality, copyright provenance, advertiser suitability, and synthetic-content disclosure before download.
          Automated checks reduce policy risk but do not guarantee platform approval or monetisation.
        </p>
      </div>

      {downloadMsg && (
        <div className="rounded-lg border border-[#3B82F6]/30 bg-[#3B82F6]/10 px-4 py-3 font-mono text-xs text-[#93C5FD]">
          {downloadMsg}
        </div>
      )}

      <div className="space-y-4">
        <h2 className="font-display text-base font-semibold text-white">
          Pre-Download Video Audit Reports ({videos.length})
        </h2>

        {videos.length === 0 ? (
          <div className="rounded-xl border border-white/10 bg-[#111115] p-8 text-center text-sm text-zinc-400">
            No completed videos audited yet. Run a production job to generate a policy report.
          </div>
        ) : (
          videos.map((v) => {
            let report: PolicyComplianceReport | null = null;
            try {
              if (v.policy_report_json) {
                report = JSON.parse(v.policy_report_json) as PolicyComplianceReport;
              }
            } catch {
              report = null;
            }

            const status = report?.status || v.policy_status || 'pending';
            const statusLabel =
              report?.statusLabel ||
              (status === 'passed'
                ? 'Passed automated checks'
                : status === 'warning'
                  ? 'Warning: human review recommended'
                  : status === 'failed'
                    ? 'Failed: production needs correction'
                    : 'Not yet audited — click Recheck Policy Audit');

            const checks = report
              ? [
                  report.originalityReview,
                  report.reusedContentRisk,
                  report.copyrightAndLicensing,
                  report.communityGuidelinesRisk,
                  report.advertiserSuitabilityRisk,
                  report.syntheticContentDisclosure,
                  report.factualAccuracyReview,
                ]
              : [];

            return (
              <div
                key={v.id}
                className="space-y-4 rounded-xl border border-white/10 bg-[#111115] p-6"
              >
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 pb-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
                      {status === 'passed' ? (
                        <span className="inline-flex items-center gap-1.5 text-emerald-400">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {statusLabel}
                        </span>
                      ) : status === 'failed' ? (
                        <span className="inline-flex items-center gap-1.5 text-red-400">
                          <XCircle className="h-3.5 w-3.5" />
                          {statusLabel}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-amber-400">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          {statusLabel}
                        </span>
                      )}
                      <span className="text-zinc-500" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-zinc-400">{v.channel_name}</span>
                      <span className="text-zinc-500" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-zinc-400">{v.resolution}</span>
                    </div>
                    <h3 className="mt-1 font-display text-base font-semibold text-white">
                      {v.title}
                    </h3>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => handleRecheck(v.id)}
                      disabled={busyVideoId === v.id}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/5 disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${busyVideoId === v.id ? 'animate-spin' : ''}`}
                      />
                      {busyVideoId === v.id ? 'Auditing...' : 'Recheck Policy Audit'}
                    </button>
                    <button
                      onClick={() => handleDownloadPolicyReport(v)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#3B82F6] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#2563EB]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download Policy Report
                    </button>
                  </div>
                </div>

                {report ? (
                  <>
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                      {checks.map((item) => (
                        <div
                          key={item.category}
                          className="rounded-lg border border-white/5 bg-[#09090B] p-3.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-semibold text-white">{item.category}</p>
                            <span
                              className={`font-mono text-[11px] uppercase ${
                                item.status === 'pass'
                                  ? 'text-emerald-400'
                                  : item.status === 'warning'
                                    ? 'text-amber-400'
                                    : 'text-red-400'
                              }`}
                            >
                              {item.status}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-zinc-300">{item.summary}</p>
                          <p className="mt-1 text-[11px] leading-relaxed text-zinc-500">
                            {item.detail}
                          </p>
                        </div>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/5 pt-3 text-[11px] text-zinc-400">
                      <span>
                        Provenance: {report.syntheticContentDisclosure.provenanceSources.join(' · ')}
                      </span>
                      <span className="font-mono text-zinc-500">
                        Checked: {report.checkedAt.slice(0, 19).replace('T', ' ')}
                      </span>
                    </div>
                  </>
                ) : (
                  <p className="text-xs text-zinc-400">
                    Click &quot;Recheck Policy Audit&quot; to run the 7-point policy & provenance check on this video.
                  </p>
                )}
              </div>
            );
          })
        )}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="overflow-hidden rounded-xl border border-white/10 bg-[#111115] lg:col-span-7">
          <div className="border-b border-white/10 px-6 py-4">
            <h2 className="font-display text-base font-semibold text-white">
              Official Policy References (Live Editable)
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              Official policy sources checked by the factory compliance ruleset. Update URLs or review dates here without rebuilding the app.
            </p>
          </div>
          <div className="divide-y divide-white/5">
            {policyReferences.map((refItem) => (
              <div key={refItem.id} className="space-y-1.5 px-6 py-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <a
                    href={refItem.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#93C5FD] hover:underline"
                  >
                    {refItem.title}
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                  <button
                    onClick={() => handleRefreshCheckedDate(refItem)}
                    className="font-mono text-[11px] text-zinc-400 hover:text-white"
                  >
                    Verified {refItem.checked_date} · Mark Checked Today
                  </button>
                </div>
                <p className="font-mono text-[11px] text-zinc-500">{refItem.category}</p>
                {refItem.summary && <p className="text-xs text-zinc-300">{refItem.summary}</p>}
              </div>
            ))}
          </div>
        </div>

        <form
          onSubmit={handleAddReference}
          className="space-y-4 rounded-xl border border-white/10 bg-[#111115] p-6 lg:col-span-5"
        >
          <h3 className="font-display text-base font-semibold text-white">
            Add Official Policy Reference
          </h3>
          <div>
            <label className="block text-xs font-medium text-zinc-300">Policy Title</label>
            <input
              required
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="e.g. YouTube Altered or Synthetic Content Disclosure"
              className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none focus:border-[#3B82F6]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-300">Official Reference URL</label>
            <input
              required
              type="url"
              value={newUrl}
              onChange={(e) => setNewUrl(e.target.value)}
              placeholder="https://support.google.com/youtube/..."
              className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none focus:border-[#3B82F6]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-300">Category</label>
            <input
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none focus:border-[#3B82F6]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-300">Operational Summary</label>
            <textarea
              rows={2}
              value={newSummary}
              onChange={(e) => setNewSummary(e.target.value)}
              placeholder="Key compliance rule tracked by pre-download checks..."
              className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none focus:border-[#3B82F6]"
            />
          </div>
          <button
            type="submit"
            disabled={savingRef}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#3B82F6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2563EB] disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            {savingRef ? 'Saving Reference...' : 'Add Policy Reference'}
          </button>
        </form>
      </div>
    </div>
  );
}
