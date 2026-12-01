import { useState } from "react";
import { motion } from "motion/react";
import { Plus, Search, User } from "lucide-react";
import { hosted } from "../data/hosted";
import { usePublicList } from "../hooks/usePublicList";
import type { Course, NewCourse, Semester } from "../types";
import { CATALOG } from "../data/catalog";
import { generateMockCourses, type SearchCriteria } from "../data/mockCourses";
import { DAYS, PERIODS, formatDay, formatLocation, formatPeriod, formatPeriodTime, formatSlot } from "../lib/schedule";
import { tokenize } from "../lib/search";
import { Highlight } from "./Highlight";
import { Chip, ChipGroup, ScreenHeader, TextField } from "./common";

// 検索結果がこれより少ないときは、模擬の授業で補う
const MIN_RESULTS = 3;

type Props = {
  existingCourses: Course[];
  semester: Semester;
  initialDay?: number;     // 時間割の空きコマから開いたときは、その曜日・時限で絞り込んでおく
  initialPeriod?: number;
  onRegister: (data: NewCourse) => void;
  onBack: () => void;
};

// 同じ曜日・時限の授業をまとめたもの
type SlotGroup = { day: number; period: number; courses: NewCourse[]; occupant?: Course };

// 授業登録検索の画面:授業名・曜日・何コマ・教員名で授業一覧を絞り込み、結果からそのまま登録する
export function CourseSearchScreen({ existingCourses, semester, initialDay, initialPeriod, onRegister, onBack }: Props) {
  const [name, setName] = useState("");
  const [day, setDay] = useState<number | null>(initialDay ?? null);
  const [period, setPeriod] = useState<number | null>(initialPeriod ?? null);
  const [professor, setProfessor] = useState("");

  // 「検索」を押した時点の条件。押すまでは null で、結果は出さない
  const [submitted, setSubmitted] = useState<SearchCriteria | null>(null);

  const occupant = (d: number, p: number) => existingCourses.find(c => c.day === d && c.period === p);
  const hasCondition = name.trim() !== "" || professor.trim() !== "" || day !== null || period !== null;

  const search = () => setSubmitted({ name, professor, day, period });
  const clearAll = () => { setName(""); setDay(null); setPeriod(null); setProfessor(""); setSubmitted(null); };

  const query = new URLSearchParams({ termId: semester === "前期" ? "2026-1" : "2026-2", limit: "200" });
  if (submitted?.name.trim()) query.set("q", submitted.name.trim());
  if (submitted?.professor.trim()) query.set("professor", submitted.professor.trim());
  if (submitted?.day != null) query.set("day", String(submitted.day));
  if (submitted?.period != null) query.set("period", String(submitted.period));
  const api = usePublicList<NewCourse>(submitted ? "catalog?" + query : null);
  const groups = submitted ? searchCourses(submitted, occupant, hosted ? api.items : CATALOG) : [];
  const visible = groups.filter(g => !g.occupant);
  const hiddenCount = groups.length - visible.length;
  const total = visible.reduce((n, g) => n + g.courses.length, 0);
  const nameTokens = tokenize(submitted?.name ?? "");
  const professorTokens = tokenize(submitted?.professor ?? "");

  return (
    <motion.div
      className="flex flex-col h-full bg-white"
      initial={{ x: "100%" }} animate={{ x: 0 }} exit={{ x: "100%" }}
      transition={{ type: "spring", damping: 28, stiffness: 260 }}
    >
      <ScreenHeader title="授業を検索/登録する" onBack={onBack} backLabel="時間割に戻る" divider={false} />

      {/* 検索条件・件数・結果をまとめてスクロールさせる(上に固定するのは画面タイトルだけ) */}
      <div className="flex-1 overflow-y-auto">
        {/* 検索条件 */}
        <form
          role="search"
          aria-label="授業の検索条件"
          className="px-5 pt-1 pb-4 space-y-3"
          style={{ borderBottom: "1px solid #DADCE0" }}
          onSubmit={e => { e.preventDefault(); search(); }}
        >
          <div className="flex gap-2">
            <TextField label="授業名" value={name} onChange={setName} placeholder="例:経済" icon={<Search size={15} color="#5F6368" />} />
            <TextField label="教員名" value={professor} onChange={setProfessor} placeholder="例:田中" icon={<User size={15} color="#5F6368" />} />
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
              className="flex-1 flex items-center justify-center gap-1.5 rounded-xl"
              style={{ minHeight: 44, backgroundColor: "#1967D2" }}
            >
              <Search size={16} color="white" aria-hidden="true" />
              <span style={{ fontSize: 15, fontWeight: 700, color: "white" }}>検索</span>
            </button>
          </div>
        </form>

        {/* 件数(検索のたびに読み上げる) */}
        <div role="status" aria-live="polite">
          {api.loading && <p className="p-4">授業を検索中です。</p>}
          {api.error && <p className="p-4">授業データを取得できません。 <button type="button" onClick={api.retry}>再試行</button></p>}
          {submitted && !api.error && !api.loading && (
            <div className="flex items-center gap-3 px-5 py-2" style={{ backgroundColor: "#F8F9FA", borderBottom: "1px solid #DADCE0" }}>
              <p className="flex-1" style={{ fontSize: 13, fontWeight: 700, color: "#3C4043" }}>
                検索結果 {total}件
                {hiddenCount > 0 && (
                  <span style={{ fontWeight: 400, color: "#5F6368" }}>(登録済みの{hiddenCount}コマは非表示)</span>
                )}
              </p>

            </div>
          )}
        </div>

        {/* 検索結果(曜日・時限ごと) */}
        <div className="pb-8">
          {!submitted && (
            <div className="flex flex-col items-center gap-2 py-12 px-8 text-center">
              <Search size={28} color="#80868B" aria-hidden="true" />
              <p style={{ fontSize: 14, color: "#3C4043", lineHeight: 1.6 }}>
                授業名・教員名・曜日・コマを指定して<br />「検索」を押してください
              </p>
              <p style={{ fontSize: 12, color: "#5F6368" }}>何も指定せずに検索すると、登録可能なコマの授業を表示します</p>
            </div>
          )}

          {submitted && !api.error && !api.loading && visible.length === 0 && (
            <div className="py-10 text-center">
              <p style={{ fontSize: 14, color: "#3C4043" }}>空いているコマに該当する授業がありません</p>

            </div>
          )}

          {visible.map(g => (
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
                {g.courses.map((c, i) => {
                  return (
                    <li key={`${i}-${c.name}`} className="flex items-center gap-3 px-5 py-3" style={{ borderBottom: "1px solid #E8EAED" }}>
                      <div className="flex-1 min-w-0">
                        <p style={{ fontSize: 15, fontWeight: 700, color: "#202124" }}>
                          <Highlight text={c.name} tokens={nameTokens} />
                        </p>
                        <p style={{ fontSize: 13, color: "#5F6368" }}>
                          <Highlight text={c.professor} tokens={professorTokens} />
                          <span aria-hidden="true"> · </span>
                          <span className="sr-only">、</span>
                          {formatLocation(c)}
                        </p>
                      </div>
                        <button
                          onClick={() => onRegister(c)}
                          className="flex items-center gap-1 px-3 rounded-xl flex-shrink-0"
                          style={{ minHeight: 40, backgroundColor: "#1967D2" }}
                          aria-label={`登録:${c.name}(${formatSlot(c.day, c.period)})`}
                        >
                          <Plus size={16} color="white" aria-hidden="true" />
                          <span style={{ fontSize: 14, fontWeight: 700, color: "white" }}>登録</span>
                        </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </motion.div>
  );
}

/**
 * 授業一覧から条件に合う授業を探し、曜日・時限ごとにまとめて時間割の順(月1 → 金5)に並べる。
 * モック環境なので、該当が少ないときは空きコマに限って模擬の授業で補う。
 */
export function searchCourses(c: SearchCriteria, occupant: (d: number, p: number) => Course | undefined, catalog = CATALOG): SlotGroup[] {
  const nameTokens = tokenize(c.name);
  const professorTokens = tokenize(c.professor);
  const filtered = nameTokens.length > 0 || professorTokens.length > 0 || c.day !== null || c.period !== null;

  const matched = hosted ? catalog : catalog.filter(x =>
    nameTokens.every(t => x.name.toLowerCase().includes(t)) &&
    professorTokens.every(t => x.professor.toLowerCase().includes(t)) &&
    (c.day === null || x.day === c.day) &&
    (c.period === null || x.period === c.period)
  );
  const mocks = !hosted && filtered && matched.length < MIN_RESULTS
    ? generateMockCourses(c, MIN_RESULTS - matched.length, (d, p) => !occupant(d, p))
    : [];

  const groups: SlotGroup[] = [];
  for (const x of [...matched, ...mocks].sort((a, b) => a.day - b.day || a.period - b.period)) {
    const last = groups[groups.length - 1];
    if (last && last.day === x.day && last.period === x.period) last.courses.push(x);
    else groups.push({ day: x.day, period: x.period, courses: [x], occupant: occupant(x.day, x.period) });
  }
  return groups;
}
