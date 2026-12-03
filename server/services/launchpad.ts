import { Resvg } from '@resvg/resvg-js';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import fs from 'fs';
import path from 'path';
import { db, STORAGE_PATHS } from '../db.js';
import { assertProviderQuotaAvailable, recordProviderUsageEvent } from './quota.js';

export interface BrandBible {
  niche: string;
  brandTagline: string;
  visualArtDirection: string;
  colorPalette: {
    primary: string;
    secondary: string;
    background: string;
    accent: string;
  };
  narratorVoice: 'Charon' | 'Puck' | 'Kore' | 'Fenrir' | 'Zephyr';
  narratorTone: string;
  evergreenPillars: Array<{
    key: string;
    name: string;
    description: string;
  }>;
  safetyAndMonetizationRules: string[];
  recommendedCategoryId: string;
  recommendedCategoryName: string;
}

export interface StudioChecklistItem {
  id: string;
  studioTab: 'Branding' | 'Basic Info' | 'Channel & Upload Defaults' | 'Feature Eligibility';
  title: string;
  instruction: string;
  copyFieldLabel?: string;
  copyValue?: string;
  completed: boolean;
}

export interface LaunchpadKit {
  channelId: string;
  channelName: string;
  niche: string;
  generatedAt: string;
  brandBible: BrandBible;
  identityAndSeo: {
    handleSuggestions: string[];
    seoDescription: string;
    channelKeywords: string;
    disclaimerLine: string;
  };
  uploadDefaults: {
    madeForKids: false;
    categoryId: string;
    categoryName: string;
    defaultLanguage: string;
    commentsPolicy: string;
    syntheticMediaDisclosure: boolean;
    watermarkDisplayTime: 'Entire video';
  };
  brandingAssets: {
    profilePngUrl: string;
    profileSize: '800x800';
    bannerPngUrl: string;
    bannerSize: '2048x1152';
    watermarkPngUrl: string;
    watermarkSize: '150x150';
    generatedFilesOnDisk: boolean;
  };
  checklist: StudioChecklistItem[];
}

export interface BrandPresetDefinition {
  id: string;
  name: string;
  niche: string;
  description: string;
  voiceName: 'Charon' | 'Puck' | 'Kore' | 'Fenrir' | 'Zephyr';
  primaryColor: string;
  secondaryColor: string;
  categoryId: string;
  categoryName: string;
  tagline: string;
  pillars: Array<{ key: string; name: string; description: string }>;
  safetyRules: string[];
}

export const PRELOADED_BRAND_PRESETS: BrandPresetDefinition[] = [
  {
    id: 'preset-wealth-mechanics',
    name: 'Wealth Mechanics',
    niche: 'Finance, Wealth Mechanics & Economic Storytelling',
    description:
      'Timeless financial mechanics, compounding math, economic case studies, and risk management explained visually in USD ($).',
    voiceName: 'Kore',
    primaryColor: '#F59E0B',
    secondaryColor: '#10B981',
    categoryId: '27',
    categoryName: 'Education',
    tagline: 'Money Math, Leverage & Risk Explained',
    pillars: [
      { key: 'pillar_1', name: 'Wealth Mechanics & Money Math', description: 'Compound interest, inflation, net worth milestones, exponential math.' },
      { key: 'pillar_2', name: 'Business Case Studies & Economics', description: 'How trillion-dollar companies, monopolies, and dynasties build or lose fortunes.' },
      { key: 'pillar_3', name: 'Making Money & Income Systems', description: 'Scalable business models, high-income skills, digital leverage, unit economics.' },
      { key: 'pillar_4', name: 'Saving & Investing Principles', description: 'Asset allocation, dollar-cost averaging, dividend snowballs, emergency funds.' },
      { key: 'pillar_5', name: 'Risk Analysis & Wealth Management', description: 'Asymmetric risk vs. reward, avoiding financial ruin, debt traps, psychology.' },
    ],
    safetyRules: [
      'Never recommend specific stock tickers or crypto tokens to buy or sell.',
      'Never guarantee investment returns, passive income, or get-rich-quick timelines.',
      'Include educational-only YMYL disclaimer and frame examples in transparent USD ($).',
    ],
  },
  {
    id: 'preset-tech-explained',
    name: 'TECH EXPLAINED',
    niche: 'Future Tech, Smartphones, AI Tools & Cybersecurity',
    description:
      'Any technology explained simply — breaking down future hardware, AI systems, apps, and online security into crystal-clear visuals.',
    voiceName: 'Charon',
    primaryColor: '#3B82F6',
    secondaryColor: '#25D6CB',
    categoryId: '28',
    categoryName: 'Science & Technology',
    tagline: 'Any Technology, Explained Simply',
    pillars: [
      { key: 'pillar_1', name: 'AI Systems & Practical Tools', description: 'How real AI architectures and free tools work day-to-day.' },
      { key: 'pillar_2', name: 'Hardware & Chip Engineering', description: 'Smartphones, batteries, silicon, and emerging consumer hardware teardowns.' },
      { key: 'pillar_3', name: 'Cybersecurity & Privacy Mechanics', description: 'Scam prevention, encryption, passwordless auth, and digital safety.' },
      { key: 'pillar_4', name: 'Software & Cloud Infrastructure', description: 'How everyday apps, networks, and cloud engines actually operate.' },
      { key: 'pillar_5', name: 'Future Tech & Discoveries', description: 'Robotics, energy storage, quantum computing, and verified breakthroughs.' },
    ],
    safetyRules: [
      'Cite verifiable technical facts only — never invent specs, benchmarks, or release dates.',
      'Avoid unsafe hacking instructions; frame cybersecurity strictly around defense and education.',
      'Disclose AI narration/visual synthesis when generating illustrative tech diagrams.',
    ],
  },
  {
    id: 'preset-ai-side-hustle-lab',
    name: 'AI SIDE HUSTLE LAB',
    niche: 'AI Workflows, Automation Systems & Digital Freelance Skills',
    description:
      'Practical AI workflow systems, automation pipelines, and digital service skills for creators, builders, and solo operators.',
    voiceName: 'Puck',
    primaryColor: '#8B5CF6',
    secondaryColor: '#25D6CB',
    categoryId: '27',
    categoryName: 'Education',
    tagline: 'Repeatable AI Workflows & Automation',
    pillars: [
      { key: 'pillar_1', name: 'Zero-Cost AI Productivity Workflows', description: 'Automating research, docs, and client deliverables with free tools.' },
      { key: 'pillar_2', name: 'No-Code & API Automation Blueprints', description: 'Connecting forms, spreadsheets, webhooks, and AI agents cleanly.' },
      { key: 'pillar_3', name: 'High-Value Freelance Service Systems', description: 'Productized video, design, and operations workflows.' },
      { key: 'pillar_4', name: 'Tool Stack Comparisons & Audits', description: 'Side-by-side workflow speed and cost breakdowns.' },
      { key: 'pillar_5', name: 'Mistakes & Client Retention Playbooks', description: 'Avoiding low-quality AI spam and building durable client trust.' },
    ],
    safetyRules: [
      'Never promise guaranteed monthly income or effortless overnight earnings.',
      'Focus on real tool demonstrations, honest time savings, and verifiable unit economics.',
      'Never encourage spam automation or YouTube policy violations.',
    ],
  },
];

function escapeXml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function matchYouTubeCategoryForNiche(niche: string): { id: string; name: string } {
  const n = niche.toLowerCase();
  if (n.includes('gaming') || n.includes('game') || n.includes('esports')) {
    return { id: '20', name: 'Gaming' };
  }
  if (n.includes('tech') || n.includes('software') || n.includes('ai') || n.includes('science') || n.includes('space')) {
    return { id: '28', name: 'Science & Technology' };
  }
  if (n.includes('fitness') || n.includes('workout') || n.includes('sport') || n.includes('gym')) {
    return { id: '17', name: 'Sports' };
  }
  if (n.includes('music') || n.includes('audio') || n.includes('beat')) {
    return { id: '10', name: 'Music' };
  }
  if (n.includes('film') || n.includes('animation') || n.includes('cartoon') || n.includes('story')) {
    return { id: '1', name: 'Film & Animation' };
  }
  if (n.includes('travel') || n.includes('history') || n.includes('culture')) {
    return { id: '27', name: 'Education' };
  }
  if (n.includes('comedy') || n.includes('entertainment')) {
    return { id: '24', name: 'Entertainment' };
  }
  return { id: '27', name: 'Education' };
}

function sanitizeHandleCandidate(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9]/g, '');
  if (!cleaned) return '@CreatorStudioHQ';
  return `@${cleaned.slice(0, 26)}`;
}

function buildFallbackHandles(channelName: string, niche: string): string[] {
  const base = channelName.replace(/[^a-zA-Z0-9\s]/g, '').trim().split(/\s+/).filter(Boolean);
  const joined = base.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join('') || 'Creator';
  const firstWord = base[0] ? base[0].charAt(0).toUpperCase() + base[0].slice(1) : joined;
  const nicheWord =
    niche
      .replace(/[^a-zA-Z0-9\s]/g, '')
      .trim()
      .split(/\s+/)[0] || 'Lab';
  const nw = nicheWord.charAt(0).toUpperCase() + nicheWord.slice(1);

  const candidates = [
    joined,
    `${joined}HQ`,
    `${joined}Lab`,
    `${firstWord}${nw}`,
    `The${joined}`,
    `${joined}Studio`,
  ].map(sanitizeHandleCandidate);

  return Array.from(new Set(candidates)).slice(0, 5);
}

function getGeminiClientOptional(): GoogleGenAI | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) return null;
  return new GoogleGenAI({
    apiKey: key,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function renderMonogramAndShape(name: string, niche: string): { initials: string; motif: 'bars' | 'spark' | 'shield' | 'bolt' } {
  const words = name.replace(/[^a-zA-Z0-9\s]/g, '').trim().split(/\s+/).filter(Boolean);
  const initials =
    words.length >= 2
      ? `${words[0][0]}${words[1][0]}`.toUpperCase()
      : (words[0] || 'YT').slice(0, 2).toUpperCase();
  const low = `${name} ${niche}`.toLowerCase();
  if (low.includes('wealth') || low.includes('finance') || low.includes('money')) return { initials, motif: 'bars' };
  if (low.includes('tech') || low.includes('ai') || low.includes('cyber')) return { initials, motif: 'bolt' };
  if (low.includes('health') || low.includes('fitness') || low.includes('risk')) return { initials, motif: 'shield' };
  return { initials, motif: 'spark' };
}

export function generateBrandingPngAssets(opts: {
  channelId: string;
  channelName: string;
  niche: string;
  tagline: string;
  cadenceLabel: string;
  primaryColor: string;
  secondaryColor: string;
}): {
  profilePath: string;
  bannerPath: string;
  watermarkPath: string;
  profileUrl: string;
  bannerUrl: string;
  watermarkUrl: string;
} {
  const dir = path.join(STORAGE_PATHS.channels, opts.channelId);
  fs.mkdirSync(dir, { recursive: true });

  const { initials, motif } = renderMonogramAndShape(opts.channelName, opts.niche);
  const p = opts.primaryColor || '#3B82F6';
  const s = opts.secondaryColor || '#10B981';

  const motifSvg =
    motif === 'bars'
      ? `<rect x="250" y="470" width="60" height="120" rx="12" fill="${s}" opacity="0.9"/>
         <rect x="335" y="400" width="60" height="190" rx="12" fill="${p}"/>
         <rect x="420" y="310" width="60" height="280" rx="12" fill="${s}"/>
         <rect x="505" y="210" width="60" height="380" rx="12" fill="#FFFFFF"/>`
      : motif === 'bolt'
        ? `<polygon points="430,170 280,420 395,420 360,630 530,365 415,365" fill="#FFFFFF"/>`
        : motif === 'shield'
          ? `<path d="M400 180 L570 255 V420 C570 535 495 605 400 640 C305 605 230 535 230 420 V255 Z" fill="none" stroke="#FFFFFF" stroke-width="26"/>`
          : `<circle cx="400" cy="400" r="190" fill="none" stroke="#FFFFFF" stroke-width="20" opacity="0.35"/>`;

  // 1. 800x800 Profile Picture (exceeds YouTube 98x98 minimum, sharp at 98px & 800px)
  const profileSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800" viewBox="0 0 800 800">
    <defs>
      <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#09090B"/>
        <stop offset="100%" stop-color="#18181B"/>
      </linearGradient>
      <radialGradient id="glow" cx="50%" cy="40%" r="60%">
        <stop offset="0%" stop-color="${p}" stop-opacity="0.45"/>
        <stop offset="100%" stop-color="#09090B" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="800" height="800" fill="url(#bg)"/>
    <rect width="800" height="800" fill="url(#glow)"/>
    <circle cx="400" cy="400" r="336" fill="none" stroke="${p}" stroke-width="14" opacity="0.75"/>
    <circle cx="400" cy="400" r="298" fill="none" stroke="${s}" stroke-width="6" opacity="0.45"/>
    ${motifSvg}
    <text x="400" y="455" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-weight="800" font-size="220" letter-spacing="8" fill="#FFFFFF" opacity="0.96">${escapeXml(initials)}</text>
    <rect x="240" y="645" width="320" height="8" rx="4" fill="${s}"/>
  </svg>`;

  // 2. 2048x1152 Channel Banner (Centered inside YouTube safe zone 1235x338 -> x:406..1641, y:407..745)
  const safeName = opts.channelName.slice(0, 34);
  const safeTagline = opts.tagline.slice(0, 56);
  const safeCadence = opts.cadenceLabel.slice(0, 48);
  const bannerSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="2048" height="1152" viewBox="0 0 2048 1152">
    <defs>
      <linearGradient id="bannerBg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#07090F"/>
        <stop offset="55%" stop-color="#111625"/>
        <stop offset="100%" stop-color="#090B12"/>
      </linearGradient>
      <radialGradient id="orbLeft" cx="25%" cy="50%" r="45%">
        <stop offset="0%" stop-color="${p}" stop-opacity="0.32"/>
        <stop offset="100%" stop-color="#07090F" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="orbRight" cx="75%" cy="50%" r="45%">
        <stop offset="0%" stop-color="${s}" stop-opacity="0.28"/>
        <stop offset="100%" stop-color="#07090F" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="2048" height="1152" fill="url(#bannerBg)"/>
    <rect width="2048" height="1152" fill="url(#orbLeft)"/>
    <rect width="2048" height="1152" fill="url(#orbRight)"/>
    <!-- Subtle architectural grid lines -->
    <line x1="0" y1="407" x2="2048" y2="407" stroke="#FFFFFF" stroke-opacity="0.06" stroke-width="2"/>
    <line x1="0" y1="745" x2="2048" y2="745" stroke="#FFFFFF" stroke-opacity="0.06" stroke-width="2"/>
    <!-- Mobile/Desktop Safe Zone Container (1235x338 centered) -->
    <rect x="436" y="427" width="1176" height="298" rx="24" fill="#0B0E18" fill-opacity="0.72" stroke="${p}" stroke-opacity="0.45" stroke-width="3"/>
    <rect x="466" y="457" width="10" height="238" rx="5" fill="${s}"/>
    <text x="1024" y="548" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-weight="800" font-size="76" letter-spacing="3" fill="#FFFFFF">${escapeXml(safeName.toUpperCase())}</text>
    <text x="1024" y="616" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-weight="600" font-size="32" fill="${s}">${escapeXml(safeTagline)}</text>
    <text x="1024" y="676" text-anchor="middle" font-family="DejaVu Sans Mono, monospace" font-weight="600" font-size="24" fill="#CBD5E1">${escapeXml(safeCadence)}</text>
  </svg>`;

  // 3. 150x150 Transparent Video Watermark ("Entire video" display time)
  const watermarkSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="150" height="150" viewBox="0 0 150 150">
    <rect x="10" y="10" width="130" height="130" rx="28" fill="#09090B" fill-opacity="0.78" stroke="${p}" stroke-width="6"/>
    <text x="75" y="84" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-weight="800" font-size="48" fill="#FFFFFF">${escapeXml(initials)}</text>
    <rect x="28" y="104" width="94" height="22" rx="6" fill="${p}"/>
    <text x="75" y="119" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-weight="700" font-size="13" fill="#09090B">SUBSCRIBE</text>
  </svg>`;

  const profilePath = path.join(dir, 'profile_800x800.png');
  const bannerPath = path.join(dir, 'banner_2048x1152.png');
  const watermarkPath = path.join(dir, 'watermark_150x150.png');

  fs.writeFileSync(profilePath, new Resvg(profileSvg, { fitTo: { mode: 'width', value: 800 } }).render().asPng());
  fs.writeFileSync(bannerPath, new Resvg(bannerSvg, { fitTo: { mode: 'width', value: 2048 } }).render().asPng());
  fs.writeFileSync(
    watermarkPath,
    new Resvg(watermarkSvg, { background: 'rgba(0,0,0,0)', fitTo: { mode: 'width', value: 150 } }).render().asPng()
  );

  const v = Date.now();
  return {
    profilePath,
    bannerPath,
    watermarkPath,
    profileUrl: `/api/channels/${opts.channelId}/branding/profile?v=${v}`,
    bannerUrl: `/api/channels/${opts.channelId}/branding/banner?v=${v}`,
    watermarkUrl: `/api/channels/${opts.channelId}/branding/watermark?v=${v}`,
  };
}

export async function generateBrandBibleAndLaunchpadKit(opts: {
  channelId: string;
  workspaceId: string;
}): Promise<LaunchpadKit> {
  const channel = db
    .prepare('SELECT * FROM channels WHERE id = ? AND workspace_id = ?')
    .get(opts.channelId, opts.workspaceId) as
    | {
        id: string;
        name: string;
        niche: string;
        description: string;
        target_audience: string;
        language: string;
        primary_color: string;
        secondary_color: string;
        voice_name: string;
        voice_tone: string;
        visual_style: string;
        long_per_week: number;
        shorts_per_week: number;
        launchpad_kit_json?: string;
      }
    | undefined;

  if (!channel) {
    throw new Error('Channel not found in active workspace.');
  }

  const matchedCat = matchYouTubeCategoryForNiche(channel.niche);
  const preset = PRELOADED_BRAND_PRESETS.find(
    (p) =>
      channel.name.toLowerCase().includes(p.name.toLowerCase()) ||
      (p.id === 'preset-wealth-mechanics' && channel.id === 'ch-finance-wealth')
  );

  let brandBible: BrandBible = {
    niche: channel.niche,
    brandTagline: preset?.tagline || `${channel.name} — Original Visual Explainers`,
    visualArtDirection: channel.visual_style || 'Clean high-contrast visual diagrams, dynamic motion graphics, zero black frames',
    colorPalette: {
      primary: preset?.primaryColor || channel.primary_color || '#3B82F6',
      secondary: preset?.secondaryColor || channel.secondary_color || '#10B981',
      background: '#09090B',
      accent: '#F59E0B',
    },
    narratorVoice: (preset?.voiceName || channel.voice_name || 'Charon') as BrandBible['narratorVoice'],
    narratorTone: channel.voice_tone || 'Clear, engaging educator',
    evergreenPillars:
      preset?.pillars || [
        { key: 'pillar_1', name: 'Core Mechanics & Fundamentals', description: `Foundational laws and how-it-works guides in ${channel.niche}.` },
        { key: 'pillar_2', name: 'Deep Case Studies & History', description: `Real-world breakthroughs, turning points, and icons in ${channel.niche}.` },
        { key: 'pillar_3', name: 'Systems, Frameworks & Skills', description: `Step-by-step repeatable playbooks viewers can apply immediately.` },
        { key: 'pillar_4', name: 'Myth vs Reality Breakdowns', description: `Counterintuitive truths and common mistakes beginners make.` },
        { key: 'pillar_5', name: 'Risk, Longevity & Mastery', description: `Avoiding costly pitfalls and building long-term results.` },
      ],
    safetyAndMonetizationRules:
      preset?.safetyRules || [
        'Use 100% original educational narration and commentary (no reused clips without transformation).',
        'Never make fabricated statistical claims or guaranteed financial/health outcomes.',
        'Keep language advertiser-friendly and disclose synthetic media where applicable.',
      ],
    recommendedCategoryId: preset?.categoryId || matchedCat.id,
    recommendedCategoryName: preset?.categoryName || matchedCat.name,
  };

  let handleSuggestions = buildFallbackHandles(channel.name, channel.niche);
  let disclaimerLine =
    channel.niche.toLowerCase().includes('finance') || channel.niche.toLowerCase().includes('wealth')
      ? 'Disclaimer: Educational and informational content only. Not financial, legal, or investment advice.'
      : 'Disclaimer: For educational and informational purposes only.';
  let seoDescription = `${channel.description || `${channel.name} explores ${channel.niche}.`}\n\nNew uploads: ${channel.shorts_per_week} Shorts + ${channel.long_per_week} Deep-Dive episodes every week.\n\n${disclaimerLine}`;
  let channelKeywords = [
    channel.name,
    ...channel.niche
      .split(/[,&]+/)
      .map((s) => s.trim())
      .filter(Boolean),
    'YouTube automation',
    'explainer',
    'deep dive',
  ]
    .slice(0, 16)
    .join(', ');

  const ai = getGeminiClientOptional();
  if (ai) {
    try {
      assertProviderQuotaAvailable('pq-gemini-text', { estimatedSpendUsd: 0.002 });
      const resp = await ai.models.generateContent({
        model: process.env.GEMINI_FREE_MODEL?.trim() || 'gemini-4-hydrogen',
        contents: `Create a complete YouTube Studio Launchpad Kit & Brand Bible for this channel:
Channel Name: ${channel.name}
Niche: ${channel.niche}
Target Audience: ${channel.target_audience}
Existing Description: ${channel.description}
Upload Cadence: ${channel.shorts_per_week} Shorts/week + ${channel.long_per_week} Long-Form/week

Rules:
- "handleSuggestions": 5 clean, memorable @Handles starting with "@" (NO random trailing numbers or underscores).
- "seoDescription": Search-optimized About description (120-200 words) with clear viewer promise, upload schedule, and niche-appropriate educational/YMYL disclaimer.
- "channelKeywords": 15-18 comma-separated high-search channel keywords for YouTube Studio Settings.
- "brandTagline": 4-7 words ideal for the 2048x1152 channel banner center safe zone.
- "evergreenPillars": Exactly 5 evergreen sub-pillars for this exact niche.
- "safetyAndMonetizationRules": 3 concrete YouTube Partner Program & YMYL compliance rules tailored to this niche.`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              brandTagline: { type: Type.STRING },
              visualArtDirection: { type: Type.STRING },
              handleSuggestions: { type: Type.ARRAY, items: { type: Type.STRING } },
              seoDescription: { type: Type.STRING },
              channelKeywords: { type: Type.STRING },
              disclaimerLine: { type: Type.STRING },
              evergreenPillars: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    key: { type: Type.STRING },
                    name: { type: Type.STRING },
                    description: { type: Type.STRING },
                  },
                  required: ['key', 'name', 'description'],
                },
              },
              safetyAndMonetizationRules: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: [
              'brandTagline',
              'visualArtDirection',
              'handleSuggestions',
              'seoDescription',
              'channelKeywords',
              'disclaimerLine',
              'evergreenPillars',
              'safetyAndMonetizationRules',
            ],
          },
        },
      });
      recordProviderUsageEvent({
        providerId: 'pq-gemini-text',
        provider: 'google-gemini',
        model: process.env.GEMINI_FREE_MODEL?.trim() || 'gemini-4-hydrogen',
        operation: 'youtube_studio_launchpad_kit',
        requestsDelta: 1,
        tokensUsed: resp.usageMetadata?.totalTokenCount || 850,
        status: 'ok',
      });
      const parsed = JSON.parse(resp.text || '{}') as {
        brandTagline?: string;
        visualArtDirection?: string;
        handleSuggestions?: string[];
        seoDescription?: string;
        channelKeywords?: string;
        disclaimerLine?: string;
        evergreenPillars?: BrandBible['evergreenPillars'];
        safetyAndMonetizationRules?: string[];
      };

      if (parsed.brandTagline) brandBible.brandTagline = parsed.brandTagline.trim();
      if (parsed.visualArtDirection) brandBible.visualArtDirection = parsed.visualArtDirection.trim();
      if (Array.isArray(parsed.evergreenPillars) && parsed.evergreenPillars.length >= 3) {
        brandBible.evergreenPillars = parsed.evergreenPillars.slice(0, 5);
      }
      if (Array.isArray(parsed.safetyAndMonetizationRules) && parsed.safetyAndMonetizationRules.length > 0) {
        brandBible.safetyAndMonetizationRules = parsed.safetyAndMonetizationRules.slice(0, 5);
      }
      if (Array.isArray(parsed.handleSuggestions) && parsed.handleSuggestions.length > 0) {
        handleSuggestions = parsed.handleSuggestions
          .map((h) => sanitizeHandleCandidate(h))
          .filter(Boolean)
          .slice(0, 5);
      }
      if (parsed.seoDescription) seoDescription = parsed.seoDescription.trim();
      if (parsed.channelKeywords) channelKeywords = parsed.channelKeywords.trim();
      if (parsed.disclaimerLine) disclaimerLine = parsed.disclaimerLine.trim();
    } catch {
      // Fall back cleanly to deterministic niche Launchpad Kit above
    }
  }

  const assets = generateBrandingPngAssets({
    channelId: channel.id,
    channelName: channel.name,
    niche: channel.niche,
    tagline: brandBible.brandTagline,
    cadenceLabel: `${channel.shorts_per_week} Shorts + ${channel.long_per_week} Long Weekly`,
    primaryColor: brandBible.colorPalette.primary,
    secondaryColor: brandBible.colorPalette.secondary,
  });

  // Preserve previous checklist checked flags if regenerating
  let prevCompleted = new Set<string>();
  try {
    const prev = JSON.parse(channel.launchpad_kit_json || '{}') as Partial<LaunchpadKit>;
    for (const item of prev.checklist || []) {
      if (item.completed) prevCompleted.add(item.id);
    }
  } catch {
    // ignore
  }

  const checklist: StudioChecklistItem[] = [
    {
      id: 'chk-profile-pic',
      studioTab: 'Branding',
      title: 'Upload Profile Picture (800x800 PNG)',
      instruction: 'Open YouTube Studio -> Customisation -> Branding -> Picture -> Upload profile_800x800.png.',
      copyFieldLabel: 'Asset Spec',
      copyValue: '800x800 PNG (exceeds 98x98 min)',
      completed: prevCompleted.has('chk-profile-pic'),
    },
    {
      id: 'chk-banner',
      studioTab: 'Branding',
      title: 'Upload Channel Banner (2048x1152 PNG)',
      instruction: 'Open YouTube Studio -> Customisation -> Branding -> Banner image -> Upload banner_2048x1152.png (safe-zone centered).',
      copyFieldLabel: 'Safe-Zone Spec',
      copyValue: '2048x1152 PNG (1235x338 text safe zone)',
      completed: prevCompleted.has('chk-banner'),
    },
    {
      id: 'chk-watermark',
      studioTab: 'Branding',
      title: 'Upload Video Watermark & Set "Entire video"',
      instruction: 'In Customisation -> Branding -> Video watermark -> Upload watermark_150x150.png -> Select display time: "Entire video".',
      copyFieldLabel: 'Display Time',
      copyValue: 'Entire video',
      completed: prevCompleted.has('chk-watermark'),
    },
    {
      id: 'chk-handle',
      studioTab: 'Basic Info',
      title: 'Set Channel Name & Clean @Handle',
      instruction: 'Go to Customisation -> Basic info -> Paste your brand name and pick one of the 5 clean @Handle suggestions.',
      copyFieldLabel: 'Top Handle',
      copyValue: handleSuggestions[0] || '@ChannelStudio',
      completed: prevCompleted.has('chk-handle'),
    },
    {
      id: 'chk-description',
      studioTab: 'Basic Info',
      title: 'Paste SEO Description & Niche Disclaimer',
      instruction: 'In Customisation -> Basic info -> Description -> Paste the SEO-optimized channel summary with built-in disclaimer.',
      copyFieldLabel: 'SEO Description',
      copyValue: seoDescription,
      completed: prevCompleted.has('chk-description'),
    },
    {
      id: 'chk-keywords',
      studioTab: 'Channel & Upload Defaults',
      title: 'Add Channel Keywords & Audience Defaults',
      instruction: `Go to Settings -> Channel -> Basic info -> Paste keywords. Under Advanced settings, select "No, set this channel as not made for kids".`,
      copyFieldLabel: 'Channel Keywords',
      copyValue: channelKeywords,
      completed: prevCompleted.has('chk-keywords'),
    },
    {
      id: 'chk-upload-category',
      studioTab: 'Channel & Upload Defaults',
      title: `Set Upload Default Category (${brandBible.recommendedCategoryName})`,
      instruction: `Go to Settings -> Upload defaults -> Advanced settings -> Set Category to "${brandBible.recommendedCategoryName}" (ID ${brandBible.recommendedCategoryId}) & Video Language "${channel.language || 'English'}".`,
      copyFieldLabel: 'Category',
      copyValue: `${brandBible.recommendedCategoryName} (ID ${brandBible.recommendedCategoryId})`,
      completed: prevCompleted.has('chk-upload-category'),
    },
    {
      id: 'chk-features',
      studioTab: 'Feature Eligibility',
      title: 'Verify Phone for Intermediate & Advanced Features',
      instruction: 'Go to Settings -> Channel -> Feature eligibility -> Verify phone number to unlock custom thumbnails, 15+ min uploads, and higher daily API upload limits.',
      copyFieldLabel: 'Required For',
      copyValue: 'Custom Thumbnails + Videos > 15m',
      completed: prevCompleted.has('chk-features'),
    },
  ];

  const kit: LaunchpadKit = {
    channelId: channel.id,
    channelName: channel.name,
    niche: channel.niche,
    generatedAt: new Date().toISOString(),
    brandBible,
    identityAndSeo: {
      handleSuggestions,
      seoDescription,
      channelKeywords,
      disclaimerLine,
    },
    uploadDefaults: {
      madeForKids: false,
      categoryId: brandBible.recommendedCategoryId,
      categoryName: brandBible.recommendedCategoryName,
      defaultLanguage: channel.language || 'English',
      commentsPolicy: 'Hold potentially inappropriate comments for review',
      syntheticMediaDisclosure: true,
      watermarkDisplayTime: 'Entire video',
    },
    brandingAssets: {
      profilePngUrl: assets.profileUrl,
      profileSize: '800x800',
      bannerPngUrl: assets.bannerUrl,
      bannerSize: '2048x1152',
      watermarkPngUrl: assets.watermarkUrl,
      watermarkSize: '150x150',
      generatedFilesOnDisk: true,
    },
    checklist,
  };

  db.prepare(
    `UPDATE channels
     SET logo_url = ?,
         banner_url = ?,
         watermark_url = ?,
         brand_bible_json = ?,
         launchpad_kit_json = ?,
         updated_at = datetime('now')
     WHERE id = ? AND workspace_id = ?`
  ).run(
    assets.profileUrl,
    assets.bannerUrl,
    assets.watermarkUrl,
    JSON.stringify(brandBible),
    JSON.stringify(kit),
    channel.id,
    opts.workspaceId
  );

  return kit;
}

export function getOrParseLaunchpadKit(channelId: string, workspaceId: string): LaunchpadKit | null {
  const row = db
    .prepare('SELECT launchpad_kit_json FROM channels WHERE id = ? AND workspace_id = ?')
    .get(channelId, workspaceId) as { launchpad_kit_json?: string } | undefined;
  if (!row || !row.launchpad_kit_json || row.launchpad_kit_json === '{}') return null;
  try {
    return JSON.parse(row.launchpad_kit_json) as LaunchpadKit;
  } catch {
    return null;
  }
}

export function toggleLaunchpadChecklistItem(opts: {
  channelId: string;
  workspaceId: string;
  itemId: string;
  completed: boolean;
}): LaunchpadKit {
  const kit = getOrParseLaunchpadKit(opts.channelId, opts.workspaceId);
  if (!kit) {
    throw new Error('Launchpad Kit has not been generated for this channel yet.');
  }
  kit.checklist = kit.checklist.map((item) =>
    item.id === opts.itemId ? { ...item, completed: opts.completed } : item
  );
  db.prepare(
    `UPDATE channels SET launchpad_kit_json = ?, updated_at = datetime('now') WHERE id = ? AND workspace_id = ?`
  ).run(JSON.stringify(kit), opts.channelId, opts.workspaceId);
  return kit;
}

export function resolveBrandingAssetFile(
  channelId: string,
  assetType: 'profile' | 'banner' | 'watermark'
): string | null {
  const safeId = channelId.replace(/[^a-zA-Z0-9_-]/g, '');
  const baseDir = path.resolve(STORAGE_PATHS.channels, safeId);
  const filename =
    assetType === 'profile'
      ? 'profile_800x800.png'
      : assetType === 'banner'
        ? 'banner_2048x1152.png'
        : 'watermark_150x150.png';
  const resolved = path.resolve(baseDir, filename);
  if (!resolved.startsWith(path.resolve(STORAGE_PATHS.channels) + path.sep)) {
    return null;
  }
  return fs.existsSync(resolved) ? resolved : null;
}
