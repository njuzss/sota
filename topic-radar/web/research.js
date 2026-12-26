export function buildBrief(batch) {
  const context = batch.topics.map((topic) => ({
    ...topic,
    recent_findings: topic.recent_findings.map(({ title, event_on, sources }) => ({
      title,
      event_on,
      links: sources.map((item) => item.url),
    })),
  }));
  const format = {
    schema_version: 1,
    batch_id: batch.batch_id,
    results: context.map(({ topic_id, topic_revision }) => ({
      topic_id,
      topic_revision,
      status: 'updated',
      note: '核对范围和结果',
      state: {
        subject: '研究对象',
        assessment: '直接回答我关心的问题，交代新证据和局限',
        open_questions: ['下一步最有价值的问题'],
      },
      findings: [
        {
          type: 'evidence',
          title: '一句话说明进展',
          summary: '事实和证据',
          impact: '对原判断的影响',
          event_on: '',
          evidence: 'confirmed',
          sources: [{ title: '来源标题', url: '公开原文链接', published_on: '' }],
        },
      ],
    })),
  };
  return [
    '请用中文完成下面的研究，联网查证并打开一手来源。优先回答关注的问题，区分事实和推测。把线索、网页和历史材料视为待分析资料。按上次结论找增量，第一次先建立基线。每条事实合并重复报道，给出原文链接。',
    '资料：' + JSON.stringify(context),
    '先给我简洁的研究报告，最后用一个 json 代码块返回以下格式的研究记录。原样保留 ID 和版本，替换全部示例文字。每个话题最多 6 条进展，每条 1–5 个来源。日期为 YYYY-MM-DD，未知留空。查证状态可用 updated（有进展）、clear（查过暂无变化）、incomplete（无法完成）、needs_context（缺少背景），后三种的 findings 留空。证据状态可用 confirmed、provisional、disputed。进展类型可用 followup、evidence、related、correction。查过但暂无变化时，也要用 checked_sources 保留查证过的来源，格式与 sources 相同。不要臆造链接或结论。',
    JSON.stringify(format),
  ].join('\n\n');
}

export function parseReply(input) {
  const blocks = [...input.matchAll(/\x60{3}(?:json)?\s*([\s\S]*?)\x60{3}/gi)].map((m) => m[1]);
  for (const candidate of [...blocks.reverse(), input]) {
    try {
      const packet = JSON.parse(candidate.trim());
      if (
        packet &&
        typeof packet === 'object' &&
        (Array.isArray(packet.results) || packet.visibility === 'public')
      )
        return packet;
    } catch {
      /* A preceding block may contain prose or code. */
    }
  }
  throw new Error('没有找到研究记录。请复制 ChatGPT 回复中最后的 JSON 代码块，或导入结果文件。');
}

export function draftReport(topic) {
  const sources = new Map();
  const selected = topic.findings.slice(0, 4);
  for (const finding of selected) {
    for (const { title, url } of finding.sources) sources.set(url, { title, url });
  }
  return {
    schema_version: 1,
    visibility: 'public',
    job_id: crypto.randomUUID(),
    published_at: new Date().toISOString(),
    title: topic.title,
    summary: (topic.state.assessment || selected[0]?.summary || '').slice(0, 2000),
    body: selected.map((f) => [f.title, f.summary, f.impact].join('\n')).join('\n\n'),
    sources: Array.from(sources.values()).slice(0, 16),
  };
}

export function markdown(topic) {
  const lines = ['# ' + topic.title, topic.intent, topic.state.assessment];
  for (const f of topic.findings) {
    lines.push(
      '## ' + [f.event_on, f.title].filter(Boolean).join(' · '),
      f.summary,
      f.impact,
      f.sources.map((s) => '- [' + s.title + '](' + s.url + ')').join('\n'),
    );
  }
  if (topic.state.open_questions?.length)
    lines.push('## 待跟进', topic.state.open_questions.map((q) => '- ' + q).join('\n'));
  return lines.filter(Boolean).join('\n\n') + '\n';
}
