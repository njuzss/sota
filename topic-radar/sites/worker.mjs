// Hosted by owner-private ChatGPT Sites. Only Sites may supply the verified identity.
const upstream = 'https://sota-topic-radar.zssai.workers.dev';
const browserRoutes = [
  ['GET', /^\/api\/(topics(\/[a-f0-9-]{36})?|status|events\/probe\/[a-f0-9-]{36})$/],
  ['PATCH', /^\/api\/topics\/[a-f0-9-]{36}$/],
  [
    'POST',
    /^\/api\/(capture|topics|topics\/[a-f0-9-]{36}\/(read|brief)|tasks\/(claim|results)|events\/probe)$/,
  ],
];

function error(status, message) {
  return Response.json({ error: message }, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function serveSite(request, env, files, transport = fetch) {
  const url = new URL(request.url);
  const identity = request.headers.get('oai-authenticated-user-email');
  if (!env.RADAR_OWNER_EMAIL || !identity || identity.toLowerCase() !== env.RADAR_OWNER_EMAIL.toLowerCase()) {
    return error(403, '请使用研究室所有者的 ChatGPT 账号访问。');
  }
  const file = Object.hasOwn(files, url.pathname) && files[url.pathname];
  if (request.method === 'GET' && file) {
    return new Response(file.body, {
      headers: {
        'Content-Type': file.type + '; charset=utf-8',
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }
  const mcp = url.pathname === '/mcp' && request.method === 'POST';
  if (!mcp && !browserRoutes.some(([method, path]) => method === request.method && path.test(url.pathname)))
    return error(404, '此操作请在原研究室中进行。');
  const secret = mcp ? env.RADAR_RUNNER_TOKEN : env.RADAR_ADMIN_TOKEN;
  if (!secret) return error(503, '请配置研究室服务凭据。');
  if (request.method !== 'GET') {
    if (!mcp && request.headers.get('Origin') !== url.origin) return error(403, '请从本站提交。');
    if (request.headers.get('Content-Type')?.split(';')[0].trim() !== 'application/json')
      return error(415, '需要 JSON 请求。');
  }
  const response = await transport(upstream + url.pathname, {
    method: request.method,
    redirect: 'manual',
    signal: AbortSignal.timeout(20000),
    body: request.body,
    headers: { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' },
  });
  if (response.status >= 300 && response.status < 400) return error(502, '上游地址发生变化。');
  if (response.status === 204 || (response.status === 202 && mcp))
    return new Response(null, { status: response.status });
  const payload = await response.json();
  if (!mcp && (url.pathname === '/api/topics' || url.pathname === '/api/status')) payload.publishing = false;
  return Response.json(payload, { status: response.status, headers: { 'Cache-Control': 'no-store' } });
}
