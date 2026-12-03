import {
  ArrowRight,
  Calendar,
  Check,
  Clapperboard,
  Download,
  FileText,
  Film,
  Image as ImageIcon,
  Layers,
  Lock,
  Menu,
  Mic,
  Scissors,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import heroStudioImg from '../assets/images/tubamintai_hero_studio_1795173024400.jpg';
import nicheFolktalesImg from '../assets/images/tubamintai_niche_folktales_1795173025677.jpg';
import nicheTechImg from '../assets/images/tubamintai_niche_tech_1795173024976.jpg';
import workflowKitImg from '../assets/images/tubamintai_workflow_kit_1795173025982.jpg';
import {
  enterFounderSession,
  fetchPublicCatalog,
  formatBytes,
  formatPlanPrice,
  setAuthSession,
} from '../lib/api';
import { PublicCatalogResponse, SubscriptionPlan, WorkspaceAccount, WorkspaceUser } from '../types';

interface Props {
  isAuthenticated: boolean;
  workspace: WorkspaceAccount | null;
  pinProtected: boolean;
  onEnterStudio: (section?: 'downloads' | 'overview' | 'billing') => void;
  onSessionUpdated: () => void;
}

const CAPABILITIES = [
  {
    num: '01',
    icon: Clapperboard,
    title: 'AI Video Production',
    summary: 'Turn any idea or researched topic into an MP4 with synchronized scenes, narration, captions, and QC.',
  },
  {
    num: '02',
    icon: Layers,
    title: 'Bulk Batch Workflows (5 / 10 / 20)',
    summary: 'Queue batches of 5, 10, or 20 non-repeating videos with pre-flight quota and cost estimation.',
  },
  {
    num: '03',
    icon: ImageIcon,
    title: 'Original Thumbnail Generation',
    summary: 'High-contrast 1280x720 and 1080x1920 PNG/JPG covers rendered automatically per episode.',
  },
  {
    num: '04',
    icon: FileText,
    title: 'Non-Repeating Script Writing',
    summary: 'Concept similarity checks prevent repetitive topics and draft fresh scene-by-scene scripts.',
  },
  {
    num: '05',
    icon: Mic,
    title: 'AI Voiceover & Narration',
    summary: 'Multi-voice neural narration tuned to documentary exposés, tutorials, animation, or storytelling.',
  },
  {
    num: '06',
    icon: Scissors,
    title: 'Built-in Video Editing & Trimming',
    summary: 'Adjust trim start/end points, music bed options, vertical 9:16 cuts, and burned subtitles.',
  },
  {
    num: '07',
    icon: Download,
    title: 'Three-Stage Download Centre',
    summary: 'Track Ready to Download, Downloaded Not Used, and Already Used packages across dates.',
  },
  {
    num: '08',
    icon: Calendar,
    title: 'Content Scheduling & Cadence',
    summary: 'Assign future release windows and weekly series themes without rushing daily output.',
  },
  {
    num: '09',
    icon: Upload,
    title: 'Manual YouTube Upload Companion',
    summary: 'Ready-to-copy titles, chapters, tags, and policy checklists — never auto-uploading behind your back.',
  },
  {
    num: '10',
    icon: ShieldCheck,
    title: 'Automated Policy & Licensing Audits',
    summary: 'Verifies asset provenance, synthetic disclosure notes, and originality before export.',
  },
];

const HOW_IT_WORKS = [
  { step: '01', title: 'Define Your Niche', text: 'Select AI & Business, African Folktales, Animation, Education, Finance, or custom topics.' },
  { step: '02', title: 'Plan Single or Bulk Slates', text: 'Pick 1 episode or configure a 5, 10, or 20-video batch with scheduled dates.' },
  { step: '03', title: 'Generate Script & Voice', text: 'Review editable scenes, narration tone, and regional language preferences.' },
  { step: '04', title: 'Render & Trim in Studio', text: 'Produce 16:9 long-form or 9:16 Shorts with custom trim bounds and audio options.' },
  { step: '05', title: 'Pick Up Complete ZIPs', text: 'Download verified MP4s, PNG/JPG thumbnails, SRT/VTT captions, and scripts in Download Centre.' },
  { step: '06', title: 'Publish On Your Terms', text: 'Upload manually in YouTube Studio using the SEO metadata and mark videos Used.' },
];

const FEATURED_NICHES = [
  'AI & Business Tech',
  'Cartoon & Animation',
  'African Folktales',
  'Finance & Economics',
  'Science & Space',
  'Culinary & Nutrition',
  'Tutorials & Education',
  'Custom Global Niches',
];

export function LandingPageView({
  isAuthenticated,
  workspace,
  pinProtected,
  onEnterStudio,
  onSessionUpdated,
}: Props) {
  const [catalog, setCatalog] = useState<PublicCatalogResponse | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Registration & Sign-In Modals
  const [authModal, setAuthModal] = useState<'register' | 'signin' | null>(null);
  const [signinTab, setSigninTab] = useState<'customer' | 'founder'>('customer');
  const [legalModal, setLegalModal] = useState<'privacy' | 'terms' | 'refund' | null>(null);

  // Register state
  const [workspaceName, setWorkspaceName] = useState('');
  const [fullName, setFullName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regNiche, setRegNiche] = useState('AI & Business Technology');
  const [regStyle, setRegStyle] = useState('documentary');
  const [regLanguage, setRegLanguage] = useState('English');
  const [regTimezone, setRegTimezone] = useState(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch {
      return 'UTC';
    }
  });
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [verificationNotice, setVerificationNotice] = useState<string | null>(null);

  // Sign-In state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [founderPin, setFounderPin] = useState('');

  // Image graceful fallbacks
  const [heroImgOk, setHeroImgOk] = useState(true);
  const [workflowImgOk, setWorkflowImgOk] = useState(true);
  const [techImgOk, setTechImgOk] = useState(true);
  const [folkImgOk, setFolkImgOk] = useState(true);

  useEffect(() => {
    fetchPublicCatalog()
      .then(setCatalog)
      .catch(() => {
        // fail quietly if backend restarting
      });
  }, []);

  async function handleRegisterSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      const res = await fetch('/api/auth/register-customer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          workspaceName,
          fullName,
          email: regEmail,
          password: regPassword,
          defaultNiche: regNiche,
          nicheStyle: regStyle,
          language: regLanguage,
          timezone: regTimezone,
          region: 'Global',
          acceptTerms,
        }),
      });
      const body = (await res.json()) as {
        error?: string;
        sessionToken?: string;
        mediaToken?: string;
        expiresAt?: string;
        workspace?: WorkspaceAccount;
        user?: WorkspaceUser;
        verificationCodePreview?: string;
      };
      if (!res.ok) throw new Error(body.error || 'Unable to register workspace.');

      setAuthSession({
        sessionToken: body.sessionToken,
        mediaToken: body.mediaToken,
        expiresAt: body.expiresAt,
        workspace: body.workspace || null,
        user: body.user || null,
        enterStudio: true,
      });

      if (body.verificationCodePreview) {
        setVerificationNotice(
          `Workspace created! Your verification code is ${body.verificationCodePreview} — verify it inside Account & Billing.`
        );
      }

      onSessionUpdated();
      onEnterStudio(body.verificationCodePreview ? 'billing' : 'downloads');
      setAuthModal(null);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleCustomerSignIn(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      const res = await fetch('/api/auth/login-customer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ email: loginEmail, password: loginPassword }),
      });
      const body = (await res.json()) as {
        error?: string;
        sessionToken?: string;
        mediaToken?: string;
        expiresAt?: string;
        workspace?: WorkspaceAccount;
        user?: WorkspaceUser;
      };
      if (!res.ok) throw new Error(body.error || 'Invalid credentials.');

      setAuthSession({
        sessionToken: body.sessionToken,
        mediaToken: body.mediaToken,
        expiresAt: body.expiresAt,
        workspace: body.workspace || null,
        user: body.user || null,
        enterStudio: true,
      });
      onSessionUpdated();
      setAuthModal(null);
      onEnterStudio('downloads');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleFounderSignIn(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      const res = await enterFounderSession(founderPin.trim() || undefined);
      if (!res.ok) {
        throw new Error(res.error || 'Founder Studio verification failed.');
      }
      onSessionUpdated();
      setAuthModal(null);
      onEnterStudio('downloads');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Founder access failed.');
    } finally {
      setAuthBusy(false);
    }
  }

  const plans: SubscriptionPlan[] = catalog?.plans || [];

  return (
    <div className="min-h-screen bg-white text-[#101329]">
      {/* Strict 1-row, 3-zone Top Navigation Bar */}
      <header className="sticky top-0 z-40 border-b border-[#101329]/10 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1280px] items-center justify-between gap-8 px-6 py-4">
          {/* Zone 1: Single text wordmark */}
          <a
            href="#top"
            className="shrink-0 whitespace-nowrap font-display text-lg font-extrabold tracking-tight text-[#101329]"
          >
            TUBAMINTAI
          </a>

          {/* Zone 2: 5 concise single-line text links */}
          <nav className="hidden items-center gap-7 text-sm font-medium text-[#101329]/75 md:flex">
            <a
              href="#features"
              className="shrink-0 whitespace-nowrap transition-colors hover:text-[#795BFA]"
            >
              Features
            </a>
            <a
              href="#how-it-works"
              className="shrink-0 whitespace-nowrap transition-colors hover:text-[#795BFA]"
            >
              Workflow
            </a>
            <a
              href="#niches"
              className="shrink-0 whitespace-nowrap transition-colors hover:text-[#795BFA]"
            >
              Niches
            </a>
            <a
              href="#pricing"
              className="shrink-0 whitespace-nowrap transition-colors hover:text-[#795BFA]"
            >
              Pricing
            </a>
            {!isAuthenticated ? (
              <button
                type="button"
                onClick={() => {
                  setAuthError(null);
                  setAuthModal('signin');
                }}
                className="shrink-0 whitespace-nowrap text-sm font-semibold text-[#101329] transition-colors hover:text-[#795BFA]"
              >
                Sign In
              </button>
            ) : (
              <a
                href="#support"
                className="shrink-0 whitespace-nowrap transition-colors hover:text-[#795BFA]"
              >
                Support
              </a>
            )}
          </nav>

          {/* Zone 3: Single Primary CTA (+ mobile hamburger on <md) */}
          <div className="flex shrink-0 items-center gap-3">
            {isAuthenticated ? (
              <button
                type="button"
                onClick={() => onEnterStudio('downloads')}
                className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-[#101329] px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#795BFA]"
              >
                Open Studio
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setAuthError(null);
                  setAuthModal('register');
                }}
                className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-[#795BFA] px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#6646EE]"
              >
                Get Started Free
              </button>
            )}
            <button
              type="button"
              onClick={() => setMobileNavOpen(!mobileNavOpen)}
              className="rounded-lg border border-[#101329]/15 p-2 text-[#101329] md:hidden"
              aria-label="Toggle Menu"
            >
              {mobileNavOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileNavOpen && (
          <div className="border-t border-[#101329]/10 bg-white px-6 py-4 md:hidden">
            <div className="flex flex-col space-y-3 text-sm font-medium text-[#101329]/85">
              <a href="#features" onClick={() => setMobileNavOpen(false)}>
                Features
              </a>
              <a href="#how-it-works" onClick={() => setMobileNavOpen(false)}>
                Workflow
              </a>
              <a href="#niches" onClick={() => setMobileNavOpen(false)}>
                Niches
              </a>
              <a href="#pricing" onClick={() => setMobileNavOpen(false)}>
                Pricing
              </a>
              {!isAuthenticated && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileNavOpen(false);
                    setAuthModal('signin');
                  }}
                  className="text-left font-semibold text-[#795BFA]"
                >
                  Sign In
                </button>
              )}
            </div>
          </div>
        )}
      </header>

      {verificationNotice && (
        <div className="border-b border-[#25D6CB]/30 bg-[#101329] px-6 py-3 text-center text-xs text-white">
          {verificationNotice}
        </div>
      )}

      {/* Hero Section */}
      <section
        id="top"
        className="relative overflow-hidden bg-gradient-to-b from-[#101329] via-[#13183A] to-[#101329] text-white"
      >
        <div className="mx-auto grid max-w-[1280px] grid-cols-1 items-stretch gap-10 px-6 py-16 lg:grid-cols-12 lg:py-24">
          <div className="flex flex-col justify-center space-y-6 lg:col-span-6">
            <p className="text-xs font-medium tracking-wide text-[#25D6CB]">
              TUBAMINTAI · Universal AI Video &amp; Content Production Platform
            </p>
            <h1
              className="font-display font-bold tracking-tight text-white"
              style={{ fontSize: 'clamp(2.25rem, 4vw, 3.5rem)', lineHeight: 1.08, textWrap: 'balance' }}
            >
              Your Ideas. Your Niche. Your AI Production Studio.
            </h1>
            <p className="max-w-xl text-base leading-relaxed text-white/80">
              Research non-repeating topics, write scene-by-scene scripts, narrate in neural voices, render thumbnails and MP4 videos individually or in 5, 10, and 20-video batches, and collect everything in a single Download Centre — with zero automatic YouTube logins.
            </p>
            <div className="flex flex-wrap items-center gap-4 pt-2">
              {isAuthenticated ? (
                <button
                  type="button"
                  onClick={() => onEnterStudio('downloads')}
                  className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-[#795BFA] px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#6646EE]"
                >
                  Open {workspace?.name || 'Creator'} Studio
                  <ArrowRight className="h-4 w-4" />
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthError(null);
                      setAuthModal('register');
                    }}
                    className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-[#795BFA] px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#6646EE]"
                  >
                    Start Creating Free
                    <ArrowRight className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthError(null);
                      setAuthModal('signin');
                    }}
                    className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border border-white/20 px-5 py-3 text-sm font-medium text-white transition-colors hover:bg-white/10"
                  >
                    Sign In to Workspace
                  </button>
                </>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3 pt-2 text-xs text-white/65">
              <span>Free forever starter tier</span>
              <span aria-hidden="true">·</span>
              <span>No credit card or card PIN required</span>
              <span aria-hidden="true">·</span>
              <span>Built by SimeonJrStudios</span>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="relative h-full min-h-[300px] overflow-hidden rounded-2xl border border-white/15 bg-[#161B3B] lg:h-full">
              {heroImgOk ? (
                <img
                  src={heroStudioImg}
                  alt="TUBAMINTAI AI Video Production Studio Workstation"
                  referrerPolicy="no-referrer"
                  onError={() => setHeroImgOk(false)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full min-h-[320px] flex-col items-center justify-center bg-gradient-to-br from-[#1B214A] to-[#101329] p-8 text-center">
                  <Film className="h-12 w-12 text-[#25D6CB]" />
                  <p className="mt-4 font-display text-lg font-semibold text-white">
                    TUBAMINTAI Multi-Niche Production Pipeline
                  </p>
                  <p className="mt-1 text-xs text-white/70">
                    Scripts · Narration · Thumbnails · MP4s · Download Centre
                  </p>
                </div>
              )}
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#101329]/85 via-transparent to-transparent" />
              <div className="absolute bottom-5 left-5 right-5 flex flex-wrap items-center justify-between gap-2 text-xs text-white/90">
                <span className="font-medium">Long-Form 16:9 &amp; Shorts 9:16 Export</span>
                <span className="font-mono text-[#25D6CB]">MP4 · PNG · SRT · ZIP</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Capabilities Strip (Full Width Below Hero Split) */}
      <section className="border-b border-[#101329]/10 bg-[#F4F1FF]">
        <div className="mx-auto grid max-w-[1280px] grid-cols-1 divide-y divide-[#101329]/10 px-6 sm:grid-cols-2 sm:divide-y-0 md:grid-cols-4 md:divide-x">
          {[
            { label: 'Free Starter Package', value: 'No Card Needed', note: 'Start generating immediately' },
            { label: 'Bulk Queue Presets', value: '5 / 10 / 20', note: 'Non-repeating concept checks' },
            { label: 'Export Formats', value: '16:9 & 9:16', note: 'MP4, PNG/JPG, SRT, VTT & ZIP' },
            { label: 'Publishing Control', value: '100% Manual', note: 'Zero unauthorised YouTube access' },
          ].map((item) => (
            <div key={item.label} className="px-4 py-6 first:pl-0 last:pr-0">
              <p className="text-xs font-medium text-[#101329]/60">{item.label}</p>
              <p className="mt-1 font-display text-xl font-bold text-[#101329] tabular-nums">
                {item.value}
              </p>
              <p className="mt-0.5 text-xs text-[#101329]/70">{item.note}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 10 Core Capabilities */}
      <section id="features" className="mx-auto max-w-[1280px] px-6 py-20">
        <div className="grid grid-cols-1 items-end gap-8 border-b border-[#101329]/10 pb-10 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-7">
            <p className="text-xs font-semibold text-[#795BFA]">End-to-End Creator Workflow</p>
            <h2
              className="font-display text-3xl font-bold tracking-tight text-[#101329]"
              style={{ textWrap: 'balance' }}
            >
              Everything Needed to Produce, Package &amp; Organize Videos in One Workspace
            </h2>
            <p className="max-w-2xl text-sm leading-relaxed text-[#101329]/75">
              Instead of juggling separate script writers, audio tools, editors, and thumbnail generators, TUBAMINTAI coordinates every step inside isolated workspaces with strict quota transparency.
            </p>
          </div>
          <div className="overflow-hidden rounded-xl border border-[#101329]/10 bg-[#F4F1FF] lg:col-span-5">
            {workflowImgOk ? (
              <img
                src={workflowKitImg}
                alt="TUBAMINTAI Download Centre and Production Workflow Kit"
                referrerPolicy="no-referrer"
                onError={() => setWorkflowImgOk(false)}
                className="aspect-[16/9] w-full object-cover"
              />
            ) : (
              <div className="flex aspect-[16/9] items-center justify-center p-6 text-xs text-[#101329]/70">
                Download Centre &amp; Packaging Workflow
              </div>
            )}
          </div>
        </div>

        <div className="mt-12 grid grid-cols-1 gap-x-8 gap-y-8 md:grid-cols-2 lg:grid-cols-3">
          {CAPABILITIES.map((cap, idx) => {
            const Icon = cap.icon;
            return (
              <div
                key={cap.num}
                className={`flex flex-col justify-between rounded-xl border border-[#101329]/10 bg-white p-6 transition-colors hover:border-[#795BFA]/45 ${
                  idx === 0 ? 'lg:col-span-2 bg-[#F4F1FF]/55' : ''
                }`}
              >
                <div>
                  <div className="flex items-center justify-between text-xs text-[#101329]/55">
                    <span className="font-mono font-semibold text-[#795BFA]">{cap.num}.</span>
                    <Icon className="h-4 w-4 text-[#3985FF]" />
                  </div>
                  <h3 className="mt-3 font-display text-base font-bold text-[#101329]">
                    {cap.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#101329]/75">{cap.summary}</p>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* How It Works */}
      <section id="how-it-works" className="border-y border-[#101329]/10 bg-[#101329] py-20 text-white">
        <div className="mx-auto max-w-[1280px] px-6">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold text-[#25D6CB]">Six-Stage Pipeline</p>
            <h2
              className="mt-2 font-display text-3xl font-bold tracking-tight text-white"
              style={{ textWrap: 'balance' }}
            >
              How Your Content Goes From Idea to Downloadable Package
            </h2>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {HOW_IT_WORKS.map((item) => (
              <div
                key={item.step}
                className="rounded-xl border border-white/10 bg-white/[0.04] p-6"
              >
                <p className="font-mono text-xs font-semibold text-[#FFB86C]">Step {item.step}</p>
                <h3 className="mt-2 font-display text-base font-bold text-white">{item.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-white/75">{item.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Universal Niches Explorer */}
      <section id="niches" className="mx-auto max-w-[1280px] px-6 py-20">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold text-[#795BFA]">Universal Content Support</p>
          <h2
            className="mt-2 font-display text-3xl font-bold tracking-tight text-[#101329]"
            style={{ textWrap: 'balance' }}
          >
            Built for Every Creator Niche — From Tech Explainers to African Folktales
          </h2>
          <p className="mt-2 text-sm text-[#101329]/75">
            Run distinct virtual channels cleanly separated by niche, target audience, language, voice tone, and visual style.
          </p>
        </div>

        <div className="mt-10 grid grid-cols-1 gap-8 lg:grid-cols-12">
          <div className="overflow-hidden rounded-xl border border-[#101329]/10 bg-white lg:col-span-6">
            {techImgOk ? (
              <img
                src={nicheTechImg}
                alt="AI Business & Technology Explainer Studio"
                referrerPolicy="no-referrer"
                onError={() => setTechImgOk(false)}
                className="aspect-[16/9] w-full object-cover"
              />
            ) : (
              <div className="aspect-[16/9] bg-[#101329]" />
            )}
            <div className="p-6">
              <p className="text-xs font-medium text-[#3985FF]">
                Documentary · B2B SaaS · Cloud &amp; Cybersecurity
              </p>
              <h3 className="mt-1 font-display text-lg font-bold text-[#101329]">
                Business Technology &amp; Educational Channels
              </h3>
              <p className="mt-2 text-sm text-[#101329]/75">
                Structured explainers, monetization scoring, chaptered scripts, and crisp dark/editorial motion graphics tailored for high-intent audiences.
              </p>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-[#101329]/10 bg-white lg:col-span-6">
            {folkImgOk ? (
              <img
                src={nicheFolktalesImg}
                alt="Cartoon Animation and African Folktales Storytelling"
                referrerPolicy="no-referrer"
                onError={() => setFolkImgOk(false)}
                className="aspect-[16/9] w-full object-cover"
              />
            ) : (
              <div className="aspect-[16/9] bg-[#101329]" />
            )}
            <div className="p-6">
              <p className="text-xs font-medium text-[#795BFA]">
                Storytelling · Animated Illustrations · Moral Lessons
              </p>
              <h3 className="mt-1 font-display text-lg font-bold text-[#101329]">
                Cartoon Animation &amp; African Folktales
              </h3>
              <p className="mt-2 text-sm text-[#101329]/75">
                Warm, expressive narrative pacing, cultural heritage themes, moral lessons, and stylized illustrated frames ready for family and global audiences.
              </p>
            </div>
          </div>
        </div>

        <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {(catalog?.niches || FEATURED_NICHES.map((name, i) => ({ id: String(i), name, style: '', sampleAngles: [] }))).map(
            (niche) => (
              <div
                key={niche.id}
                className="rounded-xl border border-[#101329]/10 bg-[#F4F1FF]/60 px-4 py-3"
              >
                <p className="font-display text-sm font-semibold text-[#101329]">{niche.name}</p>
                {niche.sampleAngles?.[0] && (
                  <p className="mt-1 text-xs text-[#101329]/65">{niche.sampleAngles[0]}</p>
                )}
              </div>
            )
          )}
        </div>
      </section>

      {/* Live Database-Driven Pricing */}
      <section id="pricing" className="border-y border-[#101329]/10 bg-[#F4F1FF] py-20">
        <div className="mx-auto max-w-[1280px] px-6">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold text-[#795BFA]">Transparent Membership Plans</p>
            <h2
              className="mt-2 font-display text-3xl font-bold tracking-tight text-[#101329]"
              style={{ textWrap: 'balance' }}
            >
              Start Free, Upgrade Only When Your Channel Cadence Grows
            </h2>
            <p className="mt-2 text-sm text-[#101329]/75">
              Every commercial account starts on Free Creator at no charge. Paid upgrades use verified bank transfer with unique TBM references — no hidden recurring card traps.
            </p>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-6 lg:grid-cols-3">
            {plans.length === 0 ? (
              <div className="rounded-xl border border-[#101329]/10 bg-white p-6 text-sm text-[#101329]/70 lg:col-span-3">
                Loading active platform packages...
              </div>
            ) : (
              plans.map((plan) => {
                const isFeatured = plan.id === 'pro';
                return (
                  <div
                    key={plan.id}
                    className={`flex flex-col justify-between rounded-2xl border p-7 ${
                      isFeatured
                        ? 'border-[#795BFA] bg-[#101329] text-white'
                        : 'border-[#101329]/12 bg-white text-[#101329]'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between text-xs">
                        <span className={isFeatured ? 'font-semibold text-[#25D6CB]' : 'font-semibold text-[#795BFA]'}>
                          {plan.tagline || (plan.price_amount === 0 ? 'Starter Access' : 'Commercial Plan')}
                        </span>
                        <span className={isFeatured ? 'font-mono text-white/60' : 'font-mono text-[#101329]/55'}>
                          {plan.billing_period}
                        </span>
                      </div>
                      <h3 className="mt-2 font-display text-xl font-bold">{plan.name}</h3>
                      <p className="mt-3 font-display text-3xl font-extrabold tabular-nums">
                        {formatPlanPrice(plan.price_amount, plan.currency)}
                        {plan.price_amount > 0 && (
                          <span className={`ml-1 text-sm font-normal ${isFeatured ? 'text-white/65' : 'text-[#101329]/60'}`}>
                            / {plan.duration_days || 30} days
                          </span>
                        )}
                      </p>
                      <p className={`mt-3 text-sm ${isFeatured ? 'text-white/75' : 'text-[#101329]/70'}`}>
                        {plan.description}
                      </p>

                      <dl
                        className={`mt-6 space-y-2.5 border-t pt-5 text-xs tabular-nums ${
                          isFeatured ? 'border-white/15' : 'border-[#101329]/10'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <dt className={isFeatured ? 'text-white/70' : 'text-[#101329]/65'}>Videos per day / month</dt>
                          <dd className="font-mono font-semibold">
                            {plan.daily_video_limit} / {plan.monthly_video_limit}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between">
                          <dt className={isFeatured ? 'text-white/70' : 'text-[#101329]/65'}>Scripts per day / month</dt>
                          <dd className="font-mono font-semibold">
                            {plan.daily_script_limit} / {plan.monthly_script_limit}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between">
                          <dt className={isFeatured ? 'text-white/70' : 'text-[#101329]/65'}>Bulk batch limit</dt>
                          <dd className="font-mono font-semibold">Up to {plan.bulk_batch_max} videos</dd>
                        </div>
                        <div className="flex items-center justify-between">
                          <dt className={isFeatured ? 'text-white/70' : 'text-[#101329]/65'}>Active channels</dt>
                          <dd className="font-mono font-semibold">{plan.max_channels}</dd>
                        </div>
                        <div className="flex items-center justify-between">
                          <dt className={isFeatured ? 'text-white/70' : 'text-[#101329]/65'}>Storage &amp; retention</dt>
                          <dd className="font-mono font-semibold">
                            {formatBytes(plan.storage_quota_bytes)} · {plan.retention_days}d
                          </dd>
                        </div>
                      </dl>
                    </div>

                    <div className="mt-7">
                      {isAuthenticated ? (
                        <button
                          type="button"
                          onClick={() => onEnterStudio(plan.price_amount > 0 ? 'billing' : 'downloads')}
                          className={`w-full rounded-lg py-2.5 text-xs font-semibold transition-colors ${
                            isFeatured
                              ? 'bg-[#795BFA] text-white hover:bg-[#6646EE]'
                              : 'bg-[#101329] text-white hover:bg-[#795BFA]'
                          }`}
                        >
                          {plan.price_amount > 0 ? 'Upgrade in Billing' : 'Open Studio'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setAuthError(null);
                            setAuthModal('register');
                          }}
                          className={`w-full rounded-lg py-2.5 text-xs font-semibold transition-colors ${
                            isFeatured
                              ? 'bg-[#795BFA] text-white hover:bg-[#6646EE]'
                              : 'bg-[#101329] text-white hover:bg-[#795BFA]'
                          }`}
                        >
                          {plan.price_amount === 0 ? 'Start Free Forever' : 'Start Free & Upgrade Anytime'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </section>

      {/* About & Honest FAQs */}
      <section id="support" className="mx-auto max-w-[1280px] px-6 py-20">
        <div className="grid grid-cols-1 gap-12 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-5">
            <p className="text-xs font-semibold text-[#795BFA]">About TUBAMINTAI</p>
            <h2 className="font-display text-2xl font-bold text-[#101329]">
              Engineered by SimeonJrStudios
            </h2>
            <p className="text-sm leading-relaxed text-[#101329]/75">
              Founded by <strong className="text-[#101329]">Afolabi Oluwadamilare Simeon</strong> under SimeonJrStudios, TUBAMINTAI gives independent educators, storytellers, and digital teams an honest, workspace-isolated video factory with real FFmpeg rendering and clear AI quota stewardship.
            </p>
            <div className="rounded-xl border border-[#101329]/10 bg-[#F4F1FF] p-5 text-xs text-[#101329]/80">
              <p className="font-semibold text-[#101329]">Platform Support Contact</p>
              <p className="mt-1">
                Email:{' '}
                <a
                  href={`mailto:${catalog?.brand.supportEmail || 'dammyblack88@gmail.com'}`}
                  className="font-mono font-medium text-[#3985FF] hover:underline"
                >
                  {catalog?.brand.supportEmail || 'dammyblack88@gmail.com'}
                </a>
              </p>
              <p className="mt-1">
                Creator Control Guarantee: We never ask for your YouTube password or bank card PIN/CVV.
              </p>
            </div>
          </div>

          <div className="space-y-4 lg:col-span-7">
            <h3 className="font-display text-lg font-bold text-[#101329]">
              Frequently Asked Questions
            </h3>
            <div className="divide-y divide-[#101329]/10 rounded-xl border border-[#101329]/10 bg-white">
              {(catalog?.faqs || []).map((faq) => (
                <div key={faq.q} className="p-5">
                  <p className="font-display text-sm font-semibold text-[#101329]">{faq.q}</p>
                  <p className="mt-1.5 text-sm leading-relaxed text-[#101329]/75">{faq.a}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Quiet Footer */}
      <footer className="border-t border-[#101329]/10 bg-[#101329] py-10 text-white/75">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-6 px-6 text-xs">
          <div>
            <p className="font-display text-sm font-bold text-white">TUBAMINTAI</p>
            <p className="mt-1">Your Ideas. Your Niche. Your AI Production Studio.</p>
          </div>
          <div className="flex flex-wrap items-center gap-6">
            <button
              type="button"
              onClick={() => setLegalModal('privacy')}
              className="hover:text-white"
            >
              Privacy Policy
            </button>
            <button
              type="button"
              onClick={() => setLegalModal('terms')}
              className="hover:text-white"
            >
              Terms of Service
            </button>
            <button
              type="button"
              onClick={() => setLegalModal('refund')}
              className="hover:text-white"
            >
              Refund Policy
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthError(null);
                setSigninTab('founder');
                setAuthModal('signin');
              }}
              className="inline-flex items-center gap-1 text-white/60 hover:text-white"
            >
              <Lock className="h-3 w-3" />
              Founder Studio
            </button>
          </div>
          <p className="text-white/55">
            &copy; {new Date().getFullYear()} SimeonJrStudios · Afolabi Oluwadamilare Simeon
          </p>
        </div>
      </footer>

      {/* REGISTER FREE CREATOR ACCOUNT MODAL */}
      {authModal === 'register' && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleRegisterSubmit}
            className="max-h-[92vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-2xl border border-white/15 bg-[#101329] p-6 text-white shadow-2xl"
          >
            <div className="flex items-start justify-between border-b border-white/10 pb-3">
              <div>
                <h2 className="font-display text-lg font-bold">Create Free Creator Workspace</h2>
                <p className="mt-0.5 text-xs text-white/65">
                  Starts immediately on the Free Creator tier. No credit card required.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAuthModal(null)}
                className="text-white/60 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {authError && (
              <div className="rounded-lg border border-red-400/35 bg-red-500/15 px-3 py-2 text-xs text-red-200">
                {authError}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs text-white/75">Studio / Workspace Name</label>
                <input
                  required
                  value={workspaceName}
                  onChange={(e) => setWorkspaceName(e.target.value)}
                  placeholder="e.g. Horizon Explainers"
                  className="mt-1 w-full rounded-lg border border-white/15 bg-[#0B0E20] px-3 py-2 text-xs text-white outline-none focus:border-[#795BFA]"
                />
              </div>
              <div>
                <label className="block text-xs text-white/75">Your Full Name</label>
                <input
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Your Name"
                  className="mt-1 w-full rounded-lg border border-white/15 bg-[#0B0E20] px-3 py-2 text-xs text-white outline-none focus:border-[#795BFA]"
                />
              </div>
              <div>
                <label className="block text-xs text-white/75">Email Address</label>
                <input
                  required
                  type="email"
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  placeholder="creator@example.com"
                  className="mt-1 w-full rounded-lg border border-white/15 bg-[#0B0E20] px-3 py-2 text-xs text-white outline-none focus:border-[#795BFA]"
                />
              </div>
              <div>
                <label className="block text-xs text-white/75">Password (min 6 chars)</label>
                <input
                  required
                  minLength={6}
                  type="password"
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-white/15 bg-[#0B0E20] px-3 py-2 text-xs text-white outline-none focus:border-[#795BFA]"
                />
              </div>
              <div>
                <label className="block text-xs text-white/75">Primary Niche</label>
                <select
                  value={regNiche}
                  onChange={(e) => setRegNiche(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-white/15 bg-[#0B0E20] px-3 py-2 text-xs text-white outline-none focus:border-[#795BFA]"
                >
                  <option value="AI & Business Technology">AI &amp; Business Technology</option>
                  <option value="Cartoon & Animated Stories">Cartoon &amp; Animated Stories</option>
                  <option value="African Folktales & Cultural Lessons">African Folktales &amp; Lessons</option>
                  <option value="Personal Finance & Business Economics">Finance &amp; Economics</option>
                  <option value="Science, Space & Engineering">Science &amp; Engineering</option>
                  <option value="Tutorials & Universal Education">Education &amp; Tutorials</option>
                  <option value="Food, Nutrition & Wellness">Culinary &amp; Wellness</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-white/75">Content Visual Style</label>
                <select
                  value={regStyle}
                  onChange={(e) => setRegStyle(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-white/15 bg-[#0B0E20] px-3 py-2 text-xs text-white outline-none focus:border-[#795BFA]"
                >
                  <option value="documentary">Documentary &amp; Explainer</option>
                  <option value="animation">Cartoon / Illustrated Animation</option>
                  <option value="folktale">Storytelling &amp; Folktales</option>
                  <option value="tutorial">Tutorial &amp; Walkthrough</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-white/75">Preferred Language</label>
                <input
                  value={regLanguage}
                  onChange={(e) => setRegLanguage(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-white/15 bg-[#0B0E20] px-3 py-2 text-xs text-white outline-none focus:border-[#795BFA]"
                />
              </div>
              <div>
                <label className="block text-xs text-white/75">Timezone</label>
                <input
                  value={regTimezone}
                  onChange={(e) => setRegTimezone(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-white/15 bg-[#0B0E20] px-3 py-2 font-mono text-xs text-white outline-none focus:border-[#795BFA]"
                />
              </div>
            </div>

            <label className="flex items-start gap-2.5 text-xs text-white/80">
              <input
                type="checkbox"
                checked={acceptTerms}
                onChange={(e) => setAcceptTerms(e.target.checked)}
                className="mt-0.5 accent-[#795BFA]"
              />
              <span>
                I agree to the{' '}
                <button
                  type="button"
                  onClick={() => setLegalModal('terms')}
                  className="text-[#25D6CB] underline"
                >
                  Terms of Service
                </button>
                ,{' '}
                <button
                  type="button"
                  onClick={() => setLegalModal('privacy')}
                  className="text-[#25D6CB] underline"
                >
                  Privacy Policy
                </button>
                , and{' '}
                <button
                  type="button"
                  onClick={() => setLegalModal('refund')}
                  className="text-[#25D6CB] underline"
                >
                  Refund Policy
                </button>
                .
              </span>
            </label>

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={() => {
                  setAuthError(null);
                  setSigninTab('customer');
                  setAuthModal('signin');
                }}
                className="text-xs text-[#25D6CB] hover:underline"
              >
                Already have a workspace? Sign In
              </button>
              <button
                type="submit"
                disabled={authBusy || !acceptTerms}
                className="inline-flex items-center gap-2 rounded-lg bg-[#795BFA] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#6646EE] disabled:opacity-50"
              >
                <Check className="h-3.5 w-3.5" />
                {authBusy ? 'Creating Workspace...' : 'Start Free Account'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* SIGN IN MODAL (Customer OR Founder Studio) */}
      {authModal === 'signin' && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md space-y-4 rounded-2xl border border-white/15 bg-[#101329] p-6 text-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <h2 className="font-display text-lg font-bold">Sign In to TUBAMINTAI</h2>
              <button
                type="button"
                onClick={() => setAuthModal(null)}
                className="text-white/60 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#0B0E20] p-1 text-xs font-medium">
              <button
                type="button"
                onClick={() => {
                  setAuthError(null);
                  setSigninTab('customer');
                }}
                className={`rounded-md py-2 transition-colors ${
                  signinTab === 'customer' ? 'bg-[#795BFA] text-white' : 'text-white/65 hover:text-white'
                }`}
              >
                Creator Workspace
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthError(null);
                  setSigninTab('founder');
                }}
                className={`rounded-md py-2 transition-colors ${
                  signinTab === 'founder' ? 'bg-[#3985FF] text-white' : 'text-white/65 hover:text-white'
                }`}
              >
                Founder Studio
              </button>
            </div>

            {authError && (
              <div className="rounded-lg border border-red-400/35 bg-red-500/15 px-3 py-2 text-xs text-red-200">
                {authError}
              </div>
            )}

            {signinTab === 'customer' ? (
              <form onSubmit={handleCustomerSignIn} className="space-y-3">
                <div>
                  <label className="block text-xs text-white/75">Email Address</label>
                  <input
                    required
                    type="email"
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="creator@example.com"
                    className="mt-1 w-full rounded-lg border border-white/15 bg-[#0B0E20] px-3 py-2 text-xs text-white outline-none focus:border-[#795BFA]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-white/75">Password</label>
                  <input
                    required
                    type="password"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-white/15 bg-[#0B0E20] px-3 py-2 text-xs text-white outline-none focus:border-[#795BFA]"
                  />
                </div>
                <div className="flex items-center justify-between pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthError(null);
                      setAuthModal('register');
                    }}
                    className="text-xs text-[#25D6CB] hover:underline"
                  >
                    Need a free account?
                  </button>
                  <button
                    type="submit"
                    disabled={authBusy}
                    className="rounded-lg bg-[#795BFA] px-5 py-2 text-xs font-semibold text-white hover:bg-[#6646EE] disabled:opacity-50"
                  >
                    {authBusy ? 'Signing In...' : 'Sign In'}
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleFounderSignIn} className="space-y-3">
                <p className="text-xs leading-relaxed text-white/75">
                  Platform Owner access for <strong className="text-white">ws-founder</strong> (SimeonJrStudios global operations, SaaS payment verification, and private Global Ceiling Controller).
                </p>
                {pinProtected && (
                  <div>
                    <label className="block text-xs text-white/75">Founder Admin PIN</label>
                    <input
                      required
                      type="password"
                      value={founderPin}
                      onChange={(e) => setFounderPin(e.target.value)}
                      placeholder="Enter Admin PIN"
                      className="mt-1 w-full rounded-lg border border-white/15 bg-[#0B0E20] px-3 py-2 text-xs text-white outline-none focus:border-[#3985FF]"
                    />
                  </div>
                )}
                <button
                  type="submit"
                  disabled={authBusy}
                  className="w-full rounded-lg bg-[#3985FF] py-2.5 text-xs font-semibold text-white hover:bg-[#2B73EB] disabled:opacity-50"
                >
                  {authBusy ? 'Verifying...' : 'Enter Founder Studio'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* LEGAL POLICY MODAL */}
      {legalModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[85vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-2xl border border-white/15 bg-[#101329] p-6 text-white">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <h3 className="font-display text-base font-bold">
                {legalModal === 'privacy'
                  ? 'TUBAMINTAI Privacy Policy'
                  : legalModal === 'terms'
                    ? 'TUBAMINTAI Terms of Service'
                    : 'TUBAMINTAI Refund & Cancellation Policy'}
              </h3>
              <button
                type="button"
                onClick={() => setLegalModal(null)}
                className="text-white/60 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 text-xs leading-relaxed text-white/80">
              {legalModal === 'privacy' && (
                <>
                  <p>
                    Every creator operates in an isolated tenant workspace (`workspace_id`). Your videos, uploaded media, scripts, and bank transfer receipts are scoped strictly to your workspace and platform administration verification.
                  </p>
                  <p>
                    TUBAMINTAI never asks for your YouTube account password or bank card PIN/CVV. All YouTube publishing stays manual inside YouTube Studio. You may export or delete your account JSON data anytime in Account &amp; Billing.
                  </p>
                </>
              )}
              {legalModal === 'terms' && (
                <>
                  <p>
                    You retain control over all downloaded MP4s and scripts generated in your workspace. Automated compliance checks verify commercial licensing and synthetic disclosures, but creators are responsible for final review prior to publication.
                  </p>
                  <p>
                    Package production limits apply per calendar cycle in accordance with real platform capacity and fair use. Paid tiers activate only upon verified settlement confirmation.
                  </p>
                </>
              )}
              {legalModal === 'refund' && (
                <>
                  <p>
                    You can evaluate the complete creation workflow on the Free Creator tier before sending any bank transfer. Paid memberships cover a fixed billing window without silent automatic renewals.
                  </p>
                  <p>
                    Verified transfer refunds or duplicate-payment adjustments may be requested within 7 days via{' '}
                    <span className="font-mono text-[#25D6CB]">dammyblack88@gmail.com</span> or the in-app Support Desk, and are logged transparently on your workspace ledger.
                  </p>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={() => setLegalModal(null)}
              className="w-full rounded-lg bg-[#795BFA] py-2 text-xs font-semibold text-white"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
