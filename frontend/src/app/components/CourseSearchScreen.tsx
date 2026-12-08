import { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { AlertCircle, Check, Plus, RefreshCw, Search, User } from "lucide-react";
import type { ApiCatalogCourse, ApiTerm, Course, NewCourse, Semester } from "../types";
import { ApiClientError, searchCatalogApi } from "../api/client";
import { DAYS, PERIODS, formatDay, formatLocation, formatPeriod, formatPeriodTime, formatSlot } from "../lib/schedule";
import { tokenize } from "../lib/search";
import { Highlight } from "./Highlight";
import { ScreenshotCourseSearch } from "./ScreenshotCourseSearch";
import { Chip, ChipGroup, ScreenHeader, TextField } from "./common";

type SearchCriteria = {
  name: string;
  professor: string;
  day: number | null;
  period: number | null;
};

type Props = {
  termId: string | null;
  semester: Semester;
  availableTerms: ApiTerm[];
  onSwitchSemester: (semester: Semester) => void;
  existingCourses: Course[];
  initialDay?: number;
  initialPeriod?: number;
  saving?: boolean;
  onRegister: (data: NewCourse) => void | Promise<void>;
  onBack: () => void;
};

type SlotGroup = { day: number; period: number; courses: ApiCatalogCourse[]; occupant?: Course };

// 授業登録検索の画面:DB の授業一覧を授業名・曜日・何コマ・教員名で検索し、結果からそのまま登録する
export function CourseSearchScreen({
  termId,
  semester,
  availableTerms,
  onSwitchSemester,
  existingCourses,
  initialDay,
  initialPeriod,
  saving,
  onRegister,
  onBack,
}: Props) {
  const [name, setName] = useState("");
  const [day, setDay] = useState<number | null>(initialDay ?? null);
  const [period, setPeriod] = useState<number | null>(initialPeriod ?? null);
  const [professor, setProfessor] = useState("");
  const [freeOnly, setFreeOnly] = useState(true);

  const [submitted, setSubmitted] = useState<SearchCriteria | null>(
    initialDay !== undefined || initialPeriod !== undefined
      ? { name: "", professor: "", day: initialDay ?? null, period: initialPeriod ?? null }
      : null,
  );
  const [items, setItems] = useState<ApiCatalogCourse[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const runSearch = useCallback(async (criteria: SearchCriteria, cursor?: string | null) => {
    if (!termId) return;
    if (!cursor) {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setLoading(true);
      setError(null);
      try {
        const res = await searchCatalogApi(
          {
            termId,
            q: criteria.name,
            professor: criteria.professor,
            day: criteria.day,
            period: criteria.period,
            limit: 200,
          },
          controller.signal,
        );
        if (controller.signal.aborted) return;
        setItems(res.items);
        setNextCursor(res.nextCursor);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(err instanceof ApiClientError ? err.message : "授業の検索に失敗しました");
        setItems([]);
        setNextCursor(null);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    } else {
      if (loadingMore) return;
      setLoadingMore(true);
      setError(null);
      try {
        const res = await searchCatalogApi({
          termId,
          q: criteria.name,
          professor: criteria.professor,
          day: criteria.day,
          period: criteria.period,
          limit: 200,
          cursor,
        });
        setItems(prev => {
          const seen = new Set(prev.map(x => x.id));
          return [...prev, ...res.items.filter(x => !seen.has(x.id))];
        });
        setNextCursor(res.nextCursor);
      } catch (err) {
        setError(err instanceof ApiClientError ? err.message : "追加の読み込みに失敗しました");
      } finally {
        setLoadingMore(false);
      }
    }
  }, [termId, loadingMore]);

  useEffect(() => {
    if (submitted && termId) {
      void runSearch(submitted);
    } else if (!termId) {
      setItems([]);
      setNextCursor(null);
    }
    return () => abortRef.current?.abort();
  }, [submitted, termId]); // eslint-disable-line react-hooks/exhaustive-deps

  const occupant = (d: number, p: number) => existingCourses.find(c => c.day === d && c.period === p);
  const hasCondition = name.trim() !== "" || professor.trim() !== "" || day !== null || period !== null;

  const search = () => setSubmitted({ name, professor, day, period });
  const clearAll = () => {
    abortRef.current?.abort();
    setName("");
    setDay(null);
    setPeriod(null);
    setProfessor("");
    setSubmitted(null);
    setItems([]);
    setNextCursor(null);
    setError(null);
  };

  const groups = groupCourses(items, occupant);
  const visible = freeOnly ? groups.filter(g => !g.occupant) : groups;
  const hiddenCount = groups.length - visible.length;
  const total = visible.reduce((n, g) => n + g.courses.length, 0);
  const nameTokens = tokenize(submitted?.name ?? "");
  const professorTokens = tokenize(submitted?.professor ?? "");
  const fallbackTerm = availableTerms[0];

  return (
    <motion.div
      className="flex flex-col h-full bg-white"
      initial={{ x: "100%" }} animate={{ x: 0 }} exit={{ x: "100%" }}
      transition={{ type: "spring", damping: 28, stiffness: 260 }}
    >
      <ScreenHeader
        title="授業を検索/登録する"
        subtitle={`2026年度 ${semester}`}
        onBack={onBack}
        backLabel="時間割に戻る"
        divider={false}
      />

      <div className="flex-1 overflow-y-auto">
        {!termId ? (
          <div className="m-5 p-4 rounded-2xl space-y-3" style={{ backgroundColor: "#F8F9FA", border: "1px solid #DADCE0" }}>
            <p style={{ fontSize: 14, color: "#3C4043", lineHeight: 1.6 }}>
              {semester}の授業データは DB に登録されていません。
            </p>
            {fallbackTerm && (fallbackTerm.name === "前期" || fallbackTerm.name === "後期") && (
              <button
                type="button"
                onClick={() => onSwitchSemester(fallbackTerm.name as Semester)}
                className="px-4 py-2.5 rounded-xl font-bold text-sm"
                style={{ backgroundColor: "#1967D2", color: "white" }}
              >
                {fallbackTerm.name}に切り替えて検索する
              </button>
            )}
          </div>
        ) : (
          <>
            <ScreenshotCourseSearch key={termId} termId={termId} onSearch={courseName => {
              setName(courseName);
              setProfessor("");
              setSubmitted({ name: courseName, professor: "", day, period });
            }} />
            <form
              role="search"
              aria-label="授業の検索条件"
              className="px-5 pt-1 pb-4 space-y-3"
              style={{ borderBottom: "1px solid #DADCE0" }}
              onSubmit={e => { e.preventDefault(); search(); }}
            >
              <div className="flex gap-2">
                <TextField label="授業名" value={name} onChange={setName} placeholder="例:英語、経済" icon={<Search size={15} color="#5F6368" />} />
                <TextField label="教員名" value={professor} onChange={setProfessor} placeholder="例:伊藤" icon={<User size={15} color="#5F6368" />} />
              </div>

              <ChipGroup label="曜日" inline>
                <Chip label="すべて" selected={day === null} onClick={() => setDay(null)} ariaLabel="曜日はすべて" />
                {DAYS.map((d, i) => (
                  <Chip key={i} label={d} selected={day === i} onClick={() => setDay(i)} grow ariaLabel={formatDay(i)} />
                ))}
              </ChipGroup>

              <ChipGroup label="コマ" inline>
                <Chip label="すべて" selected={period === null} onClick={() => setPeriod(null)} ariaLabel="コマはすべて" />
                {PERIODS.map(({ period: p }) => (
                  <Chip key={p} label={formatPeriod(p)} selected={period === p} onClick={() => setPeriod(p)} grow />
                ))}
              </ChipGroup>

              <div className="flex items-center gap-2 pt-1">
                {(hasCondition || submitted) && (
                  <button
                    type="button"
                    onClick={clearAll}
                    className="flex-shrink-0 px-3 rounded-xl"
                    style={{ minHeight: 44, fontSize: 14, fontWeight: 700, color: "#1967D2", border: "1px solid #80868B" }}
                  >
                    条件をクリア
                  </button>
                )}
                <button
                  type="submit"
                  disabled={loading}
                  className="flex-1 flex items-center justify-center gap-1.5 rounded-xl disabled:opacity-60"
                  style={{ minHeight: 44, backgroundColor: "#1967D2" }}
                >
                  <Search size={16} color="white" aria-hidden="true" />
                  <span style={{ fontSize: 15, fontWeight: 700, color: "white" }}>{loading ? "検索中..." : "検索"}</span>
                </button>
              </div>
            </form>

            <div role="status" aria-live="polite">
              {submitted && !loading && !error && (
                <div className="flex items-center gap-3 px-5 py-2" style={{ backgroundColor: "#F8F9FA", borderBottom: "1px solid #DADCE0" }}>
                  <p className="flex-1" style={{ fontSize: 13, fontWeight: 700, color: "#3C4043" }}>
                    検索結果 {total}件{nextCursor ? "+" : ""}
                    {hiddenCount > 0 && (
                      <span style={{ fontWeight: 400, color: "#5F6368" }}>(登録済みの{hiddenCount}コマは非表示)</span>
                    )}
                  </p>
                  <label className="flex items-center gap-2 cursor-pointer" style={{ fontSize: 13, color: "#3C4043", minHeight: 32 }}>
                    <input type="checkbox" checked={freeOnly} onChange={e => setFreeOnly(e.target.checked)} style={{ width: 18, height: 18, accentColor: "#1967D2" }} />
                    空きコマのみ
                  </label>
                </div>
              )}
            </div>

            <div className="pb-8">
              {error && (
                <div className="m-5 p-4 rounded-xl flex flex-col gap-2" style={{ backgroundColor: "#FCE8E6", color: "#A50E0E" }} role="alert">
                  <p className="flex items-center gap-2 text-sm font-bold">
                    <AlertCircle size={18} aria-hidden="true" />
                    {error}
                  </p>
                  {submitted && (
                    <button
                      type="button"
                      onClick={() => void runSearch(submitted)}
                      className="self-start flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-white"
                      style={{ border: "1px solid #C5221F", color: "#A50E0E" }}
                    >
                      <RefreshCw size={14} aria-hidden="true" />
                      再試行
                    </button>
                  )}
                </div>
              )}

              {!submitted && !error && (
                <div className="flex flex-col items-center gap-2 py-12 px-8 text-center">
                  <Search size={28} color="#80868B" aria-hidden="true" />
                  <p style={{ fontSize: 14, color: "#3C4043", lineHeight: 1.6 }}>
                    授業名・教員名・曜日・コマを指定して<br />「検索」を押してください
                  </p>
                  <p style={{ fontSize: 12, color: "#5F6368" }}>何も指定せずに検索すると、開講中の授業を表示します</p>
                </div>
              )}

              {loading && (
                <div className="py-12 text-center text-sm text-[#5F6368]" role="status">
                  授業一覧を検索しています...
                </div>
              )}

              {submitted && !loading && !error && visible.length === 0 && (
                <div className="py-10 px-6 text-center">
                  <p style={{ fontSize: 14, color: "#3C4043" }}>
                    {items.length === 0
                      ? "条件に一致する授業は見つかりませんでした"
                      : "空いているコマに該当する授業がありません"}
                  </p>
                  {hiddenCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setFreeOnly(false)}
                      className="mt-2 px-3 rounded-xl"
                      style={{ minHeight: 40, fontSize: 14, fontWeight: 700, color: "#1967D2" }}
                    >
                      登録済みのコマも表示する
                    </button>
                  )}
                </div>
              )}

              {!loading && visible.map(g => (
                <section key={`${g.day}-${g.period}`} aria-labelledby={`slot-${g.day}-${g.period}`}>
                  <h2
                    id={`slot-${g.day}-${g.period}`}
                    className="flex items-center gap-2 px-5 py-2"
                    style={{ backgroundColor: g.occupant ? "#F1F3F4" : "#E8F0FE" }}
                  >
                    <span style={{ fontSize: 14, fontWeight: 700, color: g.occupant ? "#3C4043" : "#185ABC" }}>
                      {formatSlot(g.day, g.period)}
                    </span>
                    <span style={{ fontSize: 12, color: "#5F6368" }}>{formatPeriodTime(g.period)}</span>
                    <span className="flex-1 truncate text-right" style={{ fontSize: 12, fontWeight: 700, color: g.occupant ? "#3C4043" : "#185ABC" }}>
                      {g.occupant ? `登録済み:${g.occupant.name}` : "空き"}
                    </span>
                  </h2>

                  <ul>
                    {g.courses.map(c => {
                      const registered = g.occupant?.catalogId === c.id || (g.occupant?.name === c.name && g.occupant?.roomNumber === c.roomNumber);
                      const blocked = !!g.occupant && !registered;
                      return (
                        <li key={c.id} className="flex items-center gap-3 px-5 py-3" style={{ borderBottom: "1px solid #E8EAED" }}>
                          <div className="flex-1 min-w-0">
                            <p style={{ fontSize: 15, fontWeight: 700, color: blocked ? "#5F6368" : "#202124" }}>
                              <Highlight text={c.name} tokens={nameTokens} />
                            </p>
                            <p style={{ fontSize: 13, color: "#5F6368" }}>
                              <Highlight text={c.professor} tokens={professorTokens} />
                              <span aria-hidden="true"> · </span>
                              <span className="sr-only">、</span>
                              {formatLocation(c)}
                            </p>
                          </div>
                          {registered ? (
                            <span className="flex items-center gap-1 flex-shrink-0" style={{ fontSize: 13, fontWeight: 700, color: "#188038" }}>
                              <Check size={16} color="#188038" aria-hidden="true" />登録済み
                            </span>
                          ) : blocked ? (
                            <span className="flex-shrink-0" style={{ fontSize: 12, color: "#5F6368" }}>このコマは埋まっています</span>
                          ) : (
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => void onRegister({
                                catalogId: c.id,
                                name: c.name,
                                professor: c.professor,
                                day: c.day,
                                period: c.period,
                                building: c.building,
                                floor: c.floor,
                                roomNumber: c.roomNumber,
                              })}
                              className="flex items-center gap-1 px-3 rounded-xl flex-shrink-0 disabled:opacity-60"
                              style={{ minHeight: 40, backgroundColor: "#1967D2" }}
                              aria-label={`登録:${c.name}(${formatSlot(c.day, c.period)})`}
                            >
                              <Plus size={16} color="white" aria-hidden="true" />
                              <span style={{ fontSize: 14, fontWeight: 700, color: "white" }}>登録</span>
                            </button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}

              {!loading && nextCursor && submitted && (
                <div className="px-5 pt-4">
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => void runSearch(submitted, nextCursor)}
                    className="w-full py-3 rounded-xl font-bold text-sm disabled:opacity-60"
                    style={{ backgroundColor: "#E8F0FE", color: "#185ABC" }}
                  >
                    {loadingMore ? "読み込み中..." : "さらに授業を表示する"}
                  </button>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </motion.div>
  );
}

function groupCourses(items: ApiCatalogCourse[], occupant: (d: number, p: number) => Course | undefined): SlotGroup[] {
  const groups: SlotGroup[] = [];
  for (const x of [...items].sort((a, b) => a.day - b.day || a.period - b.period || a.id.localeCompare(b.id))) {
    const last = groups[groups.length - 1];
    if (last && last.day === x.day && last.period === x.period) last.courses.push(x);
    else groups.push({ day: x.day, period: x.period, courses: [x], occupant: occupant(x.day, x.period) });
  }
  return groups;
}
