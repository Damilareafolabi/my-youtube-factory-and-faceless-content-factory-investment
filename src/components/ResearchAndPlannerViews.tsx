import {
  BarChart3,
  Calendar,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  FileEdit,
  Play,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  apiFetch,
  downloadCalendar365CsvApi,
  fetchCalendar365Api,
  formatDuration,
  produceCalendarSlotApi,
  regenerateCalendar365Api,
} from '../lib/api';
import {
  Calendar365Response,
  Channel,
  ContentPlan,
  MonetisationEvaluation,
  NavSection,
  Topic,
} from '../types';

interface ResearchProps {
  channels: Channel[];
  topics: Topic[];
  onRefresh: () => void;
  onNavigate: (section: NavSection) => void;
}

export function TopicResearchView({ channels, topics, onRefresh, onNavigate }: ResearchProps) {
  const defaultChannel =
    channels.find((c) => c.status === 'active')?.id || channels[0]?.id || 'ch-tech-explained';

  const [channelId, setChannelId] = useState(defaultChannel);
  const [format, setFormat] = useState<'mixed' | 'long' | 'short'>('mixed');
  const [count, setCount] = useState(5);
  const [focusQuery, setFocusQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyTopicId, setBusyTopicId] = useState<string | null>(null);
  const [evaluatingId, setEvaluatingId] = useState<string | null>(null);
  const [expandedMonetisation, setExpandedMonetisation] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (channels.length > 0 && !channels.some((c) => c.id === channelId)) {
      setChannelId(channels.find((c) => c.status === 'active')?.id || channels[0].id);
    }
  }, [channels, channelId]);

  const filteredTopics = topics.filter((t) => t.channel_id === channelId);

  async function handleResearch(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await apiFetch('/api/topics/research', {
        method: 'POST',
        body: JSON.stringify({ channelId, count, format, focusQuery }),
      });
      setFocusQuery('');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Research request failed.');
    } finally {
      setLoading(false);
    }
  }

  async function handleEvaluateMonetisation(topic: Topic) {
    setEvaluatingId(topic.id);
    setError(null);
    try {
      await apiFetch(`/api/topics/${topic.id}/evaluate`, { method: 'POST' });
      setExpandedMonetisation((prev) => ({ ...prev, [topic.id]: true }));
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Monetisation evaluation failed.');
    } finally {
      setEvaluatingId(null);
    }
  }

  async function handleProduceNow(topic: Topic) {
    setBusyTopicId(topic.id);
    try {
      await apiFetch('/api/jobs', {
        method: 'POST',
        body: JSON.stringify({
          channelId: topic.channel_id,
          topicId: topic.id,
          title: topic.title,
          format: topic.format,
          targetDurationSec: topic.target_duration_sec,
        }),
      });
      onRefresh();
      onNavigate('queue');
    } finally {
      setBusyTopicId(null);
    }
  }

  async function handleGenerateScript(topic: Topic) {
    setBusyTopicId(topic.id);
    try {
      await apiFetch('/api/scripts/generate', {
        method: 'POST',
        body: JSON.stringify({
          channelId: topic.channel_id,
          topicId: topic.id,
          format: topic.format,
          targetDurationSec: topic.target_duration_sec,
        }),
      });
      onRefresh();
      onNavigate('scripts');
    } finally {
      setBusyTopicId(null);
    }
  }

  async function handleDelete(id: string) {
    await apiFetch(`/api/topics/${id}`, { method: 'DELETE' });
    onRefresh();
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-white/10 pb-6">
        <h1 className="font-display text-2xl font-bold text-white">
          AI Topic Research & Monetisation Intelligence
        </h1>
        <p className="mt-1 text-sm text-zinc-400">
          Discover factual, high-value topics with Google Search grounding and evaluate 10 commercial & production signals. Scores estimate strategic positioning only — RPM, CPM, views, and monetisation are never guaranteed.
        </p>
      </div>

      <form
        onSubmit={handleResearch}
        className="grid grid-cols-1 gap-4 rounded-xl border border-white/10 bg-[#111115] p-5 md:grid-cols-12"
      >
        <div className="md:col-span-3">
          <label className="block text-xs font-medium text-zinc-300">Channel</label>
          <select
            value={channelId}
            onChange={(e) => setChannelId(e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none focus:border-[#3B82F6]"
          >
            {channels.map((ch) => (
              <option key={ch.id} value={ch.id}>
                {ch.name}
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-2">
          <label className="block text-xs font-medium text-zinc-300">Format</label>
          <select
            value={format}
            onChange={(e) => setFormat(e.target.value as 'mixed' | 'long' | 'short')}
            className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none focus:border-[#3B82F6]"
          >
            <option value="mixed">Long + Shorts</option>
            <option value="long">Long-Form Only</option>
            <option value="short">Shorts Only</option>
          </select>
        </div>

        <div className="md:col-span-1">
          <label className="block text-xs font-medium text-zinc-300">Count</label>
          <input
            type="number"
            min={1}
            max={10}
            value={count}
            onChange={(e) => setCount(Number(e.target.value))}
            className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 font-mono text-sm text-white outline-none focus:border-[#3B82F6]"
          />
        </div>

        <div className="md:col-span-4">
          <label className="block text-xs font-medium text-zinc-300">
            Research Focus (Optional)
          </label>
          <input
            value={focusQuery}
            onChange={(e) => setFocusQuery(e.target.value)}
            placeholder="e.g. SaaS workflow automation ROI for small teams"
            className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white placeholder-zinc-500 outline-none focus:border-[#3B82F6]"
          />
        </div>

        <div className="flex items-end md:col-span-2">
          <button
            type="submit"
            disabled={loading}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#3B82F6] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#2563EB] disabled:opacity-50"
          >
            <Search className="h-4 w-4" />
            {loading ? 'Researching...' : 'Research'}
          </button>
        </div>
      </form>

      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-white/10 bg-[#111115]">
        <div className="border-b border-white/10 px-6 py-4">
          <h2 className="font-display text-base font-semibold text-white">
            Topic Slate ({filteredTopics.length})
          </h2>
        </div>

        <div className="divide-y divide-white/5">
          {filteredTopics.map((topic) => {
            const refs = (() => {
              try {
                return JSON.parse(topic.references_json || '[]') as Array<{
                  title: string;
                  uri: string;
                }>;
              } catch {
                return [];
              }
            })();

            const monEval = (() => {
              try {
                if (!topic.monetisation_json) return null;
                const parsed = JSON.parse(topic.monetisation_json) as MonetisationEvaluation;
                return parsed && typeof parsed.composite_value_score === 'number' ? parsed : null;
              } catch {
                return null;
              }
            })();

            const isMonExpanded = Boolean(expandedMonetisation[topic.id]);
            const monScore = monEval?.composite_value_score ?? topic.monetisation_score;

            const factorList = monEval
              ? [
                  { title: '1. Commercial Audience Value', dim: monEval.commercial_audience_value },
                  { title: '2. Advertiser Relevance', dim: monEval.advertiser_relevance },
                  { title: '3. Search Interest', dim: monEval.search_interest },
                  { title: '4. Audience Geography', dim: monEval.audience_geography },
                  { title: '5. Affiliate Opportunities', dim: monEval.affiliate_opportunities },
                  { title: '6. Sponsorship Potential', dim: monEval.sponsorship_potential },
                  { title: '7. Competition Balance', dim: monEval.competition_level },
                  { title: '8. Originality', dim: monEval.originality_score },
                  { title: '9. Research Confidence', dim: monEval.research_confidence },
                  { title: '10. Cost Efficiency', dim: monEval.production_cost_efficiency },
                ]
              : [];

            return (
              <div key={topic.id} className="space-y-3 px-6 py-4 hover:bg-white/[0.02]">
                <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                      <span className="font-mono text-[#93C5FD]">
                        {topic.format === 'short' ? 'SHORT 9:16' : 'LONG 16:9'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{topic.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        Target {formatDuration(topic.target_duration_sec)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        Score {topic.overall_score}/100 (Rel {topic.relevance_score} / Orig{' '}
                        {topic.originality_score} / Int {topic.interest_score})
                      </span>
                      {typeof monScore === 'number' && monScore > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-emerald-400 tabular-nums">
                            Commercial Value {monScore}/100
                          </span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="uppercase">{topic.status}</span>
                    </div>

                    <h3 className="font-display text-base font-semibold text-white">{topic.title}</h3>
                    {topic.angle && <p className="text-xs text-zinc-300">{topic.angle}</p>}
                    {topic.research_summary && (
                      <p className="text-xs text-zinc-400">{topic.research_summary}</p>
                    )}
                    {refs.length > 0 && (
                      <div className="flex flex-wrap items-center gap-3 pt-1">
                        <span className="text-[11px] text-zinc-500">Sources:</span>
                        {refs.slice(0, 3).map((r, idx) => (
                          <a
                            key={idx}
                            href={r.uri}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] text-[#3B82F6] hover:underline"
                          >
                            {r.title.slice(0, 32)}
                            <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <button
                      onClick={() =>
                        monEval
                          ? setExpandedMonetisation((prev) => ({
                              ...prev,
                              [topic.id]: !isMonExpanded,
                            }))
                          : handleEvaluateMonetisation(topic)
                      }
                      disabled={evaluatingId === topic.id}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50"
                    >
                      <BarChart3 className="h-3.5 w-3.5" />
                      {evaluatingId === topic.id
                        ? 'Scoring 10 Signals...'
                        : monEval
                          ? isMonExpanded
                            ? 'Hide 10 Signals'
                            : '10 Signals'
                          : 'Evaluate 10 Signals'}
                      {monEval &&
                        (isMonExpanded ? (
                          <ChevronUp className="h-3 w-3" />
                        ) : (
                          <ChevronDown className="h-3 w-3" />
                        ))}
                    </button>
                    <button
                      onClick={() => handleGenerateScript(topic)}
                      disabled={busyTopicId === topic.id}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/5 disabled:opacity-50"
                    >
                      <FileEdit className="h-3.5 w-3.5" />
                      Script
                    </button>
                    <button
                      onClick={() => handleProduceNow(topic)}
                      disabled={busyTopicId === topic.id}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#3B82F6] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#2563EB] disabled:opacity-50"
                    >
                      <Play className="h-3.5 w-3.5" />
                      {busyTopicId === topic.id ? 'Starting...' : 'Produce'}
                    </button>
                    <button
                      onClick={() => handleDelete(topic.id)}
                      className="rounded-lg border border-white/10 p-1.5 text-zinc-400 hover:border-red-500/40 hover:text-red-400"
                      title="Delete topic"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {isMonExpanded && monEval && (
                  <div className="space-y-3 rounded-lg border border-white/10 bg-[#09090B] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
                      <span className="font-display text-xs font-semibold text-white">
                        Monetisation Intelligence Engine — Composite Score {monEval.composite_value_score}/100
                      </span>
                      <button
                        type="button"
                        onClick={() => handleEvaluateMonetisation(topic)}
                        disabled={evaluatingId === topic.id}
                        className="font-mono text-[11px] text-[#3B82F6] hover:underline disabled:opacity-50"
                      >
                        {evaluatingId === topic.id ? 'Re-evaluating...' : 'Re-run 10-Factor Audit'}
                      </button>
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
                      {factorList.map((f) => (
                        <div
                          key={f.title}
                          className="rounded border border-white/5 bg-[#111115] p-2.5"
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[11px] font-medium text-zinc-300">{f.title}</span>
                            <span className="font-mono text-xs font-semibold text-[#93C5FD] tabular-nums">
                              {f.dim.score}
                            </span>
                          </div>
                          {f.dim.estimated_usd !== undefined && (
                            <p className="mt-0.5 font-mono text-[10px] text-emerald-400 tabular-nums">
                              Est. render cost: ${Number(f.dim.estimated_usd).toFixed(4)}
                            </p>
                          )}
                          <p className="mt-1 text-[11px] leading-snug text-zinc-400">{f.dim.note}</p>
                        </div>
                      ))}
                    </div>

                    <p className="text-[11px] text-zinc-500">{monEval.disclosure_note}</p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

interface PlannerProps {
  channels: Channel[];
  plans: ContentPlan[];
  onRefresh: () => void;
  onNavigate: (section: NavSection) => void;
}

export function ContentPlannerView({ channels, plans, onRefresh, onNavigate }: PlannerProps) {
  const defaultChannel =
    channels.find((c) => c.status === 'active')?.id || channels[0]?.id || 'ch-tech-explained';
  const [channelId, setChannelId] = useState(defaultChannel);
  const [periodType, setPeriodType] = useState<'daily' | 'weekly' | 'monthly' | 'yearly'>('weekly');
  const [periodLabel, setPeriodLabel] = useState('2026-Q4 Rolling Batch');
  const [generating, setGenerating] = useState(false);

  // 365-Day Autonomous Release Calendar state
  const [calendar365, setCalendar365] = useState<Calendar365Response | null>(null);
  const [calHorizon, setCalHorizon] = useState<'14' | '30' | '365'>('30');
  const [calChannelFilter, setCalChannelFilter] = useState<string>('');
  const [calFormatFilter, setCalFormatFilter] = useState<'all' | 'long' | 'short'>('all');
  const [calSearch, setCalSearch] = useState('');
  const [selectedRebuildChannelIds, setSelectedRebuildChannelIds] = useState<string[]>(() =>
    channels.filter((c) => c.status === 'active').map((c) => c.id)
  );
  const [rebuildingCal, setRebuildingCal] = useState(false);
  const [producingSlotId, setProducingSlotId] = useState<string | null>(null);
  const [calNotice, setCalNotice] = useState<{ type: 'info' | 'error'; text: string } | null>(null);

  const loadCalendar = useCallback(async () => {
    try {
      const data = await fetchCalendar365Api();
      setCalendar365(data);
    } catch {
      // handled gracefully
    }
  }, []);

  useEffect(() => {
    loadCalendar();
  }, [loadCalendar]);

  useEffect(() => {
    if (selectedRebuildChannelIds.length === 0 && channels.length > 0) {
      const activeIds = channels.filter((c) => c.status === 'active').map((c) => c.id);
      setSelectedRebuildChannelIds(activeIds.length > 0 ? activeIds : [channels[0].id]);
    }
  }, [channels, selectedRebuildChannelIds.length]);

  async function handleRebuild365Calendar() {
    setRebuildingCal(true);
    setCalNotice(null);
    try {
      const data = await regenerateCalendar365Api({
        forceRegenerate: true,
        channelIds: selectedRebuildChannelIds.length > 0 ? selectedRebuildChannelIds : undefined,
        productionType: 'video',
      });
      setCalendar365(data);
      setCalNotice({
        type: 'info',
        text: `Rebuilt 365-day non-repeating calendar across ${selectedRebuildChannelIds.length || 1} channel(s) starting Today (${data.todayDate}) and Tomorrow (${data.tomorrowDate}).`,
      });
    } catch (err) {
      setCalNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to rebuild 365-day schedule.',
      });
    } finally {
      setRebuildingCal(false);
    }
  }

  async function handleProduceSlot(slotId: string, assetMode: 'video' | 'audio_kit') {
    setProducingSlotId(slotId);
    setCalNotice(null);
    try {
      const res = await produceCalendarSlotApi(slotId, assetMode);
      setCalNotice({
        type: 'info',
        text: `Queued "${res.slot.title}" as ${assetMode === 'audio_kit' ? 'Audio MP3 + Upload Kit' : 'Full Video MP4'} (Job ${res.jobId}). View progress in Download Centre.`,
      });
      await loadCalendar();
      onRefresh();
    } catch (err) {
      setCalNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to start production for calendar slot.',
      });
    } finally {
      setProducingSlotId(null);
    }
  }

  function toggleRebuildChannel(id: string) {
    setSelectedRebuildChannelIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  const filteredCalendarSlots = (calendar365?.calendarDays || []).filter((slot) => {
    if (calHorizon === '14' && slot.day_number > 14) return false;
    if (calHorizon === '30' && slot.day_number > 30) return false;
    if (calChannelFilter && slot.channel_id !== calChannelFilter) return false;
    if (calFormatFilter !== 'all' && slot.format !== calFormatFilter) return false;
    if (calSearch.trim()) {
      const q = calSearch.trim().toLowerCase();
      if (
        !slot.title.toLowerCase().includes(q) &&
        !slot.angle.toLowerCase().includes(q) &&
        !(slot.channel_name || '').toLowerCase().includes(q)
      ) {
        return false;
      }
    }
    return true;
  });

  async function handleGeneratePlan(e: React.FormEvent) {
    e.preventDefault();
    setGenerating(true);
    try {
      await apiFetch('/api/plans/generate', {
        method: 'POST',
        body: JSON.stringify({ channelId, periodType, periodLabel }),
      });
      onRefresh();
    } finally {
      setGenerating(false);
    }
  }

  async function queueSlotAsTopic(
    chId: string,
    item: { title: string; format: string; category: string; hook_idea: string }
  ) {
    await apiFetch('/api/topics', {
      method: 'POST',
      body: JSON.stringify({
        channelId: chId,
        title: item.title,
        angle: item.hook_idea,
        format: item.format === 'short' ? 'short' : 'long',
        category: item.category,
        targetDurationSec: item.format === 'short' ? 45 : 360,
      }),
    });
    onRefresh();
    onNavigate('research');
  }

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-6">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">
            365-Day Autonomous Content Calendar & Planner
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Non-repeating 365-day YouTube upload schedule with exact WAT publish times, audience overlap windows, and copyright-free monetisation clearance.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => downloadCalendar365CsvApi().catch(() => {})}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/15 bg-[#111115] px-3.5 py-2 text-xs font-semibold text-zinc-100 hover:bg-white/5"
          >
            <Download className="h-3.5 w-3.5 text-[#25D6CB]" />
            Export 365-Day CSV
          </button>
          <button
            type="button"
            onClick={() => onNavigate('downloads')}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#3B82F6] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#2563EB]"
          >
            Go to Download Centre
          </button>
        </div>
      </div>

      {/* 365-Day Release Calendar Section */}
      {calendar365 && (
        <div className="space-y-4 rounded-xl border border-white/10 bg-[#111115] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
            <div className="space-y-1">
              <p className="font-mono text-xs text-[#25D6CB] tabular-nums">
                {calendar365.totalDays} DAYS SCHEDULED · PRODUCED: {calendar365.stats.producedCount} · QUEUED: {calendar365.stats.queuedCount} · PLANNED: {calendar365.stats.plannedCount}
              </p>
              <p className="font-mono text-xs text-zinc-300 tabular-nums">
                {calendar365.freeCapacitySummary.tierLabel} · Max {calendar365.freeCapacitySummary.maxFullVideosPerDayFreeTier} Economy Videos/day · {calendar365.freeCapacitySummary.note}
              </p>
            </div>
            <button
              type="button"
              onClick={handleRebuild365Calendar}
              disabled={rebuildingCal}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#25D6CB] px-3.5 py-2 text-xs font-bold text-[#09090B] hover:bg-[#1EC2B8] disabled:opacity-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {rebuildingCal ? 'Rebuilding 365 Days...' : 'Rebuild 365-Day Non-Repeating Plan'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3 border-b border-white/10 pb-4 text-xs">
            <span className="font-mono text-[11px] text-zinc-400">INCLUDE CHANNELS:</span>
            {channels.map((ch) => {
              const checked = selectedRebuildChannelIds.includes(ch.id);
              return (
                <label
                  key={ch.id}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-white/10 bg-[#09090B] px-2.5 py-1 text-zinc-200"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleRebuildChannel(ch.id)}
                    className="accent-[#25D6CB]"
                  />
                  <span>{ch.name}</span>
                </label>
              );
            })}
          </div>

          {calNotice && (
            <div
              className={`rounded-lg border px-4 py-2.5 text-xs ${
                calNotice.type === 'error'
                  ? 'border-red-500/30 bg-red-500/10 text-red-200'
                  : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
              }`}
            >
              {calNotice.text}
            </div>
          )}

          {/* Filters */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
            <div className="flex items-center gap-1.5 sm:col-span-4">
              {(['14', '30', '365'] as const).map((h) => (
                <button
                  key={h}
                  type="button"
                  onClick={() => setCalHorizon(h)}
                  className={`shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium ${
                    calHorizon === h
                      ? 'bg-[#3B82F6] text-white'
                      : 'border border-white/10 bg-[#09090B] text-zinc-300 hover:bg-white/5'
                  }`}
                >
                  {h === '365' ? 'All 365 Days' : `Next ${h} Days`}
                </button>
              ))}
            </div>
            <div className="sm:col-span-3">
              <select
                value={calChannelFilter}
                onChange={(e) => setCalChannelFilter(e.target.value)}
                className="w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-1.5 text-xs text-white outline-none"
              >
                <option value="">All Scheduled Channels</option>
                {channels.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <select
                value={calFormatFilter}
                onChange={(e) => setCalFormatFilter(e.target.value as 'all' | 'long' | 'short')}
                className="w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-1.5 text-xs text-white outline-none"
              >
                <option value="all">All Formats</option>
                <option value="long">Long 16:9</option>
                <option value="short">Shorts 9:16</option>
              </select>
            </div>
            <div className="sm:col-span-3">
              <input
                type="search"
                value={calSearch}
                onChange={(e) => setCalSearch(e.target.value)}
                placeholder="Search title or angle..."
                className="w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-1.5 text-xs text-white placeholder-zinc-500 outline-none focus:border-[#3B82F6]"
              />
            </div>
          </div>

          {/* 365-Day Schedule Table */}
          <div className="overflow-x-auto rounded-lg border border-white/10 bg-[#09090B]">
            <table className="w-full min-w-[780px] text-left text-xs">
              <thead className="border-b border-white/10 bg-[#111115] font-mono text-[11px] text-zinc-400">
                <tr>
                  <th className="px-4 py-2.5">DAY / DATE</th>
                  <th className="px-4 py-2.5">CHANNEL & FORMAT</th>
                  <th className="px-4 py-2.5">SCHEDULE TIME (WAT)</th>
                  <th className="px-4 py-2.5">NON-REPEATING TITLE & ANGLE</th>
                  <th className="px-4 py-2.5">STATUS</th>
                  <th className="px-4 py-2.5 text-right">PRODUCE</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {filteredCalendarSlots.map((slot) => {
                  const isToday = slot.scheduled_date === calendar365.todayDate;
                  const isTomorrow = slot.scheduled_date === calendar365.tomorrowDate;
                  return (
                    <tr
                      key={slot.id}
                      className={isTomorrow ? 'bg-[#25D6CB]/[0.04]' : 'hover:bg-white/[0.02]'}
                    >
                      <td className="whitespace-nowrap px-4 py-3 font-mono tabular-nums">
                        <div className="font-semibold text-white">
                          Day {slot.day_number} · {slot.scheduled_date}
                        </div>
                        <div className="text-[11px] text-zinc-400">
                          {isTomorrow ? 'TOMORROW' : isToday ? 'TODAY' : slot.category}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <div className="font-medium text-zinc-100">{slot.channel_name}</div>
                        <div className="font-mono text-[11px] text-zinc-400">
                          {slot.format === 'short' ? 'Short 9:16' : 'Long 16:9'} · {slot.narrative_framework}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono tabular-nums">
                        <div className="font-semibold text-[#FFB86C]">{slot.upload_time_wat} WAT</div>
                        <div className="text-[11px] text-zinc-400">{slot.audience_timezone_window}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-white">{slot.title}</div>
                        <div className="mt-0.5 text-[11px] text-zinc-400">
                          {slot.angle} · Score {slot.monetisation_score}/100 · Copyright-Free
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-[11px] uppercase">
                        <span
                          className={
                            slot.status === 'produced'
                              ? 'text-emerald-400'
                              : slot.status === 'queued'
                                ? 'text-[#93C5FD]'
                                : 'text-zinc-400'
                          }
                        >
                          {slot.status}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        <button
                          type="button"
                          disabled={producingSlotId === slot.id || slot.status === 'queued' || slot.status === 'produced'}
                          onClick={() => handleProduceSlot(slot.id, 'video')}
                          className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded bg-[#3B82F6] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#2563EB] disabled:opacity-45"
                        >
                          <Play className="h-3 w-3" />
                          {producingSlotId === slot.id ? 'Queueing...' : slot.status === 'produced' ? 'Ready' : slot.status === 'queued' ? 'Queued' : 'Produce Video'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="border-t border-white/10 pt-5">
        <h2 className="font-display text-lg font-semibold text-white">Custom Topic Slate Plans</h2>
        <p className="mt-1 text-xs text-zinc-400">
          Generate standalone AI-researched topic batches for specific campaigns without consuming video render quota.
        </p>
      </div>

      <form
        onSubmit={handleGeneratePlan}
        className="grid grid-cols-1 gap-4 rounded-xl border border-white/10 bg-[#111115] p-5 md:grid-cols-12"
      >
        <div className="md:col-span-3">
          <label className="block text-xs font-medium text-zinc-300">Channel</label>
          <select
            value={channelId}
            onChange={(e) => setChannelId(e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none focus:border-[#3B82F6]"
          >
            {channels.map((ch) => (
              <option key={ch.id} value={ch.id}>
                {ch.name}
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-3">
          <label className="block text-xs font-medium text-zinc-300">Horizon</label>
          <select
            value={periodType}
            onChange={(e) =>
              setPeriodType(e.target.value as 'daily' | 'weekly' | 'monthly' | 'yearly')
            }
            className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none focus:border-[#3B82F6]"
          >
            <option value="daily">Daily Production</option>
            <option value="weekly">Weekly Batch (3 Long + 7 Shorts)</option>
            <option value="monthly">Monthly Plan</option>
            <option value="yearly">Yearly Rolling Strategy</option>
          </select>
        </div>

        <div className="md:col-span-4">
          <label className="block text-xs font-medium text-zinc-300">Period Label</label>
          <input
            value={periodLabel}
            onChange={(e) => setPeriodLabel(e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none focus:border-[#3B82F6]"
          />
        </div>

        <div className="flex items-end md:col-span-2">
          <button
            type="submit"
            disabled={generating}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#8B5CF6] px-4 py-2 text-sm font-semibold text-white hover:bg-[#7C3AED] disabled:opacity-50"
          >
            <Calendar className="h-4 w-4" />
            {generating ? 'Planning...' : 'Generate Plan'}
          </button>
        </div>
      </form>

      {plans.length === 0 ? (
        <div className="rounded-xl border border-white/10 bg-[#111115] p-8 text-center text-sm text-zinc-400">
          No content plans generated yet. Generate a Daily, Weekly, Monthly, or Yearly rolling roadmap above.
        </div>
      ) : (
        <div className="space-y-4">
          {plans.map((p) => {
            const items = JSON.parse(p.topics_json || '[]') as Array<{
              slot: string;
              title: string;
              format: string;
              category: string;
              hook_idea: string;
            }>;
            return (
              <div
                key={p.id}
                className="overflow-hidden rounded-xl border border-white/10 bg-[#111115]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-6 py-4">
                  <div>
                    <p className="font-mono text-xs uppercase text-[#8B5CF6]">
                      {p.period_type} · {p.period_label} · {p.channel_name}
                    </p>
                    <h3 className="mt-0.5 font-display text-base font-semibold text-white">
                      {p.theme}
                    </h3>
                  </div>
                  <span className="font-mono text-xs text-zinc-400">{items.length} planned slots</span>
                </div>
                <div className="divide-y divide-white/5">
                  {items.map((item, idx) => (
                    <div
                      key={idx}
                      className="flex flex-wrap items-center justify-between gap-4 px-6 py-3"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="font-mono text-[11px] text-zinc-400">
                          {item.slot} · {item.format === 'short' ? 'Short' : 'Long'} · {item.category}
                        </p>
                        <p className="text-sm font-medium text-white">{item.title}</p>
                        <p className="text-xs text-zinc-400">{item.hook_idea}</p>
                      </div>
                      <button
                        onClick={() => queueSlotAsTopic(p.channel_id, item)}
                        className="shrink-0 rounded-lg border border-white/10 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/5"
                      >
                        Add to Topic Slate
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
