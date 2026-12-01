// 授業一覧の検索
// 仕様: backend/docs/openapi.yaml の /api/v1/catalog(元の設計書: backend/docs/catalog検索API設計.md)
import { Hono } from "hono";
import { z } from "zod";
import { pool } from "../db.js";
import { notFound } from "../errors.js";
import { termExists } from "../terms.js";
import { escapeLike, tokenize } from "../text.js";
import { PageQuery, TermId, dayQuery, parseQuery, periodQuery, toPage, toPageResult } from "../validation.js";

export const catalog = new Hono();

const CatalogQuery = PageQuery.extend({
  termId: TermId,
  q: z.string().max(100, "授業名は 100 文字までにしてください").optional(),
  professor: z.string().max(100, "教員名は 100 文字までにしてください").optional(),
  day: dayQuery.optional(),
  period: periodQuery.optional(),
});

catalog.get("/", async c => {
  const q = parseQuery(c, CatalogQuery);
  const page = toPage(q);
  if (!(await termExists(q.termId))) throw notFound(`学期「${q.termId}」はありません`);

  // 条件はすべて AND。語ごとに部分一致(ILIKE なので大文字・小文字は区別しない)
  const where: string[] = ["c.term_id = $1"];
  const params: unknown[] = [q.termId];
  const add = (sql: (p: string) => string, value: unknown) => {
    params.push(value);
    where.push(sql(`$${params.length}`));
  };
  for (const t of tokenize(q.q ?? "")) add(p => `c.name ILIKE ${p}`, `%${escapeLike(t)}%`);
  for (const t of tokenize(q.professor ?? "")) add(p => `c.professor ILIKE ${p}`, `%${escapeLike(t)}%`);
  if (q.day !== undefined) add(p => `c.day = ${p}`, q.day);
  if (q.period !== undefined) add(p => `c.period = ${p}`, q.period);

  params.push(page.limit + 1, page.offset);
  const { rows } = await pool.query(
    `SELECT c.id, c.term_id AS "termId", c.name, c.professor, c.day, c.period,
            r.building_id AS building, r.floor, r.room_number AS "roomNumber"
     FROM catalog_courses c JOIN rooms r ON r.id = c.room_id
     WHERE ${where.join(" AND ")}
     ORDER BY c.day, c.period, c.id
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  return c.json(toPageResult(rows, page));
});
