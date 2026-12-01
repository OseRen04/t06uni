// 入力値の検証(zod)と、一覧の区切り(limit・cursor)
import type { Context } from "hono";
import { z } from "zod";
import { fromZodError, validationFailed } from "./errors.js";

/** クエリの整数。空文字や "1.5"・"abc" は受け付けない */
const intString = (message: string) => z.string().regex(/^-?\d+$/, message).transform(Number);

export const dayQuery = intString("曜日は 0〜4 の整数で指定してください").pipe(
  z.number().int().min(0, "曜日は 0〜4 で指定してください").max(4, "曜日は 0〜4 で指定してください"),
);
export const periodQuery = intString("時限は 1〜5 の整数で指定してください").pipe(
  z.number().int().min(1, "時限は 1〜5 で指定してください").max(5, "時限は 1〜5 で指定してください"),
);

export const Day = z.number({ message: "曜日は 0〜4 の整数で指定してください" })
  .int("曜日は 0〜4 の整数で指定してください").min(0, "曜日は 0〜4 で指定してください").max(4, "曜日は 0〜4 で指定してください");
export const Period = z.number({ message: "時限は 1〜5 の整数で指定してください" })
  .int("時限は 1〜5 の整数で指定してください").min(1, "時限は 1〜5 で指定してください").max(5, "時限は 1〜5 で指定してください");
export const TermId = z.string({ message: "学期 ID を指定してください" })
  .regex(/^\d{4}-[12]$/, "学期 ID は 2026-1 のような形で指定してください");
export const Color = z.string().regex(/^#[0-9A-Fa-f]{6}$/, "色は #RRGGBB の形で指定してください");
export const Floor = z.number({ message: "階は整数で指定してください" }).int("階は整数で指定してください").nullable();

const LimitQuery = intString("limit は 1〜200 の整数で指定してください").pipe(
  z.number().int().min(1, "limit は 1〜200 で指定してください").max(200, "limit は 1〜200 で指定してください"),
);

export const PageQuery = z.object({
  limit: LimitQuery.optional(),
  cursor: z.string().optional(),
});

/** クエリを schema で検証する。失敗したら VALIDATION_FAILED を throw する */
export function parseQuery<S extends z.ZodType>(c: Context, schema: S): z.infer<S> {
  const r = schema.safeParse(c.req.query());
  if (!r.success) throw fromZodError(r.error);
  return r.data;
}

/** 値を schema で検証する */
export function parseValue<S extends z.ZodType>(schema: S, value: unknown): z.infer<S> {
  const r = schema.safeParse(value);
  if (!r.success) throw fromZodError(r.error);
  return r.data;
}

/** JSON のボディを schema で検証する */
export async function parseBody<S extends z.ZodType>(c: Context, schema: S): Promise<z.infer<S>> {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    throw validationFailed("リクエストのボディが JSON の形になっていません");
  }
  const r = schema.safeParse(body);
  if (!r.success) throw fromZodError(r.error);
  return r.data;
}

// ---- 一覧の区切り ----
// cursor の中身は「何件目から」を base64url にしたもの。クライアントは中身を読まない(openapi.yaml の決まり)

export type Page = { limit: number; offset: number };

export function toPage(q: { limit?: number; cursor?: string }): Page {
  const limit = q.limit ?? 50;
  if (q.cursor === undefined) return { limit, offset: 0 };
  try {
    const parsed = JSON.parse(Buffer.from(q.cursor, "base64url").toString("utf8")) as { o?: unknown };
    if (typeof parsed.o === "number" && Number.isInteger(parsed.o) && parsed.o >= 0) return { limit, offset: parsed.o };
  } catch { /* 下で 400 にする */ }
  throw validationFailed("cursor が正しくありません。前のページの nextCursor をそのまま指定してください");
}

const encodeCursor = (offset: number) => Buffer.from(JSON.stringify({ o: offset }), "utf8").toString("base64url");

/** limit + 1 件取ったリストから、そのページの items と nextCursor を作る */
export function toPageResult<T>(rows: T[], page: Page) {
  const hasNext = rows.length > page.limit;
  return {
    items: hasNext ? rows.slice(0, page.limit) : rows,
    nextCursor: hasNext ? encodeCursor(page.offset + page.limit) : null,
  };
}

/** 全件を持っているリストを区切る(件数が少なく、並べ替えを JS で行う一覧用) */
export function slicePage<T>(all: T[], page: Page) {
  return toPageResult(all.slice(page.offset, page.offset + page.limit + 1), page);
}
