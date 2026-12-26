import { HttpError } from './contracts.mjs';
import { eventStatement } from './events.mjs';

const day = 86_400_000;
const hour = 3_600_000;

function iso(value) {
  return new Date(value).toISOString();
}

function nextCheck(outcome, now) {
  if (outcome === 'incomplete') return iso(now + 2 * hour);
  if (outcome === 'needs_context') return iso(now + 7 * day);
  const shifted = now + 8 * hour;
  return iso((Math.floor(shifted / day) + 1) * day - 8 * hour);
}

const newBatch = [
  'INSERT INTO batches (id, request_key, claimed_at, expires_at) VALUES (?, ?, ?, ?)',
  'ON CONFLICT (request_key) DO NOTHING',
].join(' ');

const selectDue = [
  'INSERT INTO batch_topics (batch_id, topic_id, revision, input_json)',
  'SELECT ?1, t.id, t.revision, json_object(',
  "  'topic_id', t.id, 'topic_revision', t.revision, 'title', t.title, 'intent', t.intent,",
  "  'seed_url', t.seed_url, 'seed_summary', t.seed_summary, 'kind', t.kind, 'mode', t.mode,",
  "  'last_success_at', t.last_success_at, 'state', json(t.state_json),",
  "  'recent_findings', json((SELECT json_group_array(json(data_json)) FROM (",
  '    SELECT data_json FROM findings WHERE topic_id = t.id ORDER BY recorded_at DESC LIMIT 5',
  '  )))',
  ') FROM topics t',
  "WHERE t.status = ?2 AND t.mode != 'favorite' AND t.next_check_at <= ?3",
  '  AND (?4 = ?5 OR t.kind = ?4) AND (?7 = ?5 OR t.id = ?7)',
  '  AND EXISTS (SELECT 1 FROM batches WHERE id = ?1)',
  '  AND NOT EXISTS (SELECT 1 FROM batch_topics bt',
  '    JOIN batches b ON b.id = bt.batch_id',
  '    LEFT JOIN checks c ON c.batch_id = bt.batch_id AND c.topic_id = bt.topic_id',
  '    WHERE bt.topic_id = t.id AND bt.revision = t.revision AND b.id != ?1',
  '      AND b.expires_at > ?3 AND c.topic_id IS NULL)',
  'ORDER BY t.next_check_at, t.priority DESC, t.id LIMIT ?6',
].join(' ');

const recordCheck = [
  'INSERT INTO checks (batch_id, topic_id, outcome, note, checked_sources_json, receipt, received_at)',
  'SELECT ?1, t.id, ?3, ?4, ?5, ?6, ?7 FROM topics t',
  'JOIN batch_topics bt ON bt.topic_id = t.id AND bt.batch_id = ?1',
  'JOIN batches b ON b.id = bt.batch_id',
  "WHERE t.id = ?2 AND t.revision = bt.revision AND t.status = 'active'",
  '  AND (t.last_attempt_at IS NULL OR t.last_attempt_at < b.claimed_at)',
  'ON CONFLICT (batch_id, topic_id) DO NOTHING',
].join(' ');

const recordFinding = [
  'INSERT INTO findings (topic_id, fingerprint, data_json, recorded_at, batch_id)',
  'SELECT ?1, ?2, ?3, ?4, ?5 WHERE EXISTS (SELECT 1 FROM checks WHERE receipt = ?6',
  'AND batch_id = ?5 AND topic_id = ?1)',
  'ON CONFLICT (topic_id, fingerprint) DO NOTHING',
].join(' ');

const updateState = [
  'UPDATE topics SET last_attempt_at = ?1, next_check_at = ?2, last_outcome = ?3, note = ?4,',
  '  last_success_at = CASE WHEN ?5 THEN ?1 ELSE last_success_at END,',
  "  status = CASE WHEN ?5 AND mode = 'research' THEN 'paused' ELSE status END,",
  '  state_json = CASE WHEN ?5 THEN ?6 ELSE state_json END',
  'WHERE id = ?7 AND EXISTS (SELECT 1 FROM checks WHERE receipt = ?8 AND batch_id = ?9 AND topic_id = ?7)',
].join(' ');

function parseBatch(batch, rows) {
  return {
    schema_version: 1,
    batch_id: batch.id,
    claimed_at: batch.claimed_at,
    expires_at: batch.expires_at,
    topics: rows.map((row) => JSON.parse(row.input_json)),
  };
}

function fingerprint(finding) {
  const title = finding.title.normalize('NFKC').toLocaleLowerCase().replace(/[\p{P}\p{Z}]/gu, '');
  return [finding.type, finding.event_on, title].join('|');
}

export class RadarStore {
  constructor(db, clock = Date.now) {
    this.db = db;
    this.clock = clock;
  }

  stmt(sql, ...values) {
    const stmt = this.db.prepare(sql);
    return values.length ? stmt.bind(...values) : stmt;
  }

  async topics() {
    const { results } = await this.stmt(
      'SELECT id, title, intent, seed_url, seed_summary, kind, status, mode, priority, revision, ' +
      'next_check_at, last_success_at, last_outcome, note FROM topics ORDER BY status, priority DESC, created_at DESC',
    ).all();
    return results;
  }

  async topic(id) {
    const [topicResult, history, checks] = await this.db.batch([
      this.stmt('SELECT * FROM topics WHERE id = ?', id),
      this.stmt('SELECT data_json, recorded_at FROM findings WHERE topic_id = ? ORDER BY recorded_at DESC, rowid DESC LIMIT 100', id),
      this.stmt('SELECT outcome, note, checked_sources_json, received_at FROM checks WHERE topic_id = ? ORDER BY received_at DESC, rowid DESC LIMIT 20', id),
    ]);
    const row = topicResult.results[0];
    if (!row) throw new HttpError(404, '话题不存在');
    const { state_json, ...topic } = row;
    return {
      ...topic,
      state: JSON.parse(state_json),
      findings: history.results.map(({ data_json, recorded_at }) => ({ ...JSON.parse(data_json), recorded_at })),
      checks: checks.results.map(({ checked_sources_json, ...check }) => ({
        ...check, checked_sources: JSON.parse(checked_sources_json),
      })),
    };
  }

  async add(topic) {
    const timestamp = this.clock();
    const now = iso(timestamp);
    const id = crypto.randomUUID();
    const statements = [this.stmt(
      'INSERT INTO topics (id, title, intent, seed_url, seed_summary, kind, status, mode, priority, ' +
      'created_at, updated_at, next_check_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      id, topic.title, topic.intent, topic.seed_url, topic.seed_summary, topic.kind, topic.status, topic.mode, topic.priority,
      now, now, now,
    )];
    if (topic.status === 'active' && topic.mode !== 'favorite') {
      statements.push(eventStatement(this.db, { id: crypto.randomUUID(), name: 'research.requested', topic_id: id }, timestamp));
    }
    await this.db.batch(statements);
    return { id, revision: 1 };
  }

  async change(id, topic) {
    const timestamp = this.clock();
    const now = iso(timestamp);
    const event = this.stmt([
      'INSERT INTO radar_events (id, name, topic_id, created_at)',
      "SELECT ?, 'research.requested', id, ? FROM topics WHERE id = ? AND revision = ?",
      "AND ? = 'active' AND ? != 'favorite' AND (status != 'active' OR mode != ?)",
    ].join(' '), crypto.randomUUID(), now, id, topic.revision, topic.status, topic.mode, topic.mode);
    const update = this.stmt(
      'UPDATE topics SET title = ?, intent = ?, seed_url = ?, seed_summary = ?, kind = ?, status = ?, mode = ?, priority = ?, ' +
      'updated_at = ?, next_check_at = CASE WHEN status != ? OR mode != ? OR title != ? OR intent != ? OR seed_url != ? OR seed_summary != ? OR kind != ? THEN ? ELSE next_check_at END, ' +
      'revision = revision + 1 WHERE id = ? AND revision = ?',
      topic.title, topic.intent, topic.seed_url, topic.seed_summary, topic.kind, topic.status, topic.mode, topic.priority,
      now, topic.status, topic.mode, topic.title, topic.intent, topic.seed_url, topic.seed_summary, topic.kind,
      now, id, topic.revision,
    );
    const [, changed] = await this.db.batch([event, update]);
    if (!changed.meta.changes) throw new HttpError(409, '这条话题已更新，请重新载入');
    return { id, revision: topic.revision + 1 };
  }

  async claim(request) {
    const now = this.clock();
    const timestamp = iso(now);
    const id = crypto.randomUUID();
    const [, , header, topics] = await this.db.batch([
      this.stmt(newBatch, id, request.request_key, timestamp, iso(now + 2 * hour)),
      this.stmt(selectDue, id, 'active', timestamp, request.kind, '', request.limit, request.topic_id ?? ''),
      this.stmt('SELECT id, claimed_at, expires_at FROM batches WHERE request_key = ?', request.request_key),
      this.stmt(
        'SELECT bt.input_json FROM batch_topics bt JOIN batches b ON b.id = bt.batch_id ' +
        'WHERE b.request_key = ? ORDER BY bt.rowid', request.request_key,
      ),
    ]);
    return parseBatch(header.results[0], topics.results);
  }

  async results(packet) {
    const heading = await this.stmt(
      'SELECT b.claimed_at, bt.topic_id, bt.revision FROM batches b ' +
      'JOIN batch_topics bt ON bt.batch_id = b.id WHERE b.id = ?', packet.batch_id,
    ).all();
    if (!heading.results.length) throw new HttpError(404, '没有该工作批次');
    const expected = new Map(heading.results.map((job) => [job.topic_id, job.revision]));
    for (const result of packet.results) {
      if (expected.get(result.topic_id) !== result.topic_revision) {
        throw new HttpError(409, '结果里的话题及其版本必须来自该批次');
      }
    }
    const now = this.clock();
    const received = iso(now);
    const opened = heading.results[0].claimed_at;
    const statements = [];
    const starts = [];
    for (const result of packet.results) {
      const receipt = crypto.randomUUID();
      const completed = result.status === 'updated' || result.status === 'clear';
      starts.push(statements.length);
      statements.push(this.stmt(recordCheck, packet.batch_id, result.topic_id, result.status,
        result.note, JSON.stringify(result.checked_sources), receipt, received));
      for (const finding of result.findings) {
        statements.push(this.stmt(recordFinding, result.topic_id, fingerprint(finding),
          JSON.stringify(finding), received, packet.batch_id, receipt));
      }
      statements.push(this.stmt(updateState, opened, nextCheck(result.status, now), result.status, result.note,
        Number(completed), JSON.stringify(result.state), result.topic_id, receipt, packet.batch_id));
    }
    const applied = await this.db.batch(statements);
    return {
      batch_id: packet.batch_id,
      results: packet.results.map((row, index) => ({
        topic_id: row.topic_id,
        applied: Boolean(applied[starts[index]].meta.changes),
      })),
    };
  }
}
