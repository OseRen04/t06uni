import { useCallback, useEffect, useState } from "react";
import { CAMPUS_GEO, geoToMap, type Point } from "../data/campus";

export type LocationStatus =
  | "loading"       // 取得中
  | "ok"            // GPS の現在地を取得できている
  | "outside"       // キャンパスの外にいる
  | "denied"        // 位置情報が許可されていない
  | "unconfigured"  // キャンパスの緯度経度(CAMPUS_GEO)が未設定
  | "error";

// 方角センサーの状態。iPhone の Safari はボタンを押して許可を求める必要がある
export type HeadingPermission = "unneeded" | "prompt" | "granted" | "denied";

export type LatLng = { lat: number; lng: number };

export type CampusLocation = {
  status: LocationStatus;
  point: Point | null;          // 構内案内図 SVG 座標での現在地
  geoCoords: LatLng | null;     // 実際の GPS 緯度経度(キャンパス周辺にいるとき)
  isNearCampus: boolean;        // 島根大学松江キャンパス周辺(約 2km 以内)にいるか
  heading: number | null;       // 向いている方角(北 = 0°、時計回り)。取れない端末では null
  headingPermission: HeadingPermission;
  requestHeading: () => void;
};

// 島根大学松江キャンパスの中心座標
const SHIMANE_CAMPUS_CENTER: LatLng = { lat: 35.4863, lng: 133.0683 };
const NEAR_CAMPUS_METERS = 2500;

function distanceMeters(a: LatLng, b: LatLng) {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

type IOSOrientationEvent = DeviceOrientationEvent & { webkitCompassHeading?: number };
type OrientationEventCtor = typeof DeviceOrientationEvent & { requestPermission?: () => Promise<"granted" | "denied"> };

// PC のブラウザにも requestPermission があるが方角センサーはないので、タッチ端末だけを対象にする
const needsOrientationPermission = () =>
  typeof DeviceOrientationEvent !== "undefined" &&
  navigator.maxTouchPoints > 0 &&
  typeof (DeviceOrientationEvent as OrientationEventCtor).requestPermission === "function";

/** GPS の現在地と端末の向きを返す(ブラウザの Geolocation API と方角センサーを使う) */
export function useCampusLocation(): CampusLocation {
  const [status, setStatus] = useState<LocationStatus>("loading");
  const [point, setPoint] = useState<Point | null>(null);
  const [geoCoords, setGeoCoords] = useState<LatLng | null>(null);
  const [isNearCampus, setIsNearCampus] = useState(false);
  const [heading, setHeading] = useState<number | null>(null);
  const [headingPermission, setHeadingPermission] = useState<HeadingPermission>(
    needsOrientationPermission() ? "prompt" : "unneeded",
  );

  // 現在地(実地図用に実際の GPS 座標も取得する)
  useEffect(() => {
    if (!("geolocation" in navigator)) {
      setStatus("error");
      return;
    }
    const id = navigator.geolocation.watchPosition(
      pos => {
        const coords: LatLng = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        const near = distanceMeters(coords, SHIMANE_CAMPUS_CENTER) <= NEAR_CAMPUS_METERS;
        setGeoCoords(coords);
        setIsNearCampus(near);
        if (CAMPUS_GEO) {
          const p = geoToMap(coords.lat, coords.lng, CAMPUS_GEO);
          setPoint(p);
          setStatus(p ? "ok" : "outside");
        } else {
          setPoint(null);
          setStatus(near ? "ok" : "outside");
        }
      },
      err => setStatus(err.code === err.PERMISSION_DENIED ? "denied" : "error"),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, []);

  // 方角(スマホのみ。PC のブラウザではイベントが来ないので null のまま)
  useEffect(() => {
    if (headingPermission === "prompt" || headingPermission === "denied") return;

    const onIOS = (e: Event) => {
      const h = (e as IOSOrientationEvent).webkitCompassHeading;
      if (typeof h === "number") setHeading(h);
    };
    const onAbsolute = (e: Event) => {
      const { alpha, absolute } = e as DeviceOrientationEvent;
      // alpha は反時計回りの角度なので、北 = 0°・時計回りに変換する
      if (absolute && alpha !== null) setHeading((360 - alpha) % 360);
    };
    window.addEventListener("deviceorientation", onIOS);
    window.addEventListener("deviceorientationabsolute", onAbsolute);
    return () => {
      window.removeEventListener("deviceorientation", onIOS);
      window.removeEventListener("deviceorientationabsolute", onAbsolute);
    };
  }, [headingPermission]);

  // iPhone の Safari では、ユーザーのタップから呼ばないと許可ダイアログが出ない
  const requestHeading = useCallback(() => {
    const ctor = DeviceOrientationEvent as OrientationEventCtor;
    ctor.requestPermission?.()
      .then(r => setHeadingPermission(r === "granted" ? "granted" : "denied"))
      .catch(() => setHeadingPermission("denied"));
  }, []);

  return { status, point, geoCoords, isNearCampus, heading, headingPermission, requestHeading };
}
