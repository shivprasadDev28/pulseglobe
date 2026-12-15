# Learn PulseGlobe, file by file

## 1. The big idea

Two free live data sources go into React state. A three.js scene draws them on a 3D sphere. The maths and parsing live in small pure functions that are tested.

## 2. Files

| File | What it's for |
|---|---|
| `src/geo.ts` | lat/lon → x,y,z; language → city; quake size/colour; "5 min ago"; a 60-second rate counter |
| `src/feeds.ts` | fetching USGS earthquakes and connecting to the Wikipedia live stream, plus parsing both |
| `src/Globe.ts` | everything 3D: planet, grid, borders, glow, quake dots, edit pulses, clicks, camera flights |
| `src/App.tsx` | the page: state, panels, lists, details card, wiring data to the globe |
| `src/styles.css` | the observatory look; phone layout under 1100 px |
| `src/geo.test.ts` | 12 tests for the pure logic |

## 3. Key ideas, in order

**Latitude/longitude → 3D (`latLonToVec3`).** Latitude is how far north (−90 to 90), longitude how far east (−180 to 180). Turn both into angles: `phi` from the north pole down, `theta` around the equator. Then `y = cos(phi)` (height), and `x`, `z` come from `sin(phi)` times `cos`/`sin(theta)`. The tests check that the poles land on the y-axis and every point sits exactly on the sphere.

**USGS GeoJSON.** `coordinates` is `[longitude, latitude, depth]`, **longitude first**. This is a classic bug, and there's a test for it.

**Server-Sent Events (`EventSource`).** One HTTP request stays open and the server keeps pushing `data: {...}` lines. It's simpler than WebSockets when data only flows one way, and the browser reconnects automatically. `onerror` sets the status to "reconnecting".

**Filtering the stream (`parseEdit`).** The stream has every change on every Wikimedia site. We keep `type` edit/new, `bot === false`, and domains ending in `.wikipedia.org`. `delta = new length − old length` gives the bytes added or removed.

**Rate counter.** Push `{time, key}`; drop items older than 60 s from the front (`prune`). `count()` = edits in the last minute; `top(5)` tallies keys with a `Map` and sorts them.

**three.js basics (`Globe.ts`).**
- **Scene** (what exists) + **camera** (where we look from) + **renderer** (draws to a `<canvas>`), redrawn every frame with `requestAnimationFrame`.
- **The planet** is a dark sphere. It also blocks lines and dots on the back side, thanks to the *depth buffer*.
- **Graticule and borders** are `LineSegments` built from pairs of points. Borders come from TopoJSON: `mesh()` returns the shared border lines once each.
- **Glow:** a slightly bigger sphere, drawn inside-out with a tiny shader. Brightness = how much the surface faces away from the camera (a fresnel effect).
- **Quakes:** one `InstancedMesh`, so one draw call for hundreds of dots, each with its own matrix (position + size) and colour.
- **Edit pulses:** 90 rings made once and reused (*object pool*). Each frame, scale up and fade out; when finished, hide it so it's free again.
- **OrbitControls:** drag to rotate, scroll to zoom, damping for smoothness. Auto-spin pauses while you drag.
- **Click picking:** project each front-facing quake to screen pixels and pick the nearest within 14 px. "Front-facing" means `point · camera > 1`.
- **Camera flight:** over 0.9 s, blend the direction from the old position to the new one with an ease-out curve, and keep it on a sphere so it doesn't pass through the planet.

**React ↔ three.js (`App.tsx`).**
- The globe is created once in `useEffect(..., [])`. Cleanup calls `dispose()`. In development React runs effects twice to catch leaks, and our cleanup makes that safe.
- `useEffect(() => globe.setQuakes(visible), [visible])` keeps the 3D view in step with state.
- Edits call `globe.pulse()` immediately, but React state (lists and counts) is updated once a second by `setInterval`. That's batching to avoid wasteful re-renders.
- `AbortController` cancels an in-flight fetch if the component unmounts.

## 4. Trade-offs to mention in interviews

- **Edit locations are approximate** (by language) and labelled honestly. Real per-edit location would need IP geolocation of anonymous edits only: a privacy question as well as a cost one.
- **No back end:** free and simple, but there's no history and every visitor opens their own stream. At scale you'd add a small server that connects once and fans out over WebSockets.
- **Bundle is ~250 KB gzipped**, mostly three.js. The fix would be code-splitting or a lighter renderer.

## 5. Explain it back

1. Why does `parseQuakes` read `coordinates[1]` as latitude, and what would the map look like if you swapped them?
2. Why do edit pulses go straight to the globe while the edit list updates only once a second?
3. What does `InstancedMesh` save compared with one mesh per quake?
