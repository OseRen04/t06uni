import { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { AlertCircle, Building2, CalendarDays, ChevronRight, MapPin, RefreshCw, Search } from "lucide-react";
import type { ApiBuilding, ApiPlace, Course } from "../types";
import { ApiClientError, searchPlacesApi } from "../api/client";
import { formatFloor, formatSlot } from "../lib/schedule";
import { Highlight } from "./Highlight";
import { Chip, ChipGroup, ScreenHeader, TextField } from "./common";

type Props = {
  termId: string | null;
  buildings: ApiBuilding[];
  courses: Course[];
  initialQuery: string;             // 地図から戻ってきたときに、前の検索結果を出し直すため
  selectedBuilding: string | null;
  onSelectBuilding: (building: string | null) => void;
  onSearch: (q: string) => void;
  onSelectPlace: (p: ApiPlace) => void;
  onBack: () => void;
};

// キャンパス自由検索の画面:DB の教室・棟を検索し、結果からキャンパスマップを開く
export function CampusSearchScreen({
  termId,
  buildings,
  courses,
  initialQuery,
  selectedBuilding,
  onSelectBuilding,
  onSearch,
  onSelectPlace,
  onBack,
}: Props) {
  const [query, setQuery] = useState(initialQuery);
  const [submitted, setSubmitted] = useState(initialQuery);
  const [searchAttempt, setSearchAttempt] = useState(0);
  const [results, setResults] = useState<ApiPlace[]>([]);
  const [tokens, setTokens] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const runSearch = useCallback(async (q: string, buildingId: string | null) => {
    const trimmed = q.trim();
    if (!trimmed && !buildingId) {
      abortRef.current?.abort();
      setResults([]);
      setTokens([]);
      setError(null);
      setLoading(false);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError(null);
    try {
      const res = await searchPlacesApi(
        { q: trimmed || undefined, buildingId: buildingId ?? undefined, termId: termId ?? undefined },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setResults(res.items);
      setTokens(res.query.tokens);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setError(err instanceof ApiClientError ? err.message : "教室・棟の検索に失敗しました");
      setResults([]);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [termId]);

  useEffect(() => {
    if (submitted.trim() || selectedBuilding) {
      void runSearch(submitted, selectedBuilding);
    } else {
      setResults([]);
      setTokens([]);
    }
    return () => abortRef.current?.abort();
  }, [submitted, selectedBuilding, runSearch]);

  const search = (q = query) => {
    setQuery(q);
    setSubmitted(q);
    setSearchAttempt(attempt => attempt + 1);
    onSearch(q);
  };

  const hasSearch = submitted.trim() !== "" || selectedBuilding !== null;

  // 棟ごとにまとめる(棟そのものが結果になくても、その棟の教室があれば見出しを作る)
  const groups: {
    building: string;
    buildingHit: Extract<ApiPlace, { kind: "building" }> | undefined;
    rooms: Extract<ApiPlace, { kind: "room" }>[];
  }[] = [];
  for (const p of results) {
    let g = groups.find(x => x.building === p.buildingId);
    if (!g) {
      g = { building: p.buildingId, buildingHit: undefined, rooms: [] };
      groups.push(g);
    }
    if (p.kind === "room") g.rooms.push(p);
    else g.buildingHit = p;
  }

  // 時間割に登録している授業のうち、その教室を使うもの
  const coursesIn = (p: Extract<ApiPlace, { kind: "room" }>) => {
    if (p.usedBy && p.usedBy.length > 0) {
      return p.usedBy.map(u => ({ id: u.entryId, name: u.name, day: u.day, period: u.period }));
    }
    return courses
      .filter(c => c.building === p.buildingId && c.floor === p.floor && c.roomNumber === p.roomNumber)
      .map(c => ({ id: c.id, name: c.name, day: c.day, period: c.period }));
  };

  return (
    <motion.div
      className="flex flex-col h-full bg-white"
      initial={{ x: "100%" }} animate={{ x: 0 }} exit={{ x: "100%" }}
      transition={{ type: "spring", damping: 28, stiffness: 260 }}
    >
      <ScreenHeader title="教室・棟を探す" onBack={onBack} backLabel="時間割に戻る" divider={false} />

      <div className="flex-1 overflow-y-auto">
        <div className="px-5 pt-1 pb-4 space-y-4" style={{ borderBottom: "1px solid #DADCE0" }}>
          <form role="search" aria-label="教室・棟の検索" className="flex items-end gap-2" onSubmit={e => { e.preventDefault(); search(); }}>
            <TextField
              label="教室名・棟の名前"
              value={query}
              onChange={setQuery}
              placeholder="例:501、11講義室、法文学部棟"
              icon={<MapPin size={16} color="#5F6368" />}
            />
            <button
              type="submit"
              disabled={loading}
              className="flex items-center gap-1 px-4 rounded-xl flex-shrink-0 disabled:opacity-60"
              style={{ minHeight: 46, backgroundColor: "#1967D2" }}
            >
              <Search size={16} color="white" aria-hidden="true" />
              <span style={{ fontSize: 15, fontWeight: 700, color: "white" }}>検索</span>
            </button>
          </form>

          <ChipGroup label="棟から探す">
            <Chip label="すべての棟" selected={selectedBuilding === null} onClick={() => onSelectBuilding(null)} />
            {buildings.map(b => (
              <Chip key={b.id} label={b.id} selected={selectedBuilding === b.id} onClick={() => onSelectBuilding(b.id)} />
            ))}
          </ChipGroup>
        </div>

        <div className="pb-8">
          <div role="status" aria-live="polite">
            {hasSearch && !loading && !error && (
              <p className="px-5 py-2" style={{ fontSize: 13, fontWeight: 700, color: "#3C4043", backgroundColor: "#F8F9FA", borderBottom: "1px solid #DADCE0" }}>
                {selectedBuilding ? `${selectedBuilding}：` : ""}{submitted.trim() ? `「${submitted.trim()}」の` : ""}検索結果 {results.length}件
              </p>
            )}
          </div>

          {error && (
            <div className="m-5 p-4 rounded-xl flex flex-col gap-2" style={{ backgroundColor: "#FCE8E6", color: "#A50E0E" }} role="alert">
              <p className="flex items-center gap-2 text-sm font-bold">
                <AlertCircle size={18} aria-hidden="true" />
                {error}
              </p>
              <button
                type="button"
                onClick={() => void runSearch(submitted, selectedBuilding)}
                className="self-start flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-white"
                style={{ border: "1px solid #C5221F", color: "#A50E0E" }}
              >
                <RefreshCw size={14} aria-hidden="true" />
                再試行
              </button>
            </div>
          )}

          {loading && (
            <div className="py-12 text-center text-sm text-[#5F6368]" role="status">
              教室・棟を検索しています...
            </div>
          )}

          {!hasSearch && !loading && !error && (
            <div className="flex flex-col items-center gap-2 py-12 px-8 text-center">
              <MapPin size={28} color="#80868B" aria-hidden="true" />
              <p style={{ fontSize: 14, color: "#3C4043", lineHeight: 1.6 }}>
                教室名や棟の名前を入れて「検索」を押すか、<br />上の棟を選んでください
              </p>
              <p style={{ fontSize: 12, color: "#5F6368" }}>
                タップするとマップを開いて自動で場所を案内します
              </p>
            </div>
          )}

          {hasSearch && !loading && !error && results.length === 0 && (
            <p className="px-5 py-10 text-center text-sm text-[#3C4043]">
              該当する教室・棟がありません。検索条件を変更してください。
            </p>
          )}

          {hasSearch && !loading && !error && groups.map(g => (
            <section key={g.building} aria-label={g.building}>
              <h2>
                <button
                  type="button"
                  onClick={() =>
                    onSelectPlace(
                      g.buildingHit ?? { kind: "building", key: `b-${g.building}`, title: g.building, buildingId: g.building },
                    )
                  }
                  className="w-full flex items-center gap-2 px-5 py-3 text-left"
                  style={{ backgroundColor: "#E8F0FE" }}
                >
                  <Building2 size={18} color="#185ABC" aria-hidden="true" />
                  <span className="flex-1" style={{ fontSize: 15, fontWeight: 700, color: "#185ABC" }}>
                    <Highlight text={g.building} tokens={tokens} />
                  </span>
                  <span style={{ fontSize: 13, fontWeight: 700, color: "#185ABC" }}>棟を地図で見る</span>
                  <ChevronRight size={18} color="#185ABC" aria-hidden="true" />
                </button>
              </h2>

              {Array.from(new Set(g.rooms.map(p => p.floor))).sort((a, b) => (a ?? Infinity) - (b ?? Infinity)).map(floor => (
                <details key={`${g.building}-${floor}-${searchAttempt}`} open={tokens.length > 0 || selectedBuilding !== null} className="border-b border-gray-200">
                  <summary className="px-5 py-3 cursor-pointer" style={{ fontSize: 15, fontWeight: 700, color: "#3C4043", minHeight: 44 }}>
                    {floor == null ? "階未登録" : `${floor}F`}（{g.rooms.filter(p => p.floor === floor).length}教室）
                  </summary>
                  <ul>
                    {g.rooms.filter(p => p.floor === floor).map(p => {
                      const using = coursesIn(p);
                      return (
                        <li key={p.key}>
                          <button
                            type="button"
                            onClick={() => onSelectPlace(p)}
                            className="w-full flex items-center gap-3 px-5 py-3 text-left active:bg-gray-50"
                            style={{ borderBottom: "1px solid #E8EAED" }}
                          >
                            <MapPin size={18} color="#C5221F" className="flex-shrink-0" aria-hidden="true" />
                            <div className="flex-1 min-w-0">
                              <p style={{ fontSize: 16, fontWeight: 700, color: "#202124" }}>
                                <Highlight text={p.title} tokens={tokens} />
                                <span style={{ fontSize: 13, fontWeight: 400, color: "#5F6368" }}>　{formatFloor(p.floor)}</span>
                                <span className="sr-only">({p.buildingId})。地図で見る</span>
                              </p>
                              {using.map(c => (
                                <p key={c.id} className="flex items-center gap-1" style={{ fontSize: 12, color: "#137333" }}>
                                  <CalendarDays size={13} color="#137333" className="flex-shrink-0" aria-hidden="true" />
                                  時間割:{c.name}({formatSlot(c.day, c.period)})
                                </p>
                              ))}
                            </div>
                            <ChevronRight size={18} color="#5F6368" className="flex-shrink-0" aria-hidden="true" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </details>
              ))}
            </section>
          ))}
        </div>
      </div>
    </motion.div>
  );
}
