# PulseGlobe

**The planet, live.** A 3D globe showing every earthquake from the last 24 hours and Wikipedia being written in real time.

- **Earthquakes** from the USGS feed: dot size and colour show magnitude; click one to fly to it and see its depth, time and USGS page.
- **Wikipedia edits** from Wikimedia's live stream: each human edit sends out a teal pulse at its language's home region, with a running per-language count.
- Filters by magnitude, layer toggles, and a live list of recent quakes and edited articles.
- Works on phones. No account, no API key, no server: ₹0 to run.

> Edits are placed where their language is mainly spoken (German → Berlin), not where the editor is. The stream doesn't include editor locations, and the page says so.

## Run it

```bash
npm install
npm run dev     # http://localhost:5173
npm test        # logic tests
npm run build
```

## How it works

```
USGS GeoJSON (fetch, every 5 min) ──┐
                                    ├─► App.tsx (React state, panels) ──► Globe.ts (three.js)
Wikimedia SSE (EventSource, live) ──┘          ▲                            │
                                              └──── click on a dot ─────────┘
geo.ts: lat/lon → 3D, language → place, colours, 60-second rate counter (pure, tested)
```

## Decisions

- **Plain three.js in a class, not inside React.** The globe redraws 60 times a second; React only calls a few methods (`setQuakes`, `pulse`, `focus`), so the animation never causes React re-renders.
- **InstancedMesh for quakes:** hundreds of dots in one GPU draw call.
- **A pool of 90 reusable rings for edit pulses** instead of creating new objects for each edit.
- **The lists update once a second**, while pulses happen instantly. Nobody reads 30 list updates a second.
- **Click picking in screen space:** the nearest dot within 14 px of the pointer wins, so even small quakes are easy to click.
- **Static site:** both feeds allow browser requests (CORS), so no back end is needed.

## Stack

React 19, TypeScript, Vite, three.js, topojson-client + world-atlas (Natural Earth borders), Vitest. Fonts: Instrument Serif, Instrument Sans, JetBrains Mono.
