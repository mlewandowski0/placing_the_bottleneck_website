// Grid layout and the ray-to-cell relation of the paper (Section 3), in plain JS.
// The demo's ONNX graphs compute the same bias; this copy drives the visualisations.

export const IMAGE = { height: 144, width: 192, patch: 8 };

export class Grid {
  constructor({ shape, lower, upper }) {
    this.shape = shape;
    this.lower = lower;
    this.upper = upper;
    this.size = shape.map((n, a) => (upper[a] - lower[a]) / n);
    this.count = shape[0] * shape[1] * shape[2];
  }
  // Slots are ordered x-major, z-fastest.
  slot(ix, iy, iz) { return (ix * this.shape[1] + iy) * this.shape[2] + iz; }
  coords(slot) {
    const iz = slot % this.shape[2];
    const rest = (slot - iz) / this.shape[2];
    const iy = rest % this.shape[1];
    return [(rest - iy) / this.shape[1], iy, iz];
  }
  centre(slot) {
    return this.coords(slot).map((i, a) => this.lower[a] + (i + 0.5) * this.size[a]);
  }
  column(ix, iy) {
    return Array.from({ length: this.shape[2] }, (_, iz) => this.slot(ix, iy, iz));
  }
}

// World-space ray through pixel coordinate (u, v) of a pinhole camera.
// `pose` is the 4x4 camera-to-world matrix (row-major nested arrays).
export function pixelRay(intrinsics, pose, u, v) {
  const x = (u - intrinsics[0][2]) / intrinsics[0][0];
  const y = (v - intrinsics[1][2]) / intrinsics[1][1];
  const n = Math.hypot(x, y, 1);
  const c = [x / n, y / n, 1 / n];
  const direction = [0, 1, 2].map((r) => pose[r][0] * c[0] + pose[r][1] * c[1] + pose[r][2] * c[2]);
  return { origin: [pose[0][3], pose[1][3], pose[2][3]], direction };
}

// Ray through the centre of patch (row, col).
export function patchRay(intrinsics, pose, row, col) {
  const p = IMAGE.patch;
  return pixelRay(intrinsics, pose, (col + 0.5) * p, (row + 0.5) * p);
}

// d^2_{u,k} for every cell: squared distance from the ray to the cell centre in the
// cell's normalised coordinates, A = H / sqrt(3), restricted to the positive half-ray.
export function rayCellDistances(grid, ray) {
  const scale = grid.size.map((s) => (s / 2) / Math.sqrt(3));
  const v = ray.direction.map((r, a) => r / scale[a]);
  const vv = Math.max(v[0] * v[0] + v[1] * v[1] + v[2] * v[2], 1e-12);
  const out = new Float32Array(grid.count);
  for (let k = 0; k < grid.count; k++) {
    const mu = grid.centre(k);
    const y = ray.origin.map((o, a) => (o - mu[a]) / scale[a]);
    const tau = Math.max(0, -(y[0] * v[0] + y[1] * v[1] + y[2] * v[2]) / vv);
    const e = [y[0] + tau * v[0], y[1] + tau * v[1], y[2] + tau * v[2]];
    out[k] = e[0] * e[0] + e[1] * e[1] + e[2] * e[2];
  }
  return out;
}

// Reader bias b(delta, m) for one target ray over all cells (one attention row).
export function readerBias(grid, ray, margin) {
  const d2 = rayCellDistances(grid, ray);
  let best = Infinity;
  for (const value of d2) best = Math.min(best, value);
  const bias = new Float32Array(grid.count);
  if (!Number.isFinite(margin)) return bias; // GLOBAL: no geometric bias
  for (let k = 0; k < grid.count; k++) {
    const over = Math.max(Math.sqrt(Math.max(d2[k] - best, 0)) - margin, 0);
    bias[k] = -Math.min(0.5 * over * over, 20);
  }
  return bias;
}

export async function loadJSON(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response.json();
}

export function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}
