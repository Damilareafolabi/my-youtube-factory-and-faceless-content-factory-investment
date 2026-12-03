import { db } from '../../server/db.js';
import {
  ChannelRecord,
  GEMINI_LITE_MODEL,
  GEMINI_PRIMARY_MODEL,
  generateFinanceWealth14DayTopics,
  generateFullScript,
  researchTopicsForChannel,
} from '../../server/services/gemini.js';
import {
  BrandBible,
  generateBrandBibleAndLaunchpadKit,
  getOrParseLaunchpadKit,
  PRELOADED_BRAND_PRESETS,
} from '../../server/services/launchpad.js';

export {
  GEMINI_PRIMARY_MODEL,
  GEMINI_LITE_MODEL,
  PRELOADED_BRAND_PRESETS,
  researchTopicsForChannel,
  generateFinanceWealth14DayTopics,
  generateFullScript,
};

export interface BrandBibleResult {
  channelId: string;
  niche: string;
  modelUsed: string;
  brandBible: BrandBible;
}

/**
 * Generates or retrieves a persistent Brand Bible + 5 Evergreen Pillars
 * for ANY user-entered niche, using Gemini Free Tier (Structured JSON)
 * with deterministic fallback.
 */
export async function generateOrGetBrandBible(params: {
  channelId: string;
  workspaceId: string;
  channelName?: string;
  niche?: string;
  language?: string;
}): Promise<BrandBibleResult> {
  const existing = getOrParseLaunchpadKit(params.channelId, params.workspaceId);
  if (existing?.brandBible) {
    return {
      channelId: params.channelId,
      niche: existing.niche,
      modelUsed: GEMINI_PRIMARY_MODEL,
      brandBible: existing.brandBible,
    };
  }

  const kit = await generateBrandBibleAndLaunchpadKit({
    channelId: params.channelId,
    workspaceId: params.workspaceId,
  });

  return {
    channelId: params.channelId,
    niche: kit.niche,
    modelUsed: GEMINI_PRIMARY_MODEL,
    brandBible: kit.brandBible,
  };
}

export function getChannelRecordById(channelId: string): ChannelRecord | undefined {
  return db.prepare(`SELECT * FROM channels WHERE id = ? LIMIT 1`).get(channelId) as
    | ChannelRecord
    | undefined;
}
