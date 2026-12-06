import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  ExternalLink,
  Eye,
  FileCheck2,
  Image as ImageIcon,
  MessageSquare,
  Moon,
  Pause,
  Play,
  RefreshCw,
  Send,
  Sun,
  XCircle,
} from 'lucide-react';
import {
  AdBookingRecord,
  AdSpotId,
  fetchAdBookings,
  fetchAdSettings,
  formatZar,
  getAdSpotById,
  getBookingSpotIds,
  saveAdminAdSettings,
  sendAdBookingMessage,
  updateAdminAdBookingStatus,
} from '../services/adPlacements';
import {
  DEFAULT_SPONSORSHIP_CONFIG,
  getCachedSponsorshipConfig,
  loadSponsorshipConfig,
  normalizeSponsorshipConfig,
  saveAdminSponsorshipConfig,
  SponsorshipConfig,
} from '../services/sponsorship';
import {
  ChartSponsorCardPreview,
  ChartSponsorLoader,
} from './ChartSponsorLoader';
import { SubtleAdSpot } from './SubtleAdSpot';
import { ThemeMode } from '../types/trading';

export function AdminSponsorship({
  preview,
  scope,
}: {
  preview: boolean;
  scope: 'supabase' | 'localhost';
}) {
  const [form, setForm] = useState<SponsorshipConfig>(() =>
    getCachedSponsorshipConfig()
  );
  const [adBookings, setAdBookings] = useState<AdBookingRecord[]>([]);
  const [adsEnabled, setAdsEnabled] = useState<boolean>(true);
  const [togglingAds, setTogglingAds] = useState(false);
  const [savingLoader, setSavingLoader] = useState(false);
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [previewTheme, setPreviewTheme] = useState<ThemeMode>('light');
  const [fullscreenTestOpen, setFullscreenTestOpen] = useState(false);
  const [showLoaderPreview, setShowLoaderPreview] = useState(false);
  const [chatDrafts, setChatDrafts] = useState<Record<string, string>>({});
  const [openChatId, setOpenChatId] = useState<string | null>(null);
  const [expandedBookingId, setExpandedBookingId] = useState<string | null>(null);
  const [bookingPreviewTheme, setBookingPreviewTheme] = useState<ThemeMode>('dark');
  const [bookingBusyId, setBookingBusyId] = useState<string | null>(null);

  const refreshAll = async () => {
    setLoading(true);
    setStatusMsg(null);
    try {
      const [loadedSponsor, list, settings] = await Promise.all([
        loadSponsorshipConfig(),
        fetchAdBookings(),
        fetchAdSettings(),
      ]);
      setForm(loadedSponsor);
      setAdBookings(list);
      setAdsEnabled(settings.adsEnabled);
    } catch {
      setStatusMsg({
        type: 'error',
        text: 'Could not load remote advertisement settings.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refreshAll();
  }, []);

  const handleTogglePlatformAds = async (next: boolean) => {
    setAdsEnabled(next);
    setTogglingAds(true);
    setStatusMsg(null);
    const res = await saveAdminAdSettings(next);
    if (!next && form.enabled) {
      const loaderOff = normalizeSponsorshipConfig({ ...form, enabled: false });
      const loaderRes = await saveAdminSponsorshipConfig(loaderOff, { preview });
      setForm(loaderRes.sponsorship);
    }
    setTogglingAds(false);
    if (res.ok) {
      setStatusMsg({
        type: 'success',
        text: next
          ? 'Platform advertisements are ON and saved to Supabase.'
          : 'Platform advertisements (including Chart Loading Screen) are OFF and saved to Supabase.',
      });
    } else {
      setAdsEnabled(!next);
      setStatusMsg({
        type: 'error',
        text: res.error || 'Could not update advertisement toggle.',
      });
    }
  };

  const handleToggleLoaderEnabled = async (nextEnabled: boolean) => {
    setForm((prev) => ({ ...prev, enabled: nextEnabled }));
    setSavingLoader(true);
    setStatusMsg(null);
    const payload: SponsorshipConfig = normalizeSponsorshipConfig({
      ...form,
      enabled: nextEnabled,
    });
    const result = await saveAdminSponsorshipConfig(payload, { preview });
    setForm(result.sponsorship);
    setSavingLoader(false);
    if (result.ok) {
      setStatusMsg({
        type: 'success',
        text: nextEnabled
          ? 'Chart Loading Screen ad is ENABLED and saved to Supabase.'
          : 'Chart Loading Screen ad is DISABLED — charts will open immediately.',
      });
    } else {
      setStatusMsg({
        type: 'error',
        text: result.error || 'Unable to save Chart Loading Screen toggle.',
      });
    }
  };

  const handleBookingStatusChange = async (
    booking: AdBookingRecord,
    nextStatus: AdBookingRecord['status'],
    targetSpotId?: AdSpotId
  ) => {
    setBookingBusyId(booking.id);
    setStatusMsg(null);
    const res = await updateAdminAdBookingStatus(booking.id, nextStatus, targetSpotId);
    if (res.ok && res.booking) {
      setAdBookings((prev) =>
        prev.map((b) => (b.id === booking.id ? res.booking! : b))
      );

      // If Chart Loading Screen is set LIVE, sync it to platform_sponsorship;
      // if Chart Loading Screen is PAUSED or DECLINED, disable platform_sponsorship if it matches this brand.
      const spots = getBookingSpotIds(res.booking);
      const includesLoader = targetSpotId
        ? targetSpotId === 'chart_loader'
        : spots.includes('chart_loader');
      if (includesLoader && nextStatus === 'live') {
        const loaderLogo =
          res.booking.logoBySpot?.chart_loader || res.booking.logoDataUrl || '';
        const syncedLoader = normalizeSponsorshipConfig({
          ...form,
          enabled: adsEnabled,
          sponsorName: res.booking.brandName,
          badgeText: 'Ad',
          headlinePrefix:
            typeof res.booking.headlinePrefix === 'string'
              ? res.booking.headlinePrefix
              : "Today's session is sponsored by",
          subtext: res.booking.tagline || 'Preparing your chart workspace for',
          accentColor: res.booking.accentColor || '#10b981',
          ...(loaderLogo
            ? { logoLightUrl: loaderLogo, logoDarkUrl: loaderLogo }
            : {}),
        });
        const loaderSave = await saveAdminSponsorshipConfig(syncedLoader, {
          preview,
        });
        setForm(loaderSave.sponsorship);
      } else if (
        includesLoader &&
        (nextStatus === 'paused' || nextStatus === 'rejected') &&
        form.enabled &&
        form.sponsorName.trim().toLowerCase() ===
          res.booking.brandName.trim().toLowerCase()
      ) {
        const disabledLoader = normalizeSponsorshipConfig({
          ...form,
          enabled: false,
        });
        const loaderSave = await saveAdminSponsorshipConfig(disabledLoader, {
          preview,
        });
        setForm(loaderSave.sponsorship);
      }

      const scopeLabel = targetSpotId
        ? `${getAdSpotById(targetSpotId).name} for ${booking.brandName}`
        : `${booking.brandName} (all placements)`;
      setStatusMsg({
        type: 'success',
        text: `${scopeLabel} marked as ${nextStatus.replace('_', ' ')}.`,
      });
    } else {
      setStatusMsg({
        type: 'error',
        text: res.error || 'Could not update ad booking status.',
      });
    }
    setBookingBusyId(null);
  };

  const handleSendAdminMessage = async (id: string) => {
    const text = (chatDrafts[id] || '').trim();
    if (!text) return;
    setBookingBusyId(id);
    const res = await sendAdBookingMessage({ id, text });
    if (res.ok && res.booking) {
      setAdBookings((prev) =>
        prev.map((b) => (b.id === id ? res.booking! : b))
      );
      setChatDrafts((prev) => ({ ...prev, [id]: '' }));
    } else {
      setStatusMsg({
        type: 'error',
        text: res.error || 'Could not send message to advertiser.',
      });
    }
    setBookingBusyId(null);
  };

  const previewConfig = normalizeSponsorshipConfig({
    ...form,
    badgeText: 'Ad',
  });
  const usesDefaultXm =
    previewConfig.logoLightUrl === '/xm-logo-light.png' ||
    previewConfig.sponsorName.toUpperCase() === 'XM';

  return (
    <section className="mt-6 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
            <Database size={14} />
            {preview
              ? 'Preview · Connected to live ad placements'
              : scope === 'supabase'
              ? 'Supabase cloud · Synced ad placements, approvals & chat'
              : 'Local & Supabase ad storage'}
          </p>
          <h2 className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900">
            Advertisements &amp; Placement Approvals
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            Toggle advertisements on or off globally, inspect advertiser artwork and proof of payment, approve or decline campaigns, and chat directly with businesses.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setFullscreenTestOpen(true)}
            className="inline-flex items-center gap-2 rounded-xl border border-teal-200 bg-teal-50 px-3.5 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-100 transition"
          >
            <Eye size={14} />
            Preview Chart Loader
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void refreshAll()}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            Refresh
          </button>
        </div>
      </div>

      {statusMsg && (
        <div
          role="status"
          className={`flex items-center gap-2.5 rounded-xl border p-4 text-xs sm:text-sm font-medium ${
            statusMsg.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          <CheckCircle2 size={16} className="shrink-0" />
          <span>{statusMsg.text}</span>
        </div>
      )}

      {/* Unified Controls Card: Master Ads Toggle + Chart Loader Toggle */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm space-y-4">
        {/* 1. Master Platform Ads Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-slate-900">
                Show Platform Advertisements
              </h3>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider border ${
                  adsEnabled
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-rose-50 text-rose-700 border-rose-200'
                }`}
              >
                {adsEnabled ? 'On' : 'Off'}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Master switch for all ad placements (Homepage, Dashboard, Trader&apos;s Insight, In-Chart, and Chart Loading Screen). Toggle off until you are ready to launch.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={adsEnabled}
            disabled={togglingAds}
            onClick={() => void handleTogglePlatformAds(!adsEnabled)}
            className={`relative inline-flex h-7 w-14 shrink-0 cursor-pointer items-center rounded-full border transition ${
              adsEnabled
                ? 'border-emerald-500 bg-emerald-500'
                : 'border-slate-300 bg-slate-200'
            } disabled:opacity-50`}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                adsEnabled ? 'translate-x-8' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        {/* 2. Chart Loading Screen Toggle (nested right under master ads toggle) */}
        <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-4">
          <div className="pl-3 border-l-2 border-emerald-300">
            <div className="flex items-center gap-2">
              <h4 className="text-xs sm:text-sm font-semibold text-slate-800">
                Show Chart Loading Screen Before Charts Open
              </h4>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider border ${
                  adsEnabled && form.enabled
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-slate-100 text-slate-500 border-slate-200'
                }`}
              >
                {adsEnabled && form.enabled ? 'Enabled' : 'Disabled'}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Displays the active Chart Loading Screen advertiser for 1.8 seconds when a trader opens a chart. Setting any Chart Loading Screen advertiser to <strong>Live</strong> automatically updates this slot.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={Boolean(adsEnabled && form.enabled)}
            disabled={savingLoader || !adsEnabled}
            onClick={() => void handleToggleLoaderEnabled(!form.enabled)}
            className={`relative inline-flex h-7 w-14 shrink-0 cursor-pointer items-center rounded-full border transition ${
              adsEnabled && form.enabled
                ? 'border-emerald-500 bg-emerald-500'
                : 'border-slate-300 bg-slate-200'
            } disabled:opacity-40`}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                adsEnabled && form.enabled ? 'translate-x-8' : 'translate-x-1'
              }`}
            />
          </button>
        </div>
      </div>

      {/* Advertiser Signups, Live Count, Approvals & Support Chat */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm space-y-5">
        {/* Summary Counters */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            {
              label: 'Live Ads',
              count: adBookings.filter((b) => b.status === 'live').length,
              tone: 'text-emerald-700 border-emerald-200 bg-emerald-50/70',
            },
            {
              label: 'Pending Review',
              count: adBookings.filter((b) => b.status === 'pending_verification').length,
              tone: 'text-amber-700 border-amber-200 bg-amber-50/70',
            },
            {
              label: 'Approved',
              count: adBookings.filter((b) => b.status === 'approved').length,
              tone: 'text-cyan-700 border-cyan-200 bg-cyan-50/70',
            },
            {
              label: 'Paused / Declined',
              count: adBookings.filter(
                (b) => b.status === 'paused' || b.status === 'rejected'
              ).length,
              tone: 'text-slate-700 border-slate-200 bg-slate-50',
            },
          ].map((stat) => (
            <div key={stat.label} className={`rounded-xl border p-3.5 ${stat.tone}`}>
              <span className="text-xs font-medium opacity-80 block">{stat.label}</span>
              <strong className="text-2xl font-bold font-mono">{stat.count}</strong>
            </div>
          ))}
        </div>

        {adBookings.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 p-8 text-center text-xs text-slate-500">
            No advertiser signups yet. Businesses that submit a placement from{' '}
            <span className="font-mono font-semibold text-emerald-700">/advertise</span>{' '}
            will appear here for review, approval, and direct chat.
          </div>
        ) : (
          <div className="space-y-3.5">
            {adBookings.map((booking) => {
              const isBusy = bookingBusyId === booking.id;
              const messages = booking.messages || [];
              const chatOpen = openChatId === booking.id;
              const spots = getBookingSpotIds(booking);
              return (
                <div
                  key={booking.id}
                  className="rounded-2xl border border-slate-200 bg-slate-50/60 p-4 sm:p-5 space-y-3"
                >
                  <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                    <div className="flex items-start gap-3.5 min-w-0">
                      <div className="h-12 w-12 rounded-xl border border-slate-200 bg-white flex items-center justify-center shrink-0 overflow-hidden shadow-xs">
                        {booking.logoDataUrl ? (
                          <img
                            src={booking.logoDataUrl}
                            alt={booking.brandName}
                            className="h-9 w-9 object-contain"
                          />
                        ) : (
                          <span className="text-xs font-bold text-emerald-700">
                            {(booking.brandName || 'AD').slice(0, 2).toUpperCase()}
                          </span>
                        )}
                      </div>
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <strong className="text-sm font-bold text-slate-900">
                            {booking.brandName}
                          </strong>
                          <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-mono text-slate-600">
                            {booking.referenceCode}
                          </span>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider border ${
                              booking.status === 'live'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : booking.status === 'approved'
                                ? 'bg-cyan-50 text-cyan-700 border-cyan-200'
                                : booking.status === 'rejected'
                                ? 'bg-rose-50 text-rose-700 border-rose-200'
                                : booking.status === 'paused'
                                ? 'bg-slate-100 text-slate-600 border-slate-200'
                                : 'bg-amber-50 text-amber-700 border-amber-200'
                            }`}
                          >
                            {booking.status.replace('_', ' ')}
                          </span>
                        </div>
                        <p className="text-xs text-slate-700">
                          {spots.map((id) => getAdSpotById(id).name).join(', ')} ·{' '}
                          <span className="font-mono font-semibold text-emerald-700">
                            {booking.goLiveDate} → {booking.endDate}
                          </span>{' '}
                          ({booking.durationDays}d · {formatZar(booking.amountZar)})
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Contact: {booking.contactName || 'Advertiser'} ({booking.contactEmail || 'No email'})
                          {booking.destinationUrl ? ` · ${booking.destinationUrl}` : ''}
                        </p>

                        {/* Artwork & POP Review Strip */}
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {booking.logoDataUrl && (
                            <a
                              href={booking.logoDataUrl}
                              download={`${booking.referenceCode || 'ad'}-artwork.png`}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                            >
                              <ImageIcon size={12} className="text-emerald-600" />
                              Artwork: {booking.tagline ? `"${booking.tagline.slice(0, 32)}"` : 'Uploaded'}
                            </a>
                          )}
                          {booking.proofOfPaymentName ? (
                            booking.proofOfPaymentDataUrl ? (
                              <a
                                href={booking.proofOfPaymentDataUrl}
                                download={booking.proofOfPaymentName}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-200 bg-cyan-50 px-2.5 py-1 text-[11px] font-semibold text-cyan-800 hover:bg-cyan-100"
                              >
                                <FileCheck2 size={12} />
                                POP: {booking.proofOfPaymentName}
                                <ExternalLink size={11} />
                              </a>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-200 bg-cyan-50 px-2.5 py-1 text-[11px] text-cyan-800">
                                <FileCheck2 size={12} />
                                POP: {booking.proofOfPaymentName}
                              </span>
                            )
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-[10px] font-medium text-amber-700">
                              No POP uploaded
                            </span>
                          )}
                        </div>

                        {/* Analytics */}
                        <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] font-mono">
                          <span className="text-cyan-700">
                            Views: <strong>{Number(booking.views) || 0}</strong>
                          </span>
                          <span className="text-emerald-700">
                            Clicks: <strong>{Number(booking.clicks) || 0}</strong>
                          </span>
                          <span className="text-slate-500">
                            CTR:{' '}
                            <strong>
                              {(Number(booking.views) || 0) > 0
                                ? `${(((Number(booking.clicks) || 0) / Number(booking.views)) * 100).toFixed(1)}%`
                                : '0.0%'}
                            </strong>
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Action Buttons (All Placements) */}
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleBookingStatusChange(booking, 'approved')}
                        className="inline-flex items-center gap-1 rounded-lg border border-cyan-200 bg-cyan-50 px-2.5 py-1.5 text-[11px] font-semibold text-cyan-800 hover:bg-cyan-100 disabled:opacity-50"
                      >
                        <CheckCircle2 size={13} />
                        Approve All
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleBookingStatusChange(booking, 'live')}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <Play size={13} />
                        Set All Live
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleBookingStatusChange(booking, 'paused')}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                      >
                        <Pause size={13} />
                        Pause All
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleBookingStatusChange(booking, 'rejected')}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                      >
                        <XCircle size={13} />
                        Decline All
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedBookingId(
                            expandedBookingId === booking.id ? null : booking.id
                          )
                        }
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                          expandedBookingId === booking.id
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                            : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
                        }`}
                      >
                        <Eye size={13} />
                        Breakdown &amp; Previews ({spots.length})
                        {expandedBookingId === booking.id ? (
                          <ChevronUp size={13} />
                        ) : (
                          <ChevronDown size={13} />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => setOpenChatId(chatOpen ? null : booking.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-100"
                      >
                        <MessageSquare size={13} />
                        Chat ({messages.length})
                      </button>
                    </div>
                  </div>

                  {/* Full Ad Breakdown: Wording, Analytics & Per-Placement Live Previews */}
                  {expandedBookingId === booking.id && (
                    <div className="mt-3 rounded-xl border border-slate-200 bg-white p-4 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                        <div>
                          <h4 className="text-xs font-bold text-slate-900">
                            Ad Wording, Analytics &amp; Placement Previews
                          </h4>
                          <p className="text-[11px] text-slate-500">
                            Inspect the exact wording and live appearance for every placement, and approve or activate individually.
                          </p>
                        </div>
                        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5">
                          <button
                            type="button"
                            onClick={() => setBookingPreviewTheme('dark')}
                            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition ${
                              bookingPreviewTheme === 'dark'
                                ? 'bg-slate-900 text-white'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            <Moon size={12} />
                            Dark
                          </button>
                          <button
                            type="button"
                            onClick={() => setBookingPreviewTheme('light')}
                            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition ${
                              bookingPreviewTheme === 'light'
                                ? 'bg-white text-slate-900 shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            <Sun size={12} />
                            Light
                          </button>
                        </div>
                      </div>

                      {/* Exact Wording Summary */}
                      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs">
                        <div>
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block">
                            Brand Name
                          </span>
                          <strong className="text-slate-900">{booking.brandName}</strong>
                        </div>
                        <div>
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block">
                            Loader Intro Line
                          </span>
                          <span className="text-slate-800">
                            {typeof booking.headlinePrefix === 'string'
                              ? booking.headlinePrefix || '(Hidden / Blank)'
                              : "Today's session is sponsored by"}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block">
                            Short Message / Tagline
                          </span>
                          <span className="text-slate-800">{booking.tagline || '—'}</span>
                        </div>
                        <div>
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block">
                            Destination URL
                          </span>
                          <span className="text-slate-800 break-all">
                            {booking.destinationUrl || 'None'}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block">
                            Accent Color
                          </span>
                          <span className="inline-flex items-center gap-1.5 font-mono text-slate-800">
                            <span
                              className="inline-block h-3 w-3 rounded border border-slate-300"
                              style={{ backgroundColor: booking.accentColor || '#10b981' }}
                            />
                            {booking.accentColor || '#10b981'}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block">
                            Schedule &amp; Total
                          </span>
                          <span className="font-mono text-slate-800">
                            {booking.goLiveDate} → {booking.endDate} ({formatZar(booking.amountZar)})
                          </span>
                        </div>
                      </div>

                      {/* Per-Placement Cards */}
                      <div className="space-y-3">
                        {spots.map((spotId) => {
                          const spotDef = getAdSpotById(spotId);
                          const spotStatus = booking.spotStatuses?.[spotId] || booking.status;
                          const spotLogo =
                            booking.logoBySpot?.[spotId] || booking.logoDataUrl || '';
                          const spotStats = booking.analyticsBySpot?.[spotId];
                          const spotViews = spotStats
                            ? Number(spotStats.views) || 0
                            : spots.length === 1
                            ? Number(booking.views) || 0
                            : 0;
                          const spotClicks = spotStats
                            ? Number(spotStats.clicks) || 0
                            : spots.length === 1
                            ? Number(booking.clicks) || 0
                            : 0;
                          const spotCtr =
                            spotViews > 0
                              ? `${((spotClicks / spotViews) * 100).toFixed(1)}%`
                              : '0.0%';

                          return (
                            <div
                              key={spotId}
                              className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 space-y-3"
                            >
                              <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-2">
                                  <strong className="text-xs font-bold text-slate-900">
                                    {spotDef.name}
                                  </strong>
                                  <span className="text-[10px] font-mono text-slate-500">
                                    {spotDef.recommendedArtwork.dimensions}
                                  </span>
                                  <span
                                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider border ${
                                      spotStatus === 'live'
                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                        : spotStatus === 'approved'
                                        ? 'bg-cyan-50 text-cyan-700 border-cyan-200'
                                        : spotStatus === 'rejected'
                                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                                        : spotStatus === 'paused'
                                        ? 'bg-slate-100 text-slate-600 border-slate-200'
                                        : 'bg-amber-50 text-amber-700 border-amber-200'
                                    }`}
                                  >
                                    {spotStatus.replace('_', ' ')}
                                  </span>
                                  <span className="text-[11px] font-mono text-slate-600 ml-1">
                                    Views: <strong>{spotViews}</strong> · Clicks:{' '}
                                    <strong>{spotClicks}</strong> · CTR: <strong>{spotCtr}</strong>
                                  </span>
                                </div>

                                <div className="flex flex-wrap items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() =>
                                      void handleBookingStatusChange(booking, 'approved', spotId)
                                    }
                                    className="inline-flex items-center gap-1 rounded-md border border-cyan-200 bg-cyan-50 px-2 py-1 text-[10px] font-semibold text-cyan-800 hover:bg-cyan-100 disabled:opacity-50"
                                  >
                                    <CheckCircle2 size={11} />
                                    Approve
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() =>
                                      void handleBookingStatusChange(booking, 'live', spotId)
                                    }
                                    className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                                  >
                                    <Play size={11} />
                                    Set Live
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() =>
                                      void handleBookingStatusChange(booking, 'paused', spotId)
                                    }
                                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                                  >
                                    <Pause size={11} />
                                    Pause
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() =>
                                      void handleBookingStatusChange(booking, 'rejected', spotId)
                                    }
                                    className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-1 text-[10px] font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                                  >
                                    <XCircle size={11} />
                                    Decline
                                  </button>
                                </div>
                              </div>

                              {/* Live Visual Preview */}
                              <div
                                className={`rounded-xl border p-3.5 overflow-hidden ${
                                  bookingPreviewTheme === 'light'
                                    ? 'border-slate-200 bg-[#f8f9fd]'
                                    : 'border-slate-800 bg-[#090c10]'
                                }`}
                              >
                                {spotId === 'chart_loader' ? (
                                  <div className="flex justify-center">
                                    <ChartSponsorCardPreview
                                      config={normalizeSponsorshipConfig({
                                        ...DEFAULT_SPONSORSHIP_CONFIG,
                                        enabled: true,
                                        sponsorName: booking.brandName,
                                        badgeText: 'Ad',
                                        headlinePrefix:
                                          typeof booking.headlinePrefix === 'string'
                                            ? booking.headlinePrefix
                                            : "Today's session is sponsored by",
                                        subtext: booking.tagline || 'Practice Forex & XAUUSD bar replay for',
                                        accentColor: booking.accentColor || '#10b981',
                                        logoLightUrl: spotLogo,
                                        logoDarkUrl: spotLogo,
                                      })}
                                      symbol="XAUUSD"
                                      timeframe="15m"
                                      sessionName="London Session"
                                      theme={bookingPreviewTheme}
                                      animateProgress={false}
                                      usePlatformLogoFallback={!spotLogo}
                                    />
                                  </div>
                                ) : (
                                  <SubtleAdSpot
                                    spotId={spotId}
                                    theme={bookingPreviewTheme}
                                    isPreview
                                    previewData={{
                                      brandName: booking.brandName,
                                      tagline: booking.tagline,
                                      accentColor: booking.accentColor || '#10b981',
                                      logoUrl: spotLogo,
                                      destinationUrl: booking.destinationUrl,
                                    }}
                                  />
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Direct Support Chat */}
                  {chatOpen && (
                    <div className="mt-3 rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
                      <div className="max-h-48 overflow-y-auto space-y-2">
                        {messages.length === 0 ? (
                          <p className="text-[11px] text-slate-400">
                            No messages yet. Start a direct support thread with {booking.brandName}.
                          </p>
                        ) : (
                          messages.map((m) => (
                            <div
                              key={m.id}
                              className={`rounded-lg px-3 py-2 text-xs max-w-[85%] ${
                                m.sender === 'admin'
                                  ? 'ml-auto bg-emerald-50 border border-emerald-200 text-emerald-950'
                                  : 'bg-slate-100 border border-slate-200 text-slate-800'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-3 text-[10px] opacity-65 mb-0.5">
                                <span className="font-semibold uppercase">
                                  {m.sender === 'admin' ? 'Chart Replay' : booking.brandName}
                                </span>
                                <span>
                                  {new Date(m.createdAt).toLocaleTimeString([], {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                </span>
                              </div>
                              <p>{m.text}</p>
                            </div>
                          ))
                        )}
                      </div>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={chatDrafts[booking.id] || ''}
                          onChange={(e) =>
                            setChatDrafts((prev) => ({
                              ...prev,
                              [booking.id]: e.target.value,
                            }))
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleSendAdminMessage(booking.id);
                            }
                          }}
                          placeholder={`Message ${booking.brandName}...`}
                          className="flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-emerald-500"
                        />
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleSendAdminMessage(booking.id)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                        >
                          <Send size={13} />
                          Send
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Collapsible Active Chart Loading Screen Preview */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <button
          type="button"
          onClick={() => setShowLoaderPreview((v) => !v)}
          className="w-full flex items-center justify-between px-5 py-4 text-left hover:bg-slate-50 transition"
        >
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Active Chart Loading Screen Preview
            </h3>
            <p className="text-xs text-slate-500">
              Currently showing:{' '}
              <strong>{usesDefaultXm ? 'Chart Replay (Default)' : previewConfig.sponsorName}</strong>
            </p>
          </div>
          {showLoaderPreview ? (
            <ChevronUp className="w-4 h-4 text-slate-400" />
          ) : (
            <ChevronDown className="w-4 h-4 text-slate-400" />
          )}
        </button>

        {showLoaderPreview && (
          <div className="border-t border-slate-100 p-5 space-y-4">
            <div className="flex items-center justify-end gap-1">
              <button
                type="button"
                onClick={() => setPreviewTheme('light')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold border ${
                  previewTheme === 'light'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-600 border-slate-200'
                }`}
              >
                <Sun size={12} />
                Light
              </button>
              <button
                type="button"
                onClick={() => setPreviewTheme('dark')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold border ${
                  previewTheme === 'dark'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-600 border-slate-200'
                }`}
              >
                <Moon size={12} />
                Dark
              </button>
            </div>
            <div
              className={`flex min-h-[340px] items-center justify-center rounded-2xl border p-6 ${
                previewTheme === 'light'
                  ? 'border-slate-200 bg-[#f8f9fd]'
                  : 'border-slate-800 bg-[#090c10]'
              }`}
            >
              <ChartSponsorCardPreview
                config={
                  usesDefaultXm
                    ? {
                        ...previewConfig,
                        sponsorName: 'Chart Replay',
                        headlinePrefix: "Today's session is supported by",
                      }
                    : previewConfig
                }
                symbol="XAUUSD"
                timeframe="15m"
                sessionName="London Session"
                theme={previewTheme}
                animateProgress={false}
                usePlatformLogoFallback={usesDefaultXm}
              />
            </div>
          </div>
        )}
      </div>

      <ChartSponsorLoader
        open={fullscreenTestOpen}
        symbol="XAUUSD"
        timeframe="15m"
        sessionName="London Session"
        theme={previewTheme}
        configOverride={
          usesDefaultXm
            ? {
                ...previewConfig,
                sponsorName: 'Chart Replay',
                headlinePrefix: "Today's session is supported by",
              }
            : previewConfig
        }
        onComplete={() => setFullscreenTestOpen(false)}
      />
    </section>
  );
}
