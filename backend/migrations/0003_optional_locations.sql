-- 地図がない棟は座標一式を NULL にする。部分的な座標から経路を作らない。
ALTER TABLE buildings
  ALTER COLUMN x DROP NOT NULL,
  ALTER COLUMN y DROP NOT NULL,
  ALTER COLUMN w DROP NOT NULL,
  ALTER COLUMN h DROP NOT NULL,
  ALTER COLUMN label_x DROP NOT NULL,
  ALTER COLUMN label_y DROP NOT NULL,
  ALTER COLUMN pin_x DROP NOT NULL,
  ALTER COLUMN pin_y DROP NOT NULL,
  ALTER COLUMN door_x DROP NOT NULL,
  ALTER COLUMN door_y DROP NOT NULL,
  ALTER COLUMN access_x DROP NOT NULL,
  ALTER COLUMN access_y DROP NOT NULL,
  ADD CONSTRAINT buildings_complete_geometry CHECK (
    num_nonnulls(x, y, w, h, label_x, label_y, pin_x, pin_y,
                 door_x, door_y, access_x, access_y) IN (0, 12)
  );

ALTER TABLE rooms ALTER COLUMN floor DROP NOT NULL;
CREATE UNIQUE INDEX rooms_unknown_floor_key
  ON rooms (building_id, room_number) WHERE floor IS NULL;

-- カタログから登録した時間割にも、教室の階をそのまま保存する。
ALTER TABLE timetable_entries ALTER COLUMN floor DROP NOT NULL;
