export type Semester = "前期" | "後期";

export type Course = {
  id: string;
  termId?: string;
  catalogId?: string | null;
  name: string;
  semester: Semester;
  building: string;
  floor: number | null;
  roomNumber: string;
  professor: string;
  period: number; // 1–5
  day: number;    // 0=Mon … 4=Fri
  color: string;
};

export type NewCourse = Omit<Course, "id" | "color" | "semester" | "termId">;

// キャンパスマップ・フロアマップの行き先。
// 時間割の講義から開くときも、キャンパス自由検索から開くときもこの形で渡す
export type Destination = {
  building: string;
  floor?: number | null;
  roomNumber?: string;
  roomId?: string | null;
};

export type ApiTerm = {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
};

export type ApiBuilding = {
  id: string;
  order: number;
  x: number | null;
  y: number | null;
  w: number | null;
  h: number | null;
  labelX: number | null;
  labelY: number | null;
  pinX: number | null;
  pinY: number | null;
  door: { x: number; y: number } | null;
  access: { x: number; y: number } | null;
  hasClassrooms: boolean;
};

export type ApiRoom = {
  id: string;
  buildingId: string;
  floor: number | null;
  roomNumber: string;
};

export type ApiCatalogCourse = {
  id: string;
  termId: string;
  name: string;
  professor: string;
  day: number;
  period: number;
  building: string;
  floor: number | null;
  roomNumber: string;
};

export type ApiUsedBy = {
  entryId: string;
  name: string;
  day: number;
  period: number;
};

export type ApiPlace =
  | {
      kind: "building";
      key: string;
      title: string;
      buildingId: string;
    }
  | {
      kind: "room";
      key: string;
      roomId: string | null;
      title: string;
      buildingId: string;
      floor: number | null;
      roomNumber: string;
      usedBy?: ApiUsedBy[];
    };

export type GeoPoint = {
  lat: number;
  lng: number;
  source: "osm" | "geoapify" | "nominatim";
};

export type MapPlaceItem = {
  kind: "building" | "room";
  key: string;
  title: string;
  buildingId: string;
  roomId: string | null;
  floor: number | null;
  roomNumber: string | null;
  location: GeoPoint | null;
};

export type MapMatchedPlace = MapPlaceItem & {
  roomsInBuilding: { id: string; floor: number | null; roomNumber: string; title: string }[];
};

export type MapSearchResult = {
  query: { q: string | null; buildingId: string | null; roomNumber: string | null; tokens: string[] };
  origin: { name: string; lat: number; lng: number };
  matched: MapMatchedPlace | null;
  total: number;
  items: MapPlaceItem[];
};

export type MapRouteResult = {
  points: [number, number][];
  distanceMeters: number;
  durationMinutes: number;
  source: "geoapify" | "osrm" | "direct";
};

export type MapConfigResult = {
  enabled: boolean;
  defaultCenter?: { lat: number; lng: number };
  defaultOrigin?: { name: string; lat: number; lng: number };
};

export type GuideStep = {
  order: number;
  title: string;
  description: string;
  photoUrl: string;
  position: { x: number; y: number };
};
