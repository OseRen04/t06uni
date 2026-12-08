import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import type { ApiBuilding, ApiPlace, ApiTerm, Course, Destination, NewCourse, Semester } from "./types";
import {
  ApiClientError,
  createTimetableEntry,
  deleteTimetableEntry,
  fetchBuildings,
  fetchTerms,
  fetchTimetable,
  updateTimetableEntry,
  type ApiTimetableEntry,
} from "./api/client";
import { Timetable } from "./components/Timetable";
import { CampusMap } from "./components/CampusMap";
import { FloorMap } from "./components/FloorMap";
import { CourseSearchScreen } from "./components/CourseSearchScreen";
import { CourseEditScreen } from "./components/CourseEditScreen";
import { CampusSearchScreen } from "./components/CampusSearchScreen";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { formatSlot } from "./lib/schedule";

export type { Course };

const COLORS = [
  "#F9A8D4", "#93C5FD", "#86EFAC", "#FDE68A", "#C4B5FD",
  "#FCA5A5", "#6EE7B7", "#FCD34D", "#A5B4FC", "#FDBA74",
];

const LOCAL_STORAGE_KEY = "campus-navi-timetable-v1";

type Screen = "timetable" | "search" | "edit" | "campusSearch" | "campus" | "floor";

// 2.4.2 ページタイトル:画面ごとにタブ・読み上げのタイトルを変える
const SCREEN_TITLES: Record<Screen, string> = {
  timetable: "時間割",
  search: "授業を検索/登録する",
  edit: "講義を編集",
  campusSearch: "教室・棟を探す",
  campus: "キャンパスマップ",
  floor: "フロアマップ",
};

// 開いている行き先。courseId で講義を引き直す(編集が反映されるように)。from はキャンパスマップから戻る先
type Target = { destination: Destination; courseId?: string; from: Screen };

type Notice = { id: number; text: string; kind: "success" | "error" };

function termToSemester(termId: string): Semester {
  return termId.endsWith("-1") ? "前期" : "後期";
}

function entryToCourse(e: ApiTimetableEntry): Course {
  return {
    id: e.id,
    termId: e.termId,
    catalogId: e.catalogId,
    name: e.name,
    semester: termToSemester(e.termId),
    building: e.building,
    floor: e.floor,
    roomNumber: e.roomNumber,
    professor: e.professor,
    period: e.period,
    day: e.day,
    color: e.color,
  };
}

function loadLocalCourses(): Course[] {
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Course[]) : [];
  } catch {
    return [];
  }
}

function saveLocalCourses(courses: Course[]) {
  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(courses));
  } catch {
    // ストレージ制限時は無視する
  }
}

export default function App() {
  const [terms, setTerms] = useState<ApiTerm[]>([]);
  const [semester, setSemester] = useState<Semester>(
    new Date().getMonth() >= 9 || new Date().getMonth() < 3 ? "後期" : "前期",
  );
  const [buildings, setBuildings] = useState<ApiBuilding[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [remoteTimetable, setRemoteTimetable] = useState(false);
  const [loadingInit, setLoadingInit] = useState(true);
  const [initError, setInitError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [target, setTarget] = useState<Target | null>(null);
  const [screen, setScreen] = useState<Screen>("timetable");
  const [editMode, setEditMode] = useState(false);
  const [searchSlot, setSearchSlot] = useState<{ day?: number; period?: number }>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [campusQuery, setCampusQuery] = useState("");
  const [campusBuilding, setCampusBuilding] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Course | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const noticeTimer = useRef<number>();

  const announce = useCallback((text: string, kind: "success" | "error" = "success") => {
    setNotice({ id: Date.now(), text, kind });
    window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 5000);
  }, []);

  // 選択中の学期に対応する DB の termId
  const activeTerm = terms.find(t => t.name === semester) ?? null;
  const activeTermId = activeTerm?.id ?? null;

  const loadInitialData = useCallback(async (signal?: AbortSignal) => {
    setLoadingInit(true);
    setInitError(null);
    try {
      const [termsRes, buildingsRes] = await Promise.all([
        fetchTerms(signal),
        fetchBuildings(signal),
      ]);
      if (signal?.aborted) return;

      setTerms(termsRes.items);
      setBuildings(buildingsRes.items);

      const defaultTerm =
        termsRes.items.find(t => t.id === termsRes.current) ?? termsRes.items[0] ?? null;
      if (defaultTerm && (defaultTerm.name === "前期" || defaultTerm.name === "後期")) {
        setSemester(defaultTerm.name);
      }

      if (defaultTerm) {
        try {
          const ttRes = await fetchTimetable(defaultTerm.id, signal);
          if (!signal?.aborted) {
            setRemoteTimetable(true);
            setCourses(ttRes.entries.map(entryToCourse));
          }
        } catch (err) {
          if (err instanceof DOMException && err.name === "AbortError") return;
          if (err instanceof ApiClientError && err.status === 401) {
            // 本番(未ログイン)時は端末の localStorage に保存した時間割を使う
            setRemoteTimetable(false);
            setCourses(loadLocalCourses());
          } else {
            throw err;
          }
        }
      } else {
        setCourses(loadLocalCourses());
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setInitError(err instanceof ApiClientError ? err.message : "データベースから初期データを読み込めませんでした");
    } finally {
      if (!signal?.aborted) setLoadingInit(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadInitialData(controller.signal);
    return () => controller.abort();
  }, [loadInitialData]);

  // サーバー認証有効時に学期を切り替えたら対象学期の時間割を再取得する
  const handleSemesterChange = async (next: Semester) => {
    setSemester(next);
    const nextTerm = terms.find(t => t.name === next);
    if (remoteTimetable && nextTerm) {
      try {
        const ttRes = await fetchTimetable(nextTerm.id);
        setCourses(prev => [
          ...prev.filter(c => c.semester !== next),
          ...ttRes.entries.map(entryToCourse),
        ]);
      } catch {
        // 切替時の取得失敗は現状を維持
      }
    }
  };

  useEffect(() => {
    document.title = `${SCREEN_TITLES[screen]} | キャンパス授業ナビ`;
  }, [screen]);

  const addCourse = async (data: NewCourse) => {
    if (remoteTimetable && activeTermId) {
      setSaving(true);
      try {
        const { entry } = await createTimetableEntry(activeTermId, data);
        const mapped = entryToCourse(entry);
        setCourses(prev =>
          [...prev.filter(x => x.id !== mapped.id), mapped].sort((a, b) => a.day - b.day || a.period - b.period),
        );
        announce(`「${mapped.name}」を${formatSlot(mapped.day, mapped.period)}に登録しました`);
        return true;
      } catch (err) {
        const msg = err instanceof ApiClientError ? err.message : "講義の登録に失敗しました";
        announce(msg, "error");
        return false;
      } finally {
        setSaving(false);
      }
    }

    const semesterList = courses.filter(c => c.semester === semester);
    const color = COLORS[semesterList.length % COLORS.length];
    const nextCourse: Course = {
      ...data,
      id: `c${Date.now()}`,
      termId: activeTermId ?? undefined,
      semester,
      color,
    };
    setCourses(prev => {
      const updated = [...prev, nextCourse].sort((a, b) => a.day - b.day || a.period - b.period);
      saveLocalCourses(updated);
      return updated;
    });
    announce(`「${nextCourse.name}」を${formatSlot(nextCourse.day, nextCourse.period)}に登録しました`);
    return true;
  };

  const updateCourse = async (id: string, data: NewCourse) => {
    if (remoteTimetable) {
      setSaving(true);
      try {
        const updated = entryToCourse(await updateTimetableEntry(id, data));
        setCourses(prev =>
          prev.map(c => (c.id === id ? updated : c)).sort((a, b) => a.day - b.day || a.period - b.period),
        );
        announce(`「${updated.name}」の変更を保存しました`);
        return true;
      } catch (err) {
        const msg = err instanceof ApiClientError ? err.message : "講義の変更に失敗しました";
        announce(msg, "error");
        return false;
      } finally {
        setSaving(false);
      }
    }

    setCourses(prev => {
      const updated = prev
        .map(c => (c.id === id ? { ...c, ...data } : c))
        .sort((a, b) => a.day - b.day || a.period - b.period);
      saveLocalCourses(updated);
      return updated;
    });
    announce(`「${data.name}」の変更を保存しました`);
    return true;
  };

  const deleteCourse = async (c: Course) => {
    if (remoteTimetable) {
      setSaving(true);
      try {
        await deleteTimetableEntry(c.id);
        setCourses(prev => prev.filter(x => x.id !== c.id));
        announce(`「${c.name}」(${formatSlot(c.day, c.period)})を時間割から削除しました`);
      } catch (err) {
        const msg = err instanceof ApiClientError ? err.message : "講義の削除に失敗しました";
        announce(msg, "error");
      } finally {
        setSaving(false);
      }
      return;
    }

    setCourses(prev => {
      const updated = prev.filter(x => x.id !== c.id);
      saveLocalCourses(updated);
      return updated;
    });
    announce(`「${c.name}」(${formatSlot(c.day, c.period)})を時間割から削除しました`);
  };

  const openCourse = (c: Course) => {
    setTarget({
      destination: { building: c.building, floor: c.floor, roomNumber: c.roomNumber },
      courseId: c.id,
      from: "timetable",
    });
    setScreen("campus");
  };

  const openPlace = (p: ApiPlace) => {
    setTarget({
      destination: p.kind === "room"
        ? { building: p.buildingId, floor: p.floor, roomNumber: p.roomNumber, roomId: p.roomId }
        : { building: p.buildingId },
      from: "campusSearch",
    });
    setScreen("campus");
  };

  const openSearch = (day?: number, period?: number) => {
    setSearchSlot({ day, period });
    setScreen("search");
  };

  const openEdit = (c: Course) => {
    setEditingId(c.id);
    setScreen("edit");
  };

  const backToTimetable = () => setScreen("timetable");

  const course = target?.courseId ? courses.find(c => c.id === target.courseId) : undefined;
  const editing = editingId ? courses.find(c => c.id === editingId) : undefined;
  const semesterCourses = courses.filter(c => c.semester === semester);

  return (
    <MotionConfig reducedMotion="user">
      <div
        className="flex items-center justify-center min-h-screen bg-gray-400"
        style={{ fontFamily: "'Hiragino Sans', 'Noto Sans JP', sans-serif" }}
      >
        <div className="phone-frame relative bg-white overflow-hidden">
          {/* Status bar(端末の見た目を再現した飾りなので、支援技術からは隠す) */}
          <div
            className="device-chrome absolute top-0 left-0 right-0 z-50 flex items-center justify-between px-8"
            style={{ height: 44, pointerEvents: "none" }}
            aria-hidden="true"
          >
            <span style={{ fontSize: 15, fontWeight: 600 }}>9:41</span>
            <div className="flex items-center gap-1.5">
              <div className="flex gap-0.5 items-end" style={{ height: 14 }}>
                {[3, 5, 7, 9, 11].map((h, i) => (
                  <div key={i} className="w-1 bg-black rounded-sm" style={{ height: h, opacity: i < 4 ? 1 : 0.3 }} />
                ))}
              </div>
              <svg width="15" height="11" viewBox="0 0 15 11" fill="none">
                <path d="M7.5 2C9.4 2 11.1 2.8 12.4 4L13.8 2.5C12.1.9 9.9 0 7.5 0S2.9.9 1.2 2.5L2.6 4C3.9 2.8 5.6 2 7.5 2Z" fill="black"/>
                <path d="M7.5 5C8.9 5 10.1 5.5 11 6.4L12.4 4.9C11.1 3.7 9.4 3 7.5 3S3.9 3.7 2.6 4.9L4 6.4C4.9 5.5 6.1 5 7.5 5Z" fill="black"/>
                <circle cx="7.5" cy="9" r="2" fill="black"/>
              </svg>
              <div className="flex items-center gap-0.5">
                <div className="w-6 h-3 rounded-sm border border-black flex items-center pl-0.5">
                  <div className="w-4 h-2 rounded-sm bg-black" />
                </div>
                <div className="w-0.5 h-1.5 bg-black rounded-sm" />
              </div>
            </div>
          </div>

          {/* App content */}
          <div className="absolute inset-0 overflow-hidden">
            <AnimatePresence mode="wait">
              {screen === "timetable" && (
                <Timetable
                  key="tt"
                  courses={semesterCourses}
                  semester={semester}
                  onSemesterChange={s => void handleSemesterChange(s)}
                  loading={loadingInit}
                  error={initError}
                  onRetry={() => void loadInitialData()}
                  editMode={editMode}
                  onToggleEditMode={() => setEditMode(e => !e)}
                  onSelectCourse={openCourse}
                  onOpenSearch={openSearch}
                  onOpenCampusSearch={() => {
                    setCampusQuery("");
                    setCampusBuilding(null);
                    setScreen("campusSearch");
                  }}
                  onEditCourse={openEdit}
                  onDeleteCourse={setPendingDelete}
                />
              )}
              {screen === "search" && (
                <CourseSearchScreen
                  key="search"
                  termId={activeTermId}
                  semester={semester}
                  availableTerms={terms}
                  onSwitchSemester={s => void handleSemesterChange(s)}
                  existingCourses={semesterCourses}
                  initialDay={searchSlot.day}
                  initialPeriod={searchSlot.period}
                  saving={saving}
                  onRegister={async data => {
                    const ok = await addCourse(data);
                    if (ok) backToTimetable();
                  }}
                  onBack={backToTimetable}
                />
              )}
              {screen === "edit" && editing && (
                <CourseEditScreen
                  key="edit"
                  buildings={buildings}
                  existingCourses={courses.filter(c => c.semester === editing.semester)}
                  editing={editing}
                  saving={saving}
                  onSubmit={async data => {
                    const ok = await updateCourse(editing.id, data);
                    if (ok) backToTimetable();
                  }}
                  onBack={backToTimetable}
                />
              )}
              {screen === "campusSearch" && (
                <CampusSearchScreen
                  key="campusSearch"
                  termId={activeTermId}
                  buildings={buildings}
                  courses={semesterCourses}
                  initialQuery={campusQuery}
                  selectedBuilding={campusBuilding}
                  onSelectBuilding={setCampusBuilding}
                  onSearch={setCampusQuery}
                  onSelectPlace={openPlace}
                  onBack={backToTimetable}
                />
              )}
              {screen === "campus" && target && (
                <CampusMap
                  key="cm"
                  destination={target.destination}
                  course={course}
                  onChangeDestination={nextDest =>
                    setTarget(prev => (prev ? { ...prev, destination: nextDest, courseId: undefined } : null))
                  }
                  onBack={() => {
                    setScreen(target.from);
                    setTarget(null);
                  }}
                  onEnterBuilding={() => setScreen("floor")}
                />
              )}
              {screen === "floor" && target && (
                <FloorMap
                  key="fm"
                  destination={target.destination}
                  course={course}
                  onBack={() => setScreen("campus")}
                />
              )}
            </AnimatePresence>
          </div>

          {/* 登録・保存・削除の結果(画面下に5秒出し、role="status" で読み上げる) */}
          <div className="absolute left-4 right-4 bottom-8 z-40 flex justify-center pointer-events-none" role="status" aria-live="polite">
            <AnimatePresence>
              {notice && (
                <motion.p
                  key={notice.id}
                  className="flex items-center gap-2 px-4 py-3 rounded-xl"
                  style={{
                    backgroundColor: notice.kind === "error" ? "#B3261E" : "#202124",
                    color: "white",
                    fontSize: 14,
                    fontWeight: 600,
                    boxShadow: "0 4px 16px rgba(0,0,0,0.3)",
                  }}
                  initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                >
                  {notice.kind === "error"
                    ? <AlertCircle size={18} color="#FDE7E9" aria-hidden="true" />
                    : <CheckCircle2 size={18} color="#81C995" aria-hidden="true" />}
                  {notice.text}
                </motion.p>
              )}
            </AnimatePresence>
          </div>

          {/* 講義を削除する前の確認 */}
          <AnimatePresence>
            {pendingDelete && (
              <ConfirmDialog
                title="講義を削除しますか?"
                description={`「${pendingDelete.name}」(${formatSlot(pendingDelete.day, pendingDelete.period)})を時間割から削除します。この操作は取り消せません。`}
                confirmLabel="削除する"
                onConfirm={() => {
                  const toDelete = pendingDelete;
                  setPendingDelete(null);
                  void deleteCourse(toDelete);
                }}
                onCancel={() => setPendingDelete(null)}
              />
            )}
          </AnimatePresence>

          {/* Home indicator(飾り) */}
          <div
            className="device-chrome absolute bottom-2 left-0 right-0 flex justify-center"
            style={{ pointerEvents: "none", zIndex: 50 }}
            aria-hidden="true"
          >
            <div className="bg-black rounded-full" style={{ width: 134, height: 5, opacity: 0.2 }} />
          </div>
        </div>
      </div>
    </MotionConfig>
  );
}
