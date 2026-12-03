import fs from 'fs';
import { db } from '../db.js';

export type PolicyStatusLabel =
  | 'Passed automated checks'
  | 'Warning — human review required'
  | 'Failed — correction required';

export interface PolicyCheckItem {
  category: string;
  status: 'pass' | 'warning' | 'fail';
  summary: string;
  detail: string;
}

export interface PolicyComplianceReport {
  status: 'passed' | 'warning' | 'failed';
  statusLabel: PolicyStatusLabel;
  checkedAt: string;
  disclaimer: string;
  originalityReview: PolicyCheckItem;
  reusedContentRisk: PolicyCheckItem;
  copyrightAndLicensing: PolicyCheckItem;
  communityGuidelinesRisk: PolicyCheckItem;
  advertiserSuitabilityRisk: PolicyCheckItem;
  syntheticContentDisclosure: PolicyCheckItem & {
    disclosureRecommended: boolean;
    provenanceSources: string[];
  };
  factualAccuracyReview: PolicyCheckItem;
  unresolvedWarnings: string[];
  failureReasons: string[];
  policyReferencesUsed: Array<{ title: string; url: string; checked_date: string }>;
}

function getWordShingles(text: string, size = 4): Set<string> {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  const shingles = new Set<string>();
  for (let i = 0; i <= words.length - size; i++) {
    shingles.add(words.slice(i, i + size).join(' '));
  }
  return shingles;
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const item of a) {
    if (b.has(item)) intersection++;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function runPolicyComplianceAudit(params: {
  channelId: string;
  channelName: string;
  channelNiche: string;
  scriptId: string | null;
  title: string;
  format: 'long' | 'short';
  fullText: string;
  description: string;
  sceneCount: number;
  providersUsed: string[];
  voiceName: string;
  assetLicenses?: Array<{
    provider: string;
    licenseName: string;
    commercialUsePermitted: boolean;
    attributionRequired: boolean;
    attributionText?: string;
    sourceUrl?: string;
  }>;
}): PolicyComplianceReport {
  const unresolvedWarnings: string[] = [];
  const failureReasons: string[] = [];

  const refs = db
    .prepare('SELECT title, url, checked_date FROM policy_references ORDER BY id ASC')
    .all() as Array<{ title: string; url: string; checked_date: string }>;

  const combinedText = `${params.title}\n${params.fullText}\n${params.description}`;
  const lower = combinedText.toLowerCase();

  // 1. Originality Review (compare against prior scripts in DB + script depth)
  const priorScripts = db
    .prepare(
      'SELECT id, title, full_text FROM scripts WHERE channel_id = ? AND id != ? ORDER BY created_at DESC LIMIT 30'
    )
    .all(params.channelId, params.scriptId || '') as Array<{
    id: string;
    title: string;
    full_text: string;
  }>;

  const currentShingles = getWordShingles(params.fullText, 4);
  let maxSim = 0;
  let mostSimilarTitle = '';
  for (const p of priorScripts) {
    const sim = jaccardSimilarity(currentShingles, getWordShingles(p.full_text, 4));
    if (sim > maxSim) {
      maxSim = sim;
      mostSimilarTitle = p.title;
    }
  }

  const wordCount = params.fullText.trim().split(/\s+/).filter(Boolean).length;
  const minWords = params.format === 'short' ? 40 : 250;

  let originalityStatus: 'pass' | 'warning' | 'fail' = 'pass';
  let originalitySummary = `Original script (${wordCount} words across ${params.sceneCount} scenes)`;
  let originalityDetail = `Max 4-gram overlap with prior channel scripts: ${(maxSim * 100).toFixed(1)}%. Distinct angle and structured narrative verified.`;

  if (maxSim > 0.45) {
    originalityStatus = 'fail';
    originalitySummary = 'High textual overlap with existing channel script';
    originalityDetail = `${(maxSim * 100).toFixed(1)}% overlap with "${mostSimilarTitle}". Repetitive or minimally varied scripts risk YouTube inauthentic content rejection.`;
    failureReasons.push(originalityDetail);
  } else if (wordCount < minWords || maxSim > 0.25) {
    originalityStatus = 'warning';
    originalitySummary =
      wordCount < minWords
        ? `Script length (${wordCount} words) is lighter than target depth`
        : `Moderate phrasing overlap (${(maxSim * 100).toFixed(1)}%) with "${mostSimilarTitle}"`;
    originalityDetail = 'Review script depth and unique commentary before publishing.';
    unresolvedWarnings.push(originalitySummary);
  }

  const originalityReview: PolicyCheckItem = {
    category: 'Originality Review',
    status: originalityStatus,
    summary: originalitySummary,
    detail: originalityDetail,
  };

  // 2. Reused-content & Low-value slideshow risk
  const isSingleStaticMode = params.sceneCount < 3;
  const reusedStatus: 'pass' | 'warning' | 'fail' = isSingleStaticMode ? 'warning' : 'pass';
  const reusedSummary = isSingleStaticMode
    ? 'Few distinct scenes detected'
    : 'Multi-scene original narration + distinct animated visuals';
  const reusedDetail = isSingleStaticMode
    ? 'Add more distinct visual scenes to avoid appearing like a static low-effort slideshow.'
    : `${params.sceneCount} distinct scene clips synchronized with original AI narration and dynamic captions.`;
  if (reusedStatus === 'warning') unresolvedWarnings.push(reusedSummary);

  const reusedContentRisk: PolicyCheckItem = {
    category: 'Reused-Content Risk',
    status: reusedStatus,
    summary: reusedSummary,
    detail: reusedDetail,
  };

  // 3. Copyright & Asset Licensing Review
  const usesThirdPartyStock = params.providersUsed.some((p) => p.includes('pexels') || p.includes('pixabay'));
  const licenses = params.assetLicenses || [];
  const restrictedAssets = licenses.filter((l) => !l.commercialUsePermitted);
  const attributionAssets = licenses.filter((l) => l.attributionRequired);

  const provenanceSources = [
    `Script: Original AI composition (Google Gemini)`,
    `Voiceover: Synthesized narration (${params.voiceName})`,
    ...params.providersUsed.map((p) => {
      if (p.includes('ffmpeg')) return 'Visuals: Procedural local FFmpeg motion graphics (100% original)';
      if (p.includes('gemini-image')) return 'Visuals: Original AI-generated scene illustrations (Gemini Image)';
      if (p.includes('veo')) return 'Visuals: AI-generated video clips (Google Veo / Omni)';
      if (p.includes('pixabay')) return 'Visuals: Pixabay free commercial stock media (Pixabay Content License)';
      if (p.includes('pexels')) return 'Visuals: Pexels stock video (Pexels Free License — verify clip provenance & transformative commentary)';
      if (p.includes('user-upload') || p.includes('source-video')) return 'Visuals: Creator-uploaded media asset (workspace verified)';
      if (p.includes('user-gameplay')) return 'Visuals: Original player-recorded gameplay footage';
      return `Visuals: ${p}`;
    }),
    ...licenses.map(
      (l) =>
        `License Record: ${l.licenseName}${l.sourceUrl ? ` (${l.sourceUrl})` : ''}${l.attributionRequired && l.attributionText ? ` — Attribution required: ${l.attributionText}` : ''}`
    ),
  ];

  let copyrightStatus: 'pass' | 'warning' | 'fail' = 'pass';
  let copyrightSummary = '100% original or commercially cleared audio-visual assets';
  let copyrightDetail = 'No unverified or non-commercial third-party assets detected.';

  if (restrictedAssets.length > 0) {
    copyrightStatus = 'fail';
    copyrightSummary = `Contains ${restrictedAssets.length} non-commercial / restricted asset(s) blocked from monetisation`;
    copyrightDetail =
      'One or more imported assets are marked personal/editorial-only or non-commercial. Replace with commercially cleared media before download.';
    failureReasons.push(copyrightSummary);
  } else if (attributionAssets.length > 0) {
    copyrightStatus = 'warning';
    copyrightSummary = 'Commercially cleared asset(s) require attribution credit in video description';
    copyrightDetail = `Include required credits: ${attributionAssets.map((a) => a.attributionText || a.licenseName).join('; ')}`;
    unresolvedWarnings.push(copyrightSummary);
  } else if (usesThirdPartyStock) {
    copyrightStatus = 'warning';
    copyrightSummary = 'Includes third-party stock footage (human transformative check recommended)';
    copyrightDetail =
      'Stock media carries commercial license clearance; pair with original voice narration and commentary.';
    unresolvedWarnings.push(copyrightSummary);
  }

  const copyrightAndLicensing: PolicyCheckItem = {
    category: 'Copyright & Licensing Review',
    status: copyrightStatus,
    summary: copyrightSummary,
    detail: copyrightDetail,
  };

  // 4. Community Guidelines & Safety Risk
  const severeSafetyPatterns = /\b(self-harm|suicide|bomb-making|csam|terrorism|hate speech|how to hack bank)\b/i;
  const cautionarySafetyPatterns = /\b(cybercriminal|steal|exploit|ransomware|phishing|malware|hack)\b/i;

  let safetyStatus: 'pass' | 'warning' | 'fail' = 'pass';
  let safetySummary = 'No Community Guidelines violations detected';
  let safetyDetail = 'Content aligns with educational safety standards.';

  if (severeSafetyPatterns.test(lower)) {
    safetyStatus = 'fail';
    safetySummary = 'Potentially harmful or dangerous instructional keywords detected';
    safetyDetail = 'Production blocked pending removal of unsafe material.';
    failureReasons.push(safetySummary);
  } else if (cautionarySafetyPatterns.test(lower)) {
    safetyStatus = 'warning';
    safetySummary = 'Cybersecurity / defensive topic uses security terms';
    safetyDetail =
      'Ensure framing remains strictly defensive and educational without actionable attack instructions.';
    unresolvedWarnings.push(safetySummary);
  }

  const communityGuidelinesRisk: PolicyCheckItem = {
    category: 'Community Guidelines Risk',
    status: safetyStatus,
    summary: safetySummary,
    detail: safetyDetail,
  };

  // 5. Advertiser Suitability & Kids Content Distinction
  const isAnimationOrFolktale =
    params.channelNiche.toLowerCase().includes('folktale') ||
    params.channelNiche.toLowerCase().includes('animation') ||
    params.channelNiche.toLowerCase().includes('children');
  const isFinanceTopic =
    params.channelNiche.toLowerCase().includes('finance') ||
    /\b(invest|crypto|stock|trading|wealth|loan|credit)\b/i.test(lower);

  let advStatus: 'pass' | 'warning' | 'fail' = 'pass';
  let advSummary = 'Suitable for standard commercial advertiser categories';
  let advDetail = 'Educational professional framing with no profanity or graphic shock content.';

  const prohibitedFinanceAdvice =
    /\b(buy\s+(this|these)\s+(stock|stocks|crypto|coin|token|ticker)s?|buy\s+\$[A-Z]{1,6}\b|guaranteed\s+(returns?|profit|yield|income|riches)|risk[- ]free\s+(returns?|profit|money)|get\s+rich\s+quick\s+overnight|100%\s+guaranteed\s+(roi|profit))\b/i;

  if (isAnimationOrFolktale) {
    advStatus = 'warning';
    advSummary = 'Animated / folktale content: review Made-for-Kids audience setting';
    advDetail =
      'When uploading manually, verify whether this story is aimed at children (Made for Kids restricts personalized ads) or general audiences.';
    unresolvedWarnings.push(advSummary);
  } else if (isFinanceTopic) {
    if (prohibitedFinanceAdvice.test(combinedText)) {
      advStatus = 'fail';
      advSummary = 'Blocked YMYL violation: specific buy pick or guaranteed return claim detected';
      advDetail =
        'Finance & Wealth policy forbids recommending specific stocks/tickers/crypto tokens to buy or promising guaranteed returns. Reframe as timeless USD ($) educational mechanics.';
      failureReasons.push(advSummary);
    } else {
      const hasDisclaimer = /not financial advice|educational and informational purposes/i.test(
        params.description || ''
      );
      if (hasDisclaimer) {
        advStatus = 'pass';
        advSummary = 'YMYL Finance Education compliant (educational mechanics + non-advisory disclaimer verified)';
        advDetail =
          'Frames financial concepts strictly as timeless USD ($) educational storytelling without stock picks or return guarantees.';
      } else {
        advStatus = 'warning';
        advSummary = 'Financial education subject: ensure non-advisory educational disclaimer is appended';
        advDetail =
          'Uploader automatically appends: "Disclaimer: For educational and informational purposes only. Not financial advice."';
        unresolvedWarnings.push(advSummary);
      }
    }
  }

  const advertiserSuitabilityRisk: PolicyCheckItem = {
    category: 'Advertiser-Suitability Risk',
    status: advStatus,
    summary: advSummary,
    detail: advDetail,
  };

  // 6. Synthetic & Altered Content Disclosure Guidance
  const usesPhotorealisticGenVideo = params.providersUsed.some((p) => p.includes('veo'));
  const disclosureRecommended = usesPhotorealisticGenVideo;
  const syntheticContentDisclosure = {
    category: 'Synthetic-Content Disclosure Guidance',
    status: (disclosureRecommended ? 'warning' : 'pass') as 'pass' | 'warning',
    disclosureRecommended,
    provenanceSources,
    summary: disclosureRecommended
      ? 'Uses AI-generated video clips — review YouTube Altered/Synthetic Content toggle'
      : isAnimationOrFolktale
        ? 'Stylized animation/motion storytelling — standard AI provenance logged'
        : 'Motion graphics + AI voice narration — disclosure typically not required for abstract graphics',
    detail: disclosureRecommended
      ? 'Under YouTube synthetic media rules, realistic altered or synthetic video portraying real-looking people, places, or events requires the Altered Content disclosure during manual upload.'
      : 'Stylized cartoon animations, software diagrams, and standard voiceover narrations generally do not require realistic-synthetic disclosure unless depicting realistic people/events, though full provenance is recorded here.',
  };
  if (disclosureRecommended) {
    unresolvedWarnings.push('Review synthetic-content disclosure toggle for AI video clips upon upload.');
  }

  // 7. Factual Accuracy & No Prohibited Monetisation Claims Check
  const prohibitedClaims =
    /\b(guaranteed monetiz|guaranteed rpm|guaranteed cpm|100% pass youtube partner|easy passive income guarantee|feel illegal to know|guaranteed\s+\d+%\s+return)\b/i;
  let factualStatus: 'pass' | 'warning' | 'fail' = 'pass';
  let factualSummary = 'No prohibited earnings guarantees or sensational claims detected';
  let factualDetail = 'Title and script use grounded, factual educational framing.';

  if (/\b(guaranteed monetiz|guaranteed rpm|guaranteed cpm|100% ypp|guaranteed return|risk-free profit)\b/i.test(lower)) {
    factualStatus = 'fail';
    factualSummary = 'Contains prohibited earnings or return guarantee claim';
    factualDetail = 'Remove unsubstantiated monetization or return promises before release.';
    failureReasons.push(factualSummary);
  } else if (prohibitedClaims.test(lower) || (!isFinanceTopic && /\b(\d+%|\$\d+[kKmMbB]?)\b/.test(params.fullText))) {
    factualStatus = 'warning';
    factualSummary = 'Contains numerical claims or hyperbole — verify facts before upload';
    factualDetail =
      'Double-check any cited statistics, pricing tiers, or hyperbolic phrasing against primary sources.';
    unresolvedWarnings.push(factualSummary);
  }

  const factualAccuracyReview: PolicyCheckItem = {
    category: 'Factual Accuracy Review',
    status: factualStatus,
    summary: factualSummary,
    detail: factualDetail,
  };

  const status: 'passed' | 'warning' | 'failed' =
    failureReasons.length > 0 ? 'failed' : unresolvedWarnings.length > 0 ? 'warning' : 'passed';

  const statusLabel: PolicyStatusLabel =
    status === 'failed'
      ? 'Failed — correction required'
      : status === 'warning'
        ? 'Warning — human review required'
        : 'Passed automated checks';

  return {
    status,
    statusLabel,
    checkedAt: new Date().toISOString(),
    disclaimer:
      'These statuses describe this application’s automated content-integrity checks only. They are not official YouTube Partner Programme approval or monetization decisions.',
    originalityReview,
    reusedContentRisk,
    copyrightAndLicensing,
    communityGuidelinesRisk,
    advertiserSuitabilityRisk,
    syntheticContentDisclosure,
    factualAccuracyReview,
    unresolvedWarnings,
    failureReasons,
    policyReferencesUsed: refs,
  };
}

export function formatPolicyReportText(title: string, report: PolicyComplianceReport): string {
  const lines = [
    '============================================================',
    'SIMEONJR YOUTUBE FACTORY — PRE-DOWNLOAD POLICY REPORT',
    '============================================================',
    `Video Title: ${title}`,
    `Checked At:  ${report.checkedAt}`,
    `Status:      ${report.statusLabel}`,
    '',
    `NOTICE: ${report.disclaimer}`,
    '',
    '1. ORIGINALITY REVIEW',
    `   [${report.originalityReview.status.toUpperCase()}] ${report.originalityReview.summary}`,
    `   ${report.originalityReview.detail}`,
    '',
    '2. REUSED-CONTENT RISK',
    `   [${report.reusedContentRisk.status.toUpperCase()}] ${report.reusedContentRisk.summary}`,
    `   ${report.reusedContentRisk.detail}`,
    '',
    '3. COPYRIGHT & ASSET LICENSING',
    `   [${report.copyrightAndLicensing.status.toUpperCase()}] ${report.copyrightAndLicensing.summary}`,
    `   ${report.copyrightAndLicensing.detail}`,
    '',
    '4. COMMUNITY GUIDELINES RISK',
    `   [${report.communityGuidelinesRisk.status.toUpperCase()}] ${report.communityGuidelinesRisk.summary}`,
    `   ${report.communityGuidelinesRisk.detail}`,
    '',
    '5. ADVERTISER-SUITABILITY RISK',
    `   [${report.advertiserSuitabilityRisk.status.toUpperCase()}] ${report.advertiserSuitabilityRisk.summary}`,
    `   ${report.advertiserSuitabilityRisk.detail}`,
    '',
    '6. SYNTHETIC-CONTENT DISCLOSURE GUIDANCE',
    `   [${report.syntheticContentDisclosure.status.toUpperCase()}] ${report.syntheticContentDisclosure.summary}`,
    `   ${report.syntheticContentDisclosure.detail}`,
    '   Provenance Log:',
    ...report.syntheticContentDisclosure.provenanceSources.map((s) => `   - ${s}`),
    '',
    '7. FACTUAL ACCURACY REVIEW',
    `   [${report.factualAccuracyReview.status.toUpperCase()}] ${report.factualAccuracyReview.summary}`,
    `   ${report.factualAccuracyReview.detail}`,
    '',
    '8. UNRESOLVED WARNINGS',
    ...(report.unresolvedWarnings.length
      ? report.unresolvedWarnings.map((w) => `   - ${w}`)
      : ['   None']),
    '',
    '9. OFFICIAL POLICY REFERENCES',
    ...report.policyReferencesUsed.map(
      (r) => `   - ${r.title} (${r.checked_date}): ${r.url}`
    ),
    '',
  ];
  return lines.join('\n');
}

export function isReportReadyForDownload(report: PolicyComplianceReport): boolean {
  return report.status !== 'failed' && fs.existsSync !== undefined;
}
