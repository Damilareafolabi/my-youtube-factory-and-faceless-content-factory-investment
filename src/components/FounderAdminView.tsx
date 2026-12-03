import {
  Activity,
  Ban,
  CheckCircle2,
  CreditCard,
  DollarSign,
  Eye,
  Landmark,
  LifeBuoy,
  PackagePlus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  adminControlWorkspaceApi,
  adminReplySupportApi,
  approvePaymentApi,
  createAdminPackageApi,
  fetchAdminOverviewApi,
  formatBytes,
  formatPlanPrice,
  recordRefundApi,
  rejectPaymentApi,
  updateAdminBankConfigApi,
  updateAdminPackageApi,
  withPinQuery,
} from '../lib/api';
import { AdminDashboardOverview, PaymentRequestRecord, SubscriptionPlan } from '../types';

type AdminTab = 'payments' | 'bank' | 'packages' | 'customers' | 'audit' | 'support';

export function FounderAdminView({ isFounder }: { isFounder: boolean }) {
  const [tab, setTab] = useState<AdminTab>('payments');
  const [data, setData] = useState<AdminDashboardOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Payment Filter & Action Modal
  const [payFilter, setPayFilter] = useState<string>('all');
  const [proofPreview, setProofPreview] = useState<PaymentRequestRecord | null>(null);
  const [actionNote, setActionNote] = useState('');

  // Bank Config Form
  const [bankForm, setBankForm] = useState({
    bank_name: '',
    account_name: '',
    account_number: '',
    supported_currency: 'USD',
    payment_instructions: '',
    reference_prefix: 'TBM',
    reference_rules: '',
  });
  const [savingBank, setSavingBank] = useState(false);

  // New Package Form
  const [newPkg, setNewPkg] = useState({
    name: '',
    tagline: '',
    description: '',
    price_amount: 29,
    currency: 'USD',
    duration_days: 30,
    daily_video_limit: 5,
    monthly_video_limit: 90,
    daily_script_limit: 12,
    monthly_script_limit: 200,
    bulk_batch_max: 20,
    max_channels: 5,
    storage_gb: 25,
    retention_days: 60,
  });
  const [savingPkg, setSavingPkg] = useState(false);

  // Support Replies
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});

  const loadAdmin = useCallback(async () => {
    if (!isFounder) return;
    try {
      const ov = await fetchAdminOverviewApi();
      setData(ov);
      if (ov.bankConfig) {
        setBankForm({
          bank_name: ov.bankConfig.bank_name || '',
          account_name: ov.bankConfig.account_name || '',
          account_number: ov.bankConfig.account_number || '',
          supported_currency: ov.bankConfig.supported_currency || 'USD',
          payment_instructions: ov.bankConfig.payment_instructions || '',
          reference_prefix: ov.bankConfig.reference_prefix || 'TBM',
          reference_rules: ov.bankConfig.reference_rules || '',
        });
      }
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to load Founder SaaS control plane.',
      });
    } finally {
      setLoading(false);
    }
  }, [isFounder]);

  useEffect(() => {
    loadAdmin();
  }, [loadAdmin]);

  if (!isFounder) {
    return (
      <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-6 text-sm text-red-200">
        Founder privileges required. This control plane is strictly reserved for the platform owner.
      </div>
    );
  }

  async function handleSaveBank(e: React.FormEvent) {
    e.preventDefault();
    setSavingBank(true);
    setNotice(null);
    try {
      await updateAdminBankConfigApi(bankForm);
      setNotice({ type: 'ok', text: 'Bank transfer settlement configuration updated.' });
      await loadAdmin();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Save failed.' });
    } finally {
      setSavingBank(false);
    }
  }

  async function handleApprovePayment(p: PaymentRequestRecord) {
    setNotice(null);
    try {
      await approvePaymentApi(p.id, actionNote.trim() || 'Verified settlement & approved');
      setActionNote('');
      setProofPreview(null);
      setNotice({ type: 'ok', text: `Approved ${p.transaction_reference} — workspace subscription activated.` });
      await loadAdmin();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Approval failed.' });
    }
  }

  async function handleRejectPayment(p: PaymentRequestRecord) {
    const reason = actionNote.trim() || 'Transfer reference could not be verified on bank statement.';
    setNotice(null);
    try {
      await rejectPaymentApi(p.id, reason);
      setActionNote('');
      setProofPreview(null);
      setNotice({ type: 'ok', text: `Rejected ${p.transaction_reference} cleanly.` });
      await loadAdmin();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Rejection failed.' });
    }
  }

  async function handleRefundPayment(p: PaymentRequestRecord) {
    const reason = actionNote.trim() || 'Refund processed by Founder';
    setNotice(null);
    try {
      await recordRefundApi(p.id, { amount: p.amount, reason });
      setActionNote('');
      setProofPreview(null);
      setNotice({ type: 'ok', text: `Recorded refund for ${p.transaction_reference} and reverted workspace to free tier.` });
      await loadAdmin();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Refund failed.' });
    }
  }

  async function handleCreatePackage(e: React.FormEvent) {
    e.preventDefault();
    if (!newPkg.name.trim()) return;
    setSavingPkg(true);
    setNotice(null);
    try {
      await createAdminPackageApi({
        name: newPkg.name.trim(),
        tagline: newPkg.tagline.trim(),
        description: newPkg.description.trim(),
        price_amount: newPkg.price_amount,
        currency: newPkg.currency,
        duration_days: newPkg.duration_days,
        daily_video_limit: newPkg.daily_video_limit,
        monthly_video_limit: newPkg.monthly_video_limit,
        daily_script_limit: newPkg.daily_script_limit,
        monthly_script_limit: newPkg.monthly_script_limit,
        bulk_batch_max: newPkg.bulk_batch_max,
        max_channels: newPkg.max_channels,
        storage_quota_bytes: Math.round(newPkg.storage_gb * 1024 ** 3),
        retention_days: newPkg.retention_days,
        is_public: 1,
      });
      setNewPkg({ ...newPkg, name: '', tagline: '', description: '' });
      setNotice({ type: 'ok', text: 'Subscription package created and published.' });
      await loadAdmin();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Package creation failed.' });
    } finally {
      setSavingPkg(false);
    }
  }

  async function handleTogglePlanField(plan: SubscriptionPlan, field: 'is_active' | 'is_public') {
    await updateAdminPackageApi(plan.id, { [field]: plan[field] === 1 ? 0 : 1 });
    await loadAdmin();
  }

  async function handleToggleSuspend(workspaceId: string, currentlySuspended: boolean) {
    await adminControlWorkspaceApi(workspaceId, { suspended: !currentlySuspended });
    setNotice({
      type: 'ok',
      text: !currentlySuspended ? 'Workspace suspended.' : 'Workspace unsuspended.',
    });
    await loadAdmin();
  }

  async function handleManualPlanOverride(workspaceId: string, planId: string) {
    await adminControlWorkspaceApi(workspaceId, { planId, durationDays: 30 });
    setNotice({ type: 'ok', text: `Assigned ${planId} package to workspace.` });
    await loadAdmin();
  }

  async function handleSendTicketReply(ticketId: string, closeTicket: boolean) {
    const reply = (replyDrafts[ticketId] || '').trim();
    await adminReplySupportApi(ticketId, {
      adminReply: reply || undefined,
      status: closeTicket ? 'resolved' : 'in_review',
    });
    setNotice({ type: 'ok', text: 'Support ticket updated.' });
    await loadAdmin();
  }

  const filteredPayments = (data?.paymentQueue || []).filter(
    (p) => payFilter === 'all' || p.status === payFilter
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-5">
        <div>
          <p className="font-mono text-xs text-[#25D6CB]">
            FOUNDER-ONLY PLATFORM OWNER CONTROL PLANE
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold text-white">
            TUBAMINTAI SaaS Operations &amp; Payment Verification
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Verify customer bank transfers, configure dynamic pricing packages &amp; settlement coordinates, inspect workspace telemetry, and respond to support tickets.
          </p>
        </div>
        <button
          type="button"
          onClick={loadAdmin}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-white/10 bg-[#141834] px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-white/5"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh Admin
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

      {/* Top Health KPI Strip */}
      {data && (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
          <div className="rounded-xl border border-white/10 bg-[#141834] p-4">
            <p className="text-xs text-zinc-400">Commercial Workspaces</p>
            <p className="mt-1 font-mono text-xl font-bold text-white tabular-nums">
              {data.systemHealth.totalCommercialWorkspaces}
            </p>
          </div>
          <div className="rounded-xl border border-white/10 bg-[#141834] p-4">
            <p className="text-xs text-zinc-400">Pending Payment Reviews</p>
            <p className="mt-1 font-mono text-xl font-bold text-amber-300 tabular-nums">
              {data.paymentQueue.filter((p) => p.status === 'pending_verification').length}
            </p>
          </div>
          <div className="rounded-xl border border-white/10 bg-[#141834] p-4">
            <p className="text-xs text-zinc-400">Platform Videos</p>
            <p className="mt-1 font-mono text-xl font-bold text-white tabular-nums">
              {data.systemHealth.totalVideosPlatformWide}
            </p>
          </div>
          <div className="rounded-xl border border-white/10 bg-[#141834] p-4">
            <p className="text-xs text-zinc-400">Total Disk Usage</p>
            <p className="mt-1 font-mono text-xl font-bold text-white tabular-nums">
              {formatBytes(data.systemHealth.totalStorageBytes)}
            </p>
          </div>
          <div className="rounded-xl border border-white/10 bg-[#141834] p-4">
            <p className="text-xs text-zinc-400">Open Support Tickets</p>
            <p className="mt-1 font-mono text-xl font-bold text-[#25D6CB] tabular-nums">
              {data.supportTickets.filter((t) => t.status !== 'resolved').length}
            </p>
          </div>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-1.5 rounded-xl border border-white/10 bg-[#0B0E20] p-1.5">
        {[
          { id: 'payments', label: 'Payment Verification', icon: CreditCard },
          { id: 'bank', label: 'Bank Setup', icon: Landmark },
          { id: 'packages', label: 'Subscription Packages', icon: PackagePlus },
          { id: 'customers', label: 'Customers & Workspaces', icon: Users },
          { id: 'audit', label: 'Revenue & Audit Log', icon: DollarSign },
          { id: 'support', label: 'Support & Health', icon: LifeBuoy },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as AdminTab)}
              className={`inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3.5 py-2 text-xs font-medium transition-colors ${
                tab === item.id
                  ? 'bg-[#795BFA] text-white'
                  : 'text-zinc-400 hover:bg-white/5 hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="rounded-xl border border-white/10 bg-[#141834] p-8 text-xs text-zinc-400">
          Loading SaaS platform data...
        </div>
      ) : data ? (
        <>
          {/* TAB 1: PAYMENT QUEUE */}
          {tab === 'payments' && (
            <div className="space-y-4 rounded-xl border border-white/10 bg-[#141834] p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-display text-base font-bold text-white">
                  Bank Transfer Verification Queue ({filteredPayments.length})
                </h2>
                <div className="flex flex-wrap gap-1.5">
                  {['all', 'pending_verification', 'approved', 'rejected', 'refunded'].map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setPayFilter(st)}
                      className={`rounded-lg px-3 py-1 text-xs font-medium ${
                        payFilter === st
                          ? 'bg-[#3985FF] text-white'
                          : 'border border-white/10 bg-[#0B0E20] text-zinc-300'
                      }`}
                    >
                      {st === 'all' ? 'All' : st.replace('_', ' ')}
                    </button>
                  ))}
                </div>
              </div>

              {filteredPayments.length === 0 ? (
                <p className="text-xs text-zinc-400">No payment requests match this filter.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs tabular-nums">
                    <thead className="border-b border-white/10 font-mono text-zinc-400">
                      <tr>
                        <th className="py-2 pr-3">Reference</th>
                        <th className="py-2 pr-3">Customer / Workspace</th>
                        <th className="py-2 pr-3">Plan &amp; Amount</th>
                        <th className="py-2 pr-3">Bank Ref</th>
                        <th className="py-2 pr-3">Status</th>
                        <th className="py-2">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {filteredPayments.map((p) => (
                        <tr key={p.id}>
                          <td className="py-3 pr-3 font-mono text-white">
                            {p.transaction_reference}
                          </td>
                          <td className="py-3 pr-3">
                            <p className="font-medium text-white">{p.workspace_name || p.workspace_id}</p>
                            <p className="text-[11px] text-zinc-400">{p.user_email}</p>
                          </td>
                          <td className="py-3 pr-3 font-mono text-white">
                            {p.plan_name || p.plan_id} · {formatPlanPrice(p.amount, p.currency)}
                          </td>
                          <td className="py-3 pr-3 font-mono text-zinc-300">
                            {p.submitted_bank_ref || '—'}
                          </td>
                          <td className="py-3 pr-3 font-mono font-semibold">
                            <span
                              className={
                                p.status === 'approved'
                                  ? 'text-emerald-400'
                                  : p.status === 'pending_verification'
                                    ? 'text-amber-300'
                                    : p.status === 'rejected' || p.status === 'refunded'
                                      ? 'text-red-400'
                                      : 'text-zinc-400'
                              }
                            >
                              {p.status.replace('_', ' ').toUpperCase()}
                            </span>
                          </td>
                          <td className="py-3">
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setProofPreview(p);
                                  setActionNote('');
                                }}
                                className="inline-flex items-center gap-1 rounded border border-white/15 bg-[#0B0E20] px-2.5 py-1 text-[11px] text-zinc-200 hover:bg-white/10"
                              >
                                <Eye className="h-3 w-3" />
                                Inspect
                              </button>
                              {p.status === 'pending_verification' && (
                                <button
                                  type="button"
                                  onClick={() => handleApprovePayment(p)}
                                  className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500"
                                >
                                  <CheckCircle2 className="h-3 w-3" />
                                  Approve
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: BANK SETUP */}
          {tab === 'bank' && (
            <form
              onSubmit={handleSaveBank}
              className="space-y-4 rounded-xl border border-white/10 bg-[#141834] p-6"
            >
              <h2 className="font-display text-base font-bold text-white">
                Platform Bank Transfer Settlement Configuration
              </h2>
              <p className="text-xs text-zinc-400">
                Displayed exclusively inside authenticated customer Checkout pages when upgrading packages.
              </p>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs text-zinc-300">Bank Name</label>
                  <input
                    required
                    value={bankForm.bank_name}
                    onChange={(e) => setBankForm({ ...bankForm, bank_name: e.target.value })}
                    placeholder="e.g. Zenith Bank / Mercury"
                    className="mt-1 w-full rounded-lg border border-white/10 bg-[#0B0E20] px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-300">Account Holder Name</label>
                  <input
                    required
                    value={bankForm.account_name}
                    onChange={(e) => setBankForm({ ...bankForm, account_name: e.target.value })}
                    placeholder="SimeonJrStudios"
                    className="mt-1 w-full rounded-lg border border-white/10 bg-[#0B0E20] px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-300">Account Number / IBAN</label>
                  <input
                    required
                    value={bankForm.account_number}
                    onChange={(e) => setBankForm({ ...bankForm, account_number: e.target.value })}
                    placeholder="Enter live bank account number"
                    className="mt-1 w-full rounded-lg border border-white/10 bg-[#0B0E20] px-3 py-2 font-mono text-xs text-white"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-zinc-300">Currency</label>
                    <input
                      value={bankForm.supported_currency}
                      onChange={(e) =>
                        setBankForm({ ...bankForm, supported_currency: e.target.value.toUpperCase() })
                      }
                      className="mt-1 w-full rounded-lg border border-white/10 bg-[#0B0E20] px-3 py-2 font-mono text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-zinc-300">Reference Prefix</label>
                    <input
                      value={bankForm.reference_prefix}
                      onChange={(e) =>
                        setBankForm({ ...bankForm, reference_prefix: e.target.value.toUpperCase() })
                      }
                      className="mt-1 w-full rounded-lg border border-white/10 bg-[#0B0E20] px-3 py-2 font-mono text-xs text-white"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs text-zinc-300">Customer Payment Instructions</label>
                <textarea
                  rows={2}
                  value={bankForm.payment_instructions}
                  onChange={(e) => setBankForm({ ...bankForm, payment_instructions: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-white/10 bg-[#0B0E20] px-3 py-2 text-xs text-white"
                />
              </div>

              <button
                type="submit"
                disabled={savingBank}
                className="rounded-lg bg-[#795BFA] px-5 py-2 text-xs font-semibold text-white hover:bg-[#6646EE] disabled:opacity-50"
              >
                {savingBank ? 'Saving...' : 'Save Live Bank Details'}
              </button>
            </form>
          )}

          {/* TAB 3: SUBSCRIPTION PACKAGES */}
          {tab === 'packages' && (
            <div className="space-y-6">
              <div className="overflow-x-auto rounded-xl border border-white/10 bg-[#141834] p-6">
                <h2 className="mb-4 font-display text-base font-bold text-white">
                  Active &amp; Public Subscription Tiers
                </h2>
                <table className="w-full text-left text-xs tabular-nums">
                  <thead className="border-b border-white/10 font-mono text-zinc-400">
                    <tr>
                      <th className="py-2 pr-3">ID</th>
                      <th className="py-2 pr-3">Name</th>
                      <th className="py-2 pr-3">Price</th>
                      <th className="py-2 pr-3">Videos (Day/Mo)</th>
                      <th className="py-2 pr-3">Scripts (Day/Mo)</th>
                      <th className="py-2 pr-3">Bulk / Ch</th>
                      <th className="py-2 pr-3">Storage</th>
                      <th className="py-2">Visibility</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {data.plans.map((pl) => (
                      <tr key={pl.id}>
                        <td className="py-2.5 pr-3 font-mono text-zinc-400">{pl.id}</td>
                        <td className="py-2.5 pr-3 font-semibold text-white">{pl.name}</td>
                        <td className="py-2.5 pr-3 font-mono text-[#25D6CB]">
                          {formatPlanPrice(pl.price_amount, pl.currency)}
                        </td>
                        <td className="py-2.5 pr-3 font-mono">
                          {pl.daily_video_limit} / {pl.monthly_video_limit}
                        </td>
                        <td className="py-2.5 pr-3 font-mono">
                          {pl.daily_script_limit} / {pl.monthly_script_limit}
                        </td>
                        <td className="py-2.5 pr-3 font-mono">
                          {pl.bulk_batch_max} · {pl.max_channels}ch
                        </td>
                        <td className="py-2.5 pr-3 font-mono">
                          {pl.storage_quota_bytes === 0 ? 'Unlimited' : formatBytes(pl.storage_quota_bytes)}
                        </td>
                        <td className="py-2.5">
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => handleTogglePlanField(pl, 'is_public')}
                              className="rounded border border-white/15 px-2 py-0.5 font-mono text-[11px] text-zinc-200 hover:bg-white/10"
                            >
                              {pl.is_public ? 'Public' : 'Internal'}
                            </button>
                            {pl.id !== 'free' && pl.id !== 'founder_unlimited' && (
                              <button
                                type="button"
                                onClick={() => handleTogglePlanField(pl, 'is_active')}
                                className="rounded border border-white/15 px-2 py-0.5 font-mono text-[11px] text-zinc-200 hover:bg-white/10"
                              >
                                {pl.is_active ? 'Active' : 'Disabled'}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <form
                onSubmit={handleCreatePackage}
                className="space-y-4 rounded-xl border border-white/10 bg-[#141834] p-6"
              >
                <h3 className="font-display text-sm font-bold text-white">
                  Create New Commercial Subscription Tier
                </h3>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <input
                    required
                    value={newPkg.name}
                    onChange={(e) => setNewPkg({ ...newPkg, name: e.target.value })}
                    placeholder="Tier Name"
                    className="rounded-lg border border-white/10 bg-[#0B0E20] px-3 py-2 text-xs text-white"
                  />
                  <input
                    type="number"
                    min={0}
                    value={newPkg.price_amount}
                    onChange={(e) => setNewPkg({ ...newPkg, price_amount: Number(e.target.value) })}
                    placeholder="Price"
                    className="rounded-lg border border-white/10 bg-[#0B0E20] px-3 py-2 font-mono text-xs text-white"
                  />
                  <input
                    type="number"
                    min={1}
                    value={newPkg.daily_video_limit}
                    onChange={(e) =>
                      setNewPkg({ ...newPkg, daily_video_limit: Number(e.target.value) })
                    }
                    placeholder="Daily Videos"
                    className="rounded-lg border border-white/10 bg-[#0B0E20] px-3 py-2 font-mono text-xs text-white"
                  />
                  <input
                    type="number"
                    min={1}
                    value={newPkg.monthly_video_limit}
                    onChange={(e) =>
                      setNewPkg({ ...newPkg, monthly_video_limit: Number(e.target.value) })
                    }
                    placeholder="Monthly Videos"
                    className="rounded-lg border border-white/10 bg-[#0B0E20] px-3 py-2 font-mono text-xs text-white"
                  />
                </div>
                <button
                  type="submit"
                  disabled={savingPkg}
                  className="rounded-lg bg-[#3985FF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2B73EB] disabled:opacity-50"
                >
                  {savingPkg ? 'Creating...' : 'Create Package'}
                </button>
              </form>
            </div>
          )}

          {/* TAB 4: CUSTOMERS & WORKSPACES */}
          {tab === 'customers' && (
            <div className="overflow-x-auto rounded-xl border border-white/10 bg-[#141834] p-6">
              <h2 className="mb-4 font-display text-base font-bold text-white">
                Registered Accounts &amp; Workspaces ({data.customers.length})
              </h2>
              <table className="w-full text-left text-xs tabular-nums">
                <thead className="border-b border-white/10 font-mono text-zinc-400">
                  <tr>
                    <th className="py-2 pr-3">Workspace / User</th>
                    <th className="py-2 pr-3">Package</th>
                    <th className="py-2 pr-3">Verified</th>
                    <th className="py-2 pr-3">Usage (Ch / Vid / Scr)</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2">Founder Controls</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {data.customers.map((c) => {
                    const suspended = c.workspace_suspended === 1 || c.user_suspended === 1;
                    return (
                      <tr key={c.user_id}>
                        <td className="py-3 pr-3">
                          <p className="font-semibold text-white">{c.workspace_name}</p>
                          <p className="text-[11px] text-zinc-400">{c.email}</p>
                        </td>
                        <td className="py-3 pr-3 font-mono text-[#25D6CB]">{c.plan_id}</td>
                        <td className="py-3 pr-3 font-mono">
                          {c.email_verified === 1 ? 'VERIFIED' : 'PENDING'}
                        </td>
                        <td className="py-3 pr-3 font-mono text-zinc-300">
                          {c.channel_count}ch · {c.video_count}v · {c.script_count}s
                        </td>
                        <td className="py-3 pr-3 font-mono">
                          <span className={suspended ? 'text-red-400' : 'text-emerald-400'}>
                            {suspended ? 'SUSPENDED' : 'ACTIVE'}
                          </span>
                        </td>
                        <td className="py-3">
                          {c.account_type !== 'founder' ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <select
                                value={c.plan_id}
                                onChange={(e) =>
                                  handleManualPlanOverride(c.workspace_id, e.target.value)
                                }
                                className="rounded border border-white/15 bg-[#0B0E20] px-2 py-1 font-mono text-[11px] text-white"
                              >
                                {data.plans
                                  .filter((p) => p.id !== 'founder_unlimited')
                                  .map((p) => (
                                    <option key={p.id} value={p.id}>
                                      {p.name}
                                    </option>
                                  ))}
                              </select>
                              <button
                                type="button"
                                onClick={() => handleToggleSuspend(c.workspace_id, suspended)}
                                className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium ${
                                  suspended
                                    ? 'border-emerald-500/40 text-emerald-300'
                                    : 'border-red-500/40 text-red-300'
                                }`}
                              >
                                <Ban className="h-3 w-3" />
                                {suspended ? 'Unsuspend' : 'Suspend'}
                              </button>
                            </div>
                          ) : (
                            <span className="font-mono text-[11px] text-zinc-500">Protected Founder</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* TAB 5: REVENUE & AUDIT LOG */}
          {tab === 'audit' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-xl border border-white/10 bg-[#141834] p-5">
                  <h3 className="font-display text-sm font-bold text-white">
                    Verified Revenue by Currency
                  </h3>
                  {data.revenueByCurrency.length === 0 ? (
                    <p className="mt-2 text-xs text-zinc-400">No verified payments yet.</p>
                  ) : (
                    <div className="mt-3 space-y-2 text-xs tabular-nums">
                      {data.revenueByCurrency.map((r) => (
                        <div key={r.currency} className="flex justify-between font-mono">
                          <span className="text-zinc-300">
                            {r.currency} ({r.approved_count} approved · {r.pending_count} pending)
                          </span>
                          <span className="font-bold text-emerald-400">
                            {formatPlanPrice(r.verified_total, r.currency)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-white/10 bg-[#141834] p-5">
                  <h3 className="font-display text-sm font-bold text-white">
                    Recorded Refunds
                  </h3>
                  {data.refunds.length === 0 ? (
                    <p className="mt-2 text-xs text-zinc-400">No refunds recorded.</p>
                  ) : (
                    <div className="mt-3 space-y-2 text-xs tabular-nums">
                      {data.refunds.map((rf) => (
                        <div key={rf.id} className="flex justify-between font-mono">
                          <span className="text-zinc-300">
                            {rf.workspace_name || rf.workspace_id} — {rf.reason}
                          </span>
                          <span className="text-red-300">
                            -{formatPlanPrice(rf.amount, rf.currency)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="rounded-xl border border-white/10 bg-[#141834] p-6">
                <h3 className="mb-3 font-display text-base font-bold text-white">
                  Immutable Payment Audit Trail
                </h3>
                {data.auditLogs.length === 0 ? (
                  <p className="text-xs text-zinc-400">No payment audit events recorded yet.</p>
                ) : (
                  <div className="max-h-[380px] space-y-2 overflow-y-auto font-mono text-xs">
                    {data.auditLogs.map((log) => (
                      <div
                        key={log.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/5 bg-[#0B0E20] px-3 py-2"
                      >
                        <span className="text-white">
                          [{log.action}] {log.workspace_name || log.workspace_id} ·{' '}
                          {log.previous_status || 'new'} → {log.next_status}
                        </span>
                        <span className="text-zinc-400">
                          {log.actor} · {log.created_at}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 6: SUPPORT & AI HEALTH */}
          {tab === 'support' && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="space-y-3 rounded-xl border border-white/10 bg-[#141834] p-6">
                <h2 className="font-display text-base font-bold text-white">
                  Customer Support Inbox ({data.supportTickets.length})
                </h2>
                {data.supportTickets.length === 0 ? (
                  <p className="text-xs text-zinc-400">No support tickets submitted.</p>
                ) : (
                  <div className="space-y-3">
                    {data.supportTickets.map((t) => (
                      <div
                        key={t.id}
                        className="space-y-2 rounded-lg border border-white/10 bg-[#0B0E20] p-4 text-xs"
                      >
                        <div className="flex justify-between font-mono text-[11px] text-zinc-400">
                          <span>
                            {t.workspace_name || t.workspace_id} · {t.user_email}
                          </span>
                          <span className="text-[#25D6CB]">{t.status.toUpperCase()}</span>
                        </div>
                        <p className="font-semibold text-white">{t.subject}</p>
                        <p className="text-zinc-300">{t.message}</p>
                        {t.admin_reply && (
                          <p className="rounded bg-[#141834] p-2 text-emerald-300">
                            Reply: {t.admin_reply}
                          </p>
                        )}
                        <div className="flex flex-wrap gap-2 pt-1">
                          <input
                            value={replyDrafts[t.id] ?? t.admin_reply ?? ''}
                            onChange={(e) =>
                              setReplyDrafts({ ...replyDrafts, [t.id]: e.target.value })
                            }
                            placeholder="Write Founder support reply..."
                            className="flex-1 rounded border border-white/15 bg-[#141834] px-2.5 py-1.5 text-xs text-white"
                          />
                          <button
                            type="button"
                            onClick={() => handleSendTicketReply(t.id, true)}
                            className="rounded bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                          >
                            Reply &amp; Resolve
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-3 rounded-xl border border-white/10 bg-[#141834] p-6">
                <div className="flex items-center gap-2">
                  <Activity className="h-4 w-4 text-[#FFB86C]" />
                  <h2 className="font-display text-base font-bold text-white">
                    Recent AI &amp; Provider Error Telemetry
                  </h2>
                </div>
                {data.systemHealth.recentAiFailures.length === 0 ? (
                  <p className="text-xs text-emerald-300">
                    No provider error events recorded recently.
                  </p>
                ) : (
                  <div className="space-y-2 text-xs font-mono">
                    {data.systemHealth.recentAiFailures.map((ev) => (
                      <div
                        key={ev.id}
                        className="rounded-lg border border-red-500/20 bg-[#0B0E20] p-3"
                      >
                        <p className="text-red-300">
                          {ev.provider} ({ev.model}) · {ev.operation} · HTTP {ev.http_status || '—'}
                        </p>
                        <p className="mt-1 text-zinc-400">{ev.error_message || ev.status}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      ) : null}

      {/* PAYMENT PROOF & APPROVAL MODAL */}
      {proofPreview && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[90vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-2xl border border-white/15 bg-[#101329] p-6 text-white">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <h3 className="font-display text-base font-bold">
                  Inspect Transfer {proofPreview.transaction_reference}
                </h3>
                <p className="text-xs text-zinc-400">
                  {proofPreview.workspace_name} · {formatPlanPrice(proofPreview.amount, proofPreview.currency)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setProofPreview(null)}
                className="text-zinc-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-1.5 text-xs">
              <p>
                <span className="text-zinc-400">Submitted Bank Ref:</span>{' '}
                <span className="font-mono text-white">{proofPreview.submitted_bank_ref || 'None'}</span>
              </p>
              <p>
                <span className="text-zinc-400">Customer Note:</span>{' '}
                <span className="text-zinc-200">{proofPreview.customer_note || '—'}</span>
              </p>
              <p>
                <span className="text-zinc-400">Current State:</span>{' '}
                <span className="font-mono text-[#25D6CB]">{proofPreview.status}</span>
              </p>
            </div>

            {proofPreview.proof_file_path && (
              <div className="overflow-hidden rounded-lg border border-white/10 bg-[#0B0E20] p-2">
                <img
                  src={withPinQuery(`/api/billing/proof/${proofPreview.id}`)}
                  alt="Bank Transfer Proof"
                  referrerPolicy="no-referrer"
                  className="max-h-64 w-full object-contain"
                />
              </div>
            )}

            <div>
              <label className="block text-xs text-zinc-300">
                Reviewer Note / Rejection or Refund Reason
              </label>
              <input
                value={actionNote}
                onChange={(e) => setActionNote(e.target.value)}
                placeholder="Note logged into immutable payment audit ledger..."
                className="mt-1 w-full rounded-lg border border-white/15 bg-[#0B0E20] px-3 py-2 text-xs text-white"
              />
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              {proofPreview.status === 'pending_verification' && (
                <>
                  <button
                    type="button"
                    onClick={() => handleRejectPayment(proofPreview)}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-500/40 bg-red-500/15 px-3 py-2 text-xs font-semibold text-red-200 hover:bg-red-500/25"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    Reject Transfer
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApprovePayment(proofPreview)}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Approve &amp; Activate
                  </button>
                </>
              )}
              {proofPreview.status === 'approved' && (
                <button
                  type="button"
                  onClick={() => handleRefundPayment(proofPreview)}
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-4 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/25"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Record Refund &amp; Revert Plan
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
