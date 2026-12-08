import { Hono } from "hono";
import { ApiError, validationFailed } from "../errors.js";

export const maps = new Hono();

maps.get("/config", c => {
  c.header("Cache-Control", "no-store");
  return c.json({ enabled: Boolean(process.env.GEOAPIFY_API_KEY?.trim()) });
});

maps.get("/tiles/:z/:x/:tile", async c => {
  const { z, x, tile } = c.req.param();
  const match = /^(0|[1-9]\d{0,6})(@2x)?\.png$/.exec(tile);
  if (!/^(?:[0-9]|1[0-9]|20)$/.test(z) || !/^(?:0|[1-9]\d{0,6})$/.test(x) || !match ||
      Number(x) >= 2 ** Number(z) || Number(match[1]) >= 2 ** Number(z)) {
    throw validationFailed("地図タイルの座標が範囲外です");
  }

  const key = process.env.GEOAPIFY_API_KEY?.trim();
  const unavailable = new ApiError("MAP_UNAVAILABLE", "周辺地図を読み込めませんでした");
  if (!key) throw unavailable;

  const url = new URL(`https://maps.geoapify.com/v1/tile/osm-carto/${z}/${x}/${tile}`);
  url.searchParams.set("apiKey", key);
  try {
    const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(15000) });
    if (response.ok && response.headers.get("content-type")?.split(";")[0].trim() === "image/png") {
      return new Response(response.body, { headers: {
        "Content-Type": "image/png",
        "Cache-Control": response.headers.get("cache-control") ?? "no-cache",
      } });
    }
    await response.body?.cancel();
  } catch {
    // 上流エラーには認証付き URL が含まれることがあるため、共通のエラーを返す。
  }
  throw unavailable;
});
