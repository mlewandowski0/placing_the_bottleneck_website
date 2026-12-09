import { initCharts } from "./charts.js";
import { initExplorer } from "./explorer.js";
import { initDemo } from "./demo.js";

// ---- maths ----
for (const node of document.querySelectorAll(".tex")) {
  katex.render(node.textContent, node, { displayMode: node.classList.contains("display"), throwOnError: false });
}

// ---- light / dark switch ----
const root = document.documentElement, themeLabel = document.getElementById("theme-label");
const showTheme = () => { themeLabel.textContent = root.dataset.theme === "dark" ? "Light" : "Dark"; };
document.getElementById("theme-toggle").addEventListener("click", () => {
  root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
  localStorage.setItem("theme", root.dataset.theme);
  showTheme();
  window.dispatchEvent(new Event("themechange"));   // canvases read their colours from CSS and must redraw
});
showTheme();

// ---- header links: a button without a data-href is shown as "soon" ----
for (const link of document.querySelectorAll("#links [data-href]")) {
  if (link.dataset.href) link.href = link.dataset.href;
  else link.classList.add("soon");
}

document.getElementById("copy-bibtex").addEventListener("click", async (event) => {
  await navigator.clipboard.writeText(document.getElementById("bibtex-text").textContent);
  event.target.textContent = "Copied";
  setTimeout(() => (event.target.textContent = "Copy"), 1500);
});

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});

// ---- token-masking gallery (the paper's appendix figures) ----
const ROWS = {
  a: ["Remove an object", "Hiding the 20 tokens where the cyan cube should be removes the cube; the model fills the gap with floor."],
  b: ["Restore one column", "With one column of (a) restored, an object returns at the correct position, but with the wrong geometry: a cylinder rather than a cube."],
  c: ["Replace 63% of the memory", "315 of the 500 tokens, none near an object, are replaced by the token of the nearest empty cell at the same height. The scene does not change significantly."],
  d: ["Other context views", "As (a), but the memory is written from two other context views and rendered from views it has not seen. The cube is again removed; the rest is unchanged."],
  e: ["Reveal an occluded object", "Hiding the cells of the large red cube and the small gold sphere removes both. The cyan sphere the cube partly occluded is now rendered whole."],
  f: ["Restore one column", "As (e) with one column of the red cube restored: a red object returns at the cube's position, with a different shape and size."],
};
const UNSTRUCTURED = "The same token indices on the unstructured model, where they have no relation to position. "
  + "Hiding a small number of tokens leaves the scene content unchanged; replacing much of the memory, as in (c), damages the whole scene instead of removing one object.";
const VIEWS = { e: [1, 3], f: [1, 3] };  // rendered view ids; the other rows render views 0 and 1
const gallery = { row: "a", model: "placed" };
const rowButtons = document.getElementById("gallery-rows");
for (const [row, [title]] of Object.entries(ROWS)) {
  const button = document.createElement("button");
  button.textContent = `(${row}) ${title}`;
  button.addEventListener("click", () => { gallery.row = row; renderGallery(); });
  rowButtons.append(button);
}
for (const button of document.querySelectorAll("#gallery-model button")) {
  button.addEventListener("click", () => { gallery.model = button.dataset.model; renderGallery(); });
}
function renderGallery() {
  const { row, model } = gallery, base = `assets/masking/${model}/${row}`;
  [...rowButtons.children].forEach((b, i) => b.classList.toggle("on", "abcdef"[i] === row));
  document.querySelectorAll("#gallery-model button").forEach((b) => b.classList.toggle("on", b.dataset.model === model));
  document.getElementById("gallery-caption").textContent = model === "placed" ? ROWS[row][1] : UNSTRUCTURED;
  const pair = (name, alt) => `<div class="stack">${(VIEWS[row] || [0, 1]).map((v) => `<img src="${base}/${name}_view${v}.png" alt="${alt}, view ${v + 1}">`).join("")}</div>`;
  document.getElementById("gallery-grid").innerHTML = `
    <div class="overview"><div class="col-title">Scene and context cameras</div><img src="${base}/scene_overview.png" alt="3D overview of the scene with the two context cameras"></div>
    <div class="topdown"><div class="col-title">${model === "placed" ? "Hidden cells (top-down)" : "Hidden token indices"}</div><img src="${base}/top_down_masked_tokens.png" alt="Top-down map of the hidden cells"></div>
    <div><div class="col-title">Prediction</div>${pair("prediction", "Prediction")}</div>
    <div><div class="col-title">Prediction, tokens hidden</div>${pair("prediction_masked", "Prediction with tokens hidden")}</div>
    <div><div class="col-title">Absolute difference ×4</div>${pair("difference_x4", "Absolute difference")}</div>`;
}
renderGallery();

initCharts();
initExplorer();
initDemo();
