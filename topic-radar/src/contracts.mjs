const kinds = ['event', 'research', 'project', 'other'];
const statuses = ['active', 'paused', 'archived'];
const outcomes = ['updated', 'clear', 'incomplete', 'needs_context'];
const findingTypes = ['followup', 'evidence', 'related', 'correction'];

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function invalid(message) {
  throw new HttpError(400, message);
}

function object(value, name) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    invalid(name + ' 必须是对象');
  }
  return value;
}

function string(value, name, max, required = false) {
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) {
    invalid(name + ' 格式错误，最长 ' + max + ' 字');
  }
  return value.trim();
}

function list(value, name, max) {
  if (!Array.isArray(value) || value.length > max) invalid(name + ' 列表格式错误');
  return value;
}

function oneOf(value, options, name) {
  if (!options.includes(value)) invalid(name + ' 不受支持');
  return value;
}

function sourceUrl(value, name, required = false) {
  const input = string(value, name, 2048, required);
  if (!input) return '';
  let url;
  try { url = new URL(input); } catch { invalid(name + ' 需要完整网址'); }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
    invalid(name + ' 需要公开网页地址');
  }
  return url.href;
}

function date(value, name) {
  const input = string(value ?? '', name, 10);
  if (!input) return '';
  const parsed = new Date(input);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input) || isNaN(parsed) || parsed.toISOString().slice(0, 10) !== input) {
    invalid(name + ' 使用 YYYY-MM-DD 或留空');
  }
  return input;
}

export function describeTopic(input) {
  const data = object(input, '话题');
  const priority = data.priority ?? 0;
  if (![0, 1, 2].includes(priority)) invalid('优先级必须为 0、1 或 2');
  return {
    title: string(data.title, '标题', 200, true),
    intent: string(data.intent ?? '', '追踪意图', 2000),
    seed_url: sourceUrl(data.seed_url ?? '', '线索地址'),
    seed_summary: string(data.seed_summary ?? '', '线索摘要', 4000),
    kind: oneOf(data.kind ?? 'other', kinds, '话题类型'),
    status: oneOf(data.status ?? 'active', statuses, '话题状态'),
    mode: oneOf(data.mode ?? 'track', ['favorite', 'research', 'track'], '关注方式'),
    priority,
  };
}

function revision(value) {
  if (!Number.isSafeInteger(value) || value < 1) invalid('话题版本格式错误');
  return value;
}

export function changedTopic(data) {
  return { ...describeTopic(data), revision: revision(data.revision) };
}

export function requestClaim(input) {
  const data = object(input, '领取请求');
  const request_key = string(data.request_key, '领取编号', 100, true);
  if (!/^[a-zA-Z0-9_.:-]+$/.test(request_key)) invalid('领取编号格式错误');
  const limit = data.limit ?? 5;
  if (!Number.isInteger(limit) || limit < 1 || limit > 6) invalid('批量上限为 1 到 6');
  const kind = data.kind == null ? '' : oneOf(data.kind, kinds, '话题类型');
  const topic_id = string(data.topic_id ?? '', '话题 ID', 60);
  return { request_key, limit, kind, topic_id };
}

function describeState(input) {
  const data = object(input ?? {}, '研究状态');
  const entries = (key) => list(data[key] ?? [], key, 5).map(
    (value) => string(value, key, 500, true),
  );
  return {
    subject: string(data.subject ?? '', '追踪对象', 300),
    aliases: entries('aliases'),
    assessment: string(data.assessment ?? '', '当前判断', 2400),
    open_questions: entries('open_questions'),
    next_search: entries('next_search'),
  };
}

function describeSource(input) {
  const data = object(input, '来源');
  return {
    title: string(data.title, '来源标题', 300, true),
    url: sourceUrl(data.url, '来源链接', true),
    published_on: date(data.published_on, '发布日期'),
  };
}

function describeFinding(input) {
  const data = object(input, '进展');
  const sources = list(data.sources, '来源', 5).map(describeSource);
  if (!sources.length) invalid('进展至少需要一个来源');
  return {
    type: oneOf(data.type, findingTypes, '进展类型'),
    title: string(data.title, '进展标题', 240, true),
    summary: string(data.summary, '证据内容', 2000, true),
    impact: string(data.impact, '对原判断的影响', 1200, true),
    event_on: date(data.event_on, '事件日期'),
    evidence: oneOf(data.evidence, ['confirmed', 'provisional', 'disputed'], '证据状态'),
    sources,
  };
}

export function resultPacket(input) {
  const data = object(input, '结果');
  if (data.schema_version !== 1) invalid('结果需要 schema_version 1');
  const ids = new Set();
  const results = list(data.results, '逐话题结果', 6).map((value) => {
    const entry = object(value, '逐话题结果');
    const topic_id = string(entry.topic_id, '话题 ID', 60, true);
    if (ids.has(topic_id)) invalid('同一批结果包含重复话题');
    ids.add(topic_id);
    const status = oneOf(entry.status, outcomes, '查证状态');
    const findings = list(entry.findings ?? [], '进展', 6).map(describeFinding);
    if ((status === 'updated') !== Boolean(findings.length)) {
      invalid('updated 结果需要进展，其余状态使用空进展列表');
    }
    return {
      topic_id,
      topic_revision: revision(entry.topic_revision),
      status,
      note: string(entry.note, '本次查证说明', 1600, true),
      checked_sources: list(entry.checked_sources ?? [], '查证来源', 8).map(describeSource),
      state: describeState(entry.state),
      findings,
    };
  });
  if (!results.length) invalid('没有逐话题结果');
  return { batch_id: string(data.batch_id, '批次 ID', 60, true), results };
}
