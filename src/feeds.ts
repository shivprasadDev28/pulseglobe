// The two live data sources. Both are free, public, need no key, and allow browser requests (CORS).

export const QUAKES_URL = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson";
export const EDITS_URL = "https://stream.wikimedia.org/v2/stream/recentchange";

export interface Quake {
  id: string;
  lat: number;
  lon: number;
  depthKm: number;
  mag: number;
  place: string;
  time: number; // milliseconds since 1970
  url: string;
  tsunami: boolean;
}

// USGS GeoJSON: coordinates are [longitude, latitude, depth] (longitude first!).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function parseQuakes(geojson: any): Quake[] {
  const list: Quake[] = [];
  for (const f of geojson?.features ?? []) {
    const [lon, lat, depth] = f.geometry?.coordinates ?? [];
    const p = f.properties ?? {};
    if (typeof lat !== "number" || typeof lon !== "number" || typeof p.mag !== "number") continue;
    list.push({
      id: String(f.id),
      lat,
      lon,
      depthKm: typeof depth === "number" ? depth : 0,
      mag: p.mag,
      place: p.place || "Unknown location",
      time: p.time,
      url: p.url,
      tsunami: p.tsunami === 1,
    });
  }
  return list.sort((a, b) => b.time - a.time); // newest first
}

export async function fetchQuakes(signal?: AbortSignal): Promise<Quake[]> {
  const res = await fetch(QUAKES_URL, { signal });
  if (!res.ok) throw new Error(`USGS answered ${res.status}`);
  return parseQuakes(await res.json());
}

export interface WikiEdit {
  id: string;
  domain: string;
  title: string;
  url: string;
  time: number;
  delta: number; // bytes added (+) or removed (-)
  isNew: boolean;
}

// The stream has every change on every Wikimedia wiki, including bots and log entries.
// Keep only human edits and new pages on Wikipedia.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function parseEdit(raw: any): WikiEdit | null {
  if (!raw || (raw.type !== "edit" && raw.type !== "new")) return null;
  if (raw.bot) return null;
  const domain: string = raw.meta?.domain ?? raw.server_name ?? "";
  if (!domain.endsWith(".wikipedia.org")) return null;
  return {
    id: String(raw.meta?.id ?? raw.id),
    domain,
    title: String(raw.title ?? ""),
    url: raw.meta?.uri ?? "",
    time: raw.timestamp ? raw.timestamp * 1000 : Date.now(),
    delta: (raw.length?.new ?? 0) - (raw.length?.old ?? 0),
    isNew: raw.type === "new",
  };
}

export type FeedStatus = "connecting" | "live" | "reconnecting";

// EventSource = Server-Sent Events: one long HTTP response that keeps sending lines.
// The browser reconnects by itself if it drops.
export function connectEdits(onEdit: (e: WikiEdit) => void, onStatus: (s: FeedStatus) => void): () => void {
  const source = new EventSource(EDITS_URL);
  source.onopen = () => onStatus("live");
  source.onerror = () => onStatus("reconnecting");
  source.onmessage = (msg) => {
    try {
      const edit = parseEdit(JSON.parse(msg.data));
      if (edit) onEdit(edit);
    } catch {
      // one malformed message should never stop the feed
    }
  };
  return () => source.close();
}
