// Pure helpers: map maths, where each Wikipedia language "lives", colours and counters.
// Nothing here touches the screen, so all of it is unit tested.

export interface Vec3 { x: number; y: number; z: number }

// Latitude/longitude (degrees) → a point on a sphere of radius r.
// y is up (north pole at y = r); longitude 0 faces +x.
export function latLonToVec3(lat: number, lon: number, r = 1): Vec3 {
  const phi = ((90 - lat) * Math.PI) / 180; // angle down from the north pole
  const theta = ((lon + 180) * Math.PI) / 180; // angle around the equator
  return {
    x: -r * Math.sin(phi) * Math.cos(theta),
    y: r * Math.cos(phi),
    z: r * Math.sin(phi) * Math.sin(theta),
  };
}

// Wikipedia edits carry no location. We place each one at a city where its language is
// mainly spoken. The UI says so plainly: this is "where the language lives", not the editor.
export const LANG_PLACES: Record<string, [lat: number, lon: number, name: string]> = {
  en: [51.51, -0.13, "English"], de: [52.52, 13.4, "German"], fr: [48.86, 2.35, "French"],
  es: [40.42, -3.7, "Spanish"], it: [41.9, 12.5, "Italian"], ru: [55.76, 37.62, "Russian"],
  ja: [35.68, 139.69, "Japanese"], zh: [39.9, 116.4, "Chinese"], pt: [-23.55, -46.63, "Portuguese"],
  pl: [52.23, 21.01, "Polish"], nl: [52.37, 4.9, "Dutch"], sv: [59.33, 18.07, "Swedish"],
  uk: [50.45, 30.52, "Ukrainian"], ar: [30.04, 31.24, "Arabic"], arz: [30.04, 31.24, "Egyptian Arabic"],
  fa: [35.69, 51.39, "Persian"], he: [31.77, 35.21, "Hebrew"], tr: [39.93, 32.86, "Turkish"],
  ko: [37.57, 126.98, "Korean"], vi: [21.03, 105.85, "Vietnamese"], id: [-6.2, 106.85, "Indonesian"],
  hi: [28.61, 77.21, "Hindi"], bn: [23.81, 90.41, "Bengali"], ur: [33.68, 73.05, "Urdu"],
  ta: [13.08, 80.27, "Tamil"], te: [17.39, 78.49, "Telugu"], ml: [8.52, 76.94, "Malayalam"],
  mr: [19.08, 72.88, "Marathi"], kn: [12.97, 77.59, "Kannada"], gu: [23.02, 72.57, "Gujarati"],
  pa: [31.63, 74.87, "Punjabi"], ne: [27.72, 85.32, "Nepali"], si: [6.93, 79.86, "Sinhala"],
  th: [13.76, 100.5, "Thai"], my: [16.84, 96.17, "Burmese"], km: [11.56, 104.93, "Khmer"],
  ms: [3.14, 101.69, "Malay"], tl: [14.6, 120.98, "Tagalog"], ceb: [10.32, 123.89, "Cebuano"],
  fi: [60.17, 24.94, "Finnish"], no: [59.91, 10.75, "Norwegian"], da: [55.68, 12.57, "Danish"],
  is: [64.15, -21.94, "Icelandic"], et: [59.44, 24.75, "Estonian"], lv: [56.95, 24.11, "Latvian"],
  lt: [54.69, 25.28, "Lithuanian"], cs: [50.08, 14.44, "Czech"], sk: [48.15, 17.11, "Slovak"],
  hu: [47.5, 19.04, "Hungarian"], ro: [44.43, 26.1, "Romanian"], bg: [42.7, 23.32, "Bulgarian"],
  sr: [44.79, 20.45, "Serbian"], hr: [45.81, 15.98, "Croatian"], sl: [46.06, 14.51, "Slovene"],
  el: [37.98, 23.73, "Greek"], ca: [41.39, 2.17, "Catalan"], eu: [43.26, -2.93, "Basque"],
  ga: [53.35, -6.26, "Irish"], cy: [51.48, -3.18, "Welsh"], hy: [40.18, 44.51, "Armenian"],
  ka: [41.72, 44.79, "Georgian"], az: [40.41, 49.87, "Azerbaijani"], kk: [51.17, 71.45, "Kazakh"],
  uz: [41.3, 69.24, "Uzbek"], sw: [-1.29, 36.82, "Swahili"], am: [9.03, 38.74, "Amharic"],
  yo: [6.52, 3.38, "Yoruba"], ha: [12.0, 8.52, "Hausa"], zu: [-29.86, 31.02, "Zulu"],
  af: [-33.92, 18.42, "Afrikaans"],
};

// "de.wikipedia.org" → "de"; "zh-yue.wikipedia.org" → "zh" when "zh-yue" isn't listed.
export function langOf(domain: string): string | null {
  if (!domain.endsWith(".wikipedia.org")) return null;
  const code = domain.split(".")[0];
  if (LANG_PLACES[code]) return code;
  const base = code.split("-")[0];
  return LANG_PLACES[base] ? base : null;
}

// Bigger quakes: bigger and hotter dots. Magnitude is logarithmic, so size grows faster than linearly.
export function quakeSize(mag: number): number {
  return 0.004 + 0.0022 * Math.max(0, mag) ** 1.35;
}

export function quakeColor(mag: number): string {
  if (mag >= 5) return "#ff4f45";
  if (mag >= 4) return "#ff7a3a";
  if (mag >= 2.5) return "#ffa64d";
  return "#c98a4b";
}

export function timeAgo(ms: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return `${h} h ago`;
}

// Counts events in a sliding 60-second window. Old timestamps are dropped from the front.
export class RateCounter {
  private events: { t: number; key: string }[] = [];
  constructor(private windowMs = 60_000) {}

  add(key: string, now = Date.now()) {
    this.events.push({ t: now, key });
    this.prune(now);
  }

  private prune(now: number) {
    while (this.events.length && now - this.events[0].t > this.windowMs) this.events.shift();
  }

  count(now = Date.now()): number {
    this.prune(now);
    return this.events.length;
  }

  top(n: number, now = Date.now()): [string, number][] {
    this.prune(now);
    const tally = new Map<string, number>();
    for (const e of this.events) tally.set(e.key, (tally.get(e.key) ?? 0) + 1);
    return [...tally.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
  }
}
