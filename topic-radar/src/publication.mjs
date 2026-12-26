import { HttpError } from './contracts.mjs';

function fields(input, names) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).some((key) => !names.includes(key))) {
    throw new HttpError(400, '发布包包含未识别字段');
  }
  return input;
}

function text(value, limit) {
  if (typeof value !== 'string' || !value.trim() || value.length > limit) {
    throw new HttpError(400, '发布包的文字字段为空或过长');
  }
  return value.trim();
}

export function publicReport(input) {
  const report = fields(input, ['schema_version', 'visibility', 'job_id', 'title', 'summary', 'body', 'published_at', 'sources']);
  if (report.schema_version !== 1 || report.visibility !== 'public' ||
      typeof report.job_id !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(report.job_id)) {
    throw new HttpError(400, '发布包需要明确的公开标记、版本和报告 ID');
  }
  const date = new Date(report.published_at);
  if (typeof report.published_at !== 'string' || !Number.isFinite(date.getTime()) || date.toISOString() !== report.published_at) {
    throw new HttpError(400, '发布时间应为标准 UTC ISO 字符串');
  }
  if (!Array.isArray(report.sources) || report.sources.length < 1 || report.sources.length > 16) {
    throw new HttpError(400, '报告需要 1 至 16 条公开来源');
  }
  return {
    schema_version: 1, visibility: 'public', job_id: report.job_id, title: text(report.title, 240),
    summary: text(report.summary, 2000), body: text(report.body, 16000), published_at: report.published_at,
    sources: report.sources.map((value) => {
      const source = fields(value, ['title', 'url']);
      const url = URL.parse(text(source.url, 2048));
      if (!url || !['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
        throw new HttpError(400, '公开来源网址格式错误');
      }
      return { title: text(source.title, 300), url: url.href };
    }),
  };
}

function encode(value) {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (let start = 0; start < bytes.length; start += 4096) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 4096));
  }
  return btoa(binary);
}

async function readPublished(transport, endpoint, headers, expected) {
  const response = await transport(endpoint + '?ref=main', { headers, redirect: 'manual', signal: AbortSignal.timeout(8000) });
  if (response.status === 404) return null;
  if (!response.ok) throw new HttpError(502, 'GitHub 报告读回失败');
  const result = await response.json();
  if (result.encoding !== 'base64' || result.content?.replace(/\s/g, '') !== expected) {
    throw new HttpError(409, 'GitHub 已有同 ID 的不同报告');
  }
  return { sha: result.sha, github_url: result.html_url };
}

export async function publishReport(env, input, transport = fetch) {
  const report = publicReport(input);
  const repo = env.PUBLIC_REPORTS_REPO;
  if (!env.GITHUB_TOKEN || !/^[a-z0-9_.-]+\/[a-z0-9_.-]+$/i.test(repo ?? '')) {
    throw new HttpError(503, 'GitHub 发布未配置');
  }
  const endpoint = 'https://api.github.com/repos/' + repo + '/contents/data/research/' + report.job_id + '.json';
  const headers = {
    Authorization: 'Bearer ' + env.GITHUB_TOKEN, Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json', 'User-Agent': 'sota-topic-radar',
  };
  const content = encode(JSON.stringify(report, null, 2) + '\n');
  let receipt = await readPublished(transport, endpoint, headers, content);
  if (!receipt) {
    const result = await transport(endpoint, {
      method: 'PUT', headers, redirect: 'manual', signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({ branch: 'main', message: 'Publish SOTA topic research ' + report.job_id, content }),
    });
    if (!result.ok && ![409, 422].includes(result.status)) throw new HttpError(502, 'GitHub 写入失败');
    receipt = await readPublished(transport, endpoint, headers, content);
    if (!receipt) throw new HttpError(502, 'GitHub 暂未读回报告，请用同一报告 ID 重试');
  }
  return { ...receipt, job_id: report.job_id, status: 'verified_in_github' };
}
