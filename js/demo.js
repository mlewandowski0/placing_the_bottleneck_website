// The K=500 model from the paper, running in the page with ONNX Runtime Web.
// Four graphs (see workshop_paper/website/export_onnx.py in the code repository):
//   encode  context images + cameras -> memory [1, K, 64]
//   target  target camera            -> reader bias [1, 432, K]
//   denoise memory, noisy latent, t  -> velocity   (25 Euler steps)
//   decode  latent                   -> RGB
import { Grid, loadJSON, cssVar } from "./geometry.js";

const H = 144, W = 192, LATENT = [1, 8, 18, 24];
const GRAPHS = ["encode", "target", "denoise", "decode"];
const $ = (id) => document.getElementById(id);

export async function initDemo() {
  const index = await loadJSON("demo/scenes/index.json");
  const grid = new Grid(index.grid);
  const state = {
    model: "placed", scene: null, context: [0, 1], target: 2,
    hidden: new Set(), sources: null, busy: false,
  };
  const models = {};          // name -> { sessions, sampler }
  const cache = new Map();    // memories, reader biases and full-memory renders
  const scenes = new Map();   // scene_id -> { meta, pixels[view], noise }

  // ---------- data ----------
  async function loadScene(id) {
    if (scenes.has(id)) return scenes.get(id);
    const meta = await loadJSON(`demo/scenes/${id}/scene.json`);
    const pixels = await Promise.all(meta.view_ids.map(async (view) => {
      const image = new Image();
      image.src = `demo/scenes/${id}/view_${view}.png`;
      await image.decode();
      const canvas = new OffscreenCanvas(W, H), g = canvas.getContext("2d", { willReadFrequently: true });
      g.drawImage(image, 0, 0);
      return g.getImageData(0, 0, W, H).data;
    }));
    const bytes = Uint8Array.from(atob(meta.noise_f32_b64), (c) => c.charCodeAt(0));
    const entry = { meta, pixels, noise: new Float32Array(bytes.buffer) };
    scenes.set(id, entry);
    return entry;
  }

  // RGBA bytes -> planar float RGB in [0, 1]
  function planar(rgba, out, offset) {
    for (let i = 0, n = H * W; i < n; i++) {
      out[offset + i] = rgba[4 * i] / 255;
      out[offset + n + i] = rgba[4 * i + 1] / 255;
      out[offset + 2 * n + i] = rgba[4 * i + 2] / 255;
    }
  }
  const flat = (matrix) => Float32Array.from(matrix.flat());
  const tensor = (data, dims) => new ort.Tensor("float32", data, dims);

  // ---------- model ----------
  // WebGPU when the browser has it, otherwise WebAssembly. `?backend=wasm` forces the CPU path.
  async function pickBackend() {
    const forced = new URLSearchParams(location.search).get("backend");
    if (forced !== "wasm" && navigator.gpu && (await navigator.gpu.requestAdapter().catch(() => null))) return "webgpu";
    return "wasm";
  }

  async function loadModel(name) {
    if (models[name]) return models[name];
    let backend = await pickBackend();
    // WebAssembly may only use several threads on a cross-origin isolated page. sw.js provides
    // that, but only for pages loaded after it was installed, so reload once and resume here.
    if (backend === "wasm" && !self.crossOriginIsolated && navigator.serviceWorker?.controller && !sessionStorage.getItem("isolationTried")) {
      sessionStorage.setItem("isolationTried", "1");
      sessionStorage.setItem("resume", JSON.stringify({
        model: name, scene: state.scene.meta.scene_id, context: state.context, target: state.target,
        hidden: [...state.hidden], sources: state.sources && [...state.sources],
      }));
      location.hash = "demo";
      location.reload();
      return new Promise(() => {});
    }
    ort.env.wasm.wasmPaths = new URL("vendor/", document.baseURI).href;
    ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(8, navigator.hardwareConcurrency || 1) : 1;
    const base = `demo/models/${name}`;
    const sampler = await loadJSON(`${base}/sampler.json`);
    const sizes = {}, buffers = {};
    let done = 0;
    await Promise.all(GRAPHS.map(async (graph) => {
      const response = await fetch(`${base}/${graph}.onnx`);
      if (!response.ok) throw new Error(`${graph}.onnx: ${response.status}`);
      sizes[graph] = +response.headers.get("content-length") || 0;
      const reader = response.body.getReader(), chunks = [];
      for (;;) {
        const { done: end, value } = await reader.read();
        if (end) break;
        chunks.push(value); done += value.length;
        const total = Object.values(sizes).reduce((a, b) => a + b, 0) || 66e6;
        progress(done / Math.max(total, done), `Downloading model · ${(done / 1e6).toFixed(0)} MB`);
      }
      buffers[graph] = await new Blob(chunks).arrayBuffer();
    }));
    progress(1, "Preparing model…");
    const create = async (provider) => {
      const sessions = {};
      for (const graph of GRAPHS) {
        sessions[graph] = await ort.InferenceSession.create(buffers[graph], { executionProviders: [provider], graphOptimizationLevel: "all" });
      }
      return sessions;
    };
    let sessions;
    try {
      sessions = await create(backend);
    } catch (error) {
      if (backend === "wasm") throw error;
      console.warn("WebGPU failed, falling back to WebAssembly:", error);
      backend = "wasm";
      sessions = await create(backend);
    }
    models[name] = { sessions, sampler, backend, threads: ort.env.wasm.numThreads };
    return models[name];
  }

  async function run(session, feeds) {
    const wanted = {};
    for (const name of session.inputNames) wanted[name] = feeds[name];
    return session.run(wanted);
  }

  async function encode(model, scene) {
    const key = `${state.model}/${scene.meta.scene_id}/${state.context}/memory`;
    if (cache.has(key)) return cache.get(key);
    const images = new Float32Array(2 * 3 * H * W);
    state.context.forEach((view, i) => planar(scene.pixels[view], images, i * 3 * H * W));
    const K = state.context.flatMap((v) => scene.meta.intrinsics[v].flat());
    const T = state.context.flatMap((v) => scene.meta.transforms_wc[v].flat());
    const out = await run(model.sessions.encode, {
      images: tensor(images, [1, 2, 3, H, W]),
      intrinsics: tensor(Float32Array.from(K), [1, 2, 3, 3]),
      transforms_wc: tensor(Float32Array.from(T), [1, 2, 4, 4]),
    });
    const memory = { features: out.features, origin: out.origin, basis: out.basis };
    cache.set(key, memory);
    return memory;
  }

  // 25 Euler steps from the scene's fixed noise, then decode. `mask` is 1 (keep) or 0 (hide) per token.
  async function sample(model, scene, memory, features, mask, onStep) {
    const K = tensor(flat(scene.meta.intrinsics[state.target]), [1, 3, 3]);
    const T = tensor(flat(scene.meta.transforms_wc[state.target]), [1, 4, 4]);
    const camera = { intrinsics: K, transform_wc: T, origin: memory.origin, basis: memory.basis };
    const biasKey = `${state.model}/${scene.meta.scene_id}/${state.context}/${state.target}/bias`;
    if (!cache.has(biasKey)) cache.set(biasKey, (await run(model.sessions.target, camera)).bias);
    const bias = cache.get(biasKey);
    const tokens = model.sampler.tokens, schedule = model.sampler.schedule;
    const latent = Float32Array.from(scene.noise);
    for (let step = 0; step < schedule.length - 1; step++) {
      const { velocity } = await run(model.sessions.denoise, {
        ...camera, bias, features,
        state: tensor(latent, LATENT),
        timestep: tensor(Float32Array.of(schedule[step]), [1]),
        read_mask: tensor(mask, [1, tokens]),
      });
      const dt = schedule[step + 1] - schedule[step], v = velocity.data;
      for (let i = 0; i < latent.length; i++) latent[i] += dt * v[i];
      await onStep(step + 1, schedule.length - 1);
    }
    return (await run(model.sessions.decode, { latent: tensor(latent, LATENT) })).image.data;
  }

  // ---------- drawing ----------
  function paint(canvas, rgb) {  // planar float RGB
    const g = canvas.getContext("2d"), image = g.createImageData(W, H), n = H * W;
    for (let i = 0; i < n; i++) {
      image.data[4 * i] = 255 * rgb[i]; image.data[4 * i + 1] = 255 * rgb[n + i]; image.data[4 * i + 2] = 255 * rgb[2 * n + i];
      image.data[4 * i + 3] = 255;
    }
    g.putImageData(image, 0, 0);
  }
  function paintDifference(canvas, a, b) {
    const n = H * W, out = new Float32Array(3 * n);
    for (let i = 0; i < n; i++) {
      const d = 4 * (Math.abs(a[i] - b[i]) + Math.abs(a[n + i] - b[n + i]) + Math.abs(a[2 * n + i] - b[2 * n + i])) / 3;
      out[i] = out[n + i] = out[2 * n + i] = Math.min(1, d);
    }
    paint(canvas, out);
  }
  const blank = (canvas) => canvas.getContext("2d").clearRect(0, 0, W, H);
  function psnr(a, b) {
    let sum = 0;
    for (let i = 0; i < a.length; i++) { const d = Math.min(1, Math.max(0, a[i])) - b[i]; sum += d * d; }
    return -10 * Math.log10(sum / a.length);
  }

  const map = $("demo-map");
  function drawMap() {
    const g = map.getContext("2d"), size = map.width, pad = 10, span = size - 2 * pad;
    const [nx, ny, nz] = grid.shape, cell = span / nx;
    const X = (x) => pad + ((x - grid.lower[0]) / (grid.upper[0] - grid.lower[0])) * span;
    const Y = (y) => pad + ((grid.upper[1] - y) / (grid.upper[1] - grid.lower[1])) * span;
    const mask = cssVar("--mask");
    g.clearRect(0, 0, size, size);
    g.fillStyle = "#f4f3f0"; g.fillRect(pad, pad, span, span);
    const counts = new Map();
    for (const slot of state.hidden) { const [ix, iy] = grid.coords(slot); counts.set(`${ix},${iy}`, (counts.get(`${ix},${iy}`) || 0) + 1); }
    for (const [key, count] of counts) {
      const [ix, iy] = key.split(",").map(Number);
      g.globalAlpha = 0.25 + 0.45 * (count / nz); g.fillStyle = mask;
      g.fillRect(pad + ix * cell, pad + (ny - 1 - iy) * cell, cell, cell);
    }
    g.globalAlpha = 1; g.strokeStyle = "#cfccc5"; g.lineWidth = 1;
    for (let i = 0; i <= nx; i++) {
      g.beginPath(); g.moveTo(pad + i * cell, pad); g.lineTo(pad + i * cell, pad + span); g.stroke();
      g.beginPath(); g.moveTo(pad, pad + i * cell); g.lineTo(pad + span, pad + i * cell); g.stroke();
    }
    for (const object of state.scene?.meta.objects || []) {
      g.beginPath(); object.footprint.forEach(([x, y], i) => (i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y)))); g.closePath();
      g.fillStyle = object.colour; g.fill(); g.strokeStyle = "#222"; g.lineWidth = 1.5; g.stroke();
    }
    g.strokeStyle = mask; g.lineWidth = 2.5; g.fillStyle = mask; g.font = "600 13px system-ui, sans-serif";
    for (const [key, count] of counts) {
      const [ix, iy] = key.split(",").map(Number), x = pad + ix * cell, y = pad + (ny - 1 - iy) * cell;
      g.strokeRect(x + 1, y + 1, cell - 2, cell - 2);
      if (count < nz) g.fillText(`${count}/${nz}`, x + 5, y + 16);
    }
    $("demo-count").textContent = `${state.hidden.size} of ${grid.count} tokens hidden`
      + (state.sources ? " · replaced by empty-cell tokens" : "")
      + (state.model === "unstructured" ? " · unstructured tokens have no position; the map only picks indices" : "");
  }
  map.addEventListener("click", (event) => {
    const rect = map.getBoundingClientRect(), pad = 10 / map.width;
    const fx = ((event.clientX - rect.left) / rect.width - pad) / (1 - 2 * pad);
    const fy = ((event.clientY - rect.top) / rect.height - pad) / (1 - 2 * pad);
    const ix = Math.floor(fx * grid.shape[0]), iy = grid.shape[1] - 1 - Math.floor(fy * grid.shape[1]);
    if (ix < 0 || iy < 0 || ix >= grid.shape[0] || iy >= grid.shape[1]) return;
    toggle(grid.column(ix, iy));
  });
  function toggle(slots) {
    const all = slots.every((slot) => state.hidden.has(slot));
    for (const slot of slots) all ? state.hidden.delete(slot) : state.hidden.add(slot);
    state.sources = null;
    drawMap(); stale();
  }

  // ---------- controls ----------
  function progress(fraction, text) {
    const bar = $("demo-progress");
    bar.hidden = fraction >= 1;
    bar.firstElementChild.style.width = `${100 * fraction}%`;
    if (text !== undefined) $("demo-status").textContent = text;
  }
  function stale() { blank($("out-masked")); blank($("out-diff")); }

  function thumbs(host, views, isOn, onClick, tag) {
    host.replaceChildren(...views.map((view) => {
      const button = document.createElement("button");
      button.innerHTML = `<img alt="View ${view + 1}" src="demo/scenes/${state.scene.meta.scene_id}/view_${view}.png">`;
      if (isOn(view)) { button.dataset.role = tag; button.innerHTML += `<em>${tag}</em>`; } else button.dataset.role = "none";
      button.addEventListener("click", () => onClick(view));
      return button;
    }));
  }
  function drawViews() {
    const views = state.scene.meta.view_ids;
    thumbs($("demo-context"), views, (v) => state.context.includes(v), (v) => {
      if (state.context.includes(v)) return;
      state.context = [state.context[1], v];
      drawViews(); refresh();
    }, "context");
    thumbs($("demo-target"), views, (v) => v === state.target, (v) => { state.target = v; drawViews(); refresh(); }, "target");
  }
  function refresh() {  // scene or cameras changed
    const truth = new Float32Array(3 * H * W);
    planar(state.scene.pixels[state.target], truth, 0);
    paint($("out-gt"), truth);
    blank($("out-full")); stale();
    $("demo-metrics").textContent = "";
  }
  async function selectScene(id, keep = false) {
    state.scene = await loadScene(id);
    if (!keep) { state.hidden.clear(); state.sources = null; state.context = [0, 1]; state.target = 2; }
    [...$("demo-scenes").children].forEach((b) => b.classList.toggle("on", +b.dataset.scene === id));
    $("demo-objects").replaceChildren(...state.scene.meta.objects.map((object) => {
      const button = document.createElement("button");
      button.innerHTML = `<i style="background:${object.colour}"></i>${object.label}`;
      button.addEventListener("click", () => toggle(object.cells));
      return button;
    }));
    drawViews(); drawMap(); refresh();
  }

  $("demo-scenes").replaceChildren(...index.scenes.map(({ scene_id }) => {
    const button = document.createElement("button");
    button.dataset.scene = scene_id;
    button.innerHTML = `<img alt="Scene ${scene_id}" src="demo/scenes/${scene_id}/view_0.png">`;
    button.addEventListener("click", () => selectScene(scene_id));
    return button;
  }));
  $("demo-presets").replaceChildren(...index.presets.map((preset) => {
    const button = document.createElement("button");
    button.textContent = `(${preset.row}) ${preset.title}`;
    button.addEventListener("click", async () => {
      state.context = [...preset.context]; state.target = preset.views[0];
      state.hidden = new Set(preset.cells);
      state.sources = preset.sources ? new Map(preset.cells.map((slot, i) => [slot, preset.sources[i]])) : null;
      await selectScene(preset.scene_id, true);
      if (models[state.model]) render();
    });
    return button;
  }));
  $("demo-clear").addEventListener("click", () => { state.hidden.clear(); state.sources = null; drawMap(); stale(); });
  for (const button of document.querySelectorAll("#demo-model button")) {
    button.addEventListener("click", () => {
      if (state.busy) return;
      state.model = button.dataset.model;
      document.querySelectorAll("#demo-model button").forEach((b) => b.classList.toggle("on", b === button));
      const ready = !!models[state.model];
      $("demo-start").hidden = ready; $("demo-render").disabled = !ready;
      $("demo-status").textContent = ready ? "Model ready." : "This model is a separate 63 MB download.";
      drawMap(); refresh();
    });
  }

  async function start() {
    if (state.busy) return;
    state.busy = true; $("demo-start").disabled = true;
    try {
      await loadModel(state.model);
      $("demo-start").hidden = true; $("demo-start").disabled = false;
      $("demo-render").disabled = false;
      progress(1, "Model ready.");
      state.busy = false;
      await render();
    } catch (error) {
      console.error(error);
      progress(1, `Could not load the model: ${error.message}`);
      $("demo-start").disabled = false; state.busy = false;
    }
  }

  async function render() {
    if (state.busy || !models[state.model]) return;
    state.busy = true; $("demo-render").disabled = true;
    const model = models[state.model], scene = state.scene, tokens = model.sampler.tokens;
    const started = performance.now();
    try {
      progress(0, "Encoding the two context views…");
      await new Promise((resolve) => setTimeout(resolve, 20));
      const memory = await encode(model, scene);
      const ones = new Float32Array(tokens).fill(1);
      const fullKey = `${state.model}/${scene.meta.scene_id}/${state.context}/${state.target}/full`;
      const passes = (cache.has(fullKey) ? 0 : 1) + (state.hidden.size ? 1 : 0);
      let pass = 0;
      const onStep = (label) => async (step, total) => {
        progress(Math.min(0.999, (pass + step / total) / Math.max(passes, 1)), `${label} · step ${step} of ${total}`);
        await new Promise((resolve) => setTimeout(resolve));  // let the page repaint
      };
      if (!cache.has(fullKey)) {
        cache.set(fullKey, await sample(model, scene, memory, memory.features, ones, onStep("Rendering with the full memory")));
        pass++;
      }
      const full = cache.get(fullKey);
      paint($("out-full"), full);
      const truth = new Float32Array(3 * H * W); planar(scene.pixels[state.target], truth, 0);
      let text = `PSNR ${psnr(full, truth).toFixed(2)} dB`;
      if (state.hidden.size) {
        let features = memory.features, mask = ones;
        if (state.sources) {  // replace each selected token by an empty cell's token
          const data = Float32Array.from(memory.features.data), width = data.length / tokens;
          for (const [slot, source] of state.sources) data.set(memory.features.data.subarray(source * width, (source + 1) * width), slot * width);
          features = tensor(data, [1, tokens, width]);
        } else {
          mask = ones.slice();
          for (const slot of state.hidden) mask[slot] = 0;
        }
        const masked = await sample(model, scene, memory, features, mask, onStep("Rendering with tokens hidden"));
        paint($("out-masked"), masked); paintDifference($("out-diff"), full, masked);
        text += ` · with tokens hidden ${psnr(masked, truth).toFixed(2)} dB`;
        self.__demoLast = { full, masked };
      } else {
        stale();
        self.__demoLast = { full };
        text += " · click cells in the map to hide tokens";
      }
      $("demo-metrics").textContent = text;
      progress(1, `Done in ${((performance.now() - started) / 1000).toFixed(1)} s on ${model.backend === "webgpu" ? "GPU (WebGPU)" : `CPU (WebAssembly, ${model.threads} thread${model.threads > 1 ? "s" : ""}; this browser has no WebGPU)`}.`);
    } catch (error) {
      console.error(error);
      progress(1, `Rendering failed: ${error.message}`);
    } finally {
      state.busy = false; $("demo-render").disabled = false;
    }
  }
  window.addEventListener("themechange", drawMap);
  $("demo-start").addEventListener("click", start);
  $("demo-render").addEventListener("click", render);
  self.__demo = { state, start, render, selectScene, models, cache };

  await selectScene(index.scenes[0].scene_id);
  const resume = JSON.parse(sessionStorage.getItem("resume") || "null");
  if (resume) {  // returning from the one-off reload in loadModel: restore the selection and carry on
    sessionStorage.removeItem("resume");
    document.querySelector(`#demo-model [data-model=${resume.model}]`).click();
    Object.assign(state, { context: resume.context, target: resume.target, hidden: new Set(resume.hidden), sources: resume.sources && new Map(resume.sources) });
    await selectScene(resume.scene, true);
    document.getElementById("demo").scrollIntoView();
    start();
  }
}
