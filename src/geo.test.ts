import { describe, expect, it } from "vitest";
import { langOf, latLonToVec3, quakeSize, RateCounter, timeAgo } from "./geo";
import { parseEdit, parseQuakes } from "./feeds";

const close = (a: number, b: number) => expect(a).toBeCloseTo(b, 6);

describe("latLonToVec3", () => {
  it("puts the poles on the y axis", () => {
    const n = latLonToVec3(90, 0);
    close(n.y, 1);
    close(latLonToVec3(-90, 0).y, -1);
  });
  it("puts lat 0, lon 0 on +x", () => {
    const p = latLonToVec3(0, 0);
    close(p.x, 1); close(p.y, 0); close(p.z, 0);
  });
  it("always lands on the sphere", () => {
    for (const [lat, lon] of [[17.4, 78.5], [-33.9, 18.4], [64, -22]]) {
      const p = latLonToVec3(lat, lon, 2);
      close(Math.hypot(p.x, p.y, p.z), 2);
    }
  });
});

describe("langOf", () => {
  it("reads the language from the domain", () => {
    expect(langOf("de.wikipedia.org")).toBe("de");
    expect(langOf("te.wikipedia.org")).toBe("te");
  });
  it("falls back to the base language", () => expect(langOf("zh-yue.wikipedia.org")).toBe("zh"));
  it("ignores other wikis and unknown languages", () => {
    expect(langOf("commons.wikimedia.org")).toBeNull();
    expect(langOf("xx.wikipedia.org")).toBeNull();
  });
});

describe("quakes", () => {
  it("bigger magnitude means a bigger dot", () => expect(quakeSize(6)).toBeGreaterThan(quakeSize(2)));
  it("parses USGS GeoJSON (longitude comes first) and skips broken rows", () => {
    const list = parseQuakes({
      features: [
        { id: "a", geometry: { coordinates: [-118.4, 33.9, 10] }, properties: { mag: 1.7, place: "LA", time: 1, url: "u" } },
        { id: "b", geometry: { coordinates: [140, 35, 30] }, properties: { mag: 5.1, place: "Japan", time: 2, url: "u", tsunami: 1 } },
        { id: "c", geometry: { coordinates: [0, 0, 0] }, properties: { mag: null, time: 3 } },
      ],
    });
    expect(list.map((q) => q.id)).toEqual(["b", "a"]); // newest first, broken one dropped
    expect(list[1].lat).toBe(33.9);
    expect(list[0].tsunami).toBe(true);
  });
});

describe("parseEdit", () => {
  const base = { type: "edit", bot: false, title: "Hyderabad", meta: { domain: "en.wikipedia.org", uri: "x", id: "1" }, length: { old: 100, new: 140 } };
  it("keeps human Wikipedia edits", () => expect(parseEdit(base)?.delta).toBe(40));
  it("drops bots, logs and other wikis", () => {
    expect(parseEdit({ ...base, bot: true })).toBeNull();
    expect(parseEdit({ ...base, type: "log" })).toBeNull();
    expect(parseEdit({ ...base, meta: { ...base.meta, domain: "www.wikidata.org" } })).toBeNull();
  });
});

describe("RateCounter", () => {
  it("counts only the last minute and ranks keys", () => {
    const c = new RateCounter(60_000);
    c.add("en", 0); c.add("de", 30_000); c.add("en", 50_000); c.add("en", 70_000);
    expect(c.count(70_000)).toBe(3); // the event at t=0 has expired
    expect(c.top(1, 70_000)).toEqual([["en", 2]]);
  });
});

describe("timeAgo", () => {
  it("formats seconds, minutes and hours", () => {
    expect(timeAgo(0, 5_000)).toBe("5s ago");
    expect(timeAgo(0, 5 * 60_000)).toBe("5 min ago");
    expect(timeAgo(0, 3 * 3_600_000)).toBe("3 h ago");
  });
});
