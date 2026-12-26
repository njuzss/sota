import { drawObservatory } from './illustration.js';
import { buildBrief, parseReply, draftReport, markdown } from './research.js';

const app = document.querySelector('#app');
const modal = document.querySelector('#modal');
const toast = document.querySelector('#toast');
const sota = 'https://njuzss.github.io/sota/';
const params = new URLSearchParams(location.search);
const seed = new URLSearchParams(location.hash.slice(1));
const modes = { favorite: '收藏', research: '单次研究', track: '持续追踪' };
const kinds = { event: '社会事件', project: '项目', research: '研究方向', other: '其他' };
const labels = {
  updated: '有新进展',
  clear: '暂无新进展',
  incomplete: '查证未完成',
  needs_context: '待补充背景',
};
const types = { followup: '后续', evidence: '新证据', related: '关联线索', correction: '更正' };
const levels = { confirmed: '已核实', provisional: '待核实', disputed: '有分歧' };
const icons = {
  add: 'M12 5v14M5 12h14',
  close: 'm6 6 12 12M18 6 6 18',
  search: 'M20 20l-5-5M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0',
  menu: 'M4 6h16M4 12h16M4 18h16',
  back: 'm14 6-6 6 6 6',
  chevron: 'm9 6 6 6-6 6',
  book: 'M5 4q3-2 7 0 4-2 9 0v15q-5-2-9 0-4-2-9 0V4h2M12 4v15',
  favorite: 'M6 4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17l-6-4-6 4z',
  research: 'M9 3h6M10 3v6l-6 10q-1 2 2 2h12q3 0 2-2L14 9V3M7 14h10',
  track: 'M19 6a9 9 0 1 1-5-3M16 9a5 5 0 1 1-5-2M12 12l9-9M12 12h.1',
  archive: 'M3 4h18v4H3zM5 8v12h14V8M10 12h4',
  all: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  edit: 'm4 16 12-12q2-2 4 0t0 4L8 20l-5 1zM14 6l4 4',
  more: 'M5 12h.2M12 12h.2M19 12h.2',
  settings: 'M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0M17 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
  check: 'm4 12 5 5L20 6',
  copy: 'M9 9h11v12H9zM5 16H4V4h11v1',
  lock: 'M5 10h14v11H5zM8 10V7a4 4 0 1 1 8 0v3M12 14v3',
  log: 'M3 12a9 9 0 1 0 3-7L3 8M3 3v5h5M12 7v5l3 2',
  refresh: 'M20 10a8 8 0 0 0-14-4L3 9m0-5v5h5M4 14a8 8 0 0 0 14 4l3-3m0 5v-5h-5',
  note: 'M5 3h14v18H5zM9 8h6m-6 4h6m-6 4h3',
  pin: 'M8 4h8m-7 0v6l-4 4h14l-4-4V4M12 14v7',
  link: 'M10 13a4 4 0 0 0 6 0l4-4a4 4 0 0 0-6-6l-2 2M14 11a4 4 0 0 0-6 0l-4 4a4 4 0 0 0 6 6l2-2',
  spark: 'M10 4c-1 6-2 7-8 8 6 1 7 2 8 8 1-6 2-7 8-8-6-1-7-2-8-8ZM19 2v6m-3-3h6',
  pause: 'M8 5v14M16 5v14',
  play: 'M6 4v16l14-8z',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  eye: 'M2 12q10-15 20 0-10 15-20 0ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  exit: 'M10 4H4v16h6M9 12h12m-5-5 5 5-5 5',
};
const mobile = matchMedia('(max-width: 760px)');
const hosted = document.documentElement.dataset.site === 'private';
const state = {
  topics: [],
  topic: null,
  tab: 'progress',
  filter: 'all',
  query: '',
  connected: false,
  publishing: false,
};
let detailRequest = 0;
let toastTimer;
let undo;
let probeId;
let currentDraft;
let handoff;
let capture;
const art = new ResizeObserver((items) => {
  for (const item of items) drawObservatory(item.target);
});
function observeArt() {
  art.disconnect();
  for (const canvas of document.querySelectorAll('[data-art]')) art.observe(canvas);
}
function esc(value) {
  return String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
}
function icon(name) {
  return (
    '<svg class="icon i-' +
    name +
    '" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="' +
    (name === 'more' ? 3.5 : 1.75) +
    '" aria-hidden="true"><path d="' +
    icons[name] +
    '"/></svg>'
  );
}
const brand = '<span class="brand"><i class="mark" aria-hidden="true"></i>SOTA</span>';
function btn(action, label, glyph, cls = 'soft', attrs = '') {
  return (
    '<button type="button" class="' +
    cls +
    '" data-action="' +
    action +
    '" ' +
    attrs +
    '>' +
    (glyph ? icon(glyph) : '') +
    esc(label) +
    '</button>'
  );
}
function tool(action, label, glyph) {
  return btn(action, '', glyph, 'tool', 'aria-label="' + esc(label) + '" title="' + esc(label) + '"');
}
function safeLink(url, label, cls = '') {
  try {
    const target = new URL(url);
    if (!['https:', 'http:'].includes(target.protocol) || target.username || target.password) return '';
    return (
      '<a class="' +
      cls +
      '" href="' +
      esc(target.href) +
      '" target="_blank" rel="noopener noreferrer">' +
      esc(label || target.hostname) +
      '</a>'
    );
  } catch {
    return '';
  }
}
const date = (value, full = false) =>
  value
    ? new Intl.DateTimeFormat('zh-CN', {
        timeZone: 'Asia/Shanghai',
        ...(full ? { year: 'numeric', hour: '2-digit', minute: '2-digit' } : {}),
        month: 'short',
        day: 'numeric',
      }).format(new Date(value))
    : '';
function notice(text, callback) {
  clearTimeout(toastTimer);
  toast.innerHTML = '<span>' + esc(text) + '</span>' + (callback ? btn('undo', '撤销', null, 'undo') : '');
  toast.hidden = false;
  undo = callback;
  toastTimer = setTimeout(
    () => {
      toast.hidden = true;
      undo = null;
    },
    callback ? 8000 : 4200,
  );
}
function showError(error) {
  const line = modal.open ? modal.querySelector('.error') : document.querySelector('#login .error');
  if (line) {
    line.textContent = error.message;
    line.hidden = false;
  } else notice(error.message);
}
async function api(path, method = 'GET', body, token) {
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch('/api/' + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
  });
  const data = await response.json();
  if (!response.ok) {
    if (response.status === 401 && state.connected) {
      lock();
    }
    const err = new Error(data.error || '请求失败，请重试');
    err.status = response.status;
    throw err;
  }
  return data;
}
function dialog(title, body, foot = '', wide = false) {
  modal.className = wide ? 'wide' : '';
  modal.innerHTML =
    '<div class="dlg-title"><h2 id="modal-title">' +
    esc(title) +
    '</h2>' +
    tool('close', '关闭', 'close') +
    '</div>' +
    '<div class="dlg-content">' +
    body +
    '<p class="error" role="alert" hidden></p></div>' +
    (foot ? '<div class="dlg-foot">' + foot + '</div>' : '');
  if (!modal.open) modal.showModal();
  modal.querySelector('[autofocus]')?.focus();
}
function close() {
  if (modal.open) modal.close();
}
function lock() {
  detailRequest++;
  close();
  modal.replaceChildren();
  toast.hidden = true;
  state.connected = false;
  state.topics = [];
  state.topic = null;
  state.filter = 'all';
  state.query = '';
  currentDraft = null;
  undo = null;
  sessionStorage.removeItem('radar-token');
  if (hosted) {
    app.innerHTML = '<p class="loading">暂时无法读取私有研究室，请检查站点身份和服务配置。</p>';
    return;
  }
  app.innerHTML =
    '<main class="entrance"><div class="cover"><canvas data-art="cover" aria-hidden="true"></canvas>' +
    '<div class="cover-brand">' +
    brand +
    '</div><div class="cover-title"><h1>话题研究室</h1><p>从一条线索，追到下一份证据。</p></div></div>' +
    '<section class="gate"><div><div class="gate-icon">' +
    icon(capture?.mode || 'lock') +
    '</div>' +
    '<h2>' +
    (capture
      ? { favorite: '收藏这条线索', research: '研究这个话题', track: '追踪这个话题' }[capture.mode]
      : '打开研究室') +
    '</h2>' +
    (capture
      ? '<p class="seed-title">' + esc(capture.title) + '</p>'
      : '<p>查看你的收藏、关注的话题和最新研究进展。</p>') +
    '<form id="login"><label for="secret">管理口令</label><div class="password"><input id="secret" type="password" autocomplete="current-password" placeholder="输入研究室口令" required>' +
    tool('reveal', '显示口令', 'eye') +
    '</div>' +
    '<label class="remember"><input type="checkbox" name="remember"> 在这台设备上保持登录 30 天</label>' +
    '<p class="error" role="alert" hidden></p><button class="primary">' +
    (handoff && capture ? '登录并保存' : '进入研究室') +
    '</button></form>' +
    '<div class="gate-links"><a href="' +
    sota +
    '">阅读今日日报</a><a href="' +
    sota +
    'research/">公开报告</a></div></div></section></main>';
  observeArt();
}
function summaryOf(t) {
  if (t.status === 'archived') return '已归档';
  if (t.mode === 'favorite') return '已收藏';
  if (t.status === 'paused') return t.mode === 'research' && t.last_success_at ? '研究完成' : '已暂停';
  if (t.claimed) return '任务已领取';
  if (t.last_outcome === 'needs_context') return '待补充背景';
  if (t.last_outcome === 'incomplete') return '待补查';
  if (!t.last_success_at) return '等待研究';
  return t.mode === 'track' ? '追踪中' : labels[t.last_outcome];
}
function unread(t) {
  return Boolean(t.latest_finding && (!t.read_through || t.read_through < t.latest_finding));
}
function matches(t, key) {
  if (key === 'archive') return t.status === 'archived';
  if (t.status === 'archived') return false;
  if (key === 'new') return unread(t);
  return key === 'all' || key === t.mode;
}
function visibleTopics() {
  const q = state.query.trim().toLowerCase();
  return state.topics.filter(
    (t) =>
      matches(t, state.filter) &&
      [t.title, t.intent, t.seed_summary, t.assessment, t.note].join(' ').toLowerCase().includes(q),
  );
}
function shell() {
  app.innerHTML =
    '<header class="mast"><div class="inner"><button class="wordmark" data-action="home">' +
    brand +
    '<span>研究室</span></button>' +
    '<nav><a href="' +
    sota +
    '">日报</a><a href="' +
    sota +
    'research/">公开报告</a><span class="spacer"></span>' +
    tool('refresh', '刷新', 'refresh') +
    tool('settings', '研究设置', 'settings') +
    btn('new', '新建话题', 'add', 'primary') +
    '</nav></div></header>' +
    '<main class="desk"><aside class="rail"><div class="rail-top"><h2>我的话题 <span id="total"></span></h2>' +
    btn('daily', '批量研究', 'spark', 'subtle') +
    '</div>' +
    '<div class="search">' +
    icon('search') +
    '<input type="search" id="query" aria-label="搜索话题" placeholder="搜索标题、问题和结论" value="' +
    esc(state.query) +
    '"></div>' +
    '<div id="filters"></div><div id="list"></div></aside><article id="reader"></article></main>';
  document.querySelector('#query').oninput = (event) => {
    state.query = event.target.value;
    renderList();
  };
  document.querySelector('#query').onkeydown = (event) => {
    if (event.key === 'Enter') document.querySelector('.topic-row')?.click();
  };
  renderList();
}
function renderList() {
  const target = document.querySelector('#list');
  if (!target) return;
  const labels = {
    all: '全部',
    new: '未读',
    track: '追踪',
    research: '研究',
    favorite: '收藏',
    archive: '归档',
  };
  document.querySelector('#total').textContent = String(state.topics.filter((t) => matches(t, 'all')).length);
  document.querySelector('#filters').innerHTML = Object.keys(labels)
    .map((k) =>
      btn(
        'filter',
        labels[k] +
          (k === 'new' && state.topics.some((t) => matches(t, 'new'))
            ? ' ' + state.topics.filter((t) => matches(t, 'new')).length
            : ''),
        null,
        'chip',
        'aria-pressed="' + (k === state.filter) + '" data-key="' + k + '"',
      ),
    )
    .join('');
  const topics = visibleTopics();
  target.innerHTML =
    topics
      .map(
        (t) =>
          '<button class="topic-row" aria-pressed="' +
          (state.topic?.id === t.id) +
          '" data-action="open" data-key="' +
          esc(t.id) +
          '">' +
          '<span class="row-top">' +
          icon(t.mode) +
          '<span>' +
          esc(summaryOf(t)) +
          '</span>' +
          (unread(t) ? '<i aria-label="未读"></i>' : '') +
          '<time>' +
          date(t.latest_finding || t.updated_at) +
          '</time>' +
          (t.priority === 2 ? icon('pin') : '') +
          '</span>' +
          '<strong>' +
          esc(t.title) +
          '</strong><span class="excerpt">' +
          esc(t.intent || t.assessment || t.seed_summary || kinds[t.kind]) +
          '</span></button>',
      )
      .join('') ||
    '<div class="no-rows">' +
      icon('search') +
      '<p>' +
      (state.query ? '没有匹配的话题' : state.filter === 'all' ? '还没有话题' : '这里暂时没有内容') +
      '</p>' +
      (state.filter !== 'all' || state.query
        ? btn('home', '查看全部', null, 'subtle')
        : btn('new', '新建话题', 'add', 'subtle')) +
      '</div>';
}
function emptyDesk() {
  state.topic = null;
  renderList();
  document.querySelector('.desk')?.classList.remove('detail');
  document.querySelector('#reader').innerHTML =
    '<div class="intro"><canvas data-art="strip" aria-hidden="true"></canvas><h2>想跟进什么问题？</h2>' +
    '<p>从一条新闻、一个项目，或者一个你想长期跟踪的研究方向开始。</p>' +
    btn('new', '新建话题', 'add', 'primary') +
    '<a class="soft" href="' +
    sota +
    '">从日报挑选</a></div>';
  observeArt();
}
function sourcesFor(topic) {
  const sources = new Map();
  for (const item of [
    ...topic.findings.flatMap((f) => f.sources),
    ...topic.checks.flatMap((c) => c.checked_sources),
  ]) {
    if (!sources.has(item.url)) sources.set(item.url, item);
  }
  if (topic.seed_url && !sources.has(topic.seed_url))
    sources.set(topic.seed_url, { title: topic.title, url: topic.seed_url });
  return [...sources.values()];
}
function sourceList(sources) {
  return (
    '<div class="sources">' +
    sources
      .map(({ title, url, published_on }) => {
        const domain = new URL(url).hostname.replace(/^www\./, '');
        return (
          '<div class="source">' +
          icon('link') +
          '<div>' +
          safeLink(url, title) +
          '<small>' +
          esc(domain) +
          (published_on ? ' · ' + esc(published_on) : '') +
          '</small></div></div>'
        );
      })
      .join('') +
    '</div>'
  );
}
function findingsPanel(t) {
  const intro = t.state.assessment
    ? '<section class="assessment"><h3>当前判断</h3><p>' + esc(t.state.assessment) + '</p></section>'
    : '';
  const timeline = t.findings
    .map(
      (f) =>
        '<section class="finding"><div class="f-meta"><time>' +
        esc(f.event_on || date(f.recorded_at)) +
        '</time><span>' +
        types[f.type] +
        '</span><span class="evidence ' +
        f.evidence +
        '">' +
        levels[f.evidence] +
        '</span></div>' +
        '<h3>' +
        esc(f.title) +
        '</h3><p>' +
        esc(f.summary) +
        '</p><p class="impact"><b>影响</b>' +
        esc(f.impact) +
        '</p>' +
        sourceList(f.sources) +
        '</section>',
    )
    .join('');
  const questions = t.state.open_questions?.length
    ? '<section class="questions"><h3>下一步关注</h3>' +
      t.state.open_questions
        .map(
          (q, i) =>
            '<button class="question" data-action="follow" data-key="' +
            i +
            '">' +
            icon('spark') +
            '<span>' +
            esc(q) +
            '</span>' +
            icon('chevron') +
            '</button>',
        )
        .join('') +
      '</section>'
    : '';
  const note =
    t.note && t.last_outcome !== 'updated'
      ? '<div class="note"><b>' + esc(labels[t.last_outcome]) + '</b><p>' + esc(t.note) + '</p></div>'
      : '';
  if (!intro && !timeline && !note) {
    const saved = t.mode === 'favorite';
    const description = saved
      ? '可以随时从这条线索发起研究，也可以持续跟进。'
      : t.claimed
        ? '已领取研究资料。查证完成后，在这里导入 ChatGPT 的回复。'
        : t.status === 'paused'
          ? '恢复后，话题会重新进入待研究清单。'
          : '用 ChatGPT 研究会整理好原始线索和你的问题，复制后即可查证。';
    return (
      '<section class="pending"><h3>' +
      (saved ? '这条线索已保存' : '接下来') +
      '</h3><p>' +
      description +
      '</p></section>'
    );
  }
  return (
    note +
    intro +
    (timeline ? '<h3 class="section-title">研究进展</h3><div class="timeline">' + timeline + '</div>' : '') +
    questions
  );
}
function renderDetail() {
  const t = state.topic;
  if (!t) return;
  const reader = document.querySelector('#reader');
  const summary = state.topics.find((row) => row.id === t.id) ?? t;
  const sources = sourcesFor(t);
  const buttons =
    t.status === 'archived'
      ? btn('unarchive', '恢复话题', 'refresh', 'primary')
      : t.mode === 'favorite'
        ? btn('start', '研究一次', 'research') + btn('track', '追踪后续', 'track', 'primary')
        : t.status === 'paused'
          ? btn('resume', t.mode === 'research' ? '再次研究' : '恢复追踪', 'play', 'primary') +
            (t.mode === 'research' ? btn('track', '追踪后续', 'track') : '')
          : t.mode === 'research' && t.findings.length
            ? btn('track', '追踪后续', 'track', 'primary')
            : btn('brief', '用 ChatGPT 研究', 'spark', 'primary');
  const tabs = [
    ['progress', '概览'],
    ['sources', '来源 ' + sources.length],
    ['checks', '查证记录 ' + t.checks.length],
  ];
  reader.innerHTML =
    '<div class="reader-top">' +
    btn('back', '我的话题', 'back', 'back subtle') +
    '<span class="mode">' +
    icon(t.mode) +
    modes[t.mode] +
    '</span><span>' +
    (t.kind === 'other' ? '' : kinds[t.kind]) +
    '</span><span class="fill"></span>' +
    tool('pin', t.priority === 2 ? '取消置顶' : '置顶', 'pin') +
    tool('edit', '编辑话题', 'edit') +
    tool('more', '更多操作', 'more') +
    '</div>' +
    '<div class="headline"><h1>' +
    esc(t.title) +
    '</h1>' +
    (t.intent ? '<p class="intent">' + esc(t.intent) + '</p>' : '') +
    '<div class="byline"><span class="status">' +
    esc(summaryOf(summary)) +
    '</span>' +
    '<span>' +
    (t.last_success_at ? '上次查证 · ' + date(t.last_success_at, true) : date(t.created_at, true) + ' 添加') +
    '</span></div></div>' +
    '<div class="toolbar">' +
    buttons +
    (t.status === 'active' && t.mode !== 'favorite' ? btn('reply', '导入回复', 'note') : '') +
    (t.findings.length ? btn('export', '导出报告', 'download', 'soft') : '') +
    '</div>' +
    '<div class="tabs">' +
    tabs
      .map(([key, title]) =>
        btn('tab', title, '', 'tab', 'aria-pressed="' + (key === state.tab) + '" data-key="' + key + '"'),
      )
      .join('') +
    '</div>' +
    '<div class="reading">' +
    (state.tab === 'progress'
      ? findingsPanel({ ...t, claimed: summary.claimed })
      : state.tab === 'sources'
        ? sources.length
          ? sourceList(sources)
          : '<p class="muted">有可核实的来源后会显示在这里。</p>'
        : t.checks
            .map(
              (c) =>
                '<section class="check"><time>' +
                date(c.received_at, true) +
                '</time><h3>' +
                labels[c.outcome] +
                '</h3><p>' +
                esc(c.note) +
                '</p>' +
                sourceList(c.checked_sources) +
                '</section>',
            )
            .join('') || '<p class="muted">还没有查证记录。</p>') +
    ((t.seed_url || t.seed_summary) && state.tab === 'progress'
      ? '<aside class="seed"><h3>原始线索</h3><p>' +
        esc(t.seed_summary) +
        '</p>' +
        safeLink(t.seed_url, t.seed_url ? new URL(t.seed_url).hostname : '') +
        '</aside>'
      : '') +
    '</div>';
  if (t.priority === 2) reader.querySelector('[data-action=pin]').classList.add('pinned');
  document.title = t.title + ' · SOTA 研究室';
  observeArt();
}
async function openTopic(id, { push = false, show = true, resetTab = true } = {}) {
  const serial = ++detailRequest;
  const data = await api('topics/' + encodeURIComponent(id));
  if (serial !== detailRequest) return;
  state.topic = data;
  if (resetTab) state.tab = 'progress';
  if (show) document.querySelector('.desk').classList.add('detail');
  if (push) history.pushState({}, '', '?topic=' + id);
  renderList();
  renderDetail();
  if (show && resetTab) {
    document.querySelector('#reader').scrollTop = 0;
    if (mobile.matches) window.scrollTo(0, 0);
  }
  const row = state.topics.find((t) => t.id === id);
  if (
    row &&
    unread(row) &&
    (show || !mobile.matches) &&
    state.tab === 'progress' &&
    data.findings.some((f) => f.recorded_at === row.latest_finding)
  ) {
    const through = row.latest_finding;
    await api('topics/' + id + '/read', 'POST', { through });
    row.read_through = through;
    renderList();
  }
}
async function refresh(keep = true) {
  const data = await api('topics');
  state.topics = data.topics;
  state.publishing = data.publishing;
  if (!state.connected) return;
  renderList();
  const id = (keep && state.topic?.id) || visibleTopics()[0]?.id;
  if (id) await openTopic(id, { resetTab: !keep, show: false });
  else emptyDesk();
}
function download(filename, content, type = 'application/json') {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([content], { type }));
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
function formFooter(name, label) {
  return (
    btn('close', '取消', null, 'soft') + '<button class="primary" form="' + name + '">' + label + '</button>'
  );
}
function editor(t = {}, editing = false) {
  currentDraft = editing ? t : null;
  const mode = t.mode ?? 'track';
  const modeLabels = { favorite: '仅收藏', research: '研究一次', track: '追踪后续' };
  const options = (values, chosen) =>
    Object.entries(values)
      .map(
        ([key, value]) =>
          '<option value="' +
          key +
          '" ' +
          (String(chosen) === key ? 'selected' : '') +
          '>' +
          value +
          '</option>',
      )
      .join('');
  dialog(
    editing ? '编辑话题' : t.title ? '保存线索' : '新建话题',
    '<form id="topic-form"><label>话题<input name="title" required maxlength="200" placeholder="事件、项目、研究方向…" value="' +
      esc(t.title) +
      '" ' +
      (!t.title ? 'autofocus' : '') +
      '></label>' +
      '<fieldset class="modes"><legend>关注方式</legend>' +
      Object.keys(modeLabels)
        .map(
          (m) =>
            '<label><input type="radio" name="mode" value="' +
            m +
            '" ' +
            (mode === m ? 'checked' : '') +
            '><span>' +
            icon(m) +
            modeLabels[m] +
            '</span></label>',
        )
        .join('') +
      '</fieldset>' +
      '<label class="intent-field">你想知道什么？<textarea name="intent" rows="3" maxlength="2000" ' +
      (t.title && mode !== 'favorite' ? 'autofocus' : '') +
      ' placeholder="例如，哪些新证据会改变目前的判断？">' +
      esc(t.intent) +
      '</textarea></label>' +
      '<details ' +
      (editing ? 'open' : '') +
      '><summary>来源与分类</summary><label>原文链接<input type="url" name="seed_url" maxlength="2048" value="' +
      esc(t.seed_url) +
      '" placeholder="https://"></label>' +
      '<label>线索摘要<textarea name="seed_summary" rows="2" maxlength="4000">' +
      esc(t.seed_summary) +
      '</textarea></label>' +
      '<div class="two"><label>分类<select name="kind">' +
      options(kinds, t.kind ?? 'other') +
      '</select></label><label>优先级<select name="priority">' +
      options({ 0: '普通', 1: '优先', 2: '置顶' }, t.priority ?? 0) +
      '</select></label></div></details></form>',
    formFooter('topic-form', editing ? '保存修改' : '保存'),
  );
}
async function change(values, message, canUndo = false) {
  const before = state.topic;
  const id = before.id;
  const changed = await api('topics/' + id, 'PATCH', { ...before, ...values });
  close();
  if (values.status === 'archived') {
    state.topic = null;
    state.filter = 'all';
    state.query = '';
    document.querySelector('#query').value = '';
    history.replaceState({}, '', '/');
    await refresh(false);
    document.querySelector('.desk').classList.remove('detail');
  } else {
    if (values.mode && values.mode !== before.mode) state.filter = 'all';
    await refresh();
  }
  notice(
    message,
    canUndo
      ? async () => {
          await api('topics/' + id, 'PATCH', { ...before, revision: changed.revision });
          state.filter = before.status === 'archived' ? 'archive' : 'all';
          await refresh();
          await openTopic(id, { push: true });
          notice('已撤销');
        }
      : null,
  );
}
function handoffDone(saved) {
  if (!handoff) return;
  window.opener?.postMessage(
    { type: 'sota:saved', nonce: handoff.nonce, mode: saved.mode, existing: saved.existing, id: saved.id },
    handoff.origin,
  );
  handoff = null;
  window.close();
}
async function captureTopic(input) {
  const saved = await api('capture', 'POST', input);
  capture = null;
  if (handoff) handoffDone(saved);
  close();
  history.replaceState({}, '', '?topic=' + saved.id);
  state.filter = 'all';
  state.query = '';
  document.querySelector('#query').value = '';
  await refresh();
  await openTopic(saved.id);
  notice(
    saved.existing
      ? '已在研究室，打开了之前保存的话题。'
      : input.mode === 'favorite'
        ? '已收藏'
        : '已放入待研究清单',
  );
}
function more() {
  const t = state.topic;
  dialog(
    '话题操作',
    '<div class="menu">' +
      btn('edit', '编辑话题', 'edit') +
      btn('link', '复制话题链接', 'link') +
      (t.status !== 'archived' && t.mode === 'track'
        ? btn(
            t.status === 'paused' ? 'resume' : 'pause',
            t.status === 'paused' ? '恢复追踪' : '暂停追踪',
            t.status === 'paused' ? 'play' : 'pause',
          )
        : '') +
      (t.status !== 'archived' && t.mode === 'research' ? btn('track', '转为持续追踪', 'track') : '') +
      (t.findings.length ? btn('publish', '整理公开报告', 'book') : '') +
      (t.status === 'archived'
        ? btn('unarchive', '恢复话题', 'refresh')
        : btn('archive', '归档话题', 'archive')) +
      '</div>',
  );
}
function showBrief(packet) {
  const prompt = buildBrief(packet);
  dialog(
    '交给 ChatGPT 研究',
    '<p>复制问题后，在 ChatGPT 里粘贴发送。收到答复后，回到这里导入，结论和来源会写进话题。</p>' +
      packet.topics
        .map(
          (t) =>
            '<div class="brief-card">' +
            icon('spark') +
            '<div><b>' +
            esc(t.title) +
            '</b><p>' +
            esc(t.intent || '根据原始线索，查证最新进展及其影响。') +
            '</p></div></div>',
        )
        .join('') +
      '<details><summary>查看发给 ChatGPT 的内容</summary><textarea readonly rows="7" id="prompt">' +
      esc(prompt) +
      '</textarea></details>' +
      '<p class="muted">已为这次研究保留任务至 ' +
      date(packet.expires_at, true) +
      '。</p>',
    btn('reply', '导入回复', 'note') + btn('copy-prompt', '复制研究问题', 'copy', 'primary'),
  );
}
async function brief() {
  const topic = state.topic;
  const packet = await api('topics/' + topic.id + '/brief', 'POST', {});
  showBrief(packet);
  await refresh();
}
function daily() {
  const due = state.topics
    .filter(
      (t) =>
        t.status === 'active' &&
        t.mode !== 'favorite' &&
        !t.claimed &&
        Date.parse(t.next_check_at) <= Date.now(),
    )
    .sort(
      (a, b) =>
        a.next_check_at.localeCompare(b.next_check_at) || b.priority - a.priority || a.id.localeCompare(b.id),
    );
  const openKey = sessionStorage.getItem('radar-open-batch');
  dialog(
    '批量研究',
    (due.length
      ? '<p>有 ' + due.length + ' 个话题待查。本轮优先处理以下 ' + Math.min(5, due.length) + ' 个话题。</p>'
      : '<p>当前没有到期的话题。</p>') +
      due
        .slice(0, 5)
        .map(
          (t) =>
            '<section class="preview"><b>' +
            esc(t.title) +
            '</b><p>' +
            esc(t.intent || t.seed_summary || modes[t.mode]) +
            '</p></section>',
        )
        .join('') +
      '<p class="muted">领取后，你可以把整批问题交给 ChatGPT。任务保留两小时，超时后仍未完成的话题会重新排入。</p>',
    (openKey ? btn('restore-batch', '找回上次领取') : '') +
      (due.length
        ? btn('daily-claim', '领取并整理问题', 'spark', 'primary')
        : btn('reply', '导入回复', 'note')),
  );
}
async function batchBrief(resume) {
  const key = resume ? sessionStorage.getItem('radar-open-batch') : 'desk-batch-' + crypto.randomUUID();
  if (!key) return daily();
  const batch = await api('tasks/claim', 'POST', { request_key: key, limit: 5 });
  if (Date.parse(batch.expires_at) <= Date.now() || !batch.topics.length) {
    if (resume) sessionStorage.removeItem('radar-open-batch');
    throw new Error('这批任务已到期或暂无可领取的话题，请刷新查看。');
  }
  sessionStorage.setItem('radar-open-batch', key);
  showBrief(batch);
  await refresh();
}
function reply() {
  dialog(
    '导入研究回复',
    '<form id="reply-form"><label>粘贴 ChatGPT 回复<textarea required autofocus rows="7" name="text" placeholder="可粘贴整段回复，自动识别其中的研究记录"></textarea></label>' +
      '<label class="file">也可以选择结果文件<input type="file" accept=".json,.txt,.md"></label></form>',
    formFooter('reply-form', '预览结果'),
  );
}
function preview(packet) {
  if (!packet.results?.length || !packet.results.every((r) => state.topics.some((t) => t.id === r.topic_id)))
    throw new Error('请检查研究记录是否对应当前清单里的话题。');
  currentDraft = packet;
  dialog(
    '确认写入研究室',
    packet.results
      .map(
        (r) =>
          '<section class="preview"><b>' +
          esc(state.topics.find((t) => t.id === r.topic_id).title) +
          '</b><p>' +
          esc(r.state?.assessment || r.note) +
          '</p><small>' +
          esc(labels[r.status]) +
          ' · ' +
          esc(r.findings?.length || 0) +
          ' 条进展</small></section>',
      )
      .join(''),
    btn('reply', '重新粘贴') + btn('apply', '确认导入', 'check', 'primary'),
  );
}
async function settings() {
  const status = await api('status');
  dialog(
    '研究设置',
    '<div class="mobile-links"><a href="' +
      sota +
      '">阅读今日日报</a><a href="' +
      sota +
      'research/">公开报告</a></div><div class="setting"><b>Dot 事件订阅</b><span>' +
      (status.events ? '已连接' : '未连接') +
      '</span></div>' +
      '<div class="setting"><b>GitHub 公开发布</b><span>' +
      (status.publishing ? '已配置' : '未配置') +
      '</span></div>' +
      '<p class="muted">可以从话题里复制研究问题，交给 ChatGPT 查证，再导入回复。每次手动领取会保留任务两小时。</p>' +
      '<div class="menu">' +
      btn('reply', '导入研究回复', 'note') +
      '</div>' +
      '<details><summary>高级工具</summary><div class="menu">' +
      btn('batch', '下载到期批次', 'download') +
      btn('probe', '测试 Dot 回执', 'track') +
      '</div><p id="receipt" role="status"></p></details>',
    hosted
      ? '<a class="soft" href="https://sota-topic-radar.zssai.workers.dev/">打开原研究室</a>'
      : btn('logout', '退出研究室', 'exit'),
  );
}
function publicPreview() {
  currentDraft = draftReport(state.topic);
  const d = currentDraft;
  dialog(
    '整理公开报告',
    '<p>下方内容会在公开发布后出现在 SOTA 上。</p><form id="public-form"><label>标题<input required name="title" value="' +
      esc(d.title) +
      '"></label><label>摘要<textarea required rows="3" name="summary">' +
      esc(d.summary) +
      '</textarea></label><label>正文<textarea required rows="8" name="body">' +
      esc(d.body) +
      '</textarea></label></form>' +
      sourceList(d.sources),
    btn('download-draft', '下载草稿', 'download') +
      (state.publishing
        ? btn('submit-public', '发布至公开 SOTA', 'book', 'primary')
        : '<small>GitHub 发布未连接</small>'),
    true,
  );
}
function updatePublic() {
  const form = modal.querySelector('form');
  if (!form.reportValidity()) return;
  Object.assign(currentDraft, Object.fromEntries(new FormData(form)));
  return currentDraft;
}
async function probe() {
  if (!probeId) probeId = (await api('events/probe', 'POST', {})).event_id;
  const result = await api('events/probe/' + probeId);
  const receipt = modal.querySelector('#receipt');
  if (!receipt) return;
  receipt.textContent = result.acknowledged_at
    ? '已收到 Dot 回执'
    : result.deliveries.some((d) => d.outcome === 'delivered')
      ? '事件已送达，等待 Dot 回执'
      : result.deliveries.length
        ? '事件尚在投递'
        : '当前没有投递记录';
  const button = modal.querySelector('[data-action=probe]');
  button.textContent = '刷新回执';
  if (result.acknowledged_at) probeId = null;
}
async function act(action, key) {
  const t = state.topic;
  switch (action) {
    case 'close':
      capture = null;
      close();
      break;
    case 'reveal': {
      const input = document.querySelector('#secret');
      input.type = input.type === 'password' ? 'text' : 'password';
      input.focus();
      break;
    }
    case 'logout':
      await api('session', 'DELETE');
      sessionStorage.removeItem('radar-open-batch');
      lock();
      history.replaceState({}, '', '/');
      break;
    case 'daily':
      daily();
      break;
    case 'daily-claim':
      await batchBrief(false);
      break;
    case 'restore-batch':
      await batchBrief(true);
      break;
    case 'settings':
      await settings();
      break;
    case 'refresh':
      await refresh();
      notice('已刷新');
      break;
    case 'new':
      editor();
      break;
    case 'home':
    case 'filter':
      if (!state.connected) return;
      if (action === 'home') {
        document.querySelector('.desk').classList.remove('detail');
        history.replaceState({}, '', '/');
      }
      state.filter = key || 'all';
      state.query = '';
      document.querySelector('#query').value = '';
      renderList();
      if (!mobile.matches && !visibleTopics().some((row) => row.id === t?.id) && visibleTopics().length)
        await openTopic(visibleTopics()[0].id, { push: true });
      break;
    case 'open':
      await openTopic(key, { push: true });
      break;
    case 'back':
      document.querySelector('.desk').classList.remove('detail');
      history.replaceState({}, '', '/');
      renderList();
      break;
    case 'tab':
      state.tab = key;
      renderDetail();
      break;
    case 'edit':
      editor(t, true);
      break;
    case 'follow':
      editor({
        title: t.title,
        intent: t.state.open_questions[Number(key)],
        kind: t.kind,
        seed_url: t.seed_url,
        seed_summary: t.state.assessment,
        mode: 'research',
      });
      break;
    case 'more':
      more();
      break;
    case 'link':
      await navigator.clipboard.writeText(location.origin + '/?topic=' + t.id);
      close();
      notice('已复制私有链接');
      break;
    case 'archive':
      await change({ status: 'archived' }, '已归档', true);
      break;
    case 'unarchive':
      state.filter = 'all';
      await change({ status: 'active' }, '已恢复话题', true);
      break;
    case 'pin':
      await change({ priority: t.priority === 2 ? 0 : 2 }, t.priority === 2 ? '已取消置顶' : '已置顶', true);
      break;
    case 'pause':
      await change({ status: 'paused' }, '已暂停追踪', true);
      break;
    case 'resume':
      await change({ status: 'active' }, '已重新加入待研究清单', true);
      if (t.mode === 'research') await brief();
      break;
    case 'start':
    case 'track':
      editor({ ...t, mode: action === 'track' ? 'track' : 'research', status: 'active' }, true);
      break;
    case 'undo':
      toast.hidden = true;
      await undo?.();
      break;
    case 'brief':
      await brief();
      break;
    case 'copy-prompt': {
      const input = modal.querySelector('#prompt');
      try {
        await navigator.clipboard.writeText(input.value);
      } catch {
        input.closest('details').open = true;
        input.select();
        throw new Error('请手动复制已选中的研究问题。');
      }
      modal.querySelector('.dlg-foot').innerHTML =
        btn('reply', '导入回复', 'note') +
        '<a class="primary" href="https://chatgpt.com/" target="_blank" rel="noopener noreferrer">打开 ChatGPT</a>';
      modal.querySelector('.dlg-content > p').textContent = '研究问题已复制。打开 ChatGPT，粘贴并发送。';
      break;
    }
    case 'reply':
      reply();
      break;
    case 'apply': {
      const result = await api('tasks/results', 'POST', currentDraft);
      const count = result.results.filter((r) => r.applied).length;
      close();
      await refresh();
      const first = result.results.find((r) => r.applied);
      if (first) await openTopic(first.topic_id, { push: true });
      notice(count ? '已更新 ' + count + ' 个话题' : '该结果已经导入，或原话题已修改。');
      break;
    }
    case 'batch': {
      const packet = await api('tasks/claim', 'POST', {
        request_key: 'manual-' + crypto.randomUUID(),
        limit: 5,
      });
      if (!packet.topics.length) throw new Error('暂无到期话题。');
      download('research-' + packet.batch_id + '.json', JSON.stringify(packet, null, 2));
      close();
      notice('已领取 ' + packet.topics.length + ' 个话题');
      break;
    }
    case 'probe':
      await probe();
      break;
    case 'export':
      download('研究报告-' + t.title.replace(/[\\/:*?"<>|]/g, '-') + '.md', markdown(t), 'text/markdown');
      break;
    case 'publish':
      publicPreview();
      break;
    case 'download-draft':
      if (updatePublic()) download(currentDraft.job_id + '.json', JSON.stringify(currentDraft, null, 2));
      break;
    case 'submit-public':
      if (updatePublic()) {
        await api('publications', 'POST', currentDraft);
        close();
        notice('GitHub 已读回公开报告，请等待 SOTA 构建。');
      }
      break;
  }
}
async function submit(form) {
  const data = Object.fromEntries(new FormData(form));
  if (form.id === 'login') {
    await api('session', 'POST', { remember: !!data.remember }, form.querySelector('#secret').value.trim());
    await enter();
    return;
  }
  if (form.id === 'topic-form') {
    data.priority = Number(data.priority);
    if (currentDraft) {
      const status =
        data.mode !== currentDraft.mode && currentDraft.status !== 'archived'
          ? 'active'
          : currentDraft.status;
      await change({ ...data, status }, '已保存修改');
      return;
    }
    if (capture) {
      await captureTopic(data);
      return;
    }
    const saved = await api('topics', 'POST', data);
    close();
    state.filter = 'all';
    state.query = '';
    document.querySelector('#query').value = '';
    await refresh();
    await openTopic(saved.id, { push: true });
    notice(data.mode === 'favorite' ? '已收藏' : '已加入待研究清单');
    return;
  }
  if (form.id === 'reply-form') {
    const packet = parseReply(data.text);
    if (packet.visibility === 'public') {
      if (!state.publishing) throw new Error('GitHub 发布未连接，请先配置发布凭据。');
      currentDraft = packet;
      dialog(
        '确认公开报告',
        '<form id="public-form"><h3>' +
          esc(packet.title) +
          '</h3><p>' +
          esc(packet.summary) +
          '</p><p>' +
          esc(packet.body) +
          '</p>' +
          sourceList(packet.sources) +
          '</form>',
        btn('submit-public', '发布至公开 SOTA', 'book', 'primary'),
        true,
      );
    } else preview(packet);
  }
}
async function protect(button, operation) {
  if (button?.disabled) return;
  if (button) button.disabled = true;
  try {
    await operation();
  } catch (error) {
    showError(error);
  } finally {
    if (button) button.disabled = false;
  }
}
document.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-action]');
  if (button) protect(button, () => act(button.dataset.action, button.dataset.key));
});
document.addEventListener('submit', (event) => {
  event.preventDefault();
  protect(event.submitter, () => submit(event.target));
});
modal.addEventListener('cancel', () => {
  capture = null;
});
document.addEventListener('change', async (event) => {
  if (event.target.type === 'file' && event.target.files.length) {
    const file = event.target.files[0];
    if (file.size > 400000) return showError(new Error('请选择小于 400 KB 的结果文件。'));
    modal.querySelector('textarea').value = await file.text();
  }
});
document.addEventListener('keydown', (event) => {
  if (
    event.metaKey ||
    event.ctrlKey ||
    event.altKey ||
    modal.open ||
    !state.connected ||
    event.target.closest('input,textarea,select')
  )
    return;
  if (event.key === '/') {
    event.preventDefault();
    document.querySelector('#query').focus();
  }
  if (event.key === 'n') editor();
});
window.addEventListener('popstate', async () => {
  const id = new URLSearchParams(location.search).get('topic');
  if (!state.connected) return;
  if (id) await protect(null, () => openTopic(id));
  else document.querySelector('.desk').classList.remove('detail');
});
async function enter() {
  const data = await api('topics');
  state.connected = true;
  state.topics = data.topics;
  state.publishing = data.publishing;
  shell();
  const id = new URLSearchParams(location.search).get('topic');
  const first =
    state.topics.find((row) => row.status !== 'archived' && unread(row)) ||
    state.topics.find((row) => row.status !== 'archived');
  if (capture && handoff) {
    try {
      await captureTopic(capture);
      return;
    } catch (error) {
      editor(capture);
      showError(error);
      return;
    }
  }
  if (id && state.topics.some((t) => t.id === id)) await openTopic(id);
  else if (first && !mobile.matches) await openTopic(first.id, { show: false });
  else emptyDesk();
  if (capture) editor(capture);
}
mobile.addEventListener('change', () => {
  if (!mobile.matches && state.connected && !state.topic && visibleTopics()[0])
    protect(null, () => openTopic(visibleTopics()[0].id, { show: false }));
});
async function boot() {
  const mode = params.get('action');
  if (Object.hasOwn(modes, mode) && seed.get('title')) {
    capture = {
      title: seed.get('title').slice(0, 200),
      mode,
      seed_url: seed.get('url') || '',
      seed_summary: (seed.get('summary') || '').slice(0, 4000),
      intent: (seed.get('intent') || '').slice(0, 2000),
    };
    const nonce = seed.get('nonce');
    if (window.opener && nonce) {
      handoff = await new Promise((resolve) => {
        const allowed = [new URL(sota).origin];
        if (location.hostname === '127.0.0.1') allowed.push('http://127.0.0.1:4179', 'http://127.0.0.1:5173');
        const finish = (value) => {
          window.removeEventListener('message', listener);
          clearTimeout(timer);
          resolve(value);
        };
        const listener = (event) => {
          if (
            event.source === window.opener &&
            allowed.includes(event.origin) &&
            event.data?.type === 'sota:confirm' &&
            event.data.nonce === nonce
          )
            finish({ origin: event.origin, nonce });
        };
        const timer = setTimeout(() => finish(null), 1600);
        window.addEventListener('message', listener);
        for (const origin of allowed) window.opener.postMessage({ type: 'sota:ready', nonce }, origin);
      });
    }
    history.replaceState({}, '', '/');
  }
  const previous = sessionStorage.getItem('radar-token');
  if (previous && !hosted) {
    sessionStorage.removeItem('radar-token');
    await api('session', 'POST', { remember: false }, previous).catch(() => {});
  }
  try {
    await enter();
  } catch (error) {
    if (!state.connected) lock();
    if (error.status !== 401) showError(error);
  }
}
boot().catch((error) => {
  lock();
  showError(error);
});
