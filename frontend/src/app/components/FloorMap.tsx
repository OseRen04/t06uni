import { useState } from "react";
import { motion } from "motion/react";
import { Clock, MapPin } from "lucide-react";
import type { Course, Destination } from "../types";
import { formatFloor, formatRoom, formatSlotWithTime } from "../lib/schedule";
import { ScreenHeader } from "./common";

type Props = {
  destination: Destination;
  course?: Course;
  onBack: () => void;
};

export function FloorMap({ destination, course, onBack }: Props) {
  const [selectedFloor, setSelectedFloor] = useState(destination.floor ?? 1);
  const floor = destination.floor === undefined ? selectedFloor : destination.floor;
  const roomText = destination.roomNumber ? formatRoom(destination.roomNumber) : undefined;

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
        {destination.floor === undefined && (
          <div className="space-y-2" role="group" aria-label="階を選択">
            <p style={{ fontSize: 14, fontWeight: 700, color: "#3C4043" }}>表示する階を選択</p>
            <div className="flex gap-2">
              {[1, 2].map(value => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={floor === value}
                  onClick={() => setSelectedFloor(value)}
                  className="flex-1 rounded-xl py-3"
                  style={{
                    border: `1px solid ${floor === value ? "#1967D2" : "#DADCE0"}`,
                    backgroundColor: floor === value ? "#E8F0FE" : "white",
                    color: floor === value ? "#185ABC" : "#3C4043",
                    fontSize: 15,
                    fontWeight: 700,
                  }}
                >
                  {value}階
                </button>
              ))}
            </div>
          </div>
        )}

        {/* フロアマップのデータがまだないため、表示位置だけ確保しておく */}
        <div
          className="flex flex-col items-center justify-center gap-1.5 rounded-2xl"
          style={{ aspectRatio: "0.85", border: "2px dashed #80868B", backgroundColor: "#F1F3F4" }}
          role="img"
          aria-label={`フロアマップはまだありません。${destination.building} ${formatFloor(floor)}${roomText ? `、${roomText}` : ""}`}
        >
          {roomText && <MapPin size={32} color="#C5221F" aria-hidden="true" />}
          <p style={{ fontSize: 18, fontWeight: 700, color: "#5F6368" }}>ここにフロアマップを表示</p>
          <p style={{ fontSize: 13, color: "#5F6368" }}>
            {destination.building} {formatFloor(floor)} の図{roomText ? `と、${roomText}のピン` : ""}
          </p>
        </div>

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
      </div>
    </motion.div>
  );
}
