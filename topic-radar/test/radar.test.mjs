import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { dispatchEvents } from '../src/events.mjs';
import { handleRequest } from '../src/server.mjs';
import { openDatabase } from '../src/sqlite.mjs';

const source = { title: '原始通告', url: 'https://example.org/notice', published_on: '2026-12-03' };
const clock = () => Date.parse('2026-12-03T01:30:00.000Z');

function harness(t) {
  const db = openDatabase();
  t.after(() => db.close());
  let time = clock();
  const env = { DB: db, ADMIN_TOKEN: 'admin', RUNNER_TOKEN: 'runner' };
  const options = { clock: () => time };
  async function api(path, { method = 'GET', body, token = 'admin' } = {}) {
    const response = await handleRequest(new Request('https://radar.example/' + path, {
      method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    }), env, undefined, options);
    const payload = await response.text();
    return { status: response.status, data: payload.startsWith('{') ? JSON.parse(payload) : payload };
  }
  return { db, env, options, api, advance: (ms) => { time += ms; } };
}

test('favorite stays out of claims, one-time research stops after a completed check, and recurring state is reused', async (t) => {
  const { api, advance } = harness(t);
  const create = (mode) => api('api/topics', { method: 'POST', body: { title: mode, mode } });
  await create('favorite');
  const once = (await create('research')).data.id;
  const tracked = (await create('track')).data.id;
  assert.equal((await api('api/topics', { token: 'runner' })).status, 401);
  const claim = (key) => api('api/tasks/claim', { method: 'POST', token: 'runner', body: { request_key: key } });
  const first = (await claim('morning')).data;
  assert.deepEqual(first.topics.map((topic) => topic.topic_id).sort(), [once, tracked].sort());
  assert.deepEqual((await claim('morning')).data, first);
  assert.equal((await claim('overlap')).data.topics.length, 0);
  const finding = { type: 'followup', title: '发布通告', summary: '确认已发布', impact: '补充原问题', evidence: 'confirmed', sources: [source] };
  const results = {
    schema_version: 1, batch_id: first.batch_id,
    results: first.topics.map((topic) => ({
      topic_id: topic.topic_id, topic_revision: topic.topic_revision,
      status: 'updated', note: '查看了通告', state: { assessment: '已核实', open_questions: ['后续'] }, findings: [finding],
    })),
  };
  const submit = () => api('api/tasks/results', { method: 'POST', token: 'runner', body: results });
  assert.equal((await submit()).data.results.every(({ applied }) => applied), true);
  assert.equal((await submit()).data.results.some(({ applied }) => applied), false);
  assert.equal((await api('api/topics/' + once)).data.status, 'paused');
  assert.equal((await api('api/topics/' + tracked)).data.findings.length, 1);
  advance(86_400_000);
  const second = (await claim('next-morning')).data;
  assert.equal(second.topics.length, 1);
  assert.equal(second.topics[0].state.assessment, '已核实');
  assert.equal(second.topics[0].recent_findings[0].title, '发布通告');
});

test('editing a topic guards it against an out-of-date batch', async (t) => {
  const { api } = harness(t);
  const row = await api('api/topics', { method: 'POST', body: { title: '旧意图' } });
  const id = row.data.id;
  const request = { method: 'POST', body: { request_key: 'old' } };
  const old = (await api('api/tasks/claim', request)).data;
  assert.equal((await api('api/topics/' + id, { method: 'PATCH', body: { title: '新意图', revision: 1 } })).status, 200);
  const packet = {
    schema_version: 1, batch_id: old.batch_id,
    results: [{ topic_id: id, topic_revision: 1, status: 'clear', note: '已查原始资料', checked_sources: [source], state: { assessment: '旧结论' } }],
  };
  const saved = (await api('api/tasks/results', { method: 'POST', body: packet })).data.results;
  assert.deepEqual(saved, [{ topic_id: id, applied: false, topic_url: 'https://radar.example/?topic=' + id }]);
  const current = (await api('api/topics/' + id)).data;
  assert.equal(current.title, '新意图');
  assert.deepEqual(current.state, {});
  const next = (await api('api/tasks/claim', { method: 'POST', body: { request_key: 'new' } })).data;
  assert.equal(next.topics[0].topic_revision, 2);
});

test('signed challenge, transient delivery retry and Dot receipt are separate', async (t) => {
  const { api, env, options } = harness(t);
  env.MCP_CALLBACK_ORIGINS = 'https://callbacks.example.org';
  const secret = Buffer.alloc(32, 77);
  const requests = [];
  const transport = async (url, request) => {
    assert.equal(url, 'https://callbacks.example.org/receipt');
    assert.equal(request.redirect, 'manual');
    const headers = new Headers(request.headers);
    const message = [headers.get('webhook-id'), headers.get('webhook-timestamp'), request.body].join('.');
    const signed = 'v1,' + createHmac('sha256', secret).update(message).digest('base64');
    assert.equal(headers.get('webhook-signature'), signed);
    const body = JSON.parse(request.body);
    requests.push(body);
    if (body.type === 'verification') return Response.json({ challenge: body.challenge });
    return new Response(null, { status: requests.length < 3 ? 503 : 200 });
  };
  options.transport = transport;
  options.now = clock();
  const invoke = (method, params = {}, token = 'runner') => api('mcp', {
    token, method: 'POST', body: { jsonrpc: '2.0', id: 1, method, params },
  });
  assert.equal((await invoke('events/list', {}, 'bad')).status, 401);
  assert.deepEqual((await invoke('events/list')).data.result.events.map((value) => value.name), ['radar.test', 'research.requested']);
  const delivery = { mode: 'webhook', url: 'https://callbacks.example.org/receipt', secret: 'whsec_' + secret.toString('base64') };
  assert.equal((await invoke('events/subscribe', { name: 'radar.test', delivery: { ...delivery, url: 'https://127.0.0.1/' } })).data.error.code, -32602);
  assert.match((await invoke('events/subscribe', { name: 'radar.test', delivery })).data.result.id, /^sub_/);
  const { data } = await api('api/events/probe', { method: 'POST', body: {} });
  const optionsFor = (now) => ({ now, transport });
  const first = await dispatchEvents(env, optionsFor(clock() + 10));
  assert.equal(first[0].status, 503);
  const second = await dispatchEvents(env, optionsFor(clock() + 121_000));
  assert.equal(second[0].outcome, 'delivered');
  assert.equal(requests[1].eventId, requests[2].eventId);
  const path = 'api/events/probe/' + data.event_id;
  assert.equal((await api(path)).data.acknowledged_at, null);
  await invoke('tools/call', { name: 'radar_probe_ack', arguments: { event_id: data.event_id } });
  assert.ok((await api(path)).data.acknowledged_at);
});

test('GitHub receives a public package and a duplicate is verified without a second write', async (t) => {
  const { api, env, options } = harness(t);
  env.GITHUB_TOKEN = 'fixture';
  env.PUBLIC_REPORTS_REPO = 'owner/sota';
  let writes = 0;
  let content;
  options.transport = async (url, request) => {
    assert.match(url, /^https:\/\/api\.github\.com\/repos\/owner\/sota\/contents\/data\/research\//);
    if (request.method === 'PUT') {
      writes += 1;
      content = JSON.parse(request.body).content;
      return Response.json({}, { status: 201 });
    }
    return content ? Response.json({ encoding: 'base64', content, sha: 'fixture' }) : new Response(null, { status: 404 });
  };
  const body = {
    schema_version: 1, visibility: 'public', job_id: crypto.randomUUID(), title: '研究',
    summary: '摘要', body: '正文', published_at: new Date(clock()).toISOString(), sources: [{ url: source.url, title: source.title }],
  };
  const submit = (body, token = 'admin') => api('api/publications', { method: 'POST', body, token });
  assert.equal((await submit(body, 'runner')).status, 401);
  assert.equal((await submit({ ...body, private_note: 'test' })).status, 400);
  assert.equal((await submit(body)).data.status, 'verified_in_github');
  assert.equal((await submit(body)).data.status, 'verified_in_github');
  assert.equal(writes, 1);
  assert.equal((await submit({ ...body, summary: 'changed' })).status, 409);
});
