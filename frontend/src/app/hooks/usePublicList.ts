import { useEffect, useState } from "react";
import { hosted } from "../data/hosted";

// A public API can return a single result or a cursor-paginated list.
export async function readItems<T>(path: string, signal: AbortSignal): Promise<T[]> {
  const url = new URL("/api/v1/" + path, window.location.origin);
  const items: T[] = [];
  do {
    const response = await fetch(url, { signal, headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error(String(response.status));
    const page = await response.json();
    if (!Array.isArray(page.items)) throw new Error("Invalid response");
    items.push(...page.items);
    if (!page.nextCursor) return items;
    url.searchParams.set("cursor", page.nextCursor);
  } while (!signal.aborted);
  throw new DOMException("Aborted", "AbortError");
}

export function usePublicList<T>(path: string | null) {
  const [result, setResult] = useState<{ path: string; items: T[]; error: boolean }>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!hosted || !path) return;
    const controller = new AbortController();
    readItems<T>(path, controller.signal)
      .then(items => { if (!controller.signal.aborted) setResult({ path, items, error: false }); })
      .catch(() => { if (!controller.signal.aborted) setResult({ path, items: [], error: true }); });
    return () => controller.abort();
  }, [path, attempt]);
  const current = result?.path === path ? result : undefined;
  return {
    items: current?.items ?? [],
    loading: hosted && !!path && !current,
    error: current?.error ?? false,
    retry: () => { setResult(undefined); setAttempt(n => n + 1); },
  };
}
