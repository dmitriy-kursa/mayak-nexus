import { readFileSync, existsSync } from "node:fs";
import pg from "pg";

if (existsSync(".env")) {
  for (const line of readFileSync(".env", "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}

const uri = process.env.DATABASE_URI;
if (!uri) {
  console.error("DATABASE_URI не найден (ни в окружении, ни в .env)");
  process.exit(1);
}

const client = new pg.Client({ connectionString: uri });
await client.connect();
await client.query('ALTER TABLE "media" ADD COLUMN IF NOT EXISTS "_objectkey" varchar');
const r = await client.query(
  `select column_name from information_schema.columns where table_name='media' and column_name='_objectkey'`,
);
console.log(r.rowCount ? "Колонка media._objectkey на месте" : "Колонку восстановить не удалось");
await client.end();
