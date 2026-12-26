import { changedTopic, describeTopic, HttpError, requestClaim, resultPacket } from './contracts.mjs';
import { acknowledgeProbe, dispatchEvents, eventStatement, handleMcp, sameSecret } from './events.mjs';
import { RadarStore } from './store.mjs';
import { publishReport } from './publication.mjs';
import { verifiedSession, issueSession, clearSession } from './session.mjs';

const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
const uuid = '[a-f0-9-]{36}';

export function json(value, status = 200) {
  return Response.json(value, { status, headers });
}

export async function readJson(request) {
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new HttpError(415, '请求必须是 application/json');
  }
  const maxBytes = 400_000;
  if (Number(request.headers.get('Content-Length')) > maxBytes || !request.body) throw new HttpError(413, '请求体过大或为空');
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let bytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > maxBytes) {
      await reader.cancel();
      throw new HttpError(413, '请求体过大');
    }
    text += decoder.decode(value, { stream: true });
  }
  try {
    return JSON.parse(text + decoder.decode());
  } catch {
    throw new HttpError(400, 'JSON 格式错误');
  }
}

async function authorize(request, env, runner = false) {
  const authorization = request.headers.get('Authorization');
  if (await sameSecret(authorization, env.ADMIN_TOKEN && 'Bearer ' + env.ADMIN_TOKEN)) return;
  if (await verifiedSession(request, env.ADMIN_TOKEN)) return;
  if (runner && await sameSecret(authorization, env.RUNNER_TOKEN && 'Bearer ' + env.RUNNER_TOKEN)) return;
  throw new HttpError(401, '请提供管理口令或任务凭据');
}

const tools = [
  {
    name: 'radar_overview',
    description: '查看到期研究数量与待补充背景的话题数量，查看队列时不领取任务。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'radar_claim',
    description: '领取到期话题。对 research.requested，请用事件 ID 作为 request_key，附上事件的 topic_id，limit 为 1。',
    inputSchema: {
      type: 'object', required: ['request_key'], additionalProperties: false,
      properties: { request_key: { type: 'string' }, limit: { type: 'integer' }, topic_id: { type: 'string' }, kind: { type: 'string' } },
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'radar_results',
    description: '提交私有研究结果。保留批次和话题版本，并按任务约定提交逐条证据。返回 applied 表示成功写回。',
    inputSchema: {
      type: 'object', required: ['schema_version', 'batch_id', 'results'], additionalProperties: false,
      properties: { schema_version: { const: 1 }, batch_id: { type: 'string' }, results: { type: 'array', items: { type: 'object' } } },
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'radar_probe_ack',
    description: '收到 radar.test 时记录真实模型回执，传入事件的 eventId。',
    inputSchema: { type: 'object', required: ['event_id'], properties: { event_id: { type: 'string' } }, additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
];

function dispatch(env, context) {
  if (context) context.waitUntil(dispatchEvents(env).catch(() => console.error('MCP delivery failed')));
}

async function route(request, env, context, options) {
  const url = new URL(request.url);
  const { pathname: path } = url;
  const { method } = request;
  if (path === '/health' && method === 'GET') return json({ status: 'ok' });
  if (!path.startsWith('/api/') && path !== '/mcp') {
    const asset = await env.ASSETS.fetch(request);
    const assetHeaders = new Headers(asset.headers);
    assetHeaders.set('Referrer-Policy', 'no-referrer');
    assetHeaders.set('X-Frame-Options', 'DENY');
    assetHeaders.set('X-Content-Type-Options', 'nosniff');
    return new Response(asset.body, { status: asset.status, statusText: asset.statusText, headers: assetHeaders });
  }
  const store = new RadarStore(env.DB, options.clock);
  if (path === '/api/session') {
    const response = json({ ok: true });
    if (method === 'DELETE') {
      if (request.headers.get('Origin') !== url.origin) throw new HttpError(403, '请从研究室退出');
      response.headers.set('Set-Cookie', clearSession(request));
      return response;
    }
    if (method !== 'POST' || !(await sameSecret(request.headers.get('Authorization'), env.ADMIN_TOKEN && 'Bearer ' + env.ADMIN_TOKEN))) {
      throw new HttpError(401, '口令不正确，请重新输入');
    }
    const body = await readJson(request);
    response.headers.set('Set-Cookie', await issueSession(request, env.ADMIN_TOKEN, body?.remember === true));
    return response;
  }
  async function saveResults(input) {
    const report = await store.results(resultPacket(input));
    return {
      ...report,
      results: report.results.map((row) => ({
        ...row, topic_url: new URL('/?topic=' + encodeURIComponent(row.topic_id), url).href,
      })),
    };
  }
  if (path === '/mcp') {
    return handleMcp(request, env, {
      ...options, readJson, tools,
      callTool(name, args) {
        if (name === 'radar_overview') return store.overview();
        if (name === 'radar_claim') return store.claim(requestClaim(args));
        if (name === 'radar_results') return saveResults(args);
        if (name === 'radar_probe_ack') return acknowledgeProbe(env.DB, args.event_id);
        throw new HttpError(404, '工具不存在');
      },
    });
  }
  const isTask = path === '/api/tasks/claim' || path === '/api/tasks/results';
  await authorize(request, env, isTask);
  if (path === '/api/topics' && method === 'GET') {
    return json({ topics: await store.topics(), publishing: Boolean(env.PUBLIC_REPORTS_REPO && env.GITHUB_TOKEN) });
  }
  if (path === '/api/capture' && method === 'POST') {
    const saved = await store.capture(describeTopic(await readJson(request)));
    if (!saved.existing && saved.mode !== 'favorite') dispatch(env, context);
    return json(saved, saved.existing ? 200 : 201);
  }
  if (path === '/api/status' && method === 'GET') {
    const row = await env.DB.prepare("SELECT count(*) AS active FROM mcp_subscriptions WHERE name = 'research.requested' AND expires_at > ?")
      .bind(new Date().toISOString()).first();
    return json({ events: Boolean(env.MCP_CALLBACK_ORIGINS && env.RUNNER_TOKEN && row.active), publishing: Boolean(env.GITHUB_TOKEN && env.PUBLIC_REPORTS_REPO) });
  }
  if (path === '/api/topics' && method === 'POST') {
    const saved = await store.add(describeTopic(await readJson(request)));
    dispatch(env, context);
    return json(saved, 201);
  }
  const topic = path.match(new RegExp('^/api/topics/(' + uuid + ')$'));
  const prepare = path.match(new RegExp('^/api/topics/(' + uuid + ')/brief$'));
  if (prepare && method === 'POST') return json(await store.prepare(prepare[1]));
  if (topic && method === 'GET') return json(await store.topic(topic[1]));
  const read = path.match(new RegExp('^/api/topics/(' + uuid + ')/read$'));
  if (read && method === 'POST') return json(await store.markRead(read[1], (await readJson(request)).through));
  if (topic && method === 'PATCH') {
    const saved = await store.change(topic[1], changedTopic(await readJson(request)));
    dispatch(env, context);
    return json(saved);
  }
  if (path === '/api/tasks/claim' && method === 'POST') return json(await store.claim(requestClaim(await readJson(request))));
  if (path === '/api/tasks/results' && method === 'POST') return json(await saveResults(await readJson(request)));
  if (path === '/api/events/probe' && method === 'POST') {
    const id = crypto.randomUUID();
    await eventStatement(env.DB, { id, name: 'radar.test', topic_id: 'probe' }, options.clock?.() ?? Date.now()).run();
    dispatch(env, context);
    return json({ event_id: id }, 202);
  }
  const probe = path.match(new RegExp('^/api/events/probe/(' + uuid + ')$'));
  if (probe && method === 'GET') {
    const [event, deliveries] = await env.DB.batch([
      env.DB.prepare("SELECT * FROM radar_events WHERE id = ? AND name = 'radar.test'").bind(probe[1]),
      env.DB.prepare('SELECT outcome, attempts, next_at FROM mcp_deliveries WHERE event_id = ?').bind(probe[1]),
    ]);
    if (!event.results.length) throw new HttpError(404, '测试事件不存在');
    return json({ ...event.results[0], deliveries: deliveries.results });
  }
  if (path === '/api/publications' && method === 'POST') {
    return json(await publishReport(env, await readJson(request), options.transport));
  }
  throw new HttpError(404, '操作不存在');
}

export async function handleRequest(request, env, context, options = {}) {
  try {
    return await route(request, env, context, options);
  } catch (error) {
    if (error instanceof HttpError) return json({ error: error.message }, error.status);
    console.error('Radar request failed', error);
    return json({ error: '服务暂时无法处理请求' }, 500);
  }
}

export default {
  fetch: handleRequest,
  scheduled(_controller, env, context) { context.waitUntil(dispatchEvents(env)); },
};
