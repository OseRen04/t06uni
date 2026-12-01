-- テーブルの作成(PostgreSQL 16)。項目は backend/docs/openapi.yaml の schemas に合わせる

CREATE TABLE terms (
  id         TEXT PRIMARY KEY CHECK (id ~ '^\d{4}-[12]$'),   -- 例: 2026-1(前期)、2026-2(後期)
  name       TEXT NOT NULL,                                  -- 例: 前期
  start_date DATE NOT NULL,
  end_date   DATE NOT NULL,
  CHECK (start_date <= end_date)
);

-- 棟。地図の表示情報はフロントの CampusBuilding と同じ(座標は地図 SVG の viewBox 0 0 390 560)
CREATE TABLE buildings (
  id             TEXT PRIMARY KEY,                 -- 例: 学部棟
  sort_order     INTEGER NOT NULL,                 -- API では order
  x              DOUBLE PRECISION NOT NULL,
  y              DOUBLE PRECISION NOT NULL,
  w              DOUBLE PRECISION NOT NULL,
  h              DOUBLE PRECISION NOT NULL,
  label_x        DOUBLE PRECISION NOT NULL,
  label_y        DOUBLE PRECISION NOT NULL,
  pin_x          DOUBLE PRECISION NOT NULL,
  pin_y          DOUBLE PRECISION NOT NULL,
  door_x         DOUBLE PRECISION NOT NULL,
  door_y         DOUBLE PRECISION NOT NULL,
  access_x       DOUBLE PRECISION NOT NULL,
  access_y       DOUBLE PRECISION NOT NULL,
  has_classrooms BOOLEAN NOT NULL
);

CREATE TABLE rooms (
  id          TEXT PRIMARY KEY,                    -- 例: room_0001
  building_id TEXT NOT NULL REFERENCES buildings(id),
  floor       INTEGER NOT NULL,
  room_number TEXT NOT NULL,                       -- 例: 104、L101、アリーナ
  floor_plan  JSONB,                               -- フロア図上の位置 {x,y,w,h}。未入力は NULL
  CONSTRAINT rooms_building_floor_room_key UNIQUE (building_id, floor, room_number)
);

CREATE TABLE catalog_courses (
  id        TEXT PRIMARY KEY,                      -- 例: cat_0001
  term_id   TEXT NOT NULL REFERENCES terms(id),
  name      TEXT NOT NULL,
  professor TEXT NOT NULL,
  day       SMALLINT NOT NULL CHECK (day BETWEEN 0 AND 4),       -- 0=月 … 4=金
  period    SMALLINT NOT NULL CHECK (period BETWEEN 1 AND 5),
  room_id   TEXT NOT NULL REFERENCES rooms(id)
);
CREATE INDEX catalog_courses_term_slot_idx ON catalog_courses (term_id, day, period, id);

CREATE TABLE users (
  id           TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE timetable_entries (
  id          TEXT PRIMARY KEY,                    -- 例: ent_...
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  term_id     TEXT NOT NULL REFERENCES terms(id),
  catalog_id  TEXT REFERENCES catalog_courses(id) ON DELETE SET NULL,   -- 授業一覧から登録したときだけ入る
  name        TEXT NOT NULL,
  professor   TEXT NOT NULL,
  day         SMALLINT NOT NULL CHECK (day BETWEEN 0 AND 4),
  period      SMALLINT NOT NULL CHECK (period BETWEEN 1 AND 5),
  building    TEXT NOT NULL,
  floor       INTEGER NOT NULL,
  room_number TEXT NOT NULL,
  color       TEXT NOT NULL CHECK (color ~ '^#[0-9A-Fa-f]{6}$'),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- 同じ学期・曜日・時限には 1 件だけ(重複は 409 SLOT_OCCUPIED)
  CONSTRAINT timetable_entries_slot_key UNIQUE (user_id, term_id, day, period)
);

CREATE TABLE floor_guides (
  room_id TEXT PRIMARY KEY REFERENCES rooms(id),
  steps   JSONB NOT NULL                           -- GuideStep の配列
);
