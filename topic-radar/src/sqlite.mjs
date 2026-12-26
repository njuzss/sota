import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';

class Statement {
  constructor(sql, db, values = []) {
    this.sql = sql;
    this.db = db;
    this.values = values;
  }

  bind(...values) {
    return new Statement(this.sql, this.db, values);
  }

  execute() {
    const statement = this.db.prepare(this.sql.replace(/\?(\d+)/g, (_match, index) => ':p' + index));
    const names = [...this.sql.matchAll(/\?(\d+)/g)].map((match) => Number(match[1]));
    const args = names.length ? [Object.fromEntries(names.map((i) => ['p' + i, this.values[i - 1]]))] : this.values;
    if (statement.columns().length) return { results: statement.all(...args), meta: { changes: 0 } };
    return { results: [], meta: { changes: Number(statement.run(...args).changes) } };
  }

  async all() { return this.execute(); }
  async run() { return this.execute(); }
  async first() { return this.execute().results[0] ?? null; }
}

export function openDatabase(path = ':memory:') {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL');
  db.exec('CREATE TABLE IF NOT EXISTS local_migrations (name TEXT PRIMARY KEY)');
  const source = new URL('../migrations/', import.meta.url);
  for (const name of readdirSync(source).filter((name) => name.endsWith('.sql')).sort()) {
    db.exec('BEGIN IMMEDIATE');
    try {
      if (!db.prepare('SELECT 1 FROM local_migrations WHERE name = ?').get(name)) {
        db.exec(readFileSync(new URL(name, source), 'utf8'));
        db.prepare('INSERT INTO local_migrations VALUES (?)').run(name);
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      db.close();
      throw error;
    }
  }
  return {
    prepare: (sql) => new Statement(sql, db),
    async batch(statements) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const results = statements.map((statement) => statement.execute());
        db.exec('COMMIT');
        return results;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    close: () => db.close(),
  };
}
