import {
  AlertCircle,
  BarChart3,
  Bot,
  Compass,
  RefreshCw,
  Send,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  askStudioAiAdvisorApi,
  fetchChannelAnalyticsReportApi,
  optimizeChannelFromAnalyticsApi,
  syncChannelAnalyticsApi,
} from '../lib/api';
import { AnalyticsWindowDays, Channel, ChannelAnalyticsReport } from '../types';

interface Props {
  channel: Channel;
}

const STARTER_PROMPTS = [
  'Why are views flat or slow right now, and what should we fix first?',
  'Which topic pillars and 0-5s hooks should our AI factory double down on next?',
  'Do our thumbnails or opening hooks need changes based on current CTR and retention?',
];

export function YouTubeAnalyticsCopilotPanel({ channel }: Props) {
  const [windowDays, setWindowDays] = useState<AnalyticsWindowDays>(28);
  const [report, setReport] = useState<ChannelAnalyticsReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [optimizing, setOptimizing] = useState(false);
  const [advisorQ, setAdvisorQ] = useState(STARTER_PROMPTS[0]);
  const [asking, setAsking] = useState(false);
  const [advisorReply, setAdvisorReply] = useState<{
    answer: string;
    actionSteps: string[];
    modelUsed: string;
  } | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadReport = useCallback(async () => {
    setLoading(true);
    setNotice(null);
    try {
      const res = await fetchChannelAnalyticsReportApi(channel.id, windowDays);
      setReport(res.report);
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to load YouTube Analytics report.',
      });
    } finally {
      setLoading(false);
    }
  }, [channel.id, windowDays]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  async function handleSyncAnalytics() {
    setSyncing(true);
    setNotice(null);
    try {
      const res = await syncChannelAnalyticsApi(channel.id, windowDays);
      setReport(res.report);
      setNotice({
        type: 'ok',
        text: res.report.coldStartMode
          ? 'Synced with YouTube Analytics API — fewer than 50 views recorded so far; Cold-Start Discovery Strategy is active.'
          : `Synced live ${windowDays}-day YouTube Analytics report and refreshed the AI Optimization Loop.`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'YouTube Analytics sync failed.',
      });
    } finally {
      setSyncing(false);
    }
  }

  async function handleRunOptimizationLoop() {
    setOptimizing(true);
    setNotice(null);
    try {
      const res = await optimizeChannelFromAnalyticsApi(channel.id, windowDays);
      setReport(res.report);
      setNotice({
        type: 'ok',
        text: 'Self-Optimizing AI Loop updated — upcoming Gemini topics and scripts will prioritize winning angles and avoid retired low-retention hooks.',
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to run optimization loop.',
      });
    } finally {
      setOptimizing(false);
    }
  }

  async function handleAskAdvisor(e: React.FormEvent) {
    e.preventDefault();
    if (!advisorQ.trim()) return;
    setAsking(true);
    setNotice(null);
    try {
      const res = await askStudioAiAdvisorApi(channel.id, advisorQ.trim(), windowDays);
      setAdvisorReply({
        answer: res.answer,
        actionSteps: res.actionSteps,
        modelUsed: res.modelUsed,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Studio AI Advisor request failed.',
      });
    } finally {
      setAsking(false);
    }
  }

  return (
    <div className="space-y-5 rounded-xl border border-white/10 bg-[#111115] p-6">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-[#25D6CB]" />
            <h2 className="font-display text-base font-bold text-white">
              YouTube Analytics & Self-Optimizing AI Co-Pilot — {channel.name}
            </h2>
          </div>
          <p className="mt-1 text-xs text-zinc-400">
            Reads live <span className="font-mono text-zinc-300">youtubeAnalytics.reports.query</span> metrics (never fabricated) and feeds winning topics, retention hooks, and demographics back into Gemini.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-white/10 bg-[#09090B] p-0.5">
            {([7, 28, 90] as AnalyticsWindowDays[]).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setWindowDays(d)}
                className={`rounded-md px-2.5 py-1 font-mono text-xs font-semibold tabular-nums transition-colors ${
                  windowDays === d
                    ? 'bg-[#3B82F6] text-white'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                {d}d
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={syncing}
            onClick={handleSyncAnalytics}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#09090B] px-3 py-1.5 text-xs font-semibold text-white hover:border-[#25D6CB] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
            {syncing ? 'Syncing Analytics...' : 'Sync YouTube Analytics'}
          </button>

          <button
            type="button"
            disabled={optimizing}
            onClick={handleRunOptimizationLoop}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#795BFA] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#6A4AE8] disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {optimizing ? 'Optimizing AI Loop...' : 'Run Self-Optimization Loop'}
          </button>
        </div>
      </div>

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

      {loading || !report ? (
        <div className="rounded-lg border border-white/10 bg-[#09090B] p-6 text-center text-xs text-zinc-400">
          Loading YouTube Analytics & Co-Pilot diagnostics...
        </div>
      ) : (
        <div className="space-y-5">
          {/* Status Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#09090B] px-4 py-2.5 text-xs">
            <div className="flex items-center gap-2">
              <span
                className={`h-2 w-2 rounded-full ${
                  report.coldStartMode ? 'bg-amber-400' : 'bg-emerald-400'
                }`}
              />
              <span className="font-semibold text-white">{report.dataStatusLabel}</span>
            </div>
            <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-zinc-400">
              <span>Scope: {report.hasAnalyticsScope ? 'yt-analytics.readonly OK' : 'Pending Analytics OAuth'}</span>
              <span>·</span>
              <span>Last Sync: {report.syncedAt ? report.syncedAt.slice(0, 16).replace('T', ' ') : 'Not synced yet'}</span>
            </div>
          </div>

          {/* 5 Real KPI Cards (Never fabricated) */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <div className="rounded-lg border border-white/10 bg-[#09090B] p-3.5">
              <p className="text-[11px] text-zinc-400">Views ({report.windowDays}d)</p>
              <p className="mt-1 font-mono text-lg font-bold text-white tabular-nums">
                {report.metrics.views.toLocaleString()}
              </p>
            </div>
            <div className="rounded-lg border border-white/10 bg-[#09090B] p-3.5">
              <p className="text-[11px] text-zinc-400">Watch Time (hrs)</p>
              <p className="mt-1 font-mono text-lg font-bold text-white tabular-nums">
                {report.metrics.watchTimeHours.toFixed(1)}
              </p>
            </div>
            <div className="rounded-lg border border-white/10 bg-[#09090B] p-3.5">
              <p className="text-[11px] text-zinc-400">Net Subscribers</p>
              <p className="mt-1 font-mono text-lg font-bold text-emerald-400 tabular-nums">
                {report.metrics.netSubscribers >= 0 ? `+${report.metrics.netSubscribers}` : report.metrics.netSubscribers}
              </p>
            </div>
            <div className="rounded-lg border border-white/10 bg-[#09090B] p-3.5">
              <p className="text-[11px] text-zinc-400">Avg Retention / Duration</p>
              <p className="mt-1 font-mono text-lg font-bold text-[#93C5FD] tabular-nums">
                {report.metrics.avgViewPercentage.toFixed(1)}% · {report.metrics.avgViewDurationSec}s
              </p>
            </div>
            <div className="rounded-lg border border-white/10 bg-[#09090B] p-3.5">
              <p className="text-[11px] text-zinc-400">Thumbnail CTR</p>
              <p className="mt-1 font-mono text-lg font-bold text-white tabular-nums">
                {report.metrics.ctrPct !== null ? `${report.metrics.ctrPct.toFixed(2)}%` : 'N/A'}
              </p>
            </div>
          </div>

          {/* Cold-Start Discovery Strategy vs Live Data Breakdown */}
          {report.coldStartMode && report.strategy.coldStartPlan ? (
            <div className="space-y-3 rounded-lg border border-amber-500/25 bg-[#09090B] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Compass className="h-4 w-4 text-amber-400" />
                  <p className="text-xs font-bold text-white">
                    Not Enough Data Yet — {report.strategy.coldStartPlan.headline}
                  </p>
                </div>
                <span className="font-mono text-[11px] text-amber-300">
                  5-DAY HOOK MATRIX ACTIVE IN GEMINI
                </span>
              </div>
              <p className="text-xs text-zinc-400">{report.strategy.summary}</p>
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-5">
                {report.strategy.coldStartPlan.experiments.map((exp) => (
                  <div
                    key={exp.day}
                    className="space-y-1.5 rounded-lg border border-white/10 bg-[#111115] p-3"
                  >
                    <p className="font-mono text-[10px] font-bold text-[#25D6CB]">
                      DAY {exp.day} · {exp.subAngle}
                    </p>
                    <p className="text-[11px] font-medium text-white">{exp.hookTemplate}</p>
                    <p className="text-[10px] text-zinc-400">{exp.goal}</p>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {/* Top Videos */}
              <div className="space-y-2.5 rounded-lg border border-white/10 bg-[#09090B] p-4">
                <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  Top Performing Videos ({report.windowDays}d)
                </p>
                {report.topVideos.length === 0 ? (
                  <p className="text-xs text-zinc-500">No video metrics returned in this window.</p>
                ) : (
                  <div className="space-y-2">
                    {report.topVideos.slice(0, 6).map((v) => (
                      <div
                        key={v.videoId}
                        className="flex items-center justify-between gap-3 rounded border border-white/10 bg-[#111115] px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-white">{v.title}</p>
                          <p className="font-mono text-[10px] text-zinc-400 tabular-nums">
                            {v.views.toLocaleString()} views · {v.watchTimeHours.toFixed(1)}h · +{v.subscribersGained} subs
                          </p>
                        </div>
                        <span className="shrink-0 font-mono text-xs font-bold text-[#25D6CB] tabular-nums">
                          {v.avgViewPercentage.toFixed(1)}%
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Traffic Sources & Top Demographics */}
              <div className="space-y-3 rounded-lg border border-white/10 bg-[#09090B] p-4">
                <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  Traffic Sources & Audience Signals
                </p>
                <div className="space-y-1.5">
                  {report.trafficSources.slice(0, 5).map((src) => (
                    <div key={src.source} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="text-zinc-200">{src.label}</span>
                        <span className="font-mono text-zinc-400 tabular-nums">
                          {src.views.toLocaleString()} ({src.sharePct.toFixed(1)}%)
                        </span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full rounded-full bg-[#3B82F6]"
                          style={{ width: `${Math.min(100, Math.max(2, src.sharePct))}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
                {report.geographies.length > 0 && (
                  <div className="border-t border-white/10 pt-2 text-[11px] text-zinc-400">
                    <strong className="text-zinc-200">Top Geographies:</strong>{' '}
                    {report.geographies
                      .slice(0, 5)
                      .map((g) => `${g.country} (${g.views})`)
                      .join(' · ')}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Self-Optimizing AI Feedback Loop State */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="space-y-2.5 rounded-lg border border-white/10 bg-[#09090B] p-4">
              <div className="flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-emerald-400" />
                <p className="text-xs font-bold text-white">
                  Active AI Feedback Loop (Injected Into Next Topic & Script Batches)
                </p>
              </div>
              <p className="text-xs text-zinc-300">{report.strategy.summary}</p>
              {report.strategy.winningTopics.length > 0 && (
                <p className="text-[11px] text-emerald-300">
                  <strong>Winning Angles:</strong> {report.strategy.winningTopics.join(' · ')}
                </p>
              )}
              {report.strategy.retiredAngles.length > 0 && (
                <p className="text-[11px] text-amber-300">
                  <strong>Retired Low-Retention Angles:</strong>{' '}
                  {report.strategy.retiredAngles.join(' · ')}
                </p>
              )}
              <div className="space-y-1 border-t border-white/10 pt-2">
                {report.actionItems.map((act, idx) => (
                  <p key={idx} className="flex items-start gap-1.5 text-[11px] text-zinc-300">
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#25D6CB]" />
                    <span>{act}</span>
                  </p>
                ))}
              </div>
            </div>

            {/* Ask Studio AI Advisor Panel */}
            <div className="space-y-3 rounded-lg border border-white/10 bg-[#09090B] p-4">
              <div className="flex items-center gap-2">
                <Bot className="h-4 w-4 text-[#795BFA]" />
                <p className="text-xs font-bold text-white">Ask Studio AI Advisor</p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {STARTER_PROMPTS.map((q, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setAdvisorQ(q)}
                    className="rounded border border-white/10 bg-[#111115] px-2 py-1 text-left text-[10px] text-zinc-300 hover:border-[#795BFA] hover:text-white"
                  >
                    {q}
                  </button>
                ))}
              </div>
              <form onSubmit={handleAskAdvisor} className="flex gap-2">
                <input
                  value={advisorQ}
                  onChange={(e) => setAdvisorQ(e.target.value)}
                  placeholder="Ask about CTR, retention, hooks, or next week's niche focus..."
                  className="min-w-0 flex-1 rounded-lg border border-white/10 bg-[#111115] px-3 py-2 text-xs text-white outline-none focus:border-[#795BFA]"
                />
                <button
                  type="submit"
                  disabled={asking}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#795BFA] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#6A4AE8] disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  {asking ? 'Thinking...' : 'Ask'}
                </button>
              </form>

              {advisorReply && (
                <div className="space-y-2 rounded-lg border border-white/10 bg-[#111115] p-3 text-xs">
                  <p className="leading-relaxed text-zinc-200">{advisorReply.answer}</p>
                  {advisorReply.actionSteps.length > 0 && (
                    <ul className="space-y-1 border-t border-white/10 pt-2 text-[11px] text-[#93C5FD]">
                      {advisorReply.actionSteps.map((step, idx) => (
                        <li key={idx}>• {step}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
