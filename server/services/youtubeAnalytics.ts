import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { db } from '../db.js';
import { assertProviderQuotaAvailable, recordProviderUsageEvent } from './quota.js';
import { getValidYouTubeAccessToken } from './youtubeUploader.js';

export type AnalyticsWindowDays = 7 | 28 | 90;

export interface AnalyticsTopVideo {
  videoId: string;
  title: string;
  views: number;
  watchTimeHours: number;
  avgViewDurationSec: number;
  avgViewPercentage: number;
  subscribersGained: number;
}

export interface AnalyticsTrafficSource {
  sourceType: string;
  label: string;
  views: number;
  sharePct: number;
  watchTimeHours: number;
}

export interface AnalyticsDemographicRow {
  ageGroup: string;
  gender: string;
  viewerPercentage: number;
}

export interface AnalyticsGeographyRow {
  country: string;
  views: number;
  watchTimeHours: number;
  sharePct: number;
}

export interface ColdStartHookExperiment {
  dayLabel: string;
  subAngle: string;
  hookStyle: string;
  sampleTitle: string;
  opening3SecHook: string;
}

export interface SelfOptimizationStrategy {
  channelId: string;
  generatedAt: string;
  mode: 'cold_start' | 'data_driven';
  summary: string;
  winningTopics: string[];
  winningHookPatterns: string[];
  retiredAngles: string[];
  topDemographicsSummary: string;
  recommendedFormatSplit: string;
  coldStartExperiments: ColdStartHookExperiment[];
}

export interface ChannelAnalyticsReport {
  channelId: string;
  channelName: string;
  windowDays: AnalyticsWindowDays;
  connected: boolean;
  hasAnalyticsScope: boolean;
  coldStartMode: boolean;
  dataStatusLabel: string;
  syncedAt: string | null;
  metrics: {
    views: number;
    watchTimeHours: number;
    subscribersGained: number;
    subscribersLost: number;
    netSubscribers: number;
    avgViewDurationSec: number;
    avgViewPercentage: number;
    ctrPct: number | null;
    impressions: number;
  };
  topVideos: AnalyticsTopVideo[];
  trafficSources: AnalyticsTrafficSource[];
  demographics: AnalyticsDemographicRow[];
  geographies: AnalyticsGeographyRow[];
  dailySeries: Array<{ date: string; views: number; watchTimeHours: number }>;
  strategy: SelfOptimizationStrategy;
  actionItems: string[];
}

const TRAFFIC_SOURCE_LABELS: Record<string, string> = {
  SHORTS: 'Shorts Feed',
  BROWSE: 'Browse / Home Feed',
  YT_SEARCH: 'YouTube Search',
  SUGGESTED: 'Suggested Videos',
  EXTERNAL: 'External / Social',
  SUBSCRIBER: 'Subscriptions / Notifications',
  YT_CHANNEL: 'Channel Page',
  NO_LINK_OTHER: 'Direct / Other',
};

function getGeminiClientOptional(): GoogleGenAI | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) return null;
  return new GoogleGenAI({
    apiKey: key,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function isoDateDaysAgo(daysAgo: number): string {
  const d = new Date(Date.now() - daysAgo * 86_400_000);
  return d.toISOString().slice(0, 10);
}

async function queryYouTubeAnalyticsReport(params: {
  accessToken: string;
  startDate: string;
  endDate: string;
  metrics: string;
  dimensions?: string;
  sort?: string;
  maxResults?: number;
}): Promise<{ columnHeaders?: Array<{ name: string }>; rows?: Array<Array<string | number>> } | null> {
  const url = new URL('https://youtubeanalytics.googleapis.com/v2/reports');
  url.searchParams.set('ids', 'channel==MINE');
  url.searchParams.set('startDate', params.startDate);
  url.searchParams.set('endDate', params.endDate);
  url.searchParams.set('metrics', params.metrics);
  if (params.dimensions) url.searchParams.set('dimensions', params.dimensions);
  if (params.sort) url.searchParams.set('sort', params.sort);
  if (params.maxResults) url.searchParams.set('maxResults', String(params.maxResults));

  const resp = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${params.accessToken}` },
  });
  if (!resp.ok) {
    return null;
  }
  return (await resp.json()) as {
    columnHeaders?: Array<{ name: string }>;
    rows?: Array<Array<string | number>>;
  };
}

export function buildColdStartStrategy(channel: {
  id: string;
  name: string;
  niche: string;
  target_audience: string;
}): SelfOptimizationStrategy {
  const cleanNiche = channel.niche.split(',')[0]?.trim() || channel.niche;
  return {
    channelId: channel.id,
    generatedAt: new Date().toISOString(),
    mode: 'cold_start',
    summary: `Channel "${channel.name}" is in Cold-Start Discovery mode (<50 recent analytics views). Running 5 distinct sub-angle & hook tests across daily Shorts so the YouTube algorithm indexes your ideal audience quickly.`,
    winningTopics: [`${cleanNiche} core mechanics`, `Myth vs reality in ${cleanNiche}`],
    winningHookPatterns: [
      '0-3s Visual Paradox Hook',
      'Dollar / Numeric Stakes Hook',
      'Contrarian Myth-Bust Hook',
    ],
    retiredAngles: ['Slow channel-welcome intros', 'Generic ungrounded listicles'],
    topDemographicsSummary: `Target baseline: ${channel.target_audience || 'Global English learners 18-44'}`,
    recommendedFormatSplit: '5 Daily Discovery Shorts + 1 Deep-Dive Long Video / Week',
    coldStartExperiments: [
      {
        dayLabel: 'Test 1 · Curiosity Paradox',
        subAngle: `${cleanNiche} Hidden Mechanics`,
        hookStyle: 'Counterintuitive Fact in Frame 1',
        sampleTitle: `Why Most Beginners Fail at ${cleanNiche}`,
        opening3SecHook: '90% of beginners get this backwards on day one — look at what actually works.',
      },
      {
        dayLabel: 'Test 2 · Concrete Math / Proof',
        subAngle: `${cleanNiche} Visual Breakdown`,
        hookStyle: 'Big On-Screen Number Contrast',
        sampleTitle: `The Real Numbers Behind ${cleanNiche}`,
        opening3SecHook: 'Here is what happens over 12 months when you change just one variable.',
      },
      {
        dayLabel: 'Test 3 · Micro Case Study',
        subAngle: `${cleanNiche} Real-World Story`,
        hookStyle: 'Fast Story Tension Hook',
        sampleTitle: `How One Small System Changed Everything`,
        opening3SecHook: 'In 2019 nobody noticed this quiet shift — until it reshaped the whole market.',
      },
      {
        dayLabel: 'Test 4 · Mistake Warning',
        subAngle: `${cleanNiche} Risk & Pitfalls`,
        hookStyle: 'Stop Doing This Warning',
        sampleTitle: `Stop Making This ${cleanNiche} Mistake`,
        opening3SecHook: 'If you are doing this every week, you are quietly losing half your upside.',
      },
      {
        dayLabel: 'Test 5 · Rapid Framework',
        subAngle: `${cleanNiche} Repeatable System`,
        hookStyle: '3-Step Checklist Tease',
        sampleTitle: `3 Rules That Simplify ${cleanNiche}`,
        opening3SecHook: 'Save this 3-part rulebook before your next attempt — step 3 is the leverage point.',
      },
    ],
  };
}

export function buildActionItemsForReport(report: {
  coldStartMode: boolean;
  metrics: ChannelAnalyticsReport['metrics'];
  trafficSources: AnalyticsTrafficSource[];
}): string[] {
  if (report.coldStartMode) {
    return [
      'Cold-Start Discovery Active: Publish 5 consecutive daily Shorts testing all 5 distinct hook styles so YouTube indexes your viewer cluster.',
      'Keep first 3 seconds visually loud with crisp 3–5 word on-screen captions and zero "Welcome back" filler.',
      'Re-sync YouTube Analytics after your first 200+ views to unlock automated winner-cloning and low-retention angle retirement.',
    ];
  }

  const actions: string[] = [];
  if (report.metrics.ctrPct !== null && report.metrics.ctrPct < 4) {
    actions.push(
      `Thumbnail & Title Alert (CTR ${report.metrics.ctrPct.toFixed(1)}% < 4%): Increase thumbnail visual contrast, limit overlay text to 3 bold words, and sharpen curiosity-gap titles under 55 chars.`
    );
  } else if (report.metrics.ctrPct !== null && report.metrics.ctrPct >= 6) {
    actions.push(
      `Strong Packaging (CTR ${report.metrics.ctrPct.toFixed(1)}%): Keep your current 3-word high-contrast thumbnail visual language across upcoming uploads.`
    );
  }

  const shortsShare = report.trafficSources.find((s) => s.sourceType === 'SHORTS')?.sharePct || 0;
  if (shortsShare >= 40 && report.metrics.avgViewPercentage < 70) {
    actions.push(
      `Shorts Hook Alert (Retention ${report.metrics.avgViewPercentage.toFixed(1)}% < 70%): Tighten the 0–5s scroll-stop hook and remove any setup pause before the core visual payoff.`
    );
  } else if (shortsShare < 40 && report.metrics.avgViewPercentage < 45) {
    actions.push(
      `Long-Form Pacing Alert (Retention ${report.metrics.avgViewPercentage.toFixed(1)}% < 45%): Add stronger open-loop transitions between chapters and switch visual scenes every 6–8 seconds.`
    );
  }

  if (actions.length === 0) {
    actions.push(
      `Healthy Engagement (${report.metrics.views.toLocaleString()} views · ${report.metrics.avgViewPercentage.toFixed(1)}% retention): Double down on your Top Performing Content angles via the Self-Optimization Loop.`
    );
  }
  return actions;
}

export async function runSelfOptimizingStrategyLoop(opts: {
  workspaceId: string;
  channelId: string;
  report: ChannelAnalyticsReport;
}): Promise<SelfOptimizationStrategy> {
  const channel = db
    .prepare('SELECT id, name, niche, target_audience FROM channels WHERE id = ? AND workspace_id = ?')
    .get(opts.channelId, opts.workspaceId) as
    | { id: string; name: string; niche: string; target_audience: string }
    | undefined;

  if (!channel) {
    throw new Error('Channel not found in workspace.');
  }

  if (opts.report.coldStartMode || opts.report.metrics.views < 50) {
    const cold = buildColdStartStrategy(channel);
    db.prepare(
      `UPDATE channels SET analytics_strategy_json = ?, updated_at = datetime('now') WHERE id = ? AND workspace_id = ?`
    ).run(JSON.stringify(cold), channel.id, opts.workspaceId);
    return cold;
  }

  const topTitles = opts.report.topVideos.slice(0, 5);
  const weakTitles = opts.report.topVideos
    .filter((v) => v.avgViewPercentage > 0 && v.avgViewPercentage < 45)
    .slice(0, 4);
  const topGeo = opts.report.geographies
    .slice(0, 4)
    .map((g) => `${g.country} (${g.sharePct}%)`)
    .join(', ');
  const topDemo = opts.report.demographics
    .slice(0, 4)
    .map((d) => `${d.ageGroup} ${d.gender} (${d.viewerPercentage}%)`)
    .join(', ');

  let strategy: SelfOptimizationStrategy = {
    channelId: channel.id,
    generatedAt: new Date().toISOString(),
    mode: 'data_driven',
    summary: `Modeled from ${opts.report.metrics.views.toLocaleString()} real ${opts.report.windowDays}-day views (${opts.report.metrics.avgViewPercentage.toFixed(1)}% avg retention).`,
    winningTopics: topTitles.map((v) => v.title),
    winningHookPatterns: topTitles.slice(0, 3).map((v) => `Model pacing & stakes after "${v.title}" (${v.avgViewPercentage}% retention)`),
    retiredAngles: weakTitles.map((v) => `Retire low-retention framing from "${v.title}" (${v.avgViewPercentage}%)`),
    topDemographicsSummary: [topGeo ? `Top regions: ${topGeo}` : '', topDemo ? `Top viewer cohorts: ${topDemo}` : '']
      .filter(Boolean)
      .join(' · ') || channel.target_audience,
    recommendedFormatSplit:
      (opts.report.trafficSources.find((s) => s.sourceType === 'SHORTS')?.sharePct || 0) >= 55
        ? '6 Discovery Shorts + 1 Funnel Long Video / Week'
        : '4 Bridge Shorts + 2 Deep-Dive Long Videos / Week',
    coldStartExperiments: [],
  };

  const ai = getGeminiClientOptional();
  if (ai) {
    try {
      assertProviderQuotaAvailable('pq-gemini-text', { estimatedSpendUsd: 0.002 });
      const resp = await ai.models.generateContent({
        model: process.env.GEMINI_FREE_MODEL?.trim() || 'gemini-4-hydrogen',
        contents: `Analyze these real YouTube Analytics metrics for "${channel.name}" (${channel.niche}) over ${opts.report.windowDays} days and produce an actionable optimization strategy to feed back into our script & topic generator:

KPIs: ${JSON.stringify(opts.report.metrics)}
Top Performing Videos: ${JSON.stringify(topTitles)}
Traffic Sources: ${JSON.stringify(opts.report.trafficSources)}
Top Demographics: ${topDemo || 'Not yet segmented'}
Top Geographies: ${topGeo || 'Global'}

Identify:
- "summary": 2-sentence plain-English diagnosis
- "winningTopics": 3-5 topic patterns that are winning and should be replicated
- "winningHookPatterns": 3 concrete 0-5s hook formulas modeled after the top performers
- "retiredAngles": 2-3 angles or pacing habits to retire based on drop-offs
- "recommendedFormatSplit": Best weekly Shorts vs Long-Form mix`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: { type: Type.STRING },
              winningTopics: { type: Type.ARRAY, items: { type: Type.STRING } },
              winningHookPatterns: { type: Type.ARRAY, items: { type: Type.STRING } },
              retiredAngles: { type: Type.ARRAY, items: { type: Type.STRING } },
              recommendedFormatSplit: { type: Type.STRING },
            },
            required: [
              'summary',
              'winningTopics',
              'winningHookPatterns',
              'retiredAngles',
              'recommendedFormatSplit',
            ],
          },
        },
      });
      recordProviderUsageEvent({
        providerId: 'pq-gemini-text',
        provider: 'google-gemini',
        model: process.env.GEMINI_FREE_MODEL?.trim() || 'gemini-4-hydrogen',
        operation: 'youtube_analytics_optimization_loop',
        requestsDelta: 1,
        tokensUsed: resp.usageMetadata?.totalTokenCount || 700,
        status: 'ok',
      });
      const parsed = JSON.parse(resp.text || '{}') as Partial<SelfOptimizationStrategy>;
      if (parsed.summary) strategy.summary = parsed.summary;
      if (Array.isArray(parsed.winningTopics) && parsed.winningTopics.length > 0) {
        strategy.winningTopics = parsed.winningTopics;
      }
      if (Array.isArray(parsed.winningHookPatterns) && parsed.winningHookPatterns.length > 0) {
        strategy.winningHookPatterns = parsed.winningHookPatterns;
      }
      if (Array.isArray(parsed.retiredAngles) && parsed.retiredAngles.length > 0) {
        strategy.retiredAngles = parsed.retiredAngles;
      }
      if (parsed.recommendedFormatSplit) strategy.recommendedFormatSplit = parsed.recommendedFormatSplit;
    } catch {
      // Deterministic data-driven summary stays intact
    }
  }

  db.prepare(
    `UPDATE channels SET analytics_strategy_json = ?, updated_at = datetime('now') WHERE id = ? AND workspace_id = ?`
  ).run(JSON.stringify(strategy), channel.id, opts.workspaceId);

  return strategy;
}

export async function syncChannelYouTubeAnalytics(opts: {
  workspaceId: string;
  channelId: string;
  windowDays?: AnalyticsWindowDays;
  accessTokenOverride?: string;
}): Promise<ChannelAnalyticsReport> {
  const windowDays: AnalyticsWindowDays =
    opts.windowDays === 7 || opts.windowDays === 90 ? opts.windowDays : 28;

  const channel = db
    .prepare('SELECT * FROM channels WHERE id = ? AND workspace_id = ?')
    .get(opts.channelId, opts.workspaceId) as
    | { id: string; name: string; niche: string; target_audience: string; analytics_strategy_json?: string }
    | undefined;
  if (!channel) {
    throw new Error('Channel not found in active workspace.');
  }

  const conn = db
    .prepare(
      `SELECT connected, scopes, youtube_channel_title FROM youtube_connections WHERE workspace_id = ? AND channel_id = ?`
    )
    .get(opts.workspaceId, opts.channelId) as
    | { connected: number; scopes: string; youtube_channel_title: string }
    | undefined;

  const hasAnalyticsScope = Boolean(conn?.scopes?.includes('yt-analytics.readonly'));
  let accessToken = opts.accessTokenOverride?.trim() || '';
  if (!accessToken) {
    try {
      const tok = await getValidYouTubeAccessToken(opts.workspaceId, opts.channelId);
      accessToken = tok.accessToken;
    } catch {
      accessToken = '';
    }
  }

  const endDate = isoDateDaysAgo(0);
  const startDate = isoDateDaysAgo(windowDays);

  let views = 0;
  let watchTimeHours = 0;
  let subscribersGained = 0;
  let subscribersLost = 0;
  let avgViewDurationSec = 0;
  let avgViewPercentage = 0;
  let ctrPct: number | null = null;
  let impressions = 0;
  let topVideos: AnalyticsTopVideo[] = [];
  let trafficSources: AnalyticsTrafficSource[] = [];
  let demographics: AnalyticsDemographicRow[] = [];
  let geographies: AnalyticsGeographyRow[] = [];
  let dailySeries: Array<{ date: string; views: number; watchTimeHours: number }> = [];
  let rawSnapshot: Record<string, unknown> = {};

  if (accessToken) {
    const [coreRep, dailyRep, videoRep, trafficRep, demoRep, geoRep, ctrRep] = await Promise.all([
      queryYouTubeAnalyticsReport({
        accessToken,
        startDate,
        endDate,
        metrics: 'views,estimatedMinutesWatched,subscribersGained,subscribersLost,averageViewDuration,averageViewPercentage',
      }),
      queryYouTubeAnalyticsReport({
        accessToken,
        startDate,
        endDate,
        dimensions: 'day',
        metrics: 'views,estimatedMinutesWatched',
        sort: 'day',
      }),
      queryYouTubeAnalyticsReport({
        accessToken,
        startDate,
        endDate,
        dimensions: 'video',
        metrics: 'views,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,subscribersGained',
        sort: '-views',
        maxResults: 10,
      }),
      queryYouTubeAnalyticsReport({
        accessToken,
        startDate,
        endDate,
        dimensions: 'insightTrafficSourceType',
        metrics: 'views,estimatedMinutesWatched',
        sort: '-views',
      }),
      queryYouTubeAnalyticsReport({
        accessToken,
        startDate,
        endDate,
        dimensions: 'ageGroup,gender',
        metrics: 'viewerPercentage',
        sort: '-viewerPercentage',
        maxResults: 10,
      }),
      queryYouTubeAnalyticsReport({
        accessToken,
        startDate,
        endDate,
        dimensions: 'country',
        metrics: 'views,estimatedMinutesWatched',
        sort: '-views',
        maxResults: 10,
      }),
      queryYouTubeAnalyticsReport({
        accessToken,
        startDate,
        endDate,
        metrics: 'videoThumbnailImpressions,videoThumbnailImpressionsClickRate',
      }).catch(() => null),
    ]);

    rawSnapshot = { coreRep, trafficRep, demoRep, geoRep, ctrRep };

    const coreRow = coreRep?.rows?.[0];
    if (coreRow) {
      views = Number(coreRow[0] || 0);
      watchTimeHours = Number((Number(coreRow[1] || 0) / 60).toFixed(2));
      subscribersGained = Number(coreRow[2] || 0);
      subscribersLost = Number(coreRow[3] || 0);
      avgViewDurationSec = Math.round(Number(coreRow[4] || 0));
      avgViewPercentage = Number(Number(coreRow[5] || 0).toFixed(1));
    }

    if (ctrRep?.rows?.[0]) {
      impressions = Number(ctrRep.rows[0][0] || 0);
      const rawRate = Number(ctrRep.rows[0][1] || 0);
      if (impressions > 0) {
        ctrPct = Number((rawRate <= 1 ? rawRate * 100 : rawRate).toFixed(2));
      }
    }

    if (dailyRep?.rows?.length) {
      dailySeries = dailyRep.rows.map((r) => ({
        date: String(r[0] || ''),
        views: Number(r[1] || 0),
        watchTimeHours: Number((Number(r[2] || 0) / 60).toFixed(2)),
      }));
    }

    if (videoRep?.rows?.length) {
      const videoIds = videoRep.rows.map((r) => String(r[0])).filter(Boolean);
      const titleMap = new Map<string, string>();
      if (videoIds.length > 0) {
        try {
          const metaResp = await fetch(
            `https://www.googleapis.com/youtube/v3/videos?part=snippet&id=${encodeURIComponent(videoIds.join(','))}`,
            { headers: { Authorization: `Bearer ${accessToken}` } }
          );
          if (metaResp.ok) {
            const metaJson = (await metaResp.json()) as {
              items?: Array<{ id: string; snippet?: { title?: string } }>;
            };
            for (const item of metaJson.items || []) {
              if (item.id && item.snippet?.title) titleMap.set(item.id, item.snippet.title);
            }
          }
        } catch {
          // non-fatal title enrichment
        }
      }

      topVideos = videoRep.rows.map((r) => {
        const vid = String(r[0] || '');
        return {
          videoId: vid,
          title: titleMap.get(vid) || `YouTube Video (${vid})`,
          views: Number(r[1] || 0),
          watchTimeHours: Number((Number(r[2] || 0) / 60).toFixed(2)),
          avgViewDurationSec: Math.round(Number(r[3] || 0)),
          avgViewPercentage: Number(Number(r[4] || 0).toFixed(1)),
          subscribersGained: Number(r[5] || 0),
        };
      });
    }

    if (trafficRep?.rows?.length) {
      const totalTrafficViews = Math.max(
        1,
        trafficRep.rows.reduce((sum, r) => sum + Number(r[1] || 0), 0)
      );
      trafficSources = trafficRep.rows.map((r) => {
        const src = String(r[0] || 'NO_LINK_OTHER');
        const vCount = Number(r[1] || 0);
        return {
          sourceType: src,
          label: TRAFFIC_SOURCE_LABELS[src] || src,
          views: vCount,
          sharePct: Number(((vCount / totalTrafficViews) * 100).toFixed(1)),
          watchTimeHours: Number((Number(r[2] || 0) / 60).toFixed(2)),
        };
      });
    }

    if (demoRep?.rows?.length) {
      demographics = demoRep.rows.map((r) => ({
        ageGroup: String(r[0] || '').replace(/^age/i, ''),
        gender: String(r[1] || '').toLowerCase(),
        viewerPercentage: Number(Number(r[2] || 0).toFixed(1)),
      }));
    }

    if (geoRep?.rows?.length) {
      const totalGeoViews = Math.max(
        1,
        geoRep.rows.reduce((sum, r) => sum + Number(r[1] || 0), 0)
      );
      geographies = geoRep.rows.map((r) => {
        const vCount = Number(r[1] || 0);
        return {
          country: String(r[0] || ''),
          views: vCount,
          watchTimeHours: Number((Number(r[2] || 0) / 60).toFixed(2)),
          sharePct: Number(((vCount / totalGeoViews) * 100).toFixed(1)),
        };
      });
    }
  }

  const netSubscribers = subscribersGained - subscribersLost;
  const coldStartMode = !accessToken || views < 50;
  const dataStatusLabel = !accessToken
    ? 'Not connected — Cold-Start Discovery Strategy active'
    : views < 50
      ? 'Not enough data yet — Cold-Start Discovery Strategy active'
      : `Live YouTube Analytics synced (${windowDays}-day window)`;

  const syncedAt = new Date().toISOString();
  const reportId = `ytrep-${opts.workspaceId}-${opts.channelId}-${windowDays}d`;

  db.prepare(
    `INSERT INTO channel_analytics_reports (
      id, workspace_id, channel_id, window_days, views, watch_time_hours,
      subscribers_gained, subscribers_lost, net_subscribers, avg_view_duration_sec,
      avg_view_percentage, ctr_pct, impressions, top_videos_json, traffic_sources_json,
      demographics_json, geographies_json, daily_series_json, cold_start_mode,
      raw_response_json, synced_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      views = excluded.views,
      watch_time_hours = excluded.watch_time_hours,
      subscribers_gained = excluded.subscribers_gained,
      subscribers_lost = excluded.subscribers_lost,
      net_subscribers = excluded.net_subscribers,
      avg_view_duration_sec = excluded.avg_view_duration_sec,
      avg_view_percentage = excluded.avg_view_percentage,
      ctr_pct = excluded.ctr_pct,
      impressions = excluded.impressions,
      top_videos_json = excluded.top_videos_json,
      traffic_sources_json = excluded.traffic_sources_json,
      demographics_json = excluded.demographics_json,
      geographies_json = excluded.geographies_json,
      daily_series_json = excluded.daily_series_json,
      cold_start_mode = excluded.cold_start_mode,
      raw_response_json = excluded.raw_response_json,
      synced_at = excluded.synced_at`
  ).run(
    reportId,
    opts.workspaceId,
    opts.channelId,
    windowDays,
    views,
    watchTimeHours,
    subscribersGained,
    subscribersLost,
    netSubscribers,
    avgViewDurationSec,
    avgViewPercentage,
    ctrPct,
    impressions,
    JSON.stringify(topVideos),
    JSON.stringify(trafficSources),
    JSON.stringify(demographics),
    JSON.stringify(geographies),
    JSON.stringify(dailySeries),
    coldStartMode ? 1 : 0,
    JSON.stringify(rawSnapshot),
    syncedAt
  );

  if (views > 0 || watchTimeHours > 0) {
    db.prepare(
      `INSERT INTO channel_analytics_snapshots (
        id, channel_id, workspace_id, source, snapshot_date, subscribers, views, watch_hours, ctr_pct, avg_view_duration_sec
      ) VALUES (?, ?, ?, 'youtube_analytics_api', date('now'), ?, ?, ?, ?, ?)`
    ).run(
      `snap-${Date.now()}`,
      opts.channelId,
      opts.workspaceId,
      Math.max(0, netSubscribers),
      views,
      watchTimeHours,
      ctrPct,
      avgViewDurationSec
    );
  }

  const baseReport: ChannelAnalyticsReport = {
    channelId: channel.id,
    channelName: channel.name,
    windowDays,
    connected: Boolean(conn?.connected === 1),
    hasAnalyticsScope,
    coldStartMode,
    dataStatusLabel,
    syncedAt,
    metrics: {
      views,
      watchTimeHours,
      subscribersGained,
      subscribersLost,
      netSubscribers,
      avgViewDurationSec,
      avgViewPercentage,
      ctrPct,
      impressions,
    },
    topVideos,
    trafficSources,
    demographics,
    geographies,
    dailySeries,
    strategy: buildColdStartStrategy(channel),
    actionItems: [],
  };

  baseReport.strategy = await runSelfOptimizingStrategyLoop({
    workspaceId: opts.workspaceId,
    channelId: channel.id,
    report: baseReport,
  });
  baseReport.actionItems = buildActionItemsForReport(baseReport);

  return baseReport;
}

export function getSavedChannelAnalyticsReport(opts: {
  workspaceId: string;
  channelId: string;
  windowDays?: AnalyticsWindowDays;
}): ChannelAnalyticsReport {
  const windowDays: AnalyticsWindowDays =
    opts.windowDays === 7 || opts.windowDays === 90 ? opts.windowDays : 28;

  const channel = db
    .prepare('SELECT id, name, niche, target_audience, analytics_strategy_json FROM channels WHERE id = ? AND workspace_id = ?')
    .get(opts.channelId, opts.workspaceId) as
    | { id: string; name: string; niche: string; target_audience: string; analytics_strategy_json?: string }
    | undefined;
  if (!channel) {
    throw new Error('Channel not found in active workspace.');
  }

  const conn = db
    .prepare('SELECT connected, scopes FROM youtube_connections WHERE workspace_id = ? AND channel_id = ?')
    .get(opts.workspaceId, opts.channelId) as { connected: number; scopes: string } | undefined;

  const row = db
    .prepare(
      `SELECT * FROM channel_analytics_reports
       WHERE workspace_id = ? AND channel_id = ? AND window_days = ?
       ORDER BY synced_at DESC LIMIT 1`
    )
    .get(opts.workspaceId, opts.channelId, windowDays) as Record<string, unknown> | undefined;

  let savedStrategy: SelfOptimizationStrategy | null = null;
  try {
    const parsed = JSON.parse(channel.analytics_strategy_json || '{}') as Partial<SelfOptimizationStrategy>;
    if (parsed && parsed.summary) savedStrategy = parsed as SelfOptimizationStrategy;
  } catch {
    savedStrategy = null;
  }
  const strategy = savedStrategy || buildColdStartStrategy(channel);

  if (!row) {
    const empty: ChannelAnalyticsReport = {
      channelId: channel.id,
      channelName: channel.name,
      windowDays,
      connected: Boolean(conn?.connected === 1),
      hasAnalyticsScope: Boolean(conn?.scopes?.includes('yt-analytics.readonly')),
      coldStartMode: true,
      dataStatusLabel:
        conn?.connected === 1
          ? 'Connected — Click "Sync YouTube Analytics" to pull live 7d/28d/90d reports'
          : 'Not connected — Cold-Start Discovery Strategy active',
      syncedAt: null,
      metrics: {
        views: 0,
        watchTimeHours: 0,
        subscribersGained: 0,
        subscribersLost: 0,
        netSubscribers: 0,
        avgViewDurationSec: 0,
        avgViewPercentage: 0,
        ctrPct: null,
        impressions: 0,
      },
      topVideos: [],
      trafficSources: [],
      demographics: [],
      geographies: [],
      dailySeries: [],
      strategy,
      actionItems: [],
    };
    empty.actionItems = buildActionItemsForReport(empty);
    return empty;
  }

  const topVideos = JSON.parse(String(row.top_videos_json || '[]')) as AnalyticsTopVideo[];
  const trafficSources = JSON.parse(String(row.traffic_sources_json || '[]')) as AnalyticsTrafficSource[];
  const demographics = JSON.parse(String(row.demographics_json || '[]')) as AnalyticsDemographicRow[];
  const geographies = JSON.parse(String(row.geographies_json || '[]')) as AnalyticsGeographyRow[];
  const dailySeries = JSON.parse(String(row.daily_series_json || '[]')) as Array<{
    date: string;
    views: number;
    watchTimeHours: number;
  }>;

  const coldStartMode = Number(row.cold_start_mode || 0) === 1;
  const report: ChannelAnalyticsReport = {
    channelId: channel.id,
    channelName: channel.name,
    windowDays,
    connected: Boolean(conn?.connected === 1),
    hasAnalyticsScope: Boolean(conn?.scopes?.includes('yt-analytics.readonly')),
    coldStartMode,
    dataStatusLabel: coldStartMode
      ? 'Not enough data yet — Cold-Start Discovery Strategy active'
      : `Live YouTube Analytics (${windowDays}-day window)`,
    syncedAt: String(row.synced_at || ''),
    metrics: {
      views: Number(row.views || 0),
      watchTimeHours: Number(row.watch_time_hours || 0),
      subscribersGained: Number(row.subscribers_gained || 0),
      subscribersLost: Number(row.subscribers_lost || 0),
      netSubscribers: Number(row.net_subscribers || 0),
      avgViewDurationSec: Number(row.avg_view_duration_sec || 0),
      avgViewPercentage: Number(row.avg_view_percentage || 0),
      ctrPct: row.ctr_pct !== null && row.ctr_pct !== undefined ? Number(row.ctr_pct) : null,
      impressions: Number(row.impressions || 0),
    },
    topVideos,
    trafficSources,
    demographics,
    geographies,
    dailySeries,
    strategy,
    actionItems: [],
  };
  report.actionItems = buildActionItemsForReport(report);
  return report;
}

export async function askStudioAiAdvisor(opts: {
  workspaceId: string;
  channelId: string;
  question: string;
  windowDays?: AnalyticsWindowDays;
}): Promise<{
  answer: string;
  actionSteps: string[];
  modelUsed: string;
}> {
  const report = getSavedChannelAnalyticsReport({
    workspaceId: opts.workspaceId,
    channelId: opts.channelId,
    windowDays: opts.windowDays || 28,
  });

  const ai = getGeminiClientOptional();
  if (!ai) {
    return {
      modelUsed: 'rule-based-advisor',
      answer: report.coldStartMode
        ? `Your channel "${report.channelName}" does not have enough YouTube Analytics history yet. Focus on shipping 5 distinct daily Shorts hooks so YouTube identifies your core audience quickly.`
        : `Based on your ${report.windowDays}-day metrics (${report.metrics.views.toLocaleString()} views, ${report.metrics.avgViewPercentage}% retention), prioritize cloning your top-performing video angles while sharpening thumbnails and opening 5-second hooks.`,
      actionSteps: report.actionItems,
    };
  }

  try {
    assertProviderQuotaAvailable('pq-gemini-text', { estimatedSpendUsd: 0.002 });
    const model = process.env.GEMINI_FREE_MODEL?.trim() || 'gemini-4-hydrogen';
    const resp = await ai.models.generateContent({
      model,
      contents: `You are "Studio AI Advisor", an expert YouTube Growth Co-Pilot helping the creator of "${report.channelName}".
Live Channel Analytics (${report.windowDays}-day window):
- Cold Start Mode: ${report.coldStartMode ? 'YES (Not enough data yet)' : 'NO (Active data)'}
- Metrics: ${JSON.stringify(report.metrics)}
- Top Videos: ${JSON.stringify(report.topVideos.slice(0, 5))}
- Traffic Sources: ${JSON.stringify(report.trafficSources)}
- Top Geographies: ${JSON.stringify(report.geographies.slice(0, 5))}
- Current Strategy: ${report.strategy.summary}

User Question: "${opts.question}"

Give plain-English, concrete YouTube Studio action steps grounded ONLY in these metrics (e.g., if CTR < 4% give specific thumbnail contrast/text tips; if Shorts retention < 70% give specific 0-5s hook rewrites; if brand new explain Cold-Start 5-angle testing). Return JSON with "answer" and 3-5 "actionSteps".`,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            answer: { type: Type.STRING },
            actionSteps: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: ['answer', 'actionSteps'],
        },
      },
    });
    recordProviderUsageEvent({
      providerId: 'pq-gemini-text',
      provider: 'google-gemini',
      model,
      operation: 'studio_ai_advisor',
      requestsDelta: 1,
      tokensUsed: resp.usageMetadata?.totalTokenCount || 600,
      status: 'ok',
    });
    const parsed = JSON.parse(resp.text || '{}') as { answer?: string; actionSteps?: string[] };
    return {
      answer: parsed.answer || report.strategy.summary,
      actionSteps: Array.isArray(parsed.actionSteps) && parsed.actionSteps.length > 0 ? parsed.actionSteps : report.actionItems,
      modelUsed: model,
    };
  } catch (err) {
    return {
      modelUsed: 'fallback-advisor',
      answer:
        err instanceof Error
          ? `Analytics summary ready (${report.actionItems[0] || report.strategy.summary}).`
          : report.strategy.summary,
      actionSteps: report.actionItems,
    };
  }
}
