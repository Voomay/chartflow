import React, { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, X } from 'lucide-react';
import {
  AdSpotId,
  fetchLiveAdState,
  getAdSpotById,
  LiveAdItem,
  subscribeAdSettings,
  trackAdEvent,
} from '../services/adPlacements';
import { ThemeMode } from '../types/trading';
import { ChartReplayMark } from './ChartReplayLogo';

export interface SubtleAdPreviewData {
  brandName: string;
  tagline: string;
  badgeText?: string;
  accentColor: string;
  logoUrl?: string;
  destinationUrl?: string;
}

interface SubtleAdSpotProps {
  spotId: Exclude<AdSpotId, 'chart_loader'>;
  theme?: ThemeMode;
  onAdvertise?: (spotId: AdSpotId) => void;
  previewData?: SubtleAdPreviewData;
  isPreview?: boolean;
}

const DEFAULT_SPOT_COPY: Record<
  Exclude<AdSpotId, 'chart_loader'>,
  { brandName: string; tagline: string; accentColor: string }
> = {
  in_chart: {
    brandName: 'Chart Replay · Practice Smarter',
    tagline:
      'Replay historical Forex and Gold candles with realistic spreads, risk math, and prop firm rules.',
    accentColor: '#10b981',
  },
  dashboard_strip: {
    brandName: 'Chart Replay · SA Trading Hub',
    tagline: 'Master prop firm risk rules and historical bar replay with zero capital at risk.',
    accentColor: '#10b981',
  },
  insight_banner: {
    brandName: 'Chart Replay Study Playbooks',
    tagline: 'Free quantitative guides on XAUUSD liquidity, ICT setups, and prop evaluations.',
    accentColor: '#06b6d4',
  },
  landing_ribbon: {
    brandName: 'Chart Replay · Built for SA Traders',
    tagline: 'Replay historical Forex & Gold candles, track R-multiples, and pass evaluations.',
    accentColor: '#10b981',
  },
};

export const SubtleAdSpot: React.FC<SubtleAdSpotProps> = ({
  spotId,
  theme = 'dark',
  onAdvertise,
  previewData,
  isPreview = false,
}) => {
  const [liveAd, setLiveAd] = useState<LiveAdItem | null>(null);
  const [adsEnabled, setAdsEnabled] = useState<boolean>(true);
  const [dismissed, setDismissed] = useState(false);
  const trackedViewRef = useRef<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (isPreview) return;
    let active = true;
    const sync = (force = false) => {
      void fetchLiveAdState(force).then(({ adsEnabled: enabled, ads }) => {
        if (!active) return;
        setAdsEnabled(enabled);
        const match =
          ads.find(
            (a) =>
              (Array.isArray(a.spotIds) && a.spotIds.includes(spotId)) ||
              a.spotId === spotId
          ) || null;
        setLiveAd(match);
      });
    };
    sync(false);
    const unsub = subscribeAdSettings((nextEnabled) => {
      setAdsEnabled(nextEnabled);
      if (nextEnabled) sync(true);
    });
    return () => {
      active = false;
      unsub();
    };
  }, [isPreview, spotId]);

  useEffect(() => {
    if (isPreview || !adsEnabled || !liveAd) return;
    const viewKey = `${liveAd.id}:${spotId}`;
    if (trackedViewRef.current === viewKey) return;

    const recordView = () => {
      if (trackedViewRef.current === viewKey) return;
      trackedViewRef.current = viewKey;
      void trackAdEvent(liveAd.id, 'view', spotId);
    };

    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      recordView();
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting && entry.intersectionRatio >= 0.5)) {
          recordView();
          observer.disconnect();
        }
      },
      { threshold: 0.5 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [isPreview, adsEnabled, liveAd, spotId]);

  if (!isPreview && !adsEnabled) return null;

  const isLight = theme === 'light';
  const spot = getAdSpotById(spotId);
  const defaults = DEFAULT_SPOT_COPY[spotId];
  const brandName = previewData?.brandName?.trim() || liveAd?.brandName || defaults.brandName;
  const tagline = previewData?.tagline?.trim() || liveAd?.tagline || defaults.tagline;
  const accentColor = previewData?.accentColor || liveAd?.accentColor || defaults.accentColor;
  const logoUrl =
    previewData?.logoUrl?.trim() ||
    liveAd?.logoBySpot?.[spotId] ||
    liveAd?.logoDataUrl ||
    '';
  const destinationUrl = previewData?.destinationUrl?.trim() || liveAd?.destinationUrl || '';

  const handleLiveClick = () => {
    if (!isPreview && liveAd) {
      void trackAdEvent(liveAd.id, 'click', spotId);
    }
  };

  const initials =
    brandName
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() || '')
      .join('') || 'AD';

  if (spotId === 'in_chart') {
    if (dismissed && !isPreview) return null;

    const ctaLabel = liveAd && destinationUrl ? 'Learn More' : 'Advertise Here';

    return (
      <div
        ref={containerRef}
        className={`ad-glint-wrap w-[330px] sm:w-[375px] rounded-2xl border p-3.5 backdrop-blur-md shadow-lg transition ${
          isLight
            ? 'border-slate-200/95 bg-white/95 text-slate-900 shadow-slate-900/10'
            : 'border-white/15 bg-[#11151d]/95 text-slate-100 shadow-black/50'
        }`}
      >
        <div className="flex items-stretch justify-between gap-3">
          {/* Left: Title + 20-25 word description + CTA */}
          <div className="flex-1 min-w-0 flex flex-col justify-between">
            <div>
              <h4 className="text-[13px] font-bold leading-snug truncate">
                {brandName}
              </h4>
              <p
                className={`mt-1 text-[11px] leading-relaxed line-clamp-2 ${
                  isLight ? 'text-slate-600' : 'text-slate-300'
                }`}
              >
                {tagline}
              </p>
            </div>

            <div className="mt-2.5 flex items-center gap-2">
              {!isPreview && liveAd && destinationUrl ? (
                <a
                  href={destinationUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={handleLiveClick}
                  className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-[11px] font-bold transition ${
                    isLight
                      ? 'bg-[#11151d] text-white hover:bg-slate-800'
                      : 'bg-emerald-500 text-slate-950 hover:brightness-110'
                  }`}
                >
                  {ctaLabel}
                  <ArrowUpRight className="w-3 h-3" />
                </a>
              ) : onAdvertise && !isPreview ? (
                <button
                  type="button"
                  onClick={() => onAdvertise('in_chart')}
                  className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-[11px] font-bold transition ${
                    isLight
                      ? 'bg-[#11151d] text-white hover:bg-slate-800'
                      : 'bg-emerald-500 text-slate-950 hover:brightness-110'
                  }`}
                >
                  {ctaLabel}
                  <ArrowUpRight className="w-3 h-3" />
                </button>
              ) : (
                <span
                  className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-[11px] font-bold ${
                    isLight
                      ? 'bg-[#11151d] text-white'
                      : 'bg-emerald-500 text-slate-950'
                  }`}
                >
                  {ctaLabel}
                  <ArrowUpRight className="w-3 h-3" />
                </span>
              )}
            </div>
          </div>

          {/* Right: Artwork image + dismiss X + AD badge */}
          <div className="shrink-0 flex flex-col items-end justify-between gap-1">
            <div
              className={`relative w-20 h-[70px] rounded-xl border overflow-hidden flex items-center justify-center ${
                isLight
                  ? 'border-slate-200 bg-gradient-to-br from-emerald-50 via-cyan-50 to-slate-100'
                  : 'border-white/10 bg-gradient-to-br from-emerald-500/15 via-cyan-500/10 to-slate-900'
              }`}
            >
              {logoUrl ? (
                <img
                  src={logoUrl}
                  alt={brandName}
                  className="block w-full h-full object-cover"
                  draggable={false}
                />
              ) : (
                <ChartReplayMark size={54} />
              )}
              {!isPreview && (
                <button
                  type="button"
                  onClick={() => setDismissed(true)}
                  aria-label="Dismiss ad"
                  className={`absolute top-1 right-1 rounded p-0.5 transition ${
                    isLight
                      ? 'bg-white/90 text-slate-500 hover:text-slate-900'
                      : 'bg-black/60 text-slate-300 hover:text-white'
                  }`}
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
            <span
              className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider ${
                isLight
                  ? 'bg-slate-100 text-slate-500'
                  : 'bg-white/10 text-slate-400'
              }`}
            >
              AD
            </span>
          </div>
        </div>
      </div>
    );
  }

  if (spotId === 'insight_banner') {
    return (
      <div
        ref={containerRef}
        className={`ad-glint-wrap rounded-2xl border px-4 py-3.5 sm:px-5 sm:py-4 transition-colors ${
          isLight
            ? 'border-slate-200/90 bg-white/95 text-slate-800 shadow-xs'
            : 'border-white/[0.08] bg-white/[0.02] text-slate-200'
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <div
              className={`h-10 w-10 rounded-xl border flex items-center justify-center shrink-0 overflow-hidden ${
                isLight
                  ? 'border-slate-200 bg-white'
                  : 'border-white/10 bg-white/[0.04]'
              }`}
            >
              {logoUrl ? (
                <img
                  src={logoUrl}
                  alt={brandName}
                  className="h-7 w-7 object-contain"
                  draggable={false}
                />
              ) : brandName.toLowerCase().includes('chart replay') ? (
                <ChartReplayMark size={26} />
              ) : (
                <span
                  style={{ color: accentColor }}
                  className="text-xs font-bold tracking-tight"
                >
                  {initials}
                </span>
              )}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  style={{
                    borderColor: `${accentColor}40`,
                    backgroundColor: `${accentColor}14`,
                    color: accentColor,
                  }}
                  className="inline-flex items-center rounded-md border px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider"
                >
                  Ad
                </span>
                <span className="text-xs sm:text-sm font-semibold truncate">
                  {brandName}
                </span>
              </div>
              <p
                className={`mt-0.5 text-[11px] sm:text-xs truncate ${
                  isLight ? 'text-slate-500' : 'text-slate-400'
                }`}
              >
                {tagline}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {destinationUrl && (isPreview || liveAd) && (
              <a
                href={isPreview ? undefined : destinationUrl}
                target={isPreview ? undefined : '_blank'}
                rel={isPreview ? undefined : 'noopener noreferrer'}
                onClick={handleLiveClick}
                style={{ color: accentColor }}
                className="inline-flex items-center gap-1 text-[11px] font-semibold hover:underline"
              >
                Visit <ArrowUpRight className="w-3 h-3" />
              </a>
            )}
            {onAdvertise && (
              <button
                type="button"
                onClick={() => onAdvertise(spotId)}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                  isLight
                    ? 'border-slate-200 bg-white text-slate-600 hover:text-slate-900 hover:border-slate-300'
                    : 'border-white/10 bg-white/[0.03] text-slate-400 hover:text-white hover:border-white/20'
                }`}
                title={`Advertise in ${spot.name}`}
              >
                Advertise here
                <ArrowUpRight className="w-3 h-3 opacity-70" />
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // 'dashboard_strip' & 'landing_ribbon'
  return (
    <div
      ref={containerRef}
      className={`ad-glint-wrap w-full min-w-0 overflow-hidden rounded-2xl border px-4 py-3.5 sm:px-5 sm:py-4 transition-colors ${
        isLight
          ? 'border-slate-200/80 bg-white/85 text-slate-700'
          : 'border-white/[0.07] bg-white/[0.018] text-slate-300'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3.5 min-w-0 flex-1">
          <div
            className={`h-11 w-11 rounded-xl border flex items-center justify-center shrink-0 overflow-hidden ${
              isLight
                ? 'border-slate-200 bg-slate-50'
                : 'border-white/10 bg-white/[0.04]'
            }`}
          >
            {logoUrl ? (
              <img
                src={logoUrl}
                alt={brandName}
                className="h-9 w-9 object-contain"
                draggable={false}
              />
            ) : brandName.toLowerCase().includes('chart replay') ? (
              <ChartReplayMark size={28} />
            ) : (
              <span
                style={{ color: accentColor }}
                className="text-xs font-bold tracking-tight"
              >
                {initials}
              </span>
            )}
          </div>

          <span
            style={{
              borderColor: `${accentColor}38`,
              backgroundColor: `${accentColor}12`,
              color: accentColor,
            }}
            className="inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider shrink-0"
          >
            Ad
          </span>

          <p className="text-xs sm:text-sm truncate min-w-0">
            <span className="font-semibold">{brandName}</span>
            <span className={isLight ? 'text-slate-500' : 'text-slate-400'}>
              {' '}
              — {tagline}
            </span>
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {destinationUrl && (isPreview || liveAd) && (
            <a
              href={isPreview ? undefined : destinationUrl}
              target={isPreview ? undefined : '_blank'}
              rel={isPreview ? undefined : 'noopener noreferrer'}
              onClick={handleLiveClick}
              style={{ color: accentColor }}
              className="inline-flex items-center gap-1 text-xs font-semibold hover:underline"
            >
              Learn more <ArrowUpRight className="w-3.5 h-3.5" />
            </a>
          )}
          {onAdvertise && (
            <button
              type="button"
              onClick={() => onAdvertise(spotId)}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                isLight
                  ? 'text-slate-500 hover:text-slate-900 hover:bg-slate-100'
                  : 'text-slate-400 hover:text-white hover:bg-white/[0.06]'
              }`}
              title={`Book ${spot.name}`}
            >
              <span>Advertise here</span>
              <ArrowUpRight className="w-3.5 h-3.5 opacity-70" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
