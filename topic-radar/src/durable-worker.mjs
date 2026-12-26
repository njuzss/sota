import { DurableObject } from 'cloudflare:workers';
import firstMigration from '../migrations/0001.sql';
import eventMigration from '../migrations/0002-events.sql';
import readingMigration from '../migrations/0003-reading.sql';
import worker from './server.mjs';

const migrations = [firstMigration, eventMigration, readingMigration];

class Statement {
  constructor(database, query, bindings = []) {
    this.database = database;
    this.query = query;
    this.bindings = bindings;
  }

  bind(...bindings) { return new Statement(this.database, this.query, bindings); }
  async all() { return (await this.database.batch([this]))[0]; }
  async run() { return this.all(); }
  async first() { return (await this.all()).results[0] ?? null; }
}

function bindDatabase(binding) {
  const storage = binding.get(binding.idFromName('owner-v1'));
  const db = {
    prepare(query) { return new Statement(db, query); },
    batch(statements) {
      return storage.runBatch(statements.map(({ query, bindings }) => ({ query, bindings })));
    },
  };
  return db;
}

function execute(sql, query, bindings) {
  const indices = [];
  const statement = query.replace(/\?(\d+)/g, (_match, index) => {
    indices.push(Number(index) - 1);
    return '?';
  });
  const cursor = sql.exec(statement, ...(indices.length ? indices.map((index) => bindings[index]) : bindings));
  const results = cursor.toArray();
  return { results, meta: { changes: cursor.rowsWritten } };
}

export class RadarDatabase extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.storage = ctx.storage;
    this.storage.transactionSync(() => {
      const sql = this.storage.sql;
      sql.exec('CREATE TABLE IF NOT EXISTS radar_migrations (version INTEGER PRIMARY KEY)');
      migrations.forEach((script, index) => {
        const version = index + 1;
        if (sql.exec('SELECT 1 FROM radar_migrations WHERE version = ?', version).toArray().length) return;
        for (const statement of script.split(';').map((part) => part.trim()).filter(Boolean)) sql.exec(statement);
        sql.exec('INSERT INTO radar_migrations (version) VALUES (?)', version);
      });
    });
  }

  runBatch(statements) {
    return this.storage.transactionSync(() => statements.map(({ query, bindings }) =>
      execute(this.storage.sql, query, bindings),
    ));
  }
}

export default {
  fetch(request, env, context) {
    return worker.fetch(request, { ...env, DB: bindDatabase(env.RADAR_DB) }, context);
  },
  scheduled(event, env, context) {
    return worker.scheduled(event, { ...env, DB: bindDatabase(env.RADAR_DB) }, context);
  },
};
