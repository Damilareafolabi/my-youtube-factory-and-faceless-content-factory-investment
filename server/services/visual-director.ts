import { Resvg } from '@resvg/resvg-js';
import fs from 'fs';

export type VisualLayoutType =
  | 'hero_hook'
  | 'split_comparison'
  | 'workflow_diagram'
  | 'stat_callout'
  | 'timeline_step'
  | 'illustrated_story'
  | 'checklist_card'
  | 'editorial_spotlight'
  | 'stickman_scene';

export type VisualThemeId =
  | 'electric_cobalt'
  | 'sunrise_gold'
  | 'emerald_mint'
  | 'royal_violet'
  | 'coral_warm'
  | 'savanna_terracotta'
  | 'cosmos_aurora'
  | 'crisp_daylight'
  | 'ocean_teal'
  | 'amber_slate'
  | 'stickman_paper';

interface ThemePalette {
  id: VisualThemeId;
  bgStart: string;
  bgEnd: string;
  cardBg: string;
  cardBorder: string;
  accent: string;
  accentSoft: string;
  secondaryAccent: string;
  titleColor: string;
  bodyColor: string;
  mutedColor: string;
  isLight: boolean;
}

const THEMES: Record<VisualThemeId, ThemePalette> = {
  electric_cobalt: {
    id: 'electric_cobalt',
    bgStart: '#0F1B3D',
    bgEnd: '#1A3673',
    cardBg: '#11224D',
    cardBorder: '#3985FF',
    accent: '#3985FF',
    accentSoft: '#60A5FA',
    secondaryAccent: '#25D6CB',
    titleColor: '#FFFFFF',
    bodyColor: '#E2E8F0',
    mutedColor: '#93C5FD',
    isLight: false,
  },
  sunrise_gold: {
    id: 'sunrise_gold',
    bgStart: '#3B1D0A',
    bgEnd: '#854D0E',
    cardBg: '#422006',
    cardBorder: '#FBBF24',
    accent: '#F59E0B',
    accentSoft: '#FDE68A',
    secondaryAccent: '#FB7185',
    titleColor: '#FFFBEB',
    bodyColor: '#FEF3C7',
    mutedColor: '#FCD34D',
    isLight: false,
  },
  emerald_mint: {
    id: 'emerald_mint',
    bgStart: '#062E2B',
    bgEnd: '#0E5A52',
    cardBg: '#093B36',
    cardBorder: '#25D6CB',
    accent: '#10B981',
    accentSoft: '#6EE7B7',
    secondaryAccent: '#38BDF8',
    titleColor: '#FFFFFF',
    bodyColor: '#D1FAE5',
    mutedColor: '#5EEAD4',
    isLight: false,
  },
  royal_violet: {
    id: 'royal_violet',
    bgStart: '#1D1445',
    bgEnd: '#432889',
    cardBg: '#27195E',
    cardBorder: '#A78BFA',
    accent: '#795BFA',
    accentSoft: '#C4B5FD',
    secondaryAccent: '#25D6CB',
    titleColor: '#FFFFFF',
    bodyColor: '#EDE9FE',
    mutedColor: '#A78BFA',
    isLight: false,
  },
  coral_warm: {
    id: 'coral_warm',
    bgStart: '#43142B',
    bgEnd: '#9A2E47',
    cardBg: '#541835',
    cardBorder: '#FDA4AF',
    accent: '#FB7185',
    accentSoft: '#FECDD3',
    secondaryAccent: '#FBBF24',
    titleColor: '#FFF1F2',
    bodyColor: '#FFE4E6',
    mutedColor: '#FDA4AF',
    isLight: false,
  },
  savanna_terracotta: {
    id: 'savanna_terracotta',
    bgStart: '#5C220F',
    bgEnd: '#B45309',
    cardBg: '#4A1B0C',
    cardBorder: '#FFB86C',
    accent: '#F97316',
    accentSoft: '#FED7AA',
    secondaryAccent: '#FACC15',
    titleColor: '#FFF7ED',
    bodyColor: '#FFEDD5',
    mutedColor: '#FDBA74',
    isLight: false,
  },
  cosmos_aurora: {
    id: 'cosmos_aurora',
    bgStart: '#101329',
    bgEnd: '#1E2A68',
    cardBg: '#161D47',
    cardBorder: '#25D6CB',
    accent: '#25D6CB',
    accentSoft: '#99F6E4',
    secondaryAccent: '#795BFA',
    titleColor: '#FFFFFF',
    bodyColor: '#E0F2FE',
    mutedColor: '#67E8F9',
    isLight: false,
  },
  crisp_daylight: {
    id: 'crisp_daylight',
    bgStart: '#EEF2FF',
    bgEnd: '#E0F2FE',
    cardBg: '#FFFFFF',
    cardBorder: '#3985FF',
    accent: '#2563EB',
    accentSoft: '#DBEAFE',
    secondaryAccent: '#795BFA',
    titleColor: '#0F172A',
    bodyColor: '#334155',
    mutedColor: '#1D4ED8',
    isLight: true,
  },
  ocean_teal: {
    id: 'ocean_teal',
    bgStart: '#0C2D48',
    bgEnd: '#145DA0',
    cardBg: '#0E3A5C',
    cardBorder: '#38BDF8',
    accent: '#0EA5E9',
    accentSoft: '#BAE6FD',
    secondaryAccent: '#25D6CB',
    titleColor: '#FFFFFF',
    bodyColor: '#E0F2FE',
    mutedColor: '#7DD3FC',
    isLight: false,
  },
  amber_slate: {
    id: 'amber_slate',
    bgStart: '#1E293B',
    bgEnd: '#334155',
    cardBg: '#1E293B',
    cardBorder: '#F59E0B',
    accent: '#F59E0B',
    accentSoft: '#FDE68A',
    secondaryAccent: '#38BDF8',
    titleColor: '#F8FAFC',
    bodyColor: '#E2E8F0',
    mutedColor: '#FBBF24',
    isLight: false,
  },
  stickman_paper: {
    id: 'stickman_paper',
    bgStart: '#FAF8F2',
    bgEnd: '#EFECE2',
    cardBg: '#FFFFFF',
    cardBorder: '#18181B',
    accent: '#DC2626',
    accentSoft: '#FCA5A5',
    secondaryAccent: '#2563EB',
    titleColor: '#111827',
    bodyColor: '#374151',
    mutedColor: '#1E3A8A',
    isLight: true,
  },
};

const ALL_THEME_IDS: VisualThemeId[] = Object.keys(THEMES) as VisualThemeId[];

function escXml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function wrapLines(text: string, maxChars: number, maxLines = 3): string[] {
  const words = (text || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length <= maxChars) {
      cur = (cur + ' ' + w).trim();
    } else {
      if (cur) lines.push(cur);
      cur = w;
      if (lines.length >= maxLines) break;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  return lines.length > 0 ? lines : ['Studio Visual Frame'];
}

function isStickmanCue(haystack: string): boolean {
  const hay = haystack.toLowerCase();
  return (
    hay.includes('stickman') ||
    hay.includes('stick-figure') ||
    hay.includes('stick figure') ||
    hay.includes('whiteboard') ||
    hay.includes('2d minimalist')
  );
}

function pickPaletteForScene(opts: {
  niche: string;
  nicheStyle?: string;
  visualPrompt?: string;
  requestedTheme?: string;
  sceneNumber: number;
}): ThemePalette {
  if (opts.requestedTheme && opts.requestedTheme in THEMES) {
    return THEMES[opts.requestedTheme as VisualThemeId];
  }
  const hay = `${opts.niche} ${opts.nicheStyle || ''} ${opts.visualPrompt || ''}`.toLowerCase();
  if (isStickmanCue(hay)) {
    return THEMES.stickman_paper;
  }
  let pool: VisualThemeId[];
  if (hay.includes('folktale') || hay.includes('story')) {
    pool = ['sunrise_gold', 'savanna_terracotta', 'coral_warm', 'cosmos_aurora', 'emerald_mint'];
  } else if (hay.includes('animation') || hay.includes('cartoon')) {
    pool = ['stickman_paper', 'royal_violet', 'sunrise_gold', 'ocean_teal', 'crisp_daylight'];
  } else if (hay.includes('finance') || hay.includes('wealth')) {
    pool = ['emerald_mint', 'crisp_daylight', 'ocean_teal', 'amber_slate', 'electric_cobalt'];
  } else if (hay.includes('science') || hay.includes('space')) {
    pool = ['cosmos_aurora', 'royal_violet', 'electric_cobalt', 'crisp_daylight', 'emerald_mint'];
  } else {
    // Tech / AI / Business / Tutorials: rotate vibrant daylight + cobalt + violet + emerald + teal (NEVER flat black)
    pool = ['electric_cobalt', 'crisp_daylight', 'royal_violet', 'emerald_mint', 'ocean_teal', 'amber_slate'];
  }
  const chosenId = pool[(Math.max(1, opts.sceneNumber) - 1) % pool.length] || ALL_THEME_IDS[0];
  return THEMES[chosenId];
}

function pickLayoutForScene(opts: {
  niche: string;
  nicheStyle?: string;
  visualPrompt?: string;
  requestedLayout?: string;
  sceneNumber: number;
  totalScenes: number;
}): VisualLayoutType {
  const validLayouts: VisualLayoutType[] = [
    'hero_hook',
    'split_comparison',
    'workflow_diagram',
    'stat_callout',
    'timeline_step',
    'illustrated_story',
    'checklist_card',
    'editorial_spotlight',
    'stickman_scene',
  ];
  const hay = `${opts.niche} ${opts.nicheStyle || ''} ${opts.visualPrompt || ''}`.toLowerCase();
  if (opts.requestedLayout && validLayouts.includes(opts.requestedLayout as VisualLayoutType)) {
    return opts.requestedLayout as VisualLayoutType;
  }
  if (isStickmanCue(hay)) {
    return 'stickman_scene';
  }
  if (opts.sceneNumber === 1) return hay.includes('folktale') || hay.includes('animation') ? 'illustrated_story' : 'hero_hook';
  if (opts.sceneNumber === opts.totalScenes) return 'checklist_card';

  const pool: VisualLayoutType[] =
    hay.includes('folktale') || hay.includes('animation') || hay.includes('cartoon')
      ? ['stickman_scene', 'illustrated_story', 'split_comparison', 'timeline_step', 'editorial_spotlight', 'checklist_card']
      : ['split_comparison', 'workflow_diagram', 'stat_callout', 'timeline_step', 'checklist_card', 'editorial_spotlight'];
  return pool[(opts.sceneNumber - 1) % pool.length];
}

type StickmanPose =
  | 'shocked'
  | 'thinking'
  | 'pointing_board'
  | 'running'
  | 'desk_frustrated'
  | 'comparing_two'
  | 'celebrating'
  | 'magnifying_clue';

function pickStickmanPose(cueText: string, sceneNumber: number): StickmanPose {
  const q = cueText.toLowerCase();
  if (q.includes('shock') || q.includes('hook') || q.includes('surpris') || q.includes('secret') || q.includes('trap')) {
    return 'shocked';
  }
  if (q.includes('board') || q.includes('chart') || q.includes('explain') || q.includes('graph') || q.includes('plan')) {
    return 'pointing_board';
  }
  if (q.includes('run') || q.includes('fast') || q.includes('chase') || q.includes('rush') || q.includes('hurry')) {
    return 'running';
  }
  if (q.includes('desk') || q.includes('laptop') || q.includes('frustrat') || q.includes('tired') || q.includes('work')) {
    return 'desk_frustrated';
  }
  if (q.includes('vs') || q.includes('compar') || q.includes('choice') || q.includes('left') || q.includes('right')) {
    return 'comparing_two';
  }
  if (q.includes('win') || q.includes('celebrat') || q.includes('success') || q.includes('grow') || q.includes('trophy')) {
    return 'celebrating';
  }
  if (q.includes('clue') || q.includes('search') || q.includes('find') || q.includes('inspect') || q.includes('truth')) {
    return 'magnifying_clue';
  }
  if (q.includes('think') || q.includes('idea') || q.includes('wonder') || q.includes('why')) {
    return 'thinking';
  }
  const cycle: StickmanPose[] = [
    'shocked',
    'thinking',
    'pointing_board',
    'desk_frustrated',
    'comparing_two',
    'magnifying_clue',
    'running',
    'celebrating',
  ];
  return cycle[(Math.max(1, sceneNumber) - 1) % cycle.length];
}

function renderStickmanFigure(opts: {
  x: number;
  y: number;
  scale?: number;
  pose: StickmanPose;
  ink?: string;
  accent?: string;
  secondary?: string;
}): string {
  const s = opts.scale ?? 1;
  const ink = opts.ink || '#111827';
  const accent = opts.accent || '#DC2626';
  const sec = opts.secondary || '#2563EB';
  const sw = 10;

  let limbs = '';
  let face = '';
  let props = '';

  switch (opts.pose) {
    case 'shocked':
      face = `
        <circle cx="-13" cy="-118" r="5" fill="${ink}"/>
        <circle cx="13" cy="-118" r="5" fill="${ink}"/>
        <ellipse cx="0" cy="-96" rx="9" ry="12" fill="${accent}"/>
        <path d="M -22 -136 L -10 -142 M 10 -142 L 22 -136" stroke="${ink}" stroke-width="5" stroke-linecap="round"/>
      `;
      limbs = `
        <line x1="0" y1="-74" x2="0" y2="28" stroke="${ink}" stroke-width="${sw}" stroke-linecap="round"/>
        <path d="M 0 -48 L -55 -80 L -42 -112" fill="none" stroke="${ink}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M 0 -48 L 55 -80 L 42 -112" fill="none" stroke="${ink}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M 0 28 L -34 115 M 0 28 L 34 115" stroke="${ink}" stroke-width="${sw}" stroke-linecap="round"/>
      `;
      props = `
        <path d="M -90 -158 L -72 -140 M 90 -158 L 72 -140 M 0 -178 L 0 -156" stroke="${accent}" stroke-width="6" stroke-linecap="round"/>
        <text x="86" y="-132" font-family="DejaVu Sans" font-weight="800" font-size="44" fill="${accent}">?!</text>
      `;
      break;

    case 'thinking':
      face = `
        <circle cx="-11" cy="-116" r="4.5" fill="${ink}"/>
        <circle cx="12" cy="-118" r="4.5" fill="${ink}"/>
        <line x1="-10" y1="-96" x2="12" y2="-98" stroke="${ink}" stroke-width="4.5" stroke-linecap="round"/>
      `;
      limbs = `
        <line x1="0" y1="-74" x2="0" y2="30" stroke="${ink}" stroke-width="${sw}" stroke-linecap="round"/>
        <path d="M 0 -46 L -48 -18 L -14 -88" fill="none" stroke="${ink}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M 0 -46 L 46 -20 L 22 20" fill="none" stroke="${ink}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M 0 30 L -26 118 M 0 30 L 32 118" stroke="${ink}" stroke-width="${sw}" stroke-linecap="round"/>
      `;
      props = `
        <circle cx="76" cy="-148" r="8" fill="#FFFFFF" stroke="${ink}" stroke-width="4"/>
        <circle cx="98" cy="-170" r="12" fill="#FFFFFF" stroke="${ink}" stroke-width="4"/>
        <ellipse cx="148" cy="-205" rx="56" ry="34" fill="#FEF08A" stroke="${ink}" stroke-width="5"/>
        <path d="M 148 -224 L 142 -204 L 156 -204 L 146 -184" fill="none" stroke="${accent}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
      `;
      break;

    case 'pointing_board':
      face = `
        <circle cx="-10" cy="-116" r="4.5" fill="${ink}"/>
        <circle cx="12" cy="-116" r="4.5" fill="${ink}"/>
        <path d="M -12 -98 Q 0 -86 14 -98" fill="none" stroke="${ink}" stroke-width="4.5" stroke-linecap="round"/>
      `;
      limbs = `
        <line x1="0" y1="-74" x2="0" y2="30" stroke="${ink}" stroke-width="${sw}" stroke-linecap="round"/>
        <path d="M 0 -46 L -52 -16 L -44 18" fill="none" stroke="${ink}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M 0 -46 L 82 -86" fill="none" stroke="${ink}" stroke-width="${sw}" stroke-linecap="round"/>
        <path d="M 0 30 L -28 118 M 0 30 L 30 118" stroke="${ink}" stroke-width="${sw}" stroke-linecap="round"/>
      `;
      props = `
        <line x1="82" y1="-86" x2="128" y2="-118" stroke="${accent}" stroke-width="6" stroke-linecap="round"/>
        <rect x="118" y="-195" width="180" height="125" rx="12" fill="#FFFFFF" stroke="${ink}" stroke-width="6"/>
        <path d="M 140 -105 L 178 -135 L 214 -120 L 268 -166" fill="none" stroke="${sec}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>
        <circle cx="268" cy="-166" r="8" fill="${accent}"/>
      `;
      break;

    case 'running':
      face = `
        <circle cx="-4" cy="-116" r="4.5" fill="${ink}"/>
        <circle cx="16" cy="-116" r="4.5" fill="${ink}"/>
        <path d="M -4 -97 Q 8 -90 18 -98" fill="none" stroke="${ink}" stroke-width="4.5" stroke-linecap="round"/>
      `;
      limbs = `
        <line x1="14" y1="-76" x2="-10" y2="22" stroke="${ink}" stroke-width="${sw}" stroke-linecap="round"/>
        <path d="M 4 -48 L 58 -58 L 76 -26" fill="none" stroke="${ink}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M 4 -48 L -48 -24 L -68 -52" fill="none" stroke="${ink}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M -10 22 L 42 74 L 22 118" fill="none" stroke="${ink}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M -10 22 L -66 64 L -94 42" fill="none" stroke="${ink}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>
      `;
      props = `
        <line x1="-115" y1="-88" x2="-65" y2="-88" stroke="${sec}" stroke-width="5" stroke-linecap="round"/>
        <line x1="-130" y1="-44" x2="-78" y2="-44" stroke="${accent}" stroke-width="5" stroke-linecap="round"/>
        <line x1="-110" y1="6" x2="-62" y2="6" stroke="${sec}" stroke-width="5" stroke-linecap="round"/>
      `;
      break;

    case 'desk_frustrated':
      face = `
        <path d="M -16 -122 L -6 -114 M -6 -122 L -16 -114" stroke="${ink}" stroke-width="4" stroke-linecap="round"/>
        <path d="M 6 -122 L 16 -114 M 16 -122 L 6 -114" stroke="${ink}" stroke-width="4" stroke-linecap="round"/>
        <path d="M -14 -92 Q 0 -104 14 -92" fill="none" stroke="${ink}" stroke-width="4.5" stroke-linecap="round"/>
      `;
      limbs = `
        <line x1="-10" y1="-74" x2="-12" y2="22" stroke="${ink}" stroke-width="${sw}" stroke-linecap="round"/>
        <path d="M -10 -44 L 38 -22 L 66 -24" fill="none" stroke="${ink}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M -10 -44 L -52 -66 L -34 -96" fill="none" stroke="${ink}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M -12 22 L 24 68 L 24 114" fill="none" stroke="${ink}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>
      `;
      props = `
        <rect x="44" y="-68" width="92" height="58" rx="6" fill="#E5E7EB" stroke="${ink}" stroke-width="5"/>
        <line x1="20" y1="-10" x2="170" y2="-10" stroke="${ink}" stroke-width="8" stroke-linecap="round"/>
        <line x1="150" y1="-10" x2="150" y2="114" stroke="${ink}" stroke-width="7" stroke-linecap="round"/>
        <path d="M 48 -148 C 60 -164, 72 -134, 84 -150" fill="none" stroke="${accent}" stroke-width="5" stroke-linecap="round"/>
      `;
      break;

    case 'comparing_two':
      face = `
        <circle cx="-11" cy="-116" r="4.5" fill="${ink}"/>
        <circle cx="11" cy="-116" r="4.5" fill="${ink}"/>
        <line x1="-10" y1="-96" x2="10" y2="-96" stroke="${ink}" stroke-width="4.5" stroke-linecap="round"/>
      `;
      limbs = `
        <line x1="0" y1="-74" x2="0" y2="30" stroke="${ink}" stroke-width="${sw}" stroke-linecap="round"/>
        <path d="M 0 -46 L -74 -58" fill="none" stroke="${ink}" stroke-width="${sw}" stroke-linecap="round"/>
        <path d="M 0 -46 L 74 -58" fill="none" stroke="${ink}" stroke-width="${sw}" stroke-linecap="round"/>
        <path d="M 0 30 L -30 118 M 0 30 L 30 118" stroke="${ink}" stroke-width="${sw}" stroke-linecap="round"/>
      `;
      props = `
        <rect x="-152" y="-118" width="76" height="66" rx="12" fill="#FEE2E2" stroke="${accent}" stroke-width="5"/>
        <path d="M -128 -96 L -100 -72 M -100 -96 L -128 -72" stroke="${accent}" stroke-width="6" stroke-linecap="round"/>
        <rect x="76" y="-118" width="76" height="66" rx="12" fill="#DCFCE7" stroke="#16A34A" stroke-width="5"/>
        <path d="M 96 -86 L 110 -72 L 136 -98" fill="none" stroke="#16A34A" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
      `;
      break;

    case 'celebrating':
      face = `
        <path d="M -16 -116 Q -10 -124 -4 -116" fill="none" stroke="${ink}" stroke-width="4.5" stroke-linecap="round"/>
        <path d="M 4 -116 Q 10 -124 16 -116" fill="none" stroke="${ink}" stroke-width="4.5" stroke-linecap="round"/>
        <path d="M -14 -98 Q 0 -80 14 -98" fill="none" stroke="${ink}" stroke-width="5" stroke-linecap="round"/>
      `;
      limbs = `
        <line x1="0" y1="-74" x2="0" y2="28" stroke="${ink}" stroke-width="${sw}" stroke-linecap="round"/>
        <path d="M 0 -46 L -54 -92 L -74 -136" fill="none" stroke="${ink}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M 0 -46 L 54 -92 L 74 -136" fill="none" stroke="${ink}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M 0 28 L -38 115 M 0 28 L 38 115" stroke="${ink}" stroke-width="${sw}" stroke-linecap="round"/>
      `;
      props = `
        <polygon points="-98,-154 -92,-136 -74,-136 -88,-124 -83,-106 -98,-116 -113,-106 -108,-124 -122,-136 -104,-136" fill="#FACC15" stroke="${ink}" stroke-width="3"/>
        <polygon points="98,-154 104,-136 122,-136 108,-124 113,-106 98,-116 83,-106 88,-124 74,-136 92,-136" fill="#FACC15" stroke="${ink}" stroke-width="3"/>
      `;
      break;

    case 'magnifying_clue':
      face = `
        <circle cx="-8" cy="-116" r="4.5" fill="${ink}"/>
        <circle cx="14" cy="-116" r="4.5" fill="${ink}"/>
        <ellipse cx="6" cy="-95" rx="6" ry="5" fill="${ink}"/>
      `;
      limbs = `
        <line x1="0" y1="-74" x2="-8" y2="28" stroke="${ink}" stroke-width="${sw}" stroke-linecap="round"/>
        <path d="M -2 -46 L 58 -52 L 88 -74" fill="none" stroke="${ink}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M -2 -46 L -48 -14 L -32 22" fill="none" stroke="${ink}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M -8 28 L -34 118 M -8 28 L 30 118" stroke="${ink}" stroke-width="${sw}" stroke-linecap="round"/>
      `;
      props = `
        <circle cx="114" cy="-98" r="36" fill="#DBEAFE" fill-opacity="0.7" stroke="${sec}" stroke-width="7"/>
        <line x1="88" y1="-74" x2="64" y2="-52" stroke="${ink}" stroke-width="9" stroke-linecap="round"/>
      `;
      break;
  }

  return `
    <g transform="translate(${opts.x}, ${opts.y}) scale(${s})">
      <ellipse cx="0" cy="126" rx="68" ry="12" fill="#000000" fill-opacity="0.10"/>
      ${props}
      <circle cx="0" cy="-110" r="38" fill="#FFFFFF" stroke="${ink}" stroke-width="${sw}"/>
      ${face}
      ${limbs}
    </g>
  `;
}

function renderStickmanCartoonSceneSvg(opts: {
  width: number;
  height: number;
  palette: ThemePalette;
  sceneNumber: number;
  totalScenes: number;
  headline: string;
  description: string;
  visualPrompt?: string;
  diagramPoints?: string[];
  isVertical: boolean;
}): string {
  const { width, height, palette, sceneNumber, headline, description, visualPrompt, diagramPoints, isVertical } = opts;
  const pose = pickStickmanPose(`${headline} ${description} ${visualPrompt || ''}`, sceneNumber);
  const padX = isVertical ? 70 : 100;

  const charX = isVertical ? Math.round(width * 0.5) : Math.round(width * 0.72);
  const charY = isVertical ? Math.round(height * 0.42) : Math.round(height * 0.52);
  const charScale = isVertical ? 1.55 : 1.75;

  const titleLines = wrapLines(headline, isVertical ? 19 : 26, 3);
  const descLines = wrapLines(description, isVertical ? 32 : 42, 3);
  const points = (diagramPoints || []).filter((p) => p && p.trim().length > 0).slice(0, 3);

  const cardX = padX;
  const cardY = isVertical ? Math.round(height * 0.63) : 210;
  const cardW = isVertical ? width - padX * 2 : Math.round(width * 0.45);
  const cardH = isVertical ? 540 : 620;

  const titleSvg = titleLines
    .map(
      (ln, idx) =>
        `<text x="${cardX + 38}" y="${cardY + 102 + idx * (isVertical ? 66 : 70)}" font-family="DejaVu Sans" font-weight="800" font-size="${isVertical ? 52 : 54}" fill="${palette.titleColor}">${escXml(ln)}</text>`
    )
    .join('');

  const descY = cardY + 124 + titleLines.length * (isVertical ? 66 : 70);
  const descSvg = descLines
    .map(
      (ln, idx) =>
        `<text x="${cardX + 38}" y="${descY + idx * 42}" font-family="DejaVu Sans" font-weight="500" font-size="${isVertical ? 29 : 28}" fill="${palette.bodyColor}">${escXml(ln)}</text>`
    )
    .join('');

  const pointsSvg = points
    .map(
      (pt, idx) => `
      <rect x="${cardX + 38}" y="${cardY + cardH - 175 + idx * 48}" width="${cardW - 76}" height="38" rx="10" fill="${idx === 0 ? '#FEF3C7' : '#EFF6FF'}" stroke="#18181B" stroke-width="2"/>
      <text x="${cardX + 54}" y="${cardY + cardH - 149 + idx * 48}" font-family="DejaVu Sans" font-weight="700" font-size="22" fill="#111827">→ ${escXml(pt.slice(0, 44))}</text>`
    )
    .join('');

  // Hand-drawn style stage backdrop + comic spotlight ring
  const floorY = charY + Math.round(130 * charScale);
  return `
    <!-- Clean textured comic paper stage floor & spotlight -->
    <circle cx="${charX}" cy="${charY - 20}" r="${isVertical ? 240 : 285}" fill="#FFFFFF" fill-opacity="0.78" stroke="#D6D3D1" stroke-width="3" stroke-dasharray="14 10"/>
    <path d="M ${isVertical ? 90 : Math.round(width * 0.50)} ${floorY} Q ${charX} ${floorY - 12} ${width - 90} ${floorY}" fill="none" stroke="#18181B" stroke-width="5" stroke-linecap="round"/>

    ${renderStickmanFigure({
      x: charX,
      y: charY,
      scale: charScale,
      pose,
      ink: '#111827',
      accent: palette.accent,
      secondary: palette.secondaryAccent,
    })}

    <!-- Bold Sketch Card on Left / Bottom -->
    <rect x="${cardX + 8}" y="${cardY + 8}" width="${cardW}" height="${cardH}" rx="22" fill="#18181B"/>
    <rect x="${cardX}" y="${cardY}" width="${cardW}" height="${cardH}" rx="22" fill="#FFFFFF" stroke="#18181B" stroke-width="5"/>
    <rect x="${cardX + 38}" y="${cardY + 34}" width="110" height="8" rx="4" fill="${palette.accent}"/>
    ${titleSvg}
    ${descSvg}
    ${pointsSvg}
  `;
}

function renderStoryCharacterAndWorldSvg(opts: {
  width: number;
  height: number;
  palette: ThemePalette;
  sceneNumber: number;
  visualCue: string;
  isVertical: boolean;
}): string {
  const { width, height, palette, sceneNumber, visualCue, isVertical } = opts;
  const cue = visualCue.toLowerCase();
  const horizonY = isVertical ? Math.round(height * 0.62) : Math.round(height * 0.66);
  const cx = isVertical ? Math.round(width * 0.5) : Math.round(width * 0.74);
  const cy = isVertical ? Math.round(height * 0.44) : Math.round(height * 0.44);

  // Sun / Celestial orb
  const orbX = isVertical ? Math.round(width * 0.76) : Math.round(width * 0.84);
  const orbY = isVertical ? Math.round(height * 0.24) : Math.round(height * 0.24);
  const orbR = isVertical ? 115 : 130;

  let illustrationElement = '';
  if (cue.includes('brain') || cue.includes('mind') || cue.includes('ai') || cue.includes('neural') || cue.includes('network')) {
    // Glowing interconnected neural / brain nodes
    illustrationElement = `
      <g transform="translate(${cx}, ${cy})">
        <circle cx="0" cy="0" r="145" fill="${palette.accent}" fill-opacity="0.18" stroke="${palette.accentSoft}" stroke-width="3"/>
        <circle cx="0" cy="0" r="95" fill="${palette.secondaryAccent}" fill-opacity="0.22" stroke="${palette.secondaryAccent}" stroke-width="2.5" stroke-dasharray="10 8"/>
        <line x1="-110" y1="-55" x2="0" y2="0" stroke="${palette.accentSoft}" stroke-width="4"/>
        <line x1="110" y1="-45" x2="0" y2="0" stroke="${palette.accentSoft}" stroke-width="4"/>
        <line x1="-90" y1="80" x2="0" y2="0" stroke="${palette.secondaryAccent}" stroke-width="4"/>
        <line x1="95" y1="75" x2="0" y2="0" stroke="${palette.secondaryAccent}" stroke-width="4"/>
        <circle cx="-110" cy="-55" r="22" fill="${palette.accent}"/>
        <circle cx="110" cy="-45" r="22" fill="${palette.secondaryAccent}"/>
        <circle cx="-90" cy="80" r="20" fill="${palette.accentSoft}"/>
        <circle cx="95" cy="75" r="24" fill="${palette.accent}"/>
        <circle cx="0" cy="0" r="34" fill="#FFFFFF" fill-opacity="0.92"/>
      </g>`;
  } else if (cue.includes('space') || cue.includes('planet') || cue.includes('star') || cue.includes('rocket')) {
    illustrationElement = `
      <g transform="translate(${cx}, ${cy})">
        <circle cx="0" cy="0" r="125" fill="${palette.accent}" fill-opacity="0.24" stroke="${palette.accentSoft}" stroke-width="3"/>
        <ellipse cx="0" cy="0" rx="195" ry="42" transform="rotate(-18)" fill="none" stroke="${palette.secondaryAccent}" stroke-width="6"/>
        <circle cx="0" cy="0" r="78" fill="${palette.accent}"/>
        <circle cx="-26" cy="-22" r="18" fill="${palette.accentSoft}" fill-opacity="0.5"/>
        <circle cx="155" cy="-95" r="10" fill="#FFFFFF"/>
        <circle cx="-165" cy="-110" r="7" fill="${palette.accentSoft}"/>
      </g>`;
  } else if (cue.includes('tree') || cue.includes('forest') || cue.includes('village') || cue.includes('king') || cue.includes('tortoise') || cue.includes('wise') || sceneNumber % 2 === 1) {
    // Stylized Storybook Tree + Traveler / Elder Silhouette on sunlit hill
    illustrationElement = `
      <g transform="translate(${cx}, ${cy})">
        <circle cx="0" cy="-20" r="175" fill="${palette.accent}" fill-opacity="0.14"/>
        <!-- Stylized Tree Canopy -->
        <rect x="-14" y="-10" width="28" height="145" rx="8" fill="${palette.cardBg}" stroke="${palette.accentSoft}" stroke-width="2.5"/>
        <circle cx="-48" cy="-45" r="64" fill="${palette.secondaryAccent}" fill-opacity="0.88"/>
        <circle cx="48" cy="-40" r="60" fill="${palette.accent}" fill-opacity="0.9"/>
        <circle cx="0" cy="-82" r="72" fill="${palette.accentSoft}" fill-opacity="0.92"/>
        <!-- Expressive Storybook Character Silhouette -->
        <circle cx="-115" cy="58" r="22" fill="${palette.titleColor}"/>
        <path d="M -135 84 Q -115 76 -95 84 L -88 135 L -142 135 Z" fill="${palette.titleColor}"/>
        <line x1="-88" y1="70" x2="-74" y2="135" stroke="${palette.accentSoft}" stroke-width="5" stroke-linecap="round"/>
      </g>`;
  } else {
    // Stylized Character / Creator at Desk / Companion Lantern Scene
    illustrationElement = `
      <g transform="translate(${cx}, ${cy})">
        <rect x="-165" y="-110" width="330" height="220" rx="28" fill="${palette.cardBg}" fill-opacity="0.9" stroke="${palette.accentSoft}" stroke-width="3"/>
        <rect x="-135" y="-80" width="160" height="105" rx="14" fill="${palette.accent}" fill-opacity="0.35"/>
        <rect x="-118" y="-62" width="120" height="14" rx="7" fill="${palette.secondaryAccent}"/>
        <rect x="-118" y="-36" width="90" height="12" rx="6" fill="#FFFFFF" fill-opacity="0.75"/>
        <rect x="-118" y="-12" width="108" height="12" rx="6" fill="${palette.accentSoft}"/>
        <circle cx="96" cy="-35" r="34" fill="${palette.secondaryAccent}"/>
        <path d="M 55 82 Q 96 15 137 82 Z" fill="${palette.accent}"/>
      </g>`;
  }

  return `
    <circle cx="${orbX}" cy="${orbY}" r="${orbR * 1.45}" fill="${palette.accent}" fill-opacity="0.16"/>
    <circle cx="${orbX}" cy="${orbY}" r="${orbR}" fill="${palette.accentSoft}" fill-opacity="0.28"/>
    <path d="M 0 ${horizonY} Q ${Math.round(width * 0.28)} ${horizonY - 90} ${Math.round(width * 0.56)} ${horizonY + 12} T ${width} ${horizonY - 25} L ${width} ${height} L 0 ${height} Z" fill="${palette.cardBg}" fill-opacity="0.72"/>
    <path d="M 0 ${horizonY + 60} Q ${Math.round(width * 0.35)} ${horizonY - 10} ${Math.round(width * 0.72)} ${horizonY + 55} T ${width} ${horizonY + 35} L ${width} ${height} L 0 ${height} Z" fill="${palette.bgStart}" fill-opacity="0.88"/>
    ${illustrationElement}
  `;
}

export function renderCreativeSceneArt(opts: {
  outPngPath: string;
  width: number;
  height: number;
  channelName: string;
  niche: string;
  nicheStyle?: string;
  sceneNumber: number;
  totalScenes: number;
  headline: string;
  description: string;
  visualPrompt?: string;
  sceneBadge?: string;
  diagramPoints?: string[];
  visualLayout?: string;
  visualTheme?: string;
  accentColor?: string;
}): { layout: VisualLayoutType; theme: VisualThemeId } {
  const isVertical = opts.height > opts.width;
  const palette = pickPaletteForScene({
    niche: opts.niche,
    nicheStyle: opts.nicheStyle,
    visualPrompt: `${opts.visualPrompt || ''} ${opts.headline}`,
    requestedTheme: opts.visualTheme,
    sceneNumber: opts.sceneNumber,
  });
  const layout = pickLayoutForScene({
    niche: opts.niche,
    nicheStyle: opts.nicheStyle,
    visualPrompt: `${opts.visualPrompt || ''} ${opts.headline}`,
    requestedLayout: opts.visualLayout,
    sceneNumber: opts.sceneNumber,
    totalScenes: opts.totalScenes,
  });

  const padX = isVertical ? 74 : 110;
  const titleLines = wrapLines(opts.headline, isVertical ? 20 : 32, 3);
  const descLines = wrapLines(opts.description, isVertical ? 34 : 58, 3);
  const badgeText = (
    opts.sceneBadge ||
    `${opts.channelName} · SCENE ${String(opts.sceneNumber).padStart(2, '0')}/${String(opts.totalScenes).padStart(2, '0')}`
  ).toUpperCase();

  const points = (opts.diagramPoints || []).filter((p) => p && p.trim().length > 0).slice(0, 4);
  const fallbackPoints =
    points.length >= 2
      ? points
      : wrapLines(opts.description, 26, 3).map((l, idx) => `${idx + 1}. ${l}`);

  let centerBodySvg = '';

  if (layout === 'stickman_scene') {
    centerBodySvg = renderStickmanCartoonSceneSvg({
      width: opts.width,
      height: opts.height,
      palette,
      sceneNumber: opts.sceneNumber,
      totalScenes: opts.totalScenes,
      headline: opts.headline,
      description: opts.description,
      visualPrompt: opts.visualPrompt,
      diagramPoints: fallbackPoints,
      isVertical,
    });
  } else if (layout === 'illustrated_story') {
    const worldSvg = renderStoryCharacterAndWorldSvg({
      width: opts.width,
      height: opts.height,
      palette,
      sceneNumber: opts.sceneNumber,
      visualCue: `${opts.headline} ${opts.description} ${opts.visualPrompt || ''}`,
      isVertical,
    });
    const textBoxY = isVertical ? Math.round(opts.height * 0.68) : Math.round(opts.height * 0.25);
    const textBoxW = isVertical ? opts.width - padX * 2 : Math.round(opts.width * 0.50);
    const titleSvg = titleLines
      .map(
        (line, idx) =>
          `<text x="${padX}" y="${textBoxY + 76 + idx * (isVertical ? 66 : 68)}" font-family="DejaVu Sans" font-weight="700" font-size="${isVertical ? 54 : 56}" fill="${palette.titleColor}">${escXml(line)}</text>`
      )
      .join('');
    const descStartY = textBoxY + 94 + titleLines.length * (isVertical ? 66 : 68);
    const descSvg = descLines
      .map(
        (line, idx) =>
          `<text x="${padX}" y="${descStartY + idx * 42}" font-family="DejaVu Sans" font-size="${isVertical ? 30 : 28}" fill="${palette.bodyColor}">${escXml(line)}</text>`
      )
      .join('');

    centerBodySvg = `
      ${worldSvg}
      <rect x="${padX - 24}" y="${textBoxY}" width="${textBoxW + 24}" height="${isVertical ? 450 : 520}" rx="28" fill="${palette.cardBg}" fill-opacity="0.82" stroke="${palette.cardBorder}" stroke-opacity="0.5" stroke-width="2"/>
      <rect x="${padX}" y="${textBoxY + 28}" width="110" height="7" rx="3.5" fill="${palette.accent}"/>
      ${titleSvg}
      ${descSvg}
    `;
  } else if (layout === 'split_comparison') {
    const topY = isVertical ? 440 : 290;
    const colGap = isVertical ? 28 : 42;
    const cardW = isVertical ? opts.width - padX * 2 : Math.round((opts.width - padX * 2 - colGap) / 2);
    const cardH = isVertical ? 320 : 470;
    const leftPts = fallbackPoints.slice(0, 2);
    const rightPts = fallbackPoints.slice(2, 4).length > 0 ? fallbackPoints.slice(2, 4) : fallbackPoints.slice(0, 2);

    const rightX = isVertical ? padX : padX + cardW + colGap;
    const rightY = isVertical ? topY + cardH + colGap : topY;

    const headlineSvg = titleLines
      .slice(0, 2)
      .map(
        (line, i) =>
          `<text x="${padX}" y="${(isVertical ? 260 : 185) + i * 62}" font-family="DejaVu Sans" font-weight="700" font-size="${isVertical ? 52 : 50}" fill="${palette.titleColor}">${escXml(line)}</text>`
      )
      .join('');

    centerBodySvg = `
      ${headlineSvg}
      <!-- Left Card: Old / Challenge -->
      <rect x="${padX}" y="${topY}" width="${cardW}" height="${cardH}" rx="26" fill="${palette.cardBg}" fill-opacity="0.92" stroke="#FB7185" stroke-width="3"/>
      <rect x="${padX + 28}" y="${topY + 28}" width="210" height="38" rx="12" fill="#FB7185" fill-opacity="0.22"/>
      <text x="${padX + 44}" y="${topY + 54}" font-family="DejaVu Sans" font-weight="700" font-size="22" fill="#FDA4AF">COMMON MISTAKE</text>
      ${leftPts
        .map(
          (p, i) =>
            `<text x="${padX + 30}" y="${topY + 125 + i * 74}" font-family="DejaVu Sans" font-weight="600" font-size="${isVertical ? 34 : 32}" fill="${palette.bodyColor}">• ${escXml(p.slice(0, 34))}</text>`
        )
        .join('')}

      <!-- Right Card: Smart / Solution -->
      <rect x="${rightX}" y="${rightY}" width="${cardW}" height="${cardH}" rx="26" fill="${palette.cardBg}" fill-opacity="0.96" stroke="${palette.secondaryAccent}" stroke-width="3.5"/>
      <rect x="${rightX + 28}" y="${rightY + 28}" width="220" height="38" rx="12" fill="${palette.secondaryAccent}" fill-opacity="0.22"/>
      <text x="${rightX + 44}" y="${rightY + 54}" font-family="DejaVu Sans" font-weight="700" font-size="22" fill="${palette.secondaryAccent}">BETTER SYSTEM</text>
      ${rightPts
        .map(
          (p, i) =>
            `<text x="${rightX + 30}" y="${rightY + 125 + i * 74}" font-family="DejaVu Sans" font-weight="700" font-size="${isVertical ? 34 : 32}" fill="${palette.titleColor}">✓ ${escXml(p.slice(0, 34))}</text>`
        )
        .join('')}
    `;
  } else if (layout === 'workflow_diagram') {
    const nodes = fallbackPoints.slice(0, 3);
    while (nodes.length < 3) nodes.push(`Step ${nodes.length + 1}`);
    const headlineSvg = titleLines
      .slice(0, 2)
      .map(
        (line, i) =>
          `<text x="${padX}" y="${(isVertical ? 260 : 190) + i * 62}" font-family="DejaVu Sans" font-weight="700" font-size="${isVertical ? 52 : 52}" fill="${palette.titleColor}">${escXml(line)}</text>`
      )
      .join('');

    const nodeCards = nodes
      .map((node, idx) => {
        if (isVertical) {
          const nw = opts.width - padX * 2;
          const nh = 190;
          const ny = 470 + idx * 255;
          const arrow =
            idx < nodes.length - 1
              ? `<line x1="${Math.round(opts.width / 2)}" y1="${ny + nh + 8}" x2="${Math.round(opts.width / 2)}" y2="${ny + 245}" stroke="${palette.secondaryAccent}" stroke-width="6" stroke-dasharray="10 8"/>`
              : '';
          return `
            <rect x="${padX}" y="${ny}" width="${nw}" height="${nh}" rx="24" fill="${palette.cardBg}" stroke="${idx === 1 ? palette.secondaryAccent : palette.accent}" stroke-width="3"/>
            <circle cx="${padX + 54}" cy="${ny + 95}" r="28" fill="${palette.accent}"/>
            <text x="${padX + 45}" y="${ny + 104}" font-family="DejaVu Sans" font-weight="700" font-size="28" fill="#FFFFFF">${idx + 1}</text>
            <text x="${padX + 105}" y="${ny + 105}" font-family="DejaVu Sans" font-weight="700" font-size="34" fill="${palette.titleColor}">${escXml(node.slice(0, 32))}</text>
            ${arrow}
          `;
        }
        const nw = 500;
        const nh = 340;
        const gap = 85;
        const nx = padX + idx * (nw + gap);
        const ny = 370;
        const arrow =
          idx < nodes.length - 1
            ? `<line x1="${nx + nw + 12}" y1="${ny + nh / 2}" x2="${nx + nw + gap - 12}" y2="${ny + nh / 2}" stroke="${palette.secondaryAccent}" stroke-width="6" stroke-dasharray="10 8"/>`
            : '';
        const nodeWrapped = wrapLines(node, 18, 3);
        return `
          <rect x="${nx}" y="${ny}" width="${nw}" height="${nh}" rx="28" fill="${palette.cardBg}" stroke="${idx === 1 ? palette.secondaryAccent : palette.accent}" stroke-width="3.5"/>
          <circle cx="${nx + 58}" cy="${ny + 62}" r="30" fill="${palette.accent}"/>
          <text x="${nx + 48}" y="${ny + 72}" font-family="DejaVu Sans" font-weight="700" font-size="30" fill="#FFFFFF">${idx + 1}</text>
          ${nodeWrapped
            .map(
              (ln, lIdx) =>
                `<text x="${nx + 36}" y="${ny + 150 + lIdx * 48}" font-family="DejaVu Sans" font-weight="700" font-size="34" fill="${palette.titleColor}">${escXml(ln)}</text>`
            )
            .join('')}
          ${arrow}
        `;
      })
      .join('');

    centerBodySvg = `${headlineSvg}${nodeCards}`;
  } else if (layout === 'stat_callout') {
    const cx = isVertical ? Math.round(opts.width / 2) : Math.round(opts.width * 0.76);
    const cy = isVertical ? 580 : 530;
    const r = isVertical ? 190 : 210;
    const textX = padX;
    const textY = isVertical ? 900 : 290;
    const statLabel = fallbackPoints[0]?.slice(0, 14) || `KEY #${opts.sceneNumber}`;

    centerBodySvg = `
      <circle cx="${cx}" cy="${cy}" r="${r + 28}" fill="${palette.accent}" fill-opacity="0.14"/>
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="${palette.cardBg}" stroke="${palette.accent}" stroke-width="18"/>
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${palette.secondaryAccent}" stroke-width="18" stroke-dasharray="${Math.round(r * 4.4)} 900" stroke-linecap="round"/>
      <text x="${cx}" y="${cy + 14}" text-anchor="middle" font-family="DejaVu Sans" font-weight="700" font-size="${isVertical ? 46 : 44}" fill="${palette.titleColor}">${escXml(statLabel)}</text>
      ${titleLines
        .map(
          (ln, i) =>
            `<text x="${textX}" y="${textY + i * 68}" font-family="DejaVu Sans" font-weight="700" font-size="${isVertical ? 54 : 58}" fill="${palette.titleColor}">${escXml(ln)}</text>`
        )
        .join('')}
      ${descLines
        .map(
          (ln, i) =>
            `<text x="${textX}" y="${textY + 40 + titleLines.length * 68 + i * 44}" font-family="DejaVu Sans" font-size="${isVertical ? 32 : 30}" fill="${palette.bodyColor}">${escXml(ln)}</text>`
        )
        .join('')}
    `;
  } else if (layout === 'timeline_step' || layout === 'checklist_card') {
    const cards = fallbackPoints.slice(0, 3);
    while (cards.length < 3) cards.push(opts.headline);
    const headlineSvg = titleLines
      .slice(0, 2)
      .map(
        (ln, i) =>
          `<text x="${padX}" y="${(isVertical ? 260 : 200) + i * 64}" font-family="DejaVu Sans" font-weight="700" font-size="${isVertical ? 52 : 54}" fill="${palette.titleColor}">${escXml(ln)}</text>`
      )
      .join('');
    const startY = isVertical ? 470 : 375;
    const rowH = isVertical ? 175 : 140;
    const gap = 26;
    const rowW = opts.width - padX * 2;
    const listSvg = cards
      .map((item, idx) => {
        const y = startY + idx * (rowH + gap);
        const highlight = idx === (opts.sceneNumber - 1) % cards.length;
        return `
          <rect x="${padX}" y="${y}" width="${rowW}" height="${rowH}" rx="22" fill="${palette.cardBg}" stroke="${highlight ? palette.secondaryAccent : palette.cardBorder}" stroke-opacity="${highlight ? 1 : 0.45}" stroke-width="${highlight ? 4 : 2}"/>
          <rect x="${padX + 26}" y="${y + Math.round(rowH / 2) - 24}" width="48" height="48" rx="14" fill="${highlight ? palette.secondaryAccent : palette.accent}"/>
          <text x="${padX + 50}" y="${y + Math.round(rowH / 2) + 10}" text-anchor="middle" font-family="DejaVu Sans" font-weight="700" font-size="26" fill="#FFFFFF">${idx + 1}</text>
          <text x="${padX + 98}" y="${y + Math.round(rowH / 2) + 12}" font-family="DejaVu Sans" font-weight="700" font-size="${isVertical ? 34 : 36}" fill="${palette.titleColor}">${escXml(item.slice(0, isVertical ? 26 : 44))}</text>
        `;
      })
      .join('');
    centerBodySvg = `${headlineSvg}${listSvg}`;
  } else {
    // 'hero_hook' or 'editorial_spotlight': High-impact visual centerpiece with geometric graphic + bold hero card
    const cardY = isVertical ? 360 : 240;
    const cardW = opts.width - padX * 2;
    const cardH = isVertical ? 840 : 620;
    const accentOrbX = isVertical ? Math.round(opts.width * 0.78) : Math.round(opts.width * 0.80);
    const accentOrbY = isVertical ? 540 : 480;

    centerBodySvg = `
      <circle cx="${accentOrbX}" cy="${accentOrbY}" r="220" fill="${palette.accent}" fill-opacity="0.22"/>
      <circle cx="${accentOrbX}" cy="${accentOrbY}" r="140" fill="${palette.secondaryAccent}" fill-opacity="0.24"/>
      <rect x="${padX}" y="${cardY}" width="${cardW}" height="${cardH}" rx="34" fill="${palette.cardBg}" fill-opacity="0.88" stroke="${palette.cardBorder}" stroke-width="3"/>
      <rect x="${padX + 48}" y="${cardY + 56}" width="128" height="10" rx="5" fill="${palette.secondaryAccent}"/>
      ${titleLines
        .map(
          (ln, i) =>
            `<text x="${padX + 48}" y="${cardY + 148 + i * (isVertical ? 76 : 82)}" font-family="DejaVu Sans" font-weight="700" font-size="${isVertical ? 60 : 66}" fill="${palette.titleColor}">${escXml(ln)}</text>`
        )
        .join('')}
      ${descLines
        .map(
          (ln, i) =>
            `<text x="${padX + 48}" y="${cardY + 190 + titleLines.length * (isVertical ? 76 : 82) + i * 48}" font-family="DejaVu Sans" font-size="${isVertical ? 34 : 34}" fill="${palette.bodyColor}">${escXml(ln)}</text>`
        )
        .join('')}
      ${fallbackPoints
        .slice(0, 3)
        .map(
          (pt, idx) => `
          <rect x="${padX + 48 + idx * (isVertical ? 280 : 340)}" y="${cardY + cardH - 105}" width="${isVertical ? 260 : 310}" height="52" rx="14" fill="${palette.accent}" fill-opacity="0.22" stroke="${palette.accentSoft}" stroke-opacity="0.55" stroke-width="1.5"/>
          <text x="${padX + 68 + idx * (isVertical ? 280 : 340)}" y="${cardY + cardH - 72}" font-family="DejaVu Sans" font-weight="600" font-size="22" fill="${palette.titleColor}">${escXml(pt.slice(0, 18))}</text>`
        )
        .join('')}
    `;
  }

  const progressPct = Math.max(0.08, Math.min(1, opts.sceneNumber / Math.max(1, opts.totalScenes)));
  const topPillY = isVertical ? 140 : 88;
  const topPillW = Math.min(opts.width - padX * 2, Math.max(360, badgeText.length * 16 + 64));

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${opts.width}" height="${opts.height}" viewBox="0 0 ${opts.width} ${opts.height}">
    <defs>
      <linearGradient id="bgGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${palette.bgStart}"/>
        <stop offset="100%" stop-color="${palette.bgEnd}"/>
      </linearGradient>
      <pattern id="gridPattern" width="64" height="64" patternUnits="userSpaceOnUse">
        <path d="M 64 0 L 0 0 0 64" fill="none" stroke="${palette.accentSoft}" stroke-opacity="0.08" stroke-width="1.5"/>
      </pattern>
    </defs>

    <rect width="100%" height="100%" fill="url(#bgGrad)"/>
    <rect width="100%" height="100%" fill="url(#gridPattern)"/>
    <circle cx="${Math.round(opts.width * 0.14)}" cy="${Math.round(opts.height * 0.16)}" r="260" fill="${palette.accent}" fill-opacity="0.16"/>
    <circle cx="${Math.round(opts.width * 0.88)}" cy="${Math.round(opts.height * 0.85)}" r="310" fill="${palette.secondaryAccent}" fill-opacity="0.14"/>

    <!-- Top Badge -->
    <rect x="${padX}" y="${topPillY}" width="${topPillW}" height="46" rx="14" fill="${palette.accent}" fill-opacity="0.22" stroke="${palette.accentSoft}" stroke-opacity="0.6" stroke-width="2"/>
    <text x="${padX + 24}" y="${topPillY + 30}" font-family="DejaVu Sans" font-weight="700" font-size="22" fill="${palette.mutedColor}">${escXml(badgeText)}</text>

    ${centerBodySvg}

    <!-- Bottom Progress Bar -->
    <rect x="0" y="${opts.height - 12}" width="${opts.width}" height="12" fill="${palette.cardBg}" fill-opacity="0.65"/>
    <rect x="0" y="${opts.height - 12}" width="${Math.round(opts.width * progressPct)}" height="12" fill="${palette.secondaryAccent}"/>
  </svg>`;

  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: opts.width },
    font: { loadSystemFonts: true },
  });
  const pngBuffer = resvg.render().asPng();
  fs.writeFileSync(opts.outPngPath, pngBuffer);
  return { layout, theme: palette.id };
}

export function renderCreativeThumbnailArt(opts: {
  outPngPath: string;
  width: number;
  height: number;
  title: string;
  channelName: string;
  niche?: string;
  nicheStyle?: string;
}): void {
  const isVertical = opts.height > opts.width;
  const stickmanMode = isStickmanCue(`${opts.niche || ''} ${opts.nicheStyle || ''} ${opts.title}`);
  const palette = pickPaletteForScene({
    niche: opts.niche || opts.channelName,
    nicheStyle: opts.nicheStyle,
    visualPrompt: opts.title,
    sceneNumber: Math.max(1, opts.title.length % 5),
  });
  const lines = wrapLines(opts.title, isVertical ? 14 : stickmanMode ? 16 : 20, 3);
  const padX = isVertical ? 84 : 88;
  const fontSize = isVertical ? 84 : 78;
  const startY = isVertical ? 560 : 250;

  if (stickmanMode) {
    const thumbCharX = isVertical ? Math.round(opts.width * 0.5) : Math.round(opts.width * 0.78);
    const thumbCharY = isVertical ? Math.round(opts.height * 0.28) : Math.round(opts.height * 0.54);
    const shortHook = lines[0]?.split(' ').slice(0, 3).join(' ').toUpperCase() || 'WATCH THIS';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${opts.width}" height="${opts.height}" viewBox="0 0 ${opts.width} ${opts.height}">
      <rect width="100%" height="100%" fill="#FAF8F2"/>
      <circle cx="${thumbCharX}" cy="${thumbCharY}" r="${isVertical ? 235 : 255}" fill="#FEF08A" stroke="#18181B" stroke-width="6"/>
      ${renderStickmanFigure({
        x: thumbCharX,
        y: thumbCharY + 35,
        scale: isVertical ? 1.4 : 1.55,
        pose: 'shocked',
        ink: '#111827',
        accent: '#DC2626',
        secondary: '#2563EB',
      })}
      <rect x="0" y="0" width="24" height="100%" fill="#DC2626"/>
      <rect x="${padX}" y="${startY - 120}" width="320" height="62" rx="14" fill="#DC2626" stroke="#18181B" stroke-width="4"/>
      <text x="${padX + 24}" y="${startY - 79}" font-family="DejaVu Sans" font-weight="800" font-size="30" fill="#FFFFFF">${escXml(shortHook)}</text>
      ${lines
        .map(
          (ln, i) =>
            `<text x="${padX}" y="${startY + i * (fontSize + 16)}" font-family="DejaVu Sans" font-weight="800" font-size="${fontSize}" fill="#111827">${escXml(ln)}</text>`
        )
        .join('')}
    </svg>`;
    const resvg = new Resvg(svg, {
      fitTo: { mode: 'width', value: opts.width },
      font: { loadSystemFonts: true },
    });
    fs.writeFileSync(opts.outPngPath, resvg.render().asPng());
    return;
  }

  const orbX = isVertical ? Math.round(opts.width * 0.72) : Math.round(opts.width * 0.80);
  const orbY = isVertical ? Math.round(opts.height * 0.28) : Math.round(opts.height * 0.50);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${opts.width}" height="${opts.height}" viewBox="0 0 ${opts.width} ${opts.height}">
    <defs>
      <linearGradient id="thumbBg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${palette.bgStart}"/>
        <stop offset="100%" stop-color="${palette.bgEnd}"/>
      </linearGradient>
    </defs>
    <rect width="100%" height="100%" fill="url(#thumbBg)"/>
    <circle cx="${orbX}" cy="${orbY}" r="${isVertical ? 260 : 290}" fill="${palette.accent}" fill-opacity="0.28"/>
    <circle cx="${orbX}" cy="${orbY}" r="${isVertical ? 175 : 190}" fill="${palette.secondaryAccent}" fill-opacity="0.32"/>
    <rect x="0" y="0" width="22" height="100%" fill="${palette.secondaryAccent}"/>

    <rect x="${padX}" y="${startY - 105}" width="${Math.min(opts.width - padX * 2, opts.channelName.length * 18 + 64)}" height="52" rx="14" fill="${palette.accent}"/>
    <text x="${padX + 26}" y="${startY - 70}" font-family="DejaVu Sans" font-weight="700" font-size="25" fill="#FFFFFF">${escXml(opts.channelName.toUpperCase())}</text>

    ${lines
      .map(
        (ln, i) =>
          `<text x="${padX}" y="${startY + i * (fontSize + 18)}" font-family="DejaVu Sans" font-weight="700" font-size="${fontSize}" fill="${palette.titleColor}">${escXml(ln)}</text>`
      )
      .join('')}
  </svg>`;

  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: opts.width },
    font: { loadSystemFonts: true },
  });
  fs.writeFileSync(opts.outPngPath, resvg.render().asPng());
}
