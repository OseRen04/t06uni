import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "motion/react";
import {
  ArrowLeft,
  Building2,
  Clock,
  ExternalLink,
  Footprints,
  Loader2,
  MapPin,
  Navigation,
  Search,
  X,
} from "lucide-react";
import type { Course, Destination, MapMatchedPlace, MapPlaceItem, MapRouteResult } from "../types";
import { fetchMapConfig, fetchMapRouteApi, searchMapApi } from "../api/client";
import { useCampusLocation } from "../hooks/useCampusLocation";
import { useFocusOnMount } from "../hooks/useFocusOnMount";
import { formatFloor, formatRoom, formatSlotWithTime } from "../lib/schedule";
import { GeoapifyCampusMap, type MapOriginPoint, type MapPinTarget } from "./GeoapifyCampusMap";

const DEFAULT_ORIGIN: MapOriginPoint = {
  lat: 35.484735,
  lng: 133.068187,
  label: "島根大学 正門(仮の現在地)",
};

type Props = {
  destination: Destination;
  course?: Course;
  onChangeDestination?: (next: Destination) => void;
  onBack: () => void;
  onEnterBuilding: () => void;
};

function formatDestinationQuery(dest: Destination) {
  return [dest.building, dest.roomNumber ? formatRoom(dest.roomNumber) : ""].filter(Boolean).join(" ");
}

export function CampusMap({ destination, course, onChangeDestination, onBack, onEnterBuilding }: Props) {
  const headingRef = useFocusOnMount<HTMLHeadingElement>();
  const location = useCampusLocation();

  const [useGeoapifyTiles, setUseGeoapifyTiles] = useState(false);
  const [configChecked, setConfigChecked] = useState(false);
  const [defaultOrigin, setDefaultOrigin] = useState<MapOriginPoint>(DEFAULT_ORIGIN);

  // マップを開いたときに自動で DB 検索した目的地情報
  const [matched, setMatched] = useState<MapMatchedPlace | null>(null);
  const [searchingDest, setSearchingDest] = useState(true);
  const [searchError, setSearchError] = useState<string | null>(null);

  // 徒歩経路情報
  const [route, setRoute] = useState<MapRouteResult | null>(null);
  const [loadingRoute, setLoadingRoute] = useState(false);

  // マップ上の自動検索バー(DB の教室・棟をその場で再検索できる)
  const [searchInput, setSearchInput] = useState(() => formatDestinationQuery(destination));
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [suggestions, setSuggestions] = useState<MapPlaceItem[]>([]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement>(null);

  // 1. マップ設定の取得
  useEffect(() => {
    const controller = new AbortController();
    fetchMapConfig(controller.signal)
      .then(cfg => {
        if (controller.signal.aborted) return;
        setUseGeoapifyTiles(cfg.enabled === true);
        if (cfg.defaultOrigin) {
          setDefaultOrigin({
            lat: cfg.defaultOrigin.lat,
            lng: cfg.defaultOrigin.lng,
            label: `${cfg.defaultOrigin.name}(仮の現在地)`,
          });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setUseGeoapifyTiles(false);
      })
      .finally(() => {
        if (!controller.signal.aborted) setConfigChecked(true);
      });
    return () => controller.abort();
  }, []);

  // 2. マップを開いたら DB の教室・棟を自動で検索して位置情報を特定する
  useEffect(() => {
    const controller = new AbortController();
    setSearchInput(formatDestinationQuery(destination));
    setSearchingDest(true);
    setSearchError(null);

    searchMapApi(
      { buildingId: destination.building, roomNumber: destination.roomNumber },
      controller.signal,
    )
      .then(res => {
        if (controller.signal.aborted) return;
        setMatched(res.matched);
        if (res.origin) {
          setDefaultOrigin({
            lat: res.origin.lat,
            lng: res.origin.lng,
            label: `${res.origin.name}(仮の現在地)`,
          });
        }
      })
      .catch(err => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (!controller.signal.aborted) {
          setMatched(null);
          setSearchError("教室の位置情報を検索できませんでした");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setSearchingDest(false);
      });

    return () => controller.abort();
  }, [destination.building, destination.roomNumber]);

  // 起点(キャンパス内の GPS が取れたら現在地、それ以外は島根大学正門)
  const origin: MapOriginPoint = useMemo(() => {
    if (location.isNearCampus && location.geoCoords) {
      return { lat: location.geoCoords.lat, lng: location.geoCoords.lng, label: "現在地" };
    }
    return defaultOrigin;
  }, [location.isNearCampus, location.geoCoords, defaultOrigin]);

  const destLocation = matched?.location ?? null;

  // 3. 起点 → 目的地の棟までの徒歩経路を自動取得
  useEffect(() => {
    if (!destLocation) {
      setRoute(null);
      return;
    }
    const controller = new AbortController();
    setLoadingRoute(true);
    fetchMapRouteApi(
      { fromLat: origin.lat, fromLng: origin.lng, toLat: destLocation.lat, toLng: destLocation.lng },
      controller.signal,
    )
      .then(res => {
        if (!controller.signal.aborted) setRoute(res);
      })
      .catch(err => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (!controller.signal.aborted) setRoute(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingRoute(false);
      });
    return () => controller.abort();
  }, [origin.lat, origin.lng, destLocation?.lat, destLocation?.lng]);

  // 4. マップ上の検索バーから DB の教室・棟をリアルタイム検索
  useEffect(() => {
    if (!dropdownOpen) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setLoadingSuggestions(true);
      searchMapApi({ q: searchInput.trim() || undefined }, controller.signal)
        .then(res => {
          if (!controller.signal.aborted) setSuggestions(res.items.slice(0, 30));
        })
        .catch(err => {
          if (err instanceof DOMException && err.name === "AbortError") return;
          if (!controller.signal.aborted) setSuggestions([]);
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoadingSuggestions(false);
        });
    }, 180);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [searchInput, dropdownOpen]);

  // 検索候補の外側クリックで閉じる
  useEffect(() => {
    if (!dropdownOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [dropdownOpen]);

  const selectMapItem = useCallback((item: MapPlaceItem) => {
    setDropdownOpen(false);
    const nextDest: Destination = item.kind === "room"
      ? {
          building: item.buildingId,
          floor: item.floor,
          roomNumber: item.roomNumber ?? undefined,
          roomId: item.roomId,
        }
      : { building: item.buildingId };
    onChangeDestination?.(nextDest);
  }, [onChangeDestination]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (suggestions.length > 0) {
      selectMapItem(suggestions[0]);
      return;
    }
    const q = searchInput.trim();
    if (!q) return;
    setLoadingSuggestions(true);
    searchMapApi({ q })
      .then(res => {
        if (res.items.length > 0) {
          selectMapItem(res.items[0]);
        } else {
          setSuggestions([]);
          setDropdownOpen(true);
        }
      })
      .finally(() => setLoadingSuggestions(false));
  };

  // 表示用の名前・階・教室番号(DB 一致情報があればそちらの正規表記を使用)
  const resolvedBuilding = matched?.buildingId ?? destination.building;
  const resolvedFloor = destination.floor !== undefined ? destination.floor : (matched?.floor ?? undefined);
  const resolvedRoomNumber = destination.roomNumber ?? matched?.roomNumber ?? undefined;

  const title = course
    ? course.name
    : resolvedRoomNumber
      ? formatRoom(resolvedRoomNumber)
      : resolvedBuilding;

  const roomText = [
    resolvedFloor !== undefined ? formatFloor(resolvedFloor) : "",
    course && resolvedRoomNumber ? formatRoom(resolvedRoomNumber) : "",
  ].filter(Boolean).join("　");

  const pinTarget: MapPinTarget | null = useMemo(() => {
    if (!destLocation) return null;
    const labelParts = [
      resolvedFloor !== undefined ? formatFloor(resolvedFloor) : "",
      resolvedRoomNumber ? formatRoom(resolvedRoomNumber) : "",
    ].filter(Boolean);
    return {
      lat: destLocation.lat,
      lng: destLocation.lng,
      building: resolvedBuilding,
      roomLabel: labelParts.join(" ") || undefined,
      courseName: course?.name,
    };
  }, [destLocation, resolvedBuilding, resolvedFloor, resolvedRoomNumber, course?.name]);

  const walkText = useMemo(() => {
    if (searchingDest || loadingRoute) return "経路を検索中...";
    if (searchError) return searchError;
    if (!destLocation) return "この棟の地図座標は未登録です";
    if (!route) return `${origin.label === "現在地" ? "現在地" : "正門"}からの位置を表示中`;
    const fromLabel = origin.label === "現在地" ? "現在地から" : "正門から";
    return `${fromLabel} 徒歩約${route.durationMinutes}分（約${route.distanceMeters}m）`;
  }, [searchingDest, loadingRoute, searchError, destLocation, route, origin.label]);

  const googleMapsUrl = destLocation
    ? `https://www.google.com/maps/dir/?api=1&destination=${destLocation.lat},${destLocation.lng}&travelmode=walking`
    : null;

  return (
    <motion.div
      className="flex flex-col h-full bg-gray-100"
      initial={{ x: "100%" }} animate={{ x: 0 }} exit={{ x: "100%" }}
      transition={{ type: "spring", damping: 28, stiffness: 260 }}
    >
      {/* 画面の見出し(地図の画面なので見た目には出さず、読み上げとフォーカス移動に使う) */}
      <h1 ref={headingRef} tabIndex={-1} data-focus-fallback className="sr-only">
        {resolvedBuilding}までのキャンパスマップ
      </h1>

      {/* 地図表示エリア */}
      <div className="absolute inset-x-0 top-0 bottom-[228px]">
        {!configChecked ? (
          <div role="status" className="w-full h-full grid place-items-center text-sm text-[#5F6368]">
            地図を読み込み中...
          </div>
        ) : (
          <GeoapifyCampusMap
            useGeoapifyTiles={useGeoapifyTiles}
            origin={origin}
            destination={pinTarget}
            routePoints={route?.points ?? null}
            routeIsDirect={route?.source === "direct"}
          />
        )}
      </div>

      {/* 上部バー: 戻るボタン + DB 教室自動検索バー */}
      <div className="pointer-events-none absolute top-0 left-0 right-0 z-30 pt-12 px-3">
        <div ref={searchBoxRef} className="pointer-events-auto">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onBack}
              className="w-10 h-10 rounded-full bg-white flex items-center justify-center flex-shrink-0"
              style={{ boxShadow: "0 2px 8px rgba(0,0,0,0.25)" }}
              aria-label="前の画面に戻る"
            >
              <ArrowLeft size={20} color="#202124" aria-hidden="true" />
            </button>

            <form
              role="search"
              aria-label="マップ内の教室・棟を検索"
              onSubmit={handleSearchSubmit}
              className="flex-1 flex items-center gap-1.5 bg-white rounded-full px-3"
              style={{ minHeight: 42, boxShadow: "0 2px 10px rgba(0,0,0,0.22)" }}
            >
              {searchingDest ? (
                <Loader2 size={16} color="#1967D2" className="animate-spin flex-shrink-0" aria-hidden="true" />
              ) : (
                <Search size={16} color="#5F6368" className="flex-shrink-0" aria-hidden="true" />
              )}
              <input
                type="text"
                value={searchInput}
                onFocus={() => setDropdownOpen(true)}
                onChange={e => {
                  setSearchInput(e.target.value);
                  setDropdownOpen(true);
                }}
                placeholder="DBの教室・棟を検索..."
                aria-label="DBの教室・棟を検索"
                className="flex-1 min-w-0 bg-transparent text-sm text-[#202124] py-2 outline-none"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput("");
                    setDropdownOpen(true);
                  }}
                  className="w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0"
                  aria-label="検索語を消す"
                >
                  <X size={15} color="#5F6368" aria-hidden="true" />
                </button>
              )}
            </form>
          </div>

          {/* DB 教室検索候補ドロップダウン */}
          {dropdownOpen && (
            <div
              className="mt-2 bg-white rounded-2xl overflow-hidden max-h-60 overflow-y-auto"
              style={{ boxShadow: "0 8px 24px rgba(0,0,0,0.25)", border: "1px solid #DADCE0" }}
            >
              {loadingSuggestions ? (
                <p className="px-4 py-3 text-xs text-[#5F6368]" role="status">DBの教室を検索中...</p>
              ) : suggestions.length === 0 ? (
                <p className="px-4 py-3 text-xs text-[#5F6368]">一致する教室・棟が DB にありません</p>
              ) : (
                <ul>
                  {suggestions.map(item => (
                    <li key={item.key}>
                      <button
                        type="button"
                        onClick={() => selectMapItem(item)}
                        className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-left hover:bg-gray-50 active:bg-gray-100"
                        style={{ borderBottom: "1px solid #F1F3F4" }}
                      >
                        {item.kind === "building" ? (
                          <Building2 size={16} color="#185ABC" className="flex-shrink-0" aria-hidden="true" />
                        ) : (
                          <MapPin size={16} color="#D93025" className="flex-shrink-0" aria-hidden="true" />
                        )}
                        <div className="flex-1 min-w-0">
                          <p className="truncate text-sm font-semibold text-[#202124]">
                            {item.title}
                          </p>
                          <p className="truncate text-xs text-[#5F6368]">
                            {item.kind === "room"
                              ? `${item.buildingId} ${formatFloor(item.floor)}`
                              : "棟全体を表示"}
                          </p>
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Bottom card */}
      <div
        className="absolute bottom-0 left-0 right-0 bg-white rounded-t-3xl z-20"
        style={{ minHeight: 228, boxShadow: "0 -2px 20px rgba(0,0,0,0.15)" }}
      >
        <div className="flex justify-center pt-3 pb-2">
          <div className="w-10 h-1 rounded-full bg-gray-300" />
        </div>

        <div className="px-5 pb-4">
          {/* Course name / place name + tags */}
          <p className="truncate" style={{ fontSize: 19, fontWeight: 700, color: "#202124", lineHeight: 1.3 }}>
            {title}
          </p>
          <div className="flex items-center flex-wrap gap-2 mt-1.5">
            <span
              className="px-2 py-0.5 rounded-md"
              style={{ fontSize: 12, fontWeight: 700, backgroundColor: "#E8F0FE", color: "#185ABC" }}
            >
              {resolvedBuilding}
            </span>
            {roomText && <span style={{ fontSize: 13, color: "#5F6368" }}>{roomText}</span>}
            {matched?.roomId && (
              <span
                className="px-2 py-0.5 rounded-md"
                style={{ fontSize: 11, fontWeight: 600, backgroundColor: "#E6F4EA", color: "#137333" }}
              >
                DB登録教室
              </span>
            )}
          </div>

          {/* Info row */}
          <div className="flex items-center flex-wrap gap-x-4 gap-y-1 mt-2.5 pt-2.5" style={{ borderTop: "1px solid #E8EAED" }}>
            <div className="flex items-center gap-1.5" role="status" aria-live="polite">
              <Footprints size={14} color="#1967D2" aria-hidden="true" />
              <span style={{ fontSize: 12, color: "#1967D2", fontWeight: 600 }}>
                {walkText}
              </span>
            </div>
            {course && (
              <div className="flex items-center gap-1.5">
                <Clock size={14} color="#5F6368" aria-hidden="true" />
                <span style={{ fontSize: 12, color: "#5F6368" }}>{formatSlotWithTime(course.day, course.period)}</span>
              </div>
            )}
          </div>

          {/* Action buttons */}
          <div className="flex gap-2 mt-3">
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={onEnterBuilding}
              className="flex-1 rounded-2xl py-3.5 flex items-center justify-center gap-2"
              style={{ backgroundColor: "#1967D2" }}
            >
              <Navigation size={17} color="white" aria-hidden="true" />
              <span style={{ fontSize: 14, fontWeight: 700, color: "white" }}>
                建物に入る <span aria-hidden="true">→</span> フロアマップ
              </span>
            </motion.button>

            {googleMapsUrl && (
              <a
                href={googleMapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-2xl px-3.5 py-3.5 flex items-center justify-center gap-1 flex-shrink-0"
                style={{ backgroundColor: "#E8F0FE", color: "#185ABC", fontSize: 13, fontWeight: 700 }}
                aria-label={`${resolvedBuilding}への経路をGoogleマップで開く`}
              >
                <ExternalLink size={15} aria-hidden="true" />
                <span>経路</span>
              </a>
            )}
          </div>
        </div>
      </div>
    </motion.div>
  );
}
