// The paper's three plots, redrawn as SVG from the same numbers
// (workshop_paper/paper_figures.ipynb in the code repository).

const DATA = {
  capacity: {
    K: [32, 108, 256, 500],
    placed: [32.652, 33.713, 34.560, 35.045],
    placedSd: [0.06, 0.13, 0.14, 0.05],
    unstructured: [31.916, 31.992, 31.962, 32.009],
  },
  margin: {
    label: ["0", "0.5", "1.5", "4.25", "13", "24"],
    psnr: [34.67, 34.54, 33.29, 32.69, 32.04, 32.06],
    sd: [0.07, 0.11, 0.07, 0.07, 0.16, 0.07],
    global: 31.72, globalSd: 0.03,
  },
  highway: {
    K: [16, 64, 256, 1024, 1296],
    linear: [33.104, 33.799, 33.797, 33.616, 33.656],
    linearSd: [0.520, 0.079, 0.297, 0.237, 0.132],
    prope: [33.154, 34.114, 34.373, 34.479, 34.486],
    propeSd: [0.240, 0.213, 0.048, 0.080, 0.013],
    highway: 35.181, highwaySd: 0.202,
  },
};

const NS = "http://www.w3.org/2000/svg";
const W = 520, H = 330, M = { left: 50, right: 16, top: 14, bottom: 46 };

function el(parent, name, attrs = {}, text) {
  const node = document.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  if (text !== undefined) node.textContent = text;
  parent.append(node);
  return node;
}

function frame(host, { yMin, yMax, yStep, xTicks, xLabel, title }) {
  const svg = el(host, "svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": title });
  const y = (v) => M.top + ((yMax - v) / (yMax - yMin)) * (H - M.top - M.bottom);
  for (let v = yMin; v <= yMax + 1e-9; v += yStep) {
    el(svg, "line", { x1: M.left, x2: W - M.right, y1: y(v), y2: y(v), stroke: "var(--rule)" });
    el(svg, "text", { x: M.left - 8, y: y(v) + 4, "text-anchor": "end", "font-size": 12 }, v.toFixed(yStep < 1 ? 1 : 0));
  }
  for (const [x, label, anchor = "middle"] of xTicks) {
    el(svg, "text", { x, y: H - M.bottom + 18, "text-anchor": anchor, "font-size": 12 }, label);
  }
  el(svg, "text", { x: (M.left + W - M.right) / 2, y: H - 8, "text-anchor": "middle", "font-size": 12.5 }, xLabel);
  el(svg, "text", { x: 13, y: (M.top + H - M.bottom) / 2, "text-anchor": "middle", "font-size": 12.5,
    transform: `rotate(-90 13 ${(M.top + H - M.bottom) / 2})` }, "Mean-scene PSNR (dB)");
  return { svg, y };
}

function series(svg, y, xs, values, sds, colour, marker = "circle") {
  el(svg, "polyline", { points: xs.map((x, i) => `${x},${y(values[i])}`).join(" "), fill: "none", stroke: colour, "stroke-width": 2.2 });
  xs.forEach((x, i) => {
    if (sds) {
      el(svg, "line", { x1: x, x2: x, y1: y(values[i] - sds[i]), y2: y(values[i] + sds[i]), stroke: colour, "stroke-width": 1.4 });
      for (const s of [-1, 1]) el(svg, "line", { x1: x - 4, x2: x + 4, y1: y(values[i] + s * sds[i]), y2: y(values[i] + s * sds[i]), stroke: colour, "stroke-width": 1.4 });
    }
    const point = marker === "square"
      ? el(svg, "rect", { x: x - 4.2, y: y(values[i]) - 4.2, width: 8.4, height: 8.4, fill: colour, stroke: "var(--surface)", "stroke-width": 1.5 })
      : el(svg, "circle", { cx: x, cy: y(values[i]), r: 4.6, fill: colour, stroke: "var(--surface)", "stroke-width": 1.5 });
    el(point, "title", {}, `${values[i].toFixed(2)} dB${sds ? ` ± ${sds[i].toFixed(2)}` : ""}`);
  });
}

function legend(svg, items, x, y) {
  items.forEach(([label, colour], i) => {
    el(svg, "line", { x1: x, x2: x + 20, y1: y + i * 19, y2: y + i * 19, stroke: colour, "stroke-width": 2.4 });
    el(svg, "text", { x: x + 27, y: y + i * 19 + 4, "font-size": 12.5 }, label).style.fill = "var(--ink)";
  });
}

const logX = (K, lo, hi) => K.map((k) => M.left + 22 + ((Math.log(k) - Math.log(lo)) / (Math.log(hi) - Math.log(lo))) * (W - M.left - M.right - 44));

export function initCharts() {
  const grey = "var(--ink-2)", placed = "var(--placed)", blue = "var(--unstructured)", green = "var(--highway)";

  { // (a) capacity
    const d = DATA.capacity, xs = logX(d.K, 32, 500);
    const { svg, y } = frame(document.getElementById("chart-capacity"), {
      yMin: 31.5, yMax: 35.5, yStep: 0.5, xTicks: xs.map((x, i) => [x, d.K[i]]),
      xLabel: "Memory tokens K (log scale)", title: "PSNR against memory tokens for placed and unstructured memory",
    });
    xs.forEach((x, i) => {
      el(svg, "line", { x1: x, x2: x, y1: y(d.unstructured[i]), y2: y(d.placed[i]), stroke: "var(--rule)", "stroke-width": 1.5, "stroke-dasharray": "3 3" });
      const mid = y((d.unstructured[i] + d.placed[i]) / 2);
      el(svg, "rect", { x: x - 21, y: mid - 9, width: 42, height: 18, rx: 4, fill: "var(--surface)" });
      el(svg, "text", { x, y: mid + 4, "text-anchor": "middle", "font-size": 11.5 }, `+${(d.placed[i] - d.unstructured[i]).toFixed(2)}`).style.fill = "var(--placed)";
    });
    series(svg, y, xs, d.unstructured, null, blue);
    series(svg, y, xs, d.placed, d.placedSd, placed);
    legend(svg, [["Spatially placed (ours)", placed], ["Unstructured", blue]], M.left + 12, M.top + 14);
  }

  { // (b) locality margin
    const d = DATA.margin, step = (W - M.left - M.right - 40) / 7;
    const xs = d.psnr.map((_, i) => M.left + 24 + i * step), xGlobal = M.left + 24 + 6.6 * step;
    const { svg, y } = frame(document.getElementById("chart-margin"), {
      yMin: 31.5, yMax: 35, yStep: 0.5, xTicks: [...xs.map((x, i) => [x, d.label[i]]), [xGlobal, "∞"]],
      xLabel: "Locality margin m", title: "PSNR against locality margin at K=256",
    });
    el(svg, "line", { x1: xGlobal - 0.55 * step, x2: xGlobal - 0.55 * step, y1: M.top, y2: H - M.bottom, stroke: "var(--rule)" });
    series(svg, y, xs, d.psnr, d.sd, placed);
    series(svg, y, [xGlobal], [d.global], [d.globalSd], blue, "square");
    legend(svg, [["Finite locality margin", placed], ["m = ∞: no geometric routing", blue]], M.left + 150, M.top + 14);
  }

  { // highway vs bottleneck
    const d = DATA.highway, xs = logX(d.K, 16, 1296);
    const { svg, y } = frame(document.getElementById("chart-highway"), {
      yMin: 32.5, yMax: 35.5, yStep: 0.5,
      xTicks: xs.map((x, i) => [x + (i === 3 ? 6 : i === 4 ? -6 : 0), d.K[i], i === 3 ? "end" : i === 4 ? "start" : "middle"]),
      xLabel: "Bottleneck tokens K (log scale)", title: "PSNR of highway and bottleneck variants of a scaled-down SVSM",
    });
    el(svg, "rect", { x: M.left, width: W - M.left - M.right, y: y(d.highway + d.highwaySd), height: y(d.highway - d.highwaySd) - y(d.highway + d.highwaySd), fill: green, opacity: 0.14 });
    el(svg, "line", { x1: M.left, x2: W - M.right, y1: y(d.highway), y2: y(d.highway), stroke: green, "stroke-width": 2.2 });
    series(svg, y, xs, d.prope, d.propeSd, blue, "square");
    series(svg, y, xs, d.linear, d.linearSd, grey);
    legend(svg, [["Highway (reads all 1,296 patches)", green], ["Bottleneck + PRoPE (virtual camera)", blue], ["Bottleneck (linear writer)", grey]], W - 262, H - M.bottom - 54);
  }
}
