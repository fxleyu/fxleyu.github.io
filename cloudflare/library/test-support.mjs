import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const hash = value => createHash('sha256').update(value).digest('hex');
const migration = name => readFileSync(new URL('./migrations/'+name+'/0001_initial.sql',import.meta.url),'utf8');
function database(name) {
  const raw = new DatabaseSync(':memory:');
  raw.exec(migration(name));
  const convert = row => row == null ? null : Object.fromEntries(Object.entries(row).map(([k,v]) => [k,v instanceof Uint8Array ? [...v] : v]));
  return {
    raw,
    prepare(sql, args = []) {
      const db = this;
      return {
        bind(...values) {return db.prepare(sql, values.map(v => v instanceof ArrayBuffer ? new Uint8Array(v) : v))},
        async first() {return convert(raw.prepare(sql).get(...args))},
        async all() {return {results:raw.prepare(sql).all(...args).map(convert)}},
        run() {return {meta:raw.prepare(sql).run(...args)}},
      };
    },
    async batch(items) {
      raw.exec('BEGIN');
      try {
        const results = items.map(item=>item.run());
        raw.exec('COMMIT');
        return results;
      } catch(e) {raw.exec('ROLLBACK'); throw e}
    }
  }
}
const actor='a'.repeat(43);
const site='https://example.invalid';

export {database, hash, site, actor, migration};
