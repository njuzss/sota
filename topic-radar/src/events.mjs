import { HttpError } from './contracts.mjs';

const names = ['radar.test', 'research.requested'];
const encoder = new TextEncoder();
const hour = 3_600_000;

const objectSchema = (properties, required = []) => ({
  type: 'object', properties, required, additionalProperties: false,
});

const topicId = { type: 'string', description: '限定到指定话题的 ID' };
const definitions = names.map((name) => ({
  name,
  description: name === 'radar.test' ? '测试 Dot 能否收到事件并回执' : '新话题已进入深度研究',
  delivery: ['webhook'],
  inputSchema: objectSchema({ topic_id: topicId }),
  payloadSchema: objectSchema({ topic_id: topicId }, ['topic_id']),
}));

function nowIso(now) {
  return new Date(now).toISOString();
}

function parseCallback(value, origins) {
  const url = new URL(value);
  const allowed = (origins ?? '').split(',').map((origin) => origin.trim());
  if (url.protocol !== 'https:' || url.username || url.password || url.hash ||
      !allowed.includes(url.origin) || !/^[a-z0-9.-]+\.[a-z]+$/i.test(url.hostname) ||
      /(?:^|\.)(local|localhost|internal|test|invalid)$/i.test(url.hostname)) {
    throw new Error('Callback origin is not configured');
  }
  return url.href;
}

function secretBytes(value) {
  if (typeof value !== 'string' || !/^whsec_[a-z0-9+/]+={0,2}$/i.test(value)) {
    throw new Error('Invalid signing secret');
  }
  const bytes = Uint8Array.from(atob(value.slice(6)), (c) => c.charCodeAt(0));
  if (bytes.length < 24 || bytes.length > 64) throw new Error('Invalid signing key length');
  return bytes;
}

async function sign(secret, data) {
  const key = await crypto.subtle.importKey('raw', secretBytes(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, encoder.encode(data));
  return 'v1,' + btoa(String.fromCharCode(...new Uint8Array(mac)));
}

export async function sameSecret(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string' || !right || left.length > 4096) return false;
  const [a, b] = await Promise.all([left, right].map(async (value) =>
    new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))),
  ));
  return a.reduce((difference, byte, index) => difference | (byte ^ b[index]), 0) === 0;
}

async function post(engine, subscription, id, event) {
  const url = parseCallback(subscription.url, engine.origins);
  const timestamp = String(Math.floor(engine.now / 1000));
  const body = JSON.stringify(event);
  const input = id + '.' + timestamp + '.' + body;
  const keys = [subscription.secret];
  if (subscription.previous_secret && engine.now - Date.parse(subscription.rotated_at) < hour) {
    keys.push(subscription.previous_secret);
  }
  const signatures = await Promise.all(keys.map((secret) => sign(secret, input)));
  return engine.transport(url, {
    method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(8000), body,
    headers: {
      'Content-Type': 'application/json', 'webhook-id': id, 'webhook-timestamp': timestamp,
      'webhook-signature': signatures.join(' '), 'X-MCP-Subscription-Id': subscription.id,
    },
  });
}

export function eventStatement(db, { id, name, topic_id }, now = Date.now()) {
  return db.prepare('INSERT INTO radar_events (id, name, topic_id, created_at) VALUES (?, ?, ?, ?)')
    .bind(id, name, topic_id, nowIso(now));
}

function subscriptionParams(input, origins) {
  const { name, arguments: filters = {}, delivery = {} } = input ?? {};
  if (!names.includes(name) || delivery.mode !== 'webhook' || typeof delivery.url !== 'string' ||
      !filters || typeof filters !== 'object' || Array.isArray(filters) ||
      Object.keys(filters).some((key) => key !== 'topic_id') ||
      (filters.topic_id !== undefined && (typeof filters.topic_id !== 'string' || filters.topic_id.length > 60))) {
    throw new Error('Invalid event or filters');
  }
  return { name, topic_id: filters.topic_id ?? '', url: parseCallback(delivery.url, origins) };
}

async function subscriptionId(params) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(JSON.stringify(params))));
  return 'sub_' + [...digest].slice(0, 18).map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function subscribe(engine, input, removing) {
  const params = subscriptionParams(input, engine.origins);
  const id = await subscriptionId(params);
  if (removing) {
    await engine.db.prepare('DELETE FROM mcp_subscriptions WHERE id = ?').bind(id).run();
    return {};
  }
  const secret = input.delivery.secret;
  secretBytes(secret);
  const previous = await engine.db.prepare('SELECT * FROM mcp_subscriptions WHERE id = ?').bind(id).first();
  const subscription = { ...params, id, secret };
  if (!previous || previous.expires_at <= nowIso(engine.now) || previous.secret !== secret) {
    const challenge = crypto.randomUUID();
    try {
      const response = await post(engine, subscription, 'msg_' + crypto.randomUUID(), { type: 'verification', challenge });
      if (!response.ok || !(await sameSecret((await response.json()).challenge, challenge))) {
        throw new Error('Invalid challenge response');
      }
    } catch {
      throw new HttpError(-32015, 'Callback challenge failed');
    }
  }
  const ttl = input.ttlMs;
  if (ttl != null && (!Number.isSafeInteger(ttl) || ttl <= 0)) throw new Error('Invalid ttlMs');
  const refreshBefore = nowIso(engine.now + Math.max(60_000, Math.min(ttl ?? 24 * hour, 24 * hour)));
  const timestamp = nowIso(engine.now);
  await engine.db.prepare([
    'INSERT INTO mcp_subscriptions (id, name, topic_id, url, secret, created_at, expires_at)',
    'VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET',
    'previous_secret = CASE WHEN secret != excluded.secret THEN secret ELSE previous_secret END,',
    'rotated_at = CASE WHEN secret != excluded.secret THEN excluded.created_at ELSE rotated_at END,',
    'secret = excluded.secret, expires_at = excluded.expires_at,',
    'created_at = CASE WHEN expires_at <= excluded.created_at THEN excluded.created_at ELSE created_at END',
  ].join(' ')).bind(id, params.name, params.topic_id, params.url, secret, timestamp, refreshBefore).run();
  return { id, refreshBefore, cursor: null, truncated: false };
}

export async function dispatchEvents(env, options = {}) {
  if (!env.MCP_CALLBACK_ORIGINS || !env.RUNNER_TOKEN) return [];
  const db = env.DB;
  const now = options.now ?? Date.now();
  const timestamp = nowIso(now);
  const [, due] = await db.batch([
    db.prepare([
      'INSERT OR IGNORE INTO mcp_deliveries (event_id, subscription_id, next_at)',
      'SELECT e.id, s.id, e.created_at FROM radar_events e JOIN mcp_subscriptions s ON s.name = e.name',
      "AND (s.topic_id = '' OR s.topic_id = e.topic_id) AND s.created_at <= e.created_at",
      'WHERE s.expires_at > ?1 AND e.created_at >= ?2',
    ].join(' ')).bind(timestamp, nowIso(now - 24 * hour)),
    db.prepare([
      'SELECT d.event_id, d.attempts, e.name, e.topic_id, e.created_at, s.id, s.url, s.secret, s.previous_secret, s.rotated_at',
      'FROM mcp_deliveries d JOIN radar_events e ON e.id = d.event_id',
      'JOIN mcp_subscriptions s ON s.id = d.subscription_id',
      'WHERE d.outcome IS NULL AND d.next_at <= ?1 AND d.leased_until <= ?1 AND s.expires_at > ?1',
      'ORDER BY d.next_at LIMIT 8',
    ].join(' ')).bind(timestamp),
  ]);
  const engine = { now, transport: options.transport ?? fetch, origins: env.MCP_CALLBACK_ORIGINS };
  const results = [];
  for (const row of due.results) {
    const lease = nowIso(now + 60_000);
    const locked = await db.prepare([
      'UPDATE mcp_deliveries SET leased_until = ?',
      'WHERE event_id = ? AND subscription_id = ? AND leased_until <= ? AND outcome IS NULL AND attempts = ?',
    ].join(' ')).bind(lease, row.event_id, row.id, timestamp, row.attempts).run();
    if (!locked.meta.changes) continue;
    let status = 0;
    try {
      const response = await post(engine, row, row.event_id, {
        eventId: row.event_id, name: row.name, timestamp: row.created_at,
        data: { topic_id: row.topic_id }, cursor: null,
      });
      status = response.status;
      await response.body?.cancel();
    } catch {
      // Transport failures are retried with the original event ID.
    }
    const attempts = row.attempts + 1;
    const transient = status === 0 || [408, 425, 429].includes(status) || status >= 500;
    const outcome = status >= 200 && status < 300 ? 'delivered' : transient && attempts < 6 ? null : 'failed';
    await db.prepare([
      "UPDATE mcp_deliveries SET attempts = ?, outcome = ?, next_at = ?, leased_until = ''",
      'WHERE event_id = ? AND subscription_id = ? AND leased_until = ?',
    ].join(' ')).bind(attempts, outcome, nowIso(now + 60_000 * 2 ** attempts), row.event_id, row.id, lease).run();
    results.push({ event_id: row.event_id, subscription_id: row.id, status, outcome });
  }
  return results;
}

export async function acknowledgeProbe(db, eventId) {
  const result = await db.prepare([
    "UPDATE radar_events SET acknowledged_at = COALESCE(acknowledged_at, ?) WHERE id = ? AND name = 'radar.test'",
  ].join('')).bind(nowIso(Date.now()), eventId ?? '').run();
  if (!result.meta.changes) throw new HttpError(404, '测试事件不存在');
  return { acknowledged: true, event_id: eventId };
}

export async function handleMcp(request, env, options = {}) {
  if (!(await sameSecret(request.headers.get('Authorization'), env.RUNNER_TOKEN && 'Bearer ' + env.RUNNER_TOKEN))) {
    return new Response('Unauthorized', { status: 401, headers: { 'WWW-Authenticate': 'Bearer', 'Cache-Control': 'no-store' } });
  }
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
  let rpc;
  try { rpc = await options.readJson(request); } catch { rpc = null; }
  const reply = (result) => Response.json(
    { jsonrpc: '2.0', id: rpc?.id ?? null, ...result }, { headers: { 'Cache-Control': 'no-store' } },
  );
  if (!rpc || rpc.jsonrpc !== '2.0' || typeof rpc.method !== 'string') {
    return reply({ error: { code: -32600, message: 'Invalid Request' } });
  }
  if (rpc.id === undefined && rpc.method.startsWith('notifications/')) return new Response(null, { status: 202 });
  const engine = { db: env.DB, origins: env.MCP_CALLBACK_ORIGINS, now: options.now ?? Date.now(), transport: options.transport ?? fetch };
  const capabilities = { tools: {}, events: {} };
  const params = rpc.params ?? {};
  try {
    let result;
    switch (rpc.method) {
      case 'initialize':
        result = {
          protocolVersion: ['2025-03-26', '2025-06-18', '2025-11-25'].includes(params.protocolVersion)
            ? params.protocolVersion : '2025-03-26',
          capabilities, serverInfo: { name: 'sota-topic-radar', version: '1.0.0' },
        };
        break;
      case 'server/discover': result = { resultType: 'complete', supportedVersions: ['2026-07-28'], capabilities }; break;
      case 'ping': result = {}; break;
      case 'events/list': result = { events: definitions }; break;
      case 'events/subscribe': result = await subscribe(engine, params, false); break;
      case 'events/unsubscribe': result = await subscribe(engine, params, true); break;
      case 'tools/list': result = { tools: options.tools ?? [] }; break;
      case 'tools/call': {
        try {
          const output = await options.callTool(params.name, params.arguments ?? {});
          result = { content: [{ type: 'text', text: JSON.stringify(output) }], structuredContent: output };
        } catch (error) {
          result = { content: [{ type: 'text', text: error instanceof HttpError ? error.message : 'Tool execution failed' }], isError: true };
        }
        break;
      }
      default: return reply({ error: { code: -32601, message: 'Method not found' } });
    }
    return reply({ result });
  } catch (error) {
    return reply({ error: error instanceof HttpError && error.status === -32015
      ? { code: -32015, message: error.message, data: { reason: 'challenge_failed' } }
      : { code: -32602, message: 'Invalid params or callback origin' } });
  }
}
