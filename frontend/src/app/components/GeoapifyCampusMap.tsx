import { useEffect, useRef, useState } from "react";
import { control, map, tileLayer } from "leaflet";
import "leaflet/dist/leaflet.css";

const ATTRIBUTION =
  'Powered by <a href="https://www.geoapify.com/">Geoapify</a> | ' +
  '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>';

type Props = {
  apiKey: string;
  onUnavailable: () => void;
};

export function GeoapifyCampusMap({ apiKey, onUnavailable }: Props) {
  const mapRef = useRef<HTMLDivElement>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const container = mapRef.current;
    if (!container) return;

    const campusMap = map(container, {
      center: [35.48656, 133.06822],
      zoom: 17,
      zoomControl: false,
      trackResize: false,
    });
    control.zoom({
      position: "bottomleft",
      zoomInTitle: "拡大",
      zoomOutTitle: "縮小",
    }).addTo(campusMap);
    campusMap.attributionControl.setPrefix(false);

    const url = `https://maps.geoapify.com/v1/tile/osm-carto/{z}/{x}/{y}{r}.png?apiKey=${encodeURIComponent(apiKey)}`;
    const tiles = tileLayer(url, { attribution: ATTRIBUTION, maxZoom: 20 });
    let hasLoadedTile = false;
    tiles.once("tileload", () => {
      hasLoadedTile = true;
      setIsLoading(false);
    });
    // 最初の表示範囲で全タイルの取得に失敗したときは案内図へ戻す。
    tiles.once("load", () => {
      if (!hasLoadedTile) onUnavailable();
    });
    tiles.addTo(campusMap);

    const observer = new ResizeObserver(() => campusMap.invalidateSize({ pan: false }));
    observer.observe(container);
    return () => {
      observer.disconnect();
      tiles.off();
      campusMap.remove();
    };
  }, [apiKey, onUnavailable]);

  return (
    <div className="absolute inset-x-0 top-0 bottom-[214px] isolate">
      <div
        ref={mapRef}
        className="h-full w-full"
        role="region"
        aria-label="島根大学松江キャンパス周辺地図"
      />
      {isLoading && (
        <p role="status" className="pointer-events-none absolute left-1/2 top-1/2 z-[1000] -translate-x-1/2 rounded-full bg-white px-3 py-2 text-xs shadow">
          地図を読み込み中
        </p>
      )}
    </div>
  );
}
