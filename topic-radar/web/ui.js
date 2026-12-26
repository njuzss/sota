const el = (id) => document.getElementById(id);
const editor = el('editor');
const modes = { track: '持续追踪', research: '研究一次', favorite: '收藏' };
const statuses = { active: '启用', paused: '暂停', archived: '归档' };
const evidence = { confirmed: '已证实', provisional: '待证实', disputed: '有分歧' };
const outcomes = { updated: '有进展', clear: '暂无实质进展', incomplete: '查证未完成', needs_context: '待补充背景' };
const initial = new URLSearchParams(location.hash.slice(1));
const params = new URLSearchParams(location.search);
const action = params.get('action');
const topicLink = params.get('topic');
let topic = null;
let selectedProbe = '';
let token = sessionStorage.getItem('radar-token') ?? '';
el('token').value = token;

function notify(message, error = false) {
  const status = el('notice');
  status.textContent = message;
  status.toggleAttribute('data-error', error);
}

function catchErrors(action) {
  return async (event) => {
    event?.preventDefault();
    try { await action(event); } catch (error) { notify(error.message, true); }
  };
}

async function api(path, method = 'GET', data) {
  const headers = { Authorization: 'Bearer ' + token };
  if (data !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch('./api/' + path, { method, headers, body: data === undefined ? undefined : JSON.stringify(data) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? '请求失败');
  return result;
}

function node(tag, text) {
  const element = document.createElement(tag);
  element.textContent = text;
  return element;
}

function reset(row = null, useDraft = false) {
  topic = row;
  editor.reset();
  const fields = useDraft ? {
    title: initial.get('title')?.slice(0, 200), seed_url: initial.get('url')?.slice(0, 2048),
    seed_summary: initial.get('summary')?.slice(0, 4000), mode: modes[action] ? action : 'track',
  } : row ?? {};
  for (const input of editor.querySelectorAll('[name]')) {
    if (fields[input.name] != null) input.value = fields[input.name];
  }
  el('topic-heading').textContent = row ? row.title : '新增话题';
  el('detail').hidden = !row;
  if (row) {
    const lastCheck = row.last_attempt_at ? new Date(row.last_attempt_at).toLocaleString('zh-CN') : '尚未查证';
    const state = el('state');
    state.replaceChildren(node('p', row.state.assessment || '待建立基线'),
      node('p', [outcomes[row.last_outcome], lastCheck, row.note].filter(Boolean).join(' · ')));
    for (const question of row.state.open_questions ?? []) state.append(node('p', '仍待回答 · ' + question));
    const timeline = el('timeline');
    timeline.replaceChildren();
    for (const finding of row.findings) {
      const article = node('article', '');
      article.append(node('h3', finding.title), node('p', [finding.event_on, evidence[finding.evidence]].filter(Boolean).join(' · ')),
        node('p', finding.summary), node('p', finding.impact));
      const sources = node('ul', '');
      for (const source of finding.sources) {
        const item = node('li', '');
        const link = node('a', source.title);
        link.href = source.url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        item.append(link);
        sources.append(item);
      }
      article.append(sources);
      timeline.append(article);
    }
    if (!row.findings.length) timeline.append(node('p', '暂无研究进展'));
  }
}

async function refresh() {
  const { topics } = await api('topics');
  const container = el('topics');
  container.replaceChildren();
  if (!topics.length) container.append(node('p', '暂无关注话题'));
  for (const row of topics) {
    const button = node('button', row.title + ' · ' + modes[row.mode] + ' · ' + statuses[row.status]);
    button.type = 'button';
    button.className = 'secondary';
    button.setAttribute('aria-pressed', String(topic?.id === row.id));
    button.onclick = catchErrors(async () => {
      reset(await api('topics/' + row.id));
      for (const other of container.querySelectorAll('button')) other.setAttribute('aria-pressed', String(other === button));
    });
    container.append(button);
  }
}

async function connect() {
  if (topicLink && !topic) reset(await api('topics/' + encodeURIComponent(topicLink)));
  await refresh();
}

function download(name, data) {
  const blob = new Blob([JSON.stringify(data, null, 2) + '\n'], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

el('login').onsubmit = catchErrors(async () => {
  token = el('token').value;
  await connect();
  sessionStorage.setItem('radar-token', token);
  notify('已连接');
});
editor.onsubmit = catchErrors(async () => {
  const input = Object.fromEntries(new FormData(editor));
  input.priority = Number(input.priority);
  if (topic) input.revision = topic.revision;
  const saved = await api(topic ? 'topics/' + topic.id : 'topics', topic ? 'PATCH' : 'POST', input);
  reset(await api('topics/' + saved.id));
  await refresh();
  notify('已保存');
});
el('new').onclick = catchErrors(async () => { reset(); await refresh(); });
el('claim').onclick = catchErrors(async () => {
  const batch = await api('tasks/claim', 'POST', { request_key: 'manual-' + crypto.randomUUID(), limit: 5 });
  if (!batch.topics.length) { notify('暂无到期话题'); return; }
  download('topic-radar-' + batch.batch_id + '.json', batch);
  notify('已领取 ' + batch.topics.length + ' 个话题');
});
el('template').onclick = catchErrors(() => {
  const findings = topic?.findings.slice(0, 4) ?? [];
  const sources = new Map();
  for (const finding of findings) {
    for (const { title, url } of finding.sources) sources.set(url, { title, url });
  }
  const draft = {
    schema_version: 1, visibility: 'public', job_id: crypto.randomUUID(), published_at: new Date().toISOString(),
    title: topic?.title ?? '', summary: findings[0]?.summary ?? '',
    body: findings.map((finding) => [finding.title, finding.summary, finding.impact].join('\n')).join('\n\n'),
    sources: Array.from(sources.values()).slice(0, 16),
  };
  el('packet').value = JSON.stringify(draft, null, 2);
  el('packet').focus();
  notify('已生成公开报告草稿');
});
el('import').onsubmit = catchErrors(async (event) => {
  const body = JSON.parse(el('packet').value);
  if (event.submitter?.value === 'published') {
    const receipt = await api('publications', 'POST', body);
    notify('已在 GitHub 读回报告 · ' + receipt.job_id);
    const link = node('a', '查看 GitHub 文件');
    link.href = receipt.github_url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    el('notice').append(' ', link);
  } else {
    const result = await api('tasks/results', 'POST', body);
    notify('已写入 ' + result.results.filter((row) => row.applied).length + ' 条研究结果');
    if (topic) reset(await api('topics/' + topic.id));
    await refresh();
  }
});
el('probe').onclick = catchErrors(async () => {
  const result = await api('events/probe', 'POST', {});
  selectedProbe = result.event_id;
  el('probe-status').hidden = false;
  el('probe-info').textContent = '已创建测试事件 · ' + selectedProbe;
});
el('probe-status').onclick = catchErrors(async () => {
  const result = await api('events/probe/' + selectedProbe);
  const receipts = result.deliveries.filter((item) => item.outcome === 'delivered').length;
  el('probe-info').textContent = '平台接收 ' + receipts + ' 次 · ' + (result.acknowledged_at ? 'Dot 已回执' : '等待回执');
});
reset(null, true);
if (token) catchErrors(connect)();
