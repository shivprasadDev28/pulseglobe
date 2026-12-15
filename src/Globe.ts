// The 3D globe, written with plain three.js (no React inside).
// React only calls a few methods: setQuakes, pulse, select, focus, setLayers.

import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { mesh } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import world from "world-atlas/countries-110m.json";
import type { Quake } from "./feeds";
import { latLonToVec3, quakeColor, quakeSize } from "./geo";

const v3 = (lat: number, lon: number, r = 1) => {
  const p = latLonToVec3(lat, lon, r);
  return new THREE.Vector3(p.x, p.y, p.z);
};

const RING_LIFE_MS = 1700;

export class Globe {
  onPick: (id: string | null) => void = () => {};

  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private quakeMesh: THREE.InstancedMesh | null = null;
  private quakes: Quake[] = [];
  private rings: { mesh: THREE.Mesh; born: number }[] = [];
  private marker: THREE.Mesh;
  private showEdits = true;
  private flight: { from: THREE.Vector3; to: THREE.Vector3; start: number } | null = null;
  private resumeTimer = 0;
  private raf = 0;
  private resize: ResizeObserver;

  constructor(private el: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    el.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
    // Start facing the viewer's own longitude, guessed from their time zone (15° per hour).
    const lon = Math.max(-180, Math.min(180, (-new Date().getTimezoneOffset() / 60) * 15));
    this.camera.position.copy(v3(18, lon, 3.9));

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true; // smooth slow-down after a drag
    this.controls.enablePan = false;
    this.controls.minDistance = 1.5;
    this.controls.maxDistance = 6;
    this.controls.rotateSpeed = 0.5;
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 0.35;
    // Pause the slow spin while someone is dragging, resume 5 seconds after they let go.
    this.controls.addEventListener("start", () => { this.controls.autoRotate = false; clearTimeout(this.resumeTimer); });
    this.controls.addEventListener("end", () => { this.resumeTimer = window.setTimeout(() => (this.controls.autoRotate = true), 5000); });

    this.buildPlanet();

    // Highlight ring for the selected quake.
    this.marker = new THREE.Mesh(
      new THREE.RingGeometry(0.82, 1, 48),
      new THREE.MeshBasicMaterial({ color: 0xffd7a8, transparent: true, side: THREE.DoubleSide, depthWrite: false }),
    );
    this.marker.visible = false;
    this.scene.add(this.marker);

    // A fixed pool of rings for edit pulses: reusing them avoids creating garbage 30 times a second.
    const ringGeo = new THREE.RingGeometry(0.72, 1, 32);
    for (let i = 0; i < 90; i++) {
      const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0x3fd0bf, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
      m.visible = false;
      this.scene.add(m);
      this.rings.push({ mesh: m, born: 0 });
    }

    this.listen();
    this.resize = new ResizeObserver(() => this.fit());
    this.resize.observe(el);
    this.fit();
    this.raf = requestAnimationFrame(this.frame);
  }

  private buildPlanet() {
    // The dark ball. It also hides everything on the far side (depth buffer).
    this.scene.add(new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), new THREE.MeshBasicMaterial({ color: 0x0a0f14 })));

    // Graticule: a line every 15° of latitude and longitude, like an old star chart.
    const grid: number[] = [];
    const push = (a: THREE.Vector3, b: THREE.Vector3) => grid.push(a.x, a.y, a.z, b.x, b.y, b.z);
    for (let lat = -75; lat <= 75; lat += 15) for (let lon = -180; lon < 180; lon += 3) push(v3(lat, lon, 1.001), v3(lat, lon + 3, 1.001));
    for (let lon = -180; lon < 180; lon += 15) for (let lat = -90; lat < 90; lat += 3) push(v3(lat, lon, 1.001), v3(lat + 3, lon, 1.001));
    this.scene.add(this.lines(grid, 0x1c2a33, 0.9));

    // Country borders from Natural Earth data (world-atlas), turned from TopoJSON into line segments.
    const topo = world as unknown as Topology<{ countries: GeometryCollection }>;
    const borders = mesh(topo, topo.objects.countries);
    const seg: number[] = [];
    for (const line of borders.coordinates) {
      for (let i = 1; i < line.length; i++) {
        const a = v3(line[i - 1][1], line[i - 1][0], 1.002), b = v3(line[i][1], line[i][0], 1.002);
        seg.push(a.x, a.y, a.z, b.x, b.y, b.z);
      }
    }
    this.scene.add(this.lines(seg, 0x5d7584, 0.75));

    // Soft glow around the edge: brighter where the surface turns away from us (a "fresnel" effect).
    const glow = new THREE.ShaderMaterial({
      uniforms: { color: { value: new THREE.Color(0x2f7f86) } },
      vertexShader: `varying vec3 vN; void main(){ vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform vec3 color; varying vec3 vN; void main(){ float k = pow(0.62 - dot(vN, vec3(0.0,0.0,1.0)), 3.0); gl_FragColor = vec4(color * k, 1.0); }`,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    });
    this.scene.add(new THREE.Mesh(new THREE.SphereGeometry(1.13, 64, 48), glow));
  }

  private lines(points: number[], color: number, opacity: number) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
    return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color, transparent: true, opacity }));
  }

  // One InstancedMesh draws every quake in a single GPU call.
  setQuakes(list: Quake[]) {
    this.quakes = list;
    if (this.quakeMesh) {
      this.scene.remove(this.quakeMesh);
      this.quakeMesh.geometry.dispose();
      (this.quakeMesh.material as THREE.Material).dispose();
    }
    const visible = this.quakeMesh?.visible ?? true;
    this.quakeMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 10), new THREE.MeshBasicMaterial(), Math.max(1, list.length));
    this.quakeMesh.count = list.length;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    list.forEach((quake, i) => {
      const r = quakeSize(quake.mag);
      m.compose(v3(quake.lat, quake.lon, 1.002), q, s.set(r, r, r));
      this.quakeMesh!.setMatrixAt(i, m);
      this.quakeMesh!.setColorAt(i, new THREE.Color(quakeColor(quake.mag)));
    });
    this.quakeMesh.visible = visible;
    this.scene.add(this.quakeMesh);
  }

  setLayers(quakes: boolean, edits: boolean) {
    if (this.quakeMesh) this.quakeMesh.visible = quakes;
    this.showEdits = edits;
  }

  // A teal ring that grows and fades at the edit's language home.
  pulse(lat: number, lon: number) {
    if (!this.showEdits || document.hidden) return;
    const free = this.rings.find((r) => !r.mesh.visible);
    if (!free) return; // pool full: skip rather than slow down
    // Small random offset so edits in the same language don't stack into one dot.
    const p = v3(lat + (Math.random() - 0.5) * 3, lon + (Math.random() - 0.5) * 3, 1.004);
    free.mesh.position.copy(p);
    free.mesh.lookAt(p.clone().multiplyScalar(2)); // face outward from the centre
    free.mesh.visible = true;
    free.born = performance.now();
  }

  select(quake: Quake | null) {
    this.marker.visible = !!quake;
    if (!quake) return;
    const p = v3(quake.lat, quake.lon, 1.005);
    this.marker.position.copy(p);
    this.marker.lookAt(p.clone().multiplyScalar(2));
  }

  // Fly the camera to look straight at a place.
  focus(lat: number, lon: number) {
    this.controls.autoRotate = false;
    clearTimeout(this.resumeTimer);
    const dist = Math.min(this.camera.position.length(), 3.0);
    this.flight = { from: this.camera.position.clone(), to: v3(lat, lon, dist), start: performance.now() };
  }

  // Clicking: instead of ray-casting tiny spheres, find the quake whose dot is nearest the pointer on screen.
  private nearest(clientX: number, clientY: number): Quake | null {
    if (!this.quakeMesh?.visible) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const camDir = this.camera.position.clone();
    let best: Quake | null = null, bestD = 14; // pixels
    for (const quake of this.quakes) {
      const p = v3(quake.lat, quake.lon);
      if (p.dot(camDir) < 1) continue; // on the far side of the planet
      p.project(this.camera);
      const x = ((p.x + 1) / 2) * rect.width + rect.left, y = ((1 - p.y) / 2) * rect.height + rect.top;
      const d = Math.hypot(x - clientX, y - clientY);
      if (d < bestD) { bestD = d; best = quake; }
    }
    return best;
  }

  private listen() {
    const c = this.renderer.domElement;
    let down = { x: 0, y: 0 };
    c.addEventListener("pointerdown", (e) => (down = { x: e.clientX, y: e.clientY }));
    c.addEventListener("pointerup", (e) => {
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return; // that was a drag, not a click
      this.onPick(this.nearest(e.clientX, e.clientY)?.id ?? null);
    });
    c.addEventListener("pointermove", (e) => {
      if (e.buttons) return;
      c.style.cursor = this.nearest(e.clientX, e.clientY) ? "pointer" : "grab";
    });
  }

  private fit() {
    const w = this.el.clientWidth, h = this.el.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private frame = (now: number) => {
    if (this.flight) {
      const t = Math.min(1, (now - this.flight.start) / 900);
      const ease = 1 - (1 - t) ** 3;
      // Move along the surface of a sphere (slerp-like), not through the planet.
      const len = THREE.MathUtils.lerp(this.flight.from.length(), this.flight.to.length(), ease);
      this.camera.position.copy(this.flight.from).normalize().lerp(this.flight.to.clone().normalize(), ease).normalize().multiplyScalar(len);
      if (t === 1) this.flight = null;
    }
    this.controls.update();

    for (const r of this.rings) {
      if (!r.mesh.visible) continue;
      const t = (now - r.born) / RING_LIFE_MS;
      if (t >= 1) { r.mesh.visible = false; continue; }
      const s = 0.008 + 0.05 * t;
      r.mesh.scale.set(s, s, s);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) ** 1.5;
    }
    if (this.marker.visible) {
      const s = 0.03 + 0.008 * Math.sin(now / 250);
      this.marker.scale.set(s, s, s);
    }
    this.renderer.render(this.scene, this.camera);
    this.raf = requestAnimationFrame(this.frame);
  };

  dispose() {
    cancelAnimationFrame(this.raf);
    clearTimeout(this.resumeTimer);
    this.resize.disconnect();
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
