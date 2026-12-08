// API のルートをまとめる。仕様は backend/docs/openapi.yaml
import { Hono } from "hono";
import { ApiError, sendError } from "./errors.js";
import { catalog } from "./routes/catalog.js";
import { maps } from "./routes/maps.js";
import { master } from "./routes/master.js";
import { me } from "./routes/me.js";
import { places } from "./routes/places.js";

export const app = new Hono();

app.get("/healthz", c => c.json({ status: "ok" }));

const v1 = new Hono();
v1.route("/", master);           // /terms・/buildings・/rooms・/rooms/{roomId}/guide
v1.route("/catalog", catalog);
v1.route("/places", places);
v1.route("/me", me);
v1.route("/map", maps);
app.route("/api/v1", v1);

app.notFound(c => sendError(c, new ApiError("NOT_FOUND", "指定された API はありません")));

app.onError((err, c) => {
  if (err instanceof ApiError) return sendError(c, err);
  // 例外の内容・SQL はレスポンスに含めず、ログにだけ残す
  console.error("[api]", c.req.method, c.req.path, err);
  return sendError(c, new ApiError("INTERNAL", "サーバーでエラーが起きました。時間をおいてもう一度試してください"));
});
