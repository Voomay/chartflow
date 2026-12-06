import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Calendar as CalendarIcon,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileCheck2,
  Image as ImageIcon,
  Lock,
  Moon,
  Sun,
  Upload,
} from 'lucide-react';
import {
  AD_SPOTS,
  AdBookingRecord,
  AdDurationDays,
  AdSpotId,
  calculateSpotPriceZar,
  calculateTotalPriceZar,
  computeEndDate,
  fetchAdBookings,
  findDateLockConflict,
  formatZar,
  generateBookingReference,
  getAdSpotById,
  getLockedDatesForSpots,
  isValidHttpUrl,
  submitAdBooking,
} from '../services/adPlacements';
import {
  DEFAULT_SPONSORSHIP_CONFIG,
  isSafeLogoUrl,
  normalizeSponsorshipConfig,
} from '../services/sponsorship';
import { applyPageSeo } from '../services/seo';
import { ThemeMode } from '../types/trading';
import { ChartReplayLogo, ChartReplayMark } from './ChartReplayLogo';
import { ChartSponsorCardPreview } from './ChartSponsorLoader';
import { LegalDocumentKey, LegalLinks } from './LegalLinks';
import { SiteHeader, SiteHeaderProps } from './SiteHeader';
import { SubtleAdSpot } from './SubtleAdSpot';

interface AdvertisePageProps {
  initialSpotId?: AdSpotId;
  onBack: () => void;
  onOpenAdvertiserPortal?: () => void;
  onOpenLegal?: (page: LegalDocumentKey) => void;
  onOpenSitemap?: () => void;
  siteHeaderProps?: Omit<SiteHeaderProps, 'activePage'>;
  embedded?: boolean;
  isLight?: boolean;
}

const ACCENT_SWATCHES = [
  { label: 'Emerald', value: '#10b981' },
  { label: 'Cyan', value: '#06b6d4' },
  { label: 'Royal Blue', value: '#2962ff' },
  { label: 'Amber', value: '#f59e0b' },
  { label: 'Crimson', value: '#e11d24' },
  { label: 'Slate', value: '#94a3b8' },
];

const DURATIONS: AdDurationDays[] = [4, 7, 14, 30];

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function addDaysIso(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export const AdvertisePage: React.FC<AdvertisePageProps> = ({
  initialSpotId = 'chart_loader',
  onBack,
  onOpenAdvertiserPortal,
  onOpenLegal,
  onOpenSitemap,
  siteHeaderProps,
  embedded = false,
  isLight = false,
}) => {
  const todayIso = useMemo(() => toIsoDate(new Date()), []);
  const defaultGoLive = useMemo(() => addDaysIso(todayIso, 2), [todayIso]);

  const [spotId, setSpotId] = useState<AdSpotId>(initialSpotId);
  const [selectedSpotIds, setSelectedSpotIds] = useState<AdSpotId[]>([initialSpotId]);
  const [durationDays, setDurationDays] = useState<AdDurationDays>(4);
  const [goLiveDate, setGoLiveDate] = useState<string>(defaultGoLive);
  const [calendarMonth, setCalendarMonth] = useState<Date>(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });

  const [brandName, setBrandName] = useState('');
  const [tagline, setTagline] = useState('');
  const [sponsorHeadline, setSponsorHeadline] = useState("Today's session is sponsored by");
  const [destinationUrl, setDestinationUrl] = useState('');
  const [accentColor, setAccentColor] = useState('#10b981');
  const [logoDataUrl, setLogoDataUrl] = useState('');
  const [logoFileName, setLogoFileName] = useState('');
  const [logoBySpot, setLogoBySpot] = useState<Partial<Record<AdSpotId, string>>>({});
  const [logoFileNameBySpot, setLogoFileNameBySpot] = useState<Partial<Record<AdSpotId, string>>>({});

  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [proofName, setProofName] = useState('');
  const [proofDataUrl, setProofDataUrl] = useState('');
  const [proofSize, setProofSize] = useState(0);
  const [referenceCode, setReferenceCode] = useState(() => generateBookingReference());

  const [previewTheme, setPreviewTheme] = useState<ThemeMode>(isLight ? 'light' : 'dark');
  const [activeStep, setActiveStep] = useState<1 | 2 | 3 | 4>(1);
  const [existingBookings, setExistingBookings] = useState<AdBookingRecord[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmedBooking, setConfirmedBooking] = useState<AdBookingRecord | null>(null);

  const logoInputRef = useRef<HTMLInputElement>(null);
  const popInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setSpotId(initialSpotId);
    setSelectedSpotIds([initialSpotId]);
  }, [initialSpotId]);

  useEffect(() => {
    if (!embedded) {
      applyPageSeo({
        title: 'Advertise on Chart Replay – Subtle Trader Placements | Chart Replay',
        description:
          'Reserve subtle, non-intrusive ad placements across Chart Replay, preview your creative live, and schedule your go-live date.',
        path: '/advertise',
        type: 'website',
      });
    }
    void fetchAdBookings().then(setExistingBookings);
  }, [embedded]);

  const selectedSpot = getAdSpotById(spotId);
  const amountZar = calculateTotalPriceZar(selectedSpotIds, durationDays);
  const endDate = computeEndDate(goLiveDate, durationDays);

  const lockedDatesForSelection = useMemo(
    () => getLockedDatesForSpots(selectedSpotIds, existingBookings),
    [selectedSpotIds, existingBookings]
  );

  const dateConflict = useMemo(
    () => findDateLockConflict(selectedSpotIds, goLiveDate, endDate, existingBookings),
    [selectedSpotIds, goLiveDate, endDate, existingBookings]
  );

  const toggleSpotSelection = (id: AdSpotId) => {
    setSpotId(id);
    setSelectedSpotIds((prev) => {
      if (prev.includes(id)) {
        return prev.length > 1 ? prev.filter((s) => s !== id) : prev;
      }
      return [...prev, id];
    });
  };

  const allSelected = selectedSpotIds.length === AD_SPOTS.length;
  const toggleSelectAllSpots = () => {
    if (allSelected) {
      setSelectedSpotIds([spotId]);
    } else {
      setSelectedSpotIds(AD_SPOTS.map((s) => s.id));
    }
  };

  const handlePopUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!/^(image\/(png|jpeg|jpg|webp)|application\/pdf)$/i.test(file.type)) {
      setErrorMsg('Proof of payment must be a PDF, PNG, JPG, or WebP file.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setErrorMsg('Proof of payment file must be under 2 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      setProofName(file.name);
      setProofDataUrl(res);
      setProofSize(file.size);
      setErrorMsg(null);
    };
    reader.readAsDataURL(file);
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!/^image\/(png|jpeg|jpg|webp|gif)$/i.test(file.type)) {
      setErrorMsg('Please upload a PNG, JPG, WebP, or GIF image for your logo.');
      return;
    }
    if (file.size > 480 * 1024) {
      setErrorMsg('Logo image must be under 480 KB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      if (!isSafeLogoUrl(res)) {
        setErrorMsg('Could not load logo image safely.');
        return;
      }
      setLogoDataUrl((prev) => prev || res);
      setLogoFileName((prev) => prev || file.name);
      setLogoBySpot((prev) => ({ ...prev, [spotId]: res }));
      setLogoFileNameBySpot((prev) => ({ ...prev, [spotId]: file.name }));
      setErrorMsg(null);
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!brandName.trim()) {
      setErrorMsg('Please enter your brand or company name.');
      return;
    }
    if (destinationUrl.trim() && !isValidHttpUrl(destinationUrl)) {
      setErrorMsg('Please enter a valid website URL (e.g. https://yourbrand.co.za).');
      return;
    }
    if (!contactEmail.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail.trim())) {
      setErrorMsg(
        'Please enter a valid notification email so we can contact you when your ad is approved and scheduled.'
      );
      return;
    }
    if (dateConflict) {
      setErrorMsg(
        `${dateConflict.spotName} is already locked from ${dateConflict.conflictStart} to ${dateConflict.conflictEnd}. Please choose another date or deselect that placement.`
      );
      return;
    }
    if (!proofName || !proofDataUrl) {
      setErrorMsg('Please upload your proof of payment (PDF, PNG, JPG, or WebP) before submitting.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await submitAdBooking({
        spotId: selectedSpotIds[0] || spotId,
        spotIds: selectedSpotIds,
        durationDays,
        goLiveDate,
        brandName: brandName.trim(),
        tagline: tagline.trim() || 'Supporting South African traders',
        headlinePrefix: sponsorHeadline.trim(),
        badgeText: 'Ad',
        destinationUrl: destinationUrl.trim(),
        accentColor,
        logoDataUrl: logoDataUrl || logoBySpot[selectedSpotIds[0]] || '',
        logoBySpot,
        contactName: contactName.trim() || brandName.trim(),
        contactEmail: contactEmail.trim(),
        proofOfPaymentName: proofName,
        proofOfPaymentDataUrl: proofDataUrl,
        proofOfPaymentSize: proofSize,
        referenceCode,
        amountZar,
      });
      if (!res.ok) {
        setErrorMsg(res.error || 'Could not submit reservation.');
        return;
      }
      setConfirmedBooking(res.booking);
      setExistingBookings((prev) => [res.booking, ...prev]);
    } catch {
      setErrorMsg('Could not submit your reservation right now. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  // Calendar grid
  const monthStart = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth(), 1);
  const startWeekday = monthStart.getDay();
  const daysInMonth = new Date(
    calendarMonth.getFullYear(),
    calendarMonth.getMonth() + 1,
    0
  ).getDate();
  const calendarCells: Array<{ iso: string; day: number } | null> = [];
  for (let i = 0; i < startWeekday; i++) calendarCells.push(null);
  for (let d = 1; d <= daysInMonth; d++) {
    const cellDate = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth(), d);
    calendarCells.push({ iso: toIsoDate(cellDate), day: d });
  }

  const activeLogoForSpot = logoBySpot[spotId] || logoDataUrl;
  const activeLogoNameForSpot = logoFileNameBySpot[spotId] || logoFileName;

  const previewSponsorConfig = normalizeSponsorshipConfig({
    ...DEFAULT_SPONSORSHIP_CONFIG,
    enabled: true,
    sponsorName: brandName.trim() || 'Chart Replay',
    badgeText: 'Ad',
    headlinePrefix: sponsorHeadline.trim(),
    subtext: tagline.trim() || 'Practice Forex & XAUUSD bar replay for',
    accentColor,
    logoLightUrl: activeLogoForSpot || DEFAULT_SPONSORSHIP_CONFIG.logoLightUrl,
    logoDarkUrl: activeLogoForSpot || DEFAULT_SPONSORSHIP_CONFIG.logoDarkUrl,
  });

  const lightEmbedded = embedded && isLight;

  const content = (
    <div
      className={
        lightEmbedded
          ? 'text-slate-900'
          : 'text-slate-200 bg-[radial-gradient(ellipse_at_20%_0%,rgba(16,185,129,0.14),transparent_55%),radial-gradient(ellipse_at_88%_15%,rgba(6,182,212,0.11),transparent_48%)]'
      }
    >
      <div
        className={
          embedded
            ? 'w-full px-2 sm:px-3 py-3 sm:py-4'
            : 'max-w-7xl mx-auto px-3 sm:px-5 pt-6 pb-12 sm:pt-10 sm:pb-16'
        }
      >
        {/* Top Hero */}
        <div className="mb-8 sm:mb-10">
          <button
            type="button"
            onClick={onBack}
            className={`inline-flex items-center gap-2 text-xs font-semibold mb-5 transition ${
              lightEmbedded
                ? 'text-slate-600 hover:text-slate-900'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <ArrowLeft className="w-4 h-4" />
            Back
          </button>

          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div>
              <p
                className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-[10px] uppercase tracking-[0.18em] ${
                  lightEmbedded
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-700 font-bold'
                    : 'border-emerald-300/20 bg-emerald-400/5 text-emerald-300'
                }`}
              >
                Advertise on Chart Replay
              </p>
              <h1 className="mt-4 text-3xl sm:text-5xl font-semibold leading-[1.08] tracking-[-0.04em]">
                Subtle placements.
                <br />
                <span
                  className={
                    lightEmbedded
                      ? 'bg-gradient-to-r from-emerald-600 to-cyan-600 bg-clip-text text-transparent'
                      : 'bg-gradient-to-r from-emerald-300 to-cyan-300 bg-clip-text text-transparent'
                  }
                >
                  Built for focused traders.
                </span>
              </h1>
              <p
                className={`mt-4 max-w-2xl text-sm sm:text-base leading-7 ${
                  lightEmbedded ? 'text-slate-600' : 'text-slate-400'
                }`}
              >
                Choose a clean placement, upload your logo, preview how it looks in real time, and
                reserve your preferred go-live date. No pop-ups, no clutter, and zero distraction
                for students.
              </p>
            </div>
            {onOpenAdvertiserPortal && (
              <button
                type="button"
                onClick={onOpenAdvertiserPortal}
                className={`shrink-0 rounded-xl border px-4 py-2.5 text-xs font-semibold transition ${
                  lightEmbedded
                    ? 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                    : 'border-white/15 bg-white/[0.04] text-slate-200 hover:bg-white/[0.08]'
                }`}
              >
                Already running an ad? Open Advertiser Dashboard →
              </button>
            )}
          </div>
        </div>

        {confirmedBooking ? (
          <div
            className={`mx-auto max-w-2xl rounded-3xl border p-7 sm:p-10 text-center space-y-6 ${
              lightEmbedded
                ? 'border-emerald-300 bg-emerald-50/70'
                : 'border-emerald-400/30 bg-emerald-500/[0.06]'
            }`}
          >
            <div className="mx-auto h-14 w-14 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-400">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-emerald-400">
                Reservation Received
              </p>
              <h2 className="mt-2 text-2xl sm:text-3xl font-semibold">
                Thank you, {confirmedBooking.contactName || confirmedBooking.brandName}
              </h2>
              <p
                className={`mt-3 text-sm leading-relaxed ${
                  lightEmbedded ? 'text-slate-600' : 'text-slate-300'
                }`}
              >
                Your ad creative and requested go-live date have been saved to our database. We have
                emailed your Advertiser Dashboard login details (email and reference code) to{' '}
                <strong className={lightEmbedded ? 'text-slate-900' : 'text-white'}>
                  {confirmedBooking.contactEmail}
                </strong>{' '}
                so you can view, modify, pause, delete, or chat about your ads anytime.
              </p>
            </div>

            <div
              className={`grid sm:grid-cols-2 gap-4 text-left rounded-2xl border p-5 text-xs ${
                lightEmbedded
                  ? 'border-slate-200 bg-white'
                  : 'border-white/10 bg-black/30'
              }`}
            >
              <div>
                <span className="opacity-60 block">Login Email</span>
                <strong className="font-mono text-sm break-all">{confirmedBooking.contactEmail}</strong>
              </div>
              <div>
                <span className="opacity-60 block">Access / Reference Code</span>
                <strong className="font-mono text-sm text-emerald-400">{confirmedBooking.referenceCode}</strong>
              </div>
              <div>
                <span className="opacity-60 block">Placement</span>
                <strong className="text-sm">{getAdSpotById(confirmedBooking.spotId).name}</strong>
              </div>
              <div>
                <span className="opacity-60 block">Requested Schedule</span>
                <strong className="text-sm text-emerald-400 font-mono">
                  {confirmedBooking.goLiveDate} → {confirmedBooking.endDate}
                </strong>
              </div>
              <div>
                <span className="opacity-60 block">Estimated Rate</span>
                <strong className="text-sm">
                  {formatZar(confirmedBooking.amountZar)} ({confirmedBooking.durationDays} days)
                </strong>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setConfirmedBooking(null);
                  setReferenceCode(generateBookingReference());
                }}
                className={`rounded-xl border px-5 py-3 text-sm font-semibold transition ${
                  lightEmbedded
                    ? 'border-slate-300 bg-white hover:bg-slate-50'
                    : 'border-white/15 bg-white/5 hover:bg-white/10'
                }`}
              >
                Create Another Reservation
              </button>
              <button
                type="button"
                onClick={onBack}
                className="rounded-xl bg-gradient-to-r from-emerald-400 to-cyan-400 px-6 py-3 text-sm font-bold text-slate-950 hover:brightness-110 transition"
              >
                Return to Platform
              </button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={handleSubmit}
            className="grid lg:grid-cols-2 gap-5 items-start"
          >
            {/* LEFT COLUMN: Multi-Step Wizard */}
            <div className="space-y-4 min-w-0">
              {/* Stepper Bar */}
              <div
                className={`grid grid-cols-4 gap-1.5 rounded-2xl border p-1.5 ${
                  lightEmbedded
                    ? 'border-slate-200 bg-slate-50'
                    : 'border-white/10 bg-white/[0.02]'
                }`}
              >
                {[
                  { step: 1 as const, label: 'Placement' },
                  { step: 2 as const, label: 'Creative' },
                  { step: 3 as const, label: 'Schedule' },
                  { step: 4 as const, label: 'Reserve' },
                ].map((item) => {
                  const isCurrent = activeStep === item.step;
                  const isDone = activeStep > item.step;
                  return (
                    <button
                      key={item.step}
                      type="button"
                      onClick={() => setActiveStep(item.step)}
                      className={`flex items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-[11px] font-semibold transition ${
                        isCurrent
                          ? 'bg-gradient-to-r from-emerald-400 to-cyan-400 text-slate-950 font-bold shadow-sm'
                          : isDone
                          ? lightEmbedded
                            ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                            : 'bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                          : lightEmbedded
                          ? 'text-slate-600 hover:bg-slate-200/60'
                          : 'text-slate-400 hover:bg-white/[0.06]'
                      }`}
                    >
                      <span className="font-mono">{item.step}.</span>
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>

              {errorMsg && (
                <div className="flex items-center gap-2.5 rounded-xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {/* 1. Spot Selection */}
              {activeStep === 1 && (
              <section
                className={`rounded-3xl border p-4 sm:p-5 space-y-4 ${
                  lightEmbedded
                    ? 'border-slate-200 bg-white'
                    : 'border-white/10 bg-white/[0.02]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold">1. Select Placements</h2>
                    <p className="text-[11px] opacity-60">
                      Pick one, several, or all placements · R1,650 / 4 days (Chart Loader R2,650 / 4 days)
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={toggleSelectAllSpots}
                    className={`rounded-xl border px-3 py-1.5 text-[11px] font-semibold transition ${
                      allSelected
                        ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300'
                        : lightEmbedded
                        ? 'border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100'
                        : 'border-white/15 bg-white/[0.04] text-slate-200 hover:bg-white/[0.08]'
                    }`}
                  >
                    {allSelected ? 'All Selected ✓' : 'Select All Placements'}
                  </button>
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  {AD_SPOTS.map((spot) => {
                    const isSelected = selectedSpotIds.includes(spot.id);
                    const isPreviewing = spot.id === spotId;
                    return (
                      <button
                        key={spot.id}
                        type="button"
                        onClick={() => toggleSpotSelection(spot.id)}
                        className={`text-left rounded-2xl border p-4 transition ${
                          isSelected
                            ? lightEmbedded
                              ? 'border-emerald-500 bg-emerald-50/70 ring-1 ring-emerald-500/30'
                              : 'border-emerald-400/60 bg-emerald-500/10 ring-1 ring-emerald-400/25'
                            : lightEmbedded
                            ? 'border-slate-200 bg-slate-50/60 hover:bg-slate-100/70'
                            : 'border-white/10 bg-white/[0.02] hover:bg-white/[0.04]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-2 text-xs font-bold">
                            <span
                              className={`h-4 w-4 rounded flex items-center justify-center border ${
                                isSelected
                                  ? 'bg-emerald-500 border-emerald-400 text-slate-950'
                                  : 'border-white/25'
                              }`}
                            >
                              {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                            </span>
                            {spot.name}
                          </span>
                          <span className="text-xs font-mono font-bold text-emerald-400">
                            {formatZar(calculateSpotPriceZar(spot.id, durationDays))}
                          </span>
                        </div>
                        <p className="mt-1.5 text-[11px] opacity-70 leading-relaxed">
                          {spot.locationLabel}
                        </p>
                        <div className="mt-2 flex items-center justify-between text-[10px]">
                          <span className="text-cyan-400 font-medium">
                            {spot.recommendedArtwork.dimensions}
                          </span>
                          {isPreviewing && (
                            <span className="text-emerald-400 font-semibold">Previewing</span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center justify-between gap-3 pt-2">
                  <span className="text-xs opacity-75">
                    {selectedSpotIds.length} placement{selectedSpotIds.length > 1 ? 's' : ''} ·{' '}
                    <strong className="text-emerald-400 font-mono">{formatZar(amountZar)}</strong> ({durationDays}d)
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveStep(2)}
                    className="rounded-xl bg-gradient-to-r from-emerald-400 to-cyan-400 px-5 py-2.5 text-xs font-bold text-slate-950 shadow-sm hover:brightness-110 transition"
                  >
                    Next: Brand &amp; Logo →
                  </button>
                </div>
              </section>
              )}

              {/* 2. Artwork & Creative */}
              {activeStep === 2 && (
              <section
                className={`rounded-3xl border p-4 sm:p-5 space-y-4 ${
                  lightEmbedded
                    ? 'border-slate-200 bg-white'
                    : 'border-white/10 bg-white/[0.02]'
                }`}
              >
                <h2 className="text-sm font-semibold">2. Brand Details &amp; Logo Artwork</h2>

                {/* Recommended Artwork Box */}
                <div
                  className={`rounded-2xl border p-4 text-xs space-y-1.5 ${
                    lightEmbedded
                      ? 'border-cyan-200 bg-cyan-50/60 text-slate-700'
                      : 'border-cyan-400/20 bg-cyan-500/[0.05] text-slate-300'
                  }`}
                >
                  <div className="flex items-center gap-2 font-semibold text-cyan-400">
                    <ImageIcon className="w-4 h-4" />
                    <span>Recommended Artwork for {selectedSpot.name}</span>
                  </div>
                  <p>
                    <strong>Size:</strong> {selectedSpot.recommendedArtwork.dimensions} (
                    {selectedSpot.recommendedArtwork.aspectRatio}) ·{' '}
                    <strong>Formats:</strong> {selectedSpot.recommendedArtwork.formats} (max{' '}
                    {selectedSpot.recommendedArtwork.maxFileSize})
                  </p>
                  <p className="opacity-75 text-[11px]">{selectedSpot.recommendedArtwork.tip}</p>
                </div>

                <div className="grid sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-medium opacity-80 mb-1.5">
                      Brand / Company Name *
                    </label>
                    <input
                      type="text"
                      maxLength={60}
                      value={brandName}
                      onChange={(e) => setBrandName(e.target.value)}
                      placeholder="e.g. Cape Prop Capital"
                      className={`w-full rounded-xl border px-3.5 py-2.5 text-xs focus:outline-none focus:border-emerald-400/60 ${
                        lightEmbedded
                          ? 'border-slate-300 bg-white text-slate-900'
                          : 'border-white/10 bg-black/30 text-white placeholder:text-slate-500'
                      }`}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium opacity-80 mb-1.5">
                      Destination Website URL
                    </label>
                    <input
                      type="text"
                      value={destinationUrl}
                      onChange={(e) => setDestinationUrl(e.target.value)}
                      placeholder="https://yourbrand.co.za"
                      className={`w-full rounded-xl border px-3.5 py-2.5 text-xs focus:outline-none focus:border-emerald-400/60 ${
                        lightEmbedded
                          ? 'border-slate-300 bg-white text-slate-900'
                          : 'border-white/10 bg-black/30 text-white placeholder:text-slate-500'
                      }`}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium opacity-80 mb-1.5">
                    Short Message (kept concise so traders stay focused)
                  </label>
                  <input
                    type="text"
                    maxLength={100}
                    value={tagline}
                    onChange={(e) => setTagline(e.target.value)}
                    placeholder="e.g. Transparent ZAR accounts built for disciplined Gold & FX traders"
                    className={`w-full rounded-xl border px-3.5 py-2.5 text-xs focus:outline-none focus:border-emerald-400/60 ${
                      lightEmbedded
                        ? 'border-slate-300 bg-white text-slate-900'
                        : 'border-white/10 bg-black/30 text-white placeholder:text-slate-500'
                    }`}
                  />
                </div>

                {(selectedSpotIds.includes('chart_loader') || spotId === 'chart_loader') && (() => {
                  const words = sponsorHeadline.trim().split(/\s+/).filter(Boolean);
                  const wordCount = words.length;
                  return (
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <label className="block text-xs font-medium opacity-80">
                          Loading Screen Intro Line (Optional · up to 15 words)
                        </label>
                        <div className="flex items-center gap-2 text-[10px]">
                          <span className="opacity-65 font-mono">{wordCount} / 15 words</span>
                          {sponsorHeadline.trim() ? (
                            <button
                              type="button"
                              onClick={() => setSponsorHeadline('')}
                              className="text-cyan-400 hover:underline font-semibold"
                            >
                              Clear
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                setSponsorHeadline("Today's session is sponsored by")
                              }
                              className="text-emerald-400 hover:underline font-semibold"
                            >
                              Use default
                            </button>
                          )}
                        </div>
                      </div>
                      <input
                        type="text"
                        value={sponsorHeadline}
                        onChange={(e) => {
                          const raw = e.target.value;
                          const nextWords = raw.trim().split(/\s+/).filter(Boolean);
                          if (nextWords.length <= 15) {
                            setSponsorHeadline(raw);
                          } else {
                            setSponsorHeadline(nextWords.slice(0, 15).join(' '));
                          }
                        }}
                        placeholder="Leave blank to hide, or write up to 15 words"
                        className={`w-full rounded-xl border px-3.5 py-2.5 text-xs focus:outline-none focus:border-emerald-400/60 ${
                          lightEmbedded
                            ? 'border-slate-300 bg-white text-slate-900'
                            : 'border-white/10 bg-black/30 text-white placeholder:text-slate-500'
                        }`}
                      />
                    </div>
                  );
                })()}

                <div className="space-y-4 pt-1">
                  {selectedSpotIds.length > 1 && (
                    <div>
                      <label className="block text-xs font-medium opacity-80 mb-1.5">
                        Upload Artwork Variation Per Placement ({selectedSpotIds.length} selected)
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {selectedSpotIds.map((id) => {
                          const s = getAdSpotById(id);
                          const hasCustom = Boolean(logoBySpot[id]);
                          const active = id === spotId;
                          return (
                            <button
                              key={id}
                              type="button"
                              onClick={() => setSpotId(id)}
                              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                                active
                                  ? 'border-emerald-400 bg-emerald-500/15 text-emerald-300'
                                  : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.06]'
                              }`}
                            >
                              <span>{s.shortLabel}</span>
                              {hasCustom && <Check className="w-3 h-3 text-emerald-400" />}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <label className="block text-xs font-medium opacity-80 mb-1.5">
                        Artwork for {selectedSpot.shortLabel} ({selectedSpot.recommendedArtwork.dimensions})
                      </label>
                      <input
                        ref={logoInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        onChange={handleLogoUpload}
                        className="hidden"
                      />
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => logoInputRef.current?.click()}
                          className="inline-flex items-center gap-2 rounded-xl border border-dashed border-emerald-400/45 bg-emerald-500/10 px-4 py-2.5 text-xs font-semibold text-emerald-400 hover:bg-emerald-500/15 transition"
                        >
                          <Upload className="w-4 h-4" />
                          {activeLogoForSpot ? `Replace ${selectedSpot.shortLabel} Art` : `Upload ${selectedSpot.shortLabel} Art`}
                        </button>
                        {activeLogoNameForSpot && (
                          <span className="text-xs opacity-75 truncate max-w-[180px]">
                            {activeLogoNameForSpot}
                          </span>
                        )}
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium opacity-80 mb-1.5">
                        Accent Color (Presets or Custom)
                      </label>
                      <div className="flex flex-wrap items-center gap-2">
                        {ACCENT_SWATCHES.map((swatch) => (
                          <button
                            key={swatch.value}
                            type="button"
                            onClick={() => setAccentColor(swatch.value)}
                            title={swatch.label}
                            style={{ backgroundColor: swatch.value }}
                            className={`h-7 w-7 rounded-lg border transition ${
                              accentColor.toLowerCase() === swatch.value
                                ? 'border-white scale-110 shadow'
                                : 'border-white/20 opacity-75 hover:opacity-100'
                            }`}
                          />
                        ))}
                        <label
                          title="Pick custom color"
                          className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-black/30 px-2 py-1 text-[11px] font-mono cursor-pointer hover:border-white/30"
                        >
                          <input
                            type="color"
                            value={accentColor}
                            onChange={(e) => setAccentColor(e.target.value)}
                            className="h-5 w-5 cursor-pointer bg-transparent border-0 p-0"
                          />
                          <span>{accentColor}</span>
                        </label>
                      </div>
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setActiveStep(1)}
                    className={`rounded-xl border px-4 py-2.5 text-xs font-semibold transition ${
                      lightEmbedded
                        ? 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                        : 'border-white/15 bg-white/[0.04] text-slate-200 hover:bg-white/[0.08]'
                    }`}
                  >
                    ← Back
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveStep(3)}
                    className="rounded-xl bg-gradient-to-r from-emerald-400 to-cyan-400 px-5 py-2.5 text-xs font-bold text-slate-950 shadow-sm hover:brightness-110 transition"
                  >
                    Next: Go-Live Date →
                  </button>
                </div>
              </section>
              )}

              {/* 3. Go-Live Calendar */}
              {activeStep === 3 && (
              <section
                className={`rounded-3xl border p-4 sm:p-5 space-y-4 ${
                  lightEmbedded
                    ? 'border-slate-200 bg-white'
                    : 'border-white/10 bg-white/[0.02]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold inline-flex items-center gap-2">
                    <CalendarIcon className="w-4 h-4 text-emerald-400" />
                    3. Preferred Go-Live Date
                  </h2>
                  <div
                    className={`inline-flex rounded-xl border p-0.5 ${
                      lightEmbedded
                        ? 'border-slate-200 bg-slate-100'
                        : 'border-white/10 bg-black/30'
                    }`}
                  >
                    {DURATIONS.map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setDurationDays(d)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition ${
                          durationDays === d
                            ? 'bg-emerald-500 text-slate-950'
                            : 'opacity-70 hover:opacity-100'
                        }`}
                      >
                        {d}d
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="opacity-70">
                    Standard: R1,650 / 4 days (+R350/extra day, R450/day &lt;4d) · Chart Loader: R2,650 / 4 days
                  </span>
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setDurationDays((d) => Math.max(1, d - 1))}
                      className="h-7 w-7 rounded-lg border border-white/15 bg-white/5 font-bold hover:bg-white/10"
                    >
                      −
                    </button>
                    <span className="font-mono font-bold px-2">{durationDays} days</span>
                    <button
                      type="button"
                      onClick={() => setDurationDays((d) => Math.min(60, d + 1))}
                      className="h-7 w-7 rounded-lg border border-white/15 bg-white/5 font-bold hover:bg-white/10"
                    >
                      +
                    </button>
                  </div>
                </div>

                <div
                  className={`rounded-2xl border p-4 ${
                    lightEmbedded
                      ? 'border-slate-200 bg-slate-50/70'
                      : 'border-white/10 bg-black/25'
                  }`}
                >
                  <div className="flex items-center justify-between mb-3">
                    <button
                      type="button"
                      onClick={() =>
                        setCalendarMonth(
                          new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() - 1, 1)
                        )
                      }
                      className="p-1.5 rounded-lg hover:bg-white/10"
                      aria-label="Previous month"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="text-xs font-bold">
                      {calendarMonth.toLocaleString('en-US', { month: 'long', year: 'numeric' })}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setCalendarMonth(
                          new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1)
                        )
                      }
                      className="p-1.5 rounded-lg hover:bg-white/10"
                      aria-label="Next month"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-semibold opacity-55 mb-1.5">
                    {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((wd) => (
                      <div key={wd}>{wd}</div>
                    ))}
                  </div>
                  <div className="grid grid-cols-7 gap-1">
                    {calendarCells.map((cell, idx) => {
                      if (!cell) return <div key={`empty-${idx}`} />;
                      const isPast = cell.iso < todayIso;
                      const isLocked = lockedDatesForSelection.has(cell.iso);
                      const isStart = cell.iso === goLiveDate;
                      const isInRange = cell.iso >= goLiveDate && cell.iso <= endDate;
                      return (
                        <button
                          key={cell.iso}
                          type="button"
                          disabled={isPast || isLocked}
                          onClick={() => setGoLiveDate(cell.iso)}
                          title={
                            isLocked
                              ? 'Locked by an approved ad on one of your selected placements'
                              : undefined
                          }
                          className={`h-8 rounded-lg text-xs font-medium transition ${
                            isPast
                              ? 'opacity-30 cursor-not-allowed'
                              : isLocked
                              ? 'bg-rose-500/15 text-rose-300/70 border border-rose-400/25 cursor-not-allowed line-through'
                              : isStart
                              ? 'bg-emerald-500 text-slate-950 font-bold shadow'
                              : isInRange
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                              : 'hover:bg-white/10'
                          }`}
                        >
                          {cell.day}
                        </button>
                      );
                    })}
                  </div>
                  {dateConflict && (
                    <div className="mt-3 flex items-center gap-2 rounded-xl border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-200">
                      <Lock className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        <strong>{dateConflict.spotName}</strong> is locked from{' '}
                        {dateConflict.conflictStart} to {dateConflict.conflictEnd}. Choose another
                        date or switch to an open placement.
                      </span>
                    </div>
                  )}
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs opacity-75">
                    <span>
                      Selected window:{' '}
                      <strong className="text-emerald-400 font-mono">
                        {goLiveDate} → {endDate}
                      </strong>
                    </span>
                    <span>
                      Total ({selectedSpotIds.length} spot{selectedSpotIds.length > 1 ? 's' : ''}):{' '}
                      <strong className="text-emerald-400 font-mono">{formatZar(amountZar)}</strong>
                    </span>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setActiveStep(2)}
                    className={`rounded-xl border px-4 py-2.5 text-xs font-semibold transition ${
                      lightEmbedded
                        ? 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                        : 'border-white/15 bg-white/[0.04] text-slate-200 hover:bg-white/[0.08]'
                    }`}
                  >
                    ← Back
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveStep(4)}
                    className="rounded-xl bg-gradient-to-r from-emerald-400 to-cyan-400 px-5 py-2.5 text-xs font-bold text-slate-950 shadow-sm hover:brightness-110 transition"
                  >
                    Next: Reserve →
                  </button>
                </div>
              </section>
              )}

              {/* 4. Payment Coming Soon + Contact */}
              {activeStep === 4 && (
              <section
                className={`rounded-3xl border p-4 sm:p-5 space-y-4 ${
                  lightEmbedded
                    ? 'border-slate-200 bg-white'
                    : 'border-white/10 bg-white/[0.02]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold">4. Proof of Payment &amp; Contact Details</h2>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                    <Clock className="w-3 h-3" />
                    Ref: {referenceCode}
                  </span>
                </div>

                <div
                  className={`rounded-2xl border p-3.5 text-xs space-y-1.5 ${
                    lightEmbedded
                      ? 'border-slate-200 bg-slate-50'
                      : 'border-white/10 bg-black/25'
                  }`}
                >
                  <div className="flex items-center justify-between font-semibold">
                    <span>
                      {selectedSpotIds.length} placement{selectedSpotIds.length > 1 ? 's' : ''} ×{' '}
                      {durationDays} days
                    </span>
                    <span className="font-mono text-emerald-400">{formatZar(amountZar)}</span>
                  </div>
                  <p className="text-[11px] opacity-70">
                    Send an EFT using the banking details below, then upload your Proof of Payment.
                    Our administrator will review your artwork and POP, then approve and lock your
                    dates.
                  </p>
                </div>

                <div
                  className={`rounded-2xl border p-3.5 text-xs space-y-2 ${
                    lightEmbedded
                      ? 'border-emerald-200 bg-emerald-50/60'
                      : 'border-emerald-400/25 bg-emerald-500/[0.06]'
                  }`}
                >
                  <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                    EFT Banking Details
                  </p>
                  <div className="grid sm:grid-cols-2 gap-2.5 text-[11px]">
                    <div>
                      <span className="opacity-65 block">Bank</span>
                      <strong className="font-semibold">FNB/RMB</strong>
                    </div>
                    <div>
                      <span className="opacity-65 block">Account Type</span>
                      <strong className="font-semibold">FNB Easy Account SAVING</strong>
                    </div>
                    <div>
                      <span className="opacity-65 block">Account Number</span>
                      <strong className="font-mono font-semibold">63037142964</strong>
                    </div>
                    <div>
                      <span className="opacity-65 block">Branch Code</span>
                      <strong className="font-mono font-semibold">250655</strong>
                    </div>
                  </div>
                  <p className="text-[11px] opacity-75 pt-0.5">
                    Payment Reference:{' '}
                    <strong className="font-mono text-emerald-400">{referenceCode}</strong>
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-medium opacity-80 mb-1.5">
                    Upload Proof of Payment (PDF, PNG, JPG, WebP · max 2 MB) *
                  </label>
                  <input
                    ref={popInputRef}
                    type="file"
                    accept="application/pdf,image/png,image/jpeg,image/webp"
                    onChange={handlePopUpload}
                    className="hidden"
                  />
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => popInputRef.current?.click()}
                      className="inline-flex items-center gap-2 rounded-xl border border-dashed border-cyan-400/45 bg-cyan-500/10 px-4 py-2.5 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/15 transition"
                    >
                      <FileCheck2 className="w-4 h-4" />
                      {proofName ? 'Replace Proof of Payment' : 'Upload Proof of Payment'}
                    </button>
                    {proofName && (
                      <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-1 text-[11px] text-emerald-200">
                        <Check className="w-3 h-3" />
                        {proofName}
                      </span>
                    )}
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-medium opacity-80 mb-1.5">
                      Your Name
                    </label>
                    <input
                      type="text"
                      value={contactName}
                      onChange={(e) => setContactName(e.target.value)}
                      placeholder="Thabo Mokoena"
                      className={`w-full rounded-xl border px-3.5 py-2.5 text-xs focus:outline-none focus:border-emerald-400/60 ${
                        lightEmbedded
                          ? 'border-slate-300 bg-white text-slate-900'
                          : 'border-white/10 bg-black/30 text-white placeholder:text-slate-500'
                      }`}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium opacity-80 mb-1.5">
                      Notification Email *
                    </label>
                    <input
                      type="email"
                      required
                      value={contactEmail}
                      onChange={(e) => setContactEmail(e.target.value)}
                      placeholder="marketing@yourbrand.co.za"
                      className={`w-full rounded-xl border px-3.5 py-2.5 text-xs focus:outline-none focus:border-emerald-400/60 ${
                        lightEmbedded
                          ? 'border-slate-300 bg-white text-slate-900'
                          : 'border-white/10 bg-black/30 text-white placeholder:text-slate-500'
                      }`}
                    />
                  </div>
                </div>
                <div className="flex items-center justify-between gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setActiveStep(3)}
                    className={`rounded-xl border px-4 py-2.5 text-xs font-semibold transition ${
                      lightEmbedded
                        ? 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                        : 'border-white/15 bg-white/[0.04] text-slate-200 hover:bg-white/[0.08]'
                    }`}
                  >
                    ← Back
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="flex-1 rounded-2xl bg-gradient-to-r from-emerald-400 to-cyan-400 px-6 py-3.5 text-sm font-bold text-slate-950 shadow-lg hover:brightness-110 transition disabled:opacity-60"
                  >
                    {submitting
                      ? 'Saving Reservation…'
                      : `Reserve Placement (${formatZar(amountZar)} · ${durationDays} Days)`}
                  </button>
                </div>
              </section>
              )}
            </div>

            {/* RIGHT COLUMN: Sticky Live Preview */}
            <div className="lg:sticky lg:top-20 space-y-3 min-w-0">
              <div
                className={`rounded-3xl border p-3.5 sm:p-4 space-y-3 ${
                  lightEmbedded
                    ? 'border-slate-200 bg-white shadow-sm'
                    : 'border-white/10 bg-[#0b1018]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-emerald-400">
                      Live Preview
                    </p>
                    <h3 className="text-base font-semibold mt-0.5">{selectedSpot.name}</h3>
                  </div>

                  <div
                    className={`inline-flex rounded-xl border p-0.5 ${
                      lightEmbedded
                        ? 'border-slate-200 bg-slate-100'
                        : 'border-white/10 bg-white/5'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setPreviewTheme('dark')}
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                        previewTheme === 'dark'
                          ? 'bg-slate-800 text-white'
                          : 'opacity-65 hover:opacity-100'
                      }`}
                    >
                      <Moon className="w-3.5 h-3.5" />
                      Dark
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewTheme('light')}
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                        previewTheme === 'light'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'opacity-65 hover:opacity-100'
                      }`}
                    >
                      <Sun className="w-3.5 h-3.5" />
                      Light
                    </button>
                  </div>
                </div>

                {/* Placement Switcher Pills in Live Preview */}
                <div className="flex flex-wrap gap-1.5">
                  {AD_SPOTS.map((s) => {
                    const active = s.id === spotId;
                    const chosen = selectedSpotIds.includes(s.id);
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setSpotId(s.id)}
                        className={`rounded-lg border px-2.5 py-1 text-[10px] font-semibold transition ${
                          active
                            ? 'border-emerald-400 bg-emerald-500/15 text-emerald-300'
                            : chosen
                            ? 'border-cyan-400/30 bg-cyan-500/10 text-cyan-200'
                            : 'border-white/10 bg-white/[0.02] opacity-60 hover:opacity-100'
                        }`}
                      >
                        {s.shortLabel}
                      </button>
                    );
                  })}
                </div>

                {/* Preview Canvas */}
                <div
                  className={`rounded-2xl border p-3 sm:p-3.5 transition-colors overflow-hidden ${
                    previewTheme === 'light'
                      ? 'border-slate-200 bg-[#f8f9fd] text-slate-900'
                      : 'border-white/10 bg-[#090c10] text-white'
                  }`}
                >
                  {spotId === 'chart_loader' ? (
                    <div className="flex justify-center">
                      <ChartSponsorCardPreview
                        config={previewSponsorConfig}
                        symbol="XAUUSD"
                        timeframe="15m"
                        sessionName="London Session"
                        theme={previewTheme}
                        animateProgress={false}
                        usePlatformLogoFallback={!activeLogoForSpot}
                      />
                    </div>
                  ) : spotId === 'in_chart' ? (
                    <div
                      className={`rounded-xl border overflow-hidden ${
                        previewTheme === 'light'
                          ? 'border-slate-200 bg-[#f8f9fd] text-slate-900'
                          : 'border-white/10 bg-[#0d0f13] text-[#d1d4dc]'
                      }`}
                    >
                      {/* Top Chart Bar */}
                      <div
                        className={`h-8 px-2.5 border-b flex items-center justify-between text-[10px] font-mono ${
                          previewTheme === 'light'
                            ? 'bg-white border-[#e0e3eb]'
                            : 'bg-[#12161f] border-white/[0.07]'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <ChartReplayMark size={18} />
                          <span className="font-bold">XAUUSD</span>
                          <span className="opacity-60">15m</span>
                          <span className="text-emerald-400 font-semibold">3693.89</span>
                        </div>
                        <span className="rounded bg-emerald-500/15 text-emerald-400 px-1.5 py-0.5 text-[9px] font-bold">
                          Replay
                        </span>
                      </div>
                      {/* Chart Body */}
                      <div className="flex h-48">
                        {/* Left Toolbar */}
                        <div
                          className={`w-7 border-r flex flex-col items-center py-2 gap-1.5 ${
                            previewTheme === 'light'
                              ? 'bg-white border-[#e0e3eb]'
                              : 'bg-[#11151d] border-white/[0.06]'
                          }`}
                        >
                          {[0, 1, 2, 3, 4].map((i) => (
                            <span
                              key={i}
                              className={`w-3.5 h-3.5 rounded ${
                                previewTheme === 'light' ? 'bg-slate-200' : 'bg-white/10'
                              }`}
                            />
                          ))}
                        </div>
                        {/* Candlestick Canvas */}
                        <div className="flex-1 relative p-2.5 flex flex-col justify-between overflow-hidden">
                          <div className="flex items-end justify-around gap-1.5 h-28 px-2 pt-3">
                            {[
                              { h: 36, up: true },
                              { h: 48, up: true },
                              { h: 30, up: false },
                              { h: 58, up: true },
                              { h: 44, up: false },
                              { h: 68, up: true },
                              { h: 52, up: true },
                              { h: 40, up: false },
                              { h: 74, up: true },
                              { h: 64, up: true },
                              { h: 54, up: false },
                              { h: 82, up: true },
                            ].map((c, idx) => (
                              <div
                                key={idx}
                                className="flex flex-col items-center justify-end h-full flex-1 max-w-[10px]"
                              >
                                <div
                                  className={`w-[1px] h-3 ${
                                    c.up ? 'bg-emerald-400/70' : 'bg-rose-400/70'
                                  }`}
                                />
                                <div
                                  style={{ height: `${c.h}%` }}
                                  className={`w-full rounded-[2px] ${
                                    c.up ? 'bg-emerald-400' : 'bg-rose-400'
                                  }`}
                                />
                              </div>
                            ))}
                          </div>
                          {/* In-Chart Subtle Ad Pill */}
                          <div className="flex items-end justify-between">
                            <SubtleAdSpot
                              spotId="in_chart"
                              theme={previewTheme}
                              isPreview
                              previewData={{
                                brandName: brandName.trim() || 'Chart Replay Pro',
                                tagline: tagline.trim() || 'Practice XAUUSD & Forex bar replay',
                                accentColor,
                                logoUrl: activeLogoForSpot,
                                destinationUrl: destinationUrl || 'https://chartreplay.co.za',
                              }}
                            />
                          </div>
                        </div>
                        {/* Price Axis + Mini Order Ticket */}
                        <div
                          className={`w-20 border-l p-2 hidden sm:flex flex-col justify-between text-[9px] ${
                            previewTheme === 'light'
                              ? 'bg-white border-[#e0e3eb]'
                              : 'bg-[#11151d] border-white/[0.06]'
                          }`}
                        >
                          <div className="space-y-1 font-mono opacity-60 text-right">
                            <div>3702.0</div>
                            <div>3696.5</div>
                            <div>3691.0</div>
                          </div>
                          <div className="grid grid-cols-2 gap-1">
                            <div className="rounded bg-emerald-500/80 text-slate-950 font-bold py-1 text-center">
                              Buy
                            </div>
                            <div className="rounded bg-rose-500/80 text-white font-bold py-1 text-center">
                              Sell
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : spotId === 'dashboard_strip' ? (
                    <div
                      className={`rounded-xl border p-3.5 space-y-3 ${
                        previewTheme === 'light'
                          ? 'border-slate-200 bg-white text-slate-900'
                          : 'border-white/10 bg-[#0d1118] text-slate-200'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="text-xs font-semibold">Your trading workspace</p>
                          <p className="text-[10px] opacity-55">Practice. Review. Improve.</p>
                        </div>
                        <span className="rounded-lg bg-emerald-500 text-slate-950 px-2 py-1 text-[10px] font-bold">
                          + New session
                        </span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {[
                          ['Balance', '$100,000'],
                          ['Active', '2'],
                          ['Closed', '48'],
                          ['Net P&L', '+$4,280'],
                        ].map(([k, v]) => (
                          <div
                            key={k}
                            className={`rounded-lg border p-2 ${
                              previewTheme === 'light'
                                ? 'border-slate-200 bg-slate-50'
                                : 'border-white/10 bg-white/[0.02]'
                            }`}
                          >
                            <span className="text-[9px] opacity-60 block">{k}</span>
                            <strong className="text-[11px] font-mono">{v}</strong>
                          </div>
                        ))}
                      </div>
                      <SubtleAdSpot
                        spotId="dashboard_strip"
                        theme={previewTheme}
                        isPreview
                        previewData={{
                          brandName: brandName.trim() || 'Chart Replay · SA Trading Hub',
                          tagline:
                            tagline.trim() ||
                            'Master prop firm risk rules and historical bar replay with zero capital at risk.',
                          accentColor,
                          logoUrl: activeLogoForSpot,
                          destinationUrl: destinationUrl || 'https://chartreplay.co.za',
                        }}
                      />
                    </div>
                  ) : spotId === 'insight_banner' ? (
                    <div
                      className={`rounded-xl border p-3.5 space-y-3 ${
                        previewTheme === 'light'
                          ? 'border-slate-200 bg-white text-slate-900'
                          : 'border-white/10 bg-[#0b0f17] text-slate-200'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold">Trader&apos;s Insight</span>
                        <div className="flex gap-1 text-[9px]">
                          <span className="rounded-full bg-emerald-500/15 text-emerald-400 px-2 py-0.5 font-semibold">
                            All Topics
                          </span>
                          <span className="rounded-full border border-white/10 px-2 py-0.5 opacity-60">
                            Prop Firm
                          </span>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        {[
                          'How to Pass Prop Firm Challenges',
                          'XAUUSD London Session Liquidity',
                        ].map((title) => (
                          <div
                            key={title}
                            className={`rounded-lg border p-2.5 ${
                              previewTheme === 'light'
                                ? 'border-slate-200 bg-slate-50'
                                : 'border-white/10 bg-white/[0.02]'
                            }`}
                          >
                            <span className="text-[9px] text-emerald-400 font-semibold">Guide</span>
                            <p className="text-[10px] font-semibold mt-0.5 line-clamp-2">{title}</p>
                          </div>
                        ))}
                      </div>
                      <SubtleAdSpot
                        spotId="insight_banner"
                        theme={previewTheme}
                        isPreview
                        previewData={{
                          brandName: brandName.trim() || 'Chart Replay Study Playbooks',
                          tagline:
                            tagline.trim() ||
                            'Free quantitative guides on XAUUSD liquidity, ICT setups, and prop evaluations.',
                          accentColor,
                          logoUrl: activeLogoForSpot,
                          destinationUrl: destinationUrl || 'https://chartreplay.co.za',
                        }}
                      />
                    </div>
                  ) : (
                    <div
                      className={`rounded-xl border p-3.5 space-y-3 ${
                        previewTheme === 'light'
                          ? 'border-slate-200 bg-white text-slate-900'
                          : 'border-white/10 bg-[#06080d] text-slate-200'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[10px]">
                        <ChartReplayLogo
                          size={20}
                          textClassName={previewTheme === 'light' ? '!text-slate-900' : '!text-white'}
                        />
                        <div className="flex items-center gap-2 opacity-70">
                          <span>Trader&apos;s Insight</span>
                          <span>Partner with Us</span>
                        </div>
                      </div>
                      <div className="py-2 text-center space-y-1.5">
                        <p className="text-xs font-semibold">
                          Practice Trading Without Risking Real Money.
                        </p>
                        <span className="inline-block rounded-lg bg-emerald-500 text-slate-950 px-3 py-1 text-[10px] font-bold">
                          Start Practicing Now
                        </span>
                      </div>
                      <SubtleAdSpot
                        spotId="landing_ribbon"
                        theme={previewTheme}
                        isPreview
                        previewData={{
                          brandName: brandName.trim() || 'Chart Replay · Built for SA Traders',
                          tagline:
                            tagline.trim() ||
                            'Replay historical Forex & Gold candles, track R-multiples, and pass evaluations.',
                          accentColor,
                          logoUrl: activeLogoForSpot,
                          destinationUrl: destinationUrl || 'https://chartreplay.co.za',
                        }}
                      />
                    </div>
                  )}
                </div>

                <div className="space-y-2 text-xs opacity-75">
                  <p>{selectedSpot.description}</p>
                  <p className="text-emerald-400 font-medium">{selectedSpot.studentSafeNote}</p>
                  <p className="opacity-80">{selectedSpot.audienceNote}</p>
                </div>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );

  if (embedded) return content;

  return (
    <div className="min-h-[100dvh] bg-[#06080d] text-slate-200 flex flex-col">
      {siteHeaderProps && <SiteHeader activePage="partners" {...siteHeaderProps} />}
      <div className="flex-1">{content}</div>
      <footer className="border-t border-white/[0.06] py-6 px-4 sm:px-6 text-xs text-slate-500">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3">
          <span>© Chart Replay · Proudly made in South Africa</span>
          <LegalLinks onOpen={onOpenLegal} onOpenSitemap={onOpenSitemap} />
        </div>
      </footer>
    </div>
  );
};
