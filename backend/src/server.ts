// Node.js で API サーバーを起動する(npm run dev:api)
import { serve } from "@hono/node-server";
import { app } from "./app.js";
import { config } from "./config.js";

serve({ fetch: app.fetch, port: config.port }, info => {
  console.log(`[api] http://localhost:${info.port} で起動しました(APP_ENV=${config.appEnv})`);
  if (config.devAuth) console.log("[api] 開発用の仮ログイン(X-Dev-User-Id ヘッダー)が有効です");
});
