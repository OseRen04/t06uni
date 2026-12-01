// 学期の読み込み
import { pool, type Db } from "./db.js";
import { validationFailed } from "./errors.js";
import { todayJst } from "./text.js";

export type Term = { id: string; name: string; startDate: string; endDate: string };

export async function listTerms(db: Db = pool): Promise<Term[]> {
  const { rows } = await db.query<Term>(
    `SELECT id, name, start_date AS "startDate", end_date AS "endDate" FROM terms ORDER BY start_date, id`,
  );
  return rows;
}

/** 日本時間の今日が期間内(両端を含む)にある学期の ID。なければ null */
export async function currentTermId(db: Db = pool): Promise<string | null> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT id FROM terms WHERE $1::date BETWEEN start_date AND end_date ORDER BY start_date LIMIT 1`,
    [todayJst()],
  );
  return rows[0]?.id ?? null;
}

export async function termExists(id: string, db: Db = pool) {
  const { rowCount } = await db.query(`SELECT 1 FROM terms WHERE id = $1`, [id]);
  return (rowCount ?? 0) > 0;
}

/**
 * termId を省略できる API の学期を決める。
 * 省略時は今日の学期。指定された学期がない、または今日に当たる学期がないときは 400
 */
export async function resolveTermId(termId: string | undefined, db: Db = pool): Promise<string> {
  if (termId !== undefined) {
    if (!(await termExists(termId, db))) throw validationFailed(`学期「${termId}」はありません`);
    return termId;
  }
  const current = await currentTermId(db);
  if (!current) throw validationFailed("今日に当たる学期がありません。termId を指定してください");
  return current;
}
