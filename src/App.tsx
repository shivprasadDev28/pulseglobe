// The page: globe in the middle, a control panel on the left, live lists on the right.

import { useEffect, useMemo, useRef, useState } from "react";
import { connectEdits, fetchQuakes, FeedStatus, Quake, WikiEdit } from "./feeds";
import { LANG_PLACES, langOf, quakeColor, RateCounter, timeAgo } from "./geo";
import { Globe } from "./Globe";

const MAG_FILTERS = [
  { label: "All", min: -10 },
  { label: "2.5+", min: 2.5 },
  { label: "4.5+", min: 4.5 },
];
const REFRESH_MS = 5 * 60_000; // USGS updates the feed every minute; every 5 is plenty

export default function App() {
  const mount = useRef<HTMLDivElement>(null);
  const globe = useRef<Globe | null>(null);

  const [quakes, setQuakes] = useState<Quake[]>([]);
  const [quakeState, setQuakeState] = useState<"loading" | "ok" | "error">("loading");
  const [minMag, setMinMag] = useState(-10);
  const [showQuakes, setShowQuakes] = useState(true);
  const [showEdits, setShowEdits] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);

  const [edits, setEdits] = useState<WikiEdit[]>([]);
  const [editRate, setEditRate] = useState(0);
  const [topLangs, setTopLangs] = useState<[string, number][]>([]);
  const [feed, setFeed] = useState<FeedStatus>("connecting");
  const [, tick] = useState(0); // re-render every few seconds so "12s ago" stays true

  // 1. Create the globe once. Cleanup removes it (React runs effects twice in dev to catch leaks).
  useEffect(() => {
    const g = new Globe(mount.current!);
    g.onPick = setSelected;
    globe.current = g;
    return () => g.dispose();
  }, []);

  // 2. Load quakes now and every 5 minutes.
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const ctrl = new AbortController();
    const load = () =>
      fetchQuakes(ctrl.signal)
        .then((list) => { setQuakes(list); setQuakeState("ok"); })
        .catch((err) => { if (err.name !== "AbortError") setQuakeState((s) => (s === "ok" ? "ok" : "error")); });
    load();
    const t = setInterval(load, REFRESH_MS);
    return () => { ctrl.abort(); clearInterval(t); };
  }, [reload]);

  const visibleQuakes = useMemo(() => quakes.filter((q) => q.mag >= minMag), [quakes, minMag]);
  const selectedQuake = quakes.find((q) => q.id === selected) ?? null;
  const biggest = useMemo(() => quakes.reduce<Quake | null>((b, q) => (!b || q.mag > b.mag ? q : b), null), [quakes]);

  // 3. Keep the globe in step with React state.
  useEffect(() => globe.current?.setQuakes(visibleQuakes), [visibleQuakes]);
  useEffect(() => globe.current?.setLayers(showQuakes, showEdits), [showQuakes, showEdits]);
  useEffect(() => globe.current?.select(selectedQuake), [selectedQuake]);

  // 4. Live Wikipedia edits. Pulses go straight to the globe; the lists update once a second
  //    (re-rendering React 30 times a second for a list nobody can read that fast is waste).
  useEffect(() => {
    const counter = new RateCounter();
    let recent: WikiEdit[] = [];
    const stop = connectEdits((e) => {
      const lang = langOf(e.domain);
      counter.add(lang ?? "other");
      recent = [e, ...recent].slice(0, 14);
      if (lang) globe.current?.pulse(LANG_PLACES[lang][0], LANG_PLACES[lang][1]);
    }, setFeed);
    const flush = setInterval(() => {
      setEdits(recent);
      setEditRate(counter.count());
      setTopLangs(counter.top(5).filter(([k]) => k !== "other"));
      tick((n) => n + 1);
    }, 1000);
    return () => { stop(); clearInterval(flush); };
  }, []);

  const pick = (q: Quake) => {
    setSelected(q.id);
    globe.current?.focus(q.lat, q.lon);
  };

  const topMax = topLangs[0]?.[1] ?? 1;

  return (
    <div className="app">
      <div className="reticle" aria-hidden />
      <div className="globe" ref={mount} aria-label="3D globe. Drag to rotate, scroll to zoom." />

      <header className="title">
        <h1>PulseGlobe</h1>
        <p>The planet, live. Earthquakes from the last 24 hours and Wikipedia being written, right now.</p>
      </header>

      <aside className="left">
        <section className="layer">
          <label className="toggle">
            <input type="checkbox" checked={showQuakes} onChange={(e) => setShowQuakes(e.target.checked)} />
            <span className="swatch quake" />
            Earthquakes
          </label>
          <div className="figures">
            <div><b>{quakeState === "ok" ? quakes.length : "–"}</b><small>in 24 h</small></div>
            <div><b>{biggest ? biggest.mag.toFixed(1) : "–"}</b><small>largest</small></div>
          </div>
          <div className="segments" role="group" aria-label="Minimum magnitude">
            {MAG_FILTERS.map((f) => (
              <button key={f.label} className={minMag === f.min ? "on" : ""} onClick={() => setMinMag(f.min)}>{f.label}</button>
            ))}
          </div>
          {quakeState === "loading" && <p className="note">Loading USGS feed…</p>}
          {quakeState === "error" && (
            <p className="note bad">Couldn't reach USGS. <button className="link" onClick={() => { setQuakeState("loading"); setReload((n) => n + 1); }}>Try again</button></p>
          )}
        </section>

        <section className="layer">
          <label className="toggle">
            <input type="checkbox" checked={showEdits} onChange={(e) => setShowEdits(e.target.checked)} />
            <span className="swatch edit" />
            Wikipedia edits
            <span className={`status ${feed}`}>{feed === "live" ? "live" : feed === "connecting" ? "connecting" : "reconnecting"}</span>
          </label>
          <div className="figures">
            <div><b>{editRate}</b><small>human edits, last 60 s</small></div>
          </div>
          <ol className="langs">
            {topLangs.map(([code, n]) => (
              <li key={code}>
                <span>{LANG_PLACES[code]?.[2] ?? code}</span>
                <i style={{ width: `${(n / topMax) * 100}%` }} />
                <em>{n}</em>
              </li>
            ))}
          </ol>
        </section>
      </aside>

      <aside className="right">
        <h2>Recent earthquakes</h2>
        <ul className="quakes">
          {visibleQuakes.slice(0, 7).map((q) => (
            <li key={q.id}>
              <button className={q.id === selected ? "on" : ""} onClick={() => pick(q)}>
                <b style={{ color: quakeColor(q.mag) }}>{q.mag.toFixed(1)}</b>
                <span>{q.place}</span>
                <time>{timeAgo(q.time)}</time>
              </button>
            </li>
          ))}
          {quakeState === "ok" && !visibleQuakes.length && <li className="note">None at this magnitude today.</li>}
        </ul>

        <h2>Being edited now</h2>
        <ul className="edits">
          {edits.slice(0, 8).map((e) => (
            <li key={e.id}>
              <code>{e.domain.split(".")[0]}</code>
              <a href={e.url} target="_blank" rel="noreferrer">{e.title}</a>
              <em className={e.delta >= 0 ? "plus" : "minus"}>{e.delta >= 0 ? "+" : "−"}{Math.abs(e.delta)}</em>
            </li>
          ))}
          {!edits.length && <li className="note">Waiting for the first edit…</li>}
        </ul>
      </aside>

      {selectedQuake && (
        <div className="card" role="dialog" aria-label="Earthquake details">
          <button className="close" onClick={() => setSelected(null)} aria-label="Close">×</button>
          <div className="mag" style={{ color: quakeColor(selectedQuake.mag) }}>M {selectedQuake.mag.toFixed(1)}</div>
          <div>
            <h3>{selectedQuake.place}</h3>
            <p>
              {timeAgo(selectedQuake.time)} · {selectedQuake.depthKm.toFixed(0)} km deep · {selectedQuake.lat.toFixed(2)}°, {selectedQuake.lon.toFixed(2)}°
              {selectedQuake.tsunami && <strong> · tsunami flag</strong>}
            </p>
            <a href={selectedQuake.url} target="_blank" rel="noreferrer">USGS event page</a>
          </div>
        </div>
      )}

      <footer>
        Drag to rotate · scroll to zoom · click a dot.
        Edits are placed where their language is mainly spoken, not where the editor is.
        Data: <a href="https://earthquake.usgs.gov/" target="_blank" rel="noreferrer">USGS</a>, <a href="https://stream.wikimedia.org/" target="_blank" rel="noreferrer">Wikimedia EventStreams</a>.
      </footer>
    </div>
  );
}
