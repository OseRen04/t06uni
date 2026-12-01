// ログイン中の利用者と、その時間割
// 仕様: backend/docs/openapi.yaml の /api/v1/me・/api/v1/me/timetable/...
import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import type pg from "pg";
import { z } from "zod";
import { requireUser } from "../auth.js";
import { config } from "../config.js";
import { isUniqueViolation, pool, withTransaction, type Db } from "../db.js";
import { ApiError, notFound, validationFailed } from "../errors.js";
import { DEMO_TIMETABLE } from "../seed/demoTimetable.js";
import { resolveTermId } from "../terms.js";
import { COLORS } from "../text.js";
import { Color, Day, Floor, Period, TermId, parseBody, parseQuery, parseValue } from "../validation.js";

export const me = new Hono();

const SLOT_CONSTRAINT = "timetable_entries_slot_key";
const DAYS = ["月", "火", "水", "木", "金"];

// ---- 共通 ----

export type Entry = {
  id: string; termId: string; catalogId: string | null; name: string; professor: string;
  day: number; period: number; building: string; floor: number | null; roomNumber: string; color: string;
};

const ENTRY_COLUMNS = `id, term_id AS "termId", catalog_id AS "catalogId", name, professor, day, period,
  building, floor, room_number AS "roomNumber", color`;

const newEntryId = () => `ent_${randomUUID()}`;

async function listEntries(db: Db, userId: string, termId: string): Promise<Entry[]> {
  const { rows } = await db.query<Entry>(
    `SELECT ${ENTRY_COLUMNS} FROM timetable_entries WHERE user_id = $1 AND term_id = $2 ORDER BY day, period`,
    [userId, termId],
  );
  return rows;
}

async function findEntryInSlot(db: Db, userId: string, termId: string, day: number, period: number, exceptId?: string) {
  const { rows } = await db.query<Entry>(
    `SELECT ${ENTRY_COLUMNS} FROM timetable_entries
     WHERE user_id = $1 AND term_id = $2 AND day = $3 AND period = $4 AND ($5::text IS NULL OR id <> $5)`,
    [userId, termId, day, period, exceptId ?? null],
  );
  return rows[0] ?? null;
}

const slotOccupied = (occupant: Entry) =>
  new ApiError(
    "SLOT_OCCUPIED",
    `${DAYS[occupant.day]}曜 ${occupant.period}限には「${occupant.name}」が登録されています`,
    { conflictingEntryId: occupant.id },
  );

type NewEntry = Omit<Entry, "id">;

async function insertEntry(db: Db, userId: string, e: NewEntry): Promise<Entry> {
  const { rows } = await db.query<Entry>(
    `INSERT INTO timetable_entries (id, user_id, term_id, catalog_id, name, professor, day, period, building, floor, room_number, color)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
     RETURNING ${ENTRY_COLUMNS}`,
    [newEntryId(), userId, e.termId, e.catalogId, e.name, e.professor, e.day, e.period, e.building, e.floor, e.roomNumber, e.color],
  );
  return rows[0];
}

/** 同時に同じコマへ登録されて一意制約に当たったときも 409 にする */
async function rethrowSlotConflict(err: unknown, userId: string, termId: string, day: number, period: number, exceptId?: string): Promise<never> {
  if (isUniqueViolation(err, SLOT_CONSTRAINT)) {
    const occupant = await findEntryInSlot(pool, userId, termId, day, period, exceptId);
    if (occupant) throw slotOccupied(occupant);
  }
  throw err;
}

// ---- GET /me ----

me.get("/", async c => {
  const user = await requireUser(c);
  return c.json(user);
});

// ---- GET /me/timetable ----

const TermQuery = z.object({ termId: TermId.optional() });

me.get("/timetable", async c => {
  const user = await requireUser(c);
  const termId = await resolveTermId(parseQuery(c, TermQuery).termId);
  return c.json({ termId, entries: await listEntries(pool, user.id, termId) });
});

// ---- POST /me/timetable/entries ----

const Name = z.string({ message: "講義名を入れてください" }).trim().min(1, "講義名を入れてください").max(100, "講義名は 100 文字までにしてください");
const Professor = z.string({ message: "教員名は文字で指定してください" }).trim().max(100, "教員名は 100 文字までにしてください");
const Building = z.string({ message: "棟を指定してください" }).trim().min(1, "棟を指定してください");
const RoomNumber = z.string({ message: "教室番号を入れてください" }).trim().min(1, "教室番号を入れてください").max(20, "教室番号は 20 文字までにしてください");

const CreateFromCatalog = z.object({
  termId: TermId,
  catalogId: z.string().min(1, "catalogId を指定してください"),
  color: Color.optional(),
  replace: z.boolean().optional(),
}).strict();

const CreateManual = z.object({
  termId: TermId,
  name: Name,
  professor: Professor,
  day: Day,
  period: Period,
  building: Building,
  floor: Floor,
  roomNumber: RoomNumber,
  color: Color.optional(),
  replace: z.boolean().optional(),
}).strict();

me.post("/timetable/entries", async c => {
  const user = await requireUser(c);
  // catalogId があるかどうかで、どちらの形として検証するかを決める(エラーの内容を分かりやすくするため)
  const raw = await parseBody(c, z.unknown());
  const body: z.infer<typeof CreateFromCatalog> | z.infer<typeof CreateManual> =
    typeof raw === "object" && raw !== null && "catalogId" in raw
      ? parseValue(CreateFromCatalog, raw)
      : parseValue(CreateManual, raw);
  const termId = await resolveTermId(body.termId);

  // 授業一覧から登録するときは、講義名・教室などを授業一覧から写す
  let fields: Omit<NewEntry, "termId" | "color">;
  if ("catalogId" in body) {
    const { rows } = await pool.query<{
      term_id: string; name: string; professor: string; day: number; period: number;
      building: string; floor: number | null; room_number: string;
    }>(
      `SELECT c.term_id, c.name, c.professor, c.day, c.period, r.building_id AS building, r.floor, r.room_number
       FROM catalog_courses c JOIN rooms r ON r.id = c.room_id WHERE c.id = $1`,
      [body.catalogId],
    );
    const course = rows[0];
    if (!course) throw notFound(`授業「${body.catalogId}」は授業一覧にありません`);
    if (course.term_id !== termId) {
      throw validationFailed(`授業「${body.catalogId}」は学期「${course.term_id}」の授業です。termId を合わせてください`);
    }
    fields = {
      catalogId: body.catalogId, name: course.name, professor: course.professor, day: course.day, period: course.period,
      building: course.building, floor: course.floor, roomNumber: course.room_number,
    };
  } else {
    fields = {
      catalogId: null, name: body.name, professor: body.professor, day: body.day, period: body.period,
      building: body.building, floor: body.floor, roomNumber: body.roomNumber,
    };
  }

  try {
    const result = await withTransaction(async tx => {
      // 同じ利用者・学期の登録を順番に処理する(色の割り当てとコマの確認がずれないように)
      await tx.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`${user.id}:${termId}`]);
      const occupant = await findEntryInSlot(tx, user.id, termId, fields.day, fields.period);
      if (occupant && !body.replace) throw slotOccupied(occupant);
      if (occupant) await tx.query(`DELETE FROM timetable_entries WHERE id = $1`, [occupant.id]);

      let color = body.color;
      if (!color) {
        const { rows } = await tx.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM timetable_entries WHERE user_id = $1 AND term_id = $2`,
          [user.id, termId],
        );
        color = COLORS[rows[0].n % COLORS.length];
      }
      const entry = await insertEntry(tx, user.id, { ...fields, termId, color });
      return { entry, replaced: occupant };
    });
    return c.json(result, 201);
  } catch (err) {
    return rethrowSlotConflict(err, user.id, termId, fields.day, fields.period);
  }
});

// ---- PATCH /me/timetable/entries/{entryId} ----

const UpdateEntry = z.object({
  name: Name.optional(),
  professor: Professor.optional(),
  day: Day.optional(),
  period: Period.optional(),
  building: Building.optional(),
  floor: Floor.optional(),
  roomNumber: RoomNumber.optional(),
  color: Color.optional(),
}).strict().refine(v => Object.keys(v).length > 0, { message: "変える項目を 1 つ以上指定してください" });

const COLUMN_OF: Record<string, string> = {
  name: "name", professor: "professor", day: "day", period: "period",
  building: "building", floor: "floor", roomNumber: "room_number", color: "color",
};

async function findOwnEntry(db: Db, userId: string, entryId: string) {
  const { rows } = await db.query<Entry>(
    `SELECT ${ENTRY_COLUMNS} FROM timetable_entries WHERE id = $1 AND user_id = $2`,
    [entryId, userId],
  );
  // 他の利用者の講義も「ない」と同じ 404 にする
  if (!rows[0]) throw notFound("指定された講義は時間割にありません");
  return rows[0];
}

me.patch("/timetable/entries/:entryId", async c => {
  const user = await requireUser(c);
  const entryId = c.req.param("entryId");
  const patch = await parseBody(c, UpdateEntry);
  const current = await findOwnEntry(pool, user.id, entryId);
  const day = patch.day ?? current.day;
  const period = patch.period ?? current.period;

  const occupant = await findEntryInSlot(pool, user.id, current.termId, day, period, entryId);
  if (occupant) throw slotOccupied(occupant);

  const sets: string[] = [];
  const params: unknown[] = [];
  for (const [key, value] of Object.entries(patch)) {
    params.push(value);
    sets.push(`${COLUMN_OF[key]} = $${params.length}`);
  }
  params.push(entryId, user.id);
  try {
    const { rows } = await pool.query<Entry>(
      `UPDATE timetable_entries SET ${sets.join(", ")}
       WHERE id = $${params.length - 1} AND user_id = $${params.length}
       RETURNING ${ENTRY_COLUMNS}`,
      params,
    );
    if (!rows[0]) throw notFound("指定された講義は時間割にありません");
    return c.json(rows[0]);
  } catch (err) {
    return rethrowSlotConflict(err, user.id, current.termId, day, period, entryId);
  }
});

// ---- DELETE /me/timetable/entries/{entryId} ----

me.delete("/timetable/entries/:entryId", async c => {
  const user = await requireUser(c);
  const { rowCount } = await pool.query(
    `DELETE FROM timetable_entries WHERE id = $1 AND user_id = $2`,
    [c.req.param("entryId"), user.id],
  );
  if (!rowCount) throw notFound("指定された講義は時間割にありません");
  return c.body(null, 204);
});

// ---- POST /me/timetable/import ----

const LocalCourse = z.object({
  id: z.string(),
  name: Name,
  professor: Professor,
  day: Day,
  period: Period,
  building: Building,
  floor: Floor,
  roomNumber: RoomNumber,
  color: Color,
});

const ImportRequest = z.object({
  termId: TermId,
  entries: z.array(LocalCourse).max(25, "一度に移せる講義は 25 件までです"),
});

me.post("/timetable/import", async c => {
  const user = await requireUser(c);
  const body = await parseBody(c, ImportRequest);
  const termId = await resolveTermId(body.termId);

  const result = await withTransaction(async tx => {
    await tx.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`${user.id}:${termId}`]);
    const used = new Set((await listEntries(tx, user.id, termId)).map(e => `${e.day}-${e.period}`));
    const imported: Entry[] = [];
    const skipped: z.infer<typeof LocalCourse>[] = [];
    // サーバーに同じコマの講義があればサーバーを残す。送られた中で同じコマが重なったら先のものを使う
    for (const local of body.entries) {
      const slot = `${local.day}-${local.period}`;
      if (used.has(slot)) { skipped.push(local); continue; }
      used.add(slot);
      const { id: _localId, ...fields } = local;
      imported.push(await insertEntry(tx, user.id, { ...fields, termId, catalogId: null }));
    }
    return { imported, skipped };
  });
  return c.json(result);
});

// ---- POST /me/timetable/reset(開発環境だけ) ----

me.post("/timetable/reset", async c => {
  if (!config.allowReset) throw notFound("指定された API はありません");
  const user = await requireUser(c);
  const termId = await resolveTermId(parseQuery(c, TermQuery).termId);
  const entries = await withTransaction(async (tx: pg.PoolClient) => {
    await tx.query(`DELETE FROM timetable_entries WHERE user_id = $1 AND term_id = $2`, [user.id, termId]);
    for (const d of DEMO_TIMETABLE) await insertEntry(tx, user.id, { ...d, termId, catalogId: null });
    return listEntries(tx, user.id, termId);
  });
  return c.json({ termId, entries });
});
