// Interactive visual abstract: the placed memory grid, the cameras, one target ray,
// and the reader bias that ray induces over the 500 cells.
import { Grid, IMAGE, patchRay, pixelRay, readerBias, loadJSON, cssVar } from "./geometry.js";

const SCENE = 20410, CONTEXT = [0, 1], TARGET = 2, PAPER_MARGIN = 1.125;
const ROWS = IMAGE.height / IMAGE.patch, COLS = IMAGE.width / IMAGE.patch;

export async function initExplorer() {
  const [index, scene] = await Promise.all([
    loadJSON("demo/scenes/index.json"),
    loadJSON(`demo/scenes/${SCENE}/scene.json`),
  ]);
  const grid = new Grid(index.grid);
  const canvas = document.getElementById("explorer-canvas");
  const map = document.getElementById("explorer-map");
  const picker = document.getElementById("patch-picker");
  const box = document.getElementById("patch-box");
  const slider = document.getElementById("margin-slider");
  const marginOut = document.getElementById("margin-value");
  const marginNote = document.getElementById("margin-note");
  const layers = document.getElementById("layer-buttons");
  document.getElementById("explorer-image").src = `demo/scenes/${SCENE}/view_${TARGET}.png`;

  const state = {
    yaw: -0.95, pitch: 0.52, patch: [9, 16], margin: PAPER_MARGIN, layer: -1,
    spinning: !matchMedia("(prefers-reduced-motion: reduce)").matches, bias: null, ray: null,
    touring: !matchMedia("(prefers-reduced-motion: reduce)").matches,
  };
  const cam = (view) => ({ K: scene.intrinsics[view], T: scene.transforms_wc[view] });

  // ---- controls ----
  slider.max = 1000;
  const toMargin = (s) => {
    if (s >= 990) return Infinity;
    const m = 40 * (s / 1000) ** 2;
    return Math.abs(m - PAPER_MARGIN) < 0.12 ? PAPER_MARGIN : m;
  };
  slider.value = Math.round(1000 * Math.sqrt(PAPER_MARGIN / 40));
  slider.addEventListener("input", () => { state.margin = toMargin(+slider.value); update(); });

  ["all", 1, 2, 3, 4, 5].forEach((name, i) => {
    const button = document.createElement("button");
    button.textContent = name === "all" ? "max" : `z${name}`;
    button.title = name === "all" ? "Strongest cell in each column" : `Layer ${name} of 5 (1 = floor)`;
    button.classList.toggle("on", i === 0);
    button.addEventListener("click", () => {
      state.layer = i - 1;
      [...layers.children].forEach((b) => b.classList.toggle("on", b === button));
      drawMap();
    });
    layers.append(button);
  });

  const pick = (event) => {
    const rect = picker.getBoundingClientRect();
    const point = event.touches ? event.touches[0] : event;
    const col = Math.min(COLS - 1, Math.max(0, Math.floor(((point.clientX - rect.left) / rect.width) * COLS)));
    const row = Math.min(ROWS - 1, Math.max(0, Math.floor(((point.clientY - rect.top) / rect.height) * ROWS)));
    state.patch = [row, col];
    update();
  };
  const takeOver = (event) => {
    state.touring = false;
    document.getElementById("tour-note").textContent = "";
    picker.classList.add("live");
    pick(event);
  };
  picker.addEventListener("pointermove", takeOver);
  picker.addEventListener("pointerdown", takeOver);

  let drag = null;
  canvas.addEventListener("pointerdown", (e) => { drag = [e.clientX, e.clientY]; state.spinning = false; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener("pointermove", (e) => {
    if (!drag) return;
    state.yaw -= (e.clientX - drag[0]) * 0.008;
    state.pitch = Math.min(1.45, Math.max(0.12, state.pitch + (e.clientY - drag[1]) * 0.006));
    drag = [e.clientX, e.clientY];
    draw();
  });
  canvas.addEventListener("pointerup", () => { drag = null; });

  function update() {
    const [row, col] = state.patch;
    state.ray = patchRay(cam(TARGET).K, cam(TARGET).T, row, col);
    state.bias = readerBias(grid, state.ray, state.margin);
    box.style.cssText = `left:${(col / COLS) * 100}%;top:${(row / ROWS) * 100}%;width:${100 / COLS}%;height:${100 / ROWS}%`;
    document.getElementById("patch-readout").textContent = `patch row ${row + 1}, col ${col + 1}`;
    marginOut.textContent = !Number.isFinite(state.margin) ? "∞" : state.margin === PAPER_MARGIN ? "1.125" : state.margin.toFixed(state.margin < 10 ? 2 : 1);
    marginNote.style.visibility = state.margin === PAPER_MARGIN ? "visible" : "hidden";
    draw();
    drawMap();
  }

  // ---- 3D view ----
  const centre = [0, 0, 2.3];
  function projector(width, height) {
    const cy = Math.cos(state.yaw), sy = Math.sin(state.yaw), cp = Math.cos(state.pitch), sp = Math.sin(state.pitch);
    const distance = 26, focal = 2.05 * Math.min(width, height * 1.1);
    return (p) => {
      const x = p[0] - centre[0], y = p[1] - centre[1], z = p[2] - centre[2];
      const xr = cy * x + sy * y, yr = -sy * x + cy * y;      // rotate about z
      const depth = distance + cp * yr - sp * z;               // tilt
      const up = sp * yr + cp * z;
      const s = focal / depth;
      return [width / 2 + xr * s, height * 0.5 - up * s, depth];
    };
  }

  function draw() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const width = canvas.clientWidth, height = canvas.clientHeight;
    if (canvas.width !== Math.round(width * dpr)) { canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr); }
    const g = canvas.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, width, height);
    const P = projector(width, height);
    const ink = cssVar("--ink"), rule = cssVar("--ink-3"), placed = cssVar("--placed"), blue = cssVar("--unstructured");
    const line = (a, b) => { const p = P(a), q = P(b); g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); g.stroke(); };
    const poly = (points) => { g.beginPath(); points.forEach((p, i) => { const q = P(p); i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); }); g.closePath(); };
    const [lx, ly, lz] = grid.lower, [ux, uy, uz] = grid.upper;

    // floor lattice and bounding box
    g.lineWidth = 1; g.strokeStyle = rule; g.globalAlpha = 0.28;
    for (let i = 0; i <= grid.shape[0]; i++) { const x = lx + i * grid.size[0]; line([x, ly, lz], [x, uy, lz]); }
    for (let j = 0; j <= grid.shape[1]; j++) { const y = ly + j * grid.size[1]; line([lx, y, lz], [ux, y, lz]); }
    g.globalAlpha = 0.5;
    for (const [x, y] of [[lx, ly], [ux, ly], [ux, uy], [lx, uy]]) line([x, y, lz], [x, y, uz]);
    poly([[lx, ly, uz], [ux, ly, uz], [ux, uy, uz], [lx, uy, uz]]); g.stroke();
    g.globalAlpha = 1;

    // depth-sorted solids: scene objects and weighted cells
    const solids = [];
    for (const object of scene.objects) {
      solids.push({ depth: P(object.centre)[2], draw: () => drawObject(object) });
    }
    let total = 0;
    for (const b of state.bias) total += Math.exp(b);
    const gain = Math.min(1, 26 / total);
    for (let k = 0; k < grid.count; k++) {
      const weight = Math.exp(state.bias[k]);
      if (weight < 0.02) continue;
      const c = grid.centre(k);
      solids.push({ depth: P(c)[2], draw: () => drawCell(c, weight * gain) });
    }
    solids.sort((a, b) => b.depth - a.depth).forEach((s) => s.draw());

    function drawCell(c, alpha) {
      const h = grid.size.map((s) => s / 2 - 0.015);
      const corner = (sx, sy, sz) => [c[0] + sx * h[0], c[1] + sy * h[1], c[2] + sz * h[2]];
      g.fillStyle = placed; g.strokeStyle = placed; g.lineWidth = 0.8;
      const faces = [
        [corner(-1, -1, 1), corner(1, -1, 1), corner(1, 1, 1), corner(-1, 1, 1)],
        [corner(-1, -1, -1), corner(1, -1, -1), corner(1, -1, 1), corner(-1, -1, 1)],
        [corner(1, -1, -1), corner(1, 1, -1), corner(1, 1, 1), corner(1, -1, 1)],
        [corner(-1, 1, -1), corner(1, 1, -1), corner(1, 1, 1), corner(-1, 1, 1)],
        [corner(-1, -1, -1), corner(-1, 1, -1), corner(-1, 1, 1), corner(-1, -1, 1)],
      ];
      for (const face of faces) {
        poly(face);
        g.globalAlpha = 0.34 * alpha; g.fill();
        g.globalAlpha = Math.min(1, 0.9 * alpha + 0.05); g.stroke();
      }
      g.globalAlpha = 1;
    }

    function drawObject(object) {
      const [z0, z1] = object.z_range;
      g.lineWidth = 1; g.strokeStyle = "rgba(0,0,0,0.45)"; g.fillStyle = object.colour;
      if (object.shape === "sphere") {
        const p = P(object.centre), q = P([object.centre[0], object.centre[1], object.centre[2] + object.radius]);
        const r = Math.abs(q[1] - p[1]) / Math.cos(state.pitch);
        const shade = g.createRadialGradient(p[0] - r * 0.35, p[1] - r * 0.4, r * 0.1, p[0], p[1], r);
        shade.addColorStop(0, "#fff"); shade.addColorStop(0.25, object.colour); shade.addColorStop(1, object.colour);
        g.fillStyle = shade; g.beginPath(); g.arc(p[0], p[1], r, 0, 2 * Math.PI); g.fill(); g.stroke();
        return;
      }
      const ring = object.footprint;
      // side walls, far to near
      const walls = ring.map((a, i) => {
        const b = ring[(i + 1) % ring.length];
        return { a, b, depth: P([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, z0])[2] };
      }).sort((s, t) => t.depth - s.depth);
      for (const { a, b } of walls) {
        poly([[a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], z1], [a[0], a[1], z1]]);
        g.fill(); g.fillStyle = "rgba(0,0,0,0.22)"; g.fill(); g.fillStyle = object.colour;
        if (object.shape === "cube") g.stroke();
      }
      poly(ring.map(([x, y]) => [x, y, z1])); g.fill(); g.stroke();
    }

    // cameras
    const frustum = (view, colour, label) => {
      const { K, T } = cam(view), reach = 1.5;
      const corners = [[0, 0], [IMAGE.width, 0], [IMAGE.width, IMAGE.height], [0, IMAGE.height]].map(([u, v]) => {
        const r = pixelRay(K, T, u, v);
        return r.origin.map((o, a) => o + reach * r.direction[a]);
      });
      const apex = [T[0][3], T[1][3], T[2][3]];
      g.strokeStyle = colour; g.lineWidth = 1.6;
      corners.forEach((c) => line(apex, c));
      poly(corners); g.globalAlpha = 0.14; g.fillStyle = colour; g.fill(); g.globalAlpha = 1; g.stroke();
      const p = P(apex);
      g.fillStyle = colour; g.font = "600 12px " + cssVar("--sans"); g.textAlign = "center";
      g.fillText(label, p[0], p[1] - 9);
    };
    frustum(CONTEXT[0], blue, "context 1");
    frustum(CONTEXT[1], blue, "context 2");
    frustum(TARGET, ink, "target");

    // the target ray, to where it leaves the grid floor (or a fixed length)
    const { origin, direction } = state.ray;
    const reach = direction[2] < -1e-3 ? Math.min(-origin[2] / direction[2], 24) : 18;
    const end = origin.map((o, a) => o + reach * direction[a]);
    g.strokeStyle = ink; g.lineWidth = 2; g.setLineDash([6, 4]); line(origin, end); g.setLineDash([]);
    const e = P(end); g.fillStyle = ink; g.beginPath(); g.arc(e[0], e[1], 3, 0, 2 * Math.PI); g.fill();
    const mid = P(origin.map((o, a) => o + 0.42 * reach * direction[a]));
    g.font = "12px " + cssVar("--sans"); g.textAlign = "left"; g.fillText("ray of the selected patch", mid[0] + 10, mid[1]);
  }

  // ---- top-down map ----
  function drawMap() {
    const g = map.getContext("2d"), size = map.width, pad = 6, span = size - 2 * pad;
    const [nx, ny, nz] = grid.shape;
    const X = (x) => pad + ((x - grid.lower[0]) / (grid.upper[0] - grid.lower[0])) * span;
    const Y = (y) => pad + ((grid.upper[1] - y) / (grid.upper[1] - grid.lower[1])) * span;
    g.clearRect(0, 0, size, size);
    g.fillStyle = cssVar("--placed-soft"); g.fillRect(pad, pad, span, span);
    g.fillStyle = cssVar("--placed");
    for (let ix = 0; ix < nx; ix++) for (let iy = 0; iy < ny; iy++) {
      let weight = 0;
      for (let iz = 0; iz < nz; iz++) {
        if (state.layer >= 0 && iz !== state.layer) continue;
        weight = Math.max(weight, Math.exp(state.bias[grid.slot(ix, iy, iz)]));
      }
      g.globalAlpha = weight;
      g.fillRect(X(grid.lower[0] + ix * grid.size[0]), Y(grid.lower[1] + (iy + 1) * grid.size[1]), span / nx, span / ny);
    }
    g.globalAlpha = 1; g.strokeStyle = "rgba(120,120,120,0.35)"; g.lineWidth = 1;
    for (let i = 0; i <= nx; i++) { g.beginPath(); g.moveTo(pad + (i * span) / nx, pad); g.lineTo(pad + (i * span) / nx, pad + span); g.stroke(); }
    for (let j = 0; j <= ny; j++) { g.beginPath(); g.moveTo(pad, pad + (j * span) / ny); g.lineTo(pad + span, pad + (j * span) / ny); g.stroke(); }
    for (const object of scene.objects) {
      g.beginPath(); object.footprint.forEach(([x, y], i) => (i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y)))); g.closePath();
      g.fillStyle = object.colour; g.fill(); g.strokeStyle = "rgba(0,0,0,0.6)"; g.stroke();
    }
    // ray, clipped to the map
    const { origin, direction } = state.ray;
    g.save(); g.beginPath(); g.rect(pad, pad, span, span); g.clip();
    g.strokeStyle = cssVar("--ink"); g.lineWidth = 2; g.setLineDash([6, 4]);
    g.beginPath(); g.moveTo(X(origin[0]), Y(origin[1])); g.lineTo(X(origin[0] + 40 * direction[0]), Y(origin[1] + 40 * direction[1])); g.stroke();
    g.restore();
  }

  // Until the visitor takes over, the patch tours the objects so the ray visibly moves.
  const TOUR = [[9, 16], [4, 8], [3, 13], [7, 1], [13, 20], [14, 6]], LEG = 2200;
  if (!state.touring) document.getElementById("tour-note").textContent = "";
  function tick(now) {
    let moved = false;
    if (state.touring && now) {
      const leg = Math.floor(now / LEG) % TOUR.length, next = (leg + 1) % TOUR.length;
      const t = Math.min(1, ((now % LEG) / LEG) / 0.45), ease = t * t * (3 - 2 * t);   // move, then dwell
      const row = Math.round(TOUR[leg][0] + (TOUR[next][0] - TOUR[leg][0]) * ease);
      const col = Math.round(TOUR[leg][1] + (TOUR[next][1] - TOUR[leg][1]) * ease);
      if (row !== state.patch[0] || col !== state.patch[1]) { state.patch = [row, col]; moved = true; }
    }
    if (state.spinning) state.yaw += 0.0016;
    if (moved) update(); else if (state.spinning) draw();
    requestAnimationFrame(tick);
  }
  new ResizeObserver(draw).observe(canvas);
  window.addEventListener("themechange", update);
  update();
  tick();
}
