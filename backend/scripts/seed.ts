// 初期データを入れる(npm run db:seed)。何回流しても件数は増えない(同じ ID の行は上書きする)
// 元データ: フロントの campus.ts(棟)・catalog.ts(授業一覧)と、src/seed/demoTimetable.ts(デモ用の時間割の教室)
import { fileURLToPath } from "node:url";
import type pg from "pg";
import { CAMPUS_BUILDINGS } from "../../frontend/src/app/data/campus.js";
import { CATALOG } from "../../frontend/src/app/data/catalog.js";
import { pool, withTransaction } from "../src/db.js";
import { DEMO_TIMETABLE } from "../src/seed/demoTimetable.js";

export const TERMS = [
  { id: "2026-1", name: "前期", startDate: "2026-04-01", endDate: "2026-09-30" },
  { id: "2026-2", name: "後期", startDate: "2026-10-01", endDate: "2027-03-31" },
];

const pad = (n: number) => String(n).padStart(4, "0");
const roomKey = (b: string, f: number | null, n: string) => `${b}\u0000${f}\u0000${n}`;

/** 学部棟 1F 104 講義室の案内(docs/システム構成.md の 3 段階) */
const GUIDE_104 = [
  { order: 1, title: "学部棟の正面玄関", description: "学部棟の西側にある正面玄関から入ります。", photoUrl: "/assets/genkan.png", position: { x: 0, y: 214 } },
  { order: 2, title: "エレベーター前", description: "玄関を入って右に進むと、エレベーターがあります。", photoUrl: "/assets/genkan02.png", position: { x: 26, y: 214 } },
  { order: 3, title: "104講義室入口", description: "エレベーターの向かい側が 104 講義室の入口です。", photoUrl: "/assets/kougisitu.jpg", position: { x: 40, y: 230 } },
];

export async function seed(log = console.log) {
  await withTransaction(async (tx: pg.PoolClient) => {
    for (const t of TERMS) {
      await tx.query(
        `INSERT INTO terms (id, name, start_date, end_date) VALUES ($1, $2, $3, $4)
         ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, start_date = EXCLUDED.start_date, end_date = EXCLUDED.end_date`,
        [t.id, t.name, t.startDate, t.endDate],
      );
    }

    // 棟。ピンの位置は棟の上辺の中央から 16 上(以前の campus.ts の pinX・pinY と同じ求め方)
    for (const [i, b] of CAMPUS_BUILDINGS.entries()) {
      await tx.query(
        `INSERT INTO buildings (id, sort_order, x, y, w, h, label_x, label_y, pin_x, pin_y, door_x, door_y, access_x, access_y, has_classrooms)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
         ON CONFLICT (id) DO UPDATE SET sort_order = EXCLUDED.sort_order, x = EXCLUDED.x, y = EXCLUDED.y, w = EXCLUDED.w, h = EXCLUDED.h,
           label_x = EXCLUDED.label_x, label_y = EXCLUDED.label_y, pin_x = EXCLUDED.pin_x, pin_y = EXCLUDED.pin_y,
           door_x = EXCLUDED.door_x, door_y = EXCLUDED.door_y, access_x = EXCLUDED.access_x, access_y = EXCLUDED.access_y,
           has_classrooms = EXCLUDED.has_classrooms`,
        [b.id, i, b.x, b.y, b.w, b.h, b.labelX, b.labelY, b.x + b.w / 2, b.y - 16,
         b.door.x, b.door.y, b.access.x, b.access.y, b.hasClassrooms],
      );
    }

    // 教室。授業一覧とデモ用の時間割に出てくる教室を、出てきた順に room_0001 から振る
    const existing = await tx.query<{ id: string; building_id: string; floor: number | null; room_number: string }>(
      `SELECT id, building_id, floor, room_number FROM rooms`,
    );
    const roomIds = new Map(existing.rows.map(r => [roomKey(r.building_id, r.floor, r.room_number), r.id]));
    let next = Math.max(0, ...existing.rows.map(r => Number(r.id.replace(/^room_/, "")) || 0)) + 1;
    for (const c of [...CATALOG, ...DEMO_TIMETABLE]) {
      const k = roomKey(c.building, c.floor, c.roomNumber);
      if (roomIds.has(k)) continue;
      const id = `room_${pad(next++)}`;
      await tx.query(
        `INSERT INTO rooms (id, building_id, floor, room_number) VALUES ($1, $2, $3, $4)`,
        [id, c.building, c.floor, c.roomNumber],
      );
      roomIds.set(k, id);
    }

    // 授業一覧。前期・後期とも同じ授業を入れる(実際のシラバスは CSV 取込 #26 で入れ替える)
    let n = 1;
    for (const t of TERMS) {
      for (const c of CATALOG) {
        await tx.query(
          `INSERT INTO catalog_courses (id, term_id, name, professor, day, period, room_id) VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (id) DO UPDATE SET term_id = EXCLUDED.term_id, name = EXCLUDED.name, professor = EXCLUDED.professor,
             day = EXCLUDED.day, period = EXCLUDED.period, room_id = EXCLUDED.room_id`,
          [`cat_${pad(n++)}`, t.id, c.name, c.professor, c.day, c.period, roomIds.get(roomKey(c.building, c.floor, c.roomNumber))],
        );
      }
    }

    const room104 = roomIds.get(roomKey("学部棟", 1, "104"));
    if (room104) {
      await tx.query(
        `INSERT INTO floor_guides (room_id, steps) VALUES ($1, $2)
         ON CONFLICT (room_id) DO UPDATE SET steps = EXCLUDED.steps`,
        [room104, JSON.stringify(GUIDE_104)],
      );
    }
  });

  const counts = await pool.query<{ t: string; n: number }>(
    `SELECT 'terms' AS t, count(*)::int AS n FROM terms UNION ALL
     SELECT 'buildings', count(*)::int FROM buildings UNION ALL
     SELECT 'rooms', count(*)::int FROM rooms UNION ALL
     SELECT 'catalog_courses', count(*)::int FROM catalog_courses UNION ALL
     SELECT 'floor_guides', count(*)::int FROM floor_guides`,
  );
  log(`[seed] 完了: ${counts.rows.map(r => `${r.t} ${r.n} 件`).join("、")}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  seed()
    .catch(err => { console.error("[seed] 失敗しました", err); process.exitCode = 1; })
    .finally(() => pool.end());
}
