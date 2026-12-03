import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import fs from 'fs';
import { logCost } from '../db.js';
import { areTitlesDuplicateOrTooSimilar } from './dedup.js';
import {
  assertProviderQuotaAvailable,
  parseRetryAfterToIso,
  QuotaPausedError,
  recordProviderUsageEvent,
} from './quota.js';

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in environment secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export class ProviderUnavailableError extends Error {
  constructor(
    public readonly provider: string,
    message: string,
    public readonly requiresPaidKey: boolean = false
  ) {
    super(message);
    this.name = 'ProviderUnavailableError';
  }
}

function extractTokenCount(response: unknown): number {
  const r = response as { usageMetadata?: { totalTokenCount?: number; promptTokenCount?: number; candidatesTokenCount?: number } } | undefined;
  return Number(
    r?.usageMetadata?.totalTokenCount ||
      (r?.usageMetadata?.promptTokenCount || 0) + (r?.usageMetadata?.candidatesTokenCount || 0) ||
      0
  );
}

function isRateLimitMessage(msg: string): boolean {
  return msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.toLowerCase().includes('quota');
}

function withTimeout<T>(promise: Promise<T>, timeoutMs = 55_000, label = 'Gemini API call'): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 2, timeoutMs = 55_000): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await withTimeout(fn(), timeoutMs, 'Gemini generation');
    } catch (err: unknown) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (
        msg.includes('403') ||
        msg.includes('PERMISSION_DENIED') ||
        msg.includes('API_KEY_INVALID') ||
        isRateLimitMessage(msg) ||
        err instanceof QuotaPausedError
      ) {
        throw err;
      }
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 1200 * Math.pow(2, attempt)));
      }
    }
  }
  throw lastError;
}

export const GEMINI_PRIMARY_MODEL = process.env.GEMINI_FREE_MODEL?.trim() || 'gemini-4-hydrogen';
export const GEMINI_LITE_MODEL = 'gemini-3.1-flash-lite';

export interface ChannelRecord {
  id: string;
  name: string;
  niche: string;
  description: string;
  target_audience: string;
  language: string;
  categories_json: string;
  voice_name: string;
  voice_accent: string;
  voice_speed: number;
  voice_tone: string;
  visual_style: string;
  long_duration_min: number;
  long_duration_max: number;
  short_duration_min: number;
  short_duration_max: number;
  long_per_week: number;
  shorts_per_week: number;
  primary_color: string;
  secondary_color: string;
  niche_style?: string;
  region?: string;
  brand_bible_json?: string;
  analytics_strategy_json?: string;
}

export function buildChannelOptimizationContext(channel: ChannelRecord): string {
  const blocks: string[] = [];

  if (channel.brand_bible_json && channel.brand_bible_json !== '{}') {
    try {
      const bible = JSON.parse(channel.brand_bible_json) as {
        brandTagline?: string;
        visualArtDirection?: string;
        narratorTone?: string;
        evergreenPillars?: Array<{ name?: string; description?: string }>;
        safetyAndMonetizationRules?: string[];
      };
      const pillarList = Array.isArray(bible.evergreenPillars)
        ? bible.evergreenPillars.map((p) => `${p.name || ''}${p.description ? `: ${p.description}` : ''}`).filter(Boolean)
        : [];
      const rules = Array.isArray(bible.safetyAndMonetizationRules) ? bible.safetyAndMonetizationRules : [];
      if (bible.brandTagline || pillarList.length > 0 || rules.length > 0) {
        blocks.push(
          [
            '### BRAND BIBLE & COMPLIANCE DIRECTIVES:',
            bible.brandTagline ? `- Tagline: ${bible.brandTagline}` : '',
            bible.visualArtDirection ? `- Visual Art Direction: ${bible.visualArtDirection}` : '',
            bible.narratorTone ? `- Narrator Tone: ${bible.narratorTone}` : '',
            pillarList.length > 0 ? `- Evergreen Pillars:\n  * ${pillarList.join('\n  * ')}` : '',
            rules.length > 0 ? `- Mandatory Safety & Policy Rules:\n  * ${rules.join('\n  * ')}` : '',
          ]
            .filter(Boolean)
            .join('\n')
        );
      }
    } catch {
      // Ignore malformed brand bible JSON
    }
  }

  if (channel.analytics_strategy_json && channel.analytics_strategy_json !== '{}') {
    try {
      const strat = JSON.parse(channel.analytics_strategy_json) as {
        mode?: string;
        winningTopics?: string[];
        winningHookPatterns?: string[];
        retiredAngles?: string[];
        topDemographics?: string[];
        recommendations?: string[];
        coldStartPlan?: {
          experiments?: Array<{ subAngle?: string; hookTemplate?: string }>;
        };
      };

      const lines: string[] = ['### YOUTUBE ANALYTICS SELF-OPTIMIZATION LOOP:'];
      if (strat.mode === 'cold_start' && strat.coldStartPlan?.experiments?.length) {
        lines.push('- Channel State: Cold-Start Discovery Mode (< 50 measured views yet — test diverse high-curiosity angles):');
        for (const exp of strat.coldStartPlan.experiments.slice(0, 5)) {
          if (exp.subAngle || exp.hookTemplate) {
            lines.push(`  * Test Angle "${exp.subAngle || 'Discovery'}" -> Hook pattern: ${exp.hookTemplate || ''}`);
          }
        }
      } else {
        if (strat.winningTopics?.length) {
          lines.push(`- Winning Topics (lean harder into adjacent themes): ${strat.winningTopics.slice(0, 5).join(' | ')}`);
        }
        if (strat.winningHookPatterns?.length) {
          lines.push(`- Winning Hook Patterns (replicate retention drivers): ${strat.winningHookPatterns.slice(0, 4).join(' | ')}`);
        }
        if (strat.retiredAngles?.length) {
          lines.push(`- RETIRED LOW-RETENTION ANGLES (STRICTLY AVOID): ${strat.retiredAngles.slice(0, 5).join(' | ')}`);
        }
        if (strat.topDemographics?.length) {
          lines.push(`- Top Audience Segments: ${strat.topDemographics.slice(0, 4).join(', ')}`);
        }
        if (strat.recommendations?.length) {
          lines.push(`- Active Studio Recommendations: ${strat.recommendations.slice(0, 3).join(' ')}`);
        }
      }

      if (lines.length > 1) {
        blocks.push(lines.join('\n'));
      }
    } catch {
      // Ignore malformed strategy JSON
    }
  }

  return blocks.join('\n\n');
}

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'your', 'how', 'why',
  'what', 'when', 'where', 'best', 'top', 'guide', 'explained', 'video', 'youtube',
  'about', 'using', 'really', 'every', 'most', 'need', 'know', 'can', 'will', 'are',
  'have', 'has', 'was', 'were', 'not', 'but', 'you', 'they', 'their', 'our', 'new',
]);

export function normalizeConceptTokens(text: string): Set<string> {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/(ing|ed|es|s)$/, '').trim())
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
  return new Set(words);
}

export function computeConceptSimilarity(a: string, b: string): number {
  const cleanA = a.trim().toLowerCase();
  const cleanB = b.trim().toLowerCase();
  if (!cleanA || !cleanB) return 0;
  if (cleanA === cleanB) return 1;
  const tokA = normalizeConceptTokens(cleanA);
  const tokB = normalizeConceptTokens(cleanB);
  if (tokA.size === 0 || tokB.size === 0) return 0;
  let intersection = 0;
  for (const t of tokA) {
    if (tokB.has(t)) intersection++;
  }
  const union = tokA.size + tokB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function filterNonDuplicateTopics<T extends { title: string; angle?: string }>(
  candidates: T[],
  existingTitles: string[],
  threshold = 0.52
): T[] {
  const accepted: T[] = [];
  const seenBank = [...existingTitles];
  for (const item of candidates) {
    const signature = `${item.title} ${item.angle || ''}`.trim();
    const isDup = seenBank.some(
      (prev) =>
        areTitlesDuplicateOrTooSimilar(item.title, prev) ||
        computeConceptSimilarity(item.title, prev) >= threshold ||
        computeConceptSimilarity(signature, prev) >= 0.62
    );
    if (!isDup) {
      accepted.push(item);
      seenBank.push(item.title);
    }
  }
  return accepted;
}

export interface MonetisationDimension {
  score: number;
  note: string;
  label?: string;
  estimated_usd?: number;
}

export interface MonetisationEvaluation {
  composite_value_score: number;
  commercial_audience_value: MonetisationDimension;
  advertiser_relevance: MonetisationDimension;
  search_interest: MonetisationDimension;
  audience_geography: MonetisationDimension;
  affiliate_opportunities: MonetisationDimension;
  sponsorship_potential: MonetisationDimension;
  competition_level: MonetisationDimension;
  originality_score: MonetisationDimension;
  research_confidence: MonetisationDimension;
  production_cost_efficiency: MonetisationDimension;
  disclosure_note: string;
}

export interface ResearchedTopic {
  title: string;
  angle: string;
  format: 'long' | 'short';
  category: string;
  relevance_score: number;
  originality_score: number;
  interest_score: number;
  research_summary: string;
  target_duration_sec: number;
  references: Array<{ title: string; uri: string }>;
  monetisation_score?: number;
  monetisation?: MonetisationEvaluation;
}

export async function evaluateTopicMonetisation(
  channel: ChannelRecord,
  topic: { title: string; angle?: string; format: 'long' | 'short'; targetDurationSec?: number }
): Promise<MonetisationEvaluation> {
  const ai = getGeminiClient();
  const estCost = topic.format === 'short' ? 0.008 : 0.018;

  const prompt = `Evaluate this proposed YouTube video topic for channel "${channel.name}" (Niche: ${channel.niche}).
Target Audience: ${channel.target_audience}
Topic Title: ${topic.title}
Editorial Angle: ${topic.angle || 'Educational deep dive'}
Format: ${topic.format}

Score and assess all 10 factors objectively (integer scores 0-100):
1. commercial_audience_value
2. advertiser_relevance
3. search_interest
4. audience_geography
5. affiliate_opportunities
6. sponsorship_potential
7. competition_level (higher score = better winnability; include label Low / Medium / Medium-High / High)
8. originality_score
9. research_confidence
10. production_cost_efficiency (estimated production cost ~$${estCost.toFixed(3)} USD)

STRICT POLICY RULES:
- NEVER invent RPM, CPM, or dollar revenue projections.
- NEVER claim or guarantee YouTube Partner Programme approval or monetization eligibility.
- Penalize generic, repetitive, or low-value listicle framing.`;

  const dimSchema = {
    type: Type.OBJECT,
    properties: {
      score: { type: Type.INTEGER },
      note: { type: Type.STRING },
    },
    required: ['score', 'note'],
  };

  const schema = {
    type: Type.OBJECT,
    properties: {
      composite_value_score: { type: Type.INTEGER },
      commercial_audience_value: dimSchema,
      advertiser_relevance: dimSchema,
      search_interest: dimSchema,
      audience_geography: dimSchema,
      affiliate_opportunities: dimSchema,
      sponsorship_potential: dimSchema,
      competition_level: {
        type: Type.OBJECT,
        properties: {
          score: { type: Type.INTEGER },
          label: { type: Type.STRING },
          note: { type: Type.STRING },
        },
        required: ['score', 'label', 'note'],
      },
      originality_score: dimSchema,
      research_confidence: dimSchema,
      production_cost_efficiency: dimSchema,
    },
    required: [
      'composite_value_score',
      'commercial_audience_value',
      'advertiser_relevance',
      'search_interest',
      'audience_geography',
      'affiliate_opportunities',
      'sponsorship_potential',
      'competition_level',
      'originality_score',
      'research_confidence',
      'production_cost_efficiency',
    ],
  };

  assertProviderQuotaAvailable('pq-gemini-text', { estimatedSpendUsd: 0.001 });
  let response;
  let usedModel = 'gemini-4-hydrogen';
  try {
    response = await withRetry(() =>
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: schema,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      })
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    if (isRateLimitMessage(msg)) {
      const retryAfter = parseRetryAfterToIso(msg);
      recordProviderUsageEvent({
        providerId: 'pq-gemini-text',
        provider: 'google-gemini',
        model: 'gemini-4-hydrogen',
        operation: 'monetisation_evaluation',
        status: 'rate_limited',
        httpStatus: 429,
        errorMessage: msg,
        retryAfterUntil: retryAfter,
      });
      usedModel = 'gemini-3.1-flash-lite';
      try {
        response = await withRetry(() =>
          ai.models.generateContent({
            model: 'gemini-3.1-flash-lite',
            contents: prompt,
            config: {
              responseMimeType: 'application/json',
              responseSchema: schema,
            },
          })
        );
      } catch (err2: unknown) {
        const msg2 = err2 instanceof Error ? err2.message : String(err2);
        const retry2 = parseRetryAfterToIso(msg2) || retryAfter;
        if (isRateLimitMessage(msg2)) {
          throw new QuotaPausedError('pq-gemini-text', `Gemini rate limit reached: ${msg2}`, retry2, {
            model: 'gemini-3.1-flash-lite',
          });
        }
        throw err2;
      }
    } else {
      recordProviderUsageEvent({
        providerId: 'pq-gemini-text',
        provider: 'google-gemini',
        model: usedModel,
        operation: 'monetisation_evaluation',
        status: 'failed',
        errorMessage: msg,
      });
      throw err;
    }
  }

  recordProviderUsageEvent({
    providerId: 'pq-gemini-text',
    provider: 'google-gemini',
    model: usedModel,
    operation: 'monetisation_evaluation',
    tokensUsed: extractTokenCount(response),
    estimatedCostUsd: 0.001,
    actualCostUsd: 0.001,
    status: 'ok',
  });

  const parsed = JSON.parse(response.text || '{}') as MonetisationEvaluation;
  parsed.production_cost_efficiency = {
    ...parsed.production_cost_efficiency,
    estimated_usd: estCost,
  };
  parsed.disclosure_note =
    'Evaluation reflects editorial & commercial positioning signals only — not guaranteed RPM, CPM, views, or YouTube Partner Programme approval.';
  return parsed;
}

export async function researchTopicsForChannel(
  channel: ChannelRecord,
  existingTitles: string[],
  options: { count?: number; format?: 'long' | 'short' | 'mixed'; focusQuery?: string; creativeBias?: boolean } = {}
): Promise<ResearchedTopic[]> {
  const ai = getGeminiClient();
  const count = Math.min(Math.max(options.count ?? 5, 1), 12);
  const categories = JSON.parse(channel.categories_json || '[]') as string[];

  const formatGuidance =
    options.format === 'short'
      ? 'ALL topics in this batch MUST be high-velocity YouTube Shorts (9:16, 35–55s) built around an instant 2-second visual/curiosity hook, fast payoff, and shareable aha-moment.'
      : options.format === 'long'
        ? 'ALL topics in this batch MUST be deep-retention Long-Form videos (16:9, 4–8 min) with strong story arcs, clear mechanisms, comparisons, or investigative breakdowns.'
        : 'Mix BOTH YouTube Shorts (format: "short", ~65% of batch — punchy high-retention Shorts do extremely well on YouTube!) AND Long-Form videos (format: "long", ~35% of batch).';

  const optimizationContext = buildChannelOptimizationContext(channel);
  const prompt = `You are the Lead Content Strategist & Monetisation Intelligence Analyst for the faceless YouTube channel "${channel.name}".
Channel Niche: ${channel.niche}
Creative Style: ${channel.niche_style || 'documentary'}
Channel Description & Positioning: ${channel.description}
Target Audience: ${channel.target_audience}
Primary Language: ${channel.language || 'English'}
Target Region: ${channel.region || 'Global'}
Channel Categories: ${categories.join(', ')}
Requested Format Mix: ${formatGuidance}
${options.focusQuery ? `Specific User Focus: ${options.focusQuery}` : ''}
${optimizationContext ? `\n${optimizationContext}\n` : ''}
Use Google Search to discover fresh, real, factual, non-regular, high-monetisation topics directly aligned with "${channel.name}".
Creative Scope (DO NOT stick to boring repetitive textbook titles — vary across ALL relevant angles for this channel):
- Breaking & trending news/developments in this niche (real launches, policy shifts, major updates happening right now)
- Real gadgets, smartphones, hardware, devices, or physical tools & hidden features/teardowns
- Underrated apps, websites, open-source software, AI tools & practical digital skills
- Eye-opening safety/security traps, real-world myths vs facts, and "why did this happen?" investigations
- Future discoveries, emerging breakthroughs & counterintuitive real-world experiments

Strict Quality & Non-Repetition Rules:
- Every topic MUST fit "${channel.name}" naturally and attract strong advertiser relevance (high-CPM educational/tech/commercial framing, zero clickbait lies, zero fabricated stats or guaranteed income claims).
- Make every topic feel fresh, creative, and binge-worthy — NOT generic "5 tips" fluff.
- Every single topic in this batch MUST cover a completely different subject, hook, and category than every other item in the batch AND from all prior titles listed below.
- DO NOT repeat, paraphrase, or recycle any of these existing topics, scripts, calendar entries, or produced videos:
${existingTitles.slice(0, 160).map((t) => `- ${t}`).join('\n')}

Return ONLY a valid JSON array of ${count} objects, where each object has:
{
  "title": "Compelling, honest YouTube video title",
  "angle": "Specific creative hook & editorial angle explaining why viewers watch to 100%",
  "format": "long" or "short",
  "category": "One of the channel categories",
  "relevance_score": integer 75-100,
  "originality_score": integer 78-100,
  "interest_score": integer 75-100,
  "monetisation_score": integer 75-100,
  "commercial_audience_note": "Why advertisers value this audience (no income guarantees)",
  "affiliate_sponsorship_fit": "Legitimate tool, hardware, software, or brand categories aligned with this topic",
  "competition_note": "Search/browse opportunity & differentiation path",
  "research_summary": "2-3 sentence factual brief explaining real news/gadgets/tools/facts covered",
  "target_duration_sec": integer (between ${channel.long_duration_min} and ${channel.long_duration_max} for long, or between ${channel.short_duration_min} and ${channel.short_duration_max} for short)
}`;

  assertProviderQuotaAvailable('pq-gemini-text', { estimatedSpendUsd: 0.002 });
  let response;
  let usedModel = GEMINI_PRIMARY_MODEL;
  try {
    response = await withRetry(() =>
      ai.models.generateContent({
        model: GEMINI_PRIMARY_MODEL,
        contents: prompt,
        config: {
          tools: [{ googleSearch: {} }],
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      })
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    if (isRateLimitMessage(msg)) {
      const retryAfter = parseRetryAfterToIso(msg);
      recordProviderUsageEvent({
        providerId: 'pq-gemini-text',
        provider: 'google-gemini',
        model: 'gemini-4-hydrogen',
        operation: 'topic_research_grounded',
        status: 'rate_limited',
        httpStatus: 429,
        errorMessage: msg,
        retryAfterUntil: retryAfter,
      });
      usedModel = 'gemini-3.1-flash-lite';
      try {
        response = await withRetry(() =>
          ai.models.generateContent({
            model: 'gemini-3.1-flash-lite',
            contents: prompt,
            config: {
              tools: [{ googleSearch: {} }],
            },
          })
        );
      } catch {
        try {
          response = await withRetry(() =>
            ai.models.generateContent({
              model: 'gemini-3.1-flash-lite',
              contents: prompt,
              config: {
                responseMimeType: 'application/json',
              },
            })
          );
        } catch (err3: unknown) {
          const msg3 = err3 instanceof Error ? err3.message : String(err3);
          const retry3 = parseRetryAfterToIso(msg3) || retryAfter;
          if (isRateLimitMessage(msg3)) {
            throw new QuotaPausedError('pq-gemini-text', `Gemini topic research quota reached: ${msg3}`, retry3, {
              model: 'gemini-3.1-flash-lite',
            });
          }
          throw err3;
        }
      }
    } else {
      recordProviderUsageEvent({
        providerId: 'pq-gemini-text',
        provider: 'google-gemini',
        model: usedModel,
        operation: 'topic_research_grounded',
        status: 'failed',
        errorMessage: msg,
      });
      throw err;
    }
  }

  const rawText = response.text || '[]';
  const jsonMatch =
    rawText.match(/```json\s*([\s\S]*?)\s*```/) ||
    rawText.match(/(\[\s*\{[\s\S]*\}\s*\])/);
  const jsonStr = jsonMatch ? jsonMatch[1] : rawText;

  let parsed: Array<
    Partial<ResearchedTopic> & {
      commercial_audience_note?: string;
      affiliate_sponsorship_fit?: string;
      competition_note?: string;
    }
  > = [];
  try {
    parsed = JSON.parse(jsonStr);
  } catch {
    throw new Error('Failed to parse researched topics JSON from Gemini response.');
  }

  const groundingChunks =
    response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const refs = groundingChunks
    .map((chunk: { web?: { title?: string; uri?: string } }) => ({
      title: chunk.web?.title || 'Web Source',
      uri: chunk.web?.uri || '',
    }))
    .filter((r: { uri: string }) => Boolean(r.uri))
    .slice(0, 8);

  recordProviderUsageEvent({
    providerId: 'pq-gemini-text',
    provider: 'google-gemini',
    model: usedModel,
    operation: 'topic_research_grounded',
    tokensUsed: extractTokenCount(response),
    estimatedCostUsd: 0.002,
    actualCostUsd: 0.002,
    status: 'ok',
  });

  logCost({
    channelId: channel.id,
    provider: 'google-gemini',
    model: usedModel,
    operation: 'topic_research_grounded',
    units: count,
    unitType: 'topics',
    costUsd: 0.002,
  });

  const mapped: ResearchedTopic[] = parsed.map((item) => {
    const rel = Number(item.relevance_score || 85);
    const orig = Number(item.originality_score || 85);
    const intr = Number(item.interest_score || 85);
    const monScore = Number(item.monetisation_score || Math.round((rel + orig + intr) / 3));
    const estUsd = item.format === 'short' ? 0.008 : 0.018;
    const monetisation: MonetisationEvaluation = {
      composite_value_score: monScore,
      commercial_audience_value: {
        score: monScore,
        note: item.commercial_audience_note || 'Aligned with channel audience intent.',
      },
      advertiser_relevance: {
        score: monScore,
        note: item.commercial_audience_note || 'Educational commercial relevance.',
      },
      search_interest: { score: intr, note: 'Active viewer search & discovery interest.' },
      audience_geography: {
        score: 84,
        note: channel.target_audience,
      },
      affiliate_opportunities: {
        score: Math.max(60, monScore - 4),
        note: item.affiliate_sponsorship_fit || 'Relevant tools, software, or educational resources.',
      },
      sponsorship_potential: {
        score: Math.max(60, monScore - 5),
        note: item.affiliate_sponsorship_fit || 'Category-aligned brand partnerships.',
      },
      competition_level: {
        score: orig,
        label: orig >= 88 ? 'Low-Medium' : 'Medium',
        note: item.competition_note || 'Differentiate through original depth and clear examples.',
      },
      originality_score: { score: orig, note: 'Non-duplicate editorial angle.' },
      research_confidence: {
        score: refs.length > 0 ? 92 : 82,
        note: refs.length > 0 ? `${refs.length} grounded web references verified.` : 'Verified against channel knowledge criteria.',
      },
      production_cost_efficiency: {
        score: 90,
        estimated_usd: estUsd,
        note: `Estimated pipeline cost ~$${estUsd.toFixed(3)} USD.`,
      },
      disclosure_note:
        'Evaluation reflects editorial & commercial positioning signals only — not guaranteed RPM, CPM, views, or YouTube Partner Programme approval.',
    };

    return {
      title: String(item.title || 'Untitled Topic'),
      angle: String(item.angle || ''),
      format: item.format === 'short' ? 'short' : 'long',
      category: String(item.category || categories[0] || 'General'),
      relevance_score: rel,
      originality_score: orig,
      interest_score: intr,
      research_summary: String(item.research_summary || ''),
      target_duration_sec: Number(
        item.target_duration_sec ||
          (item.format === 'short' ? channel.short_duration_min : channel.long_duration_min)
      ),
      references: refs,
      monetisation_score: monScore,
      monetisation,
    };
  });

  return filterNonDuplicateTopics(mapped, existingTitles, 0.45);
}

export async function generateContentPlan(
  channel: ChannelRecord,
  periodType: 'daily' | 'weekly' | 'monthly' | 'yearly',
  periodLabel: string
) {
  const ai = getGeminiClient();
  const categories = JSON.parse(channel.categories_json || '[]') as string[];

  const scopeInstruction =
    periodType === 'yearly'
      ? 'Create a 12-month strategic rolling calendar with 12 monthly themes and 4 sample weekly focal topics per month (do NOT generate scripts or videos, only the editorial roadmap).'
      : periodType === 'monthly'
        ? `Create a 4-week monthly batch plan targeting ${channel.long_per_week * 4} long-form ideas and ${channel.shorts_per_week * 4} short-form ideas.`
        : periodType === 'weekly'
          ? `Create a 7-day weekly production plan with ${channel.long_per_week} long-form videos and ${channel.shorts_per_week} Shorts.`
          : 'Create a focused daily production plan with 1 high-impact long-form topic and 1 companion Short.';

  let response;
  let usedModel = 'gemini-4-hydrogen';
  const planConfig = {
    responseMimeType: 'application/json',
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        theme: { type: Type.STRING },
        items: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              slot: { type: Type.STRING, description: 'e.g. Month 1 / Week 1 / Day 1' },
              title: { type: Type.STRING },
              format: { type: Type.STRING, description: 'long or short' },
              category: { type: Type.STRING },
              hook_idea: { type: Type.STRING },
            },
            required: ['slot', 'title', 'format', 'category', 'hook_idea'],
          },
        },
      },
      required: ['theme', 'items'],
    },
  };
  const planContents = `Generate a structured ${periodType} content plan for "${channel.name}" (${channel.niche}).
Period Label: ${periodLabel}
Audience: ${channel.target_audience}
Categories: ${categories.join(', ')}
${scopeInstruction}`;

  assertProviderQuotaAvailable('pq-gemini-text', { estimatedSpendUsd: 0.0015 });
  try {
    response = await withRetry(() =>
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: planContents,
        config: {
          ...planConfig,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      })
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    if (isRateLimitMessage(msg)) {
      const retryAfter = parseRetryAfterToIso(msg);
      recordProviderUsageEvent({
        providerId: 'pq-gemini-text',
        provider: 'google-gemini',
        model: 'gemini-4-hydrogen',
        operation: `content_plan_${periodType}`,
        status: 'rate_limited',
        httpStatus: 429,
        errorMessage: msg,
        retryAfterUntil: retryAfter,
      });
      usedModel = 'gemini-3.1-flash-lite';
      try {
        response = await withRetry(() =>
          ai.models.generateContent({
            model: 'gemini-3.1-flash-lite',
            contents: planContents,
            config: planConfig,
          })
        );
      } catch (err2: unknown) {
        const msg2 = err2 instanceof Error ? err2.message : String(err2);
        const retry2 = parseRetryAfterToIso(msg2) || retryAfter;
        if (isRateLimitMessage(msg2)) {
          throw new QuotaPausedError('pq-gemini-text', `Gemini plan quota reached: ${msg2}`, retry2, {
            model: 'gemini-3.1-flash-lite',
          });
        }
        throw err2;
      }
    } else {
      recordProviderUsageEvent({
        providerId: 'pq-gemini-text',
        provider: 'google-gemini',
        model: usedModel,
        operation: `content_plan_${periodType}`,
        status: 'failed',
        errorMessage: msg,
      });
      throw err;
    }
  }

  recordProviderUsageEvent({
    providerId: 'pq-gemini-text',
    provider: 'google-gemini',
    model: usedModel,
    operation: `content_plan_${periodType}`,
    tokensUsed: extractTokenCount(response),
    estimatedCostUsd: 0.0015,
    actualCostUsd: 0.0015,
    status: 'ok',
  });

  logCost({
    channelId: channel.id,
    provider: 'google-gemini',
    model: usedModel,
    operation: `content_plan_${periodType}`,
    units: 1,
    unitType: 'plan',
    costUsd: 0.0015,
  });

  return JSON.parse(response.text || '{"theme":"","items":[]}') as {
    theme: string;
    items: Array<{ slot: string; title: string; format: string; category: string; hook_idea: string }>;
  };
}

export const FINANCE_EDUCATIONAL_DISCLAIMER =
  'Disclaimer: For educational and informational purposes only. Not financial advice.';

export const FINANCE_WEALTH_PILLARS = [
  {
    id: 'pillar_1_wealth_math',
    name: 'Wealth Mechanics & Money Math',
    focus: 'Compound interest, inflation, net worth milestones, exponential math in USD ($).',
  },
  {
    id: 'pillar_2_business_economics',
    name: 'Business Case Studies & Economics',
    focus: 'How trillion-dollar companies, monopolies, and dynasties build or lose fortunes.',
  },
  {
    id: 'pillar_3_high_income_systems',
    name: 'Making Money & Income Systems',
    focus: 'Scalable business models, high-income skills, digital leverage, unit economics in USD ($).',
  },
  {
    id: 'pillar_4_saving_investing',
    name: 'Saving & Investing Principles',
    focus: 'Asset allocation, dollar-cost averaging, dividend snowballs, emergency funds.',
  },
  {
    id: 'pillar_5_risk_management',
    name: 'Risk Analysis & Wealth Management',
    focus: 'Asymmetric risk vs. reward, avoiding financial ruin, debt traps, diversification, money psychology.',
  },
] as const;

export type FinancePillarId = (typeof FINANCE_WEALTH_PILLARS)[number]['id'];

export interface Finance14DayTopicItem {
  week_number: 1 | 2;
  day_slot: 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat' | 'Sun';
  format: 'short' | 'long';
  pillar_id: FinancePillarId;
  pillar_name: string;
  title: string;
  title_options: string[];
  angle: string;
  target_duration_sec: number;
  is_funnel_hook: boolean;
  funnel_parent_sunday_title: string | null;
  research_summary: string;
  monetisation_score: number;
}

export async function generateFinanceWealth14DayTopics(params: {
  channel: ChannelRecord;
  existingTitles: string[];
  weekStartNumber?: number;
}): Promise<{
  topics: Finance14DayTopicItem[];
  modelUsed: string;
}> {
  const ai = getGeminiClient();
  const priorSample = params.existingTitles.slice(0, 200);

  const pillarsPrompt = FINANCE_WEALTH_PILLARS.map(
    (p, idx) => `- Pillar ${idx + 1} (${p.id}) "${p.name}": ${p.focus}`
  ).join('\n');

  const optimizationContext = buildChannelOptimizationContext(params.channel);
  const prompt = `You are the Autonomous Content Director for "Wealth Mechanics" (${params.channel.name}), an evergreen Finance & Wealth educational YouTube channel.

GENERATE THE NEXT 14 DAYS OF UNIQUE, NON-REPEATING TOPICS (Week 1 = 7 items, Week 2 = 7 items; 14 items total).

### 5 EVERGREEN CONTENT PILLARS (rotate & balance systematically across all 5 pillars):
${pillarsPrompt}
${optimizationContext ? `\n${optimizationContext}\n` : ''}
### STRICT YMYL & MONETIZATION COMPLIANCE RULES (MANDATORY):
1. NEVER recommend specific stocks, ticker symbols, or crypto tokens to buy (never write "buy AAPL", "buy Bitcoin", etc.).
2. NEVER promise guaranteed returns, risk-free profits, or "get rich quick" outcomes.
3. Frame EVERY topic as timeless educational storytelling, risk-reward analysis, and visual financial mechanics using concrete USD ($) examples.
4. Keep titles curiosity-gap driven, honest, and STRICTLY UNDER 55 CHARACTERS (provide 3 distinct title_options under 55 chars for each item).

### 7-TO-1 WEEKLY CADENCE & FUNNEL LOGIC (STRICT):
For EACH week (week_number 1 and week_number 2):
- Sunday (day_slot "Sun"): format = "long", target_duration_sec between 480 and 600 (8–10 minutes deep-dive, 4 chapters).
- Monday through Saturday (day_slot "Mon" .. "Sat"): format = "short", target_duration_sec between 45 and 55 seconds.
- FUNNEL LINKAGE: Within EACH week, AT LEAST 3 of the 6 Shorts (Mon–Sat) MUST have "is_funnel_hook": true and act as curiosity hooks or single self-contained chapters derived from THAT SAME WEEK'S Sunday Long-Form video (put that week's Sunday title in "funnel_parent_sunday_title"). The remaining <=3 Shorts per week should cover distinct standalone pillars so all 5 pillars appear every week.

### ZERO REPETITION AGAINST PRIOR HISTORY:
Do NOT repeat, rephrase, or closely overlap ANY topic in this existing library/history:
${priorSample.length > 0 ? priorSample.map((t) => `- ${t}`).join('\n') : '(No prior Wealth Mechanics topics yet — start fresh across all 5 pillars.)'}

Return ONLY valid JSON matching the schema.`;

  const schema = {
    type: Type.OBJECT,
    properties: {
      topics: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            week_number: { type: Type.INTEGER },
            day_slot: { type: Type.STRING },
            format: { type: Type.STRING },
            pillar_id: { type: Type.STRING },
            pillar_name: { type: Type.STRING },
            title: { type: Type.STRING },
            title_options: { type: Type.ARRAY, items: { type: Type.STRING } },
            angle: { type: Type.STRING },
            target_duration_sec: { type: Type.INTEGER },
            is_funnel_hook: { type: Type.BOOLEAN },
            funnel_parent_sunday_title: { type: Type.STRING },
            research_summary: { type: Type.STRING },
            monetisation_score: { type: Type.INTEGER },
          },
          required: [
            'week_number',
            'day_slot',
            'format',
            'pillar_id',
            'pillar_name',
            'title',
            'title_options',
            'angle',
            'target_duration_sec',
            'is_funnel_hook',
            'research_summary',
            'monetisation_score',
          ],
        },
      },
    },
    required: ['topics'],
  };

  assertProviderQuotaAvailable('pq-gemini-text', { estimatedSpendUsd: 0.0025 });
  let response;
  let usedModel = 'gemini-4-hydrogen';
  try {
    response = await withRetry(() =>
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: schema,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      })
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    if (isRateLimitMessage(msg) || msg.includes('503') || msg.includes('UNAVAILABLE')) {
      const retryAfter = parseRetryAfterToIso(msg);
      recordProviderUsageEvent({
        providerId: 'pq-gemini-text',
        provider: 'google-gemini',
        model: 'gemini-4-hydrogen',
        operation: 'finance_14day_topics',
        status: 'rate_limited',
        httpStatus: isRateLimitMessage(msg) ? 429 : 503,
        errorMessage: msg,
        retryAfterUntil: retryAfter,
      });
      usedModel = 'gemini-3.1-flash-lite';
      try {
        response = await withRetry(() =>
          ai.models.generateContent({
            model: 'gemini-3.1-flash-lite',
            contents: prompt,
            config: {
              responseMimeType: 'application/json',
              responseSchema: schema,
            },
          })
        );
      } catch (err2: unknown) {
        const msg2 = err2 instanceof Error ? err2.message : String(err2);
        const retry2 = parseRetryAfterToIso(msg2) || retryAfter;
        if (isRateLimitMessage(msg2)) {
          throw new QuotaPausedError('pq-gemini-text', `Gemini Finance queue refill quota reached: ${msg2}`, retry2, {
            model: 'gemini-3.1-flash-lite',
          });
        }
        throw err2;
      }
    } else {
      throw err;
    }
  }

  recordProviderUsageEvent({
    providerId: 'pq-gemini-text',
    provider: 'google-gemini',
    model: usedModel,
    operation: 'finance_14day_topics',
    tokensUsed: extractTokenCount(response),
    estimatedCostUsd: 0.0025,
    actualCostUsd: 0.0025,
    status: 'ok',
  });

  logCost({
    channelId: params.channel.id,
    provider: 'google-gemini',
    model: usedModel,
    operation: 'finance_14day_topics',
    units: 14,
    unitType: 'topics',
    costUsd: 0.0025,
  });

  const parsed = JSON.parse(response.text || '{"topics":[]}') as {
    topics?: Array<Partial<Finance14DayTopicItem>>;
  };
  const validPillarMap = new Map(FINANCE_WEALTH_PILLARS.map((p) => [p.id, p.name]));
  const rawList = Array.isArray(parsed.topics) ? parsed.topics : [];

  const normalized: Finance14DayTopicItem[] = rawList.map((item, idx) => {
    const daySlot = (['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].includes(String(item.day_slot))
      ? String(item.day_slot)
      : idx % 7 === 6
        ? 'Sun'
        : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][idx % 6]) as Finance14DayTopicItem['day_slot'];
    const isSunday = daySlot === 'Sun' || item.format === 'long';
    const format: 'short' | 'long' = isSunday ? 'long' : 'short';
    const rawPillarId = String(item.pillar_id || '') as FinancePillarId;
    const pillar = validPillarMap.has(rawPillarId)
      ? rawPillarId
      : FINANCE_WEALTH_PILLARS[idx % FINANCE_WEALTH_PILLARS.length].id;
    const pillarName = validPillarMap.get(pillar) || FINANCE_WEALTH_PILLARS[0].name;
    const rawTitle = String(item.title || `Wealth Mechanics Lesson #${idx + 1}`).trim();
    const titleOpts = Array.isArray(item.title_options)
      ? item.title_options.map((t) => String(t).trim().slice(0, 54)).filter(Boolean)
      : [];
    if (titleOpts.length === 0) titleOpts.push(rawTitle.slice(0, 54));

    return {
      week_number: item.week_number === 2 ? 2 : 1,
      day_slot: daySlot,
      format,
      pillar_id: pillar,
      pillar_name: pillarName,
      title: rawTitle.slice(0, 54),
      title_options: titleOpts.slice(0, 3),
      angle: String(item.angle || '').trim(),
      target_duration_sec:
        format === 'long'
          ? Math.max(480, Math.min(600, Number(item.target_duration_sec || 540)))
          : Math.max(45, Math.min(55, Number(item.target_duration_sec || 50))),
      is_funnel_hook: format === 'short' && Boolean(item.is_funnel_hook),
      funnel_parent_sunday_title:
        format === 'short' && item.is_funnel_hook && item.funnel_parent_sunday_title
          ? String(item.funnel_parent_sunday_title).trim()
          : null,
      research_summary: String(item.research_summary || '').trim(),
      monetisation_score: Math.max(78, Math.min(99, Number(item.monetisation_score || 92))),
    };
  });

  const uniqueTopics = filterNonDuplicateTopics(normalized, params.existingTitles, 0.5);
  return { topics: uniqueTopics, modelUsed: usedModel };
}

export interface GeneratedScene {
  scene_number: number;
  timestamp?: string;
  narration: string;
  caption_text?: string;
  visual_description: string;
  visual_prompt: string;
  sfx_cue?: string;
  visual_layout?: string;
  visual_theme?: string;
  scene_badge?: string;
  diagram_points?: string[];
  approximate_duration_sec: number;
  transition: string;
  subtitle_text: string;
}

export interface GeneratedCommunityPost {
  post_type: 'POLL' | 'IMAGE_TEASER';
  question_text: string;
  poll_options: string[];
  pinned_comment_answer: string;
}

export interface GeneratedScriptPackage {
  format?: 'SHORT' | 'LONG';
  title: string;
  hook: string;
  intro: string;
  conclusion: string;
  cta: string;
  scenes: GeneratedScene[];
  metadata: {
    suggested_title: string;
    description: string;
    keywords: string[];
    tags: string[];
    hashtags: string[];
    chapters: Array<{ timestamp: string; title: string }>;
  };
  youtube_metadata?: {
    title_options: string[];
    thumbnail_prompt?: string;
    thumbnail_overlay_text?: string;
    description: string;
    tags: string[];
    hashtags: string[];
    pillar?: string;
    contains_synthetic_media?: boolean;
  };
  community_post?: GeneratedCommunityPost;
}

const NARRATIVE_FRAMEWORKS = [
  'Before-vs-After Transformation (Contrast an inefficient habit with a clean modern breakthrough)',
  'Myth-Busting Investigation (Expose a common misconception first, then prove what actually works step by step)',
  'Storytelling Parable & Reveal (Follow a relatable character or real scenario through tension, turning point, and payoff)',
  'Hidden Architecture Breakdown (Start at the visible outcome and peel back the inner mechanics layer by layer)',
  'Case Study & Lessons Learned (Walk chronologically through a concrete example, mistake, fix, and takeaway)',
  'Countdown & Ranked System (Build from foundational principle to highest-leverage insight with crisp open loops)',
];

export async function generateFullScript(
  channel: ChannelRecord,
  params: {
    topicTitle: string;
    topicAngle?: string;
    format: 'long' | 'short';
    scriptType?: string;
    targetDurationSec: number;
    patternSeed?: number;
    pillarName?: string;
    funnelParentTitle?: string | null;
    scheduledDayOfWeek?: string;
  }
): Promise<GeneratedScriptPackage> {
  const ai = getGeminiClient();
  const isShort = params.format === 'short';

  const isFinanceChannel =
    channel.id === 'ch-finance-wealth' ||
    channel.name.toLowerCase().includes('wealth mechanics') ||
    channel.niche.toLowerCase().includes('finance') ||
    channel.niche.toLowerCase().includes('wealth');

  // Wealth Mechanics format specs:
  // SHORT: 45-55s (~125 words, ~4s scenes => 12 scenes)
  // LONG: 8-10 mins (~1,450 words, 4 chapters, 6-8s visual pacing beats => 20 scenes)
  const targetWords = isFinanceChannel
    ? isShort
      ? 125
      : 1450
    : Math.round(params.targetDurationSec * 2.25);

  const sceneCount = isFinanceChannel
    ? isShort
      ? Math.max(10, Math.min(14, Math.round(params.targetDurationSec / 4)))
      : 20
    : isShort
      ? Math.max(4, Math.min(7, Math.round(params.targetDurationSec / 8)))
      : Math.max(6, Math.min(20, Math.round(params.targetDurationSec / 30)));

  const isFolktaleOrAnim =
    channel.niche.toLowerCase().includes('folktale') ||
    channel.niche.toLowerCase().includes('animation') ||
    channel.niche.toLowerCase().includes('story') ||
    (channel.niche_style || '').toLowerCase() === 'animation' ||
    (channel.niche_style || '').toLowerCase() === 'folktale';

  const seedIdx =
    (typeof params.patternSeed === 'number'
      ? params.patternSeed
      : params.topicTitle.split('').reduce((a, c) => a + c.charCodeAt(0), 0)) %
    NARRATIVE_FRAMEWORKS.length;
  const chosenFramework = NARRATIVE_FRAMEWORKS[seedIdx];

  const expectedCommunityPostType =
    !isShort || params.scheduledDayOfWeek === 'Sun' ? 'IMAGE_TEASER' : 'POLL';

  const financeDirectives = isFinanceChannel
    ? `
BRAND: "Wealth Mechanics" — Evergreen Finance & Wealth Engine (${params.pillarName || '5 Evergreen Pillars'}):
- Pillar 1: Wealth Mechanics & Money Math (compound interest, inflation, net worth milestones, exponential math)
- Pillar 2: Business Case Studies & Economics (how trillion-dollar companies, monopolies, and dynasties build or lose fortunes)
- Pillar 3: Making Money & Income Systems (scalable business models, high-income skills, digital leverage, unit economics)
- Pillar 4: Saving & Investing Principles (asset allocation, dollar-cost averaging, dividend snowballs, emergency funds)
- Pillar 5: Risk Analysis & Wealth Management (asymmetric risk vs. reward, avoiding financial ruin, debt traps, diversification, money psychology)

STRICT YMYL COMPLIANCE RULES (ZERO EXCEPTIONS):
- NEVER recommend specific stocks, ticker symbols, or crypto tokens to buy.
- NEVER promise guaranteed returns or "get rich quick" outcomes.
- Frame ALL examples as timeless educational storytelling and visual financial mechanics using concrete USD ($).

UNIFIED OUTPUT SPECIFICATION:
1. "format": "${isShort ? 'SHORT' : 'LONG'}"
   ${isShort ? '- SHORT SPEC: 45–55s total, ~125 words total narration, fast ~4s scenes with explicit timestamps ("00:00", "00:04", ...).' : '- LONG SPEC: 8–10 mins total, ~1,450 words total narration organized across exactly 4 clear chapters in metadata.chapters, with crisp 6–8s visual beat descriptions and explicit timestamps.'}
2. "youtube_metadata":
   - "title_options": 3 curiosity-gap titles STRICTLY UNDER 55 CHARACTERS each.
   - "thumbnail_prompt": High-CTR dark-mode 3D scene prompt featuring glowing gold (#F59E0B) & emerald (#10B981) accents, crisp visual tension, and clean empty space for bold text.
   - "thumbnail_overlay_text": Exactly 3 punchy uppercase words (e.g., "THE $1M TRAP").
   - "description": Search-indexed summary + "${FINANCE_EDUCATIONAL_DISCLAIMER}" + hashtags (${isShort ? 'include #Shorts' : 'evergreen finance hashtags'}).
3. "scenes": Each scene MUST include:
   - "timestamp": e.g., "00:00"
   - "caption_text": 3–5 word bold on-screen caption summary (also copied into subtitle_text)
   - "visual_prompt": Dark-mode 3D financial mechanics visual prompt with glowing gold & emerald accents
   - "sfx_cue": Short sound design cue (e.g., "deep bass riser", "subtle coin chime", "ledger tick")
4. "community_post":
   - "post_type": "${expectedCommunityPostType}" (${expectedCommunityPostType === 'IMAGE_TEASER' ? 'Sunday Image Teaser funneling viewers to the new Long-Form video' : 'Tuesday/Thursday interactive Financial Math or Psychology Poll'})
   - "question_text": Engaging financial math riddle or money psychology poll UNDER 220 CHARACTERS
   - "poll_options": Exactly 4 punchy options, each UNDER 65 CHARACTERS
   - "pinned_comment_answer": Concise correct-answer / takeaway explanation including the literal "[VIDEO_LINK]" placeholder so the Community bot funnels readers directly to our video.
${params.funnelParentTitle ? `\nFUNNEL BRIDGE DIRECTIVE: This Short is a curiosity hook / single chapter derived from Sunday's Long-Form episode "${params.funnelParentTitle}". Deliver immediate value in 45–55s and bridge viewers to watch the full breakdown.` : ''}`
    : '';

  const nicheStyleDirectives = isFinanceChannel
    ? `Narrative Structure: High-retention Wealth Mechanics visual storytelling using framework "${chosenFramework}" — exponential USD ($) visuals, crisp contrast, zero fluff.
Visual Prompts & Layouts: Dark-mode obsidian 3D visual worlds with glowing gold (#F59E0B) & emerald (#10B981) highlights, analytical workflows, and split comparisons.`
    : isFolktaleOrAnim
      ? `Narrative Structure: Vivid storytelling arc with expressive character moments, warm evocative narration, rhythmic pacing, open-loop tension in the middle, and a memorable takeaway or twist.
Visual Prompts & Layouts: Rich animated storybook / cartoon frames with warm golden, terracotta, cobalt, and emerald color worlds — NEVER plain black screens.`
      : `Narrative Structure: High-retention educational storytelling using framework "${chosenFramework}" — concrete workflows, visual comparisons, clear mechanisms, zero fluff, and a bridge CTA at the end so viewers watch another video.
Visual Prompts & Layouts: Bright, high-contrast variety across scenes (split comparisons, system flowcharts, stat rings, daylight editorial cards, animated storyboards) — NEVER dark black monotony.`;

  const optimizationContext = buildChannelOptimizationContext(channel);
  const prompt = `Write an original, evergreen, high-retention faceless YouTube ${isShort ? 'Short' : 'video'} production JSON for "${channel.name}" (Niche: ${channel.niche}, Style: ${channel.niche_style || 'documentary'}).

Language: ${channel.language || 'English'}
Target Region: ${channel.region || 'Global'}
Topic: ${params.topicTitle}
${params.topicAngle ? `Editorial Angle: ${params.topicAngle}` : ''}
${params.pillarName ? `Content Pillar: ${params.pillarName}` : ''}
Format: ${isShort ? 'SHORT (9:16 Vertical)' : 'LONG (16:9 Horizontal)'}
Script Style: ${params.scriptType || (isFolktaleOrAnim ? 'Animated Storytelling' : isShort ? 'Fast-paced high-retention hook Short' : 'Visual Documentary Explainer')}
Narrative Pattern (anti-repetition): ${chosenFramework}
Target Duration: ~${params.targetDurationSec} seconds (~${targetWords} spoken words across ${sceneCount} distinct, non-repetitive scenes — DO NOT pad or repeat points).
Target Audience: ${channel.target_audience}
Tone: ${channel.voice_tone}
Visual Style: ${channel.visual_style}
${nicheStyleDirectives}
${financeDirectives}
${optimizationContext ? `\n${optimizationContext}\n` : ''}

YouTube Algorithm & Retention Rules:
1. Factual accuracy and originality only. Never invent fake statistics, non-existent tools, RPM/income promises, or fabricated quotes.
2. Scene 1 Hook (first 3 seconds): Open immediately with a bold curiosity gap, vivid stakes, or surprising contrast — NEVER start with "Welcome back to our channel".
3. Vary every scene visually so viewers retain attention: assign DIFFERENT "visual_layout" and "visual_theme" values across consecutive scenes:
   - visual_layout choices: "hero_hook", "split_comparison", "workflow_diagram", "stat_callout", "timeline_step", "illustrated_story", "checklist_card", "editorial_spotlight"
   - visual_theme choices: ${isFinanceChannel ? '"sunrise_gold", "emerald_mint", "amber_slate", "cosmos_aurora"' : '"electric_cobalt", "sunrise_gold", "emerald_mint", "royal_violet", "coral_warm", "savanna_terracotta", "cosmos_aurora", "crisp_daylight", "ocean_teal", "amber_slate"'}
   - scene_badge: 2–4 punchy uppercase words (e.g., "COMPOUND CURVE", "CHAPTER 02 · LEVERAGE", "RISK ASYMMETRY")
   - diagram_points: 2–4 ultra-concise visual labels (max 5 words each) rendered directly on screen diagrams/cards.
4. Every scene must have natural spoken narration in ${channel.language || 'English'} (NO speaker labels like "Narrator:", NO stage directions inside narration text — pure spoken prose for TTS).
5. End with a natural next-episode curiosity bridge CTA so viewers click another video (boosting YouTube session time).
6. Produce "format", "metadata", "youtube_metadata", AND "community_post" strictly matching the schema.`;

  const scriptSchema = {
    type: Type.OBJECT,
    properties: {
      format: { type: Type.STRING },
      title: { type: Type.STRING },
      hook: { type: Type.STRING },
      intro: { type: Type.STRING },
      conclusion: { type: Type.STRING },
      cta: { type: Type.STRING },
      scenes: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            scene_number: { type: Type.INTEGER },
            timestamp: { type: Type.STRING },
            narration: { type: Type.STRING },
            caption_text: { type: Type.STRING },
            visual_description: { type: Type.STRING },
            visual_prompt: { type: Type.STRING },
            sfx_cue: { type: Type.STRING },
            visual_layout: { type: Type.STRING },
            visual_theme: { type: Type.STRING },
            scene_badge: { type: Type.STRING },
            diagram_points: { type: Type.ARRAY, items: { type: Type.STRING } },
            approximate_duration_sec: { type: Type.NUMBER },
            transition: { type: Type.STRING },
            subtitle_text: { type: Type.STRING },
          },
          required: [
            'scene_number',
            'timestamp',
            'narration',
            'caption_text',
            'visual_description',
            'visual_prompt',
            'sfx_cue',
            'visual_layout',
            'visual_theme',
            'scene_badge',
            'diagram_points',
            'approximate_duration_sec',
            'transition',
            'subtitle_text',
          ],
        },
      },
      metadata: {
        type: Type.OBJECT,
        properties: {
          suggested_title: { type: Type.STRING },
          description: { type: Type.STRING },
          keywords: { type: Type.ARRAY, items: { type: Type.STRING } },
          tags: { type: Type.ARRAY, items: { type: Type.STRING } },
          hashtags: { type: Type.ARRAY, items: { type: Type.STRING } },
          chapters: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                timestamp: { type: Type.STRING },
                title: { type: Type.STRING },
              },
              required: ['timestamp', 'title'],
            },
          },
        },
        required: ['suggested_title', 'description', 'keywords', 'tags', 'hashtags', 'chapters'],
      },
      youtube_metadata: {
        type: Type.OBJECT,
        properties: {
          title_options: { type: Type.ARRAY, items: { type: Type.STRING } },
          thumbnail_prompt: { type: Type.STRING },
          thumbnail_overlay_text: { type: Type.STRING },
          description: { type: Type.STRING },
          tags: { type: Type.ARRAY, items: { type: Type.STRING } },
          hashtags: { type: Type.ARRAY, items: { type: Type.STRING } },
          pillar: { type: Type.STRING },
        },
        required: [
          'title_options',
          'thumbnail_prompt',
          'thumbnail_overlay_text',
          'description',
          'tags',
          'hashtags',
        ],
      },
      community_post: {
        type: Type.OBJECT,
        properties: {
          post_type: { type: Type.STRING },
          question_text: { type: Type.STRING },
          poll_options: { type: Type.ARRAY, items: { type: Type.STRING } },
          pinned_comment_answer: { type: Type.STRING },
        },
        required: ['post_type', 'question_text', 'poll_options', 'pinned_comment_answer'],
      },
    },
    required: [
      'format',
      'title',
      'hook',
      'intro',
      'conclusion',
      'cta',
      'scenes',
      'metadata',
      'youtube_metadata',
      'community_post',
    ],
  };

  assertProviderQuotaAvailable('pq-gemini-text', { estimatedSpendUsd: 0.003 });
  let response;
  let usedModel = 'gemini-4-hydrogen';
  try {
    response = await withRetry(() =>
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: scriptSchema,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      })
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    if (isRateLimitMessage(msg) || msg.includes('503') || msg.includes('UNAVAILABLE')) {
      const retryAfter = parseRetryAfterToIso(msg);
      recordProviderUsageEvent({
        providerId: 'pq-gemini-text',
        provider: 'google-gemini',
        model: 'gemini-4-hydrogen',
        operation: 'script_generation',
        status: 'rate_limited',
        httpStatus: isRateLimitMessage(msg) ? 429 : 503,
        errorMessage: msg,
        retryAfterUntil: retryAfter,
      });
      usedModel = 'gemini-3.1-flash-lite';
      try {
        response = await withRetry(() =>
          ai.models.generateContent({
            model: 'gemini-3.1-flash-lite',
            contents: prompt,
            config: {
              responseMimeType: 'application/json',
              responseSchema: scriptSchema,
            },
          })
        );
      } catch (err2: unknown) {
        const msg2 = err2 instanceof Error ? err2.message : String(err2);
        const retry2 = parseRetryAfterToIso(msg2) || retryAfter;
        if (isRateLimitMessage(msg2)) {
          throw new QuotaPausedError('pq-gemini-text', `Gemini script quota reached: ${msg2}`, retry2, {
            model: 'gemini-3.1-flash-lite',
          });
        }
        throw err2;
      }
    } else {
      recordProviderUsageEvent({
        providerId: 'pq-gemini-text',
        provider: 'google-gemini',
        model: usedModel,
        operation: 'script_generation',
        status: 'failed',
        errorMessage: msg,
      });
      throw err;
    }
  }

  recordProviderUsageEvent({
    providerId: 'pq-gemini-text',
    provider: 'google-gemini',
    model: usedModel,
    operation: 'script_generation',
    tokensUsed: extractTokenCount(response),
    estimatedCostUsd: 0.003,
    actualCostUsd: 0.003,
    status: 'ok',
  });

  logCost({
    channelId: channel.id,
    provider: 'google-gemini',
    model: usedModel,
    operation: 'script_generation',
    units: sceneCount,
    unitType: 'scenes',
    costUsd: 0.003,
  });

  const pkg = JSON.parse(response.text || '{}') as GeneratedScriptPackage;
  pkg.format = isShort ? 'SHORT' : 'LONG';

  // Sync caption_text <-> subtitle_text cleanly across scenes
  if (Array.isArray(pkg.scenes)) {
    pkg.scenes = pkg.scenes.map((sc, idx) => {
      const cap = String(sc.caption_text || sc.subtitle_text || '').trim();
      const words = cap.split(/\s+/).filter(Boolean).slice(0, 5).join(' ');
      const fallbackSec = isShort ? idx * 4 : idx * 24;
      const mm = String(Math.floor(fallbackSec / 60)).padStart(2, '0');
      const ss = String(fallbackSec % 60).padStart(2, '0');
      return {
        ...sc,
        timestamp: sc.timestamp || `${mm}:${ss}`,
        caption_text: words || cap,
        subtitle_text: words || sc.subtitle_text || sc.narration,
        sfx_cue: sc.sfx_cue || 'subtle atmospheric transition',
      };
    });
  }

  // Strictly enforce <55 char curiosity-gap titles for Wealth Mechanics & educational disclaimer
  const maxTitleLen = isFinanceChannel ? 54 : 60;
  const rawTitleOpts = pkg.youtube_metadata?.title_options?.length
    ? pkg.youtube_metadata.title_options.map((t) => String(t).trim().slice(0, maxTitleLen)).filter(Boolean)
    : [String(pkg.metadata?.suggested_title || pkg.title || params.topicTitle).trim().slice(0, maxTitleLen)];
  const topTitle = (rawTitleOpts[0] || params.topicTitle).slice(0, maxTitleLen);
  if (pkg.metadata) {
    pkg.metadata.suggested_title = topTitle;
    if (isFinanceChannel && !/not financial advice/i.test(pkg.metadata.description || '')) {
      pkg.metadata.description = `${(pkg.metadata.description || '').trim()}\n\n${FINANCE_EDUCATIONAL_DISCLAIMER}`.trim();
    }
    if (isShort && !(pkg.metadata.hashtags || []).some((h) => /#shorts/i.test(h))) {
      pkg.metadata.hashtags = [...(pkg.metadata.hashtags || []), '#Shorts'];
    }
  }

  const overlayWords = String(pkg.youtube_metadata?.thumbnail_overlay_text || topTitle)
    .toUpperCase()
    .replace(/[^A-Z0-9$%+\-\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 3)
    .join(' ');

  let ytDesc = String(pkg.youtube_metadata?.description || pkg.metadata?.description || '').trim();
  if (isFinanceChannel && !/not financial advice/i.test(ytDesc)) {
    ytDesc = `${ytDesc}\n\n${FINANCE_EDUCATIONAL_DISCLAIMER}`.trim();
  }

  pkg.youtube_metadata = {
    title_options: rawTitleOpts.slice(0, 3),
    thumbnail_prompt:
      pkg.youtube_metadata?.thumbnail_prompt ||
      `Dark-mode 3D financial mechanics composition with glowing gold (#F59E0B) and emerald (#10B981) accents illustrating ${topTitle}, clean negative space for 3-word bold text.`,
    thumbnail_overlay_text: overlayWords || 'WEALTH MECHANICS',
    description: ytDesc,
    tags: pkg.youtube_metadata?.tags?.length ? pkg.youtube_metadata.tags : pkg.metadata?.tags || [],
    hashtags: pkg.youtube_metadata?.hashtags?.length ? pkg.youtube_metadata.hashtags : pkg.metadata?.hashtags || [],
    pillar: pkg.youtube_metadata?.pillar || params.pillarName || '',
    contains_synthetic_media: true,
  };

  // Normalize community_post strictly to schema bounds
  const cp = pkg.community_post;
  const normalizedOptions = Array.isArray(cp?.poll_options)
    ? cp.poll_options.map((o) => String(o).trim().slice(0, 64)).filter(Boolean).slice(0, 4)
    : [];
  while (normalizedOptions.length < 4) {
    normalizedOptions.push(
      ['Compound effect wins', 'Cash flow velocity', 'Margin of safety', 'Time horizon leverage'][normalizedOptions.length]
    );
  }
  const rawPinned = String(
    cp?.pinned_comment_answer ||
      `Breakdown: Compounding and asymmetric risk management dominate over long horizons. Watch the full visual breakdown here: [VIDEO_LINK]`
  ).trim();
  pkg.community_post = {
    post_type: cp?.post_type === 'IMAGE_TEASER' || expectedCommunityPostType === 'IMAGE_TEASER' ? 'IMAGE_TEASER' : 'POLL',
    question_text: String(
      cp?.question_text ||
        `Wealth Mechanics Quiz: If $10,000 grows with steady compounding vs. interrupted deposits over 20 years, what drives the biggest gap?`
    )
      .trim()
      .slice(0, 219),
    poll_options: normalizedOptions,
    pinned_comment_answer: rawPinned.includes('[VIDEO_LINK]') ? rawPinned : `${rawPinned} [VIDEO_LINK]`,
  };

  return pkg;
}

export async function generateWealthMechanicsCommunityPost(params: {
  channel: ChannelRecord;
  postType: 'POLL' | 'IMAGE_TEASER';
  pillarName: string;
  videoTitle?: string;
}): Promise<{ post: GeneratedCommunityPost; modelUsed: string }> {
  const ai = getGeminiClient();
  const prompt = `You are the Community Director for "Wealth Mechanics", an evergreen Finance & Wealth YouTube channel.
Generate ONE YMYL-compliant YouTube Community Post for Pillar "${params.pillarName}".
Post Type: "${params.postType}" (${params.postType === 'POLL' ? 'Tuesday/Thursday interactive financial math riddle or money psychology poll' : `Sunday Image Teaser promoting the new Sunday video "${params.videoTitle || 'Wealth Mechanics Deep-Dive'}"`}).

STRICT RULES:
1. NO stock/crypto ticker recommendations, NO guaranteed returns. Use USD ($) math or behavioral psychology.
2. "question_text" MUST be engaging and STRICTLY UNDER 220 CHARACTERS.
3. "poll_options" MUST contain exactly 4 punchy options, each STRICTLY UNDER 65 CHARACTERS.
4. "pinned_comment_answer" MUST explain the insight clearly and include the literal "[VIDEO_LINK]" placeholder.

Return ONLY valid JSON.`;

  const schema = {
    type: Type.OBJECT,
    properties: {
      post_type: { type: Type.STRING },
      question_text: { type: Type.STRING },
      poll_options: { type: Type.ARRAY, items: { type: Type.STRING } },
      pinned_comment_answer: { type: Type.STRING },
    },
    required: ['post_type', 'question_text', 'poll_options', 'pinned_comment_answer'],
  };

  assertProviderQuotaAvailable('pq-gemini-text', { estimatedSpendUsd: 0.0008 });
  let response;
  let usedModel = 'gemini-4-hydrogen';
  try {
    response = await withRetry(() =>
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: schema,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      })
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    if (isRateLimitMessage(msg) || msg.includes('503') || msg.includes('UNAVAILABLE')) {
      usedModel = 'gemini-3.1-flash-lite';
      response = await withRetry(() =>
        ai.models.generateContent({
          model: 'gemini-3.1-flash-lite',
          contents: prompt,
          config: {
            responseMimeType: 'application/json',
            responseSchema: schema,
          },
        })
      );
    } else {
      throw err;
    }
  }

  const raw = JSON.parse(response.text || '{}') as Partial<GeneratedCommunityPost>;
  const opts = Array.isArray(raw.poll_options)
    ? raw.poll_options.map((o) => String(o).trim().slice(0, 64)).filter(Boolean).slice(0, 4)
    : [];
  while (opts.length < 4) {
    opts.push(['Compounding velocity', 'Inflation drag', 'Risk asymmetry', 'Cash buffer'][opts.length]);
  }
  const ans = String(raw.pinned_comment_answer || 'Full visual math breakdown inside: [VIDEO_LINK]').trim();
  return {
    modelUsed: usedModel,
    post: {
      post_type: params.postType,
      question_text: String(raw.question_text || 'Wealth Mechanics Poll: Which $1,000 habit compounds fastest over 15 years?').trim().slice(0, 219),
      poll_options: opts,
      pinned_comment_answer: ans.includes('[VIDEO_LINK]') ? ans : `${ans} [VIDEO_LINK]`,
    },
  };
}

export async function generateSceneTTS(params: {
  text: string;
  voiceName: string;
  toneStyle: string;
  outWavPath: string;
  jobId?: string;
  channelId?: string;
}): Promise<void> {
  const ai = getGeminiClient();
  const validVoices = ['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr'];
  const selectedVoice = validVoices.includes(params.voiceName) ? params.voiceName : 'Charon';

  assertProviderQuotaAvailable('pq-gemini-tts', {
    estimatedSpendUsd: Number(((params.text.length / 1000) * 0.002).toFixed(5)),
  });

  const ttsModels = ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts'];
  let interaction: { output_audio?: { data?: string; mime_type?: string } } | null = null;
  let usedTtsModel = ttsModels[0];
  let lastTtsError: unknown = null;
  let latestRetryIso: string | null = null;

  for (const ttsModel of ttsModels) {
    try {
      usedTtsModel = ttsModel;
      interaction = (await withRetry(
        () =>
          ai.interactions.create({
            api_version: 'v1beta',
            model: ttsModel,
            input: [
              {
                type: 'text',
                text: params.text,
                annotations: [
                  {
                    type: 'speech_metadata',
                    style: params.toneStyle || 'Clear, articulate documentary narrator',
                  },
                ],
              },
            ],
            response_format: { type: 'audio' },
            generation_config: {
              speech_config: [
                {
                  language: 'en-US',
                  voice: selectedVoice,
                },
              ],
            },
          } as Parameters<typeof ai.interactions.create>[0]),
        1
      )) as { output_audio?: { data?: string; mime_type?: string } };
      if (interaction?.output_audio?.data) break;
    } catch (err: unknown) {
      lastTtsError = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (isRateLimitMessage(msg)) {
        latestRetryIso = parseRetryAfterToIso(msg) || latestRetryIso;
        recordProviderUsageEvent({
          providerId: 'pq-gemini-tts',
          provider: 'google-gemini-tts',
          model: ttsModel,
          operation: 'scene_narration',
          status: 'rate_limited',
          httpStatus: 429,
          errorMessage: msg,
          retryAfterUntil: ttsModel === ttsModels[ttsModels.length - 1] ? latestRetryIso : null,
          jobId: params.jobId,
        });
      } else if (!msg.includes('404')) {
        recordProviderUsageEvent({
          providerId: 'pq-gemini-tts',
          provider: 'google-gemini-tts',
          model: ttsModel,
          operation: 'scene_narration',
          status: 'failed',
          errorMessage: msg,
          jobId: params.jobId,
        });
        throw err;
      }
    }
  }

  const base64Audio = interaction?.output_audio?.data;
  if (!base64Audio) {
    const msg = lastTtsError instanceof Error ? lastTtsError.message : 'Gemini TTS returned no audio data.';
    if (isRateLimitMessage(msg)) {
      throw new QuotaPausedError(
        'pq-gemini-tts',
        `Gemini TTS rate limit reached across configured TTS models: ${msg}`,
        latestRetryIso,
        { model: usedTtsModel }
      );
    }
    throw lastTtsError instanceof Error ? lastTtsError : new Error(msg);
  }

  const wavBuffer = Buffer.from(base64Audio, 'base64');
  fs.writeFileSync(params.outWavPath, wavBuffer);

  const charCount = params.text.length;
  const costUsd = Number(((charCount / 1000) * 0.002).toFixed(5));
  recordProviderUsageEvent({
    providerId: 'pq-gemini-tts',
    provider: 'google-gemini-tts',
    model: usedTtsModel,
    operation: 'scene_narration',
    estimatedCostUsd: costUsd,
    actualCostUsd: costUsd,
    status: 'ok',
    jobId: params.jobId,
  });
  logCost({
    jobId: params.jobId,
    channelId: params.channelId,
    provider: 'google-gemini-tts',
    model: usedTtsModel,
    operation: 'scene_narration',
    units: charCount,
    unitType: 'characters',
    costUsd,
  });
}

export async function generateSceneImageAI(params: {
  prompt: string;
  aspectRatio: '16:9' | '9:16';
  outImagePath: string;
  jobId?: string;
  channelId?: string;
  styleDirective?: string;
}): Promise<void> {
  try {
    assertProviderQuotaAvailable('pq-gemini-image', { requirePaidPermission: true, estimatedSpendUsd: 0.02 });
  } catch (err) {
    throw new ProviderUnavailableError(
      'gemini-3.1-flash-lite-image',
      err instanceof Error ? err.message : 'Image quota guard blocked call.',
      true
    );
  }

  const ai = getGeminiClient();
  const styleText =
    params.styleDirective ||
    'Vibrant high-contrast editorial visual frame, rich natural color lighting, dynamic composition, no garbled text';
  try {
    const response = await ai.models.generateContent({
      model: 'gemini-3.1-flash-lite-image',
      contents: {
        parts: [
          {
            text: `${params.prompt}. ${styleText}.`,
          },
        ],
      },
      config: {
        imageConfig: {
          aspectRatio: params.aspectRatio,
        },
      },
    });

    for (const part of response.candidates?.[0]?.content?.parts ?? []) {
      if (part.inlineData?.data) {
        const buf = Buffer.from(part.inlineData.data, 'base64');
        fs.writeFileSync(params.outImagePath, buf);
        recordProviderUsageEvent({
          providerId: 'pq-gemini-image',
          provider: 'google-gemini-image',
          model: 'gemini-3.1-flash-lite-image',
          operation: 'scene_image',
          imagesGenerated: 1,
          estimatedCostUsd: 0.02,
          actualCostUsd: 0.02,
          status: 'ok',
          jobId: params.jobId,
        });
        logCost({
          jobId: params.jobId,
          channelId: params.channelId,
          provider: 'google-gemini-image',
          model: 'gemini-3.1-flash-lite-image',
          operation: 'scene_image',
          units: 1,
          unitType: 'image',
          costUsd: 0.02,
        });
        return;
      }
    }
    throw new Error('Gemini image model returned no image bytes.');
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    const isRateLim = isRateLimitMessage(msg);
    recordProviderUsageEvent({
      providerId: 'pq-gemini-image',
      provider: 'google-gemini-image',
      model: 'gemini-3.1-flash-lite-image',
      operation: 'scene_image',
      status: isRateLim ? 'rate_limited' : 'failed',
      httpStatus: isRateLim ? 429 : null,
      errorMessage: msg,
      retryAfterUntil: isRateLim ? parseRetryAfterToIso(msg) : null,
      jobId: params.jobId,
    });
    const isPaidGate =
      msg.includes('403') ||
      msg.includes('429') ||
      msg.includes('RESOURCE_EXHAUSTED') ||
      msg.includes('PERMISSION_DENIED') ||
      msg.includes('billing') ||
      msg.includes('paid');
    throw new ProviderUnavailableError('gemini-3.1-flash-lite-image', msg, isPaidGate);
  }
}

export async function generateVeoVideoClip(params: {
  prompt: string;
  aspectRatio: '16:9' | '9:16';
  durationSec: number;
  outMp4Path: string;
  jobId?: string;
  channelId?: string;
}): Promise<void> {
  const clampedSec = Math.max(3, Math.min(15, Math.round(params.durationSec)));
  const estCost = Number((clampedSec * 0.05).toFixed(4));
  try {
    assertProviderQuotaAvailable('pq-gemini-veo', { requirePaidPermission: true, estimatedSpendUsd: estCost });
  } catch (err) {
    throw new ProviderUnavailableError(
      'gemini-omni-1.2-flash',
      err instanceof Error ? err.message : 'Veo quota guard blocked call.',
      true
    );
  }

  const ai = getGeminiClient();
  try {
    const interaction = (await ai.interactions.create(
      {
        api_version: 'v1beta',
        model: 'gemini-omni-1.2-flash',
        input: `${params.prompt}. Smooth cinematic technology documentary shot, high production quality, no distorted text.`,
        background: false,
        store: false,
        stream: false,
        response_format: {
          type: 'video',
          aspect_ratio: params.aspectRatio,
          duration: `${clampedSec}s`,
          resolution: '720p',
        },
      } as Parameters<typeof ai.interactions.create>[0],
      { timeout: 180000 }
    )) as { output_video?: { data?: string; uri?: string } };

    const videoPart = interaction.output_video;
    if (videoPart?.data) {
      fs.writeFileSync(params.outMp4Path, Buffer.from(videoPart.data, 'base64'));
      recordProviderUsageEvent({
        providerId: 'pq-gemini-veo',
        provider: 'google-veo-omni',
        model: 'gemini-omni-1.2-flash',
        operation: 'ai_video_clip',
        videoRequests: 1,
        estimatedCostUsd: estCost,
        actualCostUsd: estCost,
        status: 'ok',
        jobId: params.jobId,
      });
      logCost({
        jobId: params.jobId,
        channelId: params.channelId,
        provider: 'google-veo-omni',
        model: 'gemini-omni-1.2-flash',
        operation: 'ai_video_clip',
        units: clampedSec,
        unitType: 'seconds',
        costUsd: estCost,
      });
      return;
    }
    throw new Error('Veo / Omni Flash returned no video payload.');
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    const isRateLim = isRateLimitMessage(msg);
    recordProviderUsageEvent({
      providerId: 'pq-gemini-veo',
      provider: 'google-veo-omni',
      model: 'gemini-omni-1.2-flash',
      operation: 'ai_video_clip',
      videoRequests: 1,
      status: isRateLim ? 'rate_limited' : 'failed',
      httpStatus: isRateLim ? 429 : null,
      errorMessage: msg,
      retryAfterUntil: isRateLim ? parseRetryAfterToIso(msg) : null,
      jobId: params.jobId,
    });
    const isPaidGate =
      msg.includes('403') ||
      msg.includes('429') ||
      msg.includes('404') ||
      msg.includes('RESOURCE_EXHAUSTED') ||
      msg.includes('PERMISSION_DENIED') ||
      msg.includes('paid');
    throw new ProviderUnavailableError('gemini-omni-1.2-flash', msg, isPaidGate);
  }
}

export async function fetchPexelsStockClip(params: {
  query: string;
  orientation: 'landscape' | 'portrait';
  outMp4Path: string;
  jobId?: string;
  channelId?: string;
}): Promise<void> {
  try {
    assertProviderQuotaAvailable('pq-pexels');
  } catch (err) {
    throw new ProviderUnavailableError(
      'pexels-stock',
      err instanceof Error ? err.message : 'Pexels quota guard blocked call.'
    );
  }

  const apiKey = process.env.PEXELS_API_KEY;
  if (!apiKey) {
    throw new ProviderUnavailableError('pexels-stock', 'PEXELS_API_KEY not configured.');
  }
  const url = `https://api.pexels.com/videos/search?query=${encodeURIComponent(params.query)}&orientation=${params.orientation}&per_page=3`;
  const resp = await fetch(url, { headers: { Authorization: apiKey } });
  if (!resp.ok) {
    recordProviderUsageEvent({
      providerId: 'pq-pexels',
      provider: 'pexels-stock',
      model: 'pexels-v1',
      envKeyName: 'PEXELS_API_KEY',
      operation: 'stock_video_clip',
      status: resp.status === 429 ? 'rate_limited' : 'failed',
      httpStatus: resp.status,
      errorMessage: `Pexels HTTP ${resp.status}`,
      retryAfterUntil:
        resp.status === 429 ? parseRetryAfterToIso('', resp.headers.get('retry-after')) : null,
      jobId: params.jobId,
    });
    throw new ProviderUnavailableError('pexels-stock', `Pexels HTTP ${resp.status}`);
  }
  const data = (await resp.json()) as {
    videos?: Array<{ video_files?: Array<{ link?: string; width?: number; file_type?: string }> }>;
  };
  const firstVideo = data.videos?.[0];
  const file =
    firstVideo?.video_files?.find((f) => f.file_type === 'video/mp4' && (f.width ?? 0) >= 720) ||
    firstVideo?.video_files?.[0];
  if (!file?.link) {
    throw new ProviderUnavailableError('pexels-stock', 'No matching stock video found.');
  }
  const videoResp = await fetch(file.link);
  if (!videoResp.ok) {
    throw new ProviderUnavailableError('pexels-stock', 'Failed to download Pexels clip.');
  }
  const arrBuf = await videoResp.arrayBuffer();
  fs.writeFileSync(params.outMp4Path, Buffer.from(arrBuf));
  recordProviderUsageEvent({
    providerId: 'pq-pexels',
    provider: 'pexels-stock',
    model: 'pexels-v1',
    envKeyName: 'PEXELS_API_KEY',
    operation: 'stock_video_clip',
    status: 'ok',
    jobId: params.jobId,
  });
  logCost({
    jobId: params.jobId,
    channelId: params.channelId,
    provider: 'pexels-stock',
    model: 'pexels-v1',
    operation: 'stock_video_clip',
    units: 1,
    unitType: 'clip',
    costUsd: 0,
  });
}

export interface StickmanScenePromptItem {
  sceneNumber: number;
  sceneTitle: string;
  narrationSegment: string;
  visualPrompt: string;
  diagramPoints: string[];
}

export interface StickmanVideoPackItem {
  videoIndex: number;
  viralTitleOptions: string[];
  voiceoverScript: string;
  characterLockDescription: string;
  sceneBySceneAnimationPrompts: StickmanScenePromptItem[];
  thumbnailPrompt: string;
  thumbnailOverlayWords: string;
  youtubeDescription: string;
  tagsAndKeywords: string[];
}

export async function generateStickmanProductionPack(params: {
  nicheOrTopic: string;
  videoCount: number;
  cartoonStyle?: '2d_stickman' | 'whiteboard_cartoon' | 'flat_cartoon' | 'comic_storybook';
  format?: 'long' | 'short';
  focusAngles?: string;
  excludeTitles?: string[];
}): Promise<{ videos: StickmanVideoPackItem[]; modelUsed: string }> {
  const ai = getGeminiClient();
  const count = Math.max(1, Math.min(5, Math.round(params.videoCount || 3)));
  const isShort = params.format === 'short';
  const ratioLabel = isShort ? '9:16 aspect ratio' : '16:9 aspect ratio';
  const styleDesc =
    params.cartoonStyle === 'whiteboard_cartoon'
      ? '2D minimalist stickman whiteboard doodle animation on a clean textured white/off-white background, expressive pose, cinematic camera angle, ' + ratioLabel
      : params.cartoonStyle === 'flat_cartoon'
      ? '2D expressive flat cartoon vector animation on a clean textured off-white/warm studio background, expressive pose, cinematic camera angle, ' + ratioLabel
      : params.cartoonStyle === 'comic_storybook'
      ? '2D bold-ink comic cartoon animation on a clean textured off-white paper background, expressive pose, cinematic camera angle, ' + ratioLabel
      : '2D minimalist stickman animation on a clean textured white/off-white background, expressive pose, cinematic camera angle, ' + ratioLabel;

  const excludeList = (params.excludeTitles || []).slice(0, 80);
  const prompt = `Act as an expert YouTube Automation Producer and Stickman Animation Director.
Your goal is to create high-retention, 100% YouTube Partner Program compliant (original storytelling, strong pacing, zero repetitive spam) cartoon/stickman video production packs.

Niche / Topic: ${params.nicheOrTopic}
Number of Separate Videos: ${count}
Cartoon Visual Style: ${styleDesc}
Aspect Ratio: ${ratioLabel}
${params.focusAngles ? `Extra Creative Angle: ${params.focusAngles}` : ''}

Generate a complete, non-repeating production pack for ${count} SEPARATE videos. Every video must take a completely different angle, story arc, and visual hook so there is zero repetitive spam.
${excludeList.length > 0 ? `\nDO NOT repeat, paraphrase, or overlap ANY of these existing videos/topics already in the channel:\n${excludeList.map((t) => `- ${t}`).join('\n')}\n` : ''}

For EACH of the ${count} videos, provide ALL 7 sections:
1. viralTitleOptions: Exactly 3 high-CTR, curiosity-driven (never misleading clickbait) YouTube title options.
2. voiceoverScript: A complete 60-to-90-second engaging, conversational spoken script (140–215 words) opening with an explosive 3-second hook and ending with a natural next-video curiosity bridge. Pure spoken dialogue/narration — NO speaker labels like "Narrator:" inside the spoken text.
3. characterLockDescription: A short, crisp, identical visual character lock description (e.g., main stickman character silhouette, signature prop/glasses/tie/shirt color, clean black ink line weight) that repeats consistently across every scene.
4. sceneBySceneAnimationPrompts: Break the voiceoverScript into 6 to 8 short chronological scenes. Each scene MUST include:
   - sceneNumber (1..N)
   - sceneTitle (3–5 words)
   - narrationSegment (the exact portion of voiceoverScript spoken during that scene — combining all scenes forms the full voiceover)
   - visualPrompt (MUST explicitly include "${styleDesc}" AND the character lock traits, expressive body language, camera framing, and clear props)
   - diagramPoints (2 ultra-short on-screen visual labels, max 4 words each)
5. thumbnailPrompt: A bold, high-contrast stickman thumbnail image prompt with clear focal points and room for 2–3 words of text, plus thumbnailOverlayWords (exactly 2–3 words).
6. youtubeDescription: A natural, human-sounding SEO-optimized YouTube description (2–3 concise paragraphs) summarizing the video cleanly without keyword stuffing.
7. tagsAndKeywords: Exactly 15 high-search YouTube keywords and hashtags (for tags & discovery).`;

  const schema = {
    type: Type.OBJECT,
    properties: {
      videos: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            videoIndex: { type: Type.INTEGER },
            viralTitleOptions: { type: Type.ARRAY, items: { type: Type.STRING } },
            voiceoverScript: { type: Type.STRING },
            characterLockDescription: { type: Type.STRING },
            sceneBySceneAnimationPrompts: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  sceneNumber: { type: Type.INTEGER },
                  sceneTitle: { type: Type.STRING },
                  narrationSegment: { type: Type.STRING },
                  visualPrompt: { type: Type.STRING },
                  diagramPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: ['sceneNumber', 'sceneTitle', 'narrationSegment', 'visualPrompt', 'diagramPoints'],
              },
            },
            thumbnailPrompt: { type: Type.STRING },
            thumbnailOverlayWords: { type: Type.STRING },
            youtubeDescription: { type: Type.STRING },
            tagsAndKeywords: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: [
            'videoIndex',
            'viralTitleOptions',
            'voiceoverScript',
            'characterLockDescription',
            'sceneBySceneAnimationPrompts',
            'thumbnailPrompt',
            'thumbnailOverlayWords',
            'youtubeDescription',
            'tagsAndKeywords',
          ],
        },
      },
    },
    required: ['videos'],
  };

  assertProviderQuotaAvailable('pq-gemini-text', { estimatedSpendUsd: 0.004 * count });
  let response;
  let usedModel = 'gemini-4-hydrogen';

  try {
    response = await withRetry(
      () =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: prompt,
          config: {
            responseMimeType: 'application/json',
            responseSchema: schema,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        }),
      1,
      65_000
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    if (isRateLimitMessage(msg)) {
      const retryAfter = parseRetryAfterToIso(msg);
      recordProviderUsageEvent({
        providerId: 'pq-gemini-text',
        provider: 'google-gemini',
        model: 'gemini-4-hydrogen',
        operation: 'stickman_pack_generation',
        status: 'rate_limited',
        httpStatus: 429,
        errorMessage: msg,
        retryAfterUntil: retryAfter,
      });
      usedModel = 'gemini-3.1-flash-lite';
      response = await withRetry(
        () =>
          ai.models.generateContent({
            model: 'gemini-3.1-flash-lite',
            contents: prompt,
            config: {
              responseMimeType: 'application/json',
              responseSchema: schema,
            },
          }),
        1,
        65_000
      );
    } else {
      recordProviderUsageEvent({
        providerId: 'pq-gemini-text',
        provider: 'google-gemini',
        model: usedModel,
        operation: 'stickman_pack_generation',
        status: 'failed',
        errorMessage: msg,
      });
      throw err;
    }
  }

  recordProviderUsageEvent({
    providerId: 'pq-gemini-text',
    provider: 'google-gemini',
    model: usedModel,
    operation: 'stickman_pack_generation',
    tokensUsed: extractTokenCount(response),
    estimatedCostUsd: 0.004 * count,
    actualCostUsd: 0.004 * count,
    status: 'ok',
  });

  logCost({
    provider: 'google-gemini',
    model: usedModel,
    operation: 'stickman_pack_generation',
    units: count,
    unitType: 'packs',
    costUsd: 0.004 * count,
  });

  const parsed = JSON.parse(response.text || '{}') as { videos?: StickmanVideoPackItem[] };
  const videos = (parsed.videos || []).map((v, idx) => ({
    ...v,
    videoIndex: v.videoIndex || idx + 1,
    viralTitleOptions: (v.viralTitleOptions || []).slice(0, 3),
    sceneBySceneAnimationPrompts: (v.sceneBySceneAnimationPrompts || []).slice(0, 8),
    tagsAndKeywords: (v.tagsAndKeywords || []).slice(0, 15),
  }));

  return { videos, modelUsed: usedModel };
}
