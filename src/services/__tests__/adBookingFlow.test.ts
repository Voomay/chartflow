// @vitest-environment node
// @ts-nocheck
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createAdminSession,
  createFileAccountStore,
  createPlatformHandler,
  hashPassword,
} from '../../../server/platformAccounts.mjs';
import {
  calculateSpotPriceZar,
  calculateTotalPriceZar,
} from '../adPlacements';

const tempDirs: string[] = [];

async function makeTempDir() {
  const dir = await mkdtemp(path.join(tmpdir(), 'cr-ad-booking-test-'));
  tempDirs.push(dir);
  return dir;
}

function invokeHandler(
  handler: ReturnType<typeof createPlatformHandler>,
  {
    method = 'GET',
    url = '/api/platform?action=status',
    body,
    cookie = '',
  }: {
    method?: string;
    url?: string;
    body?: unknown;
    cookie?: string;
  }
) {
  return new Promise<{ status: number; json: any; cookies: string[] }>(
    (resolve, reject) => {
      const headers: Record<string, string> = {
        host: '127.0.0.1:3007',
        origin: 'http://127.0.0.1:3007',
      };
      if (cookie) headers.cookie = cookie;
      if (body !== undefined) headers['content-type'] = 'application/json';

      const req: any = {
        method,
        url,
        headers,
        body,
      };
      const resHeaders: Record<string, string | string[]> = {};
      const res: any = {
        statusCode: 200,
        setHeader(name: string, value: string | string[]) {
          resHeaders[name.toLowerCase()] = value;
        },
        end(raw: string) {
          const setCookie = resHeaders['set-cookie'];
          const cookies = Array.isArray(setCookie)
            ? setCookie
            : setCookie
            ? [setCookie]
            : [];
          try {
            resolve({
              status: this.statusCode,
              json: JSON.parse(raw || '{}'),
              cookies,
            });
          } catch (err) {
            reject(err);
          }
        },
      };
      Promise.resolve(handler(req, res)).catch(reject);
    }
  );
}

afterEach(async () => {
  while (tempDirs.length) {
    const dir = tempDirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

describe('Ad Booking, Admin Approval, Advertiser Portal, Support Chat & Analytics', () => {
  it('supports full lifecycle: business signup, admin approve/live/decline, two-way chat, links, and view/click tracking', async () => {
    const dir = await makeTempDir();
    const { writeFile } = await import('node:fs/promises');
    const adminPassword = 'AdminTestPassword!2026';
    await writeFile(
      path.join(dir, 'admin.json'),
      JSON.stringify({
        email: 'admin@chartreplay.co.za',
        passwordHash: hashPassword(adminPassword),
        sessionSecret: 'test-session-secret-0123456789abcdef',
      })
    );

    const store = createFileAccountStore(dir);
    const handler = createPlatformHandler({ store });

    // 1. Business creates an ad booking with destination link
    const createRes = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/platform?action=ad-booking',
      body: {
        booking: {
          spotId: 'in_chart',
          durationDays: 14,
          goLiveDate: '2026-12-01',
          endDate: '2026-12-14',
          brandName: 'Cape Prop Capital',
          tagline: 'ZAR Funded Accounts',
          destinationUrl: 'https://capeprop.co.za',
          accentColor: '#10b981',
          contactName: 'Thabo',
          contactEmail: 'thabo@capeprop.co.za',
          referenceCode: 'CR-AD-991122',
          amountZar: 2400,
        },
      },
    });
    expect(createRes.status).toBe(201);
    expect(createRes.json.ok).toBe(true);
    const bookingId = createRes.json.booking.id;
    expect(createRes.json.booking.status).toBe('pending_verification');
    expect(createRes.json.booking.destinationUrl).toBe('https://capeprop.co.za');

    // 2. Business looks up their ad on Advertiser Portal
    const portalLookup = await invokeHandler(handler, {
      method: 'GET',
      url: '/api/platform?action=ad-bookings&email=thabo@capeprop.co.za&ref=CR-AD-991122',
    });
    expect(portalLookup.status).toBe(200);
    expect(portalLookup.json.bookings).toHaveLength(1);
    expect(portalLookup.json.bookings[0].brandName).toBe('Cape Prop Capital');

    // 3. Business sends support chat message to Admin
    const bizMsg = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/platform?action=ad-booking-message',
      body: {
        id: bookingId,
        contactEmail: 'thabo@capeprop.co.za',
        referenceCode: 'CR-AD-991122',
        text: 'Hi Admin, can we go live on Dec 1?',
      },
    });
    expect(bizMsg.status).toBe(200);
    expect(bizMsg.json.booking.messages).toHaveLength(1);
    expect(bizMsg.json.booking.messages[0].sender).toBe('advertiser');

    // 4. Admin views all ad signups
    const adminConfig = {
      email: 'admin@chartreplay.co.za',
      passwordHash: hashPassword(adminPassword),
      sessionSecret: 'test-session-secret-0123456789abcdef',
    };
    const adminCookie = `chart_replay_admin=${createAdminSession(adminConfig, Date.now())}`;

    const adminList = await invokeHandler(handler, {
      method: 'GET',
      url: '/api/platform?action=ad-bookings',
      cookie: adminCookie,
    });
    expect(adminList.status).toBe(200);
    expect(adminList.json.bookings).toHaveLength(1);
    expect(adminList.json.bookings[0].contactEmail).toBe('thabo@capeprop.co.za');

    // 5. Admin replies in Support Chat
    const adminMsg = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/platform?action=ad-booking-message',
      cookie: adminCookie,
      body: {
        id: bookingId,
        text: 'Confirmed! Your ad is approved and going live now.',
      },
    });
    expect(adminMsg.status).toBe(200);
    expect(adminMsg.json.booking.messages).toHaveLength(2);
    expect(adminMsg.json.booking.messages[1].sender).toBe('admin');

    // 6. Admin approves and sets ad LIVE
    const approveRes = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/platform?action=ad-booking-admin-update',
      cookie: adminCookie,
      body: { id: bookingId, status: 'approved' },
    });
    expect(approveRes.json.booking.status).toBe('approved');

    const liveRes = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/platform?action=ad-booking-admin-update',
      cookie: adminCookie,
      body: { id: bookingId, status: 'live' },
    });
    expect(liveRes.json.booking.status).toBe('live');

    // 7. Live ad feed shows 1 live ad with destinationUrl
    const liveFeed = await invokeHandler(handler, {
      method: 'GET',
      url: '/api/platform?action=ad-live',
    });
    expect(liveFeed.status).toBe(200);
    expect(liveFeed.json.ads).toHaveLength(1);
    expect(liveFeed.json.ads[0].destinationUrl).toBe('https://capeprop.co.za');

    // 8. Track views and clicks
    await invokeHandler(handler, {
      method: 'POST',
      url: '/api/platform?action=ad-booking-track',
      body: { id: bookingId, event: 'view' },
    });
    await invokeHandler(handler, {
      method: 'POST',
      url: '/api/platform?action=ad-booking-track',
      body: { id: bookingId, event: 'view' },
    });
    const clickRes = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/platform?action=ad-booking-track',
      body: { id: bookingId, event: 'click' },
    });
    expect(clickRes.status).toBe(200);
    expect(clickRes.json.views).toBe(2);
    expect(clickRes.json.clicks).toBe(1);

    // 9. Company pauses, renews, and updates artwork/copy
    const bizUpdate = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/platform?action=ad-booking-advertiser-update',
      body: {
        id: bookingId,
        contactEmail: 'thabo@capeprop.co.za',
        referenceCode: 'CR-AD-991122',
        status: 'paused',
        tagline: 'Updated ZAR Funded Accounts',
        durationDays: 21,
        endDate: '2026-12-21',
      },
    });
    expect(bizUpdate.status).toBe(200);
    expect(bizUpdate.json.booking.status).toBe('paused');
    expect(bizUpdate.json.booking.tagline).toBe('Updated ZAR Funded Accounts');
    expect(bizUpdate.json.booking.endDate).toBe('2026-12-21');
  });

  it('enforces ZAR pricing rules and per-placement date locking once approved', async () => {
    expect(calculateSpotPriceZar('in_chart', 4)).toBe(1650);
    expect(calculateSpotPriceZar('in_chart', 5)).toBe(2000);
    expect(calculateSpotPriceZar('in_chart', 2)).toBe(900);
    expect(calculateSpotPriceZar('chart_loader', 4)).toBe(2650);
    expect(calculateTotalPriceZar(['chart_loader', 'in_chart'], 4)).toBe(4300);

    const dir = await makeTempDir();
    const { writeFile } = await import('node:fs/promises');
    const adminPassword = 'AdminTestPassword!2026';
    await writeFile(
      path.join(dir, 'admin.json'),
      JSON.stringify({
        email: 'admin@chartreplay.co.za',
        passwordHash: hashPassword(adminPassword),
        sessionSecret: 'test-session-secret-0123456789abcdef',
      })
    );
    const store = createFileAccountStore(dir);
    const handler = createPlatformHandler({ store });
    const adminCookie = `chart_replay_admin=${createAdminSession(
      {
        email: 'admin@chartreplay.co.za',
        passwordHash: hashPassword(adminPassword),
        sessionSecret: 'test-session-secret-0123456789abcdef',
      },
      Date.now()
    )}`;

    const first = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/platform?action=ad-booking',
      body: {
        booking: {
          spotId: 'in_chart',
          spotIds: ['in_chart'],
          durationDays: 4,
          goLiveDate: '2026-12-01',
          endDate: '2026-12-04',
          brandName: 'First Co',
          contactEmail: 'first@co.za',
          referenceCode: 'CR-AD-100001',
          amountZar: 1650,
        },
      },
    });
    expect(first.status).toBe(201);

    // Approve first booking -> locks 2026-12-01..2026-12-04 for 'in_chart'
    const approved = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/platform?action=ad-booking-admin-update',
      cookie: adminCookie,
      body: { id: first.json.booking.id, status: 'approved' },
    });
    expect(approved.status).toBe(200);

    // Same placement & overlapping date -> 409 Conflict
    const conflict = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/platform?action=ad-booking',
      body: {
        booking: {
          spotId: 'in_chart',
          spotIds: ['in_chart'],
          durationDays: 4,
          goLiveDate: '2026-12-03',
          endDate: '2026-12-06',
          brandName: 'Second Co',
          contactEmail: 'second@co.za',
          referenceCode: 'CR-AD-100002',
          amountZar: 1650,
        },
      },
    });
    expect(conflict.status).toBe(409);

    // Different open placement on the same date -> 201 Created!
    const openOtherSpot = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/platform?action=ad-booking',
      body: {
        booking: {
          spotId: 'dashboard_strip',
          spotIds: ['dashboard_strip'],
          durationDays: 4,
          goLiveDate: '2026-12-03',
          endDate: '2026-12-06',
          brandName: 'Second Co',
          contactEmail: 'second@co.za',
          referenceCode: 'CR-AD-100003',
          amountZar: 1650,
        },
      },
    });
    expect(openOtherSpot.status).toBe(201);

    // Global Admin On/Off Advertisement Toggle
    const toggleOff = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/platform?action=ad-settings',
      cookie: adminCookie,
      body: { adsEnabled: false },
    });
    expect(toggleOff.status).toBe(200);
    expect(toggleOff.json.adsEnabled).toBe(false);

    const liveWhenOff = await invokeHandler(handler, {
      method: 'GET',
      url: '/api/platform?action=ad-live',
    });
    expect(liveWhenOff.json.adsEnabled).toBe(false);
    expect(liveWhenOff.json.ads).toHaveLength(0);

    const toggleOn = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/platform?action=ad-settings',
      cookie: adminCookie,
      body: { adsEnabled: true },
    });
    expect(toggleOn.status).toBe(200);
    expect(toggleOn.json.adsEnabled).toBe(true);
  });
});
