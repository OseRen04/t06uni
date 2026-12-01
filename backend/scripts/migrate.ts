// migrations/ の SQL を番号順に流す(npm run db:migrate)。流したファイルは schema_migrations に記録し、2 回目は飛ばす
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pool, withTransaction } from "../src/db.js";

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../migrations");

export async function migrate(log = console.log) {
  await pool.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  const { rows } = await pool.query<{ name: string }>(`SELECT name FROM schema_migrations`);
  const applied = new Set(rows.map(r => r.name));
  const files = (await readdir(dir)).filter(f => f.endsWith(".sql")).sort();

  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = await readFile(path.join(dir, file), "utf8");
    await withTransaction(async tx => {
      await tx.query(sql);
      await tx.query(`INSERT INTO schema_migrations (name) VALUES ($1)`, [file]);
    });
    log(`[migrate] ${file} を流しました`);
  }
  log(`[migrate] 完了(全 ${files.length} 件、今回 ${files.filter(f => !applied.has(f)).length} 件)`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  migrate()
    .catch(err => { console.error("[migrate] 失敗しました", err); process.exitCode = 1; })
    .finally(() => pool.end());
}
