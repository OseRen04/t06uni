// PostgreSQL への接続
import pg from "pg";
import { config } from "./config.js";

// DATE 型は Date に変換せず "YYYY-MM-DD" の文字列のまま受け取る(タイムゾーンで日付がずれないように)
pg.types.setTypeParser(pg.types.builtins.DATE, v => v);

export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 10 });

export type Db = pg.Pool | pg.PoolClient;

/** fn の中の処理を 1 つのトランザクションで行う。例外が出たらロールバックする */
export async function withTransaction<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/** PostgreSQL のエラーが、指定した一意制約の違反か */
export const isUniqueViolation = (err: unknown, constraint: string) =>
  typeof err === "object" && err !== null &&
  (err as { code?: string }).code === "23505" &&
  (err as { constraint?: string }).constraint === constraint;
