// 教室・棟の自由検索
// 仕様: backend/docs/openapi.yaml の /api/v1/places(元の設計書: backend/docs/api設計_places.md)
import { Hono } from "hono";
import { z } from "zod";
import { findUser } from "../auth.js";
import { pool } from "../db.js";
import { notFound, validationFailed } from "../errors.js";
import { currentTermId, termExists } from "../terms.js";
import { compareRoomNumber, formatRoom, normalize, tokenize } from "../text.js";
import { TermId, parseQuery } from "../validation.js";

export const places = new Hono();

const PlacesQuery = z.object({
  q: z.string().max(50, "検索語は 50 文字までにしてください").optional(),
  buildingId: z.string().min(1, "buildingId を指定してください").optional(),
  termId: TermId.optional(),
});

type UsedBy = { entryId: string; name: string; day: number; period: number };

type PlaceBuilding = { kind: "building"; key: string; title: string; buildingId: string };
type PlaceRoom = {
  kind: "room"; key: string; roomId: string | null; title: string;
  buildingId: string; floor: number | null; roomNumber: string; usedBy?: UsedBy[];
};
type Place = PlaceBuilding | PlaceRoom;

/** すべての語が、棟なら棟名、教室なら 教室名・棟名・教室番号・「1F」・「1階」のどれかに部分一致するか */
function matches(p: Place, tokens: string[]) {
  const texts = (p.kind === "building"
    ? [p.buildingId]
    : [p.title, p.buildingId, p.roomNumber, ...(p.floor === null ? [] : [`${p.floor}F`, `${p.floor}階`])]
  ).map(normalize);
  return tokens.every(t => texts.some(x => x.includes(t)));
}

places.get("/", async c => {
  const q = parseQuery(c, PlacesQuery);
  const text = q.q?.trim() ?? "";
  const buildingId = q.buildingId ?? null;
  if (!text && !buildingId) throw validationFailed("教室名か棟の名前を入れてください");
  if (q.termId !== undefined && !(await termExists(q.termId))) throw validationFailed(`学期「${q.termId}」はありません`);

  const tokens = tokenize(text);
  const user = await findUser(c);

  const buildings = await pool.query<{ id: string; sort_order: number }>(
    `SELECT id, sort_order FROM buildings WHERE $1::text IS NULL OR id = $1 ORDER BY sort_order`,
    [buildingId],
  );
  if (buildingId && buildings.rows.length === 0) throw notFound(`棟「${buildingId}」はありません`);
  const order = new Map(buildings.rows.map(b => [b.id, b.sort_order]));

  const rooms = await pool.query<{ id: string; building_id: string; floor: number | null; room_number: string }>(
    `SELECT id, building_id, floor, room_number FROM rooms WHERE $1::text IS NULL OR building_id = $1`,
    [buildingId],
  );

  const list: Place[] = [
    ...buildings.rows.map((b): PlaceBuilding => ({ kind: "building", key: `b-${b.id}`, title: b.id, buildingId: b.id })),
    ...rooms.rows.map((r): PlaceRoom => ({
      kind: "room", key: `r-${r.id}`, roomId: r.id, title: formatRoom(r.room_number),
      buildingId: r.building_id, floor: r.floor, roomNumber: r.room_number,
    })),
  ];

  // ログイン中は、自分の時間割の教室も検索対象にし、教室ごとに使っている講義(usedBy)を付ける
  if (user) {
    const termId = q.termId ?? (await currentTermId());
    const entries = termId === null ? [] : (await pool.query<{
      id: string; name: string; day: number; period: number; building: string; floor: number | null; room_number: string;
    }>(
      `SELECT id, name, day, period, building, floor, room_number FROM timetable_entries
       WHERE user_id = $1 AND term_id = $2 AND ($3::text IS NULL OR building = $3)
       ORDER BY day, period`,
      [user.id, termId, buildingId],
    )).rows;

    const roomKey = (b: string, f: number | null, n: string) => `${b}\u0000${f}\u0000${n}`;
    const byKey = new Map<string, PlaceRoom>();
    for (const p of list) if (p.kind === "room") byKey.set(roomKey(p.buildingId, p.floor, p.roomNumber), p);

    for (const e of entries) {
      const k = roomKey(e.building, e.floor, e.room_number);
      let room = byKey.get(k);
      if (!room) {
        // 教室一覧にない、利用者が自分で入れた教室。棟一覧にない棟は並び順を最後にする
        room = {
          kind: "room", key: `u-${e.building}-${e.floor}-${e.room_number}`, roomId: null, title: formatRoom(e.room_number),
          buildingId: e.building, floor: e.floor, roomNumber: e.room_number,
        };
        byKey.set(k, room);
        list.push(room);
      }
      (room.usedBy ??= []).push({ entryId: e.id, name: e.name, day: e.day, period: e.period });
    }
  }

  const rank = (id: string) => order.get(id) ?? Number.MAX_SAFE_INTEGER;
  const items = list
    .filter(p => matches(p, tokens))
    .sort((a, b) =>
      rank(a.buildingId) - rank(b.buildingId) ||
      a.buildingId.localeCompare(b.buildingId, "ja") ||
      (a.kind === "building" ? 0 : 1) - (b.kind === "building" ? 0 : 1) ||
      (a.kind === "room" && b.kind === "room"
        ? (a.floor ?? Infinity) - (b.floor ?? Infinity) || compareRoomNumber(a.roomNumber, b.roomNumber)
        : 0),
    );

  c.header("Cache-Control", user ? "private, no-store" : "public, max-age=300");
  return c.json({ query: { q: text || null, buildingId, tokens }, total: items.length, items });
});
