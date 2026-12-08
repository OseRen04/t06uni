import { useCallback, useState } from "react";
import type { Destination } from "../types";
import { formatRoom } from "../lib/schedule";
import { ScreenHeader } from "./common";
import { GeoapifyCampusMap } from "./GeoapifyCampusMap";

export function HostedCampusMap({ destination, onBack }: { destination: Destination; onBack: () => void }) {
  const [failed, setFailed] = useState(false);
  const onUnavailable = useCallback(() => setFailed(true), []);
  const room = destination.roomNumber ? formatRoom(destination.roomNumber) : "";
  return (
    <section className="flex h-full flex-col bg-white">
      <ScreenHeader
        title={[destination.building, room].filter(Boolean).join("　")}
        subtitle="島根大学松江キャンパス周辺"
        backLabel="戻る"
        onBack={onBack}
      />
      <div className="relative flex-1">
        {failed ? (
          <div className="grid h-full place-content-center justify-items-center gap-3 px-4">
            <p role="status">周辺地図を読み込めませんでした。</p>
            <button onClick={() => setFailed(false)} className="rounded-lg bg-[#1967D2] px-4 py-2 text-white">再試行</button>
          </div>
        ) : (
          <GeoapifyCampusMap onUnavailable={onUnavailable} />
        )}
      </div>
    </section>
  );
}
