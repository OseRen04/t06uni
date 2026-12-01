// 仮のログイン。ログインの方式(#11・#19)が決まるまで、開発環境だけ X-Dev-User-Id ヘッダーで利用者を指定する。
// 本番(APP_ENV=production)ではヘッダーを無視し、/api/v1/me/... はすべて 401 になる
import type { Context } from "hono";
import { config } from "./config.js";
import { pool } from "./db.js";
import { unauthenticated, validationFailed } from "./errors.js";

export const DEV_USER_HEADER = "X-Dev-User-Id";

export type User = { id: string; displayName: string };

const USER_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** ログイン中の利用者。ログインしていなければ null(/places のように任意の API で使う) */
export async function findUser(c: Context): Promise<User | null> {
  if (!config.devAuth) return null;
  const id = c.req.header(DEV_USER_HEADER);
  if (id === undefined || id === "") return null;
  if (!USER_ID_PATTERN.test(id)) {
    throw validationFailed(`${DEV_USER_HEADER} は英数字・_・- の 64 文字以内で指定してください`);
  }
  // 初めて来た利用者はその場で作る
  const { rows } = await pool.query<{ id: string; display_name: string }>(
    `INSERT INTO users (id, display_name) VALUES ($1, $1)
     ON CONFLICT (id) DO UPDATE SET id = EXCLUDED.id
     RETURNING id, display_name`,
    [id],
  );
  return { id: rows[0].id, displayName: rows[0].display_name };
}

/** ログインが必要な API で使う。ログインしていなければ 401 */
export async function requireUser(c: Context): Promise<User> {
  const user = await findUser(c);
  if (!user) throw unauthenticated();
  return user;
}
