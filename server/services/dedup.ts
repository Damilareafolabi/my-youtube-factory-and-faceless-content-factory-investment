import { db, getSetting } from '../db.js';

export class DuplicateVideoError extends Error {
  public readonly statusCode = 409;
  public readonly code = 'DUPLICATE_VIDEO_BLOCKED';
  public readonly matchedTitle: string;
  public readonly source: string;

  constructor(message: string, matchedTitle: string, source: string) {
    super(message);
    this.name = 'DuplicateVideoError';
    this.matchedTitle = matchedTitle;
    this.source = source;
  }
}

const STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'but', 'by', 'can', 'do', 'does',
  'for', 'from', 'how', 'in', 'into', 'is', 'it', 'its', 'like', 'more', 'most',
  'not', 'of', 'on', 'one', 'or', 'our', 'out', 'stop', 'that', 'the', 'their',
  'them', 'these', 'this', 'to', 'use', 'using', 'vs', 'what', 'when', 'where',
  'which', 'who', 'why', 'will', 'with', 'you', 'your', 'youre', 'actually',
  'really', 'simply', 'explained', 'every', 'ever', 'people', 'make', 'makes',
  'way', 'ways', 'best', 'free', 'new', 'top', 'real', 'hidden', 'secret',
  'edition', 'playbook', 'guide', 'walkthrough', 'blueprint', 'breakdown',
  'complete', 'practical', 'visual', 'step', 'steps', 'mistakes', 'fixes',
  'system', 'workflow', 'review', 'look', 'update', '2025', '2026', '2027',
]);

/**
 * Strips variant suffixes like "(2026 Playbook)", "— Case Study Breakdown", "(Explained)",
 * normalizes punctuation/whitespace, and produces a comparable stem.
 */
export function normalizeTitleCore(title: string): string {
  return String(title || '')
    .toLowerCase()
    .replace(/\((?:20\d\d\s+)?(?:playbook|complete visual walkthrough|practical blueprint|deep dive edition|zero-fluff breakdown|real examples & checklist|starter-to-pro guide|common mistakes & fixes|fast 5-step system|modern creator guide|tested workflow|step-by-step guide|explained|full guide)\)/gi, '')
    .replace(/[—–-]\s*(?:case study breakdown|myth vs reality audit|step-by-step visual blueprint|before & after transformation|costly mistakes & fixes|timeline & origin story|explained simply).*$/gi, '')
    .replace(/:\s*(?:field test|latest update|real-world lab|inside look|pro breakdown|smart comparison|hidden features|essential briefing|hands-on review|core mechanics|future outlook)\b.*$/gi, '')
    .replace(/['’"`]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenizeSignificant(title: string): Set<string> {
  const core = normalizeTitleCore(title);
  const tokens = core
    .split(' ')
    .map((w) => {
      if (w.length > 4 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
      return w;
    })
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
  return new Set(tokens);
}

/**
 * Detects exact matches, edition-suffix variants, and close paraphrases
 * (e.g. "How Local AI Models Run Offline on Your Laptop" vs "How Local AI Runs Offline on Your Laptop (Explained)").
 */
export function areTitlesDuplicateOrTooSimilar(titleA: string, titleB: string): boolean {
  const coreA = normalizeTitleCore(titleA);
  const coreB = normalizeTitleCore(titleB);
  if (!coreA || !coreB) return false;
  if (coreA === coreB) return true;
  if (coreA.length >= 16 && coreB.length >= 16 && (coreA.includes(coreB) || coreB.includes(coreA))) {
    return true;
  }

  const tokensA = tokenizeSignificant(titleA);
  const tokensB = tokenizeSignificant(titleB);
  if (tokensA.size === 0 || tokensB.size === 0) return false;

  let overlap = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) overlap++;
  }
  const minSize = Math.min(tokensA.size, tokensB.size);
  const maxSize = Math.max(tokensA.size, tokensB.size);
  const jaccard = overlap / Math.max(1, tokensA.size + tokensB.size - overlap);
  const containment = overlap / Math.max(1, minSize);

  // High overlap across core nouns/verbs indicates same subject
  if (overlap >= 3 && (jaccard >= 0.6 || (containment >= 0.78 && maxSize - minSize <= 3))) {
    return true;
  }
  if (minSize <= 2 && overlap === minSize && maxSize <= 3) {
    return true;
  }
  return false;
}

export interface TitleHistoryEntry {
  title: string;
  source: 'video' | 'job' | 'script' | 'topic' | 'calendar' | 'stickman';
  id?: string;
  status?: string;
}

export function getWorkspaceExistingTitles(workspaceId: string): TitleHistoryEntry[] {
  const entries: TitleHistoryEntry[] = [];

  const videos = db
    .prepare(`SELECT id, title FROM videos WHERE workspace_id = ?`)
    .all(workspaceId) as Array<{ id: string; title: string }>;
  for (const v of videos) {
    entries.push({ title: v.title, source: 'video', id: v.id, status: 'completed' });
  }

  const jobs = db
    .prepare(
      `SELECT id, title, status FROM production_jobs
       WHERE workspace_id = ? AND status IN ('queued', 'running', 'paused', 'completed')`
    )
    .all(workspaceId) as Array<{ id: string; title: string; status: string }>;
  for (const j of jobs) {
    entries.push({ title: j.title, source: 'job', id: j.id, status: j.status });
  }

  const scripts = db
    .prepare(`SELECT id, title, status FROM scripts WHERE workspace_id = ?`)
    .all(workspaceId) as Array<{ id: string; title: string; status: string }>;
  for (const s of scripts) {
    entries.push({ title: s.title, source: 'script', id: s.id, status: s.status });
  }

  const topics = db
    .prepare(`SELECT id, title, status FROM topics WHERE workspace_id = ?`)
    .all(workspaceId) as Array<{ id: string; title: string; status: string }>;
  for (const t of topics) {
    entries.push({ title: t.title, source: 'topic', id: t.id, status: t.status });
  }

  const cal = db
    .prepare(
      `SELECT id, title, status FROM release_calendar
       WHERE workspace_id = ? AND status IN ('queued', 'produced')`
    )
    .all(workspaceId) as Array<{ id: string; title: string; status: string }>;
  for (const c of cal) {
    entries.push({ title: c.title, source: 'calendar', id: c.id, status: c.status });
  }

  const stickmanPacks = getSetting<Array<{ videos?: Array<{ viralTitleOptions?: string[] }> }>>(
    `stickman_packs_${workspaceId}`,
    []
  );
  for (const pack of stickmanPacks) {
    for (const v of pack.videos || []) {
      const firstTitle = v.viralTitleOptions?.[0];
      if (firstTitle) entries.push({ title: firstTitle, source: 'stickman' });
    }
  }

  return entries;
}

/**
 * Checks whether a candidate job/topic has ALREADY been produced, queued, or scheduled as queued/produced.
 * Note: 'topic' rows with status 'idea' or 'planned' are NOT treated as already produced!
 */
export function findDuplicateProductionMatch(
  workspaceId: string,
  candidateTitle: string,
  opts: { topicId?: string | null; scriptId?: string | null; ignoreJobId?: string } = {}
): { reason: string; matchedTitle: string; source: 'video' | 'job' | 'script'; existingJobId?: string; existingJobActive?: boolean } | null {
  if (opts.scriptId) {
    const activeJob = db
      .prepare(
        `SELECT id, title, status FROM production_jobs
         WHERE script_id = ? AND status IN ('queued', 'running', 'paused')
           ${opts.ignoreJobId ? 'AND id != ?' : ''}
         LIMIT 1`
      )
      .get(...(opts.ignoreJobId ? [opts.scriptId, opts.ignoreJobId] : [opts.scriptId])) as
      | { id: string; title: string; status: string }
      | undefined;
    if (activeJob) {
      return {
        reason: `This script already has a ${activeJob.status} job ("${activeJob.title}").`,
        matchedTitle: activeJob.title,
        source: 'job',
        existingJobId: activeJob.id,
        existingJobActive: true,
      };
    }

    const doneVid = db
      .prepare(`SELECT id, title FROM videos WHERE script_id = ? LIMIT 1`)
      .get(opts.scriptId) as { id: string; title: string } | undefined;
    if (doneVid) {
      return {
        reason: `A completed video already exists for this script ("${doneVid.title}").`,
        matchedTitle: doneVid.title,
        source: 'video',
      };
    }
  }

  if (opts.topicId) {
    const topicJob = db
      .prepare(
        `SELECT id, title, status FROM production_jobs
         WHERE topic_id = ? AND status IN ('queued', 'running', 'paused', 'completed')
           ${opts.ignoreJobId ? 'AND id != ?' : ''}
         LIMIT 1`
      )
      .get(...(opts.ignoreJobId ? [opts.topicId, opts.ignoreJobId] : [opts.topicId])) as
      | { id: string; title: string; status: string }
      | undefined;
    if (topicJob) {
      const isActive = topicJob.status === 'queued' || topicJob.status === 'running' || topicJob.status === 'paused';
      return {
        reason: isActive
          ? `This topic is already in your ${topicJob.status} queue ("${topicJob.title}").`
          : `This topic has already been produced ("${topicJob.title}").`,
        matchedTitle: topicJob.title,
        source: 'job',
        existingJobId: topicJob.id,
        existingJobActive: isActive,
      };
    }
  }

  const videos = db
    .prepare(`SELECT id, title FROM videos WHERE workspace_id = ?`)
    .all(workspaceId) as Array<{ id: string; title: string }>;
  for (const v of videos) {
    if (areTitlesDuplicateOrTooSimilar(candidateTitle, v.title)) {
      return {
        reason: `Already produced in Download Centre as "${v.title}". Pick a new topic so your channel never repeats videos.`,
        matchedTitle: v.title,
        source: 'video',
      };
    }
  }

  const jobs = db
    .prepare(
      `SELECT id, title, status FROM production_jobs
       WHERE workspace_id = ? AND status IN ('queued', 'running', 'paused', 'completed')`
    )
    .all(workspaceId) as Array<{ id: string; title: string; status: string }>;
  for (const j of jobs) {
    if (opts.ignoreJobId && j.id === opts.ignoreJobId) continue;
    if (areTitlesDuplicateOrTooSimilar(candidateTitle, j.title)) {
      const isActive = j.status === 'queued' || j.status === 'running' || j.status === 'paused';
      return {
        reason: isActive
          ? `Already in your ${j.status} production queue as "${j.title}".`
          : `Already produced previously as "${j.title}".`,
        matchedTitle: j.title,
        source: 'job',
        existingJobId: j.id,
        existingJobActive: isActive,
      };
    }
  }

  return null;
}

/**
 * Filters a list of researched or generated topic objects against ALL existing workspace titles
 * and against earlier items in the same batch so no duplicate or paraphrased item survives.
 */
export function filterUniqueResearchedTopics<T extends { title: string }>(
  workspaceId: string,
  candidates: T[],
  extraExcludeTitles: string[] = []
): T[] {
  const existingTitles = [
    ...getWorkspaceExistingTitles(workspaceId).map((e) => e.title),
    ...extraExcludeTitles,
  ];
  const kept: T[] = [];

  for (const item of candidates) {
    const t = String(item.title || '').trim();
    if (!t) continue;
    const dupExisting = existingTitles.some((ex) => areTitlesDuplicateOrTooSimilar(t, ex));
    if (dupExisting) continue;
    const dupBatch = kept.some((k) => areTitlesDuplicateOrTooSimilar(t, k.title));
    if (dupBatch) continue;
    kept.push(item);
  }
  return kept;
}

/**
 * Keeps topics.status & release_calendar.status in sync with actual videos/jobs
 * so produced or queued topics never linger as "idea" in Studio dropdowns or daily fallback pools.
 */
export function syncTopicAndCalendarStatuses(workspaceId?: string): number {
  const wsFilter = workspaceId ? 'WHERE workspace_id = ?' : '';
  const params = workspaceId ? [workspaceId] : [];
  const topics = db
    .prepare(`SELECT id, workspace_id, title, status FROM topics ${wsFilter}`)
    .all(...params) as Array<{ id: string; workspace_id: string; title: string; status: string }>;

  let updated = 0;
  for (const t of topics) {
    if (t.status === 'produced') continue;
    const match = findDuplicateProductionMatch(t.workspace_id, t.title, { topicId: t.id });
    if (!match) continue;
    const nextStatus = match.existingJobActive ? 'in_production' : 'produced';
    if (t.status !== nextStatus) {
      db.prepare(`UPDATE topics SET status = ? WHERE id = ?`).run(nextStatus, t.id);
      updated++;
    }
  }
  return updated;
}
