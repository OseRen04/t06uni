import { useEffect, useMemo, useState } from "react";
import { motion } from "motion/react";
import { Clock, MapPin } from "lucide-react";
import type { ApiRoom, Course, Destination, GuideStep } from "../types";
import { fetchFloorGuideApi, fetchRooms } from "../api/client";
import { formatFloor, formatRoom, formatSlotWithTime } from "../lib/schedule";
import { ScreenHeader } from "./common";

type Props = {
  destination: Destination;
  course?: Course;
  onBack: () => void;
};

export function FloorMap({ destination, course, onBack }: Props) {
  const [rooms, setRooms] = useState<ApiRoom[]>([]);
  const [selectedFloor, setSelectedFloor] = useState<number | null>(destination.floor ?? null);
  const [guideSteps, setGuideSteps] = useState<GuideStep[] | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchRooms(destination.building, controller.signal)
      .then(res => {
        if (controller.signal.aborted) return;
        setRooms(res.items);
        if (destination.floor === undefined) {
          const firstFloor = res.items.find(r => r.floor !== null)?.floor ?? null;
          setSelectedFloor(firstFloor);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setRooms([]);
      });
    return () => controller.abort();
  }, [destination.building, destination.floor]);

  const matchedRoom = useMemo(() => {
    if (destination.roomId) {
      return rooms.find(r => r.id === destination.roomId) ?? null;
    }
    if (!destination.roomNumber) return null;
    return rooms.find(r => r.roomNumber === destination.roomNumber) ?? null;
  }, [rooms, destination.roomId, destination.roomNumber]);

  const effectiveRoomId = destination.roomId ?? matchedRoom?.id ?? null;

  useEffect(() => {
    if (!effectiveRoomId) {
      setGuideSteps(null);
      return;
    }
    const controller = new AbortController();
    fetchFloorGuideApi(effectiveRoomId, controller.signal)
      .then(res => {
        if (!controller.signal.aborted) setGuideSteps(res.steps);
      })
      .catch(() => {
        if (!controller.signal.aborted) setGuideSteps(null);
      });
    return () => controller.abort();
  }, [effectiveRoomId]);

  const availableFloors = useMemo(() => {
    const set = new Set<number | null>();
    for (const r of rooms) set.add(r.floor);
    const list = Array.from(set).sort((a, b) => (a ?? Infinity) - (b ?? Infinity));
    return list.length > 0 ? list : [1, 2];
  }, [rooms]);

  const floor = destination.floor !== undefined ? destination.floor : (selectedFloor ?? availableFloors[0] ?? 1);
  const roomText = destination.roomNumber ? formatRoom(destination.roomNumber) : undefined;
  const roomsOnFloor = rooms.filter(r => r.floor === floor);

  return (
    <motion.div
      className="flex flex-col h-full bg-gray-50"
      initial={{ x: "100%" }} animate={{ x: 0 }} exit={{ x: "100%" }}
      transition={{ type: "spring", damping: 28, stiffness: 260 }}
    >
      <ScreenHeader
        title={`${destination.building} ${formatFloor(floor)}`}
        subtitle={roomText ? `${roomText}の場所` : "フロアマップ"}
        onBack={onBack}
        backLabel="キャンパスマップに戻る"
      />

      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
        {destination.floor === undefined && availableFloors.length > 1 && (
          <div className="space-y-2" role="group" aria-label="階を選択">
            <p style={{ fontSize: 14, fontWeight: 700, color: "#3C4043" }}>表示する階を選択</p>
            <div className="flex flex-wrap gap-2">
              {availableFloors.map(value => (
                <button
                  key={String(value)}
                  type="button"
                  aria-pressed={floor === value}
                  onClick={() => setSelectedFloor(value)}
                  className="px-4 rounded-xl py-2.5"
                  style={{
                    border: `1px solid ${floor === value ? "#1967D2" : "#DADCE0"}`,
                    backgroundColor: floor === value ? "#E8F0FE" : "white",
                    color: floor === value ? "#185ABC" : "#3C4043",
                    fontSize: 14,
                    fontWeight: 700,
                  }}
                >
                  {value === null ? "階未登録" : `${value}階`}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* フロア案内ステップがあれば表示、なければフロア図のプレースホルダー */}
        {guideSteps && guideSteps.length > 0 ? (
          <div className="space-y-2.5">
            {guideSteps.map(step => (
              <div key={step.order} className="bg-white rounded-2xl p-3.5 space-y-1.5" style={{ border: "1px solid #E8EAED" }}>
                <p style={{ fontSize: 14, fontWeight: 700, color: "#185ABC" }}>
                  Step {step.order}. {step.title}
                </p>
                <p style={{ fontSize: 13, color: "#3C4043" }}>{step.description}</p>
              </div>
            ))}
          </div>
        ) : (
          <div
            className="flex flex-col items-center justify-center gap-1.5 rounded-2xl px-4 text-center"
            style={{ aspectRatio: "1.15", border: "2px dashed #80868B", backgroundColor: "#F1F3F4" }}
            role="img"
            aria-label={`フロアマップはまだありません。${destination.building} ${formatFloor(floor)}${roomText ? `、${roomText}` : ""}`}
          >
            {roomText && <MapPin size={32} color="#C5221F" aria-hidden="true" />}
            <p style={{ fontSize: 17, fontWeight: 700, color: "#5F6368" }}>ここにフロアマップを表示</p>
            <p style={{ fontSize: 13, color: "#5F6368" }}>
              {destination.building} {formatFloor(floor)} の図{roomText ? `と、${roomText}のピン` : ""}
            </p>
          </div>
        )}

        {/* 行き先の情報 */}
        <div className="bg-white rounded-2xl px-4 py-3.5 space-y-1" style={{ border: "1px solid #E8EAED" }}>
          {course && <p style={{ fontSize: 16, fontWeight: 700, color: "#202124" }}>{course.name}</p>}
          <p style={{ fontSize: 14, color: "#3C4043" }}>
            {destination.building} {formatFloor(floor)}{roomText ? ` ${roomText}` : ""}
          </p>
          {course && (
            <div className="flex items-center gap-1.5">
              <Clock size={14} color="#5F6368" aria-hidden="true" />
              <span style={{ fontSize: 13, color: "#3C4043" }}>{formatSlotWithTime(course.day, course.period)}</span>
            </div>
          )}
        </div>

        {/* この階に登録されている DB の教室一覧 */}
        {roomsOnFloor.length > 0 && (
          <div className="bg-white rounded-2xl px-4 py-3.5 space-y-2" style={{ border: "1px solid #E8EAED" }}>
            <p style={{ fontSize: 13, fontWeight: 700, color: "#3C4043" }}>
              {destination.building} {formatFloor(floor)} の教室一覧（{roomsOnFloor.length}件）
            </p>
            <div className="flex flex-wrap gap-1.5">
              {roomsOnFloor.map(r => {
                const isTarget = destination.roomNumber === r.roomNumber;
                return (
                  <span
                    key={r.id}
                    className="px-2.5 py-1 rounded-lg text-xs font-semibold"
                    style={{
                      backgroundColor: isTarget ? "#FCE8E6" : "#F1F3F4",
                      color: isTarget ? "#C5221F" : "#3C4043",
                      border: isTarget ? "1px solid #C5221F" : "1px solid transparent",
                    }}
                  >
                    {formatRoom(r.roomNumber)}
                  </span>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </motion.div>
  );
}
