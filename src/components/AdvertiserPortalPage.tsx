import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Calendar as CalendarIcon,
  CheckCircle2,
  MessageSquare,
  Pause,
  Play,
  RefreshCw,
  Save,
  Send,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  AdBookingRecord,
  AdDurationDays,
  computeEndDate,
  fetchAdvertiserBookings,
  formatZar,
  getAdSpotById,
  getSavedLocalBookings,
  sendAdBookingMessage,
  updateAdvertiserBooking,
} from '../services/adPlacements';
import { isSafeLogoUrl } from '../services/sponsorship';
import { applyPageSeo } from '../services/seo';
import { LegalDocumentKey, LegalLinks } from './LegalLinks';
import { SiteHeader, SiteHeaderProps } from './SiteHeader';

interface AdvertiserPortalPageProps {
  onBack: () => void;
  onOpenAdvertise: () => void;
  onOpenLegal?: (page: LegalDocumentKey) => void;
  onOpenSitemap?: () => void;
  siteHeaderProps?: Omit<SiteHeaderProps, 'activePage'>;
}

export const AdvertiserPortalPage: React.FC<AdvertiserPortalPageProps> = ({
  onBack,
  onOpenAdvertise,
  onOpenLegal,
  onOpenSitemap,
  siteHeaderProps,
}) => {
  const [emailInput, setEmailInput] = useState('');
  const [refInput, setRefInput] = useState('');
  const [bookings, setBookings] = useState<AdBookingRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [savedLocal, setSavedLocal] = useState<AdBookingRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Editable creative fields for selected booking
  const [editBrand, setEditBrand] = useState('');
  const [editTagline, setEditTagline] = useState('');
  const [editUrl, setEditUrl] = useState('');
  const [editLogo, setEditLogo] = useState('');
  const [chatText, setChatText] = useState('');

  const logoInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    applyPageSeo({
      title: 'Advertiser Dashboard – Manage Your Ad | Chart Replay',
      description:
        'Manage your Chart Replay ad campaign: pause or resume, renew your schedule, update artwork, and chat directly with our admin team.',
      path: '/advertiser',
      type: 'website',
    });
    const local = getSavedLocalBookings();
    setSavedLocal(local);
    if (local.length > 0) {
      setBookings(local);
      setSelectedId(local[0].id);
      setEmailInput(local[0].contactEmail || '');
      setRefInput(local[0].referenceCode || '');
    }
  }, []);

  const activeBooking = bookings.find((b) => b.id === selectedId) || bookings[0] || null;

  useEffect(() => {
    if (!activeBooking) return;
    setEditBrand(activeBooking.brandName || '');
    setEditTagline(activeBooking.tagline || '');
    setEditUrl(activeBooking.destinationUrl || '');
    setEditLogo(activeBooking.logoDataUrl || '');
  }, [activeBooking?.id]);

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg(null);
    if (!emailInput.trim() || !refInput.trim()) {
      setStatusMsg({
        type: 'error',
        text: 'Please enter both your notification email and booking reference code.',
      });
      return;
    }
    setLoading(true);
    try {
      const found = await fetchAdvertiserBookings(emailInput, refInput);
      setBookings(found);
      if (found.length > 0) {
        setSelectedId(found[0].id);
      } else {
        setStatusMsg({
          type: 'error',
          text: 'No ad campaign matched that email and reference code.',
        });
      }
    } finally {
      setLoading(false);
    }
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!/^image\/(png|jpeg|jpg|webp|gif)$/i.test(file.type)) {
      setStatusMsg({ type: 'error', text: 'Please upload a PNG, JPG, WebP, or GIF image.' });
      return;
    }
    if (file.size > 480 * 1024) {
      setStatusMsg({ type: 'error', text: 'Logo image must be under 480 KB.' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      if (isSafeLogoUrl(res)) {
        setEditLogo(res);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveCreative = async () => {
    if (!activeBooking) return;
    setBusy(true);
    setStatusMsg(null);
    const res = await updateAdvertiserBooking({
      id: activeBooking.id,
      contactEmail: activeBooking.contactEmail,
      referenceCode: activeBooking.referenceCode,
      brandName: editBrand,
      tagline: editTagline,
      destinationUrl: editUrl,
      logoDataUrl: editLogo,
    });
    if (res.ok && res.booking) {
      setBookings((prev) => prev.map((b) => (b.id === activeBooking.id ? res.booking! : b)));
      setStatusMsg({ type: 'success', text: 'Ad artwork and details updated.' });
    } else {
      setStatusMsg({ type: 'error', text: res.error || 'Could not save changes.' });
    }
    setBusy(false);
  };

  const handleTogglePause = async () => {
    if (!activeBooking) return;
    const nextStatus =
      activeBooking.status === 'paused' ? 'live' : 'paused';
    setBusy(true);
    setStatusMsg(null);
    const res = await updateAdvertiserBooking({
      id: activeBooking.id,
      contactEmail: activeBooking.contactEmail,
      referenceCode: activeBooking.referenceCode,
      status: nextStatus,
    });
    if (res.ok && res.booking) {
      setBookings((prev) => prev.map((b) => (b.id === activeBooking.id ? res.booking! : b)));
      setStatusMsg({
        type: 'success',
        text: nextStatus === 'paused' ? 'Your ad has been paused.' : 'Your ad is active again.',
      });
    } else {
      setStatusMsg({ type: 'error', text: res.error || 'Could not update ad status.' });
    }
    setBusy(false);
  };

  const handleRemoveAd = async () => {
    if (!activeBooking) return;
    setBusy(true);
    setStatusMsg(null);
    const res = await updateAdvertiserBooking({
      id: activeBooking.id,
      contactEmail: activeBooking.contactEmail,
      referenceCode: activeBooking.referenceCode,
      status: 'rejected',
    });
    if (res.ok && res.booking) {
      setBookings((prev) => prev.map((b) => (b.id === activeBooking.id ? res.booking! : b)));
      setStatusMsg({
        type: 'success',
        text: 'Your ad has been removed from live placements.',
      });
    } else {
      setStatusMsg({ type: 'error', text: res.error || 'Could not remove ad.' });
    }
    setBusy(false);
  };

  const handleRenew = async (extraDays: AdDurationDays) => {
    if (!activeBooking) return;
    const spot = getAdSpotById(activeBooking.spotId);
    const nextDuration = (activeBooking.durationDays || 0) + extraDays;
    const nextEnd = computeEndDate(activeBooking.goLiveDate, nextDuration as AdDurationDays);
    const nextAmount = (activeBooking.amountZar || 0) + spot.pricingZar[extraDays];
    setBusy(true);
    setStatusMsg(null);
    const res = await updateAdvertiserBooking({
      id: activeBooking.id,
      contactEmail: activeBooking.contactEmail,
      referenceCode: activeBooking.referenceCode,
      durationDays: nextDuration,
      endDate: nextEnd,
      amountZar: nextAmount,
    });
    if (res.ok && res.booking) {
      setBookings((prev) => prev.map((b) => (b.id === activeBooking.id ? res.booking! : b)));
      setStatusMsg({
        type: 'success',
        text: `Extended run by ${extraDays} days (new end date: ${nextEnd}).`,
      });
    } else {
      setStatusMsg({ type: 'error', text: res.error || 'Could not renew campaign.' });
    }
    setBusy(false);
  };

  const handleSendChat = async () => {
    if (!activeBooking || !chatText.trim()) return;
    setBusy(true);
    const res = await sendAdBookingMessage({
      id: activeBooking.id,
      text: chatText.trim(),
      contactEmail: activeBooking.contactEmail,
      referenceCode: activeBooking.referenceCode,
    });
    if (res.ok && res.booking) {
      setBookings((prev) => prev.map((b) => (b.id === activeBooking.id ? res.booking! : b)));
      setChatText('');
    } else {
      setStatusMsg({ type: 'error', text: res.error || 'Could not send message.' });
    }
    setBusy(false);
  };

  return (
    <div className="min-h-[100dvh] bg-[#06080d] text-slate-200 flex flex-col">
      {siteHeaderProps && <SiteHeader activePage="partners" {...siteHeaderProps} />}

      <main className="flex-1 max-w-5xl w-full mx-auto px-5 sm:px-8 pt-10 pb-16 space-y-7">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-2 text-xs font-semibold text-slate-400 hover:text-white mb-3 transition"
            >
              <ArrowLeft className="w-4 h-4" />
              Back
            </button>
            <h1 className="text-2xl sm:text-4xl font-semibold tracking-tight text-white">
              Advertiser Dashboard
            </h1>
            <p className="mt-1.5 text-sm text-slate-400">
              Pause or resume your ad, renew your schedule, update artwork, and chat directly with our admin team.
            </p>
          </div>

          <button
            type="button"
            onClick={onOpenAdvertise}
            className="rounded-xl bg-gradient-to-r from-emerald-400 to-cyan-400 px-5 py-3 text-xs sm:text-sm font-bold text-slate-950 hover:brightness-110 transition"
          >
            + Reserve New Placement
          </button>
        </div>

        {/* Lookup Bar */}
        <form
          onSubmit={handleLookup}
          className="rounded-2xl border border-white/10 bg-white/[0.02] p-4 sm:p-5 grid sm:grid-cols-[1fr_1fr_auto] gap-3 items-end"
        >
          <div>
            <label className="block text-[11px] font-medium text-slate-400 mb-1">
              Notification Email
            </label>
            <input
              type="email"
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              placeholder="marketing@yourbrand.co.za"
              className="w-full rounded-xl border border-white/10 bg-black/30 px-3.5 py-2.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-400/60"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-400 mb-1">
              Booking Reference
            </label>
            <input
              type="text"
              value={refInput}
              onChange={(e) => setRefInput(e.target.value)}
              placeholder="CR-AD-123456"
              className="w-full rounded-xl border border-white/10 bg-black/30 px-3.5 py-2.5 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-400/60"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-5 py-2.5 text-xs font-bold text-emerald-200 hover:bg-emerald-500/25 transition"
          >
            {loading ? 'Loading…' : 'Load My Ad'}
          </button>
        </form>

        {savedLocal.length > 1 && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-slate-400">Your browser reservations:</span>
            {savedLocal.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => {
                  setBookings(savedLocal);
                  setSelectedId(b.id);
                  setEmailInput(b.contactEmail);
                  setRefInput(b.referenceCode);
                }}
                className={`rounded-lg border px-2.5 py-1 font-mono text-[11px] transition ${
                  activeBooking?.id === b.id
                    ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
                    : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/10'
                }`}
              >
                {b.brandName} ({b.referenceCode})
              </button>
            ))}
          </div>
        )}

        {statusMsg && (
          <div
            className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-xs ${
              statusMsg.type === 'success'
                ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200'
                : 'border-rose-400/30 bg-rose-500/10 text-rose-200'
            }`}
          >
            {statusMsg.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{statusMsg.text}</span>
          </div>
        )}

        {!activeBooking ? (
          <div className="rounded-3xl border border-dashed border-white/10 p-10 text-center space-y-3">
            <p className="text-sm text-slate-300">
              Enter your notification email and booking reference above to manage your ad.
            </p>
            <p className="text-xs text-slate-500">
              Haven&apos;t reserved a placement yet? Click &ldquo;Reserve New Placement&rdquo; to get started.
            </p>
          </div>
        ) : (
          <div className="grid lg:grid-cols-[1.1fr_0.9fr] gap-6 items-start">
            {/* LEFT: Status, Controls, Artwork Editor */}
            <div className="space-y-5">
              {/* Status & Quick Controls */}
              <div className="rounded-3xl border border-white/10 bg-white/[0.02] p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-lg font-semibold text-white">
                        {activeBooking.brandName}
                      </h2>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider border ${
                          activeBooking.status === 'live'
                            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30'
                            : activeBooking.status === 'approved'
                            ? 'bg-cyan-500/20 text-cyan-300 border-cyan-400/30'
                            : activeBooking.status === 'rejected'
                            ? 'bg-rose-500/20 text-rose-300 border-rose-400/30'
                            : activeBooking.status === 'paused'
                            ? 'bg-slate-500/20 text-slate-300 border-white/15'
                            : 'bg-amber-500/20 text-amber-300 border-amber-400/30'
                        }`}
                      >
                        {activeBooking.status.replace('_', ' ')}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 mt-1">
                      {getAdSpotById(activeBooking.spotId).name} ·{' '}
                      <span className="font-mono text-emerald-300">
                        {activeBooking.goLiveDate} → {activeBooking.endDate}
                      </span>{' '}
                      · {formatZar(activeBooking.amountZar)}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="rounded-xl border border-white/10 bg-black/30 px-3 py-1.5 text-[11px] font-mono flex items-center gap-3">
                      <span className="text-cyan-300">
                        Views: <strong>{Number(activeBooking.views) || 0}</strong>
                      </span>
                      <span className="text-emerald-300">
                        Clicks: <strong>{Number(activeBooking.clicks) || 0}</strong>
                      </span>
                      <span className="text-slate-400">
                        CTR:{' '}
                        <strong>
                          {(Number(activeBooking.views) || 0) > 0
                            ? `${(((Number(activeBooking.clicks) || 0) / Number(activeBooking.views)) * 100).toFixed(1)}%`
                            : '0.0%'}
                        </strong>
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busy || activeBooking.status === 'rejected'}
                      onClick={() => void handleTogglePause()}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold text-white hover:bg-white/10 disabled:opacity-50"
                    >
                      {activeBooking.status === 'paused' ? (
                        <>
                          <Play className="w-3.5 h-3.5 text-emerald-400" />
                          Resume Ad
                        </>
                      ) : (
                        <>
                          <Pause className="w-3.5 h-3.5 text-amber-300" />
                          Pause Ad
                        </>
                      )}
                    </button>
                    {activeBooking.status !== 'rejected' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleRemoveAd()}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-rose-400/30 bg-rose-500/10 px-3.5 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/20 disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Remove Ad
                      </button>
                    )}
                  </div>
                </div>

                {/* Renew Schedule */}
                <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-slate-400 inline-flex items-center gap-1.5">
                    <CalendarIcon className="w-3.5 h-3.5 text-emerald-400" />
                    Renew / Extend Run:
                  </span>
                  <div className="flex items-center gap-2">
                    {([7, 14, 30] as AdDurationDays[]).map((d) => (
                      <button
                        key={d}
                        type="button"
                        disabled={busy}
                        onClick={() => void handleRenew(d)}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/25 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/20 disabled:opacity-50"
                      >
                        <RefreshCw className="w-3 h-3" />+{d} Days
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Update Artwork & Copy */}
              <div className="rounded-3xl border border-white/10 bg-white/[0.02] p-5 sm:p-6 space-y-4">
                <h3 className="text-sm font-semibold text-white">Update Artwork &amp; Copy</h3>

                <div className="flex items-center gap-4">
                  <div className="h-14 w-24 rounded-xl border border-white/10 bg-black/30 flex items-center justify-center overflow-hidden shrink-0">
                    {editLogo ? (
                      <img src={editLogo} alt={editBrand} className="h-10 max-w-[84px] object-contain" />
                    ) : (
                      <span className="text-xs text-slate-500">No logo</span>
                    )}
                  </div>
                  <div>
                    <input
                      ref={logoInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      onChange={handleLogoUpload}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => logoInputRef.current?.click()}
                      className="inline-flex items-center gap-2 rounded-xl border border-dashed border-emerald-400/40 bg-emerald-500/10 px-3.5 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/15"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Change Artwork
                    </button>
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Brand Name</label>
                    <input
                      type="text"
                      value={editBrand}
                      onChange={(e) => setEditBrand(e.target.value)}
                      className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-400/60"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Destination URL</label>
                    <input
                      type="text"
                      value={editUrl}
                      onChange={(e) => setEditUrl(e.target.value)}
                      className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-400/60"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Short Message</label>
                  <input
                    type="text"
                    maxLength={100}
                    value={editTagline}
                    onChange={(e) => setEditTagline(e.target.value)}
                    className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-400/60"
                  />
                </div>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSaveCreative()}
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-400 to-cyan-400 px-5 py-2.5 text-xs font-bold text-slate-950 hover:brightness-110 disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  Save Artwork Changes
                </button>
              </div>
            </div>

            {/* RIGHT: Direct Support Chat with Admin */}
            <div className="rounded-3xl border border-white/10 bg-[#0b1018] p-5 sm:p-6 flex flex-col h-[460px]">
              <div className="flex items-center gap-2 pb-3 border-b border-white/10">
                <MessageSquare className="w-4 h-4 text-emerald-400" />
                <div>
                  <h3 className="text-sm font-semibold text-white">Direct Admin Support Chat</h3>
                  <p className="text-[11px] text-slate-400">
                    Message the Chart Replay administrator directly about your ad.
                  </p>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto py-4 space-y-2.5">
                {(activeBooking.messages || []).length === 0 ? (
                  <p className="text-xs text-slate-500 text-center mt-10">
                    No messages yet. Ask a question about your schedule, artwork, or approval.
                  </p>
                ) : (
                  (activeBooking.messages || []).map((m) => (
                    <div
                      key={m.id}
                      className={`rounded-xl px-3.5 py-2.5 text-xs max-w-[85%] ${
                        m.sender === 'advertiser'
                          ? 'ml-auto bg-emerald-500/15 border border-emerald-400/25 text-emerald-100'
                          : 'bg-white/5 border border-white/10 text-slate-200'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3 text-[10px] opacity-65 mb-0.5">
                        <span className="font-semibold uppercase">
                          {m.sender === 'admin' ? 'Chart Replay Admin' : activeBooking.brandName}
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

              <div className="pt-3 border-t border-white/10 flex gap-2">
                <input
                  type="text"
                  value={chatText}
                  onChange={(e) => setChatText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleSendChat();
                    }
                  }}
                  placeholder="Type a message to admin..."
                  className="flex-1 rounded-xl border border-white/10 bg-black/30 px-3.5 py-2.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-400/60"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSendChat()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-bold text-slate-950 hover:brightness-110 disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  Send
                </button>
              </div>
            </div>
          </div>
        )}
      </main>

      <footer className="border-t border-white/[0.06] py-6 px-4 sm:px-6 text-xs text-slate-500">
        <div className="max-w-5xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3">
          <span>© Chart Replay · Proudly made in South Africa</span>
          <LegalLinks onOpen={onOpenLegal} onOpenSitemap={onOpenSitemap} />
        </div>
      </footer>
    </div>
  );
};
