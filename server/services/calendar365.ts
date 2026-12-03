import { db, formatDateInTimezone } from '../db.js';
import { areTitlesDuplicateOrTooSimilar, getWorkspaceExistingTitles } from './dedup.js';
import { ChannelRecord } from './gemini.js';
import { getCalendarBoundaries, getProductionLimitsStatus } from './limits.js';
import { calculateIntelligentAllocation, getAllProviderQuotasReport, getGoogleAiProjectsReport } from './quota.js';
import { detectNicheBucket, getYouTubePostingSchedule } from './youtube-intelligence.js';

function shiftDays(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
}

export interface ReleaseCalendarSlot {
  id: string;
  workspace_id: string;
  channel_id: string;
  channel_name?: string;
  channel_niche?: string;
  topic_id: string | null;
  day_number: number;
  scheduled_date: string;
  format: 'long' | 'short';
  production_type: 'video' | 'audio_kit';
  narrative_framework: string;
  title: string;
  angle: string;
  category: string;
  upload_time_wat: string;
  schedule_window_label: string;
  audience_timezone_window: string;
  best_days_note: string;
  monetisation_score: number;
  copyright_status: string;
  status: 'planned' | 'queued' | 'produced' | 'skipped';
  job_id: string | null;
  video_id: string | null;
  created_at: string;
}

export interface FreeCapacitySummary {
  tierLabel: string;
  dailyRequestsSafetyCap: number;
  ttsDailySafetyCap: number;
  textDailySafetyCap: number;
  maxFullVideosPerDayFreeTier: number;
  maxAudioKitsPerDayFreeTier: number;
  recommendedDailyMix: string;
  founderDailyCeilingTotal: number | null;
  remainingTodayLong: number;
  remainingTodayShort: number;
  recommendedMix: { longCount: number; shortCount: number; totalCount: number };
  apiOptimalMix: { longCount: number; shortCount: number; totalCount: number };
  note: string;
}

const NARRATIVE_FRAMEWORKS = [
  'Case Study Breakdown',
  'Myth vs Reality Audit',
  'Step-by-Step Visual Blueprint',
  'Before & After Transformation',
  'Costly Mistakes & Fixes',
  'Timeline & Origin Story',
];

type NicheSeed = {
  title: string;
  angle: string;
  category: string;
  monetisation: number;
};

const NICHE_SEEDS: Record<string, { long: NicheSeed[]; short: NicheSeed[] }> = {
  tech_business: {
    long: [
      { title: 'How Artificial Intelligence Models Actually Work — Explained Simply', angle: 'Plain-English visual breakdown of tokens, training, and why AI sounds human without thinking like a person.', category: 'Artificial Intelligence & AI tools', monetisation: 93 },
      { title: 'Why Smartphones Slow Down After Two Years (And How to Fix Yours)', angle: 'Battery health throttling, storage wear, background bloat, and practical steps that restore daily speed.', category: 'Smartphones, computers & gadgets', monetisation: 91 },
      { title: '7 Free Open-Source Apps Better Than Expensive Paid Software', angle: 'Practical tour of trusted free tools for PDFs, notes, screen recording, image editing, and passwords.', category: 'Apps, websites & software', monetisation: 92 },
      { title: 'How Hackers Steal Accounts With One Fake Link — And How to Spot It', angle: 'Real phishing link tricks, session token theft, and why authenticator passkeys stop 99% of attacks.', category: 'Cybersecurity & online safety', monetisation: 94 },
      { title: 'How the Internet Actually Travels Under Oceans to Your Phone', angle: 'Subsea fiber cables, DNS lookup, data packets, and local cell towers explained clearly in 6 minutes.', category: 'Internet, digital skills & tutorials', monetisation: 90 },
      { title: 'How Solid-State Batteries Could Give Phones Week-Long Battery Life', angle: 'Clear visual comparison between liquid lithium-ion cells and next-generation solid electrolytes.', category: 'Future technology & discoveries', monetisation: 91 },
      { title: 'Why ARM Laptop Chips Changed Battery Life and Speed Forever', angle: 'Comparing CISC vs ARM architecture simply without engineering jargon.', category: 'Technology news & innovations', monetisation: 90 },
      { title: '10 Useful Websites Everyone Should Bookmark for Everyday Tasks', angle: 'Time-saving web utilities for file conversion, temporary privacy, learning, and clean formatting.', category: 'Apps, websites & software', monetisation: 89 },
      { title: 'How Cloud Storage Syncs Files Across Your Phone and Laptop Instantly', angle: 'Understanding file versioning, local cache vs cloud-only files, and why sync alone is not a backup.', category: 'Internet, digital skills & tutorials', monetisation: 88 },
      { title: 'Free AI Tools That Help Students and Creators Work 3x Faster', angle: 'Researching, summarizing, checking grammar, and organizing notes cleanly using free AI utilities.', category: 'Artificial Intelligence & AI tools', monetisation: 92 },
      { title: 'How Noise-Canceling Headphones Actually Silence the World Around You', angle: 'The simple sound-wave physics behind active noise cancellation vs passive ear seals.', category: 'Smartphones, computers & gadgets', monetisation: 87 },
      { title: 'Public Wi-Fi Risks Explained: What Anyone on the Same Network Can See', angle: 'HTTPS encryption, fake hotspot traps, and simple phone settings to stay safe while traveling.', category: 'Cybersecurity & online safety', monetisation: 92 },
      { title: 'Wi-Fi 7 vs Wi-Fi 6 Explained: What Actually Gets Faster at Home', angle: 'Multi-link channels, congestion reduction, and when upgrading your router actually makes a difference.', category: 'Technology news & innovations', monetisation: 89 },
      { title: 'What Quantum Computing Actually Solves (And What It Never Will)', angle: 'Breaking down qubits simply so anyone can separate real science breakthroughs from hype.', category: 'Future technology & discoveries', monetisation: 90 },
      { title: 'How Your Computer SSD Stores Gigabytes Without Any Moving Parts', angle: 'Floating-gate transistors, read/write cycles, and why leaving free space keeps drives healthy.', category: 'Smartphones, computers & gadgets', monetisation: 88 },
      { title: 'Satellite Internet vs Fiber Optic: How Low-Earth Orbit Changes Connectivity', angle: 'Comparing latency, ground stations, weather interference, and rural internet access.', category: 'Technology news & innovations', monetisation: 90 },
      { title: 'Inside the Next Wave of Smart Glasses & Wearable AI Gadgets', angle: 'How waveguide lenses, tiny microphones, and edge chips pack computing onto your face.', category: 'Smartphones, computers & gadgets', monetisation: 91 },
    ],
    short: [
      { title: 'One Security Setting Stopping 90% of Account Takeovers', angle: 'Why authenticator apps and passkeys beat SMS codes every time.', category: 'Cybersecurity & online safety', monetisation: 90 },
      { title: '5 Browser Shortcuts That Save Hours Every Single Week', angle: 'Reopen closed tabs, switch windows, and jump straight to the address bar.', category: 'Internet, digital skills & tutorials', monetisation: 86 },
      { title: 'Stop Charging Your Phone Overnight Like This — Protect Battery Health', angle: 'Heat vs trickle charge and the 20–80% rule explained simply.', category: 'Smartphones, computers & gadgets', monetisation: 88 },
      { title: 'Never Paste Private Bank or ID Info Into Public AI Chats', angle: 'A 3-second privacy habit before asking AI tools for help.', category: 'Artificial Intelligence & AI tools', monetisation: 89 },
      { title: 'How Websites Know Everything You Click (And One Toggle to Stop It)', angle: 'Third-party tracking pixels and clean browser privacy settings.', category: 'Apps, websites & software', monetisation: 87 },
      { title: 'Why Deleting a File Doesn’t Actually Erase It Immediately', angle: 'How file pointers work on phones, laptops, and USB drives.', category: 'Internet, digital skills & tutorials', monetisation: 86 },
      { title: '3 Free Open-Source Apps Everyone Should Know About', angle: 'Quick tour of diagramming, password vault, and media tools.', category: 'Apps, websites & software', monetisation: 88 },
      { title: 'How to Spot a Fake AI Voice Scam Call in 5 Seconds', angle: 'Urgency traps and the family verification code trick.', category: 'Cybersecurity & online safety', monetisation: 91 },
      { title: 'Why Your USB-C Cable Charges Slowly (Look at This Hidden Spec)', angle: 'Wattage chips, e-markers, and why cheap cables bottleneck fast chargers.', category: 'Smartphones, computers & gadgets', monetisation: 89 },
      { title: 'The Free Browser Setting That Stops Malicious Pop-Up Redirects', angle: 'Block deceptive notifications and rogue permissions in 20 seconds.', category: 'Cybersecurity & online safety', monetisation: 90 },
      { title: 'Why New Phone Cameras Have 3 Lenses Instead of One Giant Lens', angle: 'Focal length physics and periscope prism folding inside thin phones.', category: 'Smartphones, computers & gadgets', monetisation: 88 },
      { title: 'One Website That Checks If Your Email Was Exposed in a Data Breach', angle: 'Verify leaked credentials safely and lock down reused passwords.', category: 'Cybersecurity & online safety', monetisation: 92 },
      { title: 'How AI Noise Removal Cleans Chaotic Background Sound in Real Time', angle: 'Spectral masking explained in 40 seconds for creators and calls.', category: 'Artificial Intelligence & AI tools', monetisation: 88 },
      { title: 'Why Airplane Mode Charges Your Phone Faster (And When It Doesn’t)', angle: 'Cellular radio power draw vs charger wattage limits.', category: 'Smartphones, computers & gadgets', monetisation: 85 },
      { title: 'What Actually Happens When You Clear Browser Cache vs Cookies', angle: 'Stop logging yourself out accidentally while fixing broken sites.', category: 'Internet, digital skills & tutorials', monetisation: 87 },
      { title: 'The Hidden Reason Bluetooth Audio Slightly Lags Behind Video', angle: 'Codec buffering explained simply and how low-latency modes fix it.', category: 'Smartphones, computers & gadgets', monetisation: 86 },
      { title: '3 Hidden Google Drive & Docs Tricks Most People Never Use', angle: 'Version history, offline mode, and instant clean PDF exports.', category: 'Apps, websites & software', monetisation: 87 },
      { title: 'Why E-Ink Screens Can Run Weeks Without Charging', angle: 'Microcapsule pigments vs backlit LCD/OLED power consumption.', category: 'Future technology & discoveries', monetisation: 89 },
    ],
  },
  folktale: {
    long: [
      { title: 'The Blacksmith’s Unbroken Ring — An Animated Story of Patience', angle: 'A young apprentice discovers why rushing craft destroys lasting reputation.', category: 'Village Parables', monetisation: 82 },
      { title: 'How Anansi Outsmarted the Keeper of Three Rivers', angle: 'Clever proverb-driven tale teaching humility and shared prosperity.', category: 'Anansi & Wisdom Tales', monetisation: 83 },
      { title: 'The Baobab Seed That Refused the Storm', angle: 'Why silent root-building matters more than loud seasonal applause.', category: 'Moral Fables', monetisation: 81 },
      { title: 'The Merchant Who Weighed Kindness Against Gold', angle: 'Animated parable showing how integrity outlasts short-term deceit.', category: 'Cultural Folklore', monetisation: 84 },
      { title: 'Three Travelers and the Lantern of Truth', angle: 'Suspenseful folktale with an unforgettable twist ending on honesty.', category: 'West African Folktales', monetisation: 83 },
      { title: 'Why the Weaver Bird Builds Higher Than the Wind', angle: 'Original fable celebrating preparation and resilience before hardship.', category: 'Moral Stories', monetisation: 80 },
    ],
    short: [
      { title: 'The Ancient Proverb About Two Wolves Inside Every Choice', angle: '30-second animated metaphor with sharp visual contrast.', category: 'Proverbs', monetisation: 80 },
      { title: 'Why the Wise Tortoise Let the Boastful Hare Sprint Ahead', angle: 'Micro-story on pacing and quiet preparation.', category: 'Moral Shorts', monetisation: 79 },
      { title: 'The One Word That Saved a Kingdom From War', angle: 'Dramatic cliffhanger proverb short.', category: 'Legends', monetisation: 81 },
      { title: 'Never Mock the Small Stream Before Crossing the Valley', angle: 'Timeless West African proverb visualized.', category: 'Cultural Wisdom', monetisation: 80 },
    ],
  },
  animation: {
    long: [
      { title: 'What Happens Inside Your Brain During 90 Minutes of Unbroken Focus', angle: 'Vector neural animation breaking down attention residue and dopamine reset.', category: 'Vector Science', monetisation: 90 },
      { title: 'How Ancient Desert Architects Cooled Entire Cities Without Electricity', angle: 'Animated wind-catcher airflow physics and thermal mass engineering.', category: 'Animated History', monetisation: 88 },
      { title: 'The Hidden Psychology Behind Why Smart People Delay Important Work', angle: 'Illustrated emotional regulation loops and practical 5-minute action triggers.', category: 'Psychology Animation', monetisation: 89 },
      { title: 'How Undersea Fiber Cables Carry 99% of Global Internet Traffic', angle: 'Animated cross-section of ocean repeaters, sharks, and laser wavelengths.', category: 'Engineering Animation', monetisation: 91 },
      { title: 'Compound Growth Explained With One Glass of Water', angle: '2D visual cartoon showing nonlinear savings, habits, and skill compounding.', category: '2D Money Metaphors', monetisation: 92 },
    ],
    short: [
      { title: 'Why Time Feels Faster Every Year After Age 20 (Visual Proof)', angle: 'Animated memory density explanation in 45 seconds.', category: 'Science Shorts', monetisation: 86 },
      { title: 'The 2-Minute Reset Trick That Clears Mental Fog Instantly', angle: 'Illustrated breathing and visual horizon focus tip.', category: 'Psychology Shorts', monetisation: 85 },
      { title: 'How One Missing Zero Destroyed a $125 Million Spacecraft', angle: 'Fast animated engineering cautionary tale.', category: 'Engineering Shorts', monetisation: 87 },
    ],
  },
  finance: {
    long: [
      { title: 'How Cash-Flow Timing Breaks Profitable Businesses', angle: 'Visualizing accounts receivable vs payable gaps with real business numbers.', category: 'Business Economics', monetisation: 95 },
      { title: 'Emergency Fund Tiers Explained: Freelancers vs Salaried Teams', angle: 'Responsible liquidity buffers without speculative promises.', category: 'Financial Literacy', monetisation: 93 },
      { title: 'How Hidden Subscription Creep Drains 18% of Small Business Margins', angle: 'Quarterly software and recurring vendor audit framework.', category: 'Budgeting Systems', monetisation: 92 },
      { title: 'Understanding Compound Interest vs Inflation Over 20 Years', angle: 'Neutral mathematical walkthrough of purchasing power preservation.', category: 'Financial Education', monetisation: 94 },
    ],
    short: [
      { title: 'The 72-Hour Cooling Rule That Stops Impulse Purchases', angle: 'Simple behavioral finance safeguard anyone can apply.', category: 'Personal Finance', monetisation: 89 },
      { title: 'Why Revenue Growth Can Still Trigger a Cash Crunch', angle: '45-second visual math of inventory lag.', category: 'Business Finance', monetisation: 91 },
    ],
  },
  science: {
    long: [
      { title: 'How Solid Steel Aircraft Carriers Float Across Deep Oceans', angle: 'Animated Archimedes displacement and hull compartmentalization.', category: 'Physics & Engineering', monetisation: 88 },
      { title: 'Why Next-Generation Solid-State Batteries Matter for Grid Storage', angle: 'Clear chemistry breakdown comparing lithium dendrites and safety.', category: 'Clean Energy', monetisation: 90 },
      { title: 'How GPS Satellites Use Einstein’s Relativity Every Microsecond', angle: 'Explaining clock drift and orbital velocity without heavy equations.', category: 'Space & Computing', monetisation: 89 },
    ],
    short: [
      { title: 'Why Bridges Have Tiny Metal Gaps Between Concrete Sections', angle: 'Thermal expansion physics seen in everyday roads.', category: 'Engineering Shorts', monetisation: 85 },
      { title: 'How One Tiny Ocean Microbe Produces Half Our Oxygen', angle: 'Visual spotlight on Prochlorococcus.', category: 'Earth Science', monetisation: 84 },
    ],
  },
};

function computeExactScheduleTime(nicheBucket: string, format: 'long' | 'short', dayIdx: number): string {
  if (format === 'short') {
    const shortTimes = ['17:00', '17:30', '18:00', '19:00', '08:00'];
    return shortTimes[dayIdx % shortTimes.length];
  }
  if (nicheBucket === 'folktale' || nicheBucket === 'animation') {
    const storyTimes = ['16:00', '16:30', '15:00', '17:00'];
    return storyTimes[dayIdx % storyTimes.length];
  }
  if (nicheBucket === 'finance' || nicheBucket === 'tech_business') {
    const b2bTimes = ['13:30', '14:00', '14:30', '15:00'];
    return b2bTimes[dayIdx % b2bTimes.length];
  }
  return '14:30';
}

function getTargetDayOfWeekName(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1, 12, 0, 0));
  return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][dt.getUTCDay()];
}

export function getFreeGoogleAiCapacitySummary(): FreeCapacitySummary {
  const quotas = getAllProviderQuotasReport();
  const projects = getGoogleAiProjectsReport();
  const limits = getProductionLimitsStatus({ includeInFlightRunning: true });
  const alloc = calculateIntelligentAllocation();

  const textQuota = quotas.find((q) => q.id === 'pq-gemini-text');
  const ttsQuota = quotas.find((q) => q.id === 'pq-gemini-tts');
  const proj = projects[0];

  const safeProjRpd = proj?.safeDailyRpdCap ?? 68;
  const safeTtsRpd = ttsQuota?.safeDailyRequestLimit ?? 8;
  const safeTextRpd = textQuota?.safeDailyRequestLimit ?? 68;

  // 1 Long uses ~1 script + 2 TTS calls; 1 Short uses ~1 script + 1 TTS call.
  const maxFullVideosPerDayFreeTier = Math.max(1, alloc.apiOptimalMix?.totalCount || Math.min(safeTextRpd, Math.floor(safeTtsRpd / 1.3)));
  const maxAudioKitsPerDayFreeTier = Math.max(1, Math.min(safeTextRpd, safeTtsRpd));
  const recMix = alloc.recommendedMix || { longCount: 1, shortCount: 4, totalCount: 5 };
  const apiMix = alloc.apiOptimalMix || { longCount: 1, shortCount: 6, totalCount: 7 };

  return {
    tierLabel: proj?.billing_status === 'pay_as_you_go' ? 'Google AI Pay-As-You-Go' : 'Google AI Studio Free-Only Safe Budget',
    dailyRequestsSafetyCap: safeProjRpd,
    ttsDailySafetyCap: safeTtsRpd,
    textDailySafetyCap: safeTextRpd,
    maxFullVideosPerDayFreeTier,
    maxAudioKitsPerDayFreeTier,
    recommendedDailyMix:
      limits.config.enabled === 1
        ? `Shorts-heavy daily mix: up to ${recMix.longCount} Long + ${recMix.shortCount} Shorts (${recMix.totalCount} videos/day remaining right now; Google AI safe budget carries ~${apiMix.longCount} Long + ${apiMix.shortCount} Shorts = ${apiMix.totalCount}/day).`
        : `Google AI Studio safe budget supports up to ${apiMix.longCount} Long + ${apiMix.shortCount} Shorts (${apiMix.totalCount} videos/day).`,
    founderDailyCeilingTotal: limits.config.enabled === 1 ? limits.config.daily_total_max : null,
    remainingTodayLong: alloc.allowedLongNow,
    remainingTodayShort: alloc.allowedShortNow,
    recommendedMix: recMix,
    apiOptimalMix: apiMix,
    note: 'Counts reflect conservative 85% safety limits configured in API & Quota Capacity so Shorts + Long batches finish cleanly without 429 rate limits.',
  };
}

const EXTRA_SUBJECT_BANK: Record<
  string,
  {
    long: Array<{ subject: string; hookPattern: string; category: string }>;
    short: Array<{ subject: string; hookPattern: string; category: string }>;
  }
> = {
  tech_business: {
    long: [
      { subject: 'Local Vector Databases & Private Desktop Search', hookPattern: 'How to Build a Private AI Search Engine on Your Own Files', category: 'Artificial Intelligence & AI tools' },
      { subject: 'Passkeys vs Password Managers vs Hardware Security Keys', hookPattern: 'Why Traditional Passwords Are Dying — Inside Modern Login Security', category: 'Cybersecurity & online safety' },
      { subject: 'OLED vs Mini-LED vs MicroLED Display Tech', hookPattern: 'The Screen Technology Battle Explained Without Engineering Jargon', category: 'Smartphones, computers & gadgets' },
      { subject: 'Edge AI Chips (NPUs) Inside Modern Laptops & Phones', hookPattern: 'Why Every New Phone and Laptop Has an NPU Chip Inside', category: 'Technology news & innovations' },
      { subject: 'Self-Hosting Open-Source Tools on a $5 Cloud Server or Mini PC', hookPattern: 'Replacing 6 Monthly SaaS Subscriptions With Free Open-Source Self-Hosting', category: 'Apps, websites & software' },
      { subject: 'How VPN Tunnels, WireGuard & DNS-Over-HTTPS Protect Traffic', hookPattern: 'What VPNs Actually Hide — And What Websites Can Still Track', category: 'Cybersecurity & online safety' },
      { subject: 'Voice Cloning, Deepfake Detection & Watermarking Tech', hookPattern: 'Inside the AI Race Between Realistic Deepfakes and Detection Tools', category: 'Future technology & discoveries' },
      { subject: 'Open-Weight Multimodal Models vs Proprietary Cloud AI', hookPattern: 'Why Open-Weight AI Models Are Catching Up to Flagship Cloud Giants', category: 'Artificial Intelligence & AI tools' },
      { subject: 'USB-C Power Delivery, Thunderbolt 5 & DisplayPort Alt Mode', hookPattern: 'Why Every USB-C Port Looks Identical But Behaves Completely Differently', category: 'Smartphones, computers & gadgets' },
      { subject: 'Zero-Trust Browser Isolation & Sandbox Security', hookPattern: 'How Malware Escapes Downloads — And How Sandbox Browsers Stop It', category: 'Cybersecurity & online safety' },
      { subject: 'Silicon-Carbon Phone Batteries vs Traditional Lithium-Ion', hookPattern: 'How Phones Suddenly Jumped to 6,000mAh Without Getting Thicker', category: 'Technology news & innovations' },
      { subject: 'Automation Workflows With Webhooks, RSS & Local Scripts', hookPattern: 'Connecting Apps Automatically Without Paying Per-Task Fees', category: 'Internet, digital skills & tutorials' },
      { subject: 'How RISC-V Open Chip Architecture Challenges Intel & ARM', hookPattern: 'The Open-Source Processor Architecture Quietly Entering Billions of Devices', category: 'Future technology & discoveries' },
      { subject: 'Smart Home Matter Protocol & Local Thread Mesh Networks', hookPattern: 'Fixing Smart Home Lag and Cloud Outages With Local Matter Devices', category: 'Smartphones, computers & gadgets' },
      { subject: 'Image Compression AVIF vs WebP vs JPEG XL', hookPattern: 'Why Websites Still Look Crisp While Loading Twice as Fast', category: 'Internet, digital skills & tutorials' },
      { subject: 'Humanoid Robotics Actuators, Tactile Sensors & World Models', hookPattern: 'Why Folding Laundry Is Harder for Robots Than Beating Chess Champions', category: 'Future technology & discoveries' },
      { subject: 'Browser Extensions Manifest V3 & Privacy-First Ad Filtering', hookPattern: 'How Modern Browser Extensions Work Behind the Scenes', category: 'Apps, websites & software' },
      { subject: 'eSIM Provisioning, Satellite SOS & Direct-to-Cell Towers', hookPattern: 'How Your Phone Connects Without a Physical SIM Card or Cell Tower', category: 'Technology news & innovations' },
    ],
    short: [
      { subject: 'Why Reusing One Password Breaks 12 Accounts in Minutes', hookPattern: 'How Credential Stuffing Bots Test Your Email Automatically', category: 'Cybersecurity & online safety' },
      { subject: 'The Hidden Windows & Mac Clipboard History Shortcut', hookPattern: 'Never Re-Copy Text Twice With This Built-In Shortcut', category: 'Internet, digital skills & tutorials' },
      { subject: 'Why Dark Mode Saves Battery Only on OLED Screens', hookPattern: 'OLED Self-Lit Pixels vs Always-On LCD Backlights', category: 'Smartphones, computers & gadgets' },
      { subject: 'How QR Code Phishing ("Quishing") Tricks Camera Scanners', hookPattern: 'Check This Preview URL Before Opening Any Public QR Code', category: 'Cybersecurity & online safety' },
      { subject: 'Why Cheap HDMI Cables Drop 4K 120Hz Signals', hookPattern: 'HDMI 2.1 Bandwidth vs Old Copper Cables Explained in 40 Seconds', category: 'Smartphones, computers & gadgets' },
      { subject: 'What Happens When You Use Private / Incognito Mode', hookPattern: 'What Incognito Actually Hides — And Who Still Sees Your Activity', category: 'Internet, digital skills & tutorials' },
      { subject: 'How GPS Works Underground Never — Wait, How Wi-Fi Positioning Works', hookPattern: 'How Your Phone Finds Your Street Even With GPS Turned Off', category: 'Technology news & innovations' },
      { subject: 'Why 60Hz vs 120Hz Displays Feel Night-and-Day Different', hookPattern: 'Frame Time in Milliseconds Explained With One Simple Animation', category: 'Smartphones, computers & gadgets' },
      { subject: 'The 10-Second Check to Verify If a Software Download Is Authentic', hookPattern: 'SHA-256 Checksums and Official Domain Verification Made Simple', category: 'Cybersecurity & online safety' },
      { subject: 'Why AI Chatbots Confidently Invent Wrong Citations (Hallucinations)', hookPattern: 'Next-Token Probability vs Fact Lookup Explained Simply', category: 'Artificial Intelligence & AI tools' },
      { subject: 'One Free Open-Source Screen Recorder With Zero Watermarks', hookPattern: 'Stop Paying Subscriptions for Simple Screen Capture & Trim', category: 'Apps, websites & software' },
      { subject: 'How NFC Tap-to-Pay Tokenizes Your Card Without Sharing Numbers', hookPattern: 'Why Mobile Wallet Payments Are Safer Than Swiping Plastic Cards', category: 'Cybersecurity & online safety' },
      { subject: 'Why SSDs Slow Down When 95% Full', hookPattern: 'SLC Write Cache and Wear-Leveling Explained in 45 Seconds', category: 'Smartphones, computers & gadgets' },
      { subject: 'How WebAssembly Runs Video Editors Right Inside Your Browser', hookPattern: 'Why Modern Web Apps Feel Like Native Desktop Software', category: 'Apps, websites & software' },
      { subject: 'Why Laptop Fans Spin Loud During Simple Video Calls', hookPattern: 'Hardware Video Encoding vs CPU Software Compression', category: 'Smartphones, computers & gadgets' },
      { subject: 'How Spatial Audio Tricks Your Brain Using Two Earbuds', hookPattern: 'Head-Related Transfer Functions & Micro-Millisecond Delays', category: 'Technology news & innovations' },
      { subject: 'One URL Trick to Remove Tracking Parameters Before Sharing Links', hookPattern: 'Strip ?utm_ and Referral Trackers Cleanly in 3 Seconds', category: 'Internet, digital skills & tutorials' },
      { subject: 'Why Foldables Use Ultra-Thin Glass Plus Polymer Layers', hookPattern: 'How Bendable Displays Survive 200,000 Folds Without Snapping', category: 'Future technology & discoveries' },
      { subject: 'How DNS Filtering Blocks Ad & Malware Domains Network-Wide', hookPattern: 'Change One Router DNS Setting for Faster, Cleaner Browsing', category: 'Cybersecurity & online safety' },
      { subject: 'Why AI Image Generators Used to Struggle With Hands & Text', hookPattern: 'Diffusion Noise Schedules vs Tokenized Typography Explained', category: 'Artificial Intelligence & AI tools' },
      { subject: 'How Find-My Networks Locate Lost Earbuds Offline', hookPattern: 'Encrypted Bluetooth Beacons Relayed by Passing Phones', category: 'Technology news & innovations' },
      { subject: 'Stop Clicking "Accept All Cookies" — Use This 2-Second Browser Rule', hookPattern: 'Reject Non-Essential Trackers Automatically Across Websites', category: 'Apps, websites & software' },
      { subject: 'Why LiDAR Sensors Help Night-Mode Portraits Focus Instantly', hookPattern: 'Time-of-Flight Infrared Laser Mapping on Modern Phones', category: 'Smartphones, computers & gadgets' },
      { subject: 'How End-to-End Encryption Locks Messages Even From Servers', hookPattern: 'Public/Private Key Handshakes Explained Visually in 45 Seconds', category: 'Cybersecurity & online safety' },
    ],
  },
  animation: {
    long: [
      { subject: 'The Zeigarnik Effect & Why Unfinished Tasks Haunt Your Memory', hookPattern: 'Why Your Brain Cannot Stop Thinking About Half-Done Work', category: 'Psychology Animation' },
      { subject: 'How Container Ships & Global Supply Chains Move Millions of Boxes', hookPattern: 'Animated Journey of One Package Across Oceans, Ports & Customs', category: 'Engineering Animation' },
      { subject: 'Parkinson’s Law: Why 2-Hour Tasks Stretch to Fill Whole Days', hookPattern: '2D Cartoon Breakdown of Deadlines, Focus & Parkinson’s Law', category: 'Productivity Animation' },
      { subject: 'How Roman Concrete Self-Healed for 2,000 Years in Seawater', hookPattern: 'Animated Chemistry Mystery: Why Ancient Harbors Outlast Modern Steel', category: 'Animated History' },
      { subject: 'The Cobra Effect: When Good Incentives Backfire Spectacularly', hookPattern: 'Stickman Cartoon Stories of Unintended Consequences in Economics', category: 'Behavioral Economics' },
      { subject: 'How Sleep Cleans Metabolic Waste Inside Your Brain Every Night', hookPattern: '2D Glymphatic System Animation: What Happens While You Sleep', category: 'Vector Science' },
    ],
    short: [
      { subject: 'The Spotlight Effect: Why Nobody Notices Your Mistakes as Much as You Think', hookPattern: 'Stickman Cartoon Proof of Social Anxiety vs Reality', category: 'Psychology Shorts' },
      { subject: 'Why Airplanes Always Fly Curved Arcs Instead of Straight Lines', hookPattern: '3D Globe vs Flat Map Projection Illusion in 40 Seconds', category: 'Science Shorts' },
      { subject: 'The 5-Second Rule That Defeats Procrastination Friction', hookPattern: 'How Activation Energy Works Inside the Human Brain', category: 'Productivity Shorts' },
      { subject: 'Why Elevators Have Mirrors (It Has Nothing to Do With Looks)', hookPattern: 'Animated Behavioral Design Trick From 1950s Skyscrapers', category: 'Design Psychology' },
    ],
  },
  folktale: {
    long: [
      { subject: 'The Potter Who Refused to Rush the Kiln', hookPattern: 'An Animated Parable on Craftsmanship, Patience & Quiet Excellence', category: 'Village Parables' },
      { subject: 'The Drum That Only Answered Honest Hands', hookPattern: 'A Suspenseful West African Folktale on Accountability', category: 'Cultural Folklore' },
      { subject: 'The River Ferryman and the Two Sacks of Salt', hookPattern: 'Animated Proverb Story About Fairness and Greed', category: 'Moral Fables' },
      { subject: 'The Girl Who Learned the Language of the Wind', hookPattern: 'Animated Legend on Listening Before Acting', category: 'Moral Stories' },
    ],
    short: [
      { subject: 'Why the Wise Owl Never Argued With the Crow at Noon', hookPattern: '30-Second Animated Proverb on Choosing Your Battles', category: 'Proverbs' },
      { subject: 'The Cracked Clay Pot That Watered Flowers Along the Path', hookPattern: 'Animated Parable About Turning Flaws Into Quiet Purpose', category: 'Moral Shorts' },
    ],
  },
  finance: {
    long: [
      { subject: 'Unit Economics & Gross Margin vs Net Profit Explained Visually', hookPattern: 'Why High-Revenue Companies Still Lose Money on Every Sale', category: 'Business Economics' },
      { subject: 'The True Cost of Car Loans, Depreciation & Opportunity Cost', hookPattern: 'Visualizing 5-Year Vehicle Ownership Math Plainly', category: 'Financial Literacy' },
      { subject: 'How Supply, Demand & Inventory Bullwhip Effects Trigger Price Spikes', hookPattern: 'Animated Economics of Everyday Storefront Prices', category: 'Economics' },
    ],
    short: [
      { subject: 'Sunk Cost Fallacy: Why People Keep Pouring Money Into Bad Plans', hookPattern: 'One Decision Rule That Protects Your Budget Immediately', category: 'Behavioral Finance' },
      { subject: 'Fixed vs Variable Expenses: The 10-Minute Audit', hookPattern: 'How One Recurring Audit Reveals Hidden Margin Leaks', category: 'Personal Finance' },
    ],
  },
  science: {
    long: [
      { subject: 'How Wind Turbines Capture Energy Without Violating Betz’s Limit', hookPattern: 'Visual Aerodynamics: Why Turbines Have 3 Blades Instead of 10', category: 'Physics & Engineering' },
      { subject: 'How Deep-Sea Submersibles Survive Crushing Ocean Pressure', hookPattern: 'Titanium Spheres, Buoyancy Foam & Implosion Physics Explained', category: 'Marine Engineering' },
      { subject: 'How CRISPR Gene Editing Cuts and Repairs DNA Sequences', hookPattern: 'Plain-English Molecular Animation of Guide RNA & Cas9', category: 'Biotechnology' },
    ],
    short: [
      { subject: 'Why Ice Floats — And Why Life on Earth Depends on That Anomaly', hookPattern: 'Hydrogen Bond Geometry Explained in 40 Seconds', category: 'Earth Science' },
      { subject: 'How Gecko Feet Stick to Glass Without Any Glue', hookPattern: 'Van der Waals Microscopic Hair Physics Visualized', category: 'Physics Shorts' },
    ],
  },
};

const TOPIC_LENSES_LONG = [
  'Architecture & How It Works Under the Hood',
  'Real-World Failure Modes & Fixes',
  'Hands-On Comparison & Trade-Offs',
  'Hidden Security & Privacy Implications',
  'Cost vs Performance Breakdown',
  'Practical Everyday Setup Guide',
  'Myths vs Measurable Reality',
  'Evolution From Early Prototypes to Modern Standards',
  'Beginner Mistakes vs Pro Workflows',
  'Future Roadmap & Next 3 Years',
];

const TOPIC_LENSES_SHORT = [
  'The 3-Second Mistake Almost Everyone Makes',
  'One Hidden Setting Most People Never Notice',
  'Before vs After Visual Test',
  'Why Conventional Advice Gets This Backwards',
  'The Fastest 30-Second Fix',
  'What Actually Happens Behind the Scenes',
  'Myth vs Measured Reality Check',
  'The Overlooked Spec That Changes Everything',
];

const ROUND_MODIFIERS_LONG = [
  'Beginner-Friendly Setup & Essentials',
  'Advanced Pro Workflow & Optimization',
  'Security, Privacy & Risk Checklist',
  'Everyday Troubleshooting & Fixes',
  'Real-World Performance Comparison',
  'Under-the-Hood Architecture Tour',
];

const ROUND_MODIFIERS_SHORT = [
  'Quick 45-Second Check',
  'Mobile & Everyday Habit',
  'Common Hidden Trap',
  'Zero-Cost Fix',
  'Privacy & Safety Angle',
  'Fast Visual Breakdown',
];

function buildDistinctCalendarCandidate(
  bucket: string,
  format: 'long' | 'short',
  cursor: number,
  framework: string
): { title: string; angle: string; category: string; monetisation: number } {
  const seedGroup = NICHE_SEEDS[bucket] || NICHE_SEEDS.tech_business;
  const seedPool = seedGroup[format].length > 0 ? seedGroup[format] : NICHE_SEEDS.tech_business[format];
  const extraGroup = EXTRA_SUBJECT_BANK[bucket] || EXTRA_SUBJECT_BANK.tech_business;
  const extraPool = extraGroup[format].length > 0 ? extraGroup[format] : EXTRA_SUBJECT_BANK.tech_business[format];

  // Cycle 0: primary curated seeds; Cycle 1: curated extra subjects (never repeating Cycle 0 titles!)
  if (cursor < seedPool.length) {
    const s = seedPool[cursor];
    return {
      title: s.title,
      angle: `${s.angle} [${framework}]`,
      category: s.category,
      monetisation: s.monetisation,
    };
  }

  const afterSeeds = cursor - seedPool.length;
  if (afterSeeds < extraPool.length) {
    const ex = extraPool[afterSeeds];
    return {
      title: ex.hookPattern,
      angle: `${ex.subject} — ${framework}`,
      category: ex.category,
      monetisation: 89,
    };
  }

  // Later months: rotate across distinct EXTRA_SUBJECT_BANK topics combined with distinct editorial lenses & modifiers
  const comboIndex = afterSeeds - extraPool.length;
  const subjectPool = extraPool;
  const lenses = format === 'short' ? TOPIC_LENSES_SHORT : TOPIC_LENSES_LONG;
  const roundModifiers = format === 'short' ? ROUND_MODIFIERS_SHORT : ROUND_MODIFIERS_LONG;
  const subj = subjectPool[comboIndex % subjectPool.length];
  const lensIdx = Math.floor(comboIndex / subjectPool.length);
  const lens = lenses[lensIdx % lenses.length];
  const roundNum = Math.floor(lensIdx / lenses.length);

  if (roundNum === 0) {
    return {
      title: `${subj.subject}: ${lens}`,
      angle: `Distinct deep focus on ${subj.subject} through ${lens} [${framework}].`,
      category: subj.category,
      monetisation: 88,
    };
  }

  const modifier = roundModifiers[(roundNum - 1) % roundModifiers.length];
  const cycleTag = roundNum > roundModifiers.length ? ` (#${roundNum + 1})` : '';
  return {
    title: `${modifier} for ${subj.subject} — ${lens}${cycleTag}`,
    angle: `Fresh ${modifier.toLowerCase()} perspective on ${subj.subject} (${lens}) [${framework}].`,
    category: subj.category,
    monetisation: 87,
  };
}

export function ensure365CalendarForWorkspace(
  workspaceId: string,
  options: {
    forceRegenerate?: boolean;
    channelIds?: string[];
    longPerWeek?: number;
    productionType?: 'video' | 'audio_kit';
  } = {}
): number {
  const existingCount = (
    db.prepare('SELECT COUNT(*) as c FROM release_calendar WHERE workspace_id = ?').get(workspaceId) as {
      c: number;
    }
  ).c;

  // Auto-upgrade legacy planned slots if they still contain recycled "(2026 Playbook)" template clones
  const hasClonedPlaybookRows =
    existingCount >= 365 &&
    !options.forceRegenerate &&
    (
      db
        .prepare(
          `SELECT COUNT(*) as c FROM release_calendar
           WHERE workspace_id = ? AND status = 'planned' AND title LIKE '%(2026 Playbook)%'`
        )
        .get(workspaceId) as { c: number }
    ).c > 0;

  if (existingCount >= 365 && !options.forceRegenerate && !hasClonedPlaybookRows) {
    return existingCount;
  }

  const shouldRegeneratePlanned = Boolean(options.forceRegenerate || hasClonedPlaybookRows);

  const allChannels = db
    .prepare(`SELECT * FROM channels WHERE workspace_id = ? ORDER BY CASE WHEN status = 'active' THEN 0 ELSE 1 END, created_at ASC`)
    .all(workspaceId) as Array<ChannelRecord & { niche_style?: string; region?: string; status?: string }>;

  if (allChannels.length === 0) return 0;

  let chosenChannels = options.channelIds?.length
    ? allChannels.filter((c) => options.channelIds!.includes(c.id))
    : allChannels.filter((c) => c.status === 'active' && c.id !== 'ch-finance-wealth');

  if (chosenChannels.length === 0) {
    chosenChannels = [allChannels.find((c) => c.id !== 'ch-finance-wealth') || allChannels[0]];
  }

  const limits = getProductionLimitsStatus();
  const tz = limits.config.timezone || 'Africa/Lagos';
  const todayDate = getCalendarBoundaries(new Date(), tz).todayDate;

  // Preserve already queued or produced calendar slots on regenerate so nothing running/done is lost
  const preservedByDateAndFormat = new Map<string, number>();
  const lockedTitles: string[] = [];
  if (shouldRegeneratePlanned) {
    const locked = db
      .prepare(
        `SELECT * FROM release_calendar WHERE workspace_id = ? AND status IN ('queued', 'produced', 'skipped')`
      )
      .all(workspaceId) as ReleaseCalendarSlot[];
    for (const row of locked) {
      const k = `${row.scheduled_date}::${row.format}`;
      preservedByDateAndFormat.set(k, (preservedByDateAndFormat.get(k) || 0) + 1);
      lockedTitles.push(row.title);
    }
    db.prepare(`DELETE FROM release_calendar WHERE workspace_id = ? AND status = 'planned'`).run(workspaceId);
  }

  // Gather existing unproduced topics so user's queued topics get priority placement first!
  const unproducedTopics = db
    .prepare(
      `SELECT id, channel_id, title, angle, format, category, monetisation_score, overall_score
       FROM topics
       WHERE workspace_id = ? AND status IN ('idea', 'planned')
       ORDER BY (COALESCE(monetisation_score, 0) + overall_score) DESC, created_at ASC`
    )
    .all(workspaceId) as Array<{
    id: string;
    channel_id: string;
    title: string;
    angle: string;
    format: 'long' | 'short';
    category: string;
    monetisation_score: number;
    overall_score: number;
  }>;

  const existingTitleHistory: string[] = [
    ...getWorkspaceExistingTitles(workspaceId)
      .filter((e) => e.source !== 'topic' || e.status === 'produced' || e.status === 'in_production')
      .map((e) => e.title),
    ...lockedTitles,
  ];
  const exactUsedSet = new Set<string>(existingTitleHistory.map((t) => t.toLowerCase().trim()));
  // Fuzzy-check only against real pre-existing workspace assets (keeps 365-day generation O(N) instead of O(N^2))
  const isTitleTaken = (candidate: string) =>
    exactUsedSet.has(candidate.toLowerCase().trim()) ||
    existingTitleHistory.some((prev) => areTitlesDuplicateOrTooSimilar(candidate, prev));
  const markTitleTaken = (t: string) => {
    exactUsedSet.add(t.toLowerCase().trim());
  };

  const topicPoolByChannelAndFmt = new Map<string, typeof unproducedTopics>();
  for (const t of unproducedTopics) {
    if (isTitleTaken(t.title)) continue;
    const key = `${t.channel_id}::${t.format}`;
    const arr = topicPoolByChannelAndFmt.get(key) || [];
    arr.push(t);
    topicPoolByChannelAndFmt.set(key, arr);
  }

  const seedCursorByBucket = new Map<string, number>();
  const insertStmt = db.prepare(`
    INSERT OR IGNORE INTO release_calendar (
      id, workspace_id, channel_id, topic_id, day_number, scheduled_date,
      format, production_type, narrative_framework, title, angle, category,
      upload_time_wat, schedule_window_label, audience_timezone_window, best_days_note,
      monetisation_score, copyright_status, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'planned')
  `);

  const writeAllTx = db.transaction(() => {
    for (let day = 1; day <= 365; day++) {
      const dateStr = shiftDays(todayDate, day - 1);
      const dayOfWeek = getTargetDayOfWeekName(dateStr);
      const ch = chosenChannels[(day - 1) % chosenChannels.length];
      const bucket = detectNicheBucket(ch.niche, ch.niche_style);

      // Shorts perform strongly on YouTube: schedule 2 Shorts every day, PLUS 1 Long-Form 4 days/week (Mon/Tue/Thu/Sat + Day 1 & Day 2)!
      const includeLongToday =
        bucket === 'folktale' || bucket === 'animation'
          ? ['Wednesday', 'Friday', 'Sunday'].includes(dayOfWeek) || day <= 2
          : ['Monday', 'Tuesday', 'Thursday', 'Saturday'].includes(dayOfWeek) || day <= 2;

      const dayFormats: Array<{ format: 'long' | 'short'; slotTag: string; timeOverride?: string }> = includeLongToday
        ? [
            { format: 'long', slotTag: 'long', timeOverride: computeExactScheduleTime(bucket, 'long', day - 1) },
            { format: 'short', slotTag: 's1', timeOverride: '17:30' },
            { format: 'short', slotTag: 's2', timeOverride: '20:00' },
          ]
        : [
            { format: 'short', slotTag: 's1', timeOverride: '12:30' },
            { format: 'short', slotTag: 's2', timeOverride: '17:30' },
            { format: 'short', slotTag: 's3', timeOverride: '20:00' },
          ];

      let preservedLongConsumed = 0;
      let preservedShortConsumed = 0;

      for (let fIdx = 0; fIdx < dayFormats.length; fIdx++) {
        const entry = dayFormats[fIdx];
        const format = entry.format;
        const lockedCountForFormat = preservedByDateAndFormat.get(`${dateStr}::${format}`) || 0;
        if (format === 'long' && preservedLongConsumed < lockedCountForFormat) {
          preservedLongConsumed++;
          continue;
        }
        if (format === 'short' && preservedShortConsumed < lockedCountForFormat) {
          preservedShortConsumed++;
          continue;
        }
        const framework = NARRATIVE_FRAMEWORKS[(day - 1 + fIdx) % NARRATIVE_FRAMEWORKS.length];

        let topicId: string | null = null;
        let title = '';
        let angle = '';
        let category = 'General';
        let monScore = 88;

        const specificPool = topicPoolByChannelAndFmt.get(`${ch.id}::${format}`) || [];
        const fallbackPool = topicPoolByChannelAndFmt.get(`${ch.id}::long`) || topicPoolByChannelAndFmt.get(`${ch.id}::short`) || [];
        const pickedTopic = specificPool.shift() || (format === 'long' ? fallbackPool.shift() : undefined);

        if (pickedTopic && !isTitleTaken(pickedTopic.title)) {
          topicId = pickedTopic.id;
          title = pickedTopic.title;
          angle = pickedTopic.angle || `Produced with ${framework} framing for maximum audience retention.`;
          category = pickedTopic.category || 'Evergreen Education';
          monScore = pickedTopic.monetisation_score || pickedTopic.overall_score || 88;
          markTitleTaken(title);
        } else {
          const cursorKey = `${bucket}::${format}`;
          let cursor = seedCursorByBucket.get(cursorKey) || 0;
          let candidate = buildDistinctCalendarCandidate(bucket, format, cursor, framework);
          seedCursorByBucket.set(cursorKey, cursor + 1);

          for (let attempt = 0; attempt < 25 && isTitleTaken(candidate.title); attempt++) {
            cursor = seedCursorByBucket.get(cursorKey) || cursor + 1;
            seedCursorByBucket.set(cursorKey, cursor + 1);
            candidate = buildDistinctCalendarCandidate(bucket, format, cursor, framework);
          }

          title = candidate.title;
          if (exactUsedSet.has(title.toLowerCase().trim())) {
            title = `${candidate.title} — Day ${day}.${fIdx + 1}`;
          }
          markTitleTaken(title);
          angle = candidate.angle;
          category = candidate.category;
          monScore = candidate.monetisation;
        }

        const ytSched = getYouTubePostingSchedule({
          niche: ch.niche,
          nicheStyle: ch.niche_style,
          region: ch.region,
          format,
          studioTimezone: tz,
        });

        const uploadTimeWat = entry.timeOverride || computeExactScheduleTime(bucket, format, day - 1 + fIdx);
        const id = `cal-${workspaceId}-${dateStr}-${entry.slotTag}`;
        const prodType = options.productionType || 'video';

        insertStmt.run(
          id,
          workspaceId,
          ch.id,
          topicId,
          day,
          dateStr,
          format,
          prodType,
          framework,
          title,
          angle,
          category,
          uploadTimeWat,
          ytSched.primaryWindowLocal,
          ytSched.targetAudienceWindow,
          `${dayOfWeek} · Best niche days: ${ytSched.bestDaysOfWeek.join(', ')}`,
          monScore,
          '100% Copyright-Free (Original AI Script, Neural Voice, Procedural/Licensed Visuals & Advertiser-Safe Framing)'
        );
      }
    }
  });

  writeAllTx.immediate();

  return (
    db.prepare('SELECT COUNT(DISTINCT scheduled_date) as c FROM release_calendar WHERE workspace_id = ?').get(workspaceId) as {
      c: number;
    }
  ).c;
}

export function get365CalendarView(workspaceId: string) {
  ensure365CalendarForWorkspace(workspaceId);

  const limits = getProductionLimitsStatus();
  const tz = limits.config.timezone || 'Africa/Lagos';
  const todayDate = getCalendarBoundaries(new Date(), tz).todayDate;
  const tomorrowDate = shiftDays(todayDate, 1);

  const rows = db
    .prepare(
      `SELECT rc.*, COALESCE(c.name, 'Channel') as channel_name, COALESCE(c.niche, 'Education') as channel_niche
       FROM release_calendar rc
       LEFT JOIN channels c ON c.id = rc.channel_id
       WHERE rc.workspace_id = ?
       ORDER BY rc.scheduled_date ASC, rc.day_number ASC, CASE WHEN rc.format = 'long' THEN 0 ELSE 1 END, rc.upload_time_wat ASC`
    )
    .all(workspaceId) as ReleaseCalendarSlot[];

  const todaySlots = rows.filter((r) => r.scheduled_date === todayDate);
  const tomorrowSlots = rows.filter((r) => r.scheduled_date === tomorrowDate);
  const next7Days = rows.filter((r) => r.scheduled_date >= todayDate && r.scheduled_date <= shiftDays(todayDate, 6));

  const producedCount = rows.filter((r) => r.status === 'produced').length;
  const queuedCount = rows.filter((r) => r.status === 'queued').length;
  const plannedCount = rows.filter((r) => r.status === 'planned').length;
  const uniqueDays = new Set(rows.map((r) => r.scheduled_date)).size;

  return {
    timezone: tz,
    todayDate,
    tomorrowDate,
    tomorrowDayLabel: `${tomorrowDate} (${getTargetDayOfWeekName(tomorrowDate)})`,
    totalDays: uniqueDays || 365,
    totalSlots: rows.length,
    stats: {
      producedCount,
      queuedCount,
      plannedCount,
    },
    freeCapacitySummary: getFreeGoogleAiCapacitySummary(),
    todaySlots,
    tomorrowSlots,
    next7Days,
    calendarDays: rows,
  };
}
