import { PolicyComplianceReport } from './policy.js';
import { getYouTubeAlgorithmPlaybook, getYouTubePostingSchedule } from './youtube-intelligence.js';

export interface UploadCompanion {
  suggestedTitle: string;
  description: string;
  keywords: string[];
  tags: string[];
  hashtags: string[];
  chapters: Array<{ timestamp: string; title: string }>;
  categorySuggestion: string;
  audienceClassification: 'not_made_for_kids' | 'review_made_for_kids';
  audienceGuidance: string;
  syntheticDisclosureRequired: boolean;
  syntheticDisclosureGuidance: string;
  recommendedVisibility: 'Public' | 'Unlisted' | 'Private' | 'Scheduled';
  visibilityReasoning: string;
  recommendedPublishWindow: string;
  bestDaysOfWeek: string[];
  uploadLeadTimeNote: string;
  pinnedCommentPrompt: string;
  endScreenBridge: string;
  algorithmTips: string[];
  copyrightAndProvenance: string;
  policyStatusLabel: string;
  manualUploadChecklist: string[];
}

export function buildUploadCompanion(params: {
  videoId?: string;
  title: string;
  channelName: string;
  channelNiche: string;
  channelNicheStyle?: string;
  channelRegion?: string;
  format: 'long' | 'short';
  metadata: {
    suggested_title?: string;
    description?: string;
    keywords?: string[];
    tags?: string[];
    hashtags?: string[];
    chapters?: Array<{ timestamp: string; title: string }>;
  };
  providersUsed: string[];
  voiceName: string;
  policyReport?: PolicyComplianceReport | null;
  productionDate?: string;
}): UploadCompanion {
  const nicheLower = params.channelNiche.toLowerCase();
  const isFolktaleOrAnim =
    nicheLower.includes('folktale') ||
    nicheLower.includes('animation') ||
    nicheLower.includes('cartoon') ||
    nicheLower.includes('story');
  const isFinance = nicheLower.includes('finance') || nicheLower.includes('wealth');
  const isScience = nicheLower.includes('science') || nicheLower.includes('space');

  const categorySuggestion = isFolktaleOrAnim
    ? 'Film & Animation (or Education)'
    : isFinance
      ? 'Education (or News & Politics)'
      : isScience
        ? 'Science & Technology (or Education)'
        : 'Science & Technology';

  const audienceClassification = isFolktaleOrAnim ? 'review_made_for_kids' : 'not_made_for_kids';
  const audienceGuidance = isFolktaleOrAnim
    ? 'Choose "No, it is not made for kids" for general/all-ages storytelling & educational animation so comments, notifications, and personalized ad monetization remain enabled. Only select "Made for kids" if strictly designed for young children under 13.'
    : 'Select "No, it is not made for kids" in YouTube Studio — this video is designed for adult professionals, founders, and learners.';

  const usesRealisticGenVideo = params.providersUsed.some(
    (p) => p.includes('veo') || p.includes('omni')
  );
  const syntheticDisclosureRequired = usesRealisticGenVideo;
  const syntheticDisclosureGuidance = usesRealisticGenVideo
    ? 'Select "Yes" for Altered or Synthetic Content in YouTube Studio because AI-generated video clips are included.'
    : 'Stylized motion graphics, vector animations, and AI narration voiceover typically do not require the realistic Altered/Synthetic visual toggle unless depicting real-looking people or events. Full provenance is logged in Policy-Reports.';

  const policyStatus = params.policyReport?.status || 'passed';
  const policyStatusLabel =
    params.policyReport?.statusLabel ||
    (policyStatus === 'passed'
      ? 'Passed automated checks'
      : policyStatus === 'failed'
        ? 'Failed — correction required'
        : 'Warning — human review required');

  const recommendedVisibility: UploadCompanion['recommendedVisibility'] =
    policyStatus === 'failed'
      ? 'Private'
      : policyStatus === 'warning'
        ? 'Unlisted'
        : 'Scheduled';

  const visibilityReasoning =
    policyStatus === 'failed'
      ? 'Automated policy check flagged issues requiring correction before any public release. Keep Private or regenerate first.'
      : policyStatus === 'warning'
        ? 'Automated checks passed technical QC, with human review advised (e.g. facts/disclaimers/audience setting). Upload as Unlisted first to verify, then publish.'
        : 'Passed automated QC and internal policy checks. Use YouTube Studio "Schedule" to stagger each video on its assigned release date & WAT window (never publish bulk videos all at once).';

  const schedule = getYouTubePostingSchedule({
    niche: params.channelNiche,
    nicheStyle: params.channelNicheStyle,
    region: params.channelRegion,
    format: params.format,
  });
  const playbook = getYouTubeAlgorithmPlaybook({
    niche: params.channelNiche,
    nicheStyle: params.channelNicheStyle,
    region: params.channelRegion,
    format: params.format,
  });

  const recommendedPublishWindow = `${schedule.primaryWindowLocal} · Target: ${schedule.targetAudienceWindow}`;
  const bestDaysOfWeek = schedule.bestDaysOfWeek;
  const uploadLeadTimeNote = schedule.uploadLeadTimeNote;
  const pinnedCommentPrompt = playbook.packagingRules.pinnedCommentPrompt;
  const endScreenBridge = playbook.retentionBlueprint.endScreenBingeRule;
  const algorithmTips = [
    playbook.retentionBlueprint.first3SecondsRule,
    playbook.retentionBlueprint.patternInterruptCadence,
    playbook.packagingRules.thumbnailComposition,
  ];

  const suggestedTitle = params.metadata.suggested_title || params.title;
  const baseDesc =
    params.metadata.description ||
    `${suggestedTitle}\n\nEducational breakdown by ${params.channelName}.`;
  const chaptersBlock =
    params.metadata.chapters && params.metadata.chapters.length > 0
      ? `\n\nChapters:\n${params.metadata.chapters.map((c) => `${c.timestamp} ${c.title}`).join('\n')}`
      : '';
  const hashtagsBlock =
    params.metadata.hashtags && params.metadata.hashtags.length > 0
      ? `\n\n${params.metadata.hashtags.join(' ')}`
      : '';
  const fullDescription = `${baseDesc}${chaptersBlock}${hashtagsBlock}`.trim();

  const copyrightAndProvenance = [
    `Original narration voiceover (${params.voiceName}, Google Gemini TTS)`,
    ...params.providersUsed.map((p) => {
      if (p.includes('creative-visual-director') || p.includes('ffmpeg')) {
        return 'Original custom-rendered vector illustrations, diagrams & kinetic motion scenes';
      }
      if (p.includes('pexels')) return 'Pexels Free Commercial License footage (verify transformative commentary)';
      if (p.includes('pixabay')) return 'Pixabay Commercial License stock media';
      if (p.includes('gemini-image')) return 'Original AI-generated scene frames (Gemini Image)';
      if (p.includes('veo') || p.includes('omni')) return 'AI-generated video clips (Google Veo / Omni)';
      return p;
    }),
  ].join(' | ');

  const manualUploadChecklist = [
    `1. Open studio.youtube.com manually in your browser (this app never connects to or accesses your YouTube account).`,
    `2. Best Upload Lead Time: ${uploadLeadTimeNote}`,
    `3. Paste Title (mobile-friendly under 60 chars) & Description (with Timestamp Chapters for YouTube Search).`,
    `4. Upload high-resolution custom thumbnail from Thumbnails/ (16:9 for long-form; custom frame cover for Shorts).`,
    `5. In Subtitles, upload the synchronized .srt caption file from Subtitles/ so YouTube indexes every spoken keyword.`,
    `6. Set Category to: ${categorySuggestion}.`,
    `7. Audience setting: ${audienceGuidance}`,
    `8. Altered/Synthetic Content disclosure: ${syntheticDisclosureGuidance}`,
    `9. IMPORTANT — Set Visibility to "Schedule" (do NOT publish bulk videos all at once): pick this video's assigned future date inside peak window (${recommendedPublishWindow}) on Best Days: ${bestDaysOfWeek.join(', ')}.`,
    `10. Immediately after publishing, pin this comment: ${pinnedCommentPrompt} Then add an End-Screen pointing to a related episode.`,
    `11. Return to TUBAMINTAI Download Centre and click "MARK AS USED" to track your upload.`,
  ];

  return {
    suggestedTitle,
    description: fullDescription,
    keywords: params.metadata.keywords || [],
    tags: params.metadata.tags || [],
    hashtags: params.metadata.hashtags || [],
    chapters: params.metadata.chapters || [],
    categorySuggestion,
    audienceClassification,
    audienceGuidance,
    syntheticDisclosureRequired,
    syntheticDisclosureGuidance,
    recommendedVisibility,
    visibilityReasoning,
    recommendedPublishWindow,
    bestDaysOfWeek,
    uploadLeadTimeNote,
    pinnedCommentPrompt,
    endScreenBridge,
    algorithmTips,
    copyrightAndProvenance,
    policyStatusLabel,
    manualUploadChecklist,
  };
}

export function formatUploadChecklistText(params: {
  dateLabel: string;
  channelName: string;
  items: Array<{
    videoId: string;
    title: string;
    format: 'long' | 'short';
    durationSec: number;
    companion: UploadCompanion;
  }>;
}): string {
  const lines: string[] = [
    '========================================================================',
    'TUBAMINTAI — MANUAL YOUTUBE STUDIO UPLOAD & ALGORITHM COMPANION GUIDE',
    '========================================================================',
    `Pickup Date: ${params.dateLabel}`,
    `Channel:     ${params.channelName}`,
    `Videos:      ${params.items.length}`,
    '',
    'IMPORTANT: TUBAMINTAI NEVER accesses your YouTube login or publishes without your control.',
    'Follow the peak timing & algorithm steps below inside studio.youtube.com.',
    '',
  ];

  params.items.forEach((item, idx) => {
    const c = item.companion;
    lines.push('------------------------------------------------------------------------');
    lines.push(`${idx + 1}. ${c.suggestedTitle}`);
    lines.push(`   Video ID:       ${item.videoId}`);
    lines.push(`   Format:         ${item.format === 'short' ? 'YouTube Short (9:16)' : 'Long-Form (16:9)'} (${Math.round(item.durationSec)}s)`);
    lines.push(`   Policy Status:  ${c.policyStatusLabel}`);
    lines.push(`   Category:       ${c.categorySuggestion}`);
    lines.push(`   Visibility:     ${c.recommendedVisibility} — ${c.visibilityReasoning}`);
    lines.push(`   Best Days:      ${c.bestDaysOfWeek.join(', ')}`);
    lines.push(`   Publish Window: ${c.recommendedPublishWindow}`);
    lines.push(`   Lead Time:      ${c.uploadLeadTimeNote}`);
    lines.push(`   Pinned Comment: ${c.pinnedCommentPrompt}`);
    lines.push(`   End-Screen:     ${c.endScreenBridge}`);
    lines.push(`   Audience:       ${c.audienceGuidance}`);
    lines.push(`   Synthetic Note: ${c.syntheticDisclosureGuidance}`);
    lines.push(`   Provenance:     ${c.copyrightAndProvenance}`);
    if (c.tags.length > 0) {
      lines.push(`   Tags:           ${c.tags.join(', ')}`);
    }
    if (c.keywords.length > 0) {
      lines.push(`   Keywords:       ${c.keywords.join(', ')}`);
    }
    lines.push('');
    lines.push('   Manual Upload & Growth Steps:');
    c.manualUploadChecklist.forEach((step) => lines.push(`   ${step}`));
    lines.push('');
  });

  return lines.join('\n');
}
