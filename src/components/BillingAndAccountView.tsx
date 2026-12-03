import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  CreditCard,
  Download,
  Lock,
  MailCheck,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  apiFetch,
  createCheckoutIntentApi,
  deleteCustomerAccountApi,
  exportAccountDataApi,
  fetchBillingOverview,
  formatBytes,
  formatPlanPrice,
  resendVerificationApi,
  submitPaymentTransferApi,
  verifyEmailCodeApi,
} from '../lib/api';
import {
  BillingOverviewResponse,
  PaymentRequestRecord,
  SubscriptionPlan,
  WorkspaceAccount,
  WorkspaceUser,
} from '../types';

export function BillingAndAccountView({
  workspace,
  user,
  onSignedOut,
  onRefreshStudio,
}: {
  workspace: WorkspaceAccount | null;
  user: WorkspaceUser | null;
  onSignedOut: () => void;
  onRefreshStudio: () => void;
}) {
  const [data, setData] = useState<BillingOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Email Verification
  const [verifCode, setVerifCode] = useState('');
  const [verifPreview, setVerifPreview] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);

  // Checkout & Transfer submission
  const [activeIntent, setActiveIntent] = useState<PaymentRequestRecord | null>(null);
  const [bankReference, setBankReference] = useState('');
  const [customerNote, setCustomerNote] = useState('');
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [submittingTransfer, setSubmittingTransfer] = useState(false);

  // Account Preferences
  const [prefLang, setPrefLang] = useState(workspace?.preferred_language || user?.preferred_language || 'English');
  const [prefTz, setPrefTz] = useState(workspace?.timezone || user?.timezone || 'UTC');
  const [savingPrefs, setSavingPrefs] = useState(false);

  // Account Deletion
  const [deletePassword, setDeletePassword] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);

  const loadBilling = useCallback(async () => {
    try {
      const ov = await fetchBillingOverview();
      setData(ov);
      const awaiting = ov.payments.find((p) => p.status === 'awaiting_transfer');
      if (awaiting && !activeIntent) {
        setActiveIntent(awaiting);
      }
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to load billing information.',
      });
    } finally {
      setLoading(false);
    }
  }, [activeIntent]);

  useEffect(() => {
    loadBilling();
  }, [loadBilling]);

  async function handleStartUpgrade(plan: SubscriptionPlan) {
    setNotice(null);
    try {
      const intent = await createCheckoutIntentApi(plan.id);
      setActiveIntent(intent);
      setBankReference('');
      setCustomerNote('');
      setProofFile(null);
      setNotice({
        type: 'ok',
        text: `Checkout reference ${intent.transaction_reference} generated for ${plan.name}. Transfer the exact amount and upload your receipt below.`,
      });
      await loadBilling();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to start upgrade checkout.',
      });
    }
  }

  async function handleSubmitTransfer(e: React.FormEvent) {
    e.preventDefault();
    if (!activeIntent || !bankReference.trim()) return;
    setSubmittingTransfer(true);
    setNotice(null);
    try {
      await submitPaymentTransferApi({
        paymentId: activeIntent.id,
        bankReference: bankReference.trim(),
        customerNote: customerNote.trim(),
        proofFile,
      });
      setActiveIntent(null);
      setBankReference('');
      setCustomerNote('');
      setProofFile(null);
      setNotice({
        type: 'ok',
        text: 'Payment proof submitted cleanly. Status is Pending Verification — your package activates as soon as verified.',
      });
      await loadBilling();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Transfer submission failed.',
      });
    } finally {
      setSubmittingTransfer(false);
    }
  }

  async function handleVerifyEmail(e: React.FormEvent) {
    e.preventDefault();
    setVerifying(true);
    setNotice(null);
    try {
      await verifyEmailCodeApi(verifCode.trim());
      setVerifCode('');
      setVerifPreview(null);
      setNotice({ type: 'ok', text: 'Email verified successfully.' });
      onRefreshStudio();
      await loadBilling();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Verification failed.',
      });
    } finally {
      setVerifying(false);
    }
  }

  async function handleResendCode() {
    setNotice(null);
    try {
      const res = await resendVerificationApi();
      setVerifPreview(res.verificationCodePreview);
      setNotice({
        type: 'ok',
        text: `Verification code refreshed (${res.verificationCodePreview}). Enter it below to verify your account.`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not resend code.',
      });
    }
  }

  async function handleSavePreferences(e: React.FormEvent) {
    e.preventDefault();
    if (!workspace) return;
    setSavingPrefs(true);
    setNotice(null);
    try {
      await apiFetch(`/api/workspaces/${workspace.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          preferredLanguage: prefLang.trim(),
          timezone: prefTz.trim(),
        }),
      });
      setNotice({ type: 'ok', text: 'Workspace language and timezone preferences saved.' });
      onRefreshStudio();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to save preferences.',
      });
    } finally {
      setSavingPrefs(false);
    }
  }

  async function handleDeleteAccount(e: React.FormEvent) {
    e.preventDefault();
    if (!deletePassword) return;
    setDeletingAccount(true);
    setNotice(null);
    try {
      await deleteCustomerAccountApi(deletePassword);
      onSignedOut();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Account deletion failed.',
      });
    } finally {
      setDeletingAccount(false);
    }
  }

  const usage = data?.usageOverview;
  const bankConfig = data?.bankConfig;
  const paidPlans = (data?.plans || []).filter((p) => p.price_amount > 0);
  const isFounder = workspace?.account_type === 'founder';

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-6">
        <div>
          <p className="font-mono text-xs text-[#25D6CB]">
            TUBAMINTAI · MEMBERSHIP, USAGE METER &amp; ACCOUNT
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold text-white">
            Package, Billing &amp; Account Controls
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Track your workspace daily &amp; monthly quotas, verify transfers transparently, and manage data ownership.
          </p>
        </div>
        <button
          type="button"
          onClick={loadBilling}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-white/10 bg-[#141834] px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-white/5"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh Status
        </button>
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

      {/* Email Verification Prompt for Unverified Customer Accounts */}
      {!isFounder && user && user.email_verified !== 1 && (
        <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="flex items-center gap-2 font-display text-sm font-semibold text-amber-200">
                <MailCheck className="h-4 w-4" />
                Verify Your Email Address ({user.email})
              </p>
              <p className="text-xs text-amber-100/85">
                Confirm your 6-digit verification code to secure billing updates and account recovery.
                {verifPreview && (
                  <span className="ml-2 font-mono font-bold text-white">
                    Code: {verifPreview}
                  </span>
                )}
              </p>
            </div>
            <form onSubmit={handleVerifyEmail} className="flex flex-wrap items-center gap-2">
              <input
                value={verifCode}
                onChange={(e) => setVerifCode(e.target.value)}
                placeholder="6-digit code"
                maxLength={6}
                className="w-32 rounded-lg border border-amber-400/35 bg-[#0B0E20] px-3 py-1.5 font-mono text-xs text-white outline-none"
              />
              <button
                type="submit"
                disabled={verifying || verifCode.trim().length < 6}
                className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-[#101329] hover:bg-amber-400 disabled:opacity-50"
              >
                {verifying ? 'Verifying...' : 'Verify Email'}
              </button>
              <button
                type="button"
                onClick={handleResendCode}
                className="rounded-lg border border-amber-400/40 px-3 py-1.5 text-xs font-medium text-amber-100 hover:bg-amber-500/20"
              >
                Resend Code
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Current Membership & Real Allowance Usage Meter */}
      {loading ? (
        <div className="rounded-xl border border-white/10 bg-[#141834] p-6 text-xs text-zinc-400">
          Loading workspace membership &amp; quota telemetry...
        </div>
      ) : usage ? (
        <div className="grid grid-cols-1 gap-4 rounded-xl border border-white/10 bg-[#141834] p-6 md:grid-cols-5">
          <div>
            <p className="font-mono text-[11px] text-zinc-400">CURRENT PACKAGE</p>
            <p className="mt-1 font-display text-lg font-bold text-white">
              {usage.effectivePlan.name}
            </p>
            <p className="mt-0.5 font-mono text-xs text-[#25D6CB]">
              Status: {usage.subscriptionStatus.replace('_', ' ').toUpperCase()}
              {usage.expiresAt ? ` · Expires ${usage.expiresAt.slice(0, 10)}` : ''}
            </p>
          </div>
          <div>
            <p className="font-mono text-[11px] text-zinc-400">VIDEOS TODAY / MONTH</p>
            <p className="mt-1 font-mono text-lg font-bold text-white tabular-nums">
              {usage.usage.videosToday}/{usage.effectivePlan.daily_video_limit} ·{' '}
              {usage.usage.videosThisMonth}/{usage.effectivePlan.monthly_video_limit}
            </p>
            <p className="mt-0.5 text-xs text-zinc-400 tabular-nums">
              Remaining today: {usage.remaining.videosToday}
            </p>
          </div>
          <div>
            <p className="font-mono text-[11px] text-zinc-400">SCRIPTS TODAY / MONTH</p>
            <p className="mt-1 font-mono text-lg font-bold text-white tabular-nums">
              {usage.usage.scriptsToday}/{usage.effectivePlan.daily_script_limit} ·{' '}
              {usage.usage.scriptsThisMonth}/{usage.effectivePlan.monthly_script_limit}
            </p>
            <p className="mt-0.5 text-xs text-zinc-400 tabular-nums">
              Bulk batch cap: {usage.remaining.bulkBatchMax} videos
            </p>
          </div>
          <div>
            <p className="font-mono text-[11px] text-zinc-400">CHANNELS USED</p>
            <p className="mt-1 font-mono text-lg font-bold text-white tabular-nums">
              {usage.usage.channelsUsed} / {usage.effectivePlan.max_channels}
            </p>
            <p className="mt-0.5 text-xs text-zinc-400 tabular-nums">
              Remaining slots: {usage.remaining.channels}
            </p>
          </div>
          <div>
            <p className="font-mono text-[11px] text-zinc-400">STORAGE CONSUMED</p>
            <p className="mt-1 font-mono text-lg font-bold text-white tabular-nums">
              {formatBytes(usage.usage.storageBytesUsed)}
            </p>
            <p className="mt-0.5 text-xs text-zinc-400 tabular-nums">
              Limit:{' '}
              {usage.effectivePlan.storage_quota_bytes === 0
                ? 'Unlimited'
                : formatBytes(usage.effectivePlan.storage_quota_bytes)}{' '}
              · Retention: {usage.effectivePlan.retention_days === 0 ? 'Permanent' : `${usage.effectivePlan.retention_days}d`}
            </p>
          </div>
        </div>
      ) : null}

      {/* Paid Membership Upgrade via Verified Bank Transfer */}
      {!isFounder && (
        <div className="space-y-5 rounded-xl border border-white/10 bg-[#141834] p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
            <div>
              <h2 className="font-display text-base font-bold text-white">
                Upgrade Package via Verified Bank Transfer
              </h2>
              <p className="text-xs text-zinc-400">
                Select a package below to generate your unique TBM checkout reference. Upgrades unlock immediately upon payment verification — never prematurely.
              </p>
            </div>
            <span className="font-mono text-xs text-zinc-400">
              Never share card PINs or banking logins
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {paidPlans.map((plan) => (
              <div
                key={plan.id}
                className="flex flex-col justify-between rounded-xl border border-white/10 bg-[#0B0E20] p-5"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-base font-bold text-white">{plan.name}</h3>
                    <span className="font-mono text-lg font-bold text-[#25D6CB] tabular-nums">
                      {formatPlanPrice(plan.price_amount, plan.currency)} / {plan.duration_days}d
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-zinc-400">{plan.description}</p>
                  <p className="mt-3 font-mono text-xs text-zinc-300 tabular-nums">
                    {plan.daily_video_limit} videos/day · {plan.monthly_video_limit} videos/mo · Bulk up to {plan.bulk_batch_max} · {plan.max_channels} channels · {formatBytes(plan.storage_quota_bytes)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleStartUpgrade(plan)}
                  disabled={usage?.effectivePlan.id === plan.id}
                  className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#795BFA] py-2 text-xs font-semibold text-white hover:bg-[#6646EE] disabled:opacity-45"
                >
                  <CreditCard className="h-3.5 w-3.5" />
                  {usage?.effectivePlan.id === plan.id
                    ? 'Active on This Package'
                    : `Select ${plan.name} & Generate Transfer Ref`}
                </button>
              </div>
            ))}
          </div>

          {/* Active Transfer Checkout Panel */}
          {activeIntent && (
            <form
              onSubmit={handleSubmitTransfer}
              className="space-y-4 rounded-xl border border-[#795BFA]/45 bg-[#0B0E20] p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 pb-3">
                <div>
                  <p className="font-mono text-xs text-[#25D6CB]">
                    CHECKOUT REFERENCE: {activeIntent.transaction_reference}
                  </p>
                  <h3 className="mt-1 font-display text-base font-bold text-white">
                    Complete Bank Transfer — {formatPlanPrice(activeIntent.amount, activeIntent.currency)}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveIntent(null)}
                  className="text-xs text-zinc-400 hover:text-white"
                >
                  Dismiss
                </button>
              </div>

              {bankConfig && bankConfig.is_configured === 1 ? (
                <div className="grid grid-cols-1 gap-3 rounded-lg border border-white/10 bg-[#141834] p-4 text-xs sm:grid-cols-3">
                  <div>
                    <p className="text-zinc-400">Bank Name</p>
                    <p className="mt-0.5 font-semibold text-white">{bankConfig.bank_name}</p>
                  </div>
                  <div>
                    <p className="text-zinc-400">Account Name</p>
                    <p className="mt-0.5 font-semibold text-white">{bankConfig.account_name}</p>
                  </div>
                  <div>
                    <p className="text-zinc-400">Account Number ({bankConfig.supported_currency})</p>
                    <p className="mt-0.5 font-mono text-sm font-bold text-[#25D6CB] tabular-nums">
                      {bankConfig.account_number}
                    </p>
                  </div>
                  {bankConfig.payment_instructions && (
                    <div className="sm:col-span-3 border-t border-white/10 pt-2 text-zinc-300">
                      {bankConfig.payment_instructions}
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex items-start gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-200">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    The platform administrator is configuring live bank settlement coordinates in Founder Admin. Contact support at{' '}
                    <span className="font-mono">dammyblack88@gmail.com</span> if you need immediate settlement assistance.
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs text-zinc-300">
                    Your Bank Transfer / Receipt Reference
                  </label>
                  <input
                    required
                    value={bankReference}
                    onChange={(e) => setBankReference(e.target.value)}
                    placeholder={`Enter bank narration or ${activeIntent.transaction_reference}`}
                    className="mt-1 w-full rounded-lg border border-white/10 bg-[#141834] px-3 py-2 font-mono text-xs text-white outline-none focus:border-[#795BFA]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-300">
                    Upload Payment Receipt (PNG/JPG/PDF, optional)
                  </label>
                  <input
                    type="file"
                    accept="image/*,.pdf"
                    onChange={(e) => setProofFile(e.target.files?.[0] || null)}
                    className="mt-1 w-full rounded-lg border border-white/10 bg-[#141834] px-3 py-1.5 text-xs text-zinc-300"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-zinc-300">Sender Name / Notes (optional)</label>
                <input
                  value={customerNote}
                  onChange={(e) => setCustomerNote(e.target.value)}
                  placeholder="Sender name or transfer time"
                  className="mt-1 w-full rounded-lg border border-white/10 bg-[#141834] px-3 py-2 text-xs text-white outline-none focus:border-[#795BFA]"
                />
              </div>

              <button
                type="submit"
                disabled={submittingTransfer || !bankReference.trim()}
                className="inline-flex items-center gap-2 rounded-lg bg-[#25D6CB] px-5 py-2.5 text-xs font-bold text-[#101329] hover:bg-[#1ec4ba] disabled:opacity-50"
              >
                <Upload className="h-3.5 w-3.5" />
                {submittingTransfer ? 'Submitting Verification...' : 'Submit Transfer Proof for Verification'}
              </button>
            </form>
          )}
        </div>
      )}

      {/* Payment & Refund Ledger */}
      <div className="rounded-xl border border-white/10 bg-[#141834] p-6">
        <h2 className="font-display text-base font-bold text-white">
          Payment Requests &amp; Ledger ({data?.payments.length || 0})
        </h2>
        {!data?.payments.length ? (
          <p className="mt-3 text-xs text-zinc-400">
            No upgrade payment requests submitted in this workspace yet.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs tabular-nums">
              <thead className="border-b border-white/10 font-mono text-zinc-400">
                <tr>
                  <th className="py-2 pr-4">Reference</th>
                  <th className="py-2 pr-4">Package</th>
                  <th className="py-2 pr-4">Amount</th>
                  <th className="py-2 pr-4">Bank Ref</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2">Notes / Window</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {data.payments.map((p) => (
                  <tr key={p.id}>
                    <td className="py-2.5 pr-4 font-mono text-white">{p.transaction_reference}</td>
                    <td className="py-2.5 pr-4 text-zinc-200">{p.plan_name || p.plan_id}</td>
                    <td className="py-2.5 pr-4 font-mono text-white">
                      {formatPlanPrice(p.amount, p.currency)}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-zinc-400">
                      {p.submitted_bank_ref || 'Awaiting submission'}
                    </td>
                    <td className="py-2.5 pr-4 font-mono font-semibold">
                      <span
                        className={
                          p.status === 'approved'
                            ? 'text-emerald-400'
                            : p.status === 'pending_verification'
                              ? 'text-amber-300'
                              : p.status === 'rejected' || p.status === 'refunded'
                                ? 'text-red-400'
                                : 'text-[#25D6CB]'
                        }
                      >
                        {p.status.replace('_', ' ').toUpperCase()}
                      </span>
                    </td>
                    <td className="py-2.5 text-zinc-400">
                      {p.reviewer_note ||
                        (p.subscription_expires_at
                          ? `Active until ${p.subscription_expires_at.slice(0, 10)}`
                          : p.created_at.slice(0, 10))}
                      {p.status === 'awaiting_transfer' && (
                        <button
                          type="button"
                          onClick={() => setActiveIntent(p)}
                          className="ml-2 text-[#25D6CB] hover:underline"
                        >
                          Submit Proof
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Preferences + Data Export & Deletion */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <form
          onSubmit={handleSavePreferences}
          className="space-y-4 rounded-xl border border-white/10 bg-[#141834] p-6"
        >
          <div className="flex items-center gap-2 border-b border-white/10 pb-3">
            <Building2 className="h-4 w-4 text-[#3985FF]" />
            <h2 className="font-display text-base font-bold text-white">
              Regional &amp; Language Settings
            </h2>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs text-zinc-300">Default Content Language</label>
              <input
                value={prefLang}
                onChange={(e) => setPrefLang(e.target.value)}
                className="mt-1 w-full rounded-lg border border-white/10 bg-[#0B0E20] px-3 py-2 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-300">Workspace Timezone</label>
              <input
                value={prefTz}
                onChange={(e) => setPrefTz(e.target.value)}
                className="mt-1 w-full rounded-lg border border-white/10 bg-[#0B0E20] px-3 py-2 font-mono text-xs text-white"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={savingPrefs}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#3985FF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2B73EB] disabled:opacity-50"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            {savingPrefs ? 'Saving...' : 'Save Preferences'}
          </button>
        </form>

        <div className="space-y-4 rounded-xl border border-white/10 bg-[#141834] p-6">
          <div className="flex items-center gap-2 border-b border-white/10 pb-3">
            <Lock className="h-4 w-4 text-[#FFB86C]" />
            <h2 className="font-display text-base font-bold text-white">
              Data Ownership, Export &amp; Account Deletion
            </h2>
          </div>
          <p className="text-xs text-zinc-400">
            Download a portable JSON archive of your workspace profile, channels, topics, scripts, and payment receipts anytime.
          </p>
          <button
            type="button"
            onClick={() => exportAccountDataApi()}
            className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-[#0B0E20] px-4 py-2 text-xs font-semibold text-white hover:bg-white/5"
          >
            <Download className="h-3.5 w-3.5 text-[#25D6CB]" />
            Export My Workspace JSON
          </button>

          {!isFounder && (
            <form onSubmit={handleDeleteAccount} className="space-y-2 border-t border-white/10 pt-4">
              <p className="text-xs font-semibold text-red-300">
                Permanently Delete Commercial Workspace
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  required
                  type="password"
                  value={deletePassword}
                  onChange={(e) => setDeletePassword(e.target.value)}
                  placeholder="Confirm account password"
                  className="flex-1 rounded-lg border border-red-500/30 bg-[#0B0E20] px-3 py-1.5 text-xs text-white outline-none"
                />
                <button
                  type="submit"
                  disabled={deletingAccount || !deletePassword}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/15 px-3 py-1.5 text-xs font-semibold text-red-200 hover:bg-red-500/25 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {deletingAccount ? 'Deleting...' : 'Delete Account'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
