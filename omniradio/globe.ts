// The globe view: every station in the catalog as a light on a dotted Earth, set where its
// country is. Loaded only once the globe is first shown, with three.js and the land outline
// fetched from a CDN then, so the dial pays nothing for it.
//
// The page hands over what it knows (stations, what's on, the theme's colours, the audio
// level) through `GlobeHost`; the globe calls back `pick` when a station is clicked.
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";

type RGB = number[];
interface Station { name: string; country: string; url: string }
export interface GlobeHost {
  stations: Station[];
  countryName(s: Station): string;
  titles: Record<string, string>;
  /** What's on, and whether it's playing ("stopped" | "loading" | "playing" | "error"). */
  state(): { current: Station; presets: string[]; status: string };
  /** How loud the music is right now, 0..1. */
  level(): number;
  /** The theme's colours: bg, ink and accent as [r, g, b]; rainbow is the lightness of a Prism-like theme's hues, else 0. */
  palette(): { bg: RGB; ink: RGB; accent: RGB; rainbow: number };
  pick(s: Station): void;
}

const LAND_URL = "https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/land-110m.json";
const TOPOJSON_URL = "https://cdn.jsdelivr.net/npm/topojson-client@3.1.0/+esm";

// Where each country's stations gather: [lat, lon], leaning toward where its cities are.
const PLACES: Record<string, [number, number]> = {
  AR: [-34, -62], AT: [47.6, 14.5], AU: [-30, 146], BE: [50.6, 4.6], BG: [42.7, 25.3], BR: [-20, -46], CA: [46, -78],
  CH: [46.8, 8.2], CL: [-33.5, -70.8], CO: [4.6, -74], CZ: [49.8, 15.5], DE: [51, 10.4], DK: [56, 10], EE: [58.8, 25.2],
  ES: [40.2, -3.7], FI: [61.5, 25], FR: [46.6, 2.2], GB: [53, -1.6], GR: [39, 22], HR: [45.3, 16], HU: [47.2, 19.4],
  IE: [53.3, -7.8], IN: [22, 78], IT: [42.8, 12.5], JP: [36, 138.5], KR: [36.5, 127.8], LV: [56.9, 24.6], MX: [21, -101],
  NL: [52.2, 5.4], NZ: [-40, 175], PT: [39.6, -8], RO: [45.9, 25], RS: [44, 20.9], SE: [60, 15], SI: [46.1, 14.8],
  SK: [48.7, 19.7], TR: [39, 34], US: [39, -96], ZA: [-29, 25],
};
const SPREAD = 1.1;   // degrees between a country's stations, laid out in a sunflower

const DEG = Math.PI / 180;
/** A point on the unit sphere; lon 0 faces the camera (+z) when the globe is unturned. */
const onSphere = (lat: number, lon: number, r = 1) =>
  new THREE.Vector3(r * Math.cos(lat * DEG) * Math.sin(lon * DEG), r * Math.sin(lat * DEG), r * Math.cos(lat * DEG) * Math.cos(lon * DEG));

// Round dots that fade toward the globe's rim, so it reads as a ball.
const DOT_VERTEX = /* glsl */ `
  attribute vec3 tint; attribute float size; attribute float alpha;
  uniform float dpr;
  varying vec3 vTint; varying float vAlpha;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vec3 n = normalize(normalMatrix * position);
    float facing = dot(n, normalize(-mv.xyz));
    vTint = tint; vAlpha = alpha * smoothstep(-0.05, 0.45, facing);
    gl_PointSize = size * dpr;
    gl_Position = projectionMatrix * mv;
  }`;
const DOT_FRAGMENT = /* glsl */ `
  varying vec3 vTint; varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    gl_FragColor = vec4(vTint, vAlpha * smoothstep(0.5, 0.36, d));
  }`;
// The ball itself, in the page's background with a breath of the accent round its rim.
const BALL_VERTEX = /* glsl */ `
  varying vec3 vN; varying vec3 vV;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }`;
const BALL_FRAGMENT = /* glsl */ `
  uniform vec3 base; uniform vec3 rim; uniform float rimAlpha;
  varying vec3 vN; varying vec3 vV;
  void main() {
    float f = pow(1.0 - max(dot(vN, vV), 0.0), 3.0);
    gl_FragColor = vec4(mix(base, rim, f * rimAlpha), 1.0);
  }`;
const HALO_FRAGMENT = /* glsl */ `
  uniform vec3 rim; uniform float rimAlpha;
  varying vec3 vN; varying vec3 vV;
  void main() {
    // Seen through the halo's back face: brightest just past the globe's edge, gone at its own.
    float f = pow(clamp(dot(vN, -vV) / 0.47, 0.0, 1.0), 3.0);
    gl_FragColor = vec4(rim, f * rimAlpha * 0.5);
  }`;

const col = (c: RGB) => new THREE.Color(c[0] / 255, c[1] / 255, c[2] / 255);
const mix = (a: RGB, b: RGB, k: number) => a.map((v, i) => v + (b[i] - v) * k);
/** The page's rainbow tint, by longitude instead of the dial's angle. */
function hue(lon: number, l: number, base: RGB): RGB {
  if (!l) return base;
  const h = ((lon + 180 + 320) % 360) / 30, m = 0.9 * Math.min(l, 1 - l);
  return [0, 8, 4].map((n) => { const k = (n + h) % 12; return 255 * (l - m * Math.max(-1, Math.min(k - 3, 9 - k, 1))); });
}

export async function createGlobe(container: HTMLElement, host: GlobeHost) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setClearColor(0x000000, 0);
  container.prepend(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
  const earth = new THREE.Group();
  scene.add(earth);
  const dpr = () => Math.min(2, window.devicePixelRatio || 1);

  // --- the ball, its halo and the land -------------------------------------
  const ballUniforms = { base: { value: new THREE.Color() }, rim: { value: new THREE.Color() }, rimAlpha: { value: 0.35 } };
  earth.add(new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64),
    new THREE.ShaderMaterial({ uniforms: ballUniforms, vertexShader: BALL_VERTEX, fragmentShader: BALL_FRAGMENT })));
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(1.12, 64, 48),
    new THREE.ShaderMaterial({ uniforms: ballUniforms, vertexShader: BALL_VERTEX, fragmentShader: HALO_FRAGMENT,
      side: THREE.BackSide, transparent: true, depthWrite: false })));

  const dotUniforms = { dpr: { value: dpr() } };
  const dotMaterial = () => new THREE.ShaderMaterial({ uniforms: dotUniforms, vertexShader: DOT_VERTEX, fragmentShader: DOT_FRAGMENT, transparent: true, depthWrite: false });

  let land: THREE.Points | null = null;
  void (async () => {
    try {
      const [{ feature }, topo] = await Promise.all([import(TOPOJSON_URL), fetch(LAND_URL).then((r) => r.json())]);
      land = new THREE.Points(landDots(feature(topo, topo.objects.land)), dotMaterial());
      earth.add(land);
      retint = true;
    } catch { /* no land outline offline: the stations still show */ }
  })();

  // --- stations ---------------------------------------------------------------
  const { stations } = host;
  const count = new Map<string, number>();
  const where = stations.map((s) => {
    const [lat0, lon0] = PLACES[s.country] ?? [0, 0];
    const k = count.get(s.country) ?? 0;
    count.set(s.country, k + 1);
    // Sunflower: the first at the centre, each next one a golden angle round and a bit further out.
    const r = SPREAD * Math.sqrt(k), a = k * 2.39996;
    const lat = lat0 + r * Math.sin(a), lon = lon0 + (r * Math.cos(a)) / Math.cos(lat0 * DEG);
    return { lat, lon, at: onSphere(lat, lon, 1.004) };
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(where.flatMap((w) => w.at.toArray()), 3));
  const tint = new THREE.Float32BufferAttribute(new Float32Array(stations.length * 3), 3);
  const size = new THREE.Float32BufferAttribute(new Float32Array(stations.length), 1);
  const alpha = new THREE.Float32BufferAttribute(new Float32Array(stations.length), 1);
  geo.setAttribute("tint", tint); geo.setAttribute("size", size); geo.setAttribute("alpha", alpha);
  const lights = new THREE.Points(geo, dotMaterial());
  lights.renderOrder = 2;
  earth.add(lights);

  // The station that's on sends a beam up out of the globe, as long as the music is loud,
  // and rings ripple out from its foot.
  const beamMat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 1, 8).translate(0, 0.5, 0), beamMat);
  const ripples = [0, 1, 2].map(() => {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.92, 1, 64), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    earth.add(m);
    return m;
  });
  earth.add(beam);

  // --- turning ----------------------------------------------------------------
  // yaw/pitch turn the globe; a station is brought round to face the camera by easing them
  // toward its longitude and latitude. Idle, it drifts slowly west to east.
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  let yaw = 0, pitch = 0.3, yawV = 0, pitchV = 0, zoom = 1;
  let aim: { yaw: number; pitch: number } | null = null;
  let dragging = false, lastInput = 0;
  const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
  function face(i: number, instant = false) {
    const w = where[i];
    const to = { yaw: yaw + wrap(-w.lon * DEG - yaw), pitch: Math.max(-1.1, Math.min(1.1, w.lat * DEG)) };
    if (instant || still.matches) { yaw = to.yaw; pitch = to.pitch; aim = null; } else aim = to;
    yawV = pitchV = 0;
  }

  // --- labels: the station that's on, and the one under the pointer ------------------
  const label = (cls: string) => { const el = document.createElement("div"); el.className = `globe-label ${cls}`; container.append(el); return el; };
  const onLabel = label("on"), hoverLabel = label("hover");
  const fill = (el: HTMLElement, s: Station) => {
    const t = host.titles[s.url];
    const text = `${s.name}\n${host.countryName(s)}${t ? `\n${t}` : ""}`;
    if (el.dataset.text === text) return;
    el.dataset.text = text;
    el.replaceChildren(...text.split("\n").map((line, i) => Object.assign(document.createElement("span"), { textContent: line, className: ["name", "where", "song"][i] })));
  };

  // --- pointer ---------------------------------------------------------------------
  const canvas = renderer.domElement;
  let hover = -1;
  let pointer: { x: number; y: number } | null = null;
  let press: { id: number; x: number; y: number; lx: number; ly: number; moved: boolean } | null = null;
  const v = new THREE.Vector3();
  /** Where station i is on screen, and whether it's on the near side. */
  function screen(i: number) {
    v.copy(where[i].at).applyMatrix4(earth.matrixWorld);
    const front = v.clone().normalize().dot(camera.position.clone().sub(v).normalize()) > 0.08;
    v.project(camera);
    return { x: (v.x + 1) / 2 * canvas.clientWidth, y: (1 - v.y) / 2 * canvas.clientHeight, front };
  }
  function nearest(p: { x: number; y: number }) {
    let best = -1, bestD = 14;
    for (let i = 0; i < where.length; i++) {
      const s = screen(i);
      const d = Math.hypot(s.x - p.x, s.y - p.y);
      if (s.front && d < bestD) { best = i; bestD = d; }
    }
    return best;
  }
  const local = (e: PointerEvent | WheelEvent) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  canvas.addEventListener("pointerdown", (e) => {
    const p = local(e);
    press = { id: e.pointerId, x: p.x, y: p.y, lx: p.x, ly: p.y, moved: false };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", (e) => {
    const p = local(e);
    pointer = p;
    lastInput = performance.now();   // hold still while the pointer's over it, so what's under it stays put
    // A button let go of where we didn't hear it ends the drag.
    if (press && e.pointerType === "mouse" && !e.buttons) { press = null; dragging = false; }
    if (press && e.pointerId === press.id) {
      if (!press.moved && Math.hypot(p.x - press.x, p.y - press.y) > 4) { press.moved = true; dragging = true; aim = null; }
      if (press.moved) {
        // A drag across the globe's width turns it about half way round.
        const k = 2.6 / Math.min(canvas.clientWidth, canvas.clientHeight) / zoom;
        yawV = (p.x - press.lx) * k * 60; pitchV = (p.y - press.ly) * k * 60;
        yaw += (p.x - press.lx) * k; pitch = Math.max(-1.3, Math.min(1.3, pitch + (p.y - press.ly) * k));
        press.lx = p.x; press.ly = p.y;
        lastInput = performance.now();
      }
    }
  });
  const release = (e: PointerEvent) => {
    if (!press || e.pointerId !== press.id) return;
    const wasDrag = press.moved;
    press = null; dragging = false;
    if (wasDrag) return;
    if (e.pointerType === "touch") pointer = local(e);
    const i = pointer ? nearest(pointer) : -1;
    if (i >= 0) host.pick(stations[i]);
    if (e.pointerType === "touch") pointer = null;
  };
  canvas.addEventListener("pointerup", release);
  canvas.addEventListener("pointercancel", (e) => { if (press?.id === e.pointerId) { press = null; dragging = false; } });
  canvas.addEventListener("pointerleave", () => { if (!press) pointer = null; });
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault(); e.stopPropagation();
    zoom = Math.max(0.7, Math.min(4, zoom * Math.exp(-e.deltaY * (e.deltaMode ? 30 : 1) * 0.0015)));
    lastInput = performance.now();
  }, { passive: false });

  // --- frame -----------------------------------------------------------------------------
  let W = 0, H = 0;
  function resize() {
    const r = container.getBoundingClientRect();
    if (r.width === W && r.height === H) return;
    W = r.width; H = r.height;
    renderer.setPixelRatio(dpr()); dotUniforms.dpr.value = dpr();
    renderer.setSize(W, H, false);
    canvas.style.width = W + "px"; canvas.style.height = H + "px";
    camera.aspect = W / Math.max(1, H);
    camera.updateProjectionMatrix();
  }

  let retint = true, palKey = "", focused = "", raf = 0, last = 0, rippleAt = 0;
  const up = new THREE.Vector3(0, 1, 0), zAxis = new THREE.Vector3(0, 0, 1);
  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    resize();
    const dt = Math.min(0.05, (now - (last || now)) / 1000);
    last = now;
    const pal = host.palette();
    const { current, presets, status } = host.state();
    const cur = stations.indexOf(current);
    const live = status === "playing" || status === "loading";

    // A newly tuned station comes round to the front.
    if (current.url !== focused) { face(cur, !focused); focused = current.url; }

    if (aim) {
      const k = 1 - Math.exp(-dt * 4);
      yaw += (aim.yaw - yaw) * k; pitch += (aim.pitch - pitch) * k;
      if (Math.abs(aim.yaw - yaw) + Math.abs(aim.pitch - pitch) < 0.001) aim = null;
    } else if (!dragging) {
      // Let a flung globe coast to a stop, then, after a while untouched, drift.
      yaw += yawV * dt; pitch = Math.max(-1.3, Math.min(1.3, pitch + pitchV * dt));
      const f = Math.exp(-dt * 3); yawV *= f; pitchV *= f;
      if (!still.matches && now - lastInput > 4000) yaw += dt * 0.04;
    }
    earth.rotation.set(pitch, yaw, 0);
    // Fit the globe to the smaller side, leaving room for labels.
    const fit = 1 / (Math.tan((camera.fov * DEG) / 2) * 0.78 * Math.min(1, camera.aspect));
    camera.position.set(0, 0, 1 + fit / zoom);
    camera.lookAt(0, 0, 0);
    earth.updateMatrixWorld();

    // Colours follow the theme.
    const key = JSON.stringify(pal);
    if (key !== palKey || retint) {
      palKey = key;
      ballUniforms.base.value.copy(col(mix(pal.bg, pal.ink, 0.045)));
      ballUniforms.rim.value.copy(col(pal.rainbow ? hue(40, pal.rainbow, pal.accent) : pal.accent));
      if (land) {
        const n = land.geometry.getAttribute("position").count;
        const lt = new Float32Array(n * 3), lc = col(mix(pal.bg, pal.ink, 0.42));
        for (let i = 0; i < n; i++) lc.toArray(lt, i * 3);
        land.geometry.setAttribute("tint", new THREE.BufferAttribute(lt, 3));
      }
      retint = false;
    }

    hover = pointer && !dragging ? nearest(pointer) : -1;
    canvas.style.cursor = dragging ? "grabbing" : hover >= 0 ? "pointer" : "grab";
    const level = host.level();
    const t = now / 1000;
    const c = new THREE.Color();
    for (let i = 0; i < stations.length; i++) {
      const s = stations[i];
      const isCur = i === cur, preset = presets.includes(s.url), hot = i === hover;
      const base = hue(where[i].lon, pal.rainbow, isCur ? pal.accent : pal.ink);
      if (isCur && live) {
        c.copy(col(base));
        size.array[i] = 9 + (status === "playing" ? 6 * level : 2 * Math.sin(t * 6));
        alpha.array[i] = 1;
      } else {
        c.copy(col(mix(pal.bg, base, isCur || hot ? 1 : preset ? 0.9 : 0.62)));
        size.array[i] = hot ? 9 : isCur ? 8 : preset ? 6.5 : 4.2;
        alpha.array[i] = hot || isCur || preset ? 1 : 0.85;
      }
      c.toArray(tint.array, i * 3);
    }
    tint.needsUpdate = size.needsUpdate = alpha.needsUpdate = true;

    // Beam and ripples on the station that's on.
    const at = where[cur].at, normal = at.clone().normalize();
    const accent = col(hue(where[cur].lon, pal.rainbow, pal.accent));
    beam.visible = live;
    if (live) {
      beam.position.copy(at);
      beam.quaternion.setFromUnitVectors(up, normal);
      beam.scale.set(1, status === "playing" ? 0.04 + 0.32 * level : 0.03 + 0.03 * Math.sin(t * 6), 1);
      beamMat.color.copy(accent); beamMat.opacity = 0.85;
    }
    if (status === "playing" && now - rippleAt > 900) rippleAt = now;
    ripples.forEach((m, k) => {
      const age = status === "playing" ? ((now - rippleAt) / 1000 + k * 0.9) / 2.7 : 1;
      m.visible = age < 1;
      if (!m.visible) return;
      m.position.copy(at);
      m.quaternion.setFromUnitVectors(zAxis, normal);
      const r = 0.012 + 0.09 * age;
      m.scale.set(r, r, r);
      const mat = m.material as THREE.MeshBasicMaterial;
      mat.color.copy(accent); mat.opacity = 0.6 * (1 - age) * (1 - age);
    });

    renderer.render(scene, camera);

    // Labels: the one that's on, always (while it's in view), and the one under the pointer.
    const place = (el: HTMLElement, i: number) => {
      const p = screen(i);
      el.hidden = !p.front;
      if (!p.front) return;
      fill(el, stations[i]);
      el.style.transform = `translate(${Math.round(p.x + 12)}px, ${Math.round(p.y - 9)}px)`;
    };
    place(onLabel, cur);
    onLabel.classList.toggle("live", live);
    if (hover >= 0 && hover !== cur) place(hoverLabel, hover); else hoverLabel.hidden = true;
  }

  return {
    /** Starts or stops drawing; a hidden globe costs nothing. */
    show(on: boolean) {
      cancelAnimationFrame(raf); raf = 0;
      if (on) { W = H = 0; last = 0; raf = requestAnimationFrame(frame); }
    },
  };
}

/** Dots spread evenly over the sphere (a Fibonacci lattice), kept where there's land. */
function landDots(land: any) {
  // Rasterise the land, equirectangular, then look each dot up in it.
  const w = 1024, h = 512;
  const cv = document.createElement("canvas");
  cv.width = w; cv.height = h;
  const g = cv.getContext("2d", { willReadFrequently: true })!;
  g.fillStyle = "#fff";
  g.beginPath();
  const polys = land.features.flatMap((f: any) => f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates);
  for (const poly of polys) for (const ring of poly) {
    // A ring that crosses the antimeridian is unwrapped into one piece, then drawn a world
    // to either side as well, so both halves land on the map.
    let prev = 0, shift = 0;
    const flat = ring.map(([lon, lat]: number[], i: number) => {
      if (i && Math.abs(lon + shift - prev) > 180) shift -= 360 * Math.sign(lon + shift - prev);
      prev = lon + shift;
      return [prev, lat];
    });
    for (const off of [-360, 0, 360]) {
      flat.forEach(([lon, lat]: number[], i: number) => {
        const x = ((lon + off + 180) / 360) * w, y = ((90 - lat) / 180) * h;
        if (i) g.lineTo(x, y); else g.moveTo(x, y);
      });
      g.closePath();
    }
  }
  g.fill("evenodd");
  const px = g.getImageData(0, 0, w, h).data;

  const N = 42000, pts: number[] = [], sizes: number[] = [], alphas: number[] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < N; i++) {
    const y = 1 - (2 * (i + 0.5)) / N;
    const lat = Math.asin(y) / DEG;
    const lon = ((((i * golden) / DEG) % 360) + 540) % 360 - 180;
    const x = Math.min(w - 1, Math.floor(((lon + 180) / 360) * w)), yy = Math.min(h - 1, Math.floor(((90 - lat) / 180) * h));
    if (px[(yy * w + x) * 4] < 128) continue;
    pts.push(...onSphere(lat, lon, 1.001).toArray());
    sizes.push(2.1); alphas.push(0.9);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
  geo.setAttribute("tint", new THREE.Float32BufferAttribute(new Float32Array(pts.length), 3));
  geo.setAttribute("size", new THREE.Float32BufferAttribute(sizes, 1));
  geo.setAttribute("alpha", new THREE.Float32BufferAttribute(alphas, 1));
  return geo;
}
