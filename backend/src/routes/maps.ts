import { Hono } from "hono";
import { z } from "zod";
import { pool } from "../db.js";
import { ApiError, validationFailed } from "../errors.js";
import { compareRoomNumber, formatRoom, normalize, tokenize } from "../text.js";
import { parseQuery } from "../validation.js";

export const maps = new Hono();

/** 島根大学 松江キャンパスの中心座標と正門の座標(OpenStreetMap 実測値) */
const CAMPUS_CENTER = { lat: 35.4863, lng: 133.0683 };
const CAMPUS_MAIN_GATE = { name: "島根大学 正門", lat: 35.484735, lng: 133.068187 };
const CAMPUS_BBOX = { south: 35.482, north: 35.492, west: 133.062, east: 133.075 };

type GeoPoint = { lat: number; lng: number; source: "osm" | "geoapify" | "nominatim" };

/**
 * 島根大学 松江キャンパス各棟の実測座標(OpenStreetMap 建物ポリゴン中心 / 公式キャンパスマップ準拠)。
 * キーは NFKC 正規化・小文字化した棟名。
 */
const KNOWN_BUILDINGS: Record<string, { lat: number; lng: number; osmName: string }> = {
  [normalize("大学ホール")]:             { lat: 35.486935, lng: 133.067107, osmName: "大学ホール" },
  [normalize("教育学部棟")]:             { lat: 35.486000, lng: 133.067004, osmName: "教育学部棟" },
  [normalize("教養講義室棟1号館")]:      { lat: 35.487005, lng: 133.067367, osmName: "教養棟一号館" },
  [normalize("教養講義室棟2号館")]:      { lat: 35.486907, lng: 133.066716, osmName: "教養棟２号館" },
  [normalize("材料エネルギー学部棟")]:   { lat: 35.485560, lng: 133.069100, osmName: "材料エネルギー学部棟(NEXTA隣)" },
  [normalize("法文学部棟")]:             { lat: 35.486779, lng: 133.068351, osmName: "島根大学法文学部棟" },
  [normalize("生物資源科学部棟1号館")]:  { lat: 35.486654, lng: 133.069105, osmName: "生物資源科学部１号館" },
  [normalize("生物資源科学部棟2号館")]:  { lat: 35.486110, lng: 133.069812, osmName: "生物資源科学部２号館" },
  [normalize("生物資源科学部棟3号館")]:  { lat: 35.486010, lng: 133.069417, osmName: "生物資源科学部３号館" },
  [normalize("総合情報処理センター")]:   { lat: 35.485520, lng: 133.070051, osmName: "総合情報処理センター" },
  [normalize("総合理工学部1号館")]:      { lat: 35.485219, lng: 133.068723, osmName: "総合理工学部１号館" },
  [normalize("総合理工学部2号館")]:      { lat: 35.485876, lng: 133.068313, osmName: "島根大学総合理工学部２号館" },
  [normalize("総合理工学部3号館")]:      { lat: 35.485229, lng: 133.069405, osmName: "総合理工学部３号館" },
  [normalize("附属図書館")]:             { lat: 35.487477, lng: 133.068272, osmName: "島根大学附属図書館" },
  [normalize("図書館")]:                 { lat: 35.487477, lng: 133.068272, osmName: "島根大学附属図書館" },
  [normalize("大学会館")]:               { lat: 35.487877, lng: 133.067778, osmName: "島根大学大学会館" },
  [normalize("学生センター")]:           { lat: 35.486257, lng: 133.067454, osmName: "学生センター" },
  [normalize("学生支援センター")]:       { lat: 35.485789, lng: 133.067639, osmName: "学生支援センター" },
  [normalize("本部棟")]:                 { lat: 35.484844, lng: 133.067120, osmName: "島根大学本部棟" },
  [normalize("第1体育館")]:              { lat: 35.488716, lng: 133.069253, osmName: "島根大学 第1体育館" },
  [normalize("第2体育館")]:              { lat: 35.488088, lng: 133.068195, osmName: "島根大学 第2体育館" },
  [normalize("体育館")]:                 { lat: 35.488716, lng: 133.069253, osmName: "島根大学 第1体育館" },
};

const geocodeCache = new Map<string, GeoPoint | null>();

function inCampusArea(lat: number, lng: number) {
  return lat >= CAMPUS_BBOX.south && lat <= CAMPUS_BBOX.north && lng >= CAMPUS_BBOX.west && lng <= CAMPUS_BBOX.east;
}

function lookupKnownBuilding(buildingId: string): GeoPoint | null {
  const norm = normalize(buildingId).replace(/\s+/g, "");
  const direct = KNOWN_BUILDINGS[norm];
  if (direct) return { lat: direct.lat, lng: direct.lng, source: "osm" };
  for (const [k, v] of Object.entries(KNOWN_BUILDINGS)) {
    if (norm.includes(k) || k.includes(norm)) {
      return { lat: v.lat, lng: v.lng, source: "osm" };
    }
  }
  return null;
}

async function resolveBuildingGeo(buildingId: string): Promise<GeoPoint | null> {
  const known = lookupKnownBuilding(buildingId);
  if (known) return known;

  const cacheKey = normalize(buildingId);
  if (geocodeCache.has(cacheKey)) return geocodeCache.get(cacheKey)!;

  // Geoapify Geocoding API (キー設定時)
  const key = process.env.GEOAPIFY_API_KEY?.trim();
  if (key) {
    try {
      const url = new URL("https://api.geoapify.com/v1/geocode/search");
      url.searchParams.set("text", `島根大学 ${buildingId}`);
      url.searchParams.set("filter", `rect:${CAMPUS_BBOX.west},${CAMPUS_BBOX.south},${CAMPUS_BBOX.east},${CAMPUS_BBOX.north}`);
      url.searchParams.set("lang", "ja");
      url.searchParams.set("limit", "1");
      url.searchParams.set("apiKey", key);
      const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
      if (res.ok) {
        const data = await res.json() as { features?: { properties?: { lat?: number; lon?: number } }[] };
        const p = data.features?.[0]?.properties;
        if (typeof p?.lat === "number" && typeof p?.lon === "number" && inCampusArea(p.lat, p.lon)) {
          const hit: GeoPoint = { lat: p.lat, lng: p.lon, source: "geoapify" };
          geocodeCache.set(cacheKey, hit);
          return hit;
        }
      }
    } catch {
      // フォールバックへ進む
    }
  }

  // OpenStreetMap Nominatim (松江キャンパス範囲内)
  try {
    const url = new URL("https://nominatim.openstreetmap.org/search");
    url.searchParams.set("q", `島根大学 ${buildingId}`);
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("limit", "1");
    url.searchParams.set("bounded", "1");
    url.searchParams.set("viewbox", `${CAMPUS_BBOX.west},${CAMPUS_BBOX.north},${CAMPUS_BBOX.east},${CAMPUS_BBOX.south}`);
    const res = await fetch(url, {
      headers: { "User-Agent": "campus-navi/1.0 (Shimane University student project)" },
      signal: AbortSignal.timeout(4000),
    });
    if (res.ok) {
      const data = await res.json() as { lat?: string; lon?: string }[];
      const lat = Number(data[0]?.lat);
      const lng = Number(data[0]?.lon);
      if (Number.isFinite(lat) && Number.isFinite(lng) && inCampusArea(lat, lng)) {
        const hit: GeoPoint = { lat, lng, source: "nominatim" };
        geocodeCache.set(cacheKey, hit);
        return hit;
      }
    }
  } catch {
    // 取得失敗時は null
  }

  geocodeCache.set(cacheKey, null);
  return null;
}

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number) {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

maps.get("/config", c => {
  c.header("Cache-Control", "no-store");
  return c.json({
    enabled: Boolean(process.env.GEOAPIFY_API_KEY?.trim()),
    defaultCenter: CAMPUS_CENTER,
    defaultOrigin: CAMPUS_MAIN_GATE,
  });
});

const MapSearchQuery = z.object({
  q: z.string().max(100, "検索語は 100 文字までにしてください").optional(),
  buildingId: z.string().max(100).optional(),
  roomNumber: z.string().max(100).optional(),
});

type MapPlaceItem = {
  kind: "building" | "room";
  key: string;
  title: string;
  buildingId: string;
  roomId: string | null;
  floor: number | null;
  roomNumber: string | null;
  location: GeoPoint | null;
};

/**
 * DB の棟・教室を検索し、地図上の実測座標を付けて返す。
 * マップ画面を開いたときの自動検索や、マップ上の検索欄から利用する。
 */
maps.get("/search", async c => {
  const q = parseQuery(c, MapSearchQuery);
  const text = q.q?.trim() ?? "";
  const reqBuilding = q.buildingId?.trim() ?? "";
  const reqRoom = q.roomNumber?.trim() ?? "";

  const [buildingsRes, roomsRes] = await Promise.all([
    pool.query<{ id: string; sort_order: number }>(`SELECT id, sort_order FROM buildings ORDER BY sort_order, id`),
    pool.query<{ id: string; building_id: string; floor: number | null; room_number: string }>(
      `SELECT id, building_id, floor, room_number FROM rooms`,
    ),
  ]);

  const order = new Map(buildingsRes.rows.map(b => [b.id, b.sort_order]));
  const normReqBuilding = reqBuilding ? normalize(reqBuilding) : "";
  const normReqRoom = reqRoom ? normalize(reqRoom) : "";

  // buildingId が指定されたときは DB の実レコード(全角・半角の揺れを含む)と照合する
  const matchedBuildingRow = normReqBuilding
    ? buildingsRes.rows.find(b => normalize(b.id) === normReqBuilding)
      ?? buildingsRes.rows.find(b => normalize(b.id).includes(normReqBuilding) || normReqBuilding.includes(normalize(b.id)))
    : undefined;

  // buildingId / roomNumber が指定されている場合はその教室を最優先で特定する
  let matched: (MapPlaceItem & { roomsInBuilding: { id: string; floor: number | null; roomNumber: string; title: string }[] }) | null = null;
  if (reqBuilding || reqRoom) {
    const resolvedBuildingId = matchedBuildingRow?.id ?? reqBuilding;
    const buildingRooms = roomsRes.rows
      .filter(r => normalize(r.building_id) === normalize(resolvedBuildingId))
      .sort((a, b) => (a.floor ?? Infinity) - (b.floor ?? Infinity) || compareRoomNumber(a.room_number, b.room_number));

    const matchedRoomRow = normReqRoom
      ? buildingRooms.find(r => normalize(r.room_number) === normReqRoom || normalize(formatRoom(r.room_number)) === normReqRoom)
        ?? buildingRooms.find(r => normalize(r.room_number).includes(normReqRoom) || normReqRoom.includes(normalize(r.room_number)))
      : undefined;

    const location = resolvedBuildingId ? await resolveBuildingGeo(resolvedBuildingId) : null;
    matched = {
      kind: matchedRoomRow || reqRoom ? "room" : "building",
      key: matchedRoomRow ? `r-${matchedRoomRow.id}` : reqRoom ? `u-${resolvedBuildingId}-${reqRoom}` : `b-${resolvedBuildingId}`,
      title: matchedRoomRow
        ? formatRoom(matchedRoomRow.room_number)
        : reqRoom
          ? formatRoom(reqRoom)
          : resolvedBuildingId,
      buildingId: resolvedBuildingId,
      roomId: matchedRoomRow?.id ?? null,
      floor: matchedRoomRow?.floor ?? null,
      roomNumber: matchedRoomRow?.room_number ?? (reqRoom || null),
      location,
      roomsInBuilding: buildingRooms.map(r => ({
        id: r.id,
        floor: r.floor,
        roomNumber: r.room_number,
        title: formatRoom(r.room_number),
      })),
    };
  }

  // 自由語検索または候補一覧(q が空のときは全棟・全教室を返す)
  const tokens = tokenize(text);
  const geoByBuilding = new Map<string, GeoPoint | null>();
  for (const b of buildingsRes.rows) {
    // 一覧は高速に既知座標を付与し、外部ジオコーディングは直接指定された棟のみに限定する
    geoByBuilding.set(b.id, lookupKnownBuilding(b.id));
  }
  if (matched && matched.location && !geoByBuilding.get(matched.buildingId)) {
    geoByBuilding.set(matched.buildingId, matched.location);
  }

  const allItems: MapPlaceItem[] = [
    ...buildingsRes.rows.map((b): MapPlaceItem => ({
      kind: "building",
      key: `b-${b.id}`,
      title: b.id,
      buildingId: b.id,
      roomId: null,
      floor: null,
      roomNumber: null,
      location: geoByBuilding.get(b.id) ?? null,
    })),
    ...roomsRes.rows.map((r): MapPlaceItem => ({
      kind: "room",
      key: `r-${r.id}`,
      title: formatRoom(r.room_number),
      buildingId: r.building_id,
      roomId: r.id,
      floor: r.floor,
      roomNumber: r.room_number,
      location: geoByBuilding.get(r.building_id) ?? null,
    })),
  ];

  const filtered = tokens.length === 0
    ? allItems
    : allItems.filter(p => {
        const texts = (p.kind === "building"
          ? [p.buildingId]
          : [p.title, p.buildingId, p.roomNumber ?? "", ...(p.floor === null ? [] : [`${p.floor}F`, `${p.floor}階`])]
        ).map(normalize);
        return tokens.every(t => texts.some(x => x.includes(t)));
      });

  filtered.sort((a, b) =>
    (order.get(a.buildingId) ?? Number.MAX_SAFE_INTEGER) - (order.get(b.buildingId) ?? Number.MAX_SAFE_INTEGER) ||
    a.buildingId.localeCompare(b.buildingId, "ja") ||
    (a.kind === "building" ? 0 : 1) - (b.kind === "building" ? 0 : 1) ||
    (a.floor ?? Infinity) - (b.floor ?? Infinity) ||
    compareRoomNumber(a.roomNumber ?? "", b.roomNumber ?? ""),
  );

  // q のみ指定された場合でも先頭の一致項目を matched にセットする
  if (!matched && tokens.length > 0 && filtered.length > 0) {
    const top = filtered[0];
    const location = top.location ?? (await resolveBuildingGeo(top.buildingId));
    const buildingRooms = roomsRes.rows
      .filter(r => r.building_id === top.buildingId)
      .sort((a, b) => (a.floor ?? Infinity) - (b.floor ?? Infinity) || compareRoomNumber(a.room_number, b.room_number));
    matched = {
      ...top,
      location,
      roomsInBuilding: buildingRooms.map(r => ({
        id: r.id,
        floor: r.floor,
        roomNumber: r.room_number,
        title: formatRoom(r.room_number),
      })),
    };
  }

  return c.json({
    query: { q: text || null, buildingId: reqBuilding || null, roomNumber: reqRoom || null, tokens },
    origin: CAMPUS_MAIN_GATE,
    matched,
    total: filtered.length,
    items: filtered.slice(0, 100),
  });
});

const Coord = z.coerce.number().finite();
const RouteQuery = z.object({
  fromLat: Coord.min(-90).max(90),
  fromLng: Coord.min(-180).max(180),
  toLat: Coord.min(-90).max(90),
  toLng: Coord.min(-180).max(180),
});

/** 2 点間の徒歩経路を返す(Geoapify Routing → OSRM foot → 直線フォールバック) */
maps.get("/route", async c => {
  const { fromLat, fromLng, toLat, toLng } = parseQuery(c, RouteQuery);
  const key = process.env.GEOAPIFY_API_KEY?.trim();

  if (key) {
    try {
      const url = new URL("https://api.geoapify.com/v1/routing");
      url.searchParams.set("waypoints", `${fromLat},${fromLng}|${toLat},${toLng}`);
      url.searchParams.set("mode", "walk");
      url.searchParams.set("apiKey", key);
      const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (res.ok) {
        const data = await res.json() as {
          features?: {
            properties?: { distance?: number; time?: number };
            geometry?: { type?: string; coordinates?: number[][] | number[][][] };
          }[];
        };
        const f = data.features?.[0];
        const coords = f?.geometry?.type === "MultiLineString"
          ? (f.geometry.coordinates as number[][][]).flat()
          : (f?.geometry?.coordinates as number[][] | undefined);
        if (coords && coords.length >= 2) {
          const distanceMeters = Math.round(f?.properties?.distance ?? haversineMeters(fromLat, fromLng, toLat, toLng));
          const durationMinutes = Math.max(1, Math.ceil((f?.properties?.time ?? (distanceMeters / 80) * 60) / 60));
          return c.json({
            points: coords.map(([lng, lat]) => [lat, lng]),
            distanceMeters,
            durationMinutes,
            source: "geoapify",
          });
        }
      }
    } catch {
      // フォールバックへ進む
    }
  }

  try {
    const url = `https://routing.openstreetmap.de/routed-foot/route/v1/foot/${fromLng},${fromLat};${toLng},${toLat}?overview=full&geometries=geojson`;
    const res = await fetch(url, {
      headers: { "User-Agent": "campus-navi/1.0" },
      signal: AbortSignal.timeout(4000),
    });
    if (res.ok) {
      const data = await res.json() as {
        routes?: { distance?: number; duration?: number; geometry?: { coordinates?: number[][] } }[];
      };
      const r = data.routes?.[0];
      const coords = r?.geometry?.coordinates;
      if (coords && coords.length >= 2) {
        const distanceMeters = Math.round(r.distance ?? haversineMeters(fromLat, fromLng, toLat, toLng));
        const durationMinutes = Math.max(1, Math.ceil((r.duration ?? (distanceMeters / 80) * 60) / 60));
        return c.json({
          points: coords.map(([lng, lat]) => [lat, lng]),
          distanceMeters,
          durationMinutes,
          source: "osrm",
        });
      }
    }
  } catch {
    // 直線フォールバックへ
  }

  // 外部ルーティングが使えないときはキャンパス内徒歩換算(直線距離 × 1.25、徒歩 80m/分)
  const straight = haversineMeters(fromLat, fromLng, toLat, toLng);
  const distanceMeters = Math.round(straight * 1.25);
  const durationMinutes = Math.max(1, Math.ceil(distanceMeters / 80));
  return c.json({
    points: [[fromLat, fromLng], [toLat, toLng]],
    distanceMeters,
    durationMinutes,
    source: "direct",
  });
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
