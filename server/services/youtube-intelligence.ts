export interface PostingWindowRecommendation {
  nicheCategory: string;
  format: 'long' | 'short';
  studioTimezone: string;
  primaryWindowLocal: string;
  secondaryWindowLocal: string;
  targetAudienceWindow: string;
  bestDaysOfWeek: string[];
  uploadLeadTimeNote: string;
  reasoning: string;
}

export interface AnimationBlueprint {
  id: string;
  name: string;
  tagline: string;
  growthRating: string;
  audienceType: 'general_all_ages' | 'kids_safe_family';
  recommendedFormatMix: string;
  visualRenderingApproach: string;
  voicePersona: 'Zephyr' | 'Puck' | 'Kore' | 'Charon' | 'Fenrir';
  voiceTone: string;
  nicheStyle: 'animation' | 'folktale';
  primaryColor: string;
  secondaryColor: string;
  bestPostingTimeLocal: string;
  bestDays: string[];
  categories: string[];
  sampleTitles: string[];
  whyItGrowsFast: string;
  channelDescription: string;
  targetAudience: string;
  visualStyleDirective: string;
}

export interface YouTubeAlgorithmPlaybook {
  nicheSummary: string;
  postingWindow: PostingWindowRecommendation;
  discoveryEngines: Array<{
    surface: string;
    primarySignals: string[];
    creatorAction: string;
  }>;
  retentionBlueprint: {
    first3SecondsRule: string;
    first30SecondsRule: string;
    patternInterruptCadence: string;
    endScreenBingeRule: string;
  };
  packagingRules: {
    thumbnailComposition: string;
    titleFormula: string;
    pinnedCommentPrompt: string;
    captionsAndMetadata: string;
    audienceSettingGuidance: string;
  };
  antiRepetitionChecklist: string[];
}

export const ANIMATION_NICHE_BLUEPRINTS: AnimationBlueprint[] = [
  {
    id: 'anim-african-folktales-3d',
    name: '3D-Style Cultural Folktales & Moral Fables',
    tagline: 'Vibrant storybook fables, ancestral wisdom & twist endings',
    growthRating: 'Fastest Viral & Global Diaspora Growth',
    audienceType: 'general_all_ages',
    recommendedFormatMix: '1 Long Story (6–10 min) + 2 Cliffhanger Shorts/week',
    visualRenderingApproach:
      'Multi-scene illustrated storybook frames + Gemini AI cartoon scenes + warm savanna & lantern palettes with smooth camera pans.',
    voicePersona: 'Zephyr',
    voiceTone: 'Warm, expressive fireside storyteller with dramatic pauses and moral warmth',
    nicheStyle: 'folktale',
    primaryColor: '#F59E0B',
    secondaryColor: '#D97706',
    bestPostingTimeLocal: '16:30 WAT (Fri–Sun peak + Tue/Thu family evening)',
    bestDays: ['Friday', 'Saturday', 'Sunday', 'Tuesday'],
    categories: ['West African Folktales', 'Anansi & Wisdom Tales', 'Village Parables', 'Royal Legends'],
    sampleTitles: [
      'Why the Clever Weaver Refused the King’s Golden Loom',
      'The Secret Behind the Whispering Baobab Tree',
      'Two Brothers and the Jar of Morning Rain (A Timeless Moral Tale)',
    ],
    whyItGrowsFast:
      'High completion rates (60%+ AVD), zero geographic barriers, family re-watch value, and strong diaspora sharing across UK, US, Nigeria, and Canada.',
    channelDescription:
      'Original animated moral fables and African folklore stories crafted with vivid illustrated scenes, rhythmic storytelling, and timeless life lessons.',
    targetAudience: 'Global story lovers, families, youth, and diaspora audiences worldwide',
    visualStyleDirective:
      'Rich illustrated storybook animation frames, warm golden-terracotta palettes, expressive silhouettes and scenic landscapes, zero dark blank frames',
  },
  {
    id: 'anim-kurzgesagt-explainers',
    name: 'Vector Science, Space & Future Tech Animation',
    tagline: 'Colorful flat-vector explainers inspired by elite edutainment',
    growthRating: 'Highest Evergreen Search + Premium Advertiser CPM',
    audienceType: 'general_all_ages',
    recommendedFormatMix: '1 Deep-Dive Animated Video (8–12 min) + 3 Fact Shorts/week',
    visualRenderingApproach:
      'Crisp layered vector diagrams, glowing cosmos/lab scenes, custom stat rings, split-screen mechanisms, and bold kinetic labels.',
    voicePersona: 'Charon',
    voiceTone: 'Curious, intelligent, wonder-filled documentary narrator',
    nicheStyle: 'animation',
    primaryColor: '#3985FF',
    secondaryColor: '#25D6CB',
    bestPostingTimeLocal: '14:30 WAT (Thu/Sat/Sun global STEM curiosity window)',
    bestDays: ['Thursday', 'Saturday', 'Sunday', 'Tuesday'],
    categories: ['Space & Cosmos', 'Human Body Systems', 'Future Technology', 'Earth Mysteries'],
    sampleTitles: [
      'What Happens Inside Your Brain During 10 Minutes of Deep Focus',
      'How One Tiny Ocean Microbe Produces Half the Oxygen You Breathe',
      'Why Solid Steel Ships Float — Animated Engineering Breakdown',
    ],
    whyItGrowsFast:
      'Searchable evergreen topics stay recommended for years; advertisers love family-safe STEM & education inventory.',
    channelDescription:
      'Animated visual explainers breaking down space, biology, physics, and future engineering using crisp vector diagrams and unforgettable storytelling.',
    targetAudience: 'Lifelong learners, students, and curious minds worldwide (16–45)',
    visualStyleDirective:
      'Clean bold vector infographics, deep aurora gradients, custom animated flowcharts and geometric planet/atom visuals',
  },
  {
    id: 'anim-psychology-mindset',
    name: 'Animated Psychology, Habits & Life Lessons',
    tagline: 'Illustrated cognitive biases, stoic habits & self-mastery stories',
    growthRating: 'High Retention + Massive Shorts-to-Long Funnel',
    audienceType: 'general_all_ages',
    recommendedFormatMix: '2 Mid-Length Animated Essays (5–8 min) + 4 Shorts/week',
    visualRenderingApproach:
      'Symbolic illustrated metaphor panels, before/after mindset contrast cards, step tracks, and high-clarity highlight callouts.',
    voicePersona: 'Kore',
    voiceTone: 'Calm, empathetic, insightful human behavior storyteller',
    nicheStyle: 'animation',
    primaryColor: '#795BFA',
    secondaryColor: '#25D6CB',
    bestPostingTimeLocal: '17:30 WAT (Mon/Wed/Sun evening reflection & US midday)',
    bestDays: ['Sunday', 'Monday', 'Wednesday', 'Thursday'],
    categories: ['Human Psychology', 'Habit Systems', 'Decision Making', 'Stoic Parables'],
    sampleTitles: [
      'The Quiet Psychological Trap That Keeps Smart People Procrastinating',
      '5 Animated Mental Models That Rewire How You Handle Pressure',
      'Why Doing Less Every Morning Doubles Deep Focus (Visual Proof)',
    ],
    whyItGrowsFast:
      'Relatable everyday struggles trigger huge comment debates, saves, and shares — boosting YouTube Browse & Suggested feeds.',
    channelDescription:
      'Original animated visual essays exploring human psychology, practical focus habits, and clear decision-making frameworks.',
    targetAudience: 'Ambitious young professionals, creators, and learners globally',
    visualStyleDirective:
      'Symbolic illustrated vector scenes, royal violet & sunrise gold contrast cards, clean habit diagrams and timelines',
  },
  {
    id: 'anim-history-mysteries',
    name: 'Animated History, Lost Cities & Untold Biographies',
    tagline: 'Illustrated storytelling of ancient empires, inventions & turning points',
    growthRating: 'Long Session Watch-Time Giant',
    audienceType: 'general_all_ages',
    recommendedFormatMix: '1 Documentary Story (10–15 min) + 3 Mystery Shorts/week',
    visualRenderingApproach:
      'Layered architectural silhouettes, historical timeline tracks, stylized AI storybook frames, and map/trade-route diagrams.',
    voicePersona: 'Charon',
    voiceTone: 'Cinematic, suspenseful historian pulling back the curtain on real history',
    nicheStyle: 'animation',
    primaryColor: '#FFB86C',
    secondaryColor: '#795BFA',
    bestPostingTimeLocal: '15:00 WAT (Fri/Sat/Sun weekend binge window)',
    bestDays: ['Saturday', 'Sunday', 'Friday', 'Wednesday'],
    categories: ['Ancient Civilizations', 'African Kingdoms', 'Invention Stories', 'Historical Turning Points'],
    sampleTitles: [
      'How Ancient Builders Cooled Desert Palaces Without Electricity',
      'The Forgotten Trade City That Mapped Stars Across Two Continents',
      'Why Bronze Changed Empires Faster Than Gold (Animated Timeline)',
    ],
    whyItGrowsFast:
      'History viewers binge 3–4 videos in a single sitting, creating huge YouTube session watch-time signals.',
    channelDescription:
      'Faceless animated documentaries bringing ancient engineering, untold civilizations, and breakthrough inventions vividly to life.',
    targetAudience: 'Documentary & history enthusiasts across North America, Europe & Africa',
    visualStyleDirective:
      'Warm sandstone, cobalt dusk, and gold illustrated storybook scenes with architectural timelines and map diagrams',
  },
  {
    id: 'anim-tech-finance-cartoons',
    name: '2D Cartoon Tech, AI & Money Metaphors',
    tagline: 'Turning complex AI tools, scams & money habits into simple cartoons',
    growthRating: 'Fastest Sponsorship & High-RPM Crossover Niche',
    audienceType: 'general_all_ages',
    recommendedFormatMix: '1 Long Animated Breakdown (6–9 min) + 3 Visual Tip Shorts/week',
    visualRenderingApproach:
      'Playful vector characters, workflow flowcharts, Before/After UI cards, and bold financial stat spotlights.',
    voicePersona: 'Puck',
    voiceTone: 'Sharp, upbeat, friendly explainer making tricky tech & money obvious',
    nicheStyle: 'animation',
    primaryColor: '#10B981',
    secondaryColor: '#3985FF',
    bestPostingTimeLocal: '14:00 WAT (Tue/Wed/Thu peak B2B & finance attention)',
    bestDays: ['Tuesday', 'Wednesday', 'Thursday', 'Monday'],
    categories: ['AI Metaphors', 'Money Mechanics', 'Digital Safety Stories', 'Productivity Cartoons'],
    sampleTitles: [
      'How Compound Interest Actually Snowballs — Explained With One Coffee Cup',
      'How Phishing Scammers Trick Busy Professionals (Animated Breakdown)',
      'What Cloud Servers Really Do Every Time You Click Send',
    ],
    whyItGrowsFast:
      'Combines animation’s high retention (lower swipe-away) with Tech & Finance advertiser demand.',
    channelDescription:
      'Animated explainer stories that turn artificial intelligence, cybersecurity, and personal finance mechanics into crystal-clear visual analogies.',
    targetAudience: 'Professionals, students, and everyday digital citizens globally',
    visualStyleDirective:
      'Vibrant emerald & cobalt cartoon vector analogies, connected system flowcharts, split-screen Myth vs Fact cards',
  },
];

export function detectNicheBucket(niche: string, nicheStyle?: string): string {
  const hay = `${niche} ${nicheStyle || ''}`.toLowerCase();
  if (hay.includes('folktale') || hay.includes('fable') || hay.includes('cultural')) return 'folktale';
  if (hay.includes('animation') || hay.includes('cartoon')) return 'animation';
  if (hay.includes('finance') || hay.includes('wealth') || hay.includes('money') || hay.includes('econom')) return 'finance';
  if (hay.includes('science') || hay.includes('space') || hay.includes('physics') || hay.includes('history')) return 'science';
  if (hay.includes('gaming') || hay.includes('game') || hay.includes('esports')) return 'gaming';
  return 'tech_business';
}

export function getYouTubePostingSchedule(params: {
  niche: string;
  nicheStyle?: string;
  region?: string;
  format: 'long' | 'short';
  studioTimezone?: string;
}): PostingWindowRecommendation {
  const bucket = detectNicheBucket(params.niche, params.nicheStyle);
  const tz = params.studioTimezone || 'Africa/Lagos';
  const region = (params.region || 'Global').toLowerCase();

  if (params.format === 'short') {
    const isAnimOrStory = bucket === 'animation' || bucket === 'folktale';
    const isTechOrFinance = bucket === 'tech_business' || bucket === 'finance';
    return {
      nicheCategory: bucket,
      format: 'short',
      studioTimezone: tz,
      primaryWindowLocal: isAnimOrStory
        ? '16:30 – 19:30 WAT (Upload by 15:30 WAT for indexing)'
        : isTechOrFinance
          ? '17:00 – 20:00 WAT (Upload by 16:00 WAT)'
          : '17:30 – 20:30 WAT (Upload by 16:30 WAT)',
      secondaryWindowLocal: '07:00 – 09:00 WAT (Morning commute & UK/EU early scroll)',
      targetAudienceWindow: region.includes('africa')
        ? '17:00 – 21:00 WAT West/East Africa evening scroll'
        : '11:30 – 14:30 US EST (Lunch scroll) & 16:30 – 19:30 GMT/UK evening',
      bestDaysOfWeek: isAnimOrStory
        ? ['Friday', 'Saturday', 'Sunday', 'Wednesday']
        : ['Tuesday', 'Wednesday', 'Thursday', 'Sunday'],
      uploadLeadTimeNote:
        'Upload 60–90 minutes BEFORE the peak window so YouTube Shorts completes HD encoding and audio/caption indexing before initial shelf testing.',
      reasoning:
        bucket === 'folktale' || bucket === 'animation'
          ? 'Animated & storytelling Shorts spike heavily late afternoon into weekend family/relaxation hours and loop cleanly.'
          : 'Tech, finance, and educational Shorts capture both Africa/UK evening commuters and US East Coast midday breaks.',
    };
  }

  // Long-form (16:9) recommendations
  if (bucket === 'folktale' || bucket === 'animation') {
    return {
      nicheCategory: bucket,
      format: 'long',
      studioTimezone: tz,
      primaryWindowLocal: '16:00 – 18:30 WAT (Upload Unlisted 2 hrs earlier at 14:00 WAT)',
      secondaryWindowLocal: '11:00 – 13:00 WAT (Saturday/Sunday weekend binge)',
      targetAudienceWindow: '10:00 – 13:00 US EST & 15:00 – 18:30 UK/West Africa',
      bestDaysOfWeek: ['Friday', 'Saturday', 'Sunday', 'Wednesday'],
      uploadLeadTimeNote:
        'Long-form animated videos take longer for 1080p HD & caption indexing. Upload Unlisted 2–3 hours ahead so HD + Chapters are active at publish.',
      reasoning:
        'Storytelling & animation audiences watch longer episodes in relaxed evening and weekend windows rather than rushed weekday mornings.',
    };
  }

  if (bucket === 'finance' || bucket === 'tech_business') {
    return {
      nicheCategory: bucket,
      format: 'long',
      studioTimezone: tz,
      primaryWindowLocal: '13:30 – 15:30 WAT (Upload Unlisted by 11:30 WAT)',
      secondaryWindowLocal: '18:00 – 19:30 WAT (After-work career & tool research)',
      targetAudienceWindow: '08:30 – 10:30 US EST (Workday start) & 13:30 – 15:30 UK/EU',
      bestDaysOfWeek: ['Tuesday', 'Wednesday', 'Thursday', 'Monday'],
      uploadLeadTimeNote:
        'Publishing 2 hours before US East Coast morning work hours catches both UK/EU afternoon learners and US workday searchers.',
      reasoning:
        'B2B tech, AI tools, and finance education viewers search solutions primarily Tuesday–Thursday during workdays; Fridays see ~15–20% softer B2B CTR.',
    };
  }

  return {
    nicheCategory: bucket,
    format: 'long',
    studioTimezone: tz,
    primaryWindowLocal: '14:30 – 17:00 WAT (Upload Unlisted by 12:30 WAT)',
    secondaryWindowLocal: '10:30 – 12:30 WAT (Weekend discovery)',
    targetAudienceWindow: '09:30 – 12:00 US EST & 14:30 – 17:00 UK/EU/Africa',
    bestDaysOfWeek: ['Wednesday', 'Thursday', 'Saturday', 'Sunday'],
    uploadLeadTimeNote:
      'Upload 2 hours ahead as Unlisted, verify 1080p stream + SRT captions + custom thumbnail crispness, then schedule Public.',
    reasoning:
      'Science, documentary, and universal education channels perform consistently mid-week through Sunday afternoon.',
  };
}

export function getYouTubeAlgorithmPlaybook(params: {
  niche: string;
  nicheStyle?: string;
  region?: string;
  format?: 'long' | 'short';
  studioTimezone?: string;
}): YouTubeAlgorithmPlaybook {
  const format = params.format || 'long';
  const bucket = detectNicheBucket(params.niche, params.nicheStyle);
  const postingWindow = getYouTubePostingSchedule({
    niche: params.niche,
    nicheStyle: params.nicheStyle,
    region: params.region,
    format,
    studioTimezone: params.studioTimezone,
  });

  const isAnim = bucket === 'animation' || bucket === 'folktale';

  return {
    nicheSummary: isAnim
      ? 'Visual Storytelling & Animation: YouTube prioritizes first-3-second curiosity, scene variety every 4–7s, and binge-worthy end-screen handoffs.'
      : 'Evergreen Educational Faceless Channel: YouTube rewards high search/browse alignment, visual pattern interrupts every 6–10s (never static dark frames), and practical viewer takeaways.',
    postingWindow,
    discoveryEngines: [
      {
        surface: 'Browse & Home Feed (Primary Scale Engine)',
        primarySignals: [
          'Click-Through Rate (CTR) from Thumbnail + Title clarity',
          'First 30-second retention above 65–70% (proves title promise was kept)',
          'Average Percentage Viewed & viewer satisfaction surveys',
        ],
        creatorAction:
          'Never reuse the same thumbnail visual or dark background. Lead Scene 1 with visual motion matching the title claim within 3 seconds.',
      },
      {
        surface: 'Suggested & Up Next (Binge Session Multiplier)',
        primarySignals: [
          'Session Watch Time (does the viewer watch a 2nd video from your channel?)',
          'Topic & Series continuity across episodes',
        ],
        creatorAction:
          'End every script with a 1-sentence bridge into a related topic on your channel and add a matching End-Screen video card.',
      },
      {
        surface: 'YouTube Search (Evergreen Multi-Year Traffic)',
        primarySignals: [
          'Spoken keywords verified via synchronized SRT captions + Voice narration',
          'Clear problem-solution title + structured Timestamp Chapters',
        ],
        creatorAction:
          'Include the exact search phrase naturally in the first 15 seconds of voice narration AND upload the `.srt` subtitle track.',
      },
      {
        surface: 'YouTube Shorts Feed (Rapid Discovery Funnel)',
        primarySignals: [
          'Viewed vs Swiped-Away ratio (target 70%+ Viewed in first 1.5s)',
          'Watch Duration & Re-watch / Seamless Loop (>95–105% retention)',
        ],
        creatorAction:
          'Zero slow intros on Shorts. Start mid-action or with a bold visual contrast card on frame 1 and end on a punchy loop back to the hook.',
      },
    ],
    retentionBlueprint: {
      first3SecondsRule: isAnim
        ? 'Open with dramatic character conflict or glowing mystery frame + immediate story stakes in the first sentence.'
        : 'Open with a sharp visual contrast card (Before/After, Myth/Truth, or bold stat) and challenge a common habit in sentence 1.',
      first30SecondsRule:
        'Confirm the viewer clicked the right video, raise one open question that pays off near Scene 4+, and switch scene layout by second 12.',
      patternInterruptCadence:
        'Switch composition layout every scene (Hero Card -> Split Comparison -> Workflow Diagram -> Stat Spotlight -> Story Illustration -> Checklist) with distinct color temperatures and zoom directions.',
      endScreenBingeRule:
        'Reserve the final 8 seconds for an active curiosity bridge to a companion video instead of saying "thanks for watching, bye".',
    },
    packagingRules: {
      thumbnailComposition:
        'Use maximum 3 visual elements (1 high-contrast graphic/scene focal point, 1 bold 2–4 word overlay badge, 1 clean gradient atmosphere). Test crisp readability at 168px mobile width.',
      titleFormula: isAnim
        ? 'Curiosity Story Arc: [Character/Mystery] + [Unexpected Turn or Stakes] (45–58 chars so mobile doesn’t truncate).'
        : 'Outcome + Curiosity Gap: [Specific Free Tool / Habit / Hidden System] + [Measurable Result Without Pain].',
      pinnedCommentPrompt: isAnim
        ? 'Pin a story question: "What moral or twist stood out most in this episode, and which legend should we animate next?"'
        : 'Pin a practical poll/question: "Which step or tool from today’s breakdown are you testing first? Reply below and I’ll share the next template."',
      captionsAndMetadata:
        'Always upload the included `.srt` captions (YouTube indexes spoken caption text for search), paste Timestamp Chapters cleanly in Description, and pick the matching category.',
      audienceSettingGuidance: isAnim
        ? 'Choose "No, it is not made for kids" for teen/family/all-ages storytelling & educational animation (preserves comments, notifications, and personalized ad RPM). Only pick "Made for kids" if strictly designed for young children under 13.'
        : 'Select "No, it is not made for kids" so full comments, notifications, and standard monetization features stay active.',
    },
    antiRepetitionChecklist: [
      'Rotate Narrative Framework daily (Story Parable -> Myth vs Reality -> Architecture Breakdown -> Before/After Case -> Timeline Evolution).',
      'Never stack two identical dark scenes back-to-back — alternate Split Comparison, Diagrams, Illustrated Story, Stat Spotlight, and Daylight cards.',
      'Check Download Centre filter weekly to ensure every episode keeps fresh hooks and non-overlapping topics.',
    ],
  };
}
