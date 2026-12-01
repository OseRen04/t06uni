// 環境変数の読み込み。値の説明は backend/.env.example を参照

export type AppEnv = "development" | "test" | "production";

const hostedOnVercel = process.env.VERCEL === "1" && process.env.VERCEL_ENV !== "development";
const appEnv = (hostedOnVercel
  ? "production"
  : process.env.APP_ENV ?? (process.env.NODE_ENV === "production" ? "production" : "development")) as AppEnv;
if (!["development", "test", "production"].includes(appEnv)) {
  throw new Error(`APP_ENV は development / test / production のどれかにしてください(今の値: ${appEnv})`);
}

export const config = {
  appEnv,
  port: Number(process.env.PORT ?? 8787),
  databaseUrl: process.env.DATABASE_URL ?? "postgres://campus_navi:campus_navi@localhost:5432/campus_navi",
  /** 開発用の仮ログイン(X-Dev-User-Id ヘッダー)を受け付けるか。本番では必ず false */
  devAuth: appEnv !== "production",
  /** 時間割リセット(デモ用 10 件に戻す)を許すか */
  allowReset: appEnv !== "production",
};
