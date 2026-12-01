// 学期・棟・教室・フロア案内(全員共通のデータ)
// 仕様: backend/docs/openapi.yaml の /api/v1/terms・/buildings・/rooms・/rooms/{roomId}/guide
import { Hono } from "hono";
import { z } from "zod";
import { pool } from "../db.js";
import { notFound } from "../errors.js";
import { currentTermId, listTerms } from "../terms.js";
import { compareRoomNumber } from "../text.js";
import { PageQuery, parseQuery, slicePage, toPage, toPageResult } from "../validation.js";

export const master = new Hono();

master.get("/terms", async c => {
  const page = toPage(parseQuery(c, PageQuery));
  const [all, current] = await Promise.all([listTerms(), currentTermId()]);
  return c.json({ ...slicePage(all, page), current });
});

type BuildingRow = {
  id: string; order: number; x: number | null; y: number | null; w: number | null; h: number | null;
  labelX: number | null; labelY: number | null; pinX: number | null; pinY: number | null;
  doorX: number | null; doorY: number | null; accessX: number | null; accessY: number | null; hasClassrooms: boolean;
};

master.get("/buildings", async c => {
  const page = toPage(parseQuery(c, PageQuery));
  const { rows } = await pool.query<BuildingRow>(
    `SELECT id, sort_order AS "order", x, y, w, h, label_x AS "labelX", label_y AS "labelY",
            pin_x AS "pinX", pin_y AS "pinY", door_x AS "doorX", door_y AS "doorY",
            access_x AS "accessX", access_y AS "accessY", has_classrooms AS "hasClassrooms"
     FROM buildings ORDER BY sort_order, id LIMIT $1 OFFSET $2`,
    [page.limit + 1, page.offset],
  );
  const items = rows.map(({ doorX, doorY, accessX, accessY, ...b }) => ({
    ...b,
    door: doorX === null ? null : { x: doorX, y: doorY },
    access: accessX === null ? null : { x: accessX, y: accessY },
  }));
  return c.json(toPageResult(items, page));
});

const RoomsQuery = PageQuery.extend({
  buildingId: z.string({ message: "buildingId を指定してください" }).min(1, "buildingId を指定してください"),
});

master.get("/rooms", async c => {
  const q = parseQuery(c, RoomsQuery);
  const page = toPage(q);
  const building = await pool.query(`SELECT 1 FROM buildings WHERE id = $1`, [q.buildingId]);
  if (building.rowCount === 0) throw notFound(`棟「${q.buildingId}」はありません`);

  // 教室番号の自然順(101 → 102 → 110)は SQL で書きにくいので、棟の教室を全部読んで並べる(1 棟あたり数十件)
  const { rows } = await pool.query<{ id: string; buildingId: string; floor: number | null; roomNumber: string }>(
    `SELECT id, building_id AS "buildingId", floor, room_number AS "roomNumber" FROM rooms WHERE building_id = $1`,
    [q.buildingId],
  );
  rows.sort((a, b) => (a.floor ?? Infinity) - (b.floor ?? Infinity) || compareRoomNumber(a.roomNumber, b.roomNumber) || a.id.localeCompare(b.id));
  return c.json(slicePage(rows, page));
});

master.get("/rooms/:roomId/guide", async c => {
  const roomId = c.req.param("roomId");
  const { rows } = await pool.query<{ steps: unknown[] }>(`SELECT steps FROM floor_guides WHERE room_id = $1`, [roomId]);
  if (rows.length === 0) throw notFound("この教室の建物内案内はまだありません");
  return c.json({ roomId, steps: rows[0].steps });
});
