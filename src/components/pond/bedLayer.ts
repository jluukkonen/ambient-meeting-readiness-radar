/**
 * Painterly pond bed and shallowness map for the Ambient pond.
 *
 * Everything is procedural and deterministic: the same seed always paints the same pond floor, so
 * resizing the window or re-mounting the pond never changes its character.
 *
 * - color: the painted floor (depth gradient, sandbars, sand ripples, pebbles, grain)
 * - depth: a low-resolution shallowness map for the water shader. Luminance 0 = deep water,
 *   255 = sandbar. It drives refraction strength, caustic focus and light absorption.
 */

export interface PondBed {
  color: HTMLCanvasElement;
  depth: HTMLCanvasElement;
  width: number;
  height: number;
}

interface Shoal {
  nx: number;
  ny: number;
  rx: number;
  ry: number;
  seed: number;
  /** 0..1 - how close to the surface this sandbar rises. */
  lift: number;
}

const SHOALS: Shoal[] = [
  { nx: 0.46, ny: 0.47, rx: 0.27, ry: 0.2, seed: 1.2, lift: 0.55 },
  { nx: 0.45, ny: 0.48, rx: 0.17, ry: 0.12, seed: 2.7, lift: 0.8 },
  { nx: 0.47, ny: 0.49, rx: 0.09, ry: 0.07, seed: 4.1, lift: 1.0 },
  { nx: 0.83, ny: 0.77, rx: 0.25, ry: 0.21, seed: 3.3, lift: 0.5 },
  { nx: 0.87, ny: 0.8, rx: 0.14, ry: 0.13, seed: 5.1, lift: 0.85 },
  { nx: 0.15, ny: 0.82, rx: 0.21, ry: 0.16, seed: 6.4, lift: 0.45 },
  { nx: 0.13, ny: 0.84, rx: 0.11, ry: 0.09, seed: 2.1, lift: 0.75 },
  { nx: 0.78, ny: 0.17, rx: 0.19, ry: 0.14, seed: 0.8, lift: 0.4 },
  { nx: 0.21, ny: 0.19, rx: 0.18, ry: 0.15, seed: 4.8, lift: 0.35 },
];

const PEBBLE_ZONES = [
  { nx: 0.12, ny: 0.16, r: 0.16 },
  { nx: 0.88, ny: 0.82, r: 0.18 },
  { nx: 0.16, ny: 0.84, r: 0.15 },
  { nx: 0.84, ny: 0.18, r: 0.14 },
  { nx: 0.46, ny: 0.5, r: 0.15 },
];

const PEBBLE_TONES = ['#7D968D', '#8C9B8E', '#A8A99A', '#6D8881', '#B7BAA8', '#99A698', '#C2B9A6'];

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function blobPath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  seed: number,
  lobes = 7
): void {
  const steps = 48;
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const theta = (i / steps) * Math.PI * 2;
    const harmonic =
      1 +
      0.16 * Math.sin(theta * lobes + seed) +
      0.11 * Math.cos(theta * (lobes - 3) - seed * 1.3) +
      0.07 * Math.sin(theta * (lobes + 2) + seed * 0.7);
    const px = cx + Math.cos(theta) * rx * harmonic;
    const py = cy + Math.sin(theta) * ry * harmonic;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

/** Soft-edged sandbar: wide faint passes first, tighter stronger passes last. */
function paintShoal(
  ctx: CanvasRenderingContext2D,
  s: Shoal,
  w: number,
  h: number,
  rgb: string,
  strength: number
): void {
  for (let layer = 3; layer >= 0; layer--) {
    const grow = 1 + layer * 0.08;
    blobPath(ctx, w * s.nx, h * s.ny, w * s.rx * grow, h * s.ry * grow, s.seed + layer * 0.6);
    ctx.fillStyle = 'rgba(' + rgb + ', ' + (strength * (0.45 + s.lift * 0.55)).toFixed(3) + ')';
    ctx.fill();
  }
}

function paintBed(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const rand = mulberry32(90210);

  // 1. Depth gradient: sunlit celadon toward the centre, deeper sage at the rim.
  const base = ctx.createRadialGradient(
    w * 0.46,
    h * 0.42,
    Math.min(w, h) * 0.05,
    w * 0.5,
    h * 0.5,
    Math.max(w, h) * 0.85
  );
  base.addColorStop(0, '#6DA696');
  base.addColorStop(0.38, '#528E7F');
  base.addColorStop(0.74, '#3A7365');
  base.addColorStop(1, '#255348');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);

  // 2. Warm parchment sandbars.
  for (const s of SHOALS) paintShoal(ctx, s, w, h, '226, 236, 216', 0.12);

  // 3. Fine sand ripples across the shallowest bars.
  for (const s of SHOALS) {
    if (s.lift < 0.7) continue;
    ctx.save();
    blobPath(ctx, w * s.nx, h * s.ny, w * s.rx, h * s.ry, s.seed);
    ctx.clip();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.11)';
    ctx.lineWidth = 1.1;
    const cx = w * s.nx;
    const cy = h * s.ny;
    const spanX = w * s.rx;
    const spanY = h * s.ry;
    for (let i = -9; i <= 9; i++) {
      const y = cy + (i / 9) * spanY;
      ctx.beginPath();
      let first = true;
      for (let x = cx - spanX; x <= cx + spanX; x += 14) {
        const yy = y + Math.sin(x * 0.035 + i * 1.3 + s.seed) * 4.5;
        if (first) {
          ctx.moveTo(x, yy);
          first = false;
        } else {
          ctx.lineTo(x, yy);
        }
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  // 4. Submerged river pebbles with contact shadow and a soft lit edge.
  for (const zone of PEBBLE_ZONES) {
    for (let i = 0; i < 20; i++) {
      const a = rand() * Math.PI * 2;
      const dist = Math.sqrt(rand()) * Math.min(w, h) * zone.r;
      const px = w * zone.nx + Math.cos(a) * dist;
      const py = h * zone.ny + Math.sin(a) * dist;
      const rx = 5 + rand() * 15;
      const ry = rx * (0.6 + rand() * 0.36);
      const rot = rand() * Math.PI;
      const tone = PEBBLE_TONES[Math.floor(rand() * PEBBLE_TONES.length)];
      const alpha = 0.32 + rand() * 0.2;

      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(rot);

      ctx.beginPath();
      ctx.ellipse(2.5, 3.5, rx * 1.02, ry * 1.02, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(16, 46, 41, 0.16)';
      ctx.fill();

      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.fillStyle = tone;
      ctx.fill();

      const shade = ctx.createLinearGradient(-rx, -ry, rx, ry);
      shade.addColorStop(0, 'rgba(255, 255, 255, 0.32)');
      shade.addColorStop(0.45, 'rgba(255, 255, 255, 0)');
      shade.addColorStop(1, 'rgba(10, 34, 30, 0.24)');
      ctx.fillStyle = shade;
      ctx.fill();

      ctx.restore();
    }
  }

  // 5. Painterly grain so flat areas do not read as vector fills.
  const specks = Math.floor((w * h) / 1400);
  for (let i = 0; i < specks; i++) {
    const x = rand() * w;
    const y = rand() * h;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255, 255, 255, 0.05)' : 'rgba(12, 40, 35, 0.05)';
    ctx.fillRect(x, y, 1 + rand() * 2, 1 + rand() * 2);
  }
}

function buildDepthMap(w: number, h: number): HTMLCanvasElement {
  const dw = 256;
  const dh = Math.max(64, Math.round((256 * h) / w));
  const canvas = document.createElement('canvas');
  canvas.width = dw;
  canvas.height = dh;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const g = ctx.createRadialGradient(
    dw * 0.46,
    dh * 0.42,
    Math.min(dw, dh) * 0.05,
    dw * 0.5,
    dh * 0.5,
    Math.max(dw, dh) * 0.85
  );
  g.addColorStop(0, 'rgb(118, 118, 118)');
  g.addColorStop(0.4, 'rgb(84, 84, 84)');
  g.addColorStop(0.75, 'rgb(52, 52, 52)');
  g.addColorStop(1, 'rgb(28, 28, 28)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, dw, dh);

  for (const s of SHOALS) paintShoal(ctx, s, dw, dh, '255, 255, 255', 0.3);

  return canvas;
}

export function buildPondBed(width: number, height: number, pixelRatio: number): PondBed {
  const w = Math.max(1, Math.floor(width));
  const h = Math.max(1, Math.floor(height));
  const color = document.createElement('canvas');

  // Cap the bed texture so very large or very dense screens stay cheap.
  const maxPixels = 3_200_000;
  const pr = Math.max(0.5, Math.min(pixelRatio, Math.sqrt(maxPixels / (w * h))));
  color.width = Math.floor(w * pr);
  color.height = Math.floor(h * pr);

  const ctx = color.getContext('2d');
  if (ctx) {
    ctx.scale(pr, pr);
    paintBed(ctx, w, h);
  }

  return { color, depth: buildDepthMap(w, h), width: w, height: h };
}
