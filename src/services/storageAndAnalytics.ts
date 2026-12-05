import {computeTradeStreaks} from './tradeStreaks';
import {
  deleteAllUserSupabaseData,
  deleteUserSessionFromSupabase,
  deleteUserStrategyFromSupabase,
  hasSqlInjectionPattern,
  isSafeEmailFormat,
  isUntouchedStarterSession,
  syncCustomRuleProfilesToSupabase,
  syncUserAccountToSupabase,
  syncUserPreferencesToSupabase,
  syncUserSessionsToSupabase,
  syncUserStrategiesToSupabase,
  syncUserStrategyNotesToSupabase,
} from './supabaseClient';
export { hasSqlInjectionPattern, isSafeEmailFormat };
import {
  AccountCurrency,
  BacktestPosition,
  BacktestSessionMode,
  CustomRuleProfile,
  InstrumentSymbol,
  PropFirmRules,
  StrategyRecord,
  ThemeMode,
  TradingSession,
} from '../types/trading';
import {
  computeAuthoritativeRealizedPnl,
  computeLiveSessionMetrics,
  convertBetweenAccountCurrencies,
  createInitialChallengeState,
  formatMoney,
  getEffectiveInstrumentSpec,
} from './simulationEngine';

export interface RegisteredUser {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  authSource?:'server'|'local';
  loginCount?:number;
  lastLoginAt?:string;
  plan: 'FREE_FOREVER';
  joinedAt: string;
}

const USERS_REGISTRY_KEY = 'aurum_replay_users_registry_v2';
const CURRENT_USER_KEY = 'aurum_replay_active_user_v2';

const memoryStorage = new Map<string, string>();

function isTestEnvironment(): boolean {
  const env = (import.meta as { env?: Record<string, string | undefined> }).env || {};
  return env.MODE === 'test' || Boolean(env.VITEST);
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  key(index: number): string | null;
  readonly length: number;
}

const memoryStorageAdapter: StorageLike = {
  getItem: (key: string) => memoryStorage.get(key) ?? null,
  setItem: (key: string, value: string) => {
    memoryStorage.set(key, value);
  },
  removeItem: (key: string) => {
    memoryStorage.delete(key);
  },
  key: (index: number) => Array.from(memoryStorage.keys())[index] ?? null,
  get length() {
    return memoryStorage.size;
  },
};

function runtimeStorage(): StorageLike {
  if (isTestEnvironment()) {
    try {
      if (typeof localStorage !== 'undefined' && localStorage !== null) {
        return localStorage;
      }
    } catch {
      // ignore and fall back to memoryStorageAdapter
    }
  }
  return memoryStorageAdapter;
}

/**
 * Purges all browser localStorage and sessionStorage keys so that DevTools -> Application -> Storage
 * stays completely empty and no user emails, IDs, sessions, strategies, notes, or sponsorship payloads
 * are ever exposed in browser storage.
 */
export function purgeBrowserSensitiveStorage(): void {
  if (isTestEnvironment()) return;
  for (const store of [
    typeof localStorage !== 'undefined' ? localStorage : null,
    typeof sessionStorage !== 'undefined' ? sessionStorage : null,
  ]) {
    if (!store) continue;
    try {
      store.clear?.();
    } catch {
      // ignore
    }
    try {
      const keys: string[] = [];
      for (let i = 0; i < store.length; i++) {
        const k = store.key(i);
        if (k) keys.push(k);
      }
      for (const k of keys) {
        store.removeItem(k);
      }
    } catch {
      // ignore
    }
  }
}

purgeBrowserSensitiveStorage();

function simpleHash(password: string): string {
  let h = 5381;
  for (let i = 0; i < password.length; i++) {
    h = (h * 33) ^ password.charCodeAt(i);
  }
  return `h_${(h >>> 0).toString(16)}_${password.length}`;
}

export function getRegisteredUsers(): RegisteredUser[] {
  const store = runtimeStorage();
  try {
    const raw = store.getItem(USERS_REGISTRY_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // ignore
  }
  const defaultUser: RegisteredUser = {
    id: 'user-demo-trader',
    name: 'Alex Mercer',
    email: 'trader@chartflow.io',
    passwordHash: '',
    plan: 'FREE_FOREVER',
    joinedAt: '2026-10-01',
  };
  try {
    store.setItem(USERS_REGISTRY_KEY, JSON.stringify([defaultUser]));
  } catch {
    // ignore
  }
  return [defaultUser];
}

export const LOGIN_MAX_ATTEMPTS = 3;
export const LOGIN_LOCKOUT_DURATION_MS = 30 * 1000;
const LOGIN_LOCKOUT_STORAGE_KEY = 'aurum_replay_login_lockout_v1';

export interface LoginLockoutStatus {
  locked: boolean;
  lockedUntil: number;
  retryAfterSeconds: number;
  failedAttempts: number;
  remainingAttempts: number;
}

interface StoredLockoutEntry {
  fails: number;
  lockedUntil: number;
  lastFailAt: number;
}

function readLockoutMap(): Record<string, StoredLockoutEntry> {
  const store = runtimeStorage();
  try {
    const raw = store.getItem(LOGIN_LOCKOUT_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeLockoutMap(map: Record<string, StoredLockoutEntry>): void {
  const store = runtimeStorage();
  try {
    store.setItem(LOGIN_LOCKOUT_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

export function getLoginLockoutStatus(
  email?: string,
  nowMs: number = Date.now()
): LoginLockoutStatus {
  const map = readLockoutMap();
  const cleanEmail = (email || '').trim().toLowerCase();
  const keys = ['__client__', ...(cleanEmail ? [`email:${cleanEmail}`] : [])];
  let maxLockedUntil = 0;
  let maxFails = 0;
  let dirty = false;

  for (const [k, entry] of Object.entries(map)) {
    if (!entry) continue;
    if (
      (entry.lockedUntil && entry.lockedUntil <= nowMs) ||
      (!entry.lockedUntil && nowMs - (entry.lastFailAt || 0) > 15 * 60 * 1000)
    ) {
      delete map[k];
      dirty = true;
    }
  }
  if (dirty) writeLockoutMap(map);

  for (const k of keys) {
    const entry = map[k];
    if (!entry) continue;
    if (entry.lockedUntil > nowMs && entry.lockedUntil > maxLockedUntil) {
      maxLockedUntil = entry.lockedUntil;
    }
    if (entry.fails > maxFails) {
      maxFails = entry.fails;
    }
  }

  if (maxLockedUntil > nowMs) {
    const retryAfterSeconds = Math.max(1, Math.ceil((maxLockedUntil - nowMs) / 1000));
    return {
      locked: true,
      lockedUntil: maxLockedUntil,
      retryAfterSeconds,
      failedAttempts: LOGIN_MAX_ATTEMPTS,
      remainingAttempts: 0,
    };
  }

  return {
    locked: false,
    lockedUntil: 0,
    retryAfterSeconds: 0,
    failedAttempts: maxFails,
    remainingAttempts: Math.max(0, LOGIN_MAX_ATTEMPTS - maxFails),
  };
}

export function recordClientLoginFailure(
  email?: string,
  nowMs: number = Date.now()
): LoginLockoutStatus {
  const map = readLockoutMap();
  const cleanEmail = (email || '').trim().toLowerCase();
  const keys = ['__client__', ...(cleanEmail ? [`email:${cleanEmail}`] : [])];
  let maxFails = 0;
  let maxLockedUntil = 0;

  for (const k of keys) {
    const prev = map[k];
    const activePrev =
      prev &&
      (!prev.lockedUntil || prev.lockedUntil > nowMs) &&
      nowMs - (prev.lastFailAt || 0) <= 15 * 60 * 1000
        ? prev.fails
        : 0;
    const fails = activePrev + 1;
    const lockedUntil = fails >= LOGIN_MAX_ATTEMPTS ? nowMs + LOGIN_LOCKOUT_DURATION_MS : 0;
    map[k] = { fails, lockedUntil, lastFailAt: nowMs };
    if (fails > maxFails) maxFails = fails;
    if (lockedUntil > maxLockedUntil) maxLockedUntil = lockedUntil;
  }

  writeLockoutMap(map);

  if (maxLockedUntil > nowMs) {
    const retryAfterSeconds = Math.max(1, Math.ceil((maxLockedUntil - nowMs) / 1000));
    return {
      locked: true,
      lockedUntil: maxLockedUntil,
      retryAfterSeconds,
      failedAttempts: maxFails,
      remainingAttempts: 0,
    };
  }

  return {
    locked: false,
    lockedUntil: 0,
    retryAfterSeconds: 0,
    failedAttempts: maxFails,
    remainingAttempts: Math.max(0, LOGIN_MAX_ATTEMPTS - maxFails),
  };
}

export function syncClientLoginLockout(
  lockedUntil: number,
  email?: string,
  nowMs: number = Date.now()
): void {
  if (!lockedUntil || lockedUntil <= nowMs) return;
  const map = readLockoutMap();
  const cleanEmail = (email || '').trim().toLowerCase();
  const keys = ['__client__', ...(cleanEmail ? [`email:${cleanEmail}`] : [])];
  for (const k of keys) {
    map[k] = {
      fails: LOGIN_MAX_ATTEMPTS,
      lockedUntil,
      lastFailAt: nowMs,
    };
  }
  writeLockoutMap(map);
}

export function clearClientLoginLockout(email?: string): void {
  const map = readLockoutMap();
  const cleanEmail = (email || '').trim().toLowerCase();
  delete map['__client__'];
  if (cleanEmail) {
    delete map[`email:${cleanEmail}`];
  }
  writeLockoutMap(map);
}

export function registerUserAccount(
  name: string,
  email: string,
  password: string
): { ok: boolean; error?: string; user?: RegisteredUser } {
  const cleanEmail = email.trim().toLowerCase();
  const cleanName = name.trim();
  if (
    hasSqlInjectionPattern(name) ||
    hasSqlInjectionPattern(email) ||
    hasSqlInjectionPattern(password)
  ) {
    return {
      ok: false,
      error: 'Invalid input detected. SQL or script expressions are not allowed.',
    };
  }
  if (!cleanName || cleanName.length > 80) {
    return { ok: false, error: 'Please enter your full name or trader alias.' };
  }
  if (!cleanEmail || !isSafeEmailFormat(cleanEmail)) {
    return { ok: false, error: 'Please enter a valid email address.' };
  }
  if (password.length < 4 || password.length > 256) {
    return { ok: false, error: 'Password must be at least 4 characters long.' };
  }

  const users = getRegisteredUsers();
  if (users.some((u) => u.email.toLowerCase() === cleanEmail)) {
    return {
      ok: false,
      error: 'An account with this email already exists. Please sign in or reset your password.',
    };
  }

  const newUser: RegisteredUser = {
    id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    email: cleanEmail,
    passwordHash: simpleHash(password),
    plan: 'FREE_FOREVER',
    joinedAt: new Date().toISOString(),
    authSource:'local',
    loginCount:1,
    lastLoginAt:new Date().toISOString(),
  };

  const next = [...users, newUser];
  const store = runtimeStorage();
  try {
    store.setItem(USERS_REGISTRY_KEY, JSON.stringify(next));
    store.setItem(CURRENT_USER_KEY, JSON.stringify({ ...newUser, passwordHash: '' }));
  } catch {
    // ignore
  }
  purgeBrowserSensitiveStorage();
  void syncUserAccountToSupabase(newUser);
  return { ok: true, user: newUser };
}

export function authenticateUserAccount(
  email: string,
  password: string,
  nowMs: number = Date.now()
): {
  ok: boolean;
  error?: string;
  user?: RegisteredUser;
  lockedOut?: boolean;
  lockedUntil?: number;
  retryAfterSeconds?: number;
  remainingAttempts?: number;
} {
  const cleanEmail = email.trim().toLowerCase();
  const currentLock = getLoginLockoutStatus(cleanEmail, nowMs);
  if (currentLock.locked) {
    return {
      ok: false,
      lockedOut: true,
      lockedUntil: currentLock.lockedUntil,
      retryAfterSeconds: currentLock.retryAfterSeconds,
      remainingAttempts: 0,
      error: `Too many failed login attempts (${LOGIN_MAX_ATTEMPTS}/${LOGIN_MAX_ATTEMPTS}). Account login is locked for ${currentLock.retryAfterSeconds} seconds — please wait before trying again.`,
    };
  }

  if (hasSqlInjectionPattern(email) || hasSqlInjectionPattern(password)) {
    const failState = recordClientLoginFailure(cleanEmail, nowMs);
    if (failState.locked) {
      return {
        ok: false,
        lockedOut: true,
        lockedUntil: failState.lockedUntil,
        retryAfterSeconds: failState.retryAfterSeconds,
        remainingAttempts: 0,
        error: `Too many failed login attempts (${LOGIN_MAX_ATTEMPTS}/${LOGIN_MAX_ATTEMPTS}). Account login is locked for ${failState.retryAfterSeconds} seconds — please wait before trying again.`,
      };
    }
    return {
      ok: false,
      lockedOut: false,
      remainingAttempts: failState.remainingAttempts,
      error: `Invalid input detected. SQL or script expressions are not allowed. (${failState.remainingAttempts} ${failState.remainingAttempts === 1 ? 'attempt' : 'attempts'} remaining before 30s lockout)`,
    };
  }

  if (!cleanEmail || !isSafeEmailFormat(cleanEmail)) {
    return { ok: false, error: 'Please enter a valid email address.' };
  }
  if (!password) {
    return { ok: false, error: 'Please enter your password.' };
  }

  const users = getRegisteredUsers();
  const found = users.find((u) => u.email.toLowerCase() === cleanEmail);
  if (!found) {
    const failState = recordClientLoginFailure(cleanEmail, nowMs);
    if (failState.locked) {
      return {
        ok: false,
        lockedOut: true,
        lockedUntil: failState.lockedUntil,
        retryAfterSeconds: failState.retryAfterSeconds,
        remainingAttempts: 0,
        error: `Too many failed login attempts (${LOGIN_MAX_ATTEMPTS}/${LOGIN_MAX_ATTEMPTS}). Account login is locked for ${failState.retryAfterSeconds} seconds — please wait before trying again.`,
      };
    }
    return {
      ok: false,
      lockedOut: false,
      remainingAttempts: failState.remainingAttempts,
      error: `No account found for this email address. (${failState.remainingAttempts} ${failState.remainingAttempts === 1 ? 'attempt' : 'attempts'} remaining before 30s lockout)`,
    };
  }

  const expectedHash = cleanEmail === 'trader@chartflow.io' && !found.passwordHash ? simpleHash('demo1234') : found.passwordHash;
  if (expectedHash !== simpleHash(password)) {
    const failState = recordClientLoginFailure(cleanEmail, nowMs);
    if (failState.locked) {
      return {
        ok: false,
        lockedOut: true,
        lockedUntil: failState.lockedUntil,
        retryAfterSeconds: failState.retryAfterSeconds,
        remainingAttempts: 0,
        error: `Too many failed login attempts (${LOGIN_MAX_ATTEMPTS}/${LOGIN_MAX_ATTEMPTS}). Account login is locked for ${failState.retryAfterSeconds} seconds — please wait before trying again.`,
      };
    }
    return {
      ok: false,
      lockedOut: false,
      remainingAttempts: failState.remainingAttempts,
      error: `Incorrect password. (${failState.remainingAttempts} ${failState.remainingAttempts === 1 ? 'attempt' : 'attempts'} remaining before 30s lockout)`,
    };
  }

  clearClientLoginLockout(cleanEmail);
  const updated={...found,passwordHash:found.authSource==='server'||cleanEmail==='trader@chartflow.io'?'':found.passwordHash,loginCount:(found.loginCount||0)+1,lastLoginAt:new Date().toISOString()};
  const store = runtimeStorage();
  try {
    store.setItem(USERS_REGISTRY_KEY,JSON.stringify(users.map(user=>user.id===found.id?updated:user)));
    store.setItem(CURRENT_USER_KEY, JSON.stringify({...updated, passwordHash: ''}));
  } catch {
    // ignore
  }
  purgeBrowserSensitiveStorage();
  void syncUserAccountToSupabase(updated);
  return { ok: true, user: updated };
}

export function resetUserPassword(
  email: string,
  newPassword: string
): { ok: boolean; error?: string; user?: RegisteredUser } {
  const cleanEmail = email.trim().toLowerCase();
  if (hasSqlInjectionPattern(email) || hasSqlInjectionPattern(newPassword)) {
    return { ok: false, error: 'Invalid input detected. SQL or script expressions are not allowed.' };
  }
  if (!cleanEmail || !isSafeEmailFormat(cleanEmail)) {
    return { ok: false, error: 'Please enter a valid email address.' };
  }
  if (newPassword.length < 4 || newPassword.length > 256) {
    return { ok: false, error: 'New password must be at least 4 characters long.' };
  }

  const users = getRegisteredUsers();
  const idx = users.findIndex((u) => u.email.toLowerCase() === cleanEmail);
  if (idx === -1) {
    return { ok: false, error: 'No registered account found with that email address.' };
  }

  if(users[idx].authSource==='server')return {ok:false,error:'For this server account, contact info@chartreplay.co.za for password recovery.'};
  const updatedUser: RegisteredUser = {
    ...users[idx],
    passwordHash: simpleHash(newPassword),
  };
  const next = [...users];
  next[idx] = updatedUser;

  const store = runtimeStorage();
  try {
    store.setItem(USERS_REGISTRY_KEY, JSON.stringify(next));
    store.setItem(CURRENT_USER_KEY, JSON.stringify({ ...updatedUser, passwordHash: '' }));
  } catch {
    // ignore
  }
  purgeBrowserSensitiveStorage();
  void syncUserAccountToSupabase(updatedUser);
  return { ok: true, user: updatedUser };
}

export function getActiveLoggedInUser(): RegisteredUser | null {
  purgeBrowserSensitiveStorage();
  const store = runtimeStorage();
  try {
    const raw = store.getItem(CURRENT_USER_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore
  }
  return null;
}

export function setActiveLoggedInUser(user: RegisteredUser | null): void {
  purgeBrowserSensitiveStorage();
  const store = runtimeStorage();
  try {
    if (user) {
      store.setItem(CURRENT_USER_KEY, JSON.stringify({ ...user, passwordHash: '' }));
    } else {
      store.removeItem(CURRENT_USER_KEY);
      void fetch('/api/platform?action=user-logout',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}',credentials:'same-origin'}).catch(()=>{});
    }
  } catch {
    // ignore
  }
}

function getUserScopePrefix(userIdOrEmail?: string): string {
  const clean = (userIdOrEmail || 'guest').toLowerCase().replace(/[^a-z0-9]/g, '_');
  return `aurum_u_${clean}`;
}

export function createDefaultSessionsForUser(userId: string): TradingSession[] {
  const startTs = Math.floor(Date.parse('2026-10-01T00:00:00Z') / 1000);
  const endTs = Math.floor(Date.parse('2026-10-20T23:59:00Z') / 1000);
  const replayStartTs = Math.floor(Date.parse('2026-10-05T08:00:00Z') / 1000);
  const slug =
    (userId.split('@')[0] || userId)
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 12) || 'trader';

  const normalRules: PropFirmRules = {
    presetId: 'FTMO',
    firmName: 'FTMO (Example)',
    isExamplePreset: true,
    challengePhase: 'PHASE_1',
    profitTargetPct: 10,
    maxDailyDrawdownPct: 5,
    maxTotalDrawdownPct: 10,
    drawdownType: 'STATIC',
    calculationBasis: 'EQUITY',
    minTradingDaysEnabled: true,
    minTradingDays: 4,
    maxDurationEnabled: true,
    maxDurationDays: 30,
    dailyResetTimezone: 'UTC',
    dailyResetTime: '00:00',
    mandatoryStopLoss: false,
    terminalPositionPolicy: 'CLOSE_ALL',
  };

  const session1: TradingSession = {
    id: `session-normal-${slug}`,
    userId,
    name: 'XAUUSD NY Killzone Backtest',
    description: 'Normal historical backtest on Spot Gold and major FX pairs during London/NY sessions.',
    mode: 'BACKTESTING',
    startingBalance: 100000,
    accountCurrency: 'USD',
    strategyName: 'ICT Silver Bullet (NY Open)',
    strategyDescription: 'Wait for London or NY liquidity sweep of session high/low, then enter on 15m/5m Fair Value Gap with 1:2R target.',
    assets: ['XAUUSD', 'EURUSD', 'NAS100'],
    activeAsset: 'XAUUSD',
    activeTimeframe: '15m',
    startDate: '2026-10-01',
    endDate: '2026-10-20',
    replayStartTime: '08:00',
    displayTimezone: 'Africa/Johannesburg',
    autoUpdateEndDate: false,
    chartLayout: 'SINGLE',
    smoothCandles: false,
    chartingEngine: 'LEGACY',
    propFirmRules: normalRules,
    moreOptions: {
      spreadMode: 'DEFAULT',
      customSpreadPips: 1.2,
      commissionPerLotUsd: 3.5,
      leverage: 100,
      marginStopOutPct: 50,
      allowHedging: true,
      slippagePips: 0,
    },
    createdAt: '2026-10-20T08:00:00.000Z',
    updatedAt: '2026-10-20T08:00:00.000Z',
    status: 'ACTIVE',
    replayTimestamp: replayStartTs,
    startTimestamp: startTs,
    endTimestamp: endTs,
    realizedPnL: 0,
    positions: [],
    orders: [],
    fills: [],
    tradeEvents: [],
    equitySnapshots: [],
    replayCheckpoints: [],
  };

  const propRules: PropFirmRules = {
    presetId: 'FTMO',
    firmName: 'FTMO Challenge (Example)',
    isExamplePreset: true,
    challengePhase: 'PHASE_1',
    profitTargetPct: 10,
    maxDailyDrawdownPct: 5,
    maxTotalDrawdownPct: 10,
    drawdownType: 'STATIC',
    calculationBasis: 'EQUITY',
    minTradingDaysEnabled: true,
    minTradingDays: 4,
    maxDurationEnabled: true,
    maxDurationDays: 30,
    dailyResetTimezone: 'UTC',
    dailyResetTime: '00:00',
    mandatoryStopLoss: true,
    terminalPositionPolicy: 'CLOSE_ALL',
  };

  const session2: TradingSession = {
    id: `session-prop-${slug}`,
    userId,
    name: 'FTMO $100K Phase 1 Evaluation',
    description: '1-Step / Phase 1 Prop Firm Challenge with Equity-based 5% daily loss and 10% static overall drawdown.',
    mode: 'PROP_FIRM',
    startingBalance: 100000,
    accountCurrency: 'USD',
    strategyName: 'SMC Orderblock + FVG',
    strategyDescription: 'Institutional orderblock mitigation with mandatory stop loss and max 1% risk per trade.',
    assets: ['XAUUSD', 'EURUSD', 'GBPUSD', 'NAS100'],
    activeAsset: 'XAUUSD',
    activeTimeframe: '15m',
    startDate: '2026-10-01',
    endDate: '2026-10-20',
    replayStartTime: '08:00',
    displayTimezone: 'Africa/Johannesburg',
    autoUpdateEndDate: false,
    chartLayout: 'SINGLE',
    smoothCandles: false,
    chartingEngine: 'LEGACY',
    propFirmRules: propRules,
    moreOptions: {
      spreadMode: 'DEFAULT',
      customSpreadPips: 1.0,
      commissionPerLotUsd: 3.5,
      leverage: 100,
      marginStopOutPct: 50,
      allowHedging: false,
      slippagePips: 0,
    },
    frozenConfig: {
      frozenAt: '2026-10-20T09:00:00.000Z',
      mode: 'PROP_FIRM',
      startingBalance: 100000,
      accountCurrency: 'USD',
      assets: ['XAUUSD', 'EURUSD', 'GBPUSD', 'NAS100'],
      startDate: '2026-10-01',
      endDate: '2026-10-20',
      replayStartTime: '08:00',
      displayTimezone: 'Africa/Johannesburg',
      propFirmRules: propRules,
      moreOptions: {
        spreadMode: 'DEFAULT',
        customSpreadPips: 1.0,
        commissionPerLotUsd: 3.5,
        leverage: 100,
        marginStopOutPct: 50,
        allowHedging: false,
        slippagePips: 0,
      },
      instrumentSpecs: {},
    },
    createdAt: '2026-10-20T09:00:00.000Z',
    updatedAt: '2026-10-20T09:00:00.000Z',
    status: 'ACTIVE',
    replayTimestamp: replayStartTs,
    startTimestamp: startTs,
    endTimestamp: endTs,
    realizedPnL: 0,
    positions: [],
    orders: [],
    fills: [],
    tradeEvents: [],
    equitySnapshots: [],
    replayCheckpoints: [],
    attemptNumber: 1,
    previousAttempts: [],
    challengeState: createInitialChallengeState(100000, replayStartTs, propRules),
  };

  return [session1, session2];
}

export function getDeletedSessionIds(userId: string): Set<string> {
  const key = `${getUserScopePrefix(userId)}_deleted_sessions_v1`;
  const store = runtimeStorage();
  try {
    const raw = store.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return new Set(parsed.map(String));
    }
  } catch {
    // ignore
  }
  return new Set();
}

export function markSessionDeleted(userId: string, sessionId: string): string[] {
  const key = `${getUserScopePrefix(userId)}_deleted_sessions_v1`;
  const store = runtimeStorage();
  const next = getDeletedSessionIds(userId);
  next.add(sessionId);
  const arr = Array.from(next).slice(-500);
  try {
    store.setItem(key, JSON.stringify(arr));
  } catch {
    // ignore
  }
  void syncUserPreferencesToSupabase(userId, { deletedSessionIds: arr });
  return arr;
}

export function mergeRemoteDeletedSessionIds(userId: string, remoteIds?: string[]): void {
  if (!Array.isArray(remoteIds) || remoteIds.length === 0) return;
  const key = `${getUserScopePrefix(userId)}_deleted_sessions_v1`;
  const store = runtimeStorage();
  const next = getDeletedSessionIds(userId);
  for (const id of remoteIds) {
    if (typeof id === 'string' && id) next.add(id);
  }
  try {
    store.setItem(key, JSON.stringify(Array.from(next).slice(-500)));
  } catch {
    // ignore
  }
}

export const KNOWN_SESSION_OWNERS: Record<string, string> = {
  'session-1794140875939-gpd8': 'yonjerico88@gmail.com',
  'session-1794144127937-tcwc': 'hennas368@gmail.com',
  'session-1793818036283-b9z5': 'infovoomay@gmail.com',
  'session-1793822578775-dzs9': 'infovoomay@gmail.com',
  'session-1793634324680-h24u': 'devadavid86@gmail.com',
  'session-1793634560706-mf6r': 'devadavid86@gmail.com',
  'session-1793634748584-y7wm': 'mduduzingwenya5203@gmail.com',
  'live-paper-1793815965649-vo01pp': 'mduduzingwenya5203@gmail.com',
  'session-1793548228549-n6g1': 'gathuaalex7@gmail.com',
  'session-1793549884135-syfe': 'gathuaalex7@gmail.com',
  'live-paper-1793550199748-bwexlz': 'gathuaalex7@gmail.com',
  'session-1793891710507-1vef': 'iceking1489@gmail.com',
  'session-1793283246571-ykl9': 'mabasakroos@gmail.com',
  'session-1793326070284-1xqs': 'moodleyowen437@gmail.com',
  'session-1793377028851-gkpe': 'infovoomay@gmail.com',
  'session-1793546752917-f2h4': 'jeremiahjade42@gmail.com',
  'session-1793545951917-tn4x': 'jeremiahjade42@gmail.com',
  'session-1793965806160-ooyw': 'info@voomay.co.za',
  'session-1794118297574-03qk': 'hugocalitz80@gmail.com',
  'session-1793957678886-83yq': 'many@foma.com',
  'session-ny-gold-fx-kagiso-01': 'kagiso.mbeki@chartreplay.co.za',
  'session-ftmo100k-elena-01': 'elena.vance@chartreplay.co.za',
  'session-fx-killzone-sipho-01': 'sipho.ndlovu@chartreplay.co.za',
  'live-paper-1792946938915-nim619': 'sipho.ndlovu@chartreplay.co.za',
};

export function normalizeUserOwnerKey(userIdOrEmail?: string): string {
  return (userIdOrEmail || '').trim().toLowerCase();
}

export function isSessionOwnedByUser(
  session: TradingSession | null | undefined,
  userIdOrEmail?: string
): boolean {
  if (!session || typeof session.id !== 'string') return false;
  const target = normalizeUserOwnerKey(userIdOrEmail);
  const knownOwner = KNOWN_SESSION_OWNERS[session.id];
  if (knownOwner) {
    return Boolean(target && target === knownOwner);
  }
  const owner = normalizeUserOwnerKey(session.userId);
  if (!owner || owner === 'guest' || owner === 'trader@chartflow.io') {
    return true;
  }
  if (!target || target === 'guest' || target === 'trader@chartflow.io') {
    return false;
  }
  return owner === target;
}

export function stampSessionOwner(
  session: TradingSession,
  userIdOrEmail?: string
): TradingSession {
  const knownOwner = KNOWN_SESSION_OWNERS[session.id];
  if (knownOwner) {
    return session.userId === knownOwner ? session : { ...session, userId: knownOwner };
  }
  const target = normalizeUserOwnerKey(userIdOrEmail);
  if (!target || target === 'guest' || target === 'trader@chartflow.io') {
    return session;
  }
  const existingOwner = normalizeUserOwnerKey(session.userId);
  if (
    existingOwner &&
    existingOwner !== 'guest' &&
    existingOwner !== 'trader@chartflow.io' &&
    existingOwner !== target
  ) {
    return session;
  }
  if (session.userId === target) return session;
  return {
    ...session,
    userId: target,
  };
}

export function createFreshReplacementSessionForUser(userId: string): TradingSession {
  const defaults = createDefaultSessionsForUser(userId);
  const base = defaults[0];
  const nowIso = new Date().toISOString();
  const cleanOwner = normalizeUserOwnerKey(userId);
  return {
    ...base,
    userId: cleanOwner || userId,
    id: `session-custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export function deduplicateSessions(sessions: TradingSession[]): TradingSession[] {
  const seen = new Set<string>();
  const unique: TradingSession[] = [];
  for (const s of sessions) {
    if (!s || typeof s.id !== 'string' || seen.has(s.id)) continue;
    seen.add(s.id);
    unique.push(s);
  }
  return unique;
}

export function loadUserSessions(userId: string): TradingSession[] {
  const key = `${getUserScopePrefix(userId)}_sessions_v2`;
  const store = runtimeStorage();
  const deletedIds = getDeletedSessionIds(userId);
  try {
    const raw = store.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const cleaned = deduplicateSessions(
          parsed
            .filter(
              (s: TradingSession) =>
                Boolean(s && typeof s.id === 'string') &&
                !deletedIds.has(s.id) &&
                isSessionOwnedByUser(s, userId)
            )
            .map((s: TradingSession) => stampSessionOwner(s, userId))
        );
        if (cleaned.length !== parsed.length) {
          try {
            store.setItem(key, JSON.stringify(cleaned));
          } catch {
            // ignore
          }
        }
        return cleaned;
      }
    }
  } catch {
    // ignore
  }
  return [];
}

export function cacheUserSessionsLocally(
  userId: string,
  sessions: TradingSession[]
): TradingSession[] {
  const deletedIds = getDeletedSessionIds(userId);
  const ownedSessions = deduplicateSessions(
    sessions
      .filter(
        (s) =>
          Boolean(s && typeof s.id === 'string') &&
          !deletedIds.has(s.id) &&
          isSessionOwnedByUser(s, userId)
      )
      .map((s) => stampSessionOwner(s, userId))
  );
  const key = `${getUserScopePrefix(userId)}_sessions_v2`;
  const store = runtimeStorage();
  try {
    store.setItem(key, JSON.stringify(ownedSessions));
  } catch {
    // ignore
  }
  return ownedSessions;
}

const sessionSyncTimers = new Map<string, ReturnType<typeof setTimeout>>();

export function cancelPendingSessionSync(userId?: string): void {
  if (typeof userId === 'string' && userId.trim()) {
    const norm = normalizeUserOwnerKey(userId);
    const t1 = sessionSyncTimers.get(norm) || sessionSyncTimers.get(userId);
    if (t1) clearTimeout(t1);
    sessionSyncTimers.delete(norm);
    sessionSyncTimers.delete(userId);
    const n1 = notesSyncTimers.get(norm) || notesSyncTimers.get(userId);
    if (n1) clearTimeout(n1);
    notesSyncTimers.delete(norm);
    notesSyncTimers.delete(userId);
    return;
  }
  for (const timer of sessionSyncTimers.values()) {
    clearTimeout(timer);
  }
  sessionSyncTimers.clear();
  for (const timer of notesSyncTimers.values()) {
    clearTimeout(timer);
  }
  notesSyncTimers.clear();
}

export function saveUserSessions(userId: string, sessions: TradingSession[]): void {
  const cleanOwner = normalizeUserOwnerKey(userId);
  const deletedIds = getDeletedSessionIds(userId);
  const ownedSessions = deduplicateSessions(
    sessions
      .filter(
        (s) =>
          Boolean(s && typeof s.id === 'string') &&
          !deletedIds.has(s.id) &&
          isSessionOwnedByUser(s, userId)
      )
      .map((s) => stampSessionOwner(s, userId))
  );
  const key = `${getUserScopePrefix(userId)}_sessions_v2`;
  const store = runtimeStorage();
  try {
    store.setItem(key, JSON.stringify(ownedSessions));
  } catch {
    // ignore
  }
  const timerKey = cleanOwner || userId;
  const prevTimer = sessionSyncTimers.get(timerKey);
  if (prevTimer) clearTimeout(prevTimer);
  const nextTimer = setTimeout(() => {
    sessionSyncTimers.delete(timerKey);
    void syncUserSessionsToSupabase(userId, ownedSessions);
  }, 250);
  sessionSyncTimers.set(timerKey, nextTimer);
}

export const DEFAULT_USER_STRATEGIES: Array<Omit<StrategyRecord, 'id' | 'userId' | 'createdAt'>> = [
  {
    name: 'ICT Silver Bullet (NY Open)',
    description:
      'Sweep of Asian or London session liquidity followed by energetic displacement and 15m/5m Fair Value Gap (FVG) entry during the 10:00–11:00 AM NY time-price killzone.',
    defaultChecklist: [
      'Higher-Timeframe (1H/4H) directional order-flow bias established',
      'Key session liquidity high or low swept prior to entry window',
      'Clear Market Structure Shift (MSS) with displacement candle',
      'Entry on first test of 5m/15m Fair Value Gap (FVG)',
      'Stop loss fixed above/below swing displacement extreme (risk <= 1%)',
      'Target opposing external liquidity pool (minimum 1:2 R:R)',
    ],
    setupTags: ['NY Silver Bullet', 'Liquidity Sweep', 'FVG Entry', 'A+ Setup'],
  },
  {
    name: 'SMC Orderblock + FVG Mitigation',
    description:
      'Institutional orderblock mitigation inside discount (long) or premium (short) dealing range, confirmed by break of market structure (BOS).',
    defaultChecklist: [
      'Market in HTF premium (>50% range) for shorts or discount (<50%) for longs',
      'Unmitigated orderblock with adjoining Fair Value Gap imbalance',
      'Lower-timeframe (1m/5m) confirmation shift before entering limit or market',
      'No high-impact red-folder CPI / FOMC releases within 15 minutes',
      'Defined take profit at opposing swing structure with minimum 1:2.5 R:R',
    ],
    setupTags: ['SMC Orderblock', 'BOS', 'Premium/Discount', 'Institutional Entry'],
  },
  {
    name: 'London Breakout & Judas Swing',
    description:
      'Fade the classic false morning expansion (Judas Swing) at the Frankfurt/London open and ride the true institutional trend into the European session.',
    defaultChecklist: [
      'Mark the Asian session high and low range boundaries (00:00–07:00 UTC)',
      'Wait for aggressive spike (Judas swing) through Asian high or low',
      '15m candle closes back inside the consolidation range (failed breakout)',
      'Enter market on close or retest of range boundary',
      'Stop loss 5–8 pips beyond fakeout high/low wick',
      'Target opposing Asian boundary and London ATR expansion levels',
    ],
    setupTags: ['London Breakout', 'Asian Sweep', 'Judas Swing', 'Session Trap'],
  },
  {
    name: 'Asia Session Range Mean-Reversion',
    description:
      'Exploits low-volatility Asian liquidity consolidation on major FX pairs (EUR/USD, GBP/USD) through mean-reversion at extreme boundaries.',
    defaultChecklist: [
      'Confirm market is in neutral, non-trending condition after NY close',
      'Identify Asian session high, low, and equilibrium (50%) mid-point',
      'RSI/momentum divergence at outer 20% range boundaries',
      'Strict fixed stop loss just outside range extreme to prevent trend breakout loss',
      'Take-profit target strictly at range equilibrium mid-line (50%)',
    ],
    setupTags: ['Asia Range', 'Mean Reversion', 'Range Bound', 'Low Volatility'],
  },
  {
    name: 'High-Impact News Retracement & Wick Fill',
    description:
      'Systematic fade and imbalance re-fill of erratic initial impulses 5–15 minutes following high-impact data releases (NFP, CPI, Rate Decisions).',
    defaultChecklist: [
      'Wait 5 to 10 minutes post-news release for initial algorithmic whip to conclude',
      'Identify massive volume spike with extreme wick extension or unfulfilled candle void',
      'Ensure HTF major support/resistance rejected the initial news knee-jerk move',
      'Enter retracement towards 50% candle void or pre-news opening price',
      'Hard stop loss beyond peak volatility wick extreme (max 0.75% account risk)',
      'Take partial profits at first major 5m consolidation zone',
    ],
    setupTags: ['News Trading', 'Wick Fill', 'Imbalance Retest', 'Volatility Play'],
  },
  {
    name: 'Trend Continuity & Moving Average Pullback',
    description:
      'High-probability pullback entries into established multi-timeframe trends using EMA ribbon support, structural pullbacks, and trailing stop progression.',
    defaultChecklist: [
      'Daily and 4H charts both aligned above (uptrend) or below (downtrend) 50 & 200 EMA',
      '1H pull back to key value zone (20/50 EMA confluence or broken swing level)',
      'Bullish/bearish reversal candle pattern confirms rejection of value zone',
      'Stop loss positioned beneath pullback swing pivot',
      'Scale out 50% at 1:2 R:R, move stop loss to break-even, and trail remaining volume',
    ],
    setupTags: ['Trend Following', 'EMA Pullback', 'Structure Retest', 'Swing Continuation'],
  },
];

export function loadUserStrategyNotes(userId: string): {text:string;error:boolean} {
  const store = runtimeStorage();
  try {
    const raw=store.getItem(`${getUserScopePrefix(userId)}_strategy_notes_v1`);
    if(raw===null)return {text:'',error:false};
    const data=JSON.parse(raw);
    if(typeof data?.text!=='string')return {text:'',error:true};
    return {text:data.text,error:false};
  } catch {return {text:'',error:true};}
}

export function cacheUserStrategyNotesLocally(userId: string, text: string): void {
  const store = runtimeStorage();
  try {
    store.setItem(
      `${getUserScopePrefix(userId)}_strategy_notes_v1`,
      JSON.stringify({ text, updatedAt: new Date().toISOString() })
    );
  } catch {
    // ignore
  }
}

const notesSyncTimers = new Map<string, ReturnType<typeof setTimeout>>();

export function saveUserStrategyNotes(userId:string,text:string):boolean {
  const store = runtimeStorage();
  try {
    store.setItem(`${getUserScopePrefix(userId)}_strategy_notes_v1`,JSON.stringify({text,updatedAt:new Date().toISOString()}));
    if (isTestEnvironment()) {
      void syncUserStrategyNotesToSupabase(userId, text);
    } else {
      const prev = notesSyncTimers.get(userId);
      if (prev) clearTimeout(prev);
      const timer = setTimeout(() => {
        notesSyncTimers.delete(userId);
        void syncUserStrategyNotesToSupabase(userId, text);
      }, 350);
      notesSyncTimers.set(userId, timer);
    }
    return true;
  } catch {return false;}
}

export function getDeletedStrategyIds(userId: string): Set<string> {
  const key = `${getUserScopePrefix(userId)}_deleted_strategies_v1`;
  const store = runtimeStorage();
  try {
    const raw = store.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return new Set(parsed.map(String));
    }
  } catch {
    // ignore
  }
  return new Set();
}

export function mergeRemoteDeletedStrategyIds(userId: string, remoteIds?: string[]): void {
  if (!Array.isArray(remoteIds) || remoteIds.length === 0) return;
  const key = `${getUserScopePrefix(userId)}_deleted_strategies_v1`;
  const store = runtimeStorage();
  const next = getDeletedStrategyIds(userId);
  for (const id of remoteIds) {
    if (typeof id === 'string' && id) next.add(id);
  }
  try {
    store.setItem(key, JSON.stringify(Array.from(next).slice(-500)));
  } catch {
    // ignore
  }
}

export function loadUserStrategies(userId: string): StrategyRecord[] {
  const key = `${getUserScopePrefix(userId)}_strategies_v2`;
  const store = runtimeStorage();
  const deletedIds = getDeletedStrategyIds(userId);
  const cleanUser = normalizeUserOwnerKey(userId);
  try {
    const raw = store.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed
          .filter((s: StrategyRecord) => {
            if (!s || typeof s.id !== 'string' || deletedIds.has(s.id)) return false;
            const owner = normalizeUserOwnerKey(s.userId);
            if (
              owner &&
              owner !== 'guest' &&
              owner !== 'trader@chartflow.io' &&
              cleanUser &&
              cleanUser !== 'guest' &&
              cleanUser !== 'trader@chartflow.io' &&
              owner !== cleanUser &&
              !/^strat-[1-6]$/.test(s.id)
            ) {
              return false;
            }
            return true;
          })
          .map((s: StrategyRecord) =>
            cleanUser && cleanUser !== 'guest' && cleanUser !== 'trader@chartflow.io'
              ? { ...s, userId: cleanUser }
              : s
          );
      }
    }
  } catch {
    // ignore
  }
  const defaults: StrategyRecord[] = DEFAULT_USER_STRATEGIES.map((s, idx) => ({
    id: `strat-${idx + 1}`,
    userId: cleanUser || userId,
    name: s.name,
    description: s.description,
    defaultChecklist: s.defaultChecklist,
    setupTags: s.setupTags,
    createdAt: '2026-10-01',
  })).filter((s) => !deletedIds.has(s.id));
  try {
    store.setItem(key, JSON.stringify(defaults));
  } catch {
    // ignore
  }
  return defaults;
}

export function saveUserStrategies(userId: string, strategies: StrategyRecord[]): void {
  const key = `${getUserScopePrefix(userId)}_strategies_v2`;
  const store = runtimeStorage();
  const cleanUser = normalizeUserOwnerKey(userId);
  const ownedStrategies = strategies
    .filter((s) => {
      if (!s || typeof s.id !== 'string') return false;
      const owner = normalizeUserOwnerKey(s.userId);
      if (
        owner &&
        owner !== 'guest' &&
        owner !== 'trader@chartflow.io' &&
        cleanUser &&
        cleanUser !== 'guest' &&
        cleanUser !== 'trader@chartflow.io' &&
        owner !== cleanUser &&
        !/^strat-[1-6]$/.test(s.id)
      ) {
        return false;
      }
      return true;
    })
    .map((s) =>
      cleanUser && cleanUser !== 'guest' && cleanUser !== 'trader@chartflow.io'
        ? { ...s, userId: cleanUser }
        : s
    );
  const prevStrategies = loadUserStrategies(userId);
  const nextIds = new Set(ownedStrategies.map((s) => s.id));
  const deletedSet = getDeletedStrategyIds(userId);
  let deletedChanged = false;
  for (const prev of prevStrategies) {
    if (!nextIds.has(prev.id)) {
      deletedSet.add(prev.id);
      deletedChanged = true;
      void deleteUserStrategyFromSupabase(userId, prev.id);
    }
  }
  for (const st of ownedStrategies) {
    if (deletedSet.has(st.id)) {
      deletedSet.delete(st.id);
      deletedChanged = true;
    }
  }
  if (deletedChanged) {
    const arr = Array.from(deletedSet).slice(-500);
    try {
      store.setItem(`${getUserScopePrefix(userId)}_deleted_strategies_v1`, JSON.stringify(arr));
    } catch {
      // ignore
    }
    void syncUserPreferencesToSupabase(userId, { deletedStrategyIds: arr });
  }
  try {
    store.setItem(key, JSON.stringify(ownedStrategies));
  } catch {
    // ignore
  }
  void syncUserStrategiesToSupabase(userId, ownedStrategies);
}

export function loadUserCustomRuleProfiles(userId: string): CustomRuleProfile[] {
  const key = `${getUserScopePrefix(userId)}_rule_profiles_v2`;
  const store = runtimeStorage();
  try {
    const raw = store.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return [];
}

export function saveUserCustomRuleProfiles(
  userId: string,
  profiles: CustomRuleProfile[]
): void {
  const key = `${getUserScopePrefix(userId)}_rule_profiles_v2`;
  const store = runtimeStorage();
  try {
    store.setItem(key, JSON.stringify(profiles));
  } catch {
    // ignore
  }
  void syncCustomRuleProfilesToSupabase(userId, profiles);
}

/**
 * Explicit Analytics Calculation Engine (Section 9).
 * Computes all required metrics, curves, distributions, and breakdowns from filtered trades and sessions.
 * Explicitly defines formulas and returns `null` (rendered as "N/A") whenever a metric is mathematically undefined.
 */
export interface AnalyticsFilterState {
  sessionId: string; // 'ALL' or specific session.id
  mode: 'ALL' | BacktestSessionMode;
  strategy: string; // 'ALL' or strategyName
  instrument: 'ALL' | InstrumentSymbol;
  dateFrom: string; // '' or 'YYYY-MM-DD'
  dateTo: string; // '' or 'YYYY-MM-DD'
  direction: 'ALL' | 'LONG' | 'SHORT';
  tag: string; // 'ALL' or specific tag
  searchQuery: string;
  displayCurrency?: 'SESSION' | AccountCurrency;
  challengePhaseFilter?: 'ALL' | 'PHASE_1' | 'PHASE_2';
}

export interface PropChallengePhaseSummary {
  phaseId: 'PHASE_1' | 'PHASE_2';
  label: string;
  status: 'PASSED' | 'ACTIVE' | 'FAILED' | 'PENDING';
  targetPct: number;
  targetAmount: number;
  startingBalance: number;
  finalBalance: number;
  netPnl: number;
  returnPct: number;
  tradesCount: number;
  winsCount: number;
  lossesCount: number;
  winRatePct: number | null;
  tradingDaysCompleted: number;
  minTradingDaysRequired: number;
  maxDailyDrawdownPct: number;
  maxOverallDrawdownPct: number;
}

export interface ComputedAnalyticsReport {
  filteredClosedTrades: BacktestPosition[];
  filteredOpenTrades: BacktestPosition[];
  accountCurrency: AccountCurrency;
  startingBalance: number;
  currentBalance: number;
  currentEquity: number;
  netPnl: number;
  returnPct: number | null;
  totalClosedTrades: number;
  winsCount: number;
  lossesCount: number;
  breakevensCount: number;
  winRatePct: number | null; // null when totalClosedTrades === 0
  profitFactor: number | null; // null when grossLossAbs === 0 or totalClosedTrades === 0
  grossProfit: number;
  grossLossAbs: number;
  avgWin: number | null; // null when winsCount === 0
  avgLoss: number | null; // null when lossesCount === 0
  expectancyPerTrade: number | null; // null when totalClosedTrades === 0
  avgRealisedR: number | null; // null when 0 trades have defined initial risk > 0
  tradesWithDefinedRiskCount: number;
  maxEquityDrawdownDollars: number;
  maxEquityDrawdownPct: number;
  longestWinStreak: number;
  longestLossStreak: number;
  currentStreak: number;
  currentLossStreak: number;
  losingStreakCount: number;
  avgHoldingTimeSeconds: number | null; // null when totalClosedTrades === 0
  totalTradingCosts: number;
  // Series for charts
  equityCurve: {
    index: number;
    timestamp: number;
    label: string;
    balance: number;
    equity: number;
    tradePnl: number;
    drawdownDollars: number;
    drawdownPct: number;
  }[];
  byInstrument: {
    symbol: InstrumentSymbol;
    trades: number;
    wins: number;
    losses: number;
    winRatePct: number;
    netPnl: number;
    avgR: number | null;
  }[];
  byStrategy: {
    strategy: string;
    trades: number;
    wins: number;
    winRatePct: number;
    netPnl: number;
  }[];
  byDirection: {
    direction: 'LONG' | 'SHORT';
    trades: number;
    wins: number;
    losses: number;
    winRatePct: number | null;
    netPnl: number;
  }[];
  byHourUTC: {
    hour: number;
    label: string;
    trades: number;
    wins: number;
    netPnl: number;
  }[];
  byWeek: {
    weekKey: string;
    trades: number;
    wins: number;
    losses: number;
    winRatePct: number;
    netPnl: number;
  }[];
  byMonth: {
    monthKey: string;
    trades: number;
    wins: number;
    losses: number;
    winRatePct: number;
    netPnl: number;
  }[];
  outcomeDistribution: {
    bucketLabel: string;
    count: number;
    netPnl: number;
    tone: 'win' | 'loss' | 'flat';
  }[];
  propChallengeSummary?: {
    isPropFirm: boolean;
    currentPhase: 'PHASE_1' | 'PHASE_2' | 'FUNDED';
    phase1: PropChallengePhaseSummary;
    phase2: PropChallengePhaseSummary;
  } | null;
}

function getISOWeekKey(timestampSec: number): string {
  const d = new Date(timestampSec * 1000);
  const date = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function formatDurationCompact(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return 'N/A';
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const mins = Math.floor(seconds / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hrs < 24) return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
  const days = Math.floor(hrs / 24);
  const remHrs = hrs % 24;
  return remHrs > 0 ? `${days}d ${remHrs}h` : `${days}d`;
}

export function computeAnalyticsReport(
  sessions: TradingSession[],
  activeSession: TradingSession,
  filters: AnalyticsFilterState
): ComputedAnalyticsReport {
  const targetSessions = sessions.filter((s) => {
    if (filters.sessionId !== 'ALL' && s.id !== filters.sessionId) return false;
    if (filters.mode !== 'ALL' && s.mode !== filters.mode) return false;
    if (filters.strategy !== 'ALL' && s.strategyName !== filters.strategy) return false;
    return true;
  });

  const sessionMap = new Map<string, TradingSession>(sessions.map((s) => [s.id, s]));
  const primarySession =
    filters.sessionId !== 'ALL'
      ? sessionMap.get(filters.sessionId) || activeSession
      : activeSession;

  const primarySessionCurrency: AccountCurrency =
    primarySession.frozenConfig?.accountCurrency ||
    primarySession.accountCurrency ||
    'USD';

  const accountCurrency: AccountCurrency =
    filters.displayCurrency && filters.displayCurrency !== 'SESSION'
      ? filters.displayCurrency
      : primarySessionCurrency;

  const getSessionCurrency = (sess: TradingSession): AccountCurrency =>
    sess.frozenConfig?.accountCurrency || sess.accountCurrency || 'USD';

  const getSessionAccountBalance = (sess: TradingSession): number => {
    const rawBal = Number(
      sess.frozenConfig?.startingBalance ?? sess.startingBalance ?? 100000
    );
    return convertBetweenAccountCurrencies(
      rawBal,
      getSessionCurrency(sess),
      accountCurrency
    );
  };

  let startingBalance: number;
  if (filters.sessionId !== 'ALL') {
    startingBalance = getSessionAccountBalance(primarySession);
  } else {
    const sessionsWithPositions = targetSessions.filter(
      (s) => (s.positions ?? []).length > 0
    );
    const nonStarterSessions = targetSessions.filter(
      (s) =>
        !isUntouchedStarterSession(s) &&
        !(s.marketMode === 'LIVE_PAPER' && (s.positions ?? []).length === 0)
    );
    const sessionsForBalance =
      sessionsWithPositions.length > 0
        ? sessionsWithPositions
        : nonStarterSessions.length > 0
        ? nonStarterSessions
        : [primarySession];
    startingBalance =
      sessionsForBalance.reduce((sum, sess) => sum + getSessionAccountBalance(sess), 0) ||
      getSessionAccountBalance(activeSession);
  }

  const fromSec = filters.dateFrom
    ? Math.floor(Date.parse(`${filters.dateFrom}T00:00:00Z`) / 1000)
    : null;
  const toSec = filters.dateTo
    ? Math.floor(Date.parse(`${filters.dateTo}T23:59:59Z`) / 1000)
    : null;
  const q = filters.searchQuery.trim().toLowerCase();

  const phaseFilter = filters.challengePhaseFilter || 'ALL';
  const closedStatuses = new Set([
    'CLOSED_TP',
    'CLOSED_SL',
    'CLOSED_MANUAL',
    'CLOSED_BREACH',
  ]);

  const allPositions: BacktestPosition[] = [];
  for (const s of targetSessions) {
    const sessCurr = getSessionCurrency(s);
    const conv = (val: number | undefined): number =>
      convertBetweenAccountCurrencies(val ?? 0, sessCurr, accountCurrency);
    const pushConvertedPositions = (
      list: BacktestPosition[],
      phaseTag?: string
    ) => {
      for (const p of list) {
        const j = s.journals?.[p.id];
        const mergedTags = Array.from(
          new Set([
            ...(phaseTag ? [phaseTag] : []),
            ...(p.journalTags ?? []),
            ...(j?.setupTags ?? []),
          ])
        );
        allPositions.push({
          ...p,
          sessionId: p.sessionId || s.id,
          symbol: p.symbol || s.activeAsset,
          pnl: conv(p.pnl),
          openFloatingPnl:
            p.openFloatingPnl !== undefined ? conv(p.openFloatingPnl) : undefined,
          bankedPartialPnl:
            p.bankedPartialPnl !== undefined ? conv(p.bankedPartialPnl) : undefined,
          commissionPaid:
            p.commissionPaid !== undefined ? conv(p.commissionPaid) : undefined,
          spreadCost: p.spreadCost !== undefined ? conv(p.spreadCost) : undefined,
          slippageCost:
            p.slippageCost !== undefined ? conv(p.slippageCost) : undefined,
          initialRiskDollars:
            p.initialRiskDollars !== undefined
              ? conv(p.initialRiskDollars)
              : undefined,
          riskDollars: conv(p.riskDollars),
          rewardDollars: conv(p.rewardDollars),
          journalTags: mergedTags,
          journalNotes: p.journalNotes ?? j?.notes,
          journalEntryReasoning: p.journalEntryReasoning ?? j?.entryReasoning,
          journalExitReasoning: p.journalExitReasoning ?? j?.exitReasoning,
          journalLessonsLearned: p.journalLessonsLearned ?? j?.lessonsLearned,
          journalEmotionalState: p.journalEmotionalState ?? j?.emotionalState,
        });
      }
    };

    if (s.mode === 'PROP_FIRM') {
      const rules = s.frozenConfig?.propFirmRules || s.propFirmRules;
      const currentPhase = rules?.challengePhase || 'PHASE_1';
      const passedP1Attempt = (s.previousAttempts ?? []).find(
        (a) => a.phaseId === 'PHASE_1' && a.status === 'PASSED'
      );

      if (currentPhase === 'PHASE_1') {
        if (phaseFilter === 'ALL' || phaseFilter === 'PHASE_1') {
          pushConvertedPositions(s.positions ?? [], 'Challenge 1 (Phase 1)');
        }
      } else {
        if (
          (phaseFilter === 'ALL' || phaseFilter === 'PHASE_1') &&
          passedP1Attempt?.positionsSnapshot
        ) {
          pushConvertedPositions(
            passedP1Attempt.positionsSnapshot,
            'Challenge 1 (Phase 1)'
          );
        }
        if (phaseFilter === 'ALL' || phaseFilter === 'PHASE_2') {
          pushConvertedPositions(s.positions ?? [], 'Challenge 2 (Phase 2)');
        }
      }
    } else {
      pushConvertedPositions(s.positions ?? []);
    }
  }

  let propChallengeSummary: ComputedAnalyticsReport['propChallengeSummary'] = null;
  if (primarySession.mode === 'PROP_FIRM') {
    const sessCurr = getSessionCurrency(primarySession);
    const conv = (val: number | undefined): number =>
      convertBetweenAccountCurrencies(val ?? 0, sessCurr, accountCurrency);
    const rules =
      primarySession.frozenConfig?.propFirmRules || primarySession.propFirmRules;
    const currentPhase = rules?.challengePhase || 'PHASE_1';
    const startBal = getSessionAccountBalance(primarySession);
    const p1TargetPct =
      rules?.phase1ProfitTargetPct ??
      (currentPhase === 'PHASE_1'
        ? rules?.profitTargetPct ?? 10
        : Math.min(20, Number(((rules?.profitTargetPct ?? 5) * 2).toFixed(1))));
    const p2TargetPct =
      rules?.phase2ProfitTargetPct ??
      (currentPhase === 'PHASE_2'
        ? rules?.profitTargetPct ?? 5
        : Math.max(1, Number((p1TargetPct * 0.5).toFixed(1))));
    const minDays =
      rules?.minTradingDaysEnabled !== false ? rules?.minTradingDays ?? 4 : 0;

    const passedP1Attempt = (primarySession.previousAttempts ?? []).find(
      (a) => a.phaseId === 'PHASE_1' && a.status === 'PASSED'
    );
    const p1RawPositions =
      currentPhase === 'PHASE_1'
        ? primarySession.positions ?? []
        : passedP1Attempt?.positionsSnapshot ?? [];
    const p1Closed = p1RawPositions.filter((p) => closedStatuses.has(p.status));
    const p1Wins = p1Closed.filter((p) => p.pnl > 0.005);
    const p1Losses = p1Closed.filter((p) => p.pnl < -0.005);
    const p1NetPnl =
      currentPhase !== 'PHASE_1' && passedP1Attempt
        ? Number(conv(passedP1Attempt.netPnl).toFixed(2))
        : Number(
            p1Closed.reduce((sum, p) => sum + conv(p.pnl), 0).toFixed(2)
          );
    const p1FinalBal = Number((startBal + p1NetPnl).toFixed(2));
    const p1ReturnPct =
      startBal > 0 ? Number(((p1NetPnl / startBal) * 100).toFixed(2)) : 0;
    const p1TargetAmount = Number((startBal * (p1TargetPct / 100)).toFixed(2));
    const p1Status: PropChallengePhaseSummary['status'] =
      currentPhase !== 'PHASE_1' && passedP1Attempt
        ? 'PASSED'
        : primarySession.challengeState?.status === 'FAILED' ||
          primarySession.status === 'FAILED'
        ? 'FAILED'
        : primarySession.challengeState?.status === 'PASSED' ||
          primarySession.status === 'PASSED' ||
          (p1TargetAmount > 0 &&
            p1NetPnl >= p1TargetAmount &&
            (primarySession.challengeState?.tradedDays?.length ?? 0) >= minDays)
        ? 'PASSED'
        : 'ACTIVE';

    const p2RawPositions =
      currentPhase !== 'PHASE_1' ? primarySession.positions ?? [] : [];
    const p2Closed = p2RawPositions.filter((p) => closedStatuses.has(p.status));
    const p2Wins = p2Closed.filter((p) => p.pnl > 0.005);
    const p2Losses = p2Closed.filter((p) => p.pnl < -0.005);
    const p2NetPnl = Number(
      p2Closed.reduce((sum, p) => sum + conv(p.pnl), 0).toFixed(2)
    );
    const p2FinalBal = Number((startBal + p2NetPnl).toFixed(2));
    const p2ReturnPct =
      startBal > 0 ? Number(((p2NetPnl / startBal) * 100).toFixed(2)) : 0;
    const p2TargetAmount = Number((startBal * (p2TargetPct / 100)).toFixed(2));
    const p2Status: PropChallengePhaseSummary['status'] =
      currentPhase === 'PHASE_1'
        ? 'PENDING'
        : primarySession.challengeState?.status === 'FAILED' ||
          primarySession.status === 'FAILED'
        ? 'FAILED'
        : primarySession.challengeState?.status === 'PASSED' ||
          primarySession.status === 'PASSED' ||
          (p2TargetAmount > 0 &&
            p2NetPnl >= p2TargetAmount &&
            (primarySession.challengeState?.tradedDays?.length ?? 0) >= minDays)
        ? 'PASSED'
        : 'ACTIVE';

    propChallengeSummary = {
      isPropFirm: true,
      currentPhase,
      phase1: {
        phaseId: 'PHASE_1',
        label: 'Challenge 1 (Phase 1)',
        status: p1Status,
        targetPct: p1TargetPct,
        targetAmount: p1TargetAmount,
        startingBalance: startBal,
        finalBalance: p1FinalBal,
        netPnl: p1NetPnl,
        returnPct: p1ReturnPct,
        tradesCount: p1Closed.length,
        winsCount: p1Wins.length,
        lossesCount: p1Losses.length,
        winRatePct:
          p1Closed.length > 0
            ? Number(((p1Wins.length / p1Closed.length) * 100).toFixed(1))
            : null,
        tradingDaysCompleted:
          currentPhase !== 'PHASE_1' && passedP1Attempt
            ? passedP1Attempt.tradingDaysCompleted
            : primarySession.challengeState?.tradedDays?.length ?? 0,
        minTradingDaysRequired: minDays,
        maxDailyDrawdownPct: rules?.maxDailyDrawdownPct ?? 5,
        maxOverallDrawdownPct: rules?.maxTotalDrawdownPct ?? 10,
      },
      phase2: {
        phaseId: 'PHASE_2',
        label: 'Challenge 2 (Phase 2)',
        status: p2Status,
        targetPct: p2TargetPct,
        targetAmount: Number((startBal * (p2TargetPct / 100)).toFixed(2)),
        startingBalance: startBal,
        finalBalance: p2FinalBal,
        netPnl: p2NetPnl,
        returnPct: p2ReturnPct,
        tradesCount: p2Closed.length,
        winsCount: p2Wins.length,
        lossesCount: p2Losses.length,
        winRatePct:
          p2Closed.length > 0
            ? Number(((p2Wins.length / p2Closed.length) * 100).toFixed(1))
            : null,
        tradingDaysCompleted:
          currentPhase !== 'PHASE_1'
            ? primarySession.challengeState?.tradedDays?.length ?? 0
            : 0,
        minTradingDaysRequired: minDays,
        maxDailyDrawdownPct: rules?.maxDailyDrawdownPct ?? 5,
        maxOverallDrawdownPct: rules?.maxTotalDrawdownPct ?? 10,
      },
    };
  }

  const matchingPositions = allPositions.filter((p) => {
    const sym = p.symbol || 'XAUUSD';
    if (filters.instrument !== 'ALL' && sym !== filters.instrument) return false;
    if (filters.direction !== 'ALL' && p.side !== filters.direction) return false;
    if (filters.tag !== 'ALL') {
      const tags = p.journalTags ?? [];
      if (!tags.includes(filters.tag)) return false;
    }
    const refTime = p.exitTime || p.triggeredTime || p.entryTime;
    if (fromSec !== null && refTime < fromSec) return false;
    if (toSec !== null && refTime > toSec) return false;

    if (q) {
      const hay = [
        p.id,
        sym,
        p.side,
        p.orderSubType || p.orderType,
        p.status,
        ...(p.journalTags ?? []),
        p.journalNotes ?? '',
        p.journalEntryReasoning ?? '',
        p.journalExitReasoning ?? '',
        p.journalLessonsLearned ?? '',
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const filteredClosedTrades = matchingPositions
    .filter((p) => closedStatuses.has(p.status))
    .sort((a, b) => (a.exitTime || a.entryTime) - (b.exitTime || b.entryTime));

  const filteredOpenTrades = matchingPositions.filter((p) => p.status === 'OPEN');

  const totalClosedTrades = filteredClosedTrades.length;
  const wins = filteredClosedTrades.filter((t) => t.pnl > 0.005);
  const losses = filteredClosedTrades.filter((t) => t.pnl < -0.005);
  const breakevens = filteredClosedTrades.filter((t) => Math.abs(t.pnl) <= 0.005);

  const realizedNetPnl = Number(
    filteredClosedTrades.reduce((sum, t) => sum + t.pnl, 0).toFixed(2)
  );
  const openBankedRealizedPnl = Number(
    filteredOpenTrades
      .reduce(
        (sum, t) => sum + ((t.bankedPartialPnl ?? 0) - (t.commissionPaid ?? 0)),
        0
      )
      .toFixed(2)
  );
  const openUnrealizedPnl = Number(
    filteredOpenTrades
      .reduce((sum, t) => sum + (t.openFloatingPnl ?? t.pnl ?? 0), 0)
      .toFixed(2)
  );
  const currentBalance = Number(
    (startingBalance + realizedNetPnl + openBankedRealizedPnl).toFixed(2)
  );
  const currentEquity = Number((currentBalance + openUnrealizedPnl).toFixed(2));
  const netPnl = realizedNetPnl;
  const returnPct =
    startingBalance > 0 ? Number(((netPnl / startingBalance) * 100).toFixed(2)) : null;

  const grossProfit = Number(wins.reduce((sum, t) => sum + t.pnl, 0).toFixed(2));
  const grossLossAbs = Number(
    Math.abs(losses.reduce((sum, t) => sum + t.pnl, 0)).toFixed(2)
  );

  const winRatePct =
    totalClosedTrades > 0
      ? Number(((wins.length / totalClosedTrades) * 100).toFixed(2))
      : null;

  const profitFactor =
    totalClosedTrades > 0 && grossLossAbs > 0
      ? Number((grossProfit / grossLossAbs).toFixed(2))
      : null;

  const avgWin =
    wins.length > 0 ? Number((grossProfit / wins.length).toFixed(2)) : null;
  const avgLoss =
    losses.length > 0 ? Number((grossLossAbs / losses.length).toFixed(2)) : null;
  const expectancyPerTrade =
    totalClosedTrades > 0 ? Number((netPnl / totalClosedTrades).toFixed(2)) : null;

  // Realised R-Multiple (only across trades where initial risk was defined > 0 and rMultiple !== null)
  const tradesWithR = filteredClosedTrades.filter(
    (t) =>
      t.rMultiple !== null &&
      t.rMultiple !== undefined &&
      Number.isFinite(t.rMultiple) &&
      ((t.initialRiskDollars ?? t.riskDollars ?? 0) > 0 ||
        (t.initialStopLoss ?? t.stopLoss ?? 0) > 0)
  );
  const avgRealisedR =
    tradesWithR.length > 0
      ? Number(
          (
            tradesWithR.reduce((sum, t) => sum + (t.rMultiple ?? 0), 0) /
            tradesWithR.length
          ).toFixed(2)
        )
      : null;

  const {longestWinStreak,longestLossStreak,currentStreak,currentLossStreak,losingStreakCount}=computeTradeStreaks(filteredClosedTrades);

  // Average Holding Time
  const holdingDurations = filteredClosedTrades
    .map((t) => {
      const start = t.triggeredTime || t.entryTime;
      const end = t.exitTime || start;
      return Math.max(0, end - start);
    })
    .filter((d) => Number.isFinite(d));
  const avgHoldingTimeSeconds =
    holdingDurations.length > 0
      ? Math.round(
          holdingDurations.reduce((a, b) => a + b, 0) / holdingDurations.length
        )
      : null;

  // Total Trading Costs
  const totalTradingCosts = Number(
    filteredClosedTrades
      .reduce(
        (sum, t) =>
          sum +
          (t.commissionPaid ?? 0) +
          (t.spreadCost ?? 0) +
          (t.slippageCost ?? 0),
        0
      )
      .toFixed(2)
  );

  // Equity Curve & Drawdown Over Time
  let runningBalance = startingBalance;
  let peakEquity = startingBalance;
  let maxEquityDrawdownDollars = 0;
  let maxEquityDrawdownPct = 0;

  const equityCurve: ComputedAnalyticsReport['equityCurve'] = [
    {
      index: 0,
      timestamp:
        primarySession.startTimestamp ||
        Math.floor(Date.parse(`${primarySession.startDate}T00:00:00Z`) / 1000),
      label: 'Start',
      balance: startingBalance,
      equity: startingBalance,
      tradePnl: 0,
      drawdownDollars: 0,
      drawdownPct: 0,
    },
  ];

  filteredClosedTrades.forEach((t, idx) => {
    runningBalance = Number((runningBalance + t.pnl).toFixed(2));
    if (runningBalance > peakEquity) {
      peakEquity = runningBalance;
    }
    const ddDollars = Math.max(0, Number((peakEquity - runningBalance).toFixed(2)));
    const ddPct =
      peakEquity > 0 ? Number(((ddDollars / peakEquity) * 100).toFixed(2)) : 0;
    if (ddDollars > maxEquityDrawdownDollars) maxEquityDrawdownDollars = ddDollars;
    if (ddPct > maxEquityDrawdownPct) maxEquityDrawdownPct = ddPct;

    const ts = t.exitTime || t.entryTime;
    const dateShort = new Date(ts * 1000).toISOString().slice(5, 10);
    equityCurve.push({
      index: idx + 1,
      timestamp: ts,
      label: `#${idx + 1} (${dateShort})`,
      balance: runningBalance,
      equity: runningBalance,
      tradePnl: t.pnl,
      drawdownDollars: ddDollars,
      drawdownPct: ddPct,
    });
  });

  if (filteredOpenTrades.length > 0) {
    const liveBalance = Number((runningBalance + openBankedRealizedPnl).toFixed(2));
    const liveEq = Number((liveBalance + openUnrealizedPnl).toFixed(2));
    if (liveEq > peakEquity) peakEquity = liveEq;
    const ddDollars = Math.max(0, Number((peakEquity - liveEq).toFixed(2)));
    const ddPct =
      peakEquity > 0 ? Number(((ddDollars / peakEquity) * 100).toFixed(2)) : 0;
    if (ddDollars > maxEquityDrawdownDollars) maxEquityDrawdownDollars = ddDollars;
    if (ddPct > maxEquityDrawdownPct) maxEquityDrawdownPct = ddPct;

    equityCurve.push({
      index: filteredClosedTrades.length + 1,
      timestamp:
        primarySession.replayTimestamp || Math.floor(Date.now() / 1000),
      label: 'Live Open',
      balance: liveBalance,
      equity: liveEq,
      tradePnl: openUnrealizedPnl,
      drawdownDollars: ddDollars,
      drawdownPct: ddPct,
    });
  }

  // Breakdown by Instrument
  const instMap = new Map<
    InstrumentSymbol,
    { trades: number; wins: number; losses: number; netPnl: number; rList: number[] }
  >();
  for (const t of filteredClosedTrades) {
    const sym = (t.symbol || primarySession.activeAsset || 'XAUUSD') as InstrumentSymbol;
    const item = instMap.get(sym) || {
      trades: 0,
      wins: 0,
      losses: 0,
      netPnl: 0,
      rList: [],
    };
    item.trades += 1;
    if (t.pnl > 0.005) item.wins += 1;
    else if (t.pnl < -0.005) item.losses += 1;
    item.netPnl = Number((item.netPnl + t.pnl).toFixed(2));
    if (t.rMultiple !== null && t.rMultiple !== undefined && (t.initialRiskDollars ?? t.riskDollars ?? 0) > 0) {
      item.rList.push(t.rMultiple);
    }
    instMap.set(sym, item);
  }
  const byInstrument: ComputedAnalyticsReport['byInstrument'] = Array.from(
    instMap.entries()
  )
    .map(([symbol, v]) => ({
      symbol,
      trades: v.trades,
      wins: v.wins,
      losses: v.losses,
      winRatePct: Number(((v.wins / v.trades) * 100).toFixed(1)),
      netPnl: v.netPnl,
      avgR:
        v.rList.length > 0
          ? Number(
              (v.rList.reduce((a, b) => a + b, 0) / v.rList.length).toFixed(2)
            )
          : null,
    }))
    .sort((a, b) => b.netPnl - a.netPnl);

  // Breakdown by Strategy
  const stratMap = new Map<string, { trades: number; wins: number; netPnl: number }>();
  for (const t of filteredClosedTrades) {
    const sess = t.sessionId ? sessionMap.get(t.sessionId) : primarySession;
    const strat = sess?.strategyName || 'Discretionary Setup';
    const item = stratMap.get(strat) || { trades: 0, wins: 0, netPnl: 0 };
    item.trades += 1;
    if (t.pnl > 0.005) item.wins += 1;
    item.netPnl = Number((item.netPnl + t.pnl).toFixed(2));
    stratMap.set(strat, item);
  }
  const byStrategy: ComputedAnalyticsReport['byStrategy'] = Array.from(
    stratMap.entries()
  ).map(([strategy, v]) => ({
    strategy,
    trades: v.trades,
    wins: v.wins,
    winRatePct: Number(((v.wins / v.trades) * 100).toFixed(1)),
    netPnl: v.netPnl,
  }));

  // Breakdown by Direction
  const byDirection: ComputedAnalyticsReport['byDirection'] = (
    ['LONG', 'SHORT'] as const
  ).map((dir) => {
    const list = filteredClosedTrades.filter((t) => t.side === dir);
    const w = list.filter((t) => t.pnl > 0.005).length;
    const l = list.filter((t) => t.pnl < -0.005).length;
    const pnl = Number(list.reduce((s, t) => s + t.pnl, 0).toFixed(2));
    return {
      direction: dir,
      trades: list.length,
      wins: w,
      losses: l,
      winRatePct: list.length > 0 ? Number(((w / list.length) * 100).toFixed(1)) : null,
      netPnl: pnl,
    };
  });

  // Breakdown by Trading Hour (00:00 to 23:00 UTC)
  const hourMap = new Map<number, { trades: number; wins: number; netPnl: number }>();
  for (let h = 0; h < 24; h++) {
    hourMap.set(h, { trades: 0, wins: 0, netPnl: 0 });
  }
  for (const t of filteredClosedTrades) {
    const entryTs = t.triggeredTime || t.entryTime;
    const hr = new Date(entryTs * 1000).getUTCHours();
    const bucket = hourMap.get(hr)!;
    bucket.trades += 1;
    if (t.pnl > 0.005) bucket.wins += 1;
    bucket.netPnl = Number((bucket.netPnl + t.pnl).toFixed(2));
  }
  const byHourUTC: ComputedAnalyticsReport['byHourUTC'] = Array.from(
    hourMap.entries()
  ).map(([hour, v]) => ({
    hour,
    label: `${String(hour).padStart(2, '0')}:00`,
    trades: v.trades,
    wins: v.wins,
    netPnl: v.netPnl,
  }));

  // Weekly & Monthly Breakdowns
  const weekMap = new Map<
    string,
    { trades: number; wins: number; losses: number; netPnl: number }
  >();
  const monthMap = new Map<
    string,
    { trades: number; wins: number; losses: number; netPnl: number }
  >();

  for (const t of filteredClosedTrades) {
    const ts = t.exitTime || t.entryTime;
    const wk = getISOWeekKey(ts);
    const mo = new Date(ts * 1000).toISOString().slice(0, 7);

    const wItem = weekMap.get(wk) || { trades: 0, wins: 0, losses: 0, netPnl: 0 };
    wItem.trades += 1;
    if (t.pnl > 0.005) wItem.wins += 1;
    else if (t.pnl < -0.005) wItem.losses += 1;
    wItem.netPnl = Number((wItem.netPnl + t.pnl).toFixed(2));
    weekMap.set(wk, wItem);

    const mItem = monthMap.get(mo) || { trades: 0, wins: 0, losses: 0, netPnl: 0 };
    mItem.trades += 1;
    if (t.pnl > 0.005) mItem.wins += 1;
    else if (t.pnl < -0.005) mItem.losses += 1;
    mItem.netPnl = Number((mItem.netPnl + t.pnl).toFixed(2));
    monthMap.set(mo, mItem);
  }

  const byWeek: ComputedAnalyticsReport['byWeek'] = Array.from(weekMap.entries())
    .map(([weekKey, v]) => ({
      weekKey,
      trades: v.trades,
      wins: v.wins,
      losses: v.losses,
      winRatePct: Number(((v.wins / v.trades) * 100).toFixed(1)),
      netPnl: v.netPnl,
    }))
    .reverse();

  const byMonth: ComputedAnalyticsReport['byMonth'] = Array.from(monthMap.entries())
    .map(([monthKey, v]) => ({
      monthKey,
      trades: v.trades,
      wins: v.wins,
      losses: v.losses,
      winRatePct: Number(((v.wins / v.trades) * 100).toFixed(1)),
      netPnl: v.netPnl,
    }))
    .reverse();

  // Trade Outcome Distribution
  const distBuckets: ComputedAnalyticsReport['outcomeDistribution'] = [
    { bucketLabel: '≤ -2R / Large Loss', count: 0, netPnl: 0, tone: 'loss' },
    { bucketLabel: '-2R to -1R', count: 0, netPnl: 0, tone: 'loss' },
    { bucketLabel: '-1R to 0R', count: 0, netPnl: 0, tone: 'loss' },
    { bucketLabel: 'Breakeven (0R)', count: 0, netPnl: 0, tone: 'flat' },
    { bucketLabel: '0R to +1R', count: 0, netPnl: 0, tone: 'win' },
    { bucketLabel: '+1R to +2R', count: 0, netPnl: 0, tone: 'win' },
    { bucketLabel: '≥ +2R / Home Run', count: 0, netPnl: 0, tone: 'win' },
  ];

  for (const t of filteredClosedTrades) {
    const r = t.rMultiple;
    let idx = 3;
    if (Math.abs(t.pnl) <= 0.005) {
      idx = 3;
    } else if (r !== null && r !== undefined) {
      if (r <= -1.95) idx = 0;
      else if (r <= -0.95) idx = 1;
      else if (r < 0) idx = 2;
      else if (r < 1.0) idx = 4;
      else if (r < 2.0) idx = 5;
      else idx = 6;
    } else {
      idx = t.pnl > 0 ? 5 : 1;
    }
    distBuckets[idx].count += 1;
    distBuckets[idx].netPnl = Number((distBuckets[idx].netPnl + t.pnl).toFixed(2));
  }

  return {
    filteredClosedTrades,
    filteredOpenTrades,
    accountCurrency,
    startingBalance,
    currentBalance,
    currentEquity,
    netPnl,
    returnPct,
    totalClosedTrades,
    winsCount: wins.length,
    lossesCount: losses.length,
    breakevensCount: breakevens.length,
    winRatePct,
    profitFactor,
    grossProfit,
    grossLossAbs,
    avgWin,
    avgLoss,
    expectancyPerTrade,
    avgRealisedR,
    tradesWithDefinedRiskCount: tradesWithR.length,
    maxEquityDrawdownDollars,
    maxEquityDrawdownPct,
    longestWinStreak,
    longestLossStreak,
    currentStreak,
    currentLossStreak,
    losingStreakCount,
    avgHoldingTimeSeconds,
    totalTradingCosts,
    equityCurve,
    byInstrument,
    byStrategy,
    byDirection,
    byHourUTC,
    byWeek,
    byMonth,
    outcomeDistribution: distBuckets,
    propChallengeSummary,
  };
}

/**
 * Exports filtered trades as a CSV file that matches the filtered analytics table.
 */
export function exportFilteredTradesToCsv(
  trades: BacktestPosition[],
  sessions: TradingSession[],
  displayCurrency?: AccountCurrency
): string {
  const sessionMap = new Map(sessions.map((s) => [s.id, s]));
  const headers = [
    'Trade ID',
    'Session Name',
    'Session Mode',
    'Account Balance',
    'Account Currency',
    'Strategy',
    'Instrument',
    'Direction',
    'Order Type',
    'Lots',
    'Entry Time (UTC)',
    'Exit Time (UTC)',
    'Holding Duration (s)',
    'Entry Price',
    'Stop Loss',
    'Take Profit',
    'Exit Price',
    'Status',
    'Realised R-Multiple',
    'Commission & Costs',
    'Net P&L',
    'Ambiguous Bar Flag',
    'Setup Tags',
    'Emotional State',
    'Entry Reasoning',
    'Exit Reasoning',
    'Lessons Learned',
    'Journal Notes',
  ];

  const escapeCsvCell = (val: unknown): string => {
    if (val === null || val === undefined) return '';
    const str = String(val);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const rows = trades.map((t) => {
    const sess = t.sessionId ? sessionMap.get(t.sessionId) : undefined;
    const j = sess?.journals?.[t.id];
    const sessCur = sess?.frozenConfig?.accountCurrency || sess?.accountCurrency || 'USD';
    const acctCur = displayCurrency || sessCur;
    const rawBal = sess
      ? Number(sess.frozenConfig?.startingBalance ?? sess.startingBalance ?? 100000)
      : 100000;
    const acctBal = convertBetweenAccountCurrencies(rawBal, sessCur, acctCur);
    const sym = t.symbol || sess?.activeAsset || 'XAUUSD';
    const spec = getEffectiveInstrumentSpec(sym, sess);
    const dec = spec.decimals;
    const entryTs = t.triggeredTime || t.entryTime;
    const exitTs = t.exitTime || entryTs;
    const durationSec = Math.max(0, exitTs - entryTs);
    const costs = Number(
      ((t.commissionPaid ?? 0) + (t.spreadCost ?? 0) + (t.slippageCost ?? 0)).toFixed(2)
    );
    const hasDefinedRisk =
      (t.initialRiskDollars ?? t.riskDollars ?? 0) > 0 ||
      (t.initialStopLoss ?? t.stopLoss ?? 0) > 0;
    const rText =
      hasDefinedRisk && t.rMultiple !== null && t.rMultiple !== undefined
        ? t.rMultiple.toFixed(2)
        : 'N/A';
    const tags = Array.from(new Set([...(t.journalTags ?? []), ...(j?.setupTags ?? [])]));

    return [
      t.id,
      sess?.name || 'Session',
      sess?.mode || 'BACKTESTING',
      acctBal.toFixed(2),
      acctCur,
      sess?.strategyName || '',
      sym,
      t.side,
      t.orderSubType || t.orderType,
      t.lotSize.toFixed(2),
      new Date(entryTs * 1000).toISOString(),
      t.exitTime ? new Date(t.exitTime * 1000).toISOString() : '',
      durationSec,
      t.entryPrice.toFixed(dec),
      t.stopLoss > 0 ? t.stopLoss.toFixed(dec) : 'None',
      t.takeProfit > 0 ? t.takeProfit.toFixed(dec) : 'None',
      t.exitPrice !== undefined ? t.exitPrice.toFixed(dec) : '',
      t.status,
      rText,
      costs.toFixed(2),
      t.pnl.toFixed(2),
      t.isAmbiguous ? 'YES (Conservative SL)' : 'NO',
      tags.join('; '),
      t.journalEmotionalState ?? j?.emotionalState ?? '',
      t.journalEntryReasoning ?? j?.entryReasoning ?? '',
      t.journalExitReasoning ?? j?.exitReasoning ?? '',
      t.journalLessonsLearned ?? j?.lessonsLearned ?? '',
      t.journalNotes ?? j?.notes ?? '',
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  return [headers.map(escapeCsvCell).join(','), ...rows].join('\n');
}

export function triggerCsvDownload(csvContent: string, filename: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

// Re-export helpers for convenience
export { computeLiveSessionMetrics, formatMoney };

/** Remove a single session (and its embedded trades/positions) from persistent storage. */
export function deleteUserSession(userId: string, sessionId: string): TradingSession[] {
  const current = loadUserSessions(userId);
  markSessionDeleted(userId, sessionId);
  const filtered = current.filter((s) => s.id !== sessionId);
  saveUserSessions(userId, filtered);
  void deleteUserSessionFromSupabase(userId, sessionId);
  const store = runtimeStorage();
  const ownerKey = normalizeUserOwnerKey(userId);
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i);
      if (
        k &&
        k.includes(sessionId) &&
        (!ownerKey || k.toLowerCase().includes(ownerKey)) &&
        !k.endsWith('_deleted_sessions_v1')
      ) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => store.removeItem(k));
  } catch {
    // ignore
  }
  return filtered;
}

/**
 * Permanently delete a registered user account and purge all their isolated local data.
 */
export function deleteUserAccount(userEmail: string): boolean {
  if (!userEmail) return false;
  const cleanEmail = userEmail.trim().toLowerCase();
  const encodedEmail = encodeURIComponent(cleanEmail);
  const store = runtimeStorage();

  // 1. Remove from registered users registry
  try {
    const users = getRegisteredUsers();
    const remainingUsers = users.filter((u) => u.email.toLowerCase() !== cleanEmail);
    store.setItem(USERS_REGISTRY_KEY, JSON.stringify(remainingUsers));
  } catch {
    // ignore
  }

  // 2. Clear active user session if it was this user
  try {
    const active = getActiveLoggedInUser();
    if (active && active.email.toLowerCase() === cleanEmail) {
      store.removeItem(CURRENT_USER_KEY);
      void fetch('/api/platform?action=user-logout',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}',credentials:'same-origin'}).catch(()=>{});
    }
  } catch {
    // ignore
  }

  // 3. Purge all scoped storage keys for this user
  try {
    const prefix = getUserScopePrefix(userEmail);
    const keysToRemove: string[] = [];
    for (let i = 0; i < store.length; i++) {
      const key = store.key(i);
      if (
        key &&
        (key.startsWith(prefix) ||
          key.includes(cleanEmail.replace(/[^a-z0-9]/g, '_')) ||
          key === `chart_flow_balance_hidden_v1:${cleanEmail}` ||
          key === `chartflow_workspace_tour_v1:${encodedEmail}` ||
          key === `chartflow_chart_announcement_v1:${encodedEmail}` ||
          key === `tour_completed_v1:${encodedEmail}` ||
          key.startsWith(`chart_replay_motivation_v1:${encodedEmail}`) ||
          key.startsWith(`chart_replay_motivation_v1:${cleanEmail}`) ||
          key.startsWith(`chart_mindset_v1:${encodedEmail}`) ||
          key.startsWith(`chart_mindset_v1:${cleanEmail}`))
      ) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach((k) => store.removeItem(k));
  } catch {
    // ignore
  }

  purgeBrowserSensitiveStorage();
  void deleteAllUserSupabaseData(cleanEmail);
  return true;
}

const LAST_DASHBOARD_THEME_KEY = 'chartflow_last_dashboard_theme_v1';

export function loadUserDashboardTheme(userId?: string): ThemeMode {
  const store = runtimeStorage();
  try {
    if (userId) {
      const scoped = store.getItem(`${getUserScopePrefix(userId)}_dashboard_theme_v1`);
      if (scoped === 'light' || scoped === 'dark') return scoped;
    }
    const last = store.getItem(LAST_DASHBOARD_THEME_KEY);
    if (last === 'light' || last === 'dark') return last;
  } catch {
    // ignore
  }
  return 'dark';
}

export function saveUserDashboardTheme(
  userId: string | undefined,
  theme: ThemeMode,
  syncCloud = true
): void {
  const store = runtimeStorage();
  try {
    store.setItem(LAST_DASHBOARD_THEME_KEY, theme);
    if (userId) {
      store.setItem(`${getUserScopePrefix(userId)}_dashboard_theme_v1`, theme);
    }
  } catch {
    // ignore
  }
  if (syncCloud && userId && userId !== 'trader@chartflow.io' && isSafeEmailFormat(userId)) {
    void syncUserPreferencesToSupabase(userId, { dashboardTheme: theme });
  }
}

export function loadActiveSessionId(userId: string): string | null {
  try {
    const val = runtimeStorage().getItem(`${getUserScopePrefix(userId)}_active_session_id_v1`);
    return val && val.trim() ? val.trim() : null;
  } catch {
    return null;
  }
}

export function saveActiveSessionId(userId: string, sessionId: string): void {
  if (!userId || !sessionId) return;
  try {
    runtimeStorage().setItem(`${getUserScopePrefix(userId)}_active_session_id_v1`, sessionId);
  } catch {
    // ignore
  }
}
