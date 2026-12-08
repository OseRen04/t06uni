import type {
  ApiBuilding,
  ApiCatalogCourse,
  ApiPlace,
  ApiRoom,
  ApiTerm,
  GuideStep,
  MapConfigResult,
  MapRouteResult,
  MapSearchResult,
  NewCourse,
} from "../types";

export type ApiTimetableEntry = {
  id: string;
  termId: string;
  catalogId: string | null;
  name: string;
  professor: string;
  day: number;
  period: number;
  building: string;
  floor: number | null;
  roomNumber: string;
  color: string;
};

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/$/, "");
const DEV_USER_STORAGE_KEY = "campus-navi-dev-user-id";

export class ApiClientError extends Error {
  status: number;
  code: string;
  details: Record<string, unknown>;

  constructor(status: number, code: string, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function getDevUserId(): string | null {
  const configured = import.meta.env.VITE_DEV_USER_ID?.trim();
  if (configured) return configured;
  if (!import.meta.env.DEV) return null;
  try {
    const existing = window.localStorage.getItem(DEV_USER_STORAGE_KEY)?.trim();
    if (existing && /^[A-Za-z0-9_-]{1,64}$/.test(existing)) return existing;
    const defaultId = "student-default";
    window.localStorage.setItem(DEV_USER_STORAGE_KEY, defaultId);
    return defaultId;
  } catch {
    return "student-default";
  }
}

function buildUrl(path: string, params?: Record<string, string | number | undefined | null>) {
  const url = new URL(`${API_BASE}${path}`, window.location.origin);
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== "") {
        url.searchParams.set(k, String(v));
      }
    }
  }
  return API_BASE ? url.toString() : `${url.pathname}${url.search}`;
}

async function request<T>(
  path: string,
  options: {
    method?: "GET" | "POST" | "PATCH" | "DELETE";
    params?: Record<string, string | number | undefined | null>;
    body?: unknown;
    signal?: AbortSignal;
    auth?: boolean;
  } = {},
): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (options.auth) {
    const devUser = getDevUserId();
    if (devUser) headers["X-Dev-User-Id"] = devUser;
  }

  let res: Response;
  try {
    res = await fetch(buildUrl(path, options.params), {
      method: options.method ?? "GET",
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: options.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw new ApiClientError(0, "NETWORK_ERROR", "サーバーに接続できませんでした。しばらく待ってから再試行してください。");
  }

  if (res.status === 204) return undefined as T;

  const text = await res.text();
  let json: unknown = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      if (!res.ok) {
        throw new ApiClientError(res.status, "HTTP_ERROR", `通信エラーが発生しました (${res.status})`);
      }
      throw new ApiClientError(res.status, "INVALID_JSON", "サーバーから不正な応答が返りました");
    }
  }

  if (!res.ok) {
    const errObj = (json as { error?: { code?: string; message?: string; details?: Record<string, unknown> } } | null)?.error;
    throw new ApiClientError(
      res.status,
      errObj?.code ?? "HTTP_ERROR",
      errObj?.message ?? `通信エラーが発生しました (${res.status})`,
      errObj?.details ?? {},
    );
  }

  return json as T;
}

export function fetchTerms(signal?: AbortSignal) {
  return request<{ items: ApiTerm[]; current: string | null; nextCursor: string | null }>("/api/v1/terms", {
    params: { limit: 200 },
    signal,
  });
}

export function fetchBuildings(signal?: AbortSignal) {
  return request<{ items: ApiBuilding[]; nextCursor: string | null }>("/api/v1/buildings", {
    params: { limit: 200 },
    signal,
  });
}

export function fetchRooms(buildingId: string, signal?: AbortSignal) {
  return request<{ items: ApiRoom[]; nextCursor: string | null }>("/api/v1/rooms", {
    params: { buildingId, limit: 200 },
    signal,
  });
}

export function searchCatalogApi(
  params: {
    termId: string;
    q?: string;
    professor?: string;
    day?: number | null;
    period?: number | null;
    limit?: number;
    cursor?: string | null;
  },
  signal?: AbortSignal,
) {
  return request<{ items: ApiCatalogCourse[]; nextCursor: string | null }>("/api/v1/catalog", {
    params: {
      termId: params.termId,
      q: params.q?.trim() || undefined,
      professor: params.professor?.trim() || undefined,
      day: params.day ?? undefined,
      period: params.period ?? undefined,
      limit: params.limit ?? 200,
      cursor: params.cursor ?? undefined,
    },
    signal,
  });
}

export function searchPlacesApi(
  params: { q?: string; buildingId?: string; termId?: string },
  signal?: AbortSignal,
) {
  return request<{
    query: { q: string | null; buildingId: string | null; tokens: string[] };
    total: number;
    items: ApiPlace[];
  }>("/api/v1/places", {
    params: {
      q: params.q?.trim() || undefined,
      buildingId: params.buildingId || undefined,
      termId: params.termId || undefined,
    },
    auth: true,
    signal,
  });
}

export function fetchTimetable(termId?: string, signal?: AbortSignal) {
  return request<{ termId: string; entries: ApiTimetableEntry[] }>("/api/v1/me/timetable", {
    params: { termId },
    auth: true,
    signal,
  });
}

export function createTimetableEntry(termId: string, data: NewCourse & { replace?: boolean }) {
  const body = data.catalogId
    ? { termId, catalogId: data.catalogId, ...(data.replace ? { replace: true } : {}) }
    : {
        termId,
        name: data.name,
        professor: data.professor,
        day: data.day,
        period: data.period,
        building: data.building,
        floor: data.floor,
        roomNumber: data.roomNumber,
        ...(data.replace ? { replace: true } : {}),
      };
  return request<{ entry: ApiTimetableEntry; replaced: ApiTimetableEntry | null }>("/api/v1/me/timetable/entries", {
    method: "POST",
    body,
    auth: true,
  });
}

export function updateTimetableEntry(entryId: string, data: NewCourse) {
  return request<ApiTimetableEntry>(`/api/v1/me/timetable/entries/${encodeURIComponent(entryId)}`, {
    method: "PATCH",
    body: {
      name: data.name,
      professor: data.professor,
      day: data.day,
      period: data.period,
      building: data.building,
      floor: data.floor,
      roomNumber: data.roomNumber,
    },
    auth: true,
  });
}

export function deleteTimetableEntry(entryId: string) {
  return request<void>(`/api/v1/me/timetable/entries/${encodeURIComponent(entryId)}`, {
    method: "DELETE",
    auth: true,
  });
}

export function fetchMapConfig(signal?: AbortSignal) {
  return request<MapConfigResult>("/api/v1/map/config", { signal });
}

export function searchMapApi(
  params: { q?: string; buildingId?: string; roomNumber?: string },
  signal?: AbortSignal,
) {
  return request<MapSearchResult>("/api/v1/map/search", {
    params: {
      q: params.q?.trim() || undefined,
      buildingId: params.buildingId?.trim() || undefined,
      roomNumber: params.roomNumber?.trim() || undefined,
    },
    signal,
  });
}

export function fetchMapRouteApi(
  params: { fromLat: number; fromLng: number; toLat: number; toLng: number },
  signal?: AbortSignal,
) {
  return request<MapRouteResult>("/api/v1/map/route", {
    params,
    signal,
  });
}

export function fetchFloorGuideApi(roomId: string, signal?: AbortSignal) {
  return request<{ roomId: string; steps: GuideStep[] }>(`/api/v1/rooms/${encodeURIComponent(roomId)}/guide`, {
    signal,
  });
}
