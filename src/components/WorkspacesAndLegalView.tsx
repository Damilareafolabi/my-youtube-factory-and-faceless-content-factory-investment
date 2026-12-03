import {
  Building2,
  CheckCircle2,
  FileCheck2,
  LifeBuoy,
  LogIn,
  LogOut,
  Shield,
  UserPlus,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch, formatBytes, setAuthSession, signOutToLanding } from '../lib/api';
import { NavSection, SupportTicket, WorkspaceAccount, WorkspacesResponse } from '../types';

export function WorkspacesAndLegalView({
  mode = 'workspaces',
  onWorkspaceChanged,
  onSignedOut,
  onNavigate,
}: {
  mode?: 'workspaces' | 'legal';
  onWorkspaceChanged: () => void;
  onSignedOut?: () => void;
  onNavigate?: (section: NavSection) => void;
}) {
  const [data, setData] = useState<WorkspacesResponse | null>(null);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Registration Form
  const [workspaceName, setWorkspaceName] = useState('');
  const [fullName, setFullName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [acceptTerms, setAcceptTerms] = useState(false);

  // Login Form
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Support Ticket Form
  const [ticketCategory, setTicketCategory] = useState('technical');
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketMessage, setTicketMessage] = useState('');
  const [submittingTicket, setSubmittingTicket] = useState(false);

  const loadWorkspaceData = useCallback(async () => {
    try {
      const [ws, tkts] = await Promise.all([
        apiFetch<WorkspacesResponse>('/api/workspaces'),
        apiFetch<SupportTicket[]>('/api/support'),
      ]);
      setData(ws);
      setTickets(tkts);
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to load workspace settings.',
      });
    }
  }, []);

  useEffect(() => {
    loadWorkspaceData();
  }, [loadWorkspaceData]);

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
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
          acceptTerms,
        }),
      });
      const body = (await res.json()) as {
        error?: string;
        sessionToken?: string;
        mediaToken?: string;
        expiresAt?: string;
        workspace?: WorkspaceAccount;
      };
      if (!res.ok) throw new Error(body.error || 'Registration failed.');

      setAuthSession(body);
      setWorkspaceName('');
      setFullName('');
      setRegEmail('');
      setRegPassword('');
      setAcceptTerms(false);
      setNotice({
        type: 'ok',
        text: `Provisioned isolated Free Creator workspace "${body.workspace?.name}" cleanly.`,
      });
      await loadWorkspaceData();
      onWorkspaceChanged();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Registration failed.',
      });
    }
  }

  async function handleLoginCustomer(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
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
      };
      if (!res.ok) throw new Error(body.error || 'Sign-in failed.');
      setAuthSession(body);
      setLoginEmail('');
      setLoginPassword('');
      setNotice({
        type: 'ok',
        text: `Signed into customer workspace "${body.workspace?.name}".`,
      });
      await loadWorkspaceData();
      onWorkspaceChanged();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Customer login failed.',
      });
    }
  }

  async function handleSignOut() {
    setNotice(null);
    await signOutToLanding();
    if (onSignedOut) {
      onSignedOut();
    } else {
      window.location.reload();
    }
  }

  async function handleEnforceRetention() {
    setNotice(null);
    try {
      const res = await apiFetch<{ checkedWorkspaces: number; expiredVideosCleaned: number }>(
        '/api/system/enforce-retention',
        { method: 'POST', body: '{}' }
      );
      setNotice({
        type: 'ok',
        text: `Retention sweep complete (${res.checkedWorkspaces} customer workspaces checked, ${res.expiredVideosCleaned} expired commercial assets purged; Founder assets untouched).`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Retention check failed.',
      });
    }
  }

  async function handleUpdateRetention(ws: WorkspaceAccount, days: number) {
    await apiFetch(`/api/workspaces/${ws.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ retentionDays: days }),
    });
    await loadWorkspaceData();
  }

  async function handleSubmitTicket(e: React.FormEvent) {
    e.preventDefault();
    if (!ticketSubject.trim() || !ticketMessage.trim()) return;
    setSubmittingTicket(true);
    setNotice(null);
    try {
      await apiFetch('/api/support', {
        method: 'POST',
        body: JSON.stringify({
          email: data?.currentUser?.email || '',
          category: ticketCategory,
          subject: ticketSubject.trim(),
          message: ticketMessage.trim(),
        }),
      });
      setTicketSubject('');
      setTicketMessage('');
      setNotice({ type: 'ok', text: 'Support ticket logged in workspace support ledger.' });
      await loadWorkspaceData();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Support submission failed.',
      });
    } finally {
      setSubmittingTicket(false);
    }
  }

  if (mode === 'legal') {
    return (
      <div className="space-y-6">
        <div className="border-b border-white/10 pb-6">
          <p className="font-mono text-xs text-[#93C5FD]">
            TUBAMINTAI · SIMEONJRSTUDIOS · GLOBAL COMPLIANCE & SUPPORT DESK
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold text-white">
            Support, Privacy Policy, Terms & Refund Policy
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Transparent data ownership, zero unauthorised YouTube automation, verified bank transfer billing, and direct engineering support.
          </p>
        </div>

        {notice && (
          <div
            className={`rounded-lg border px-4 py-3 text-xs ${
              notice.type === 'ok'
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                : 'border-red-500/30 bg-red-500/10 text-red-200'
            }`}
          >
            {notice.text}
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="space-y-3 rounded-xl border border-white/10 bg-[#111115] p-6 text-xs leading-relaxed text-zinc-300">
            <div className="flex items-center gap-2 border-b border-white/10 pb-3">
              <Shield className="h-4 w-4 text-[#3B82F6]" />
              <h2 className="font-display text-base font-semibold text-white">Privacy Policy</h2>
            </div>
            <p>
              <strong className="text-white">Workspace Isolation:</strong> Every account operates inside an isolated tenant workspace (`workspace_id`). Private downloads, uploaded source media, scripts, and jobs are verified server-side on every request and never cross workspaces.
            </p>
            <p>
              <strong className="text-white">Zero Auto-Uploading & Credential Safety:</strong> TUBAMINTAI never stores YouTube login passwords or auto-publishes videos. Optional YouTube OAuth uses read-only analytics scopes with user consent.
            </p>
            <p>
              <strong className="text-white">Data Portability & Deletion:</strong> Customers can export a full JSON archive or permanently delete their workspace at any time in Package & Billing.
            </p>
          </div>

          <div className="space-y-3 rounded-xl border border-white/10 bg-[#111115] p-6 text-xs leading-relaxed text-zinc-300">
            <div className="flex items-center gap-2 border-b border-white/10 pb-3">
              <FileCheck2 className="h-4 w-4 text-emerald-400" />
              <h2 className="font-display text-base font-semibold text-white">Terms of Service</h2>
            </div>
            <p>
              <strong className="text-white">Human Review & Monetisation Disclosure:</strong> Automated policy checks and monetisation intelligence scores help audit originality, licensing provenance, and synthetic disclosures, but creators retain final responsibility before uploading content to YouTube or third-party platforms.
            </p>
            <p>
              <strong className="text-white">Licensing Accountability:</strong> Creators may only render monetisable assets cleared for commercial use (`commercial_verified` or `attribution_required`). Personal/restricted assets are automatically blocked from commercial exports.
            </p>
            <p>
              <strong className="text-white">Service Availability:</strong> AI generation obeys real Google Cloud project quota limits and package allowances without fabricating metrics.
            </p>
          </div>

          <div className="space-y-3 rounded-xl border border-white/10 bg-[#111115] p-6 text-xs leading-relaxed text-zinc-300">
            <div className="flex items-center gap-2 border-b border-white/10 pb-3">
              <LifeBuoy className="h-4 w-4 text-[#25D6CB]" />
              <h2 className="font-display text-base font-semibold text-white">Refund & Cancellation</h2>
            </div>
            <p>
              <strong className="text-white">Free-to-Start & No Surprise Charges:</strong> Upgrades require explicit bank transfer submission and Founder review. There are no silent recurring card deductions.
            </p>
            <p>
              <strong className="text-white">Refund Eligibility:</strong> Duplicate bank transfers, unactivated transfers, or verified platform outages are eligible for full refund audit via Support (`dammyblack88@gmail.com`).
            </p>
            <p>
              <strong className="text-white">Cancellation:</strong> Expired upgrades cleanly revert workspaces to Free Creator while keeping existing created media accessible during the workspace retention window.
            </p>
          </div>
        </div>

        {/* Support Form & Ticket History */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <form
            onSubmit={handleSubmitTicket}
            className="space-y-4 rounded-xl border border-white/10 bg-[#111115] p-6"
          >
            <div className="flex items-center gap-2 border-b border-white/10 pb-3">
              <LifeBuoy className="h-4 w-4 text-[#8B5CF6]" />
              <h2 className="font-display text-base font-semibold text-white">
                Contact Support / Submit Diagnostics
              </h2>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-[11px] text-zinc-400">Category</label>
                <select
                  value={ticketCategory}
                  onChange={(e) => setTicketCategory(e.target.value)}
                  className="mt-1 w-full rounded border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white"
                >
                  <option value="technical">Pipeline / FFmpeg Technical</option>
                  <option value="billing">Subscription & Plans</option>
                  <option value="licensing">Media Licensing & Policy</option>
                  <option value="oauth">YouTube Read-Only OAuth</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-zinc-400">Subject</label>
                <input
                  value={ticketSubject}
                  onChange={(e) => setTicketSubject(e.target.value)}
                  placeholder="Brief summary of request"
                  className="mt-1 w-full rounded border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] text-zinc-400">Details</label>
              <textarea
                rows={3}
                value={ticketMessage}
                onChange={(e) => setTicketMessage(e.target.value)}
                placeholder="Describe what happened or what help you need..."
                className="mt-1 w-full rounded border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white"
              />
            </div>
            <button
              type="submit"
              disabled={submittingTicket || !ticketSubject.trim() || !ticketMessage.trim()}
              className="rounded-lg bg-[#3B82F6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2563EB] disabled:opacity-50"
            >
              {submittingTicket ? 'Sending...' : 'Submit Support Request'}
            </button>
          </form>

          <div className="space-y-3 rounded-xl border border-white/10 bg-[#111115] p-6">
            <h2 className="border-b border-white/10 pb-3 font-display text-base font-semibold text-white">
              Workspace Support Tickets ({tickets.length})
            </h2>
            {tickets.length === 0 ? (
              <p className="text-xs text-zinc-400">No support requests logged in this workspace.</p>
            ) : (
              <div className="space-y-2.5">
                {tickets.map((t) => (
                  <div
                    key={t.id}
                    className="rounded-lg border border-white/10 bg-[#09090B] p-3 text-xs"
                  >
                    <div className="flex items-center justify-between font-mono text-[11px] text-zinc-400">
                      <span>{t.category.toUpperCase()}</span>
                      <span className="text-emerald-400">{t.status.toUpperCase()}</span>
                    </div>
                    <p className="mt-1 font-medium text-white">{t.subject}</p>
                    <p className="mt-0.5 text-zinc-400">{t.message}</p>
                    {t.admin_reply && (
                      <div className="mt-2 rounded border border-[#795BFA]/30 bg-[#795BFA]/10 px-2.5 py-1.5 text-[11px] text-zinc-200">
                        <span className="font-semibold text-[#C4B5FD]">Support Reply:</span> {t.admin_reply}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  const current = data?.current;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-6">
        <div>
          <p className="font-mono text-xs text-[#93C5FD]">
            {current?.account_type === 'founder'
              ? 'TUBAMINTAI · FOUNDER & COMMERCIAL TENANCY'
              : 'TUBAMINTAI · WORKSPACE & ACCOUNT SWITCHER'}
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold text-white">
            Workspaces & Plans
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Isolated tenant workspaces with Free Creator onboarding, package limits, and verified upgrades.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('billing')}
              className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-[#795BFA] px-4 py-2 text-xs font-semibold text-white hover:bg-[#6A4BE8]"
            >
              Open Package & Billing
            </button>
          )}
          <button
            type="button"
            onClick={handleSignOut}
            className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border border-white/15 bg-[#111115] px-4 py-2 text-xs font-semibold text-zinc-200 hover:bg-white/5"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out to Landing
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`rounded-lg border px-4 py-3 text-xs ${
            notice.type === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
              : 'border-red-500/30 bg-red-500/10 text-red-200'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* Active Workspace Status Banner */}
      {current && (
        <div className="grid grid-cols-1 gap-4 rounded-xl border border-white/10 bg-[#111115] p-6 md:grid-cols-4">
          <div>
            <p className="font-mono text-[11px] text-zinc-400">ACTIVE WORKSPACE</p>
            <p className="mt-1 font-display text-base font-bold text-white">{current.name}</p>
            <p className="font-mono text-[11px] text-[#93C5FD]">
              {current.account_type.toUpperCase()} · {current.plan_id}
            </p>
          </div>
          <div>
            <p className="font-mono text-[11px] text-zinc-400">RETENTION POLICY</p>
            <p className="mt-1 font-mono text-base font-semibold text-emerald-400">
              {current.retention_days === 0
                ? 'Permanent (0 = Never Deleted)'
                : `${current.retention_days} Days after Used`}
            </p>
          </div>
          <div>
            <p className="font-mono text-[11px] text-zinc-400">STORAGE QUOTA</p>
            <p className="mt-1 font-mono text-base font-semibold text-white">
              {current.storage_quota_bytes === 0
                ? 'Unlimited'
                : formatBytes(current.storage_quota_bytes)}
            </p>
          </div>
          <div className="flex items-center justify-end">
            {current.account_type === 'founder' && (
              <button
                type="button"
                onClick={handleEnforceRetention}
                className="rounded-lg border border-white/15 bg-[#09090B] px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-white/5"
              >
                Run Retention Sweep
              </button>
            )}
          </div>
        </div>
      )}

      {/* Plans Matrix */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
        {(data?.plans || []).map((plan) => (
          <div
            key={plan.id}
            className={`rounded-xl border p-5 ${
              current?.plan_id === plan.id
                ? 'border-[#3B82F6] bg-[#3B82F6]/10'
                : 'border-white/10 bg-[#111115]'
            }`}
          >
            <p className="font-display text-sm font-bold text-white">{plan.name}</p>
            <p className="mt-1 font-mono text-xl font-bold text-white tabular-nums">
              {plan.priceMonthlyUsd === 0 ? 'Founder Free' : `$${plan.priceMonthlyUsd}/mo`}
            </p>
            <p className="mt-2 text-xs text-zinc-400">Storage: {plan.storageLimitLabel}</p>
            <p className="mt-1 text-xs text-zinc-400">Retention: {plan.retentionLabel}</p>
          </div>
        ))}
      </div>

      {/* Onboarding Checklist + Registration & Login */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <form
          onSubmit={handleRegister}
          className="space-y-4 rounded-xl border border-white/10 bg-[#111115] p-6"
        >
          <div className="flex items-center gap-2 border-b border-white/10 pb-3">
            <UserPlus className="h-4 w-4 text-[#3B82F6]" />
            <h2 className="font-display text-base font-semibold text-white">
              Create Commercial Customer Workspace
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-[11px] text-zinc-400">Workspace / Brand Name</label>
              <input
                value={workspaceName}
                onChange={(e) => setWorkspaceName(e.target.value)}
                placeholder="e.g. Acme Media Lab"
                className="mt-1 w-full rounded border border-white/10 bg-[#09090B] px-3 py-1.5 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-zinc-400">Owner Full Name</label>
              <input
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Jane Doe"
                className="mt-1 w-full rounded border border-white/10 bg-[#09090B] px-3 py-1.5 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-zinc-400">Email Address</label>
              <input
                type="email"
                value={regEmail}
                onChange={(e) => setRegEmail(e.target.value)}
                placeholder="creator@company.com"
                className="mt-1 w-full rounded border border-white/10 bg-[#09090B] px-3 py-1.5 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-zinc-400">Password (min 6 chars)</label>
              <input
                type="password"
                value={regPassword}
                onChange={(e) => setRegPassword(e.target.value)}
                className="mt-1 w-full rounded border border-white/10 bg-[#09090B] px-3 py-1.5 text-xs text-white"
              />
            </div>
          </div>

          <div className="rounded-lg border border-[#795BFA]/30 bg-[#795BFA]/10 px-3 py-2 text-[11px] text-zinc-200">
            All new customer accounts start immediately on the <strong className="text-white">Free Creator</strong> tier. Upgrade anytime via Bank Transfer in Package & Billing.
          </div>

          <label className="flex items-center gap-2 text-xs text-zinc-300">
            <input
              type="checkbox"
              checked={acceptTerms}
              onChange={(e) => setAcceptTerms(e.target.checked)}
              className="accent-[#3B82F6]"
            />
            I accept the Terms of Service and Privacy Policy (strict tenant isolation + human review gates).
          </label>

          <button
            type="submit"
            disabled={!workspaceName.trim() || !regEmail.trim() || regPassword.length < 6 || !acceptTerms}
            className="rounded-lg bg-[#3B82F6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2563EB] disabled:opacity-50"
          >
            Provision Isolated Customer Workspace
          </button>
        </form>

        <div className="space-y-6">
          <form
            onSubmit={handleLoginCustomer}
            className="space-y-4 rounded-xl border border-white/10 bg-[#111115] p-6"
          >
            <div className="flex items-center gap-2 border-b border-white/10 pb-3">
              <LogIn className="h-4 w-4 text-[#8B5CF6]" />
              <h2 className="font-display text-base font-semibold text-white">
                Customer Workspace Sign In
              </h2>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input
                type="email"
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                placeholder="Customer Email"
                className="rounded border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white"
              />
              <input
                type="password"
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                placeholder="Password"
                className="rounded border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white"
              />
            </div>
            <button
              type="submit"
              disabled={!loginEmail.trim() || !loginPassword}
              className="rounded-lg bg-[#8B5CF6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7C3AED] disabled:opacity-50"
            >
              Sign In to Customer Workspace
            </button>
          </form>

          <div className="space-y-2.5 rounded-xl border border-white/10 bg-[#111115] p-6 text-xs">
            <div className="flex items-center gap-2 font-display text-sm font-semibold text-white">
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              Customer Onboarding Checklist
            </div>
            <ul className="space-y-1.5 text-zinc-400">
              <li>1. Provision isolated tenant workspace and starter channel</li>
              <li>2. Upload brand media or configure optional Pixabay/Gemini providers</li>
              <li>3. Generate videos or process source MP4s inside strict quota ceilings</li>
              <li>4. Pick up finished ZIP packages cleanly in Download Centre</li>
            </ul>
          </div>
        </div>
      </div>

      {/* Founder Workspace Directory */}
      {current?.account_type === 'founder' && (data?.workspaces || []).length > 0 && (
        <div className="overflow-hidden rounded-xl border border-white/10 bg-[#111115]">
          <div className="flex items-center gap-2 border-b border-white/10 px-5 py-4">
            <Building2 className="h-4 w-4 text-[#3B82F6]" />
            <h2 className="font-display text-sm font-semibold text-white">
              Active Workspaces Directory ({data?.workspaces.length})
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/10 font-mono text-zinc-400">
                <tr>
                  <th className="px-4 py-3">Workspace</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Plan</th>
                  <th className="px-4 py-3">Retention</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {(data?.workspaces || []).map((ws) => (
                  <tr key={ws.id}>
                    <td className="px-4 py-3 font-medium text-white">{ws.name}</td>
                    <td className="px-4 py-3 font-mono text-zinc-400">{ws.account_type}</td>
                    <td className="px-4 py-3 font-mono text-[#93C5FD]">{ws.plan_id}</td>
                    <td className="px-4 py-3 font-mono text-zinc-300">
                      {ws.account_type === 'founder' ? (
                        <span className="text-emerald-400">Permanent (0d locked)</span>
                      ) : (
                        <select
                          value={ws.retention_days}
                          onChange={(e) => handleUpdateRetention(ws, Number(e.target.value))}
                          className="rounded border border-white/10 bg-[#09090B] px-2 py-1 text-xs text-white"
                        >
                          <option value={30}>30 Days</option>
                          <option value={60}>60 Days</option>
                          <option value={90}>90 Days</option>
                        </select>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
