import { isSafeLogoUrl, sanitizeAccentColor, sanitizeText } from './sponsorship';

export type AdSpotId =
  | 'chart_loader'
  | 'in_chart'
  | 'dashboard_strip'
  | 'insight_banner'
  | 'landing_ribbon';

export type AdDurationDays = number;

export const EXTRA_DAY_RATE_ZAR = 350;
export const SINGLE_DAY_RATE_ZAR = 450;

export interface AdSpotDefinition {
  id: AdSpotId;
  name: string;
  shortLabel: string;
  locationLabel: string;
  description: string;
  studentSafeNote: string;
  audienceNote: string;
  base4DayZar: number;
  recommendedArtwork: {
    dimensions: string;
    aspectRatio: string;
    formats: string;
    maxFileSize: string;
    tip: string;
  };
  pricingZar: Record<number, number>;
}

export const AD_SPOTS: AdSpotDefinition[] = [
  {
    id: 'chart_loader',
    name: 'Chart Loading Screen',
    shortLabel: 'Chart Loader',
    locationLabel: 'Shown briefly when a trader opens a chart',
    description:
      'Centered sponsor card while the chart workspace prepares candles and tools. Traders can click anywhere to skip.',
    studentSafeNote: 'Never interrupts active charting or order execution.',
    audienceNote: 'High-attention moment right before a trading session begins.',
    base4DayZar: 2650,
    recommendedArtwork: {
      dimensions: '440 × 120 px',
      aspectRatio: 'Landscape (approx. 3.6:1)',
      formats: 'Transparent PNG or WebP',
      maxFileSize: '480 KB',
      tip: 'Use a clean horizontal wordmark with high contrast on dark & light backgrounds.',
    },
    pricingZar: { 4: 2650, 7: 3700, 14: 6150, 30: 11750 },
  },
  {
    id: 'in_chart',
    name: 'In-Chart Subtle Pill',
    shortLabel: 'In-Chart',
    locationLabel: 'Quiet corner pill inside the chart workspace',
    description:
      'A compact, low-contrast pill tucked cleanly in the corner of the chart workspace with a clear Ad label.',
    studentSafeNote: 'Never covers candlesticks, price axis, or order controls.',
    audienceNote: 'Visible throughout active bar-replay and analysis sessions.',
    base4DayZar: 1650,
    recommendedArtwork: {
      dimensions: '120 × 32 px (or 48 × 48 px icon)',
      aspectRatio: 'Compact Horizontal or Square',
      formats: 'Transparent PNG or WebP',
      maxFileSize: '480 KB',
      tip: 'Keep the logo simple and legible at small sizes (20–24 px height).',
    },
    pricingZar: { 4: 1650, 7: 2700, 14: 5150, 30: 10750 },
  },
  {
    id: 'dashboard_strip',
    name: 'Dashboard Strip',
    shortLabel: 'Dashboard',
    locationLabel: 'Bottom of the student trading dashboard',
    description:
      'A quiet single-line strip below the student’s workspace quick links. Clean logo, short note, and link.',
    studentSafeNote: 'Placed below balance and sessions so students stay focused.',
    audienceNote: 'Seen when traders review sessions, equity, and notes.',
    base4DayZar: 1650,
    recommendedArtwork: {
      dimensions: '160 × 40 px',
      aspectRatio: 'Horizontal (4:1) or Square Icon',
      formats: 'Transparent PNG or WebP',
      maxFileSize: '480 KB',
      tip: 'Pairs best with a concise 1-line message under 80 characters.',
    },
    pricingZar: { 4: 1650, 7: 2700, 14: 5150, 30: 10750 },
  },
  {
    id: 'insight_banner',
    name: "Trader's Insight Footer",
    shortLabel: 'Insight',
    locationLabel: "Bottom of Trader's Insight study guides",
    description:
      'Clean horizontal ad card at the end of strategy playbooks and prop firm study guides.',
    studentSafeNote: 'Blends naturally into study pages with zero pop-ups.',
    audienceNote: 'Reaches learners reading Forex, Gold, and prop firm guides.',
    base4DayZar: 1650,
    recommendedArtwork: {
      dimensions: '240 × 80 px (or 80 × 80 px icon)',
      aspectRatio: '3:1 Horizontal or 1:1 Square',
      formats: 'Transparent PNG or WebP',
      maxFileSize: '480 KB',
      tip: 'A crisp square icon or horizontal brand mark works great here.',
    },
    pricingZar: { 4: 1650, 7: 2700, 14: 5150, 30: 10750 },
  },
  {
    id: 'landing_ribbon',
    name: 'Homepage Strip',
    shortLabel: 'Homepage',
    locationLabel: 'Above the public homepage footer',
    description:
      'A tasteful, non-intrusive strip introducing your brand to new and returning visitors on the homepage.',
    studentSafeNote: 'Single-row placement above the footer.',
    audienceNote: 'First-impression visibility for visitors exploring Chart Replay.',
    base4DayZar: 1650,
    recommendedArtwork: {
      dimensions: '160 × 40 px',
      aspectRatio: 'Horizontal (4:1) or Square Icon',
      formats: 'Transparent PNG or WebP',
      maxFileSize: '480 KB',
      tip: 'Subtle, clean branding without heavy gradients or clutter.',
    },
    pricingZar: { 4: 1650, 7: 2700, 14: 5150, 30: 10750 },
  },
];

export type AdBookingStatus =
  | 'pending_verification'
  | 'approved'
  | 'live'
  | 'paused'
  | 'rejected';

export interface AdSpotAnalytics {
  views: number;
  clicks: number;
}

export interface AdBookingPayload {
  spotId: AdSpotId;
  spotIds?: AdSpotId[];
  durationDays: AdDurationDays;
  goLiveDate: string;
  brandName: string;
  tagline: string;
  headlinePrefix?: string;
  badgeText: string;
  destinationUrl: string;
  accentColor: string;
  logoDataUrl: string;
  logoBySpot?: Partial<Record<AdSpotId, string>>;
  contactName: string;
  contactEmail: string;
  proofOfPaymentName?: string;
  proofOfPaymentDataUrl?: string;
  proofOfPaymentSize?: number;
  referenceCode: string;
  amountZar: number;
}

export interface AdBookingMessage {
  id: string;
  sender: 'admin' | 'advertiser';
  text: string;
  createdAt: string;
}

export interface AdBookingRecord extends AdBookingPayload {
  id: string;
  endDate: string;
  status: AdBookingStatus;
  spotStatuses?: Partial<Record<AdSpotId, AdBookingStatus>>;
  analyticsBySpot?: Partial<Record<AdSpotId, AdSpotAnalytics>>;
  createdAt: string;
  updatedAt?: string;
  views?: number;
  clicks?: number;
  messages?: AdBookingMessage[];
}

export interface LiveAdItem {
  id: string;
  spotId: AdSpotId;
  spotIds?: AdSpotId[];
  brandName: string;
  tagline: string;
  headlinePrefix?: string;
  destinationUrl: string;
  accentColor: string;
  logoDataUrl: string;
  logoBySpot?: Partial<Record<AdSpotId, string>>;
  spotStatuses?: Partial<Record<AdSpotId, AdBookingStatus>>;
  goLiveDate: string;
  endDate: string;
  views: number;
  clicks: number;
}

const LOCAL_BOOKINGS_KEY = 'chart_replay_ad_bookings_v1';

export function getAdSpotById(spotId: AdSpotId): AdSpotDefinition {
  return AD_SPOTS.find((s) => s.id === spotId) || AD_SPOTS[0];
}

export function getBookingSpotIds(booking: { spotId: AdSpotId; spotIds?: AdSpotId[] }): AdSpotId[] {
  if (Array.isArray(booking.spotIds) && booking.spotIds.length > 0) {
    return Array.from(new Set(booking.spotIds));
  }
  return [booking.spotId];
}

/**
 * Pricing:
 * - Standard spots: R1,650 for 4 days, +R350 for each extra day (>4), or R450/day if <4 days.
 * - Chart Loading Screen: R2,650 for 4 days, +R350 for each extra day (>4), or R450/day (min R2,650 for 4d).
 */
export function calculateSpotPriceZar(spotId: AdSpotId, days: number): number {
  const safeDays = Math.max(1, Math.round(days));
  const spot = getAdSpotById(spotId);
  if (safeDays === 4) return spot.base4DayZar;
  if (safeDays < 4) {
    return spotId === 'chart_loader'
      ? Math.round((spot.base4DayZar / 4) * safeDays)
      : safeDays * SINGLE_DAY_RATE_ZAR;
  }
  return spot.base4DayZar + (safeDays - 4) * EXTRA_DAY_RATE_ZAR;
}

export function calculateTotalPriceZar(spotIds: AdSpotId[], days: number): number {
  const unique = Array.from(new Set(spotIds));
  return unique.reduce((sum, id) => sum + calculateSpotPriceZar(id, days), 0);
}

export function isBookingLockedStatus(status?: string): boolean {
  return status === 'approved' || status === 'live';
}

export function getLockedDatesForSpots(
  spotIds: AdSpotId[],
  bookings: AdBookingRecord[]
): Set<string> {
  const targetSet = new Set(spotIds);
  const locked = new Set<string>();
  for (const b of bookings) {
    if (!isBookingLockedStatus(b.status)) continue;
    const bSpots = getBookingSpotIds(b);
    if (!bSpots.some((s) => targetSet.has(s))) continue;
    if (!b.goLiveDate || !b.endDate) continue;
    const [sy, sm, sd] = b.goLiveDate.split('-').map(Number);
    const cursor = new Date(Date.UTC(sy, sm - 1, sd));
    for (let i = 0; i < 90; i++) {
      const iso = cursor.toISOString().slice(0, 10);
      if (iso > b.endDate) break;
      locked.add(iso);
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
  }
  return locked;
}

export function findDateLockConflict(
  spotIds: AdSpotId[],
  goLiveDate: string,
  endDate: string,
  bookings: AdBookingRecord[]
): { spotId: AdSpotId; spotName: string; conflictStart: string; conflictEnd: string } | null {
  for (const spotId of spotIds) {
    for (const b of bookings) {
      if (!isBookingLockedStatus(b.status)) continue;
      if (!getBookingSpotIds(b).includes(spotId)) continue;
      if (!b.goLiveDate || !b.endDate) continue;
      if (goLiveDate <= b.endDate && endDate >= b.goLiveDate) {
        return {
          spotId,
          spotName: getAdSpotById(spotId).name,
          conflictStart: b.goLiveDate,
          conflictEnd: b.endDate,
        };
      }
    }
  }
  return null;
}

export function generateBookingReference(): string {
  const randomDigits = Math.floor(100000 + Math.random() * 900000);
  return `CR-AD-${randomDigits}`;
}

export function computeEndDate(goLiveDate: string, durationDays: AdDurationDays): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(goLiveDate)) return goLiveDate;
  const [y, m, d] = goLiveDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + Math.max(1, durationDays) - 1);
  return dt.toISOString().slice(0, 10);
}

export function isValidHttpUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function normalizeDestinationUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return '';
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

export function formatZar(amount: number): string {
  return `R${Math.round(amount).toLocaleString('en-ZA')}`;
}

function readLocalBookings(): AdBookingRecord[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(LOCAL_BOOKINGS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalBookings(records: AdBookingRecord[]): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LOCAL_BOOKINGS_KEY, JSON.stringify(records.slice(0, 50)));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export async function fetchAdBookings(): Promise<AdBookingRecord[]> {
  const local = readLocalBookings();
  try {
    const res = await fetch('/api/platform?action=ad-bookings', {
      credentials: 'include',
    });
    if (res.ok) {
      const data = await res.json();
      if (data?.ok && Array.isArray(data.bookings)) {
        const merged = new Map<string, AdBookingRecord>();
        for (const item of [...data.bookings, ...local]) {
          if (item?.id) merged.set(item.id, item);
        }
        return Array.from(merged.values()).sort((a, b) =>
          (b.createdAt || '').localeCompare(a.createdAt || '')
        );
      }
    }
  } catch {
    // Fallback to local bookings
  }
  return local;
}

export async function submitAdBooking(
  payload: AdBookingPayload
): Promise<{ ok: boolean; booking: AdBookingRecord; persistedToServer: boolean; error?: string }> {
  const selectedSpots: AdSpotId[] =
    Array.isArray(payload.spotIds) && payload.spotIds.length > 0
      ? Array.from(new Set(payload.spotIds))
      : [payload.spotId];
  const primarySpot = getAdSpotById(selectedSpots[0]);
  const computedAmount = calculateTotalPriceZar(selectedSpots, payload.durationDays);
  const cleanRecord: AdBookingRecord = {
    id: `ad_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    spotId: primarySpot.id,
    spotIds: selectedSpots,
    durationDays: payload.durationDays,
    goLiveDate: payload.goLiveDate,
    endDate: computeEndDate(payload.goLiveDate, payload.durationDays),
    brandName: sanitizeText(payload.brandName, 'Your Brand', 60),
    tagline: sanitizeText(payload.tagline, 'Supporting South African traders', 110),
    badgeText: 'Ad',
    destinationUrl: normalizeDestinationUrl(payload.destinationUrl),
    accentColor: sanitizeAccentColor(payload.accentColor, '#10b981'),
    logoDataUrl: isSafeLogoUrl(payload.logoDataUrl) ? payload.logoDataUrl : '',
    logoBySpot: payload.logoBySpot
      ? (Object.fromEntries(
          Object.entries(payload.logoBySpot).filter(
            ([, v]) => typeof v === 'string' && isSafeLogoUrl(v)
          )
        ) as Partial<Record<AdSpotId, string>>)
      : undefined,
    contactName: sanitizeText(payload.contactName, '', 80),
    contactEmail: sanitizeText(payload.contactEmail, '', 120),
    proofOfPaymentName: sanitizeText(payload.proofOfPaymentName || '', '', 120),
    proofOfPaymentDataUrl: payload.proofOfPaymentDataUrl || '',
    proofOfPaymentSize: Number(payload.proofOfPaymentSize) || 0,
    referenceCode: sanitizeText(payload.referenceCode, generateBookingReference(), 32),
    amountZar: computedAmount || payload.amountZar,
    status: 'pending_verification',
    createdAt: new Date().toISOString(),
  };

  let persistedToServer = false;
  let finalBooking = cleanRecord;

  try {
    const res = await fetch('/api/platform?action=ad-booking', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ booking: cleanRecord }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        booking: cleanRecord,
        persistedToServer: false,
        error: data?.error || 'Could not submit booking. Please check your selected dates.',
      };
    }
    if (data?.ok && data.booking) {
      finalBooking = data.booking;
      persistedToServer = true;
    }
  } catch {
    // Graceful local fallback
  }

  const existing = readLocalBookings();
  writeLocalBookings([finalBooking, ...existing.filter((b) => b.id !== finalBooking.id)]);

  return {
    ok: true,
    booking: finalBooking,
    persistedToServer,
  };
}

export async function updateAdminAdBookingStatus(
  id: string,
  status: AdBookingRecord['status'],
  spotId?: AdSpotId
): Promise<{ ok: boolean; booking?: AdBookingRecord; error?: string }> {
  try {
    const res = await fetch('/api/platform?action=ad-booking-admin-update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(spotId ? { id, status, spotId } : { id, status }),
    });
    const data = await res.json();
    if (res.ok && data?.ok && data.booking) {
      liveAdsCache = null;
      const local = readLocalBookings();
      writeLocalBookings(local.map((b) => (b.id === id ? data.booking : b)));
      return { ok: true, booking: data.booking };
    }
    return { ok: false, error: data?.error || 'Could not update ad status.' };
  } catch {
    return { ok: false, error: 'Network error updating ad status.' };
  }
}

export async function fetchAdvertiserBookings(
  email: string,
  referenceCode: string
): Promise<AdBookingRecord[]> {
  const cleanEmail = email.trim().toLowerCase();
  const cleanRef = referenceCode.trim().toUpperCase();
  const local = readLocalBookings().filter(
    (b) =>
      b.contactEmail?.toLowerCase() === cleanEmail &&
      b.referenceCode?.toUpperCase() === cleanRef
  );
  try {
    const res = await fetch(
      `/api/platform?action=ad-bookings&email=${encodeURIComponent(cleanEmail)}&ref=${encodeURIComponent(cleanRef)}`,
      { credentials: 'include' }
    );
    if (res.ok) {
      const data = await res.json();
      if (data?.ok && Array.isArray(data.bookings)) {
        return data.bookings.length > 0 ? data.bookings : local;
      }
    }
  } catch {
    // Fallback to local
  }
  return local;
}

export function getSavedLocalBookings(): AdBookingRecord[] {
  return readLocalBookings();
}

export async function updateAdvertiserBooking(payload: {
  id: string;
  contactEmail: string;
  referenceCode: string;
  status?: 'paused' | 'live' | 'pending_verification' | 'rejected';
  brandName?: string;
  tagline?: string;
  destinationUrl?: string;
  accentColor?: string;
  logoDataUrl?: string;
  durationDays?: number;
  endDate?: string;
  amountZar?: number;
}): Promise<{ ok: boolean; booking?: AdBookingRecord; error?: string }> {
  try {
    const res = await fetch('/api/platform?action=ad-booking-advertiser-update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (res.ok && data?.ok && data.booking) {
      const local = readLocalBookings();
      writeLocalBookings(local.map((b) => (b.id === payload.id ? data.booking : b)));
      return { ok: true, booking: data.booking };
    }
    return { ok: false, error: data?.error || 'Could not update your ad.' };
  } catch {
    return { ok: false, error: 'Network error updating your ad.' };
  }
}

export async function sendAdBookingMessage(payload: {
  id: string;
  text: string;
  contactEmail?: string;
  referenceCode?: string;
}): Promise<{ ok: boolean; booking?: AdBookingRecord; error?: string }> {
  try {
    const res = await fetch('/api/platform?action=ad-booking-message', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (res.ok && data?.ok && data.booking) {
      const local = readLocalBookings();
      writeLocalBookings(local.map((b) => (b.id === payload.id ? data.booking : b)));
      return { ok: true, booking: data.booking };
    }
    return { ok: false, error: data?.error || 'Could not send message.' };
  } catch {
    return { ok: false, error: 'Network error sending message.' };
  }
}

let liveAdsCache: { ts: number; adsEnabled: boolean; ads: LiveAdItem[] } | null = null;
const adSettingsListeners = new Set<(adsEnabled: boolean) => void>();

export function subscribeAdSettings(cb: (adsEnabled: boolean) => void): () => void {
  adSettingsListeners.add(cb);
  return () => {
    adSettingsListeners.delete(cb);
  };
}

export async function fetchLiveAdState(
  force = false
): Promise<{ adsEnabled: boolean; ads: LiveAdItem[] }> {
  if (!force && liveAdsCache && Date.now() - liveAdsCache.ts < 15000) {
    return { adsEnabled: liveAdsCache.adsEnabled, ads: liveAdsCache.ads };
  }
  try {
    const res = await fetch('/api/platform?action=ad-live', {
      credentials: 'include',
    });
    if (res.ok) {
      const data = await res.json();
      if (data?.ok) {
        const adsEnabled = data.adsEnabled !== false;
        const ads = Array.isArray(data.ads) ? data.ads : [];
        liveAdsCache = { ts: Date.now(), adsEnabled, ads };
        return { adsEnabled, ads };
      }
    }
  } catch {
    // fallback to local live ads
  }
  const fallbackAds = readLocalBookings()
    .filter((b) => b.status === 'live')
    .map((b) => ({
      id: b.id,
      spotId: b.spotId,
      spotIds: b.spotIds,
      brandName: b.brandName,
      tagline: b.tagline,
      destinationUrl: b.destinationUrl || '',
      accentColor: b.accentColor || '#10b981',
      logoDataUrl: b.logoDataUrl || '',
      logoBySpot: b.logoBySpot,
      goLiveDate: b.goLiveDate,
      endDate: b.endDate,
      views: Number(b.views) || 0,
      clicks: Number(b.clicks) || 0,
    }));
  return { adsEnabled: true, ads: fallbackAds };
}

export async function fetchLiveAds(force = false): Promise<LiveAdItem[]> {
  const state = await fetchLiveAdState(force);
  return state.adsEnabled ? state.ads : [];
}

export async function fetchAdSettings(): Promise<{ adsEnabled: boolean }> {
  try {
    const res = await fetch('/api/platform?action=ad-settings', {
      credentials: 'include',
    });
    if (res.ok) {
      const data = await res.json();
      if (data?.ok) {
        return { adsEnabled: data.adsEnabled !== false };
      }
    }
  } catch {
    // ignore
  }
  return { adsEnabled: true };
}

export async function saveAdminAdSettings(
  adsEnabled: boolean
): Promise<{ ok: boolean; adsEnabled: boolean; error?: string }> {
  try {
    const res = await fetch('/api/platform?action=ad-settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ adsEnabled }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.ok) {
      liveAdsCache = null;
      adSettingsListeners.forEach((cb) => cb(data.adsEnabled !== false));
      return { ok: true, adsEnabled: data.adsEnabled !== false };
    }
    return { ok: false, adsEnabled, error: data?.error || 'Could not save ad toggle.' };
  } catch {
    return { ok: false, adsEnabled, error: 'Network error saving ad toggle.' };
  }
}

export async function trackAdEvent(
  id: string,
  event: 'view' | 'click',
  spotId?: AdSpotId
): Promise<{ ok: boolean; views?: number; clicks?: number }> {
  try {
    const res = await fetch('/api/platform?action=ad-booking-track', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      keepalive: true,
      body: JSON.stringify(spotId ? { id, event, spotId } : { id, event }),
    });
    if (res.ok) {
      const data = await res.json();
      return { ok: true, views: data.views, clicks: data.clicks };
    }
  } catch {
    // ignore tracking errors
  }
  return { ok: false };
}
