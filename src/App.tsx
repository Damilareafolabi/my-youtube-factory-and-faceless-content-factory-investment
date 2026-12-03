import {
  Activity,
  Building2,
  Calendar,
  Clapperboard,
  Cpu,
  CreditCard,
  DollarSign,
  Download,
  FileText,
  Film,
  FolderKanban,
  Gamepad2,
  Gauge,
  Globe,
  History,
  Image,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Menu,
  Mic,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  Smartphone,
  Sparkles,
  TrendingUp,
  Tv,
  Upload,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  apiFetch,
  enterFounderSession,
  getActiveUser,
  getActiveWorkspace,
  hasEnteredStudio,
  refreshAuthSession,
  setSessionExpiredHandler,
  signOutToLanding,
} from './lib/api';
import {
  ApiConfig,
  Channel,
  ContentPlan,
  CostSummaryResponse,
  NavSection,
  OverviewData,
  PolicyReference,
  ProductionJob,
  ScriptRecord,
  Topic,
  VideoRecord,
  WorkspaceAccount,
  WorkspacesResponse,
  WorkspaceUser,
} from './types';
import { LandingPageView } from './components/LandingPageView';
import { CollectionDashboardView } from './components/CollectionDashboardView';
import { OverviewView } from './components/OverviewView';
import { ProductionLimitsView } from './components/ProductionLimitsView';
import { ChannelsView } from './components/ChannelsView';
import { ContentPlannerView, TopicResearchView } from './components/ResearchAndPlannerViews';
import { MediaLibraryUploadView } from './components/MediaLibraryUploadView';
import {
  ScriptStudioView,
  ShortsFactoryView,
  ThumbnailStudioView,
  VideoStudioView,
  VoiceStudioView,
} from './components/StudiosViews';
import { GrowthEngineView } from './components/GrowthEngineView';
import { GamingStudioView } from './components/GamingStudioView';
import { StickmanStudioView } from './components/StickmanStudioView';
import {
  ProductionHistoryView,
  ProductionQueueView,
  VideoLibraryView,
} from './components/OperationsViews';
import { PolicyComplianceView } from './components/PolicyComplianceView';
import {
  ApiConfigurationView,
  CostManagementView,
  SystemSettingsView,
} from './components/AdminViews';
import { WorkspacesAndLegalView } from './components/WorkspacesAndLegalView';
import { BillingAndAccountView } from './components/BillingAndAccountView';
import { FounderAdminView } from './components/FounderAdminView';
import { VideoPreviewModal } from './components/VideoPreviewModal';

const FOUNDER_ONLY_SECTIONS = new Set<NavSection>([
  'limits',
  'costs',
  'apis',
  'settings',
  'founder-admin',
]);

const NAV_GROUPS: Array<{
  heading: string;
  items: Array<{ id: NavSection; label: string; icon: typeof LayoutDashboard }>;
}> = [
  {
    heading: 'Command',
    items: [
      { id: 'downloads', label: 'Download Centre', icon: Download },
      { id: 'overview', label: 'Overview', icon: LayoutDashboard },
      { id: 'limits', label: 'Production Limits', icon: Gauge },
      { id: 'channels', label: 'Channel Manager', icon: Tv },
      { id: 'research', label: 'AI Topic Research', icon: Search },
      { id: 'planner', label: 'Content Planner', icon: Calendar },
    ],
  },
  {
    heading: 'Production Studios',
    items: [
      { id: 'media-library', label: 'Media & Source Video', icon: Upload },
      { id: 'scripts', label: 'Script Studio', icon: FileText },
      { id: 'voice', label: 'Voice Studio', icon: Mic },
      { id: 'video-studio', label: 'AI Video Studio', icon: Clapperboard },
      { id: 'shorts', label: 'Shorts Factory', icon: Smartphone },
      { id: 'stickman-studio', label: 'Stickman & Cartoon', icon: Sparkles },
      { id: 'thumbnails', label: 'Thumbnail Studio', icon: Image },
      { id: 'gaming', label: 'Gaming & Live', icon: Gamepad2 },
    ],
  },
  {
    heading: 'Growth & Delivery',
    items: [
      { id: 'growth', label: 'YouTube & Growth', icon: TrendingUp },
      { id: 'queue', label: 'Production Queue', icon: Activity },
      { id: 'compliance', label: 'Policy & Compliance', icon: ShieldCheck },
      { id: 'library', label: 'Video Library', icon: Film },
      { id: 'history', label: 'Production History', icon: History },
    ],
  },
  {
    heading: 'Platform & Accounts',
    items: [
      { id: 'billing', label: 'Package & Billing', icon: CreditCard },
      { id: 'workspaces', label: 'Workspaces & Plans', icon: Building2 },
      { id: 'founder-admin', label: 'Founder SaaS Admin', icon: Shield },
      { id: 'costs', label: 'Cost Management', icon: DollarSign },
      { id: 'apis', label: 'API & Quota Capacity', icon: Cpu },
      { id: 'settings', label: 'System Settings', icon: Settings },
      { id: 'legal', label: 'Support & Legal', icon: LifeBuoy },
    ],
  },
];

export default function App() {
  const [viewMode, setViewMode] = useState<'landing' | 'studio'>('landing');
  const [activeSection, setActiveSection] = useState<NavSection>('downloads');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [pinRequired, setPinRequired] = useState(false);
  const [pinUnlocked, setPinUnlocked] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState('');
  const [sessionBanner, setSessionBanner] = useState<string | null>(null);

  const [workspace, setWorkspace] = useState<WorkspaceAccount | null>(getActiveWorkspace());
  const [currentUser, setCurrentUser] = useState<WorkspaceUser | null>(getActiveUser());
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [plans, setPlans] = useState<ContentPlan[]>([]);
  const [scripts, setScripts] = useState<ScriptRecord[]>([]);
  const [jobs, setJobs] = useState<ProductionJob[]>([]);
  const [videos, setVideos] = useState<VideoRecord[]>([]);
  const [costs, setCosts] = useState<CostSummaryResponse | null>(null);
  const [apiConfigs, setApiConfigs] = useState<ApiConfig[]>([]);
  const [policyReferences, setPolicyReferences] = useState<PolicyReference[]>([]);
  const [previewVideo, setPreviewVideo] = useState<VideoRecord | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const wsInfo = await apiFetch<WorkspacesResponse>('/api/workspaces');
      const activeWs = wsInfo.current || getActiveWorkspace();
      const founderAccount = activeWs?.account_type === 'founder';
      setWorkspace(activeWs || null);
      setCurrentUser(wsInfo.currentUser || null);

      const [ov, ch, top, pl, scr, jb, vid, cs, ac, pr] = await Promise.all([
        apiFetch<OverviewData>('/api/overview'),
        apiFetch<Channel[]>('/api/channels'),
        apiFetch<Topic[]>('/api/topics'),
        apiFetch<ContentPlan[]>('/api/plans'),
        apiFetch<ScriptRecord[]>('/api/scripts'),
        apiFetch<ProductionJob[]>('/api/jobs'),
        apiFetch<VideoRecord[]>('/api/videos'),
        founderAccount ? apiFetch<CostSummaryResponse>('/api/costs') : Promise.resolve(null),
        founderAccount ? apiFetch<ApiConfig[]>('/api/api-configs') : Promise.resolve([]),
        apiFetch<PolicyReference[]>('/api/policy-references'),
      ]);
      setOverview(ov);
      setChannels(ch);
      setTopics(top);
      setPlans(pl);
      setScripts(scr);
      setJobs(jb);
      setVideos(vid);
      setCosts(cs);
      setApiConfigs(ac);
      setPolicyReferences(pr);
      setSessionBanner(null);
    } catch (err) {
      console.error('Data sync error:', err);
    }
  }, []);

  useEffect(() => {
    setSessionExpiredHandler(() => {
      setPinUnlocked(false);
      setViewMode('landing');
      setSessionBanner('Your workspace session ended or expired. Sign in again to continue.');
    });
  }, []);

  useEffect(() => {
    let wantPublic = false;
    try {
      wantPublic =
        window.location.search.includes('public=1') ||
        window.location.hash === '#public' ||
        sessionStorage.getItem('tbm_public_view') === '1';
    } catch {
      // ignore
    }

    fetch('/api/health', { credentials: 'same-origin' })
      .then((r) => r.json())
      .then(async (h: { pinProtected?: boolean }) => {
        setPinRequired(Boolean(h.pinProtected));
        if (!wantPublic) {
          if (hasEnteredStudio()) {
            const ok = await refreshAuthSession(false);
            if (ok) {
              setPinUnlocked(true);
              setViewMode('studio');
              setActiveSection('downloads');
              await loadAll();
              return;
            }
          }
          if (!h.pinProtected) {
            const res = await enterFounderSession();
            if (res.ok) {
              setPinUnlocked(true);
              setViewMode('studio');
              setActiveSection('downloads');
              await loadAll();
              return;
            }
          }
        }
        setViewMode('landing');
      })
      .catch(() => {
        setViewMode('landing');
      });
  }, [loadAll]);

  useEffect(() => {
    if (viewMode !== 'studio' || !pinUnlocked) return;
    const timer = setInterval(() => {
      loadAll();
    }, 5000);
    return () => clearInterval(timer);
  }, [viewMode, pinUnlocked, loadAll]);

  const isFounder = workspace?.account_type === 'founder';

  useEffect(() => {
    if (workspace && !isFounder && FOUNDER_ONLY_SECTIONS.has(activeSection)) {
      setActiveSection('downloads');
    }
  }, [workspace, isFounder, activeSection]);

  async function handlePinSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPinError('');
    const result = await enterFounderSession(pinInput);
    if (result.ok) {
      setSessionBanner(null);
      setPinUnlocked(true);
      setViewMode('studio');
      await loadAll();
    } else {
      setPinError(result.error || 'Incorrect Factory PIN.');
    }
  }

  async function handleRecoverSession() {
    const ok = await refreshAuthSession(true);
    if (ok) {
      setSessionBanner(null);
      loadAll();
    } else {
      setViewMode('landing');
      setPinUnlocked(false);
    }
  }

  function openPublicWebsite() {
    try {
      sessionStorage.setItem('tbm_public_view', '1');
    } catch {
      // ignore
    }
    setViewMode('landing');
  }

  async function handleSignOut() {
    await signOutToLanding();
    try {
      sessionStorage.setItem('tbm_public_view', '1');
    } catch {
      // ignore
    }
    setWorkspace(null);
    setCurrentUser(null);
    setOverview(null);
    setChannels([]);
    setVideos([]);
    setPinUnlocked(false);
    setViewMode('landing');
  }

  if (viewMode === 'landing') {
    return (
      <LandingPageView
        isAuthenticated={pinUnlocked && hasEnteredStudio()}
        workspace={workspace}
        pinProtected={pinRequired}
        onEnterStudio={(section) => {
          try {
            sessionStorage.removeItem('tbm_public_view');
          } catch {
            // ignore
          }
          if (section) setActiveSection(section);
          setPinUnlocked(true);
          setViewMode('studio');
          loadAll();
        }}
        onSessionUpdated={() => {
          try {
            sessionStorage.removeItem('tbm_public_view');
          } catch {
            // ignore
          }
          setWorkspace(getActiveWorkspace());
          setPinUnlocked(true);
          loadAll();
        }}
      />
    );
  }

  if (pinRequired && !pinUnlocked) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#09090B] p-6">
        <form
          onSubmit={handlePinSubmit}
          className="w-full max-w-sm space-y-4 rounded-xl border border-white/10 bg-[#111115] p-6"
        >
          <h1 className="font-display text-lg font-bold text-white">TUBAMINTAI Founder Studio</h1>
          <p className="text-xs text-zinc-400">
            Enter your Founder PIN to unlock the owner production studio and authenticated downloads.
          </p>
          {sessionBanner && <p className="text-xs text-amber-400">{sessionBanner}</p>}
          <input
            type="password"
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value)}
            placeholder="Founder PIN"
            className="w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none focus:border-[#795BFA]"
          />
          {pinError && <p className="text-xs text-red-400">{pinError}</p>}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={openPublicWebsite}
              className="rounded-lg border border-white/10 px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-white/5"
            >
              Website
            </button>
            <button
              type="submit"
              className="flex-1 rounded-lg bg-[#795BFA] py-2 text-sm font-semibold text-white hover:bg-[#6A4BE8]"
            >
              Unlock Studio
            </button>
          </div>
        </form>
      </div>
    );
  }

  const visibleNavGroups = NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => isFounder || !FOUNDER_ONLY_SECTIONS.has(item.id)),
  })).filter((group) => group.items.length > 0);

  const activeNavItem = NAV_GROUPS.flatMap((g) => g.items).find((i) => i.id === activeSection);
  const processingCount = overview?.metrics.processingJobs ?? 0;

  return (
    <div className="flex min-h-screen bg-[#09090B] text-[#FAFAFA]">
      {/* Desktop Sidebar */}
      <aside className="hidden w-[256px] shrink-0 flex-col border-r border-white/10 bg-[#0D0D11] lg:flex">
        <div className="border-b border-white/10 px-5 py-5">
          <p className="font-display text-sm font-bold tracking-tight text-white">
            TUBAMINTAI
          </p>
          <p className="mt-1 font-mono text-[10px] text-zinc-400">
            YOUR IDEAS. YOUR NICHE. YOUR AI STUDIO.
          </p>
          {workspace && (
            <p className="mt-2 truncate font-mono text-[10px] text-[#25D6CB]">
              {workspace.name} ·{' '}
              {workspace.retention_days === 0 ? 'PERMANENT' : `${workspace.retention_days}D`}
            </p>
          )}
        </div>

        <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
          {visibleNavGroups.map((group) => (
            <div key={group.heading}>
              <p className="px-3 pb-1.5 text-[11px] font-medium text-zinc-500">{group.heading}</p>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = activeSection === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => setActiveSection(item.id)}
                      className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-medium whitespace-nowrap transition-colors ${
                        active
                          ? 'bg-[#795BFA]/20 text-white'
                          : 'text-zinc-400 hover:bg-white/5 hover:text-zinc-100'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon
                          className={`h-4 w-4 shrink-0 ${active ? 'text-[#795BFA]' : 'text-zinc-500'}`}
                        />
                        <span>{item.label}</span>
                      </span>
                      {item.id === 'queue' && processingCount > 0 && (
                        <span className="font-mono text-[11px] text-[#3985FF] tabular-nums">
                          {processingCount}
                        </span>
                      )}
                      {item.id === 'downloads' && videos.length > 0 && (
                        <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
                          {videos.length}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="space-y-2 border-t border-white/10 px-4 py-4 text-[11px] text-zinc-500">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={openPublicWebsite}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/5"
            >
              <Globe className="h-3.5 w-3.5 text-[#25D6CB]" />
              Website
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:border-red-500/40 hover:text-red-300"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>
          <p className="pt-1 font-medium text-zinc-300">SimeonJrStudios</p>
          <p className="truncate">Founder: Afolabi Oluwadamilare Simeon</p>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="w-64 overflow-y-auto border-r border-white/10 bg-[#0D0D11] p-4">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <span className="font-display text-sm font-bold text-white">TUBAMINTAI</span>
              <button onClick={() => setMobileMenuOpen(false)} className="text-zinc-400">
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="mt-4 space-y-4">
              {visibleNavGroups.map((group) => (
                <div key={group.heading} className="space-y-1">
                  <p className="px-2 text-[11px] text-zinc-500">{group.heading}</p>
                  {group.items.map((item) => (
                    <button
                      key={item.id}
                      onClick={() => {
                        setActiveSection(item.id);
                        setMobileMenuOpen(false);
                      }}
                      className={`block w-full rounded-lg px-3 py-2 text-left text-xs font-medium ${
                        activeSection === item.id
                          ? 'bg-[#795BFA]/20 text-white'
                          : 'text-zinc-400 hover:bg-white/5'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              ))}
              <div className="flex gap-2 border-t border-white/10 pt-3">
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    openPublicWebsite();
                  }}
                  className="flex-1 rounded-lg border border-white/10 px-3 py-2 text-xs text-zinc-200"
                >
                  Website
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    handleSignOut();
                  }}
                  className="flex-1 rounded-lg border border-white/10 px-3 py-2 text-xs text-red-300"
                >
                  Sign Out
                </button>
              </div>
            </nav>
          </div>
          <div className="flex-1 bg-black/60" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between gap-6 border-b border-white/10 bg-[#09090B] px-6 py-3.5">
          <div className="flex min-w-0 items-center gap-3">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg border border-white/10 p-1.5 text-zinc-300 lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex shrink-0 items-center gap-2 whitespace-nowrap text-xs text-zinc-400">
              <FolderKanban className="h-3.5 w-3.5 text-zinc-500" />
              <span>{workspace?.name || 'TUBAMINTAI Studio'}</span>
              <span aria-hidden="true">/</span>
              <span className="font-medium text-white">
                {activeNavItem?.label || 'Download Centre'}
              </span>
            </div>
          </div>

          <div className="hidden items-center gap-5 text-xs font-medium text-zinc-400 md:flex">
            <button
              onClick={() => setActiveSection('media-library')}
              className="shrink-0 whitespace-nowrap transition-colors hover:text-white"
            >
              Source Media
            </button>
            <button
              onClick={() => setActiveSection('video-studio')}
              className="shrink-0 whitespace-nowrap transition-colors hover:text-white"
            >
              Bulk & Studio
            </button>
            <button
              onClick={() => setActiveSection('billing')}
              className="shrink-0 whitespace-nowrap transition-colors hover:text-white"
            >
              Package & Billing
            </button>
            <button
              onClick={openPublicWebsite}
              className="shrink-0 whitespace-nowrap transition-colors hover:text-white"
            >
              Public Website
            </button>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {isFounder && (
              <button
                onClick={() => setActiveSection('founder-admin')}
                className="hidden shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#795BFA]/40 bg-[#795BFA]/15 px-3 py-2 text-xs font-semibold text-white hover:bg-[#795BFA]/25 sm:inline-flex"
              >
                <Shield className="h-3.5 w-3.5 text-[#25D6CB]" />
                SaaS Admin
              </button>
            )}
            <button
              onClick={() => setActiveSection('downloads')}
              className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-[#3B82F6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2563EB]"
            >
              <Download className="h-3.5 w-3.5" />
              Download Centre
            </button>
          </div>
        </header>

        {sessionBanner && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-500/30 bg-amber-500/10 px-6 py-2.5 text-xs text-amber-200">
            <span>{sessionBanner}</span>
            <button
              onClick={handleRecoverSession}
              className="rounded border border-amber-400/40 px-3 py-1 font-medium text-amber-100 hover:bg-amber-500/20"
            >
              Refresh Session
            </button>
          </div>
        )}

        <main className="mx-auto w-full max-w-[1320px] flex-1 p-6 lg:p-8">
          {activeSection === 'downloads' && (
            <CollectionDashboardView
              channels={channels}
              onRefresh={loadAll}
              onPreviewVideo={setPreviewVideo}
              onNavigate={setActiveSection}
              isFounder={isFounder}
            />
          )}
          {activeSection === 'overview' && (
            <OverviewView
              overview={overview}
              channels={channels}
              topics={topics}
              onNavigate={setActiveSection}
              onRefresh={loadAll}
              onPreviewVideo={setPreviewVideo}
              isFounder={isFounder}
            />
          )}
          {activeSection === 'limits' && isFounder && (
            <ProductionLimitsView onRefresh={loadAll} isFounder={isFounder} />
          )}
          {activeSection === 'channels' && (
            <ChannelsView channels={channels} onRefresh={loadAll} />
          )}
          {activeSection === 'research' && (
            <TopicResearchView
              channels={channels}
              topics={topics}
              onRefresh={loadAll}
              onNavigate={setActiveSection}
            />
          )}
          {activeSection === 'planner' && (
            <ContentPlannerView
              channels={channels}
              plans={plans}
              onRefresh={loadAll}
              onNavigate={setActiveSection}
            />
          )}
          {activeSection === 'media-library' && (
            <MediaLibraryUploadView
              channels={channels}
              onRefresh={loadAll}
              onNavigate={setActiveSection}
            />
          )}
          {activeSection === 'scripts' && (
            <ScriptStudioView
              channels={channels}
              topics={topics}
              scripts={scripts}
              onRefresh={loadAll}
              onNavigate={setActiveSection}
            />
          )}
          {activeSection === 'voice' && (
            <VoiceStudioView channels={channels} onRefresh={loadAll} />
          )}
          {activeSection === 'video-studio' && (
            <VideoStudioView
              channels={channels}
              topics={topics}
              scripts={scripts}
              onRefresh={loadAll}
              onNavigate={setActiveSection}
            />
          )}
          {activeSection === 'shorts' && (
            <ShortsFactoryView
              channels={channels}
              topics={topics}
              onRefresh={loadAll}
              onNavigate={setActiveSection}
            />
          )}
          {activeSection === 'stickman-studio' && (
            <StickmanStudioView
              channels={channels}
              onRefreshAll={loadAll}
              onNavigate={setActiveSection}
            />
          )}
          {activeSection === 'thumbnails' && (
            <ThumbnailStudioView channels={channels} videos={videos} />
          )}
          {activeSection === 'gaming' && (
            <GamingStudioView
              channels={channels}
              onRefresh={loadAll}
              onNavigate={setActiveSection}
            />
          )}
          {activeSection === 'growth' && (
            <GrowthEngineView channels={channels} onRefresh={loadAll} />
          )}
          {activeSection === 'queue' && (
            <ProductionQueueView jobs={jobs} onRefresh={loadAll} />
          )}
          {activeSection === 'compliance' && (
            <PolicyComplianceView
              videos={videos}
              policyReferences={policyReferences}
              onRefresh={loadAll}
            />
          )}
          {activeSection === 'library' && (
            <VideoLibraryView videos={videos} onPreviewVideo={setPreviewVideo} />
          )}
          {activeSection === 'history' && <ProductionHistoryView jobs={jobs} />}
          {activeSection === 'billing' && (
            <BillingAndAccountView
              workspace={workspace}
              user={currentUser}
              onSignedOut={handleSignOut}
              onRefreshStudio={loadAll}
            />
          )}
          {activeSection === 'workspaces' && (
            <WorkspacesAndLegalView
              mode="workspaces"
              onWorkspaceChanged={() => {
                setWorkspace(getActiveWorkspace());
                loadAll();
              }}
              onSignedOut={handleSignOut}
              onNavigate={setActiveSection}
            />
          )}
          {activeSection === 'founder-admin' && isFounder && (
            <FounderAdminView isFounder={isFounder} />
          )}
          {activeSection === 'costs' && isFounder && <CostManagementView costs={costs} />}
          {activeSection === 'apis' && isFounder && (
            <ApiConfigurationView apiConfigs={apiConfigs} onRefresh={loadAll} isFounder={isFounder} />
          )}
          {activeSection === 'settings' && isFounder && <SystemSettingsView isFounder={isFounder} />}
          {activeSection === 'legal' && (
            <WorkspacesAndLegalView
              mode="legal"
              onWorkspaceChanged={() => {
                setWorkspace(getActiveWorkspace());
                loadAll();
              }}
              onSignedOut={handleSignOut}
              onNavigate={setActiveSection}
            />
          )}
        </main>
      </div>

      <VideoPreviewModal
        video={previewVideo}
        onClose={() => setPreviewVideo(null)}
        onRefresh={loadAll}
      />
    </div>
  );
}
