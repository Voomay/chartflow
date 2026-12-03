import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { createDefaultSessionsForUser } from '../storageAndAnalytics';
import { createLivePaperSession } from '../livePaperTrading';
import {
  validateAndPlaceOrder,
  evaluateSessionAt1mTimestamp,
  computeLiveSessionMetrics,
} from '../simulationEngine';
import { TradingSession } from '../../types/trading';

const now = Date.parse('2026-10-22T10:00:00Z') / 1000;

function makeLiveAccount(startingBalance = 5000, marginStopOutPct = 50): TradingSession {
  const base = createDefaultSessionsForUser('test-user')[0];
  const session = createLivePaperSession(
    {
      ...base,
      startingBalance,
      moreOptions: {
        ...base.moreOptions,
        leverage: 100,
        marginStopOutPct,
        commissionPerLotUsd: 0,
      },
    },
    now
  );
  session.activeAsset = 'XAUUSD';
  session.assets = ['XAUUSD'];
  session.liveQuotes = {
    XAUUSD: { price: 2000, time: now, receivedAt: now },
  };
  return session;
}

beforeEach(() => vi.spyOn(Date, 'now').mockReturnValue(now * 1000));
afterEach(() => {
  vi.restoreAllMocks();
});

describe('Margin Stop-Out & Negative Balance Protection', () => {
  it('closes an open trade at the margin stop-out floor instead of letting loss exceed account balance', () => {
    // $5,000 balance, 1 lot XAUUSD LONG at 2000 (1:100 leverage => ~$2,000 used margin, 50% stop-out => ~$1,000 floor)
    const session = makeLiveAccount(5000, 50);
    const placed = validateAndPlaceOrder(session, {
      symbol: 'XAUUSD',
      side: 'LONG',
      orderSubType: 'MARKET',
      lotSize: 1,
      stopLoss: 0,
      takeProfit: 0,
    });
    expect(placed.ok, placed.error).toBe(true);

    const expectedFloor = Number(
      (computeLiveSessionMetrics(placed.session).usedMargin * 0.5).toFixed(2)
    );

    // Price crashes by $200 (-$20,000 raw floating loss on 1 lot)
    const crashedSession: TradingSession = {
      ...placed.session,
      liveQuotes: {
        XAUUSD: { price: 1800, time: now + 60, receivedAt: now + 60 },
      },
    };
    vi.spyOn(Date, 'now').mockReturnValue((now + 60) * 1000);

    const outcome = evaluateSessionAt1mTimestamp(crashedSession, now + 60);
    expect(outcome.closedTrades).toHaveLength(1);
    expect(outcome.closedTrades[0].reason).toBe('BREACH');
    expect(outcome.closedTrades[0].position.status).toBe('CLOSED_BREACH');

    const metrics = computeLiveSessionMetrics(outcome.session);
    expect((outcome.session.positions ?? []).filter((p) => p.status === 'OPEN')).toHaveLength(0);
    expect(metrics.currentBalance).toBeGreaterThanOrEqual(0);
    // Stop-out floor is 50% of usedMargin (~$1,000), so balance stops at floor rather than -$15,000
    expect(metrics.currentBalance).toBeCloseTo(expectedFloor, 0);
    expect(metrics.currentEquity).toBeCloseTo(expectedFloor, 0);
  });

  it('enforces Negative Balance Protection (balance >= 0) even when marginStopOutPct is 0', () => {
    const session = makeLiveAccount(5000, 0);
    const placed = validateAndPlaceOrder(session, {
      symbol: 'XAUUSD',
      side: 'LONG',
      orderSubType: 'MARKET',
      lotSize: 1,
      stopLoss: 0,
      takeProfit: 0,
    });
    expect(placed.ok, placed.error).toBe(true);

    // Price crashes by $200 (-$20,000 raw loss on 1 lot)
    const crashedSession: TradingSession = {
      ...placed.session,
      liveQuotes: {
        XAUUSD: { price: 1800, time: now + 60, receivedAt: now + 60 },
      },
    };
    vi.spyOn(Date, 'now').mockReturnValue((now + 60) * 1000);

    const outcome = evaluateSessionAt1mTimestamp(crashedSession, now + 60);
    expect(outcome.closedTrades).toHaveLength(1);
    expect(outcome.closedTrades[0].position.status).toBe('CLOSED_BREACH');

    const metrics = computeLiveSessionMetrics(outcome.session);
    expect((outcome.session.positions ?? []).filter((p) => p.status === 'OPEN')).toHaveLength(0);
    expect(metrics.currentBalance).toBe(0);
    expect(metrics.currentEquity).toBe(0);
  });

  it('closes the worst-losing position first when multiple positions are open', () => {
    const session = makeLiveAccount(5000, 50);
    // Position 1: 0.2 lot LONG (~$400 margin)
    const p1 = validateAndPlaceOrder(session, {
      symbol: 'XAUUSD',
      side: 'LONG',
      orderSubType: 'MARKET',
      lotSize: 0.2,
      stopLoss: 0,
      takeProfit: 0,
    });
    expect(p1.ok, p1.error).toBe(true);

    // Position 2: 1.0 lot LONG (~$2,000 margin)
    const p2 = validateAndPlaceOrder(p1.session, {
      symbol: 'XAUUSD',
      side: 'LONG',
      orderSubType: 'MARKET',
      lotSize: 1,
      stopLoss: 0,
      takeProfit: 0,
    });
    expect(p2.ok, p2.error).toBe(true);

    // Price drops $35 -> 1.0 lot loses ~$3,500, 0.2 lot loses ~$700; total used margin ~$2,400, floor ~$1,200
    // Total equity = 5000 - 4200 = $800 <= $1,200 -> closes 1.0-lot position first!
    const droppedSession: TradingSession = {
      ...p2.session,
      liveQuotes: {
        XAUUSD: { price: 1965, time: now + 60, receivedAt: now + 60 },
      },
    };
    vi.spyOn(Date, 'now').mockReturnValue((now + 60) * 1000);

    const outcome = evaluateSessionAt1mTimestamp(droppedSession, now + 60);
    expect(outcome.closedTrades).toHaveLength(1);
    expect(outcome.closedTrades[0].position.lotSize).toBe(1);
    expect(outcome.closedTrades[0].position.status).toBe('CLOSED_BREACH');

    const metrics = computeLiveSessionMetrics(outcome.session);
    expect((outcome.session.positions ?? []).filter((p) => p.status === 'OPEN')).toHaveLength(1);
    expect(metrics.currentBalance).toBeGreaterThan(0);
    expect(metrics.currentEquity).toBeGreaterThan(0);
  });
});
