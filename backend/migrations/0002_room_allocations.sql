CREATE TABLE room_allocation_imports (
  id            TEXT PRIMARY KEY,
  term_id       TEXT NOT NULL REFERENCES terms(id),
  source_file   TEXT NOT NULL,
  source_as_of  DATE NOT NULL,
  source_sha256 TEXT NOT NULL UNIQUE CHECK (source_sha256 ~ '^[0-9a-f]{64}$'),
  imported_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE room_allocation_buildings (
  import_id            TEXT NOT NULL REFERENCES room_allocation_imports(id) ON DELETE CASCADE,
  sheet_name           TEXT NOT NULL,
  source_building_name TEXT NOT NULL,
  PRIMARY KEY (import_id, sheet_name)
);

CREATE TABLE room_allocation_rooms (
  import_id      TEXT NOT NULL,
  sheet_name     TEXT NOT NULL,
  room_name      TEXT NOT NULL,
  location_label TEXT NOT NULL,
  floor          INTEGER CHECK (floor IS NULL OR floor > 0),
  seating_type   TEXT NOT NULL CHECK (seating_type IN ('fixed', 'movable')),
  capacity       INTEGER NOT NULL CHECK (capacity > 0),
  PRIMARY KEY (import_id, sheet_name, room_name),
  FOREIGN KEY (import_id, sheet_name)
    REFERENCES room_allocation_buildings(import_id, sheet_name) ON DELETE CASCADE
);

CREATE TABLE room_allocation_slots (
  import_id    TEXT NOT NULL,
  sheet_name   TEXT NOT NULL,
  room_name    TEXT NOT NULL,
  day          SMALLINT NOT NULL CHECK (day BETWEEN 0 AND 4),
  period       SMALLINT NOT NULL CHECK (period BETWEEN 1 AND 5),
  source_text  TEXT NOT NULL,
  course_title TEXT,
  instructor   TEXT,
  PRIMARY KEY (import_id, sheet_name, room_name, day, period),
  FOREIGN KEY (import_id, sheet_name, room_name)
    REFERENCES room_allocation_rooms(import_id, sheet_name, room_name) ON DELETE CASCADE
);

CREATE TABLE room_allocation_slot_codes (
  import_id   TEXT NOT NULL,
  sheet_name  TEXT NOT NULL,
  room_name   TEXT NOT NULL,
  day         SMALLINT NOT NULL,
  period      SMALLINT NOT NULL,
  code_order  SMALLINT NOT NULL CHECK (code_order > 0),
  course_code TEXT NOT NULL,
  PRIMARY KEY (import_id, sheet_name, room_name, day, period, code_order),
  FOREIGN KEY (import_id, sheet_name, room_name, day, period)
    REFERENCES room_allocation_slots(import_id, sheet_name, room_name, day, period) ON DELETE CASCADE
);

CREATE INDEX room_allocation_imports_term_date_idx
  ON room_allocation_imports (term_id, source_as_of DESC);
CREATE INDEX room_allocation_slots_schedule_idx
  ON room_allocation_slots (import_id, day, period, sheet_name, room_name);
