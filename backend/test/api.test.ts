// API のテスト。backend/docs/openapi.yaml の仕様どおりに返るかを、テスト用 DB に対して確かめる
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { app } from "../src/app.js";
import { pool } from "../src/db.js";
import { todayJst } from "../src/text.js";

afterAll(() => pool.end());

/** テストごとに別の利用者にする(ほかのテストの時間割が混ざらないように) */
const newUser = () => `u_${randomUUID().slice(0, 8)}`;

async function call(method: string, path: string, opts: { user?: string; body?: unknown; rawBody?: string } = {}) {
  const headers: Record<string, string> = {};
  if (opts.user) headers["X-Dev-User-Id"] = opts.user;
  if (opts.body !== undefined || opts.rawBody !== undefined) headers["Content-Type"] = "application/json";
  const res = await app.request(path, {
    method,
    headers,
    body: opts.rawBody ?? (opts.body === undefined ? undefined : JSON.stringify(opts.body)),
  });
  const text = await res.text();
  return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : null };
}

const expectError = (r: { status: number; body: any }, status: number, code: string) => {
  expect(r.status).toBe(status);
  expect(r.body.error.code).toBe(code);
  expect(typeof r.body.error.message).toBe("string");
  expect(r.body.error.details).toBeTypeOf("object");
};

const ENTRY_KEYS = ["building", "catalogId", "color", "day", "floor", "id", "name", "period", "professor", "roomNumber", "termId"];

describe("GET /healthz", () => {
  it("ok を返す", async () => {
    expect(await call("GET", "/healthz")).toMatchObject({ status: 200, body: { status: "ok" } });
  });
});

describe("共通", () => {
  it("ない API は 404 NOT_FOUND", async () => {
    expectError(await call("GET", "/api/v1/nothing"), 404, "NOT_FOUND");
  });
  it("limit が範囲外なら 400", async () => {
    expectError(await call("GET", "/api/v1/buildings?limit=201"), 400, "VALIDATION_FAILED");
    expectError(await call("GET", "/api/v1/buildings?limit=0"), 400, "VALIDATION_FAILED");
    expectError(await call("GET", "/api/v1/buildings?limit="), 400, "VALIDATION_FAILED");
  });
  it("壊れた cursor は 400", async () => {
    expectError(await call("GET", "/api/v1/buildings?cursor=xyz"), 400, "VALIDATION_FAILED");
  });
  it("入力エラーは details.fieldErrors に項目ごとのメッセージが入る", async () => {
    const r = await call("GET", "/api/v1/catalog?termId=2026-1&period=6");
    expectError(r, 400, "VALIDATION_FAILED");
    expect(r.body.error.message).toBe("時限は 1〜5 で指定してください");
    expect(r.body.error.details.fieldErrors).toEqual([{ field: "period", message: "時限は 1〜5 で指定してください" }]);
  });
});

describe("GET /api/v1/terms", () => {
  it("学期 2 件を開始日順に返し、今日の学期を current に入れる", async () => {
    const r = await call("GET", "/api/v1/terms");
    expect(r.status).toBe(200);
    expect(r.body.items).toEqual([
      { id: "2026-1", name: "前期", startDate: "2026-04-01", endDate: "2026-09-30" },
      { id: "2026-2", name: "後期", startDate: "2026-10-01", endDate: "2027-03-31" },
    ]);
    const today = todayJst();
    const expected = r.body.items.find((t: any) => t.startDate <= today && today <= t.endDate)?.id ?? null;
    expect(r.body.current).toBe(expected);
    expect(r.body.nextCursor).toBeNull();
  });
  it("limit=1 なら nextCursor で次のページを取れる", async () => {
    const p1 = await call("GET", "/api/v1/terms?limit=1");
    expect(p1.body.items.map((t: any) => t.id)).toEqual(["2026-1"]);
    expect(p1.body.nextCursor).toEqual(expect.any(String));
    const p2 = await call("GET", `/api/v1/terms?limit=1&cursor=${p1.body.nextCursor}`);
    expect(p2.body.items.map((t: any) => t.id)).toEqual(["2026-2"]);
    expect(p2.body.nextCursor).toBeNull();
  });
});

describe("GET /api/v1/buildings", () => {
  it("棟 8 件を order 順に、地図の表示情報つきで返す", async () => {
    const r = await call("GET", "/api/v1/buildings");
    expect(r.status).toBe(200);
    expect(r.body.items.map((b: any) => b.id)).toEqual(["学部棟", "図書館", "研究棟A", "研究棟B", "体育館", "食堂", "学生会館", "講義棟"]);
    expect(r.body.items[0]).toEqual({
      id: "学部棟", order: 0, x: 120, y: 150, w: 52, h: 128, labelX: 146, labelY: 214, pinX: 146, pinY: 134,
      door: { x: 120, y: 214 }, access: { x: 117, y: 214 }, hasClassrooms: true,
    });
    expect(r.body.items.find((b: any) => b.id === "食堂").hasClassrooms).toBe(false);
  });
});

describe("GET /api/v1/rooms", () => {
  it("棟の教室を 階 → 教室番号の自然順 で返す", async () => {
    const r = await call("GET", `/api/v1/rooms?buildingId=${encodeURIComponent("学部棟")}&limit=200`);
    expect(r.status).toBe(200);
    const rooms = r.body.items;
    expect(rooms.length).toBeGreaterThan(0);
    expect(rooms.every((x: any) => x.buildingId === "学部棟")).toBe(true);
    const sorted = [...rooms].sort((a: any, b: any) => a.floor - b.floor || a.roomNumber.localeCompare(b.roomNumber, "ja", { numeric: true }));
    expect(rooms).toEqual(sorted);
    expect(Object.keys(rooms[0]).sort()).toEqual(["buildingId", "floor", "id", "roomNumber"]);
  });
  it("全棟の教室の合計は 79 件", async () => {
    let total = 0;
    for (const b of (await call("GET", "/api/v1/buildings")).body.items) {
      total += (await call("GET", `/api/v1/rooms?buildingId=${encodeURIComponent(b.id)}&limit=200`)).body.items.length;
    }
    expect(total).toBe(79);
  });
  it("教室のない棟は items: []", async () => {
    const r = await call("GET", `/api/v1/rooms?buildingId=${encodeURIComponent("食堂")}`);
    expect(r.body).toEqual({ items: [], nextCursor: null });
  });
  it("buildingId がなければ 400、ない棟は 404", async () => {
    expectError(await call("GET", "/api/v1/rooms"), 400, "VALIDATION_FAILED");
    expectError(await call("GET", `/api/v1/rooms?buildingId=${encodeURIComponent("第9棟")}`), 404, "NOT_FOUND");
  });
});

describe("GET /api/v1/rooms/{roomId}/guide", () => {
  it("学部棟 104 の案内は 3 段階", async () => {
    const rooms = (await call("GET", `/api/v1/rooms?buildingId=${encodeURIComponent("学部棟")}&limit=200`)).body.items;
    const room104 = rooms.find((x: any) => x.floor === 1 && x.roomNumber === "104");
    const r = await call("GET", `/api/v1/rooms/${room104.id}/guide`);
    expect(r.status).toBe(200);
    expect(r.body.roomId).toBe(room104.id);
    expect(r.body.steps.map((s: any) => s.order)).toEqual([1, 2, 3]);
    expect(Object.keys(r.body.steps[0]).sort()).toEqual(["description", "order", "photoUrl", "position", "title"]);
  });
  it("案内のない教室は 404", async () => {
    expectError(await call("GET", "/api/v1/rooms/room_9999/guide"), 404, "NOT_FOUND");
  });
});

describe("GET /api/v1/catalog", () => {
  it("「経済」を含む授業を 曜日 → 時限 → ID 順に返す", async () => {
    const r = await call("GET", `/api/v1/catalog?termId=2026-1&q=${encodeURIComponent("経済")}&limit=200`);
    expect(r.status).toBe(200);
    expect(r.body.items.length).toBeGreaterThan(0);
    expect(r.body.items.every((c: any) => c.name.includes("経済") && c.termId === "2026-1")).toBe(true);
    const sorted = [...r.body.items].sort((a: any, b: any) => a.day - b.day || a.period - b.period || a.id.localeCompare(b.id));
    expect(r.body.items).toEqual(sorted);
    expect(Object.keys(r.body.items[0]).sort()).toEqual(["building", "day", "floor", "id", "name", "period", "professor", "roomNumber", "termId"]);
  });
  it("教員名・曜日・時限はすべて AND", async () => {
    const r = await call("GET", `/api/v1/catalog?termId=2026-1&professor=${encodeURIComponent("田中")}&day=2&period=1`);
    expect(r.body.items.length).toBeGreaterThan(0);
    expect(r.body.items.every((c: any) => c.professor.includes("田中") && c.day === 2 && c.period === 1)).toBe(true);
    expect(r.body.items.some((c: any) => c.name === "ミクロ経済学")).toBe(true);
  });
  it("全角スペースで区切った語もすべて含むものだけ", async () => {
    const r = await call("GET", `/api/v1/catalog?termId=2026-1&q=${encodeURIComponent("経済　ミクロ")}`);
    expect(r.body.items.map((c: any) => c.name)).toEqual(expect.arrayContaining(["ミクロ経済学"]));
    expect(r.body.items.every((c: any) => c.name.includes("経済") && c.name.includes("ミクロ"))).toBe(true);
  });
  it("% は文字として扱う(全件にならない)", async () => {
    expect((await call("GET", "/api/v1/catalog?termId=2026-1&q=%25")).body.items).toEqual([]);
  });
  it("1 学期 94 件をページ送りで重なりなく取れる", async () => {
    const ids: string[] = [];
    let cursor: string | null = null;
    do {
      const r: any = await call("GET", `/api/v1/catalog?termId=2026-1&limit=40${cursor ? `&cursor=${cursor}` : ""}`);
      ids.push(...r.body.items.map((c: any) => c.id));
      cursor = r.body.nextCursor;
    } while (cursor);
    expect(ids.length).toBe(94);
    expect(new Set(ids).size).toBe(94);
  });
  it("termId がなければ 400、ない学期は 404", async () => {
    expectError(await call("GET", "/api/v1/catalog"), 400, "VALIDATION_FAILED");
    expectError(await call("GET", "/api/v1/catalog?termId=2030-1"), 404, "NOT_FOUND");
    expectError(await call("GET", "/api/v1/catalog?termId=2026-1&day=5"), 400, "VALIDATION_FAILED");
  });
});

describe("GET /api/v1/places(テスト表は api設計_places.md 7 章)", () => {
  const places = (query: string, user?: string) => call("GET", `/api/v1/places?${query}`, { user });

  it("No.1 研究棟A:1 件目が棟、続いて研究棟A の教室だけが 階 → 教室番号順", async () => {
    const r = await places(`q=${encodeURIComponent("研究棟A")}`);
    expect(r.status).toBe(200);
    expect(r.body.items[0]).toEqual({ kind: "building", key: "b-研究棟A", title: "研究棟A", buildingId: "研究棟A" });
    const rooms = r.body.items.slice(1);
    expect(rooms.length).toBeGreaterThan(0);
    expect(rooms.every((p: any) => p.kind === "room" && p.buildingId === "研究棟A")).toBe(true);
    expect(r.body.total).toBe(r.body.items.length);
    expect(r.body.query).toEqual({ q: "研究棟A", buildingId: null, tokens: ["研究棟a"] });
  });
  it("No.2・3 104 と全角の １０４ は同じ結果で、棟は含まない", async () => {
    const half = await places("q=104");
    const full = await places(`q=${encodeURIComponent("１０４")}`);
    expect(half.body.items.length).toBeGreaterThan(0);
    expect(half.body.items.every((p: any) => p.kind === "room" && p.roomNumber.includes("104"))).toBe(true);
    expect(full.body.items).toEqual(half.body.items);
  });
  it("No.4 学部棟 1F:学部棟の 1 階の教室だけ", async () => {
    const r = await places(`q=${encodeURIComponent("学部棟 1F")}`);
    expect(r.body.items.length).toBeGreaterThan(0);
    expect(r.body.items.every((p: any) => p.kind === "room" && p.buildingId === "学部棟" && p.floor === 1)).toBe(true);
  });
  it("No.5・6 buildingId で棟を選び、q で教室を探す", async () => {
    const all = await places(`buildingId=${encodeURIComponent("学部棟")}`);
    expect(all.body.items[0].kind).toBe("building");
    expect(all.body.items.slice(1).every((p: any) => p.buildingId === "学部棟")).toBe(true);
    const one = await places(`buildingId=${encodeURIComponent("学部棟")}&q=104`);
    expect(one.body.items.map((p: any) => `${p.buildingId}-${p.roomNumber}`)).toEqual(["学部棟-104"]);
  });
  it("No.7〜10 該当なしは空、パラメータなし・51 文字は 400、ない棟は 404", async () => {
    expect((await places("q=zzz")).body).toMatchObject({ total: 0, items: [] });
    expectError(await places(""), 400, "VALIDATION_FAILED");
    expectError(await places(`q=${"a".repeat(51)}`), 400, "VALIDATION_FAILED");
    expectError(await places(`buildingId=${encodeURIComponent("第9棟")}`), 404, "NOT_FOUND");
  });
  it("No.11 ログインしていなければ usedBy はなく、public キャッシュ", async () => {
    const r = await places("q=103");
    expect(r.body.items.some((p: any) => "usedBy" in p)).toBe(false);
    expect(r.headers.get("Cache-Control")).toBe("public, max-age=300");
  });
  it("No.12・13 ログイン中は usedBy が付き、自分で入れた教室も出る", async () => {
    const user = newUser();
    await call("POST", "/api/v1/me/timetable/reset?termId=2026-1", { user });
    await call("POST", "/api/v1/me/timetable/entries", {
      user, body: { termId: "2026-1", name: "ゼミ", professor: "", day: 0, period: 5, building: "研究棟A", floor: 3, roomNumber: "3XX" },
    });
    const r = await places(`q=${encodeURIComponent("研究棟A")}&termId=2026-1`, user);
    expect(r.headers.get("Cache-Control")).toBe("private, no-store");
    const r103 = r.body.items.find((p: any) => p.roomNumber === "103");
    expect(r103.usedBy).toEqual([expect.objectContaining({ name: "データ分析", day: 4, period: 2 })]);
    const custom = r.body.items.find((p: any) => p.roomNumber === "3XX");
    expect(custom).toMatchObject({ roomId: null, key: "u-研究棟A-3-3XX", title: "3XX号室" });
  });
});

describe("ログイン(仮:X-Dev-User-Id)", () => {
  it("ヘッダーがなければ /me は 401", async () => {
    expectError(await call("GET", "/api/v1/me"), 401, "UNAUTHENTICATED");
    expectError(await call("GET", "/api/v1/me/timetable"), 401, "UNAUTHENTICATED");
  });
  it("ヘッダーの利用者を返す", async () => {
    const user = newUser();
    expect((await call("GET", "/api/v1/me", { user })).body).toEqual({ id: user, displayName: user });
  });
  it("使えない文字の ID は 400", async () => {
    expectError(await call("GET", "/api/v1/me", { user: "a b" }), 400, "VALIDATION_FAILED");
  });
});

describe("時間割", () => {
  const T = "2026-1";

  it("最初は空。termId を省くと今日の学期", async () => {
    const user = newUser();
    const r = await call("GET", `/api/v1/me/timetable?termId=${T}`, { user });
    expect(r.body).toEqual({ termId: T, entries: [] });
    const today = await call("GET", "/api/v1/me/timetable", { user });
    expect(today.body.termId).toBe((await call("GET", "/api/v1/terms")).body.current);
  });

  it("授業一覧から登録すると、講義名・教室を写し、色を 10 色から順に振る", async () => {
    const user = newUser();
    const course = (await call("GET", `/api/v1/catalog?termId=${T}&q=${encodeURIComponent("ミクロ経済学")}`)).body.items[0];
    const r = await call("POST", "/api/v1/me/timetable/entries", { user, body: { termId: T, catalogId: course.id } });
    expect(r.status).toBe(201);
    expect(r.body.replaced).toBeNull();
    expect(Object.keys(r.body.entry).sort()).toEqual(ENTRY_KEYS);
    expect(r.body.entry).toMatchObject({
      termId: T, catalogId: course.id, name: course.name, professor: course.professor, day: course.day, period: course.period,
      building: course.building, floor: course.floor, roomNumber: course.roomNumber, color: "#F9A8D4",
    });
    const second = await call("POST", "/api/v1/me/timetable/entries", {
      user, body: { termId: T, name: "ゼミ", professor: "", day: 4, period: 5, building: "研究棟A", floor: 3, roomNumber: "310" },
    });
    expect(second.body.entry.color).toBe("#93C5FD");
    expect((await call("GET", `/api/v1/me/timetable?termId=${T}`, { user })).body.entries).toHaveLength(2);
  });

  it("同じコマは 409 SLOT_OCCUPIED、replace: true なら置き換える", async () => {
    const user = newUser();
    const body = { termId: T, name: "A", professor: "", day: 1, period: 2, building: "学部棟", floor: 1, roomNumber: "101" };
    const first = (await call("POST", "/api/v1/me/timetable/entries", { user, body })).body.entry;
    const conflict = await call("POST", "/api/v1/me/timetable/entries", { user, body: { ...body, name: "B" } });
    expectError(conflict, 409, "SLOT_OCCUPIED");
    expect(conflict.body.error.details).toEqual({ conflictingEntryId: first.id });
    expect(conflict.body.error.message).toBe("火曜 2限には「A」が登録されています");

    const replaced = await call("POST", "/api/v1/me/timetable/entries", { user, body: { ...body, name: "B", replace: true } });
    expect(replaced.status).toBe(201);
    expect(replaced.body.replaced.id).toBe(first.id);
    const entries = (await call("GET", `/api/v1/me/timetable?termId=${T}`, { user })).body.entries;
    expect(entries.map((e: any) => e.name)).toEqual(["B"]);
  });

  it("ほかの利用者の時間割とは混ざらない", async () => {
    const a = newUser(), b = newUser();
    const body = { termId: T, name: "A", professor: "", day: 0, period: 1, building: "学部棟", floor: 1, roomNumber: "101" };
    const entry = (await call("POST", "/api/v1/me/timetable/entries", { user: a, body })).body.entry;
    expect((await call("POST", "/api/v1/me/timetable/entries", { user: b, body })).status).toBe(201);
    expectError(await call("PATCH", `/api/v1/me/timetable/entries/${entry.id}`, { user: b, body: { name: "X" } }), 404, "NOT_FOUND");
    expectError(await call("DELETE", `/api/v1/me/timetable/entries/${entry.id}`, { user: b }), 404, "NOT_FOUND");
  });

  it("登録の入力エラーとない授業", async () => {
    const user = newUser();
    expectError(await call("POST", "/api/v1/me/timetable/entries", { user, body: { termId: T, catalogId: "cat_9999" } }), 404, "NOT_FOUND");
    expectError(await call("POST", "/api/v1/me/timetable/entries", { user, body: { termId: "2030-1", catalogId: "cat_0001" } }), 400, "VALIDATION_FAILED");
    expectError(await call("POST", "/api/v1/me/timetable/entries", { user, body: { termId: "2026-2", catalogId: "cat_0001" } }), 400, "VALIDATION_FAILED");
    expectError(await call("POST", "/api/v1/me/timetable/entries", {
      user, body: { termId: T, name: "", professor: "", day: 0, period: 1, building: "学部棟", floor: 1, roomNumber: "101" },
    }), 400, "VALIDATION_FAILED");
    expectError(await call("POST", "/api/v1/me/timetable/entries", { user, body: { termId: T, catalogId: "cat_0001", extra: 1 } }), 400, "VALIDATION_FAILED");
    expectError(await call("POST", "/api/v1/me/timetable/entries", { user, rawBody: "{broken" }), 400, "VALIDATION_FAILED");
  });

  it("変更:項目だけ変え、別の講義のコマに動かすと 409", async () => {
    const user = newUser();
    const mk = (day: number, name: string) => call("POST", "/api/v1/me/timetable/entries", {
      user, body: { termId: T, name, professor: "", day, period: 1, building: "学部棟", floor: 1, roomNumber: "101" },
    });
    const a = (await mk(0, "A")).body.entry;
    const b = (await mk(1, "B")).body.entry;
    const r = await call("PATCH", `/api/v1/me/timetable/entries/${a.id}`, { user, body: { roomNumber: "105", period: 3 } });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ ...a, roomNumber: "105", period: 3 });
    const conflict = await call("PATCH", `/api/v1/me/timetable/entries/${a.id}`, { user, body: { day: 1, period: 1 } });
    expectError(conflict, 409, "SLOT_OCCUPIED");
    expect(conflict.body.error.details.conflictingEntryId).toBe(b.id);
    expectError(await call("PATCH", `/api/v1/me/timetable/entries/${a.id}`, { user, body: {} }), 400, "VALIDATION_FAILED");
    expectError(await call("PATCH", `/api/v1/me/timetable/entries/${a.id}`, { user, body: { termId: "2026-2" } }), 400, "VALIDATION_FAILED");
  });

  it("削除は 204、2 回目は 404", async () => {
    const user = newUser();
    const e = (await call("POST", "/api/v1/me/timetable/entries", {
      user, body: { termId: T, name: "A", professor: "", day: 0, period: 1, building: "学部棟", floor: 1, roomNumber: "101" },
    })).body.entry;
    const r = await call("DELETE", `/api/v1/me/timetable/entries/${e.id}`, { user });
    expect(r.status).toBe(204);
    expect(r.body).toBeNull();
    expectError(await call("DELETE", `/api/v1/me/timetable/entries/${e.id}`, { user }), 404, "NOT_FOUND");
  });

  it("移行:サーバーにあるコマと、送った中で重なったコマは skipped", async () => {
    const user = newUser();
    await call("POST", "/api/v1/me/timetable/entries", {
      user, body: { termId: T, name: "サーバー", professor: "", day: 0, period: 1, building: "学部棟", floor: 1, roomNumber: "101" },
    });
    const local = (id: string, day: number, period: number) =>
      ({ id, name: `L${id}`, professor: "", day, period, building: "学部棟", floor: 1, roomNumber: "104", color: "#6EE7B7" });
    const r = await call("POST", "/api/v1/me/timetable/import", {
      user, body: { termId: T, entries: [local("c1", 0, 1), local("c2", 2, 3), local("c3", 2, 3)] },
    });
    expect(r.status).toBe(200);
    expect(r.body.imported.map((e: any) => e.name)).toEqual(["Lc2"]);
    expect(r.body.imported[0]).toMatchObject({ catalogId: null, color: "#6EE7B7", termId: T });
    expect(r.body.skipped.map((e: any) => e.id)).toEqual(["c1", "c3"]);
  });

  it("リセット:デモ用の 10 件に戻す", async () => {
    const user = newUser();
    const r = await call("POST", `/api/v1/me/timetable/reset?termId=${T}`, { user });
    expect(r.status).toBe(200);
    expect(r.body.termId).toBe(T);
    expect(r.body.entries).toHaveLength(10);
    expect(r.body.entries[0]).toMatchObject({ name: "マーケティング・マネジメント", day: 0, period: 1 });
    const again = await call("POST", `/api/v1/me/timetable/reset?termId=${T}`, { user });
    expect(again.body.entries).toHaveLength(10);
  });
});

it("地図や階が未登録でも教室を検索し、授業を時間割に登録できる", async () => {
  const building = "地図未登録テスト棟";
  const user = newUser();
  await pool.query("INSERT INTO buildings (id, sort_order, has_classrooms) VALUES ($1, 99, true)", [building]);
  try {
    await pool.query("INSERT INTO rooms (id, building_id, room_number) VALUES ('room_test_unknown', $1, 'ホール')", [building]);
    await pool.query(`INSERT INTO catalog_courses (id, term_id, name, professor, day, period, room_id)
      VALUES ('cat_test_unknown', '2026-2', 'テスト科目', '教員', 0, 1, 'room_test_unknown')`);
    const buildings = await call("GET", "/api/v1/buildings");
    expect(buildings.body.items.find((b: { id: string }) => b.id === building))
      .toMatchObject({ x: null, door: null, access: null });
    const catalog = await call("GET", "/api/v1/catalog?termId=2026-2&q=テスト科目");
    expect(catalog.body.items).toMatchObject([{ building, floor: null, roomNumber: "ホール" }]);
    const result = await call("POST", "/api/v1/me/timetable/entries", {
      user, body: { termId: "2026-2", catalogId: "cat_test_unknown" },
    });
    expect(result.status).toBe(201);
    expect(result.body.entry).toMatchObject({ catalogId: "cat_test_unknown", building, floor: null });
    const places = await call("GET", "/api/v1/places?termId=2026-2&buildingId=" + encodeURIComponent(building), { user });
    expect(places.body.items[1]).toMatchObject({ floor: null, usedBy: [{ entryId: result.body.entry.id }] });
  } finally {
    await pool.query("DELETE FROM users WHERE id = $1", [user]);
    await pool.query("DELETE FROM catalog_courses WHERE id = 'cat_test_unknown'");
    await pool.query("DELETE FROM rooms WHERE id = 'room_test_unknown'");
    await pool.query("DELETE FROM buildings WHERE id = $1", [building]);
  }
});
