import { useEffect, useRef, useState } from "react";
import {
  control,
  divIcon,
  latLngBounds,
  layerGroup,
  map,
  marker,
  polyline,
  tileLayer,
  type LayerGroup,
  type Map as LeafletMap,
} from "leaflet";
import "leaflet/dist/leaflet.css";

const GEOAPIFY_ATTRIBUTION =
  'Powered by <a href="https://www.geoapify.com/">Geoapify</a> | ' +
  '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>';

const OSM_ATTRIBUTION =
  '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>';

const DEFAULT_CENTER: [number, number] = [35.4863, 133.0683];

export type MapPinTarget = {
  lat: number;
  lng: number;
  building: string;
  roomLabel?: string;
  courseName?: string;
};

export type MapOriginPoint = {
  lat: number;
  lng: number;
  label: string;
};

type Props = {
  useGeoapifyTiles: boolean;
  origin: MapOriginPoint;
  destination: MapPinTarget | null;
  routePoints: [number, number][] | null;
  routeIsDirect?: boolean;
  onUnavailable?: () => void;
};

function escapeHtml(text: string) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function createDestinationIcon() {
  return divIcon({
    className: "campus-dest-pin",
    html: `<div style="position:relative;width:36px;height:44px;display:flex;align-items:center;justify-content:center;">
      <svg width="36" height="44" viewBox="0 0 36 44" fill="none" xmlns="http://www.w3.org/2000/svg" style="filter:drop-shadow(0 3px 5px rgba(0,0,0,0.35));">
        <path d="M18 2C9.716 2 3 8.716 3 17C3 27.5 18 42 18 42C18 42 33 27.5 33 17C33 8.716 26.284 2 18 2Z" fill="#D93025" stroke="white" stroke-width="2.5"/>
        <circle cx="18" cy="17" r="6" fill="white"/>
      </svg>
    </div>`,
    iconSize: [36, 44],
    iconAnchor: [18, 42],
    popupAnchor: [0, -38],
  });
}

function createOriginIcon() {
  return divIcon({
    className: "campus-origin-pin",
    html: `<div style="position:relative;width:24px;height:24px;display:flex;align-items:center;justify-content:center;">
      <div style="position:absolute;width:24px;height:24px;border-radius:9999px;background:rgba(66,133,244,0.28);"></div>
      <div style="position:relative;width:13px;height:13px;border-radius:9999px;background:#4285F4;border:2.5px solid white;box-shadow:0 1px 4px rgba(0,0,0,0.35);"></div>
    </div>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  });
}

export function GeoapifyCampusMap({
  useGeoapifyTiles,
  origin,
  destination,
  routePoints,
  routeIsDirect,
  onUnavailable,
}: Props) {
  const mapRef = useRef<HTMLDivElement>(null);
  const leafletRef = useRef<LeafletMap | null>(null);
  const overlayRef = useRef<LayerGroup | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // マップ初期化とタイル設定
  useEffect(() => {
    const container = mapRef.current;
    if (!container) return;

    const campusMap = map(container, {
      center: DEFAULT_CENTER,
      zoom: 17,
      zoomControl: false,
      zoomAnimation: false,
      trackResize: false,
    });
    control.zoom({
      position: "bottomleft",
      zoomInTitle: "拡大",
      zoomOutTitle: "縮小",
    }).addTo(campusMap);
    campusMap.attributionControl.setPrefix(false);

    const overlay = layerGroup().addTo(campusMap);
    leafletRef.current = campusMap;
    overlayRef.current = overlay;

    const addOsmTiles = () => {
      const osm = tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: OSM_ATTRIBUTION,
        maxZoom: 19,
      });
      let loaded = false;
      osm.once("tileload", () => {
        loaded = true;
        setIsLoading(false);
      });
      osm.once("load", () => {
        setIsLoading(false);
        if (!loaded) onUnavailable?.();
      });
      osm.addTo(campusMap);
    };

    if (useGeoapifyTiles) {
      const tiles = tileLayer("/api/v1/map/tiles/{z}/{x}/{y}{r}.png", {
        attribution: GEOAPIFY_ATTRIBUTION,
        maxZoom: 20,
      });
      let hasLoadedTile = false;
      tiles.once("tileload", () => {
        hasLoadedTile = true;
        setIsLoading(false);
      });
      tiles.once("load", () => {
        if (!hasLoadedTile) {
          // Geoapify タイル取得失敗時は OpenStreetMap タイルに自動切替する
          campusMap.removeLayer(tiles);
          addOsmTiles();
        }
      });
      tiles.addTo(campusMap);
    } else {
      addOsmTiles();
    }

    const observer = new ResizeObserver(() => campusMap.invalidateSize({ pan: false }));
    observer.observe(container);
    return () => {
      observer.disconnect();
      leafletRef.current = null;
      overlayRef.current = null;
      campusMap.remove();
    };
  }, [useGeoapifyTiles, onUnavailable]);

  // 起点・目的地ピン・徒歩経路を描画し、自動でフォーカスを合わせる
  useEffect(() => {
    const campusMap = leafletRef.current;
    const overlay = overlayRef.current;
    if (!campusMap || !overlay) return;

    overlay.clearLayers();

    // 経路ポリライン
    if (routePoints && routePoints.length >= 2) {
      polyline(routePoints, {
        color: "#FFFFFF",
        weight: 9,
        opacity: 0.85,
        lineCap: "round",
        lineJoin: "round",
      }).addTo(overlay);
      polyline(routePoints, {
        color: "#1967D2",
        weight: 5,
        opacity: 0.95,
        dashArray: routeIsDirect ? "8 8" : undefined,
        lineCap: "round",
        lineJoin: "round",
      }).addTo(overlay);
    }

    // 起点マーカー(現在地または正門)
    const originMarker = marker([origin.lat, origin.lng], {
      icon: createOriginIcon(),
      zIndexOffset: 200,
    }).addTo(overlay);
    originMarker.bindTooltip(escapeHtml(origin.label), {
      direction: "bottom",
      offset: [0, 8],
    });

    // 目的地の建物・教室ピン
    if (destination) {
      const destMarker = marker([destination.lat, destination.lng], {
        icon: createDestinationIcon(),
        zIndexOffset: 500,
      }).addTo(overlay);

      const popupLines = [
        destination.courseName
          ? `<div style="font-size:11px;color:#5F6368;margin-bottom:2px;">${escapeHtml(destination.courseName)}</div>`
          : "",
        `<div style="font-size:13px;font-weight:700;color:#202124;">${escapeHtml(destination.building)}</div>`,
        destination.roomLabel
          ? `<div style="font-size:12px;font-weight:600;color:#185ABC;margin-top:2px;">${escapeHtml(destination.roomLabel)}</div>`
          : "",
      ].filter(Boolean).join("");

      destMarker.bindPopup(popupLines, {
        closeButton: false,
        autoPan: false,
      }).openPopup();

      const boundsPoints: [number, number][] = [
        [origin.lat, origin.lng],
        [destination.lat, destination.lng],
        ...(routePoints ?? []),
      ];
      const bounds = latLngBounds(boundsPoints);
      campusMap.fitBounds(bounds, {
        paddingTopLeft: [32, 118],
        paddingBottomRight: [32, 36],
        maxZoom: 18,
      });
    } else {
      campusMap.setView([origin.lat, origin.lng], 17);
    }
  }, [origin.lat, origin.lng, origin.label, destination, routePoints, routeIsDirect]);

  return (
    <div className="absolute inset-0 isolate">
      <div
        ref={mapRef}
        className="h-full w-full"
        role="region"
        aria-label={
          destination
            ? `島根大学松江キャンパスマップ。目的地は${destination.building}${destination.roomLabel ? ` ${destination.roomLabel}` : ""}です。`
            : "島根大学松江キャンパス周辺地図"
        }
      />
      {isLoading && (
        <p role="status" className="pointer-events-none absolute left-1/2 top-1/2 z-[1000] -translate-x-1/2 rounded-full bg-white px-3 py-2 text-xs shadow">
          地図を読み込み中
        </p>
      )}
    </div>
  );
}
