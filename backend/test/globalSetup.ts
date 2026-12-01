// テストの前に campus_navi_test を作り直し、テーブル作成と初期データ投入を行う
import pg from "pg";

export default async function setup() {
  const url = new URL(process.env.TEST_DATABASE_URL ?? "postgres://campus_navi:campus_navi@localhost:5432/campus_navi_test");
  const dbName = url.pathname.slice(1);
  if (!/^[a-z0-9_]+_test$/.test(dbName)) throw new Error(`テスト用の DB 名は _test で終わる名前にしてください(今: ${dbName})`);

  // DB そのものは、同じサーバーの別の DB(postgres)につないで作る
  const admin = new URL(url);
  admin.pathname = "/postgres";
  const client = new pg.Client({ connectionString: admin.toString() });
  await client.connect();
  await client.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await client.query(`CREATE DATABASE ${dbName}`);
  await client.end();

  process.env.DATABASE_URL = url.toString();
  process.env.APP_ENV = "test";
  const { migrate } = await import("../scripts/migrate.js");
  const { seed } = await import("../scripts/seed.js");
  const { pool } = await import("../src/db.js");
  await migrate(() => {});
  await seed(() => {});
  await pool.end();
}
