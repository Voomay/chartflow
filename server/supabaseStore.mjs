import { createHmac } from 'node:crypto';
import dns from 'node:dns';

try {
  dns.setDefaultResultOrder('ipv4first');
} catch {
  // ignore
}

export function resolveSupabaseConfig(env = process.env) {
  if (env.SUPABASE_ENABLED === 'false') return null;
  const rawRestUrl =
    env.SUPABASE_REST_URL ||
    env.VITE_SUPABASE_REST_URL ||
    (env.SUPABASE_URL ? `${env.SUPABASE_URL.replace(/\/+$/, '')}/rest/v1/` : '') ||
    (env.VITE_SUPABASE_URL ? `${env.VITE_SUPABASE_URL.replace(/\/+$/, '')}/rest/v1/` : '');
  const apiKey =
    env.SUPABASE_SERVICE_ROLE_KEY ||
    env.SUPABASE_ANON_KEY ||
    env.VITE_SUPABASE_ANON_KEY ||
    '';
  if (!rawRestUrl || !apiKey) return null;
  try {
    const parsed = new URL(rawRestUrl.endsWith('/') ? rawRestUrl : `${rawRestUrl}/`);
    if (parsed.protocol !== 'https:') return null;
    return {
      restUrl: parsed.toString(),
      apiKey,
      projectId: env.SUPABASE_PROJECT_ID || parsed.hostname.split('.')[0] || '',
    };
  } catch {
    return null;
  }
}

export function isSupabaseConfigured(env = process.env) {
  return Boolean(resolveSupabaseConfig(env));
}

export async function supabaseRestRequest(
  pathAndQuery,
  { method = 'GET', body, prefer, env = process.env, request = fetch } = {}
) {
  const cfg = resolveSupabaseConfig(env);
  if (!cfg) {
    const err = new Error('Supabase is not configured');
    err.code = 'SUPABASE_NOT_CONFIGURED';
    throw err;
  }
  const targetUrl = new URL(pathAndQuery.replace(/^\/+/, ''), cfg.restUrl);
  const headers = {
    apikey: cfg.apiKey,
    Authorization: `Bearer ${cfg.apiKey}`,
    Accept: 'application/json',
  };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (prefer) {
    headers['Prefer'] = prefer;
  }

  const response = await request(targetUrl.toString(), {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });

  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  if (!response.ok) {
    const err = new Error(
      (data && typeof data === 'object' && data.message) ||
        `Supabase HTTP ${response.status}`
    );
    err.status = response.status;
    err.code = data && typeof data === 'object' ? data.code : undefined;
    throw err;
  }

  return data;
}

function extractActiveSecondsFromSessionIds(rawSessionIds, rowTotalActive) {
  if (typeof rowTotalActive === 'number' && Number.isFinite(rowTotalActive) && rowTotalActive >= 0) {
    return Math.round(rowTotalActive);
  }
  if (!Array.isArray(rawSessionIds)) return 0;
  for (const item of rawSessionIds) {
    const str = String(item || '');
    if (str.startsWith('__meta_active_sec:')) {
      const parsed = Number(str.slice('__meta_active_sec:'.length));
      if (Number.isFinite(parsed) && parsed >= 0) return Math.round(parsed);
    }
  }
  return 0;
}

function extractUnsubscribedFromSessionIds(rawSessionIds, rowUnsubscribed) {
  if (typeof rowUnsubscribed === 'boolean') return rowUnsubscribed;
  if (!Array.isArray(rawSessionIds)) return false;
  return rawSessionIds.some((item) => String(item || '') === '__meta_unsubscribed:1');
}

function stripMetaSessionIds(rawSessionIds) {
  if (!Array.isArray(rawSessionIds)) return [];
  return rawSessionIds.filter((item) => !String(item || '').startsWith('__meta_'));
}

function serializeSessionIdsWithMeta(sessionIds, totalActiveSeconds, emailUnsubscribed = false) {
  const clean = stripMetaSessionIds(sessionIds);
  const activeSec = Math.max(0, Math.round(Number(totalActiveSeconds || 0)));
  const next = activeSec > 0 ? [...clean, `__meta_active_sec:${activeSec}`] : [...clean];
  if (emailUnsubscribed) {
    next.push('__meta_unsubscribed:1');
  }
  return next;
}

function rowToUser(row) {
  const rawIds = Array.isArray(row.session_ids) ? row.session_ids : [];
  const emailUnsubscribed = extractUnsubscribedFromSessionIds(rawIds, row.email_unsubscribed);
  return {
    id: row.id,
    name: row.name,
    email: String(row.email || '').toLowerCase(),
    passwordHash: row.password_hash || '',
    authSource: row.auth_source || 'server',
    plan: row.plan || 'FREE_FOREVER',
    joinedAt: row.joined_at || new Date().toISOString(),
    loginCount: Number(row.login_count ?? 1),
    lastLoginAt: row.last_login_at || null,
    lastSeenAt: row.last_seen_at || null,
    totalActiveSeconds: extractActiveSecondsFromSessionIds(rawIds, row.total_active_seconds),
    sessionIds: stripMetaSessionIds(rawIds),
    ...(emailUnsubscribed ? { emailUnsubscribed: true } : {}),
  };
}

export function hasSqlInjectionPattern(value) {
  if (typeof value !== 'string' || !value) return false;
  if (value.includes('\u0000')) return true;
  const patterns = [
    /(?:^|['"`\s;()])(?:union\s+(?:all\s+)?select|select\s+.+\s+from|insert\s+into|update\s+\w+\s+set|delete\s+from|drop\s+(?:table|database|schema|function)|alter\s+table|truncate\s+table|exec(?:ute)?\s+|xp_cmdshell|pg_sleep\s*\(|waitfor\s+delay|benchmark\s*\()/i,
    /['"`]\s*(?:or|and)\s+['"`]?\w+['"`]?\s*(?:=|like|in|is)\s*['"`]?\w+/i,
    /['"`]\s*;\s*(?:--|\/\*|select|insert|update|delete|drop|alter|create|truncate|union|exec)/i,
    /--\s*$/m,
    /\/\*[\s\S]*?\*\//,
  ];
  return patterns.some((re) => re.test(value));
}

export function isSafeEmailFormat(email) {
  if (typeof email !== 'string') return false;
  const clean = email.trim().toLowerCase();
  if (!clean || clean.length > 160 || hasSqlInjectionPattern(clean)) return false;
  return /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,24}$/i.test(clean);
}

export function isSafeIdentifier(id) {
  if (typeof id !== 'string') return false;
  const clean = id.trim();
  if (!clean || clean.length > 128 || hasSqlInjectionPattern(clean)) return false;
  return /^[a-zA-Z0-9._:-]+$/.test(clean);
}

function sanitizeTextValue(value, maxLen = 500) {
  return String(value ?? '')
    .replace(/\u0000/g, '')
    .trim()
    .slice(0, maxLen);
}

function userToRow(user) {
  return {
    id: sanitizeTextValue(user.id, 128),
    name: sanitizeTextValue(user.name, 80),
    email: sanitizeTextValue(user.email, 160).toLowerCase(),
    password_hash: user.passwordHash || '',
    auth_source: sanitizeTextValue(user.authSource || 'server', 32),
    plan: sanitizeTextValue(user.plan || 'FREE_FOREVER', 48),
    joined_at: user.joinedAt || new Date().toISOString(),
    login_count: Number(user.loginCount ?? 1),
    last_login_at: user.lastLoginAt || null,
    last_seen_at: user.lastSeenAt || null,
    session_ids: serializeSessionIdsWithMeta(
      user.sessionIds,
      user.totalActiveSeconds,
      Boolean(user.emailUnsubscribed)
    ),
  };
}

export function createSupabaseAccountStore({
  env = process.env,
  request = fetch,
  fallbackStore = null,
} = {}) {
  const readFromSupabase = async () => {
    const rows = await supabaseRestRequest(
      'platform_users?select=*&order=joined_at.desc',
      { method: 'GET', env, request }
    );
    return Array.isArray(rows) ? rows.map(rowToUser) : [];
  };

  const enrichUsersWithSupabaseActivity = async (users) => {
    if (!Array.isArray(users) || users.length === 0) return users;
    const [sessionsRes, strategiesRes, notesRes] = await Promise.allSettled([
      supabaseRestRequest(
        'trading_sessions?select=id,user_email,name,mode,realized_pnl,session_data',
        { method: 'GET', env, request }
      ),
      supabaseRestRequest(
        'user_strategies?select=id,user_email,name,description',
        { method: 'GET', env, request }
      ),
      supabaseRestRequest(
        'user_strategy_notes?select=user_email,notes_text,updated_at',
        { method: 'GET', env, request }
      ),
    ]);
    const sessionRows =
      sessionsRes.status === 'fulfilled' && Array.isArray(sessionsRes.value)
        ? sessionsRes.value
        : [];
    const strategyRows =
      strategiesRes.status === 'fulfilled' && Array.isArray(strategiesRes.value)
        ? strategiesRes.value
        : [];
    const noteRows =
      notesRes.status === 'fulfilled' && Array.isArray(notesRes.value)
        ? notesRes.value
        : [];

    const isStarterSessionId = (id, email) => {
      const sId = String(id || '').trim();
      if (!sId) return true;
      if (sId.startsWith('__meta_')) return true;
      if (/^session-empty-/i.test(sId)) return true;
      if (!/^session-(normal|prop)-/i.test(sId)) return false;
      const slug =
        (String(email || '').split('@')[0] || '')
          .toLowerCase()
          .replace(/[^a-z0-9]/g, '')
          .slice(0, 12) || 'trader';
      if (sId === 'session-normal-trader' || sId === 'session-prop-trader') {
        return true;
      }
      if (
        sId === `session-normal-${slug}` ||
        sId === `session-prop-${slug}`
      ) {
        return true;
      }
      return true;
    };

    const isDefaultMindsetText = (text) => {
      const trimmed = typeof text === 'string' ? text.trim() : '';
      if (!trimmed) return true;
      return (
        trimmed.startsWith('MY TRADING PLAN\n\n• Wait for my setup.') ||
        trimmed.startsWith('MY TRADING PLAN\n\nYou can write your trading plan here')
      );
    };

    return users.map((user) => {
      const email = String(user.email || '').toLowerCase();
      const rawUserSessions = sessionRows.filter((r) => {
        if (String(r?.user_email || '').toLowerCase() !== email) return false;
        const innerOwner = String(r?.session_data?.userId || '').trim().toLowerCase();
        if (
          innerOwner &&
          innerOwner !== 'guest' &&
          innerOwner !== 'trader@chartflow.io' &&
          innerOwner !== email
        ) {
          return false;
        }
        return true;
      });
      const userSessions = rawUserSessions.filter(
        (s) =>
          !isStarterSessionId(s?.id, email) ||
          (Array.isArray(s?.session_data?.positions) &&
            s.session_data.positions.length > 0)
      );
      const userStrategies = strategyRows.filter(
        (r) => String(r?.user_email || '').toLowerCase() === email
      );
      const customStrategies = userStrategies.filter(
        (r) => !/^strat-[1-6]$/.test(String(r?.id || ''))
      );
      const userNote = noteRows.find(
        (r) => String(r?.user_email || '').toLowerCase() === email
      );
      const rawNoteText =
        typeof userNote?.notes_text === 'string' ? userNote.notes_text.trim() : '';
      const noteText = isDefaultMindsetText(rawNoteText) ? '' : rawNoteText;

      const nonStarterSessionIds = new Set([
        ...(Array.isArray(user.sessionIds) ? user.sessionIds : []).filter(
          (id) => !isStarterSessionId(id, email)
        ),
        ...userSessions.map((s) => String(s.id)),
      ]);

      const tradeCount = userSessions.reduce(
        (sum, s) =>
          sum +
          (Array.isArray(s?.session_data?.positions)
            ? s.session_data.positions.length
            : 0),
        0
      );

      const customStrategyName = customStrategies[0]?.name || '';
      const sessionMindsetText =
        userSessions
          .map((s) => s?.session_data?.mindsetNote?.text || '')
          .find((t) => !isDefaultMindsetText(t)) || '';
      const firstNoteLine =
        (noteText || sessionMindsetText)
          .split(/\r?\n/)
          .map((l) => l.replace(/^[#•*\-\s]+/, '').trim())
          .find(Boolean) || '';
      const sessionStrategyName =
        userSessions.find(
          (s) =>
            typeof s?.session_data?.strategyName === 'string' &&
            s.session_data.strategyName.trim().length > 0
        )?.session_data?.strategyName || '';

      const hasTradingPlan = Boolean(
        customStrategies.length > 0 ||
          noteText.length > 0 ||
          sessionMindsetText.length > 0 ||
          sessionStrategyName.length > 0
      );
      const tradingPlanName =
        customStrategyName || firstNoteLine || sessionStrategyName || null;
      const tradingPlanCount =
        customStrategies.length + (noteText || sessionMindsetText ? 1 : 0) ||
        (hasTradingPlan ? 1 : 0);

      return {
        ...user,
        sessionIds: Array.from(nonStarterSessionIds),
        sessionCount: nonStarterSessionIds.size,
        tradeCount,
        hasTradingPlan,
        tradingPlanName,
        tradingPlanCount,
      };
    });
  };

  const userByIdCache = new Map();
  const presenceWriteTs = new Map();
  const activityWriteTs = new Map();
  let cachedAdminUsers = null;
  let cachedAdminUsersAt = 0;
  let inflightAdminRead = null;
  let cachedSponsorship = null;
  let cachedSponsorshipAt = 0;

  return {
    get remote() {
      return isSupabaseConfigured(env);
    },
    get scope() {
      return isSupabaseConfigured(env) ? 'supabase' : 'localhost';
    },
    async findById(userId) {
      if (!userId || !isSafeIdentifier(String(userId))) return null;
      if (!isSupabaseConfigured(env)) {
        if (!fallbackStore) return null;
        if (typeof fallbackStore.findById === 'function') return fallbackStore.findById(userId);
        const all = await fallbackStore.read();
        return all.find((u) => u.id === userId) || null;
      }
      const nowMs = Date.now();
      const cached = userByIdCache.get(userId);
      if (cached && nowMs - cached.at < 15000) {
        return cached.user;
      }
      try {
        const rows = await supabaseRestRequest(
          `platform_users?id=eq.${encodeURIComponent(userId)}&select=*&limit=1`,
          { method: 'GET', env, request }
        );
        const found = Array.isArray(rows) && rows[0] ? rowToUser(rows[0]) : null;
        if (found) userByIdCache.set(userId, { user: found, at: nowMs });
        return found;
      } catch (err) {
        if (fallbackStore && (err.code === 'PGRST205' || err.status === 404)) {
          const all = await fallbackStore.read();
          return all.find((u) => u.id === userId) || null;
        }
        throw err;
      }
    },
    async findByEmail(email) {
      const cleanEmail = String(email || '').trim().toLowerCase();
      if (!cleanEmail || !isSafeEmailFormat(cleanEmail)) return null;
      if (!isSupabaseConfigured(env)) {
        if (!fallbackStore) return null;
        if (typeof fallbackStore.findByEmail === 'function') return fallbackStore.findByEmail(cleanEmail);
        const all = await fallbackStore.read();
        return all.find((u) => String(u.email || '').toLowerCase() === cleanEmail) || null;
      }
      try {
        const rows = await supabaseRestRequest(
          `platform_users?email=eq.${encodeURIComponent(cleanEmail)}&select=*&limit=1`,
          { method: 'GET', env, request }
        );
        const found = Array.isArray(rows) && rows[0] ? rowToUser(rows[0]) : null;
        if (found) userByIdCache.set(found.id, { user: found, at: Date.now() });
        return found;
      } catch (err) {
        if (fallbackStore && (err.code === 'PGRST205' || err.status === 404)) {
          const all = await fallbackStore.read();
          return all.find((u) => String(u.email || '').toLowerCase() === cleanEmail) || null;
        }
        throw err;
      }
    },
    async createUser(newUser) {
      if (!isSupabaseConfigured(env)) {
        if (!fallbackStore) throw new Error('Account store is not configured');
        return fallbackStore.change((users) => {
          if (users.some((u) => String(u.email || '').toLowerCase() === String(newUser.email || '').toLowerCase())) {
            return null;
          }
          users.push(newUser);
          return newUser;
        });
      }
      try {
        const existing = await this.findByEmail(newUser.email);
        if (existing) return null;
        const row = userToRow(newUser);
        await supabaseRestRequest('platform_users?on_conflict=email', {
          method: 'POST',
          prefer: 'resolution=merge-duplicates,return=minimal',
          body: [row],
          env,
          request,
        });
        userByIdCache.set(newUser.id, { user: newUser, at: Date.now() });
        cachedAdminUsers = null;
        return newUser;
      } catch (err) {
        if (fallbackStore && (err.code === 'PGRST205' || err.status === 404)) {
          return fallbackStore.change((users) => {
            if (users.some((u) => String(u.email || '').toLowerCase() === String(newUser.email || '').toLowerCase())) {
              return null;
            }
            users.push(newUser);
            return newUser;
          });
        }
        throw err;
      }
    },
    async recordLogin(user, nowIso) {
      if (!isSupabaseConfigured(env)) {
        if (!fallbackStore) throw new Error('Account store is not configured');
        return fallbackStore.change((users) => {
          const current = users.find((item) => item.id === user.id);
          if (!current) return null;
          current.loginCount = (current.loginCount || 0) + 1;
          current.lastLoginAt = nowIso;
          current.lastSeenAt = nowIso;
          return current;
        });
      }
      try {
        const updated = {
          ...user,
          loginCount: (user.loginCount || 0) + 1,
          lastLoginAt: nowIso,
          lastSeenAt: nowIso,
        };
        await supabaseRestRequest(
          `platform_users?id=eq.${encodeURIComponent(user.id)}`,
          {
            method: 'PATCH',
            prefer: 'return=minimal',
            body: {
              login_count: updated.loginCount,
              last_login_at: nowIso,
              last_seen_at: nowIso,
            },
            env,
            request,
          }
        );
        userByIdCache.set( user.id, { user: updated, at: Date.now() });
        cachedAdminUsers = null;
        return updated;
      } catch (err) {
        if (fallbackStore && (err.code === 'PGRST205' || err.status === 404)) {
          return fallbackStore.change((users) => {
            const current = users.find((item) => item.id === user.id);
            if (!current) return null;
            current.loginCount = (current.loginCount || 0) + 1;
            current.lastLoginAt = nowIso;
            current.lastSeenAt = nowIso;
            return current;
          });
        }
        throw err;
      }
    },
    async updatePassword(userId, passwordHash, nowIso = new Date().toISOString()) {
      if (!userId || !passwordHash) return null;
      if (!isSupabaseConfigured(env)) {
        if (!fallbackStore) throw new Error('Account store is not configured');
        return fallbackStore.change((users) => {
          const current = users.find((item) => item.id === userId);
          if (!current) return null;
          current.passwordHash = passwordHash;
          current.lastSeenAt = nowIso;
          return current;
        });
      }
      try {
        const existing = await this.findById(userId);
        if (!existing) return null;
        const updated = {
          ...existing,
          passwordHash,
          authSource: 'server',
          lastSeenAt: nowIso,
        };
        await supabaseRestRequest(
          `platform_users?id=eq.${encodeURIComponent(userId)}`,
          {
            method: 'PATCH',
            prefer: 'return=minimal',
            body: {
              password_hash: passwordHash,
              auth_source: 'server',
              last_seen_at: nowIso,
            },
            env,
            request,
          }
        );
        userByIdCache.set(userId, { user: updated, at: Date.now() });
        cachedAdminUsers = null;
        return updated;
      } catch (err) {
        if (fallbackStore && (err.code === 'PGRST205' || err.status === 404)) {
          return fallbackStore.change((users) => {
            const current = users.find((item) => item.id === userId);
            if (!current) return null;
            current.passwordHash = passwordHash;
            current.lastSeenAt = nowIso;
            return current;
          });
        }
        throw err;
      }
    },
    async touchUserActivity(accountId, sessionIds = [], nowMs = Date.now()) {
      if (!accountId) return;
      const nonStarterIds = (Array.isArray(sessionIds) ? sessionIds : [])
        .filter((id) => {
          const s = String(id || '');
          return !s.startsWith('__meta_') && !/^session-(normal|prop)-/.test(s);
        })
        .slice(0, 10000);
      const sig = nonStarterIds.join('|');
      const prev = activityWriteTs.get(accountId);
      const deltaSeconds =
        prev && nowMs > prev.at
          ? nowMs - prev.at <= 180000
            ? Math.round((nowMs - prev.at) / 1000)
            : 30
          : 30;
      const nextAccumulated = (prev?.accumulatedSec || 0) + Math.max(0, deltaSeconds);
      if (prev && nowMs - prev.at < 45000 && prev.sig === sig) {
        return;
      }
      activityWriteTs.set(accountId, { at: nowMs, sig, accumulatedSec: nextAccumulated });
      const nowIso = new Date(nowMs).toISOString();
      if (!isSupabaseConfigured(env)) {
        if (!fallbackStore) return;
        await fallbackStore.change((users) => {
          const user = users.find((u) => u.id === accountId);
          if (user) {
            user.lastSeenAt = nowIso;
            user.totalActiveSeconds = Math.max(0, Number(user.totalActiveSeconds || 0)) + Math.max(0, deltaSeconds);
            user.sessionIds = [...new Set([...stripMetaSessionIds(user.sessionIds || []), ...nonStarterIds])].slice(0, 10000);
          }
        });
        return;
      }
      try {
        const cached = userByIdCache.get(accountId)?.user;
        const baseActive = Math.max(0, Number(cached?.totalActiveSeconds || 0)) + Math.max(0, deltaSeconds);
        if (cached) {
          cached.lastSeenAt = nowIso;
          cached.totalActiveSeconds = baseActive;
        }
        const mergedCleanIds = [
          ...new Set([...stripMetaSessionIds(cached?.sessionIds || []), ...nonStarterIds]),
        ].slice(0, 10000);
        const patchBody = {
          last_seen_at: nowIso,
          session_ids: serializeSessionIdsWithMeta(
            mergedCleanIds,
            baseActive,
            Boolean(cached?.emailUnsubscribed)
          ),
        };
        await supabaseRestRequest(
          `platform_users?id=eq.${encodeURIComponent(accountId)}`,
          {
            method: 'PATCH',
            prefer: 'return=minimal',
            body: patchBody,
            env,
            request,
          }
        );
      } catch {
        // ignore transient activity heartbeat errors
      }
    },
    async read() {
      if (!isSupabaseConfigured(env)) {
        return fallbackStore ? fallbackStore.read() : [];
      }
      const nowMs = Date.now();
      if (cachedAdminUsers && nowMs - cachedAdminUsersAt < 5000) {
        return cachedAdminUsers;
      }
      if (inflightAdminRead) {
        return inflightAdminRead;
      }
      inflightAdminRead = (async () => {
        try {
          const users = await readFromSupabase();
          const enriched = await enrichUsersWithSupabaseActivity(users);
          cachedAdminUsers = enriched;
          cachedAdminUsersAt = Date.now();
          return enriched;
        } catch (err) {
          if (fallbackStore && (err.code === 'PGRST205' || err.status === 404)) {
            return fallbackStore.read();
          }
          throw err;
        } finally {
          inflightAdminRead = null;
        }
      })();
      return inflightAdminRead;
    },
    async change(operation) {
      if (!isSupabaseConfigured(env)) {
        if (!fallbackStore) throw new Error('Account store is not configured');
        return fallbackStore.change(operation);
      }
      try {
        const users = await readFromSupabase();
        const beforeSnapshot = new Map(
          users.map((u) => [u.email, JSON.stringify(userToRow(u))])
        );
        const result = await operation(users);
        const changedRows = users
          .filter((u) => beforeSnapshot.get(u.email) !== JSON.stringify(userToRow(u)))
          .map(userToRow);

        if (changedRows.length > 0) {
          await supabaseRestRequest('platform_users?on_conflict=email', {
            method: 'POST',
            prefer: 'resolution=merge-duplicates,return=minimal',
            body: changedRows,
            env,
            request,
          });
          cachedAdminUsers = null;
          userByIdCache.clear();
        }
        return result;
      } catch (err) {
        if (fallbackStore && (err.code === 'PGRST205' || err.status === 404)) {
          return fallbackStore.change(operation);
        }
        throw err;
      }
    },
    async recordPresence(visitorId, userId, nowMs = Date.now()) {
      if (!isSupabaseConfigured(env)) return false;
      const cacheKey = `${visitorId}:${userId || ''}`;
      const lastWrite = presenceWriteTs.get(cacheKey) || 0;
      if (nowMs - lastWrite < 45000) return true;
      presenceWriteTs.set(cacheKey, nowMs);
      if (presenceWriteTs.size > 10000) {
        const cutoff = nowMs - 180000;
        for (const [k, t] of presenceWriteTs) {
          if (t < cutoff) presenceWriteTs.delete(k);
        }
      }
      try {
        await supabaseRestRequest('visitor_presence?on_conflict=visitor_id', {
          method: 'POST',
          prefer: 'resolution=merge-duplicates,return=minimal',
          body: {
            visitor_id: visitorId,
            user_id: userId || null,
            last_seen_at: new Date(nowMs).toISOString(),
          },
          env,
          request,
        });
        return true;
      } catch {
        return false;
      }
    },
    async config() {
      let localCfg = null;
      if (fallbackStore) {
        try {
          localCfg = await fallbackStore.config();
        } catch {
          localCfg = null;
        }
      }
      if (localCfg?.email && localCfg?.passwordHash && localCfg?.sessionSecret) {
        return localCfg;
      }
      const cfg = resolveSupabaseConfig(env);
      if (!cfg) {
        throw new Error('Administrator configuration not found');
      }
      const derivedSecret =
        env.ADMIN_SESSION_SECRET ||
        createHmac('sha256', cfg.apiKey)
          .update(`chart-replay-session:${cfg.projectId}`)
          .digest('hex');
      return {
        email: env.ADMIN_EMAIL || localCfg?.email || '',
        passwordHash: env.ADMIN_PASSWORD_HASH || localCfg?.passwordHash || '',
        sessionSecret: derivedSecret,
        userAuthEnabled: true,
      };
    },
    async readSponsorship() {
      const nowMs = Date.now();
      if (cachedSponsorship && nowMs - cachedSponsorshipAt < 15000) {
        return cachedSponsorship;
      }
      if (isSupabaseConfigured(env)) {
        try {
          const remote = await readSupabaseSponsorship({ env, request });
          if (remote) {
            cachedSponsorship = remote;
            cachedSponsorshipAt = nowMs;
            return remote;
          }
        } catch {
          // Fall back to local store if remote table is not yet initialized
        }
      }
      if (fallbackStore && typeof fallbackStore.readSponsorship === 'function') {
        const fallback = await fallbackStore.readSponsorship();
        if (fallback) {
          cachedSponsorship = fallback;
          cachedSponsorshipAt = nowMs;
        }
        return fallback;
      }
      return null;
    },
    async saveSponsorship(sponsorship) {
      let savedRemote = null;
      if (isSupabaseConfigured(env)) {
        try {
          savedRemote = await saveSupabaseSponsorship(sponsorship, {
            env,
            request,
          });
        } catch (err) {
          if (
            !fallbackStore ||
            typeof fallbackStore.saveSponsorship !== 'function'
          ) {
            throw err;
          }
        }
      }
      if (fallbackStore && typeof fallbackStore.saveSponsorship === 'function') {
        try {
          await fallbackStore.saveSponsorship(sponsorship);
        } catch {
          // ignore local fallback write error when remote succeeded
        }
      }
      const finalSaved = savedRemote || sponsorship;
      cachedSponsorship = finalSaved;
      cachedSponsorshipAt = Date.now();
      return finalSaved;
    },
    async readAdBookings() {
      let remoteList = [];
      if (isSupabaseConfigured(env)) {
        try {
          const rows = await supabaseRestRequest(
            `custom_rule_profiles?user_email=eq.${encodeURIComponent(
              SPONSORSHIP_FALLBACK_EMAIL
            )}&id=eq.__platform_ad_bookings_v1__&select=rules_data&limit=1`,
            { env, request }
          );
          if (Array.isArray(rows) && Array.isArray(rows[0]?.rules_data)) {
            remoteList = rows[0].rules_data;
          }
        } catch {
          // Fall back to local store
        }
      }
      let localList = [];
      if (fallbackStore && typeof fallbackStore.readAdBookings === 'function') {
        try {
          localList = await fallbackStore.readAdBookings();
        } catch {
          // ignore
        }
      }
      const merged = new Map();
      for (const item of [...localList, ...remoteList]) {
        if (item && item.id) merged.set(item.id, item);
      }
      return Array.from(merged.values()).sort((a, b) =>
        String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
      );
    },
    async saveAdBooking(entry) {
      let savedLocal = entry;
      if (fallbackStore && typeof fallbackStore.saveAdBooking === 'function') {
        savedLocal = await fallbackStore.saveAdBooking(entry);
      }
      const allBookings = await this.readAdBookings();
      const next = [savedLocal, ...allBookings.filter((b) => b && b.id !== savedLocal.id)].slice(0, 250);
      if (isSupabaseConfigured(env)) {
        await supabaseRestRequest('custom_rule_profiles?on_conflict=user_email,id', {
          method: 'POST',
          prefer: 'resolution=merge-duplicates,return=minimal',
          body: {
            id: '__platform_ad_bookings_v1__',
            user_email: SPONSORSHIP_FALLBACK_EMAIL,
            name: '__platform_ad_bookings_v1__',
            description: 'Platform ad bookings, analytics, and support chat',
            rules_data: next,
            created_at: new Date().toISOString(),
          },
          env,
          request,
        });
      }
      return savedLocal;
    },
    async deleteAdBooking(id) {
      if (fallbackStore && typeof fallbackStore.deleteAdBooking === 'function') {
        await fallbackStore.deleteAdBooking(id);
      }
      const allBookings = await this.readAdBookings();
      const next = allBookings.filter((b) => b && b.id !== id);
      if (isSupabaseConfigured(env)) {
        await supabaseRestRequest('custom_rule_profiles?on_conflict=user_email,id', {
          method: 'POST',
          prefer: 'resolution=merge-duplicates,return=minimal',
          body: {
            id: '__platform_ad_bookings_v1__',
            user_email: SPONSORSHIP_FALLBACK_EMAIL,
            name: '__platform_ad_bookings_v1__',
            description: 'Platform ad bookings, analytics, and support chat',
            rules_data: next,
            created_at: new Date().toISOString(),
          },
          env,
          request,
        });
      }
      return true;
    },
    async readAdSettings() {
      if (isSupabaseConfigured(env)) {
        try {
          const rows = await supabaseRestRequest(
            `custom_rule_profiles?user_email=eq.${encodeURIComponent(
              SPONSORSHIP_FALLBACK_EMAIL
            )}&id=eq.__platform_ad_settings_v1__&select=rules_data&limit=1`,
            { env, request }
          );
          if (Array.isArray(rows) && rows[0]?.rules_data && typeof rows[0].rules_data === 'object') {
            return {
              adsEnabled: rows[0].rules_data.adsEnabled !== false,
              updatedAt: rows[0].rules_data.updatedAt,
            };
          }
        } catch {
          // Fall back to local store
        }
      }
      if (fallbackStore && typeof fallbackStore.readAdSettings === 'function') {
        try {
          return await fallbackStore.readAdSettings();
        } catch {
          // ignore
        }
      }
      return { adsEnabled: true };
    },
    async saveAdSettings(settings) {
      const normalized = {
        adsEnabled: settings?.adsEnabled !== false,
        updatedAt: settings?.updatedAt || new Date().toISOString(),
      };
      if (fallbackStore && typeof fallbackStore.saveAdSettings === 'function') {
        try {
          await fallbackStore.saveAdSettings(normalized);
        } catch {
          // ignore
        }
      }
      if (isSupabaseConfigured(env)) {
        await supabaseRestRequest('custom_rule_profiles?on_conflict=user_email,id', {
          method: 'POST',
          prefer: 'resolution=merge-duplicates,return=minimal',
          body: {
            id: '__platform_ad_settings_v1__',
            user_email: SPONSORSHIP_FALLBACK_EMAIL,
            name: '__platform_ad_settings_v1__',
            description: 'Platform global advertisement toggle',
            rules_data: normalized,
            created_at: normalized.updatedAt,
          },
          env,
          request,
        });
      }
      return normalized;
    },
    async readFeedback() {
      const results = [];
      if (isSupabaseConfigured(env)) {
        try {
          const remote = await readSupabaseFeedback({ env, request });
          if (Array.isArray(remote)) results.push(...remote);
        } catch {
          // fall back
        }
      }
      if (fallbackStore && typeof fallbackStore.readFeedback === 'function') {
        try {
          const local = await fallbackStore.readFeedback();
          if (Array.isArray(local)) results.push(...local);
        } catch {
          // ignore
        }
      }
      const byId = new Map();
      for (const item of results) {
        if (item && item.id && !byId.has(item.id)) {
          byId.set(item.id, item);
        }
      }
      return Array.from(byId.values()).sort(
        (a, b) => (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0)
      );
    },
    async saveFeedback(entry) {
      let savedRemote = null;
      if (isSupabaseConfigured(env)) {
        try {
          savedRemote = await saveSupabaseFeedback(entry, { env, request });
        } catch (err) {
          if (!fallbackStore || typeof fallbackStore.saveFeedback !== 'function') {
            throw err;
          }
        }
      }
      if (fallbackStore && typeof fallbackStore.saveFeedback === 'function') {
        try {
          await fallbackStore.saveFeedback(savedRemote || entry);
        } catch {
          // ignore local fallback write error when remote succeeded
        }
      }
      return savedRemote || entry;
    },
    async readFeedbackEmails() {
      const results = [];
      if (isSupabaseConfigured(env)) {
        try {
          const remote = await readSupabaseFeedbackEmails({ env, request });
          if (Array.isArray(remote)) results.push(...remote);
        } catch {
          // fall back
        }
      }
      if (fallbackStore && typeof fallbackStore.readFeedbackEmails === 'function') {
        try {
          const local = await fallbackStore.readFeedbackEmails();
          if (Array.isArray(local)) results.push(...local);
        } catch {
          // ignore
        }
      }
      const byId = new Map();
      for (const item of results) {
        if (item && item.id && !byId.has(item.id)) {
          byId.set(item.id, item);
        }
      }
      return Array.from(byId.values()).sort(
        (a, b) => (Date.parse(b.sentAt || '') || 0) - (Date.parse(a.sentAt || '') || 0)
      );
    },
    async recordFeedbackEmail(logEntry) {
      let savedRemote = null;
      if (isSupabaseConfigured(env)) {
        try {
          savedRemote = await saveSupabaseFeedbackEmailLog(logEntry, {
            env,
            request,
          });
        } catch {
          // ignore and fall back
        }
      }
      if (fallbackStore && typeof fallbackStore.recordFeedbackEmail === 'function') {
        try {
          await fallbackStore.recordFeedbackEmail(savedRemote || logEntry);
        } catch {
          // ignore
        }
      }
      return savedRemote || logEntry;
    },
    async readContactInquiries() {
      const results = [];
      if (isSupabaseConfigured(env)) {
        try {
          const remote = await readSupabaseContactInquiries({ env, request });
          if (Array.isArray(remote)) results.push(...remote);
        } catch {
          // fall back
        }
      }
      if (fallbackStore && typeof fallbackStore.readContactInquiries === 'function') {
        try {
          const local = await fallbackStore.readContactInquiries();
          if (Array.isArray(local)) results.push(...local);
        } catch {
          // ignore
        }
      }
      const byId = new Map();
      for (const item of results) {
        if (item && item.id && !byId.has(item.id)) {
          byId.set(item.id, item);
        }
      }
      return Array.from(byId.values()).sort(
        (a, b) => (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0)
      );
    },
    async saveContactInquiry(entry) {
      let savedRemote = null;
      if (isSupabaseConfigured(env)) {
        try {
          savedRemote = await saveSupabaseContactInquiry(entry, { env, request });
        } catch (err) {
          if (!fallbackStore || typeof fallbackStore.saveContactInquiry !== 'function') {
            throw err;
          }
        }
      }
      if (fallbackStore && typeof fallbackStore.saveContactInquiry === 'function') {
        try {
          await fallbackStore.saveContactInquiry(savedRemote || entry);
        } catch {
          // ignore local fallback write error when remote succeeded
        }
      }
      return savedRemote || entry;
    },
    async readNewsletters() {
      const results = [];
      if (isSupabaseConfigured(env)) {
        try {
          const remote = await readSupabaseNewsletters({ env, request });
          if (Array.isArray(remote)) results.push(...remote);
        } catch {
          // fall back
        }
      }
      if (fallbackStore && typeof fallbackStore.readNewsletters === 'function') {
        try {
          const local = await fallbackStore.readNewsletters();
          if (Array.isArray(local)) results.push(...local);
        } catch {
          // ignore
        }
      }
      const byId = new Map();
      for (const item of results) {
        if (item && item.id && !byId.has(item.id)) {
          byId.set(item.id, item);
        }
      }
      return Array.from(byId.values()).sort(
        (a, b) => (Number(a.dayNumber) || 0) - (Number(b.dayNumber) || 0)
      );
    },
    async saveNewsletters(items) {
      const list = Array.isArray(items) ? items : [];
      let savedRemote = null;
      if (isSupabaseConfigured(env)) {
        try {
          savedRemote = await saveSupabaseNewsletters(list, { env, request });
        } catch (err) {
          if (!fallbackStore || typeof fallbackStore.saveNewsletters !== 'function') {
            throw err;
          }
        }
      }
      if (fallbackStore && typeof fallbackStore.saveNewsletters === 'function') {
        try {
          await fallbackStore.saveNewsletters(savedRemote || list);
        } catch {
          // ignore local fallback write error when remote succeeded
        }
      }
      return savedRemote || list;
    },
    async readNewsletterLogs() {
      const results = [];
      if (isSupabaseConfigured(env)) {
        try {
          const remote = await readSupabaseNewsletterLogs({ env, request });
          if (Array.isArray(remote)) results.push(...remote);
        } catch {
          // fall back
        }
      }
      if (fallbackStore && typeof fallbackStore.readNewsletterLogs === 'function') {
        try {
          const local = await fallbackStore.readNewsletterLogs();
          if (Array.isArray(local)) results.push(...local);
        } catch {
          // ignore
        }
      }
      const byId = new Map();
      for (const item of results) {
        if (item && item.id && !byId.has(item.id)) {
          byId.set(item.id, item);
        }
      }
      return Array.from(byId.values()).sort(
        (a, b) => (Date.parse(b.sentAt || '') || 0) - (Date.parse(a.sentAt || '') || 0)
      );
    },
    async recordNewsletterLog(entry) {
      let savedRemote = null;
      if (isSupabaseConfigured(env)) {
        try {
          savedRemote = await saveSupabaseNewsletterLog(entry, { env, request });
        } catch {
          // ignore and fall back
        }
      }
      if (fallbackStore && typeof fallbackStore.recordNewsletterLog === 'function') {
        try {
          await fallbackStore.recordNewsletterLog(savedRemote || entry);
        } catch {
          // ignore
        }
      }
      return savedRemote || entry;
    },
  };
}

const SPONSORSHIP_FALLBACK_PROFILE_ID = '__platform_sponsorship_v1__';
const SPONSORSHIP_FALLBACK_EMAIL = 'admin@chartreplay.co.za';

function mapSponsorshipRow(row) {
  if (!row || typeof row !== 'object') return null;
  const enabledVal =
    typeof row.enabled === 'boolean'
      ? row.enabled
      : typeof row.rules_data?.enabled === 'boolean'
      ? row.rules_data.enabled
      : false;
  const src = row.rules_data && typeof row.rules_data === 'object' ? row.rules_data : row;
  const rawLight = src.logoLightUrl || src.logo_light_url || '';
  const rawDark = src.logoDarkUrl || src.logo_dark_url || '';
  const cleanName = (src.sponsorName || src.sponsor_name || 'Chart Replay').trim();
  return {
    enabled: enabledVal,
    sponsorName: cleanName.toUpperCase() === 'XM' ? 'Chart Replay' : cleanName,
    badgeText: src.badgeText || src.badge_text || 'Ad',
    headlinePrefix:
      src.headlinePrefix ||
      src.headline_prefix ||
      "Today's session is supported by",
    subtext: src.subtext || 'Preparing your chart workspace for',
    footerLeftText:
      src.footerLeftText ||
      src.footer_left_text ||
      'Loading candles & analysis tools…',
    footerRightText:
      src.footerRightText ||
      src.footer_right_text ||
      'Click anywhere to skip',
    accentColor: src.accentColor || src.accent_color || '#10b981',
    logoLightUrl: /xm-logo/i.test(rawLight) ? '' : rawLight,
    logoDarkUrl: /xm-logo/i.test(rawDark) ? '' : rawDark,
    updatedBy: src.updatedBy || src.updated_by || 'admin',
    updatedAt: src.updatedAt || src.updated_at || row.updated_at || new Date().toISOString(),
  };
}

export async function readSupabaseSponsorship({
  env = process.env,
  request = fetch,
} = {}) {
  let primaryConfig = null;
  try {
    const rows = await supabaseRestRequest(
      'platform_sponsorship?id=eq.active&select=*&limit=1',
      { method: 'GET', env, request }
    );
    if (Array.isArray(rows) && rows.length > 0 && rows[0]) {
      primaryConfig = mapSponsorshipRow(rows[0]);
    }
  } catch (err) {
    if (err.code !== 'PGRST205' && err.status !== 404) {
      // continue to check fallback
    }
  }

  let fallbackConfig = null;
  try {
    const fallbackRows = await supabaseRestRequest(
      `custom_rule_profiles?user_email=eq.${encodeURIComponent(
        SPONSORSHIP_FALLBACK_EMAIL
      )}&id=eq.${SPONSORSHIP_FALLBACK_PROFILE_ID}&select=rules_data,updated_at&limit=1`,
      { method: 'GET', env, request }
    );
    if (Array.isArray(fallbackRows) && fallbackRows.length > 0 && fallbackRows[0]?.rules_data) {
      fallbackConfig = mapSponsorshipRow(fallbackRows[0]);
    }
  } catch {
    // ignore
  }

  if (fallbackConfig && primaryConfig) {
    const fbTime = Date.parse(fallbackConfig.updatedAt || '') || 0;
    const prTime = Date.parse(primaryConfig.updatedAt || '') || 0;
    return fbTime >= prTime ? fallbackConfig : primaryConfig;
  }
  return fallbackConfig || primaryConfig || null;
}

export async function saveSupabaseSponsorship(
  sponsorship,
  { env = process.env, request = fetch } = {}
) {
  const updatedAt = sponsorship.updatedAt || new Date().toISOString();
  const normalized = {
    ...sponsorship,
    enabled: sponsorship.enabled !== false,
    updatedAt,
  };
  let savedPrimary = false;
  try {
    await supabaseRestRequest('platform_sponsorship?on_conflict=id', {
      method: 'POST',
      prefer: 'resolution=merge-duplicates,return=minimal',
      body: {
        id: 'active',
        enabled: normalized.enabled,
        sponsor_name: normalized.sponsorName,
        badge_text: normalized.badgeText,
        headline_prefix: normalized.headlinePrefix,
        subtext: normalized.subtext,
        footer_left_text: normalized.footerLeftText,
        footer_right_text: normalized.footerRightText,
        accent_color: normalized.accentColor,
        logo_light_url: normalized.logoLightUrl,
        logo_dark_url: normalized.logoDarkUrl,
        updated_by: normalized.updatedBy || 'admin',
        updated_at: updatedAt,
      },
      env,
      request,
    });
    savedPrimary = true;
  } catch (err) {
    if (err.code !== 'PGRST205' && err.status !== 404) {
      throw err;
    }
  }

  // Also persist to custom_rule_profiles fallback so Supabase cloud persistence works even if platform_sponsorship migration hasn't run
  try {
    await supabaseRestRequest('custom_rule_profiles?on_conflict=user_email,id', {
      method: 'POST',
      prefer: 'resolution=merge-duplicates,return=minimal',
      body: {
        id: SPONSORSHIP_FALLBACK_PROFILE_ID,
        user_email: SPONSORSHIP_FALLBACK_EMAIL,
        name: SPONSORSHIP_FALLBACK_PROFILE_ID,
        description: 'Platform chart sponsorship configuration',
        rules_data: normalized,
        created_at: updatedAt,
      },
      env,
      request,
    });
  } catch (fallbackErr) {
    if (!savedPrimary) throw fallbackErr;
  }

  return normalized;
}

export async function saveSupabaseWaitlist(
  entry,
  { env = process.env, request = fetch } = {}
) {
  await supabaseRestRequest('waitlist_entries?on_conflict=email', {
    method: 'POST',
    prefer: 'resolution=ignore-duplicates,return=minimal',
    body: {
      email: entry.email,
      name: entry.name,
      consent: entry.consent === true,
      consent_version: entry.consentVersion || 'launch-updates-v1',
      source: entry.source || 'coming-soon',
      joined_at: entry.joinedAt || new Date().toISOString(),
    },
    env,
    request,
  });
}

export async function readSupabaseWaitlist({
  env = process.env,
  request = fetch,
} = {}) {
  const rows = await supabaseRestRequest(
    'waitlist_entries?select=name,email,joined_at,consent,consent_version,source&order=joined_at.desc',
    { method: 'GET', env, request }
  );
  if (!Array.isArray(rows)) return [];
  return rows
    .filter(
      (row) =>
        row &&
        typeof row.email === 'string' &&
        Number.isFinite(Date.parse(row.joined_at))
    )
    .map((row) => ({
      name: typeof row.name === 'string' ? row.name : '',
      email: row.email,
      joinedAt: row.joined_at,
      consent: row.consent === true,
      consentVersion: row.consent_version || null,
    }));
}

const FEEDBACK_FALLBACK_PROFILE_ID = '__platform_feedback_v1__';
const FEEDBACK_EMAIL_LOGS_FALLBACK_ID = '__feedback_email_logs_v1__';

function mapFeedbackRow(row) {
  if (!row || typeof row !== 'object') return null;
  const rUserFriendliness = Math.min(
    5,
    Math.max(
      1,
      Number(row.rating_user_friendliness ?? row.ratingUserFriendliness ?? 5) || 5
    )
  );
  const rCharts = Math.min(
    5,
    Math.max(1, Number(row.rating_charts ?? row.ratingCharts ?? 5) || 5)
  );
  const rSmoothness = Math.min(
    5,
    Math.max(1, Number(row.rating_smoothness ?? row.ratingSmoothness ?? 5) || 5)
  );
  const overall = Number(
    ((rUserFriendliness + rCharts + rSmoothness) / 3).toFixed(2)
  );
  return {
    id: String(row.id || ''),
    userId: row.user_id || row.userId || null,
    userEmail: String(row.user_email || row.userEmail || '').toLowerCase(),
    userName: String(row.user_name || row.userName || 'Trader'),
    ratingUserFriendliness: rUserFriendliness,
    ratingCharts: rCharts,
    ratingSmoothness: rSmoothness,
    overallRating: overall,
    improvementsText: String(
      row.improvements_text ?? row.improvementsText ?? ''
    ),
    favoriteText: String(row.favorite_text ?? row.favoriteText ?? ''),
    source: String(row.source || 'email_link'),
    createdAt:
      row.created_at || row.createdAt || new Date().toISOString(),
  };
}

export async function readSupabaseFeedback({
  env = process.env,
  request = fetch,
} = {}) {
  const combined = [];
  try {
    const rows = await supabaseRestRequest(
      'platform_feedback?select=*&order=created_at.desc&limit=500',
      { method: 'GET', env, request }
    );
    if (Array.isArray(rows)) {
      for (const r of rows) {
        const mapped = mapFeedbackRow(r);
        if (mapped && mapped.id) combined.push(mapped);
      }
    }
  } catch (err) {
    if (err.code !== 'PGRST205' && err.status !== 404) {
      // continue to fallback
    }
  }

  try {
    const fallbackRows = await supabaseRestRequest(
      `custom_rule_profiles?user_email=eq.${encodeURIComponent(
        SPONSORSHIP_FALLBACK_EMAIL
      )}&id=eq.${FEEDBACK_FALLBACK_PROFILE_ID}&select=rules_data&limit=1`,
      { method: 'GET', env, request }
    );
    const items = fallbackRows?.[0]?.rules_data?.items;
    if (Array.isArray(items)) {
      for (const item of items) {
        const mapped = mapFeedbackRow(item);
        if (mapped && mapped.id) combined.push(mapped);
      }
    }
  } catch {
    // ignore
  }

  const byId = new Map();
  for (const item of combined) {
    if (!byId.has(item.id)) byId.set(item.id, item);
  }
  return Array.from(byId.values()).sort(
    (a, b) =>
      (Date.parse(b.createdAt || '') || 0) -
      (Date.parse(a.createdAt || '') || 0)
  );
}

export async function saveSupabaseFeedback(
  entry,
  { env = process.env, request = fetch } = {}
) {
  const normalized = mapFeedbackRow({
    ...entry,
    created_at: entry.createdAt || new Date().toISOString(),
  });
  let savedPrimary = false;
  try {
    await supabaseRestRequest('platform_feedback?on_conflict=id', {
      method: 'POST',
      prefer: 'resolution=merge-duplicates,return=minimal',
      body: {
        id: normalized.id,
        user_id: normalized.userId || null,
        user_email: normalized.userEmail,
        user_name: normalized.userName,
        rating_user_friendliness: normalized.ratingUserFriendliness,
        rating_charts: normalized.ratingCharts,
        rating_smoothness: normalized.ratingSmoothness,
        overall_rating: normalized.overallRating,
        improvements_text: normalized.improvementsText,
        favorite_text: normalized.favoriteText,
        source: normalized.source,
        created_at: normalized.createdAt,
      },
      env,
      request,
    });
    savedPrimary = true;
  } catch (err) {
    if (err.code !== 'PGRST205' && err.status !== 404) {
      // fall through to custom_rule_profiles backup
    }
  }

  try {
    let existingItems = [];
    try {
      const fallbackRows = await supabaseRestRequest(
        `custom_rule_profiles?user_email=eq.${encodeURIComponent(
          SPONSORSHIP_FALLBACK_EMAIL
        )}&id=eq.${FEEDBACK_FALLBACK_PROFILE_ID}&select=rules_data&limit=1`,
        { method: 'GET', env, request }
      );
      if (Array.isArray(fallbackRows?.[0]?.rules_data?.items)) {
        existingItems = fallbackRows[0].rules_data.items;
      }
    } catch {
      existingItems = [];
    }
    const mergedItems = [
      normalized,
      ...existingItems.filter((it) => it && it.id !== normalized.id),
    ].slice(0, 500);
    await supabaseRestRequest('custom_rule_profiles?on_conflict=user_email,id', {
      method: 'POST',
      prefer: 'resolution=merge-duplicates,return=minimal',
      body: {
        id: FEEDBACK_FALLBACK_PROFILE_ID,
        user_email: SPONSORSHIP_FALLBACK_EMAIL,
        name: FEEDBACK_FALLBACK_PROFILE_ID,
        description: 'Platform trader feedback and star ratings',
        rules_data: {
          id: FEEDBACK_FALLBACK_PROFILE_ID,
          items: mergedItems,
          updatedAt: normalized.createdAt,
        },
        created_at: normalized.createdAt,
      },
      env,
      request,
    });
  } catch (fallbackErr) {
    if (!savedPrimary) throw fallbackErr;
  }

  return normalized;
}

export async function readSupabaseFeedbackEmails({
  env = process.env,
  request = fetch,
} = {}) {
  const combined = [];
  try {
    const rows = await supabaseRestRequest(
      'feedback_email_logs?select=*&order=sent_at.desc&limit=500',
      { method: 'GET', env, request }
    );
    if (Array.isArray(rows)) {
      for (const r of rows) {
        if (r && r.id) {
          combined.push({
            id: String(r.id),
            userEmail: String(r.user_email || '').toLowerCase(),
            userName: String(r.user_name || 'Trader'),
            sentBy: String(r.sent_by || 'admin'),
            deliveryStatus: String(r.delivery_status || 'sent'),
            sentAt: r.sent_at || new Date().toISOString(),
          });
        }
      }
    }
  } catch {
    // ignore if table not yet migrated
  }

  try {
    const fallbackRows = await supabaseRestRequest(
      `custom_rule_profiles?user_email=eq.${encodeURIComponent(
        SPONSORSHIP_FALLBACK_EMAIL
      )}&id=eq.${FEEDBACK_EMAIL_LOGS_FALLBACK_ID}&select=rules_data&limit=1`,
      { method: 'GET', env, request }
    );
    const items = fallbackRows?.[0]?.rules_data?.items;
    if (Array.isArray(items)) {
      for (const item of items) {
        if (item && item.id) combined.push(item);
      }
    }
  } catch {
    // ignore
  }

  const byId = new Map();
  for (const item of combined) {
    const prev = byId.get(item.id);
    if (!prev) {
      byId.set(item.id, item);
    } else {
      byId.set(item.id, {
        ...item,
        ...prev,
        resendEmailId: prev.resendEmailId || item.resendEmailId || null,
        deliveryError: prev.deliveryError || item.deliveryError || null,
      });
    }
  }
  return Array.from(byId.values()).sort(
    (a, b) =>
      (Date.parse(b.sentAt || '') || 0) - (Date.parse(a.sentAt || '') || 0)
  );
}

export async function saveSupabaseFeedbackEmailLog(
  logEntry,
  { env = process.env, request = fetch } = {}
) {
  const normalized = {
    id: String(logEntry.id || ''),
    userEmail: String(logEntry.userEmail || '').toLowerCase(),
    userName: String(logEntry.userName || 'Trader'),
    sentBy: String(logEntry.sentBy || 'admin'),
    deliveryStatus: String(logEntry.deliveryStatus || 'sent'),
    resendEmailId: logEntry.resendEmailId ? String(logEntry.resendEmailId) : null,
    deliveryError: logEntry.deliveryError
      ? String(logEntry.deliveryError).slice(0, 300)
      : null,
    sentAt: logEntry.sentAt || new Date().toISOString(),
  };

  let savedPrimary = false;
  try {
    await supabaseRestRequest('feedback_email_logs?on_conflict=id', {
      method: 'POST',
      prefer: 'resolution=merge-duplicates,return=minimal',
      body: {
        id: normalized.id,
        user_email: normalized.userEmail,
        user_name: normalized.userName,
        sent_by: normalized.sentBy,
        delivery_status: normalized.deliveryStatus,
        sent_at: normalized.sentAt,
      },
      env,
      request,
    });
    savedPrimary = true;
  } catch {
    // fall through
  }

  try {
    let existingItems = [];
    try {
      const fallbackRows = await supabaseRestRequest(
        `custom_rule_profiles?user_email=eq.${encodeURIComponent(
          SPONSORSHIP_FALLBACK_EMAIL
        )}&id=eq.${FEEDBACK_EMAIL_LOGS_FALLBACK_ID}&select=rules_data&limit=1`,
        { method: 'GET', env, request }
      );
      if (Array.isArray(fallbackRows?.[0]?.rules_data?.items)) {
        existingItems = fallbackRows[0].rules_data.items;
      }
    } catch {
      existingItems = [];
    }
    const mergedItems = [
      normalized,
      ...existingItems.filter((it) => it && it.id !== normalized.id),
    ].slice(0, 500);
    await supabaseRestRequest('custom_rule_profiles?on_conflict=user_email,id', {
      method: 'POST',
      prefer: 'resolution=merge-duplicates,return=minimal',
      body: {
        id: FEEDBACK_EMAIL_LOGS_FALLBACK_ID,
        user_email: SPONSORSHIP_FALLBACK_EMAIL,
        name: FEEDBACK_EMAIL_LOGS_FALLBACK_ID,
        description: 'Platform feedback email delivery logs',
        rules_data: {
          id: FEEDBACK_EMAIL_LOGS_FALLBACK_ID,
          items: mergedItems,
          updatedAt: normalized.sentAt,
        },
        created_at: normalized.sentAt,
      },
      env,
      request,
    });
  } catch (fallbackErr) {
    if (!savedPrimary) throw fallbackErr;
  }

  return normalized;
}

const CONTACT_INQUIRIES_FALLBACK_ID = '__contact_inquiries_v1__';
const VALID_CONTACT_CATEGORIES = new Set([
  'general_inquiry',
  'partnership',
  'improvement',
  'bug',
]);

function normalizeContactCategory(raw) {
  const clean = String(raw || 'general_inquiry').trim().toLowerCase();
  if (clean === 'inquiry' || clean === 'general') return 'general_inquiry';
  if (clean === 'partner') return 'partnership';
  return VALID_CONTACT_CATEGORIES.has(clean) ? clean : 'general_inquiry';
}

function mapContactInquiryRow(row) {
  if (!row || typeof row !== 'object') return null;
  return {
    id: String(row.id || ''),
    userId: row.user_id || row.userId || null,
    userEmail: String(row.user_email || row.userEmail || row.email || '').toLowerCase(),
    userName: String(row.user_name || row.userName || row.name || 'Trader'),
    category: normalizeContactCategory(row.category),
    subject: String(row.subject || ''),
    message: String(row.message || ''),
    recipientEmail: String(
      row.recipient_email || row.recipientEmail || 'info@voomay.co.za'
    ).toLowerCase(),
    emailSent: Boolean(row.email_sent ?? row.emailSent ?? false),
    source: String(row.source || 'contact_page'),
    createdAt: row.created_at || row.createdAt || new Date().toISOString(),
  };
}

export async function readSupabaseContactInquiries({
  env = process.env,
  request = fetch,
} = {}) {
  const combined = [];
  try {
    const rows = await supabaseRestRequest(
      'contact_inquiries?select=*&order=created_at.desc&limit=500',
      { method: 'GET', env, request }
    );
    if (Array.isArray(rows)) {
      for (const r of rows) {
        const mapped = mapContactInquiryRow(r);
        if (mapped && mapped.id) combined.push(mapped);
      }
    }
  } catch {
    // continue to fallback
  }

  try {
    const fallbackRows = await supabaseRestRequest(
      `custom_rule_profiles?user_email=eq.${encodeURIComponent(
        SPONSORSHIP_FALLBACK_EMAIL
      )}&id=eq.${CONTACT_INQUIRIES_FALLBACK_ID}&select=rules_data&limit=1`,
      { method: 'GET', env, request }
    );
    const items = fallbackRows?.[0]?.rules_data?.items;
    if (Array.isArray(items)) {
      for (const item of items) {
        const mapped = mapContactInquiryRow(item);
        if (mapped && mapped.id) combined.push(mapped);
      }
    }
  } catch {
    // ignore
  }

  const byId = new Map();
  for (const item of combined) {
    if (!byId.has(item.id)) byId.set(item.id, item);
  }
  return Array.from(byId.values()).sort(
    (a, b) =>
      (Date.parse(b.createdAt || '') || 0) -
      (Date.parse(a.createdAt || '') || 0)
  );
}

export async function saveSupabaseContactInquiry(
  entry,
  { env = process.env, request = fetch } = {}
) {
  const normalized = mapContactInquiryRow({
    ...entry,
    created_at: entry.createdAt || new Date().toISOString(),
  });
  let savedPrimary = false;
  try {
    await supabaseRestRequest('contact_inquiries?on_conflict=id', {
      method: 'POST',
      prefer: 'resolution=merge-duplicates,return=minimal',
      body: {
        id: normalized.id,
        user_id: normalized.userId || null,
        user_email: normalized.userEmail,
        user_name: normalized.userName,
        category: normalized.category,
        subject: normalized.subject,
        message: normalized.message,
        recipient_email: normalized.recipientEmail,
        email_sent: normalized.emailSent,
        source: normalized.source,
        created_at: normalized.createdAt,
      },
      env,
      request,
    });
    savedPrimary = true;
  } catch {
    // fall through to custom_rule_profiles backup
  }

  try {
    let existingItems = [];
    try {
      const fallbackRows = await supabaseRestRequest(
        `custom_rule_profiles?user_email=eq.${encodeURIComponent(
          SPONSORSHIP_FALLBACK_EMAIL
        )}&id=eq.${CONTACT_INQUIRIES_FALLBACK_ID}&select=rules_data&limit=1`,
        { method: 'GET', env, request }
      );
      if (Array.isArray(fallbackRows?.[0]?.rules_data?.items)) {
        existingItems = fallbackRows[0].rules_data.items;
      }
    } catch {
      existingItems = [];
    }
    const mergedItems = [
      normalized,
      ...existingItems.filter((it) => it && it.id !== normalized.id),
    ].slice(0, 500);
    await supabaseRestRequest('custom_rule_profiles?on_conflict=user_email,id', {
      method: 'POST',
      prefer: 'resolution=merge-duplicates,return=minimal',
      body: {
        id: CONTACT_INQUIRIES_FALLBACK_ID,
        user_email: SPONSORSHIP_FALLBACK_EMAIL,
        name: CONTACT_INQUIRIES_FALLBACK_ID,
        description: 'Platform contact us inquiries and messages',
        rules_data: {
          id: CONTACT_INQUIRIES_FALLBACK_ID,
          items: mergedItems,
          updatedAt: normalized.createdAt,
        },
        created_at: normalized.createdAt,
      },
      env,
      request,
    });
  } catch (fallbackErr) {
    if (!savedPrimary) throw fallbackErr;
  }

  return normalized;
}

const NEWSLETTERS_FALLBACK_ID = '__platform_newsletters_v1__';
const NEWSLETTER_LOGS_FALLBACK_ID = '__newsletter_email_logs_v1__';

export async function readSupabaseNewsletters({
  env = process.env,
  request = fetch,
} = {}) {
  try {
    const fallbackRows = await supabaseRestRequest(
      `custom_rule_profiles?user_email=eq.${encodeURIComponent(
        SPONSORSHIP_FALLBACK_EMAIL
      )}&id=eq.${NEWSLETTERS_FALLBACK_ID}&select=rules_data&limit=1`,
      { method: 'GET', env, request }
    );
    const items = fallbackRows?.[0]?.rules_data?.items;
    if (Array.isArray(items)) {
      return items.filter((item) => item && item.id);
    }
  } catch {
    // ignore
  }
  return [];
}

export async function saveSupabaseNewsletters(
  items,
  { env = process.env, request = fetch } = {}
) {
  const normalizedList = (Array.isArray(items) ? items : []).filter(
    (it) => it && it.id
  );
  const nowIso = new Date().toISOString();
  await supabaseRestRequest('custom_rule_profiles?on_conflict=user_email,id', {
    method: 'POST',
    prefer: 'resolution=merge-duplicates,return=minimal',
    body: {
      id: NEWSLETTERS_FALLBACK_ID,
      user_email: SPONSORSHIP_FALLBACK_EMAIL,
      name: NEWSLETTERS_FALLBACK_ID,
      description: 'Platform personalized trader motivation newsletters & schedules',
      rules_data: {
        id: NEWSLETTERS_FALLBACK_ID,
        items: normalizedList,
        updatedAt: nowIso,
      },
      created_at: nowIso,
    },
    env,
    request,
  });
  return normalizedList;
}

export async function readSupabaseNewsletterLogs({
  env = process.env,
  request = fetch,
} = {}) {
  try {
    const fallbackRows = await supabaseRestRequest(
      `custom_rule_profiles?user_email=eq.${encodeURIComponent(
        SPONSORSHIP_FALLBACK_EMAIL
      )}&id=eq.${NEWSLETTER_LOGS_FALLBACK_ID}&select=rules_data&limit=1`,
      { method: 'GET', env, request }
    );
    const items = fallbackRows?.[0]?.rules_data?.items;
    if (Array.isArray(items)) {
      return items
        .filter((item) => item && item.id)
        .sort(
          (a, b) =>
            (Date.parse(b.sentAt || '') || 0) -
            (Date.parse(a.sentAt || '') || 0)
        );
    }
  } catch {
    // ignore
  }
  return [];
}

export async function saveSupabaseNewsletterLog(
  logEntry,
  { env = process.env, request = fetch } = {}
) {
  const normalized = {
    id: String(logEntry.id || ''),
    newsletterId: String(logEntry.newsletterId || ''),
    dayNumber: Number(logEntry.dayNumber || 1),
    badgeText: String(logEntry.badgeText || ''),
    category: String(logEntry.category || ''),
    isBulk: Boolean(logEntry.isBulk),
    subject: String(logEntry.subject || ''),
    userEmail: String(logEntry.userEmail || '').toLowerCase(),
    userName: String(logEntry.userName || 'Trader'),
    sentBy: String(logEntry.sentBy || 'admin'),
    deliveryStatus: String(logEntry.deliveryStatus || 'sent'),
    deliveryError: logEntry.deliveryError
      ? String(logEntry.deliveryError).slice(0, 300)
      : null,
    sentAt: logEntry.sentAt || new Date().toISOString(),
    resendEmailId: logEntry.resendEmailId ? String(logEntry.resendEmailId) : null,
    opened: Boolean(logEntry.opened),
    openedAt: logEntry.openedAt || null,
    firstOpenedAt: logEntry.firstOpenedAt || logEntry.openedAt || null,
    openCount: Math.max(0, Number(logEntry.openCount || (logEntry.opened ? 1 : 0))),
    clicked: Boolean(logEntry.clicked),
    clickedAt: logEntry.clickedAt || null,
    clickCount: Math.max(0, Number(logEntry.clickCount || (logEntry.clicked ? 1 : 0))),
  };

  let existingItems = [];
  try {
    const fallbackRows = await supabaseRestRequest(
      `custom_rule_profiles?user_email=eq.${encodeURIComponent(
        SPONSORSHIP_FALLBACK_EMAIL
      )}&id=eq.${NEWSLETTER_LOGS_FALLBACK_ID}&select=rules_data&limit=1`,
      { method: 'GET', env, request }
    );
    if (Array.isArray(fallbackRows?.[0]?.rules_data?.items)) {
      existingItems = fallbackRows[0].rules_data.items;
    }
  } catch {
    existingItems = [];
  }
  const mergedItems = [
    normalized,
    ...existingItems.filter((it) => it && it.id !== normalized.id),
  ].slice(0, 500);

  await supabaseRestRequest('custom_rule_profiles?on_conflict=user_email,id', {
    method: 'POST',
    prefer: 'resolution=merge-duplicates,return=minimal',
    body: {
      id: NEWSLETTER_LOGS_FALLBACK_ID,
      user_email: SPONSORSHIP_FALLBACK_EMAIL,
      name: NEWSLETTER_LOGS_FALLBACK_ID,
      description: 'Platform personalized newsletter delivery logs',
      rules_data: {
        id: NEWSLETTER_LOGS_FALLBACK_ID,
        items: mergedItems,
        updatedAt: normalized.sentAt,
      },
      created_at: normalized.sentAt,
    },
    env,
    request,
  });

  return normalized;
}

