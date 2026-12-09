import type { PondBed } from './bedLayer';
import { RIPPLE_LIFETIME, RIPPLE_SPEED, type RippleEvent } from './waterRenderer';

/**
 * Plants for the Ambient pond, in three depth classes so they sit in the water rather than on it:
 *
 * - submerged weed: drawn into the creature layer before the fish, so the water shader refracts it
 *   and lays caustics over it;
 * - shadows of the floating and emergent plants: drawn into the creature layer after the fish, so a
 *   koi passing under a lily pad is shaded by it;
 * - lily pads, blossoms, duckweed and reeds: drawn on a canvas above the water, crisp and dry.
 *
 * Everything is procedural and deterministic: the same window size always grows the same garden.
 */
export interface PlantLayer {
  /** pixelScale is the backing-store pixels per CSS pixel of the canvas this layer draws into. */
  resize(bed: PondBed, pixelScale: number): void;
  update(dt: number, timeSec: number, ripples: readonly RippleEvent[]): void;
  /** Call on a cleared canvas, before the fish. */
  drawSubmerged(ctx: CanvasRenderingContext2D, timeSec: number): void;
  /** Call after the fish, on the same canvas. */
  drawShadows(ctx: CanvasRenderingContext2D, timeSec: number): void;
  /** Call on the canvas stacked above the water. */
  drawSurface(ctx: CanvasRenderingContext2D, timeSec: number): void;
}

interface RibbonPoint {
  x: number;
  y: number;
  /** Half-width at this point. */
  w: number;
}

interface Drifter {
  x: number;
  y: number;
  ox: number;
  oy: number;
  vx: number;
  vy: number;
}

interface Pad extends Drifter {
  r: number;
  squash: number;
  notch: number;
  tone: number;
  seed: number;
  phase: number;
  spin: number;
  spinVel: number;
  sprite: HTMLCanvasElement;
  blossom: Blossom | null;
}

interface Blossom {
  kind: 'open' | 'bud';
  dx: number;
  dy: number;
  size: number;
  rot: number;
  phase: number;
  sprite: HTMLCanvasElement;
}

interface Blade {
  x: number;
  y: number;
  dir: number;
  length: number;
  bend: number;
  width: number;
  tone: number;
  phase: number;
  sway: number;
  head: boolean;
}

interface Clump {
  x: number;
  y: number;
  inward: number;
  blades: Blade[];
  nextRippleSec: number;
}

interface WeedBlade {
  x: number;
  y: number;
  dir: number;
  length: number;
  width: number;
  tone: number;
  phase: number;
  curl: number;
}

interface WeedPatch {
  x: number;
  y: number;
  radius: number;
  blades: WeedBlade[];
}

interface Speck extends Drifter {
  r: number;
  tone: number;
  phase: number;
}

interface PadCluster {
  nx: number;
  ny: number;
  count: number;
  rMin: number;
  rMax: number;
  blossoms: Array<{ kind: 'open' | 'bud'; pad: number }>;
}

interface ReedClump {
  nx: number;
  ny: number;
  inward: number;
  count: number;
  len: number;
}

const PAD_MARGIN = 4;
/** The sun sits to the upper left, so shadows fall to the lower right. */
const SHADOW_X = 12;
const SHADOW_Y = 18;

const PAD_TONES = [
  { light: '#74AC5C', mid: '#4C8A4B', dark: '#2D6039', vein: '214, 238, 190' },
  { light: '#A6CB6C', mid: '#7DAE54', dark: '#4C7C3D', vein: '238, 246, 200' },
  { light: '#53946A', mid: '#377552', dark: '#22503A', vein: '192, 228, 202' },
];
const REED_TONES = ['#2F4A2C', '#3F6036', '#527840', '#6B8F4A', '#8FA457'];
const WEED_TONES = ['rgba(26, 86, 70, 0.5)', 'rgba(40, 104, 82, 0.46)', 'rgba(62, 124, 92, 0.42)'];
const DUCKWEED_TONES = ['#8FBF62', '#A9CF72', '#7FB058'];

/**
 * Kept off the middle of the pond so the water, the koi and the glass above stay readable.
 * Normalised to the window; pad radii are in CSS pixels at a 900 px tall window.
 */
const PAD_CLUSTERS: PadCluster[] = [
  { nx: 0.8, ny: 0.3, count: 3, rMin: 44, rMax: 78, blossoms: [{ kind: 'open', pad: 1 }, { kind: 'bud', pad: 2 }] },
  { nx: 0.67, ny: 0.8, count: 4, rMin: 40, rMax: 84, blossoms: [{ kind: 'open', pad: 2 }] },
  { nx: 0.33, ny: 0.86, count: 2, rMin: 34, rMax: 58, blossoms: [] },
  { nx: 0.52, ny: 0.15, count: 2, rMin: 32, rMax: 54, blossoms: [{ kind: 'bud', pad: 0 }] },
  { nx: 0.93, ny: 0.63, count: 2, rMin: 36, rMax: 60, blossoms: [] },
  { nx: 0.27, ny: 0.36, count: 2, rMin: 26, rMax: 40, blossoms: [] },
];

const REED_CLUMPS: ReedClump[] = [
  { nx: 0.985, ny: 0.94, inward: Math.PI * 1.25, count: 13, len: 230 },
  { nx: 0.975, ny: 0.05, inward: Math.PI * 0.75, count: 11, len: 200 },
  { nx: 0.02, ny: 0.96, inward: Math.PI * 1.75, count: 10, len: 190 },
  { nx: 0.03, ny: 0.04, inward: Math.PI * 0.25, count: 7, len: 150 },
  { nx: 1.0, ny: 0.5, inward: Math.PI, count: 7, len: 150 },
];

const WEED_PATCHES = [
  { nx: 0.24, ny: 0.56, count: 16, len: 96 },
  { nx: 0.88, ny: 0.4, count: 14, len: 84 },
  { nx: 0.7, ny: 0.11, count: 13, len: 76 },
  { nx: 0.5, ny: 0.91, count: 16, len: 92 },
  { nx: 0.96, ny: 0.74, count: 12, len: 72 },
  { nx: 0.38, ny: 0.24, count: 13, len: 80 },
  { nx: 0.73, ny: 0.6, count: 12, len: 68 },
];

const DUCKWEED_GROUPS = [
  { nx: 0.9, ny: 0.85, radius: 120, count: 16 },
  { nx: 0.9, ny: 0.14, radius: 110, count: 14 },
  { nx: 0.1, ny: 0.88, radius: 110, count: 14 },
  { nx: 0.1, ny: 0.12, radius: 90, count: 10 },
  { nx: 0.93, ny: 0.5, radius: 80, count: 10 },
  { nx: 0.24, ny: 0.97, radius: 90, count: 12 },
  { nx: 0.62, ny: 0.03, radius: 90, count: 10 },
];

/** Small deterministic PRNG so the garden is the same on every load. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(size: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D | null } {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(2, Math.ceil(size));
  canvas.height = canvas.width;
  return { canvas, ctx: canvas.getContext('2d') };
}

/** One soft dark blob, reused for every plant shadow so no gradient is built per frame. */
function buildShadowSprite(): HTMLCanvasElement {
  const { canvas, ctx } = makeCanvas(128);
  if (!ctx) return canvas;
  const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 64);
  g.addColorStop(0, 'rgba(6, 32, 28, 0.36)');
  g.addColorStop(0.55, 'rgba(6, 32, 28, 0.22)');
  g.addColorStop(1, 'rgba(6, 32, 28, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return canvas;
}

/** A lily pad seen from above: a disc with a narrow notch running to the centre. */
function padPath(ctx: CanvasRenderingContext2D, pad: Pad): void {
  const gap = 0.2;
  const steps = 56;
  ctx.beginPath();
  ctx.moveTo(Math.cos(pad.notch) * pad.r * 0.05, Math.sin(pad.notch) * pad.r * 0.05);
  for (let i = 0; i <= steps; i++) {
    const a = pad.notch + gap + (i / steps) * (Math.PI * 2 - gap * 2);
    const wobble = 1 + 0.028 * Math.sin(a * 3 + pad.seed) + 0.016 * Math.sin(a * 7 + pad.seed * 2.3);
    ctx.lineTo(Math.cos(a) * pad.r * wobble, Math.sin(a) * pad.r * pad.squash * wobble);
  }
  ctx.closePath();
}

function buildPadSprite(pad: Pad, pixelScale: number): HTMLCanvasElement {
  const half = pad.r + PAD_MARGIN;
  const { canvas, ctx } = makeCanvas(half * 2 * pixelScale);
  if (!ctx) return canvas;
  const rand = mulberry32(Math.floor(pad.seed * 1000) + 17);
  const tone = PAD_TONES[pad.tone % PAD_TONES.length];
  const apexX = Math.cos(pad.notch) * pad.r * 0.05;
  const apexY = Math.sin(pad.notch) * pad.r * 0.05;

  ctx.scale(pixelScale, pixelScale);
  ctx.translate(half, half);

  padPath(ctx, pad);
  const body = ctx.createRadialGradient(apexX, apexY, pad.r * 0.05, 0, 0, pad.r * 1.04);
  body.addColorStop(0, tone.light);
  body.addColorStop(0.6, tone.mid);
  body.addColorStop(1, tone.dark);
  ctx.fillStyle = body;
  ctx.fill();

  ctx.save();
  padPath(ctx, pad);
  ctx.clip();

  // Soft mottling so the leaf is not a flat disc.
  for (let i = 0; i < 5; i++) {
    const a = rand() * Math.PI * 2;
    const d = rand() * pad.r * 0.7;
    const bx = Math.cos(a) * d;
    const by = Math.sin(a) * d;
    const br = pad.r * (0.18 + rand() * 0.22);
    const blotch = ctx.createRadialGradient(bx, by, 0, bx, by, br);
    blotch.addColorStop(0, 'rgba(20, 60, 38, 0.12)');
    blotch.addColorStop(1, 'rgba(20, 60, 38, 0)');
    ctx.fillStyle = blotch;
    ctx.fillRect(bx - br, by - br, br * 2, br * 2);
  }

  // Veins fan out from the notch apex, each forking once near the rim.
  const veins = 13;
  const gap = 0.2;
  ctx.lineCap = 'round';
  for (let i = 0; i < veins; i++) {
    const a = pad.notch + gap + ((i + 0.5) / veins) * (Math.PI * 2 - gap * 2);
    const ex = Math.cos(a) * pad.r;
    const ey = Math.sin(a) * pad.r * pad.squash;
    ctx.beginPath();
    ctx.moveTo(apexX, apexY);
    ctx.quadraticCurveTo(
      Math.cos(a + 0.05) * pad.r * 0.55,
      Math.sin(a + 0.05) * pad.r * pad.squash * 0.55,
      ex * 0.96,
      ey * 0.96
    );
    ctx.strokeStyle = 'rgba(' + tone.vein + ', 0.26)';
    ctx.lineWidth = Math.max(0.8, pad.r * 0.022);
    ctx.stroke();

    for (const side of [-1, 1]) {
      const fa = a + side * 0.16;
      ctx.beginPath();
      ctx.moveTo(ex * 0.58, ey * 0.58);
      ctx.lineTo(Math.cos(fa) * pad.r * 0.93, Math.sin(fa) * pad.r * pad.squash * 0.93);
      ctx.strokeStyle = 'rgba(' + tone.vein + ', 0.13)';
      ctx.lineWidth = Math.max(0.6, pad.r * 0.014);
      ctx.stroke();
    }
  }

  // Waxy sheen toward the sun.
  const sheen = ctx.createRadialGradient(
    -pad.r * 0.35,
    -pad.r * 0.42,
    0,
    -pad.r * 0.35,
    -pad.r * 0.42,
    pad.r * 0.85
  );
  sheen.addColorStop(0, 'rgba(255, 255, 245, 0.22)');
  sheen.addColorStop(1, 'rgba(255, 255, 245, 0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(-pad.r, -pad.r, pad.r * 2, pad.r * 2);
  ctx.restore();

  padPath(ctx, pad);
  ctx.strokeStyle = 'rgba(16, 46, 32, 0.5)';
  ctx.lineWidth = 1.3;
  ctx.stroke();

  // Lit edge on the sun side.
  ctx.beginPath();
  ctx.ellipse(0, 0, pad.r * 0.965, pad.r * pad.squash * 0.965, 0, Math.PI * 0.95, Math.PI * 1.55);
  ctx.strokeStyle = 'rgba(255, 255, 238, 0.4)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Beaded water.
  const drops = Math.floor(rand() * 3);
  for (let i = 0; i < drops; i++) {
    const a = rand() * Math.PI * 2;
    const d = pad.r * (0.2 + rand() * 0.55);
    const dx = Math.cos(a) * d;
    const dy = Math.sin(a) * d * pad.squash;
    const size = pad.r * (0.035 + rand() * 0.035);
    ctx.beginPath();
    ctx.arc(dx + size * 0.25, dy + size * 0.35, size, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(12, 45, 34, 0.28)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(dx, dy, size, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(225, 245, 235, 0.55)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(dx - size * 0.3, dy - size * 0.3, size * 0.35, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.fill();
  }

  return canvas;
}

function petal(
  ctx: CanvasRenderingContext2D,
  angle: number,
  length: number,
  width: number,
  base: string,
  tip: string,
  edge: string
): void {
  ctx.save();
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(width, -length * 0.3, width * 0.7, -length * 0.82, 0, -length);
  ctx.bezierCurveTo(-width * 0.7, -length * 0.82, -width, -length * 0.3, 0, 0);
  const g = ctx.createLinearGradient(0, 0, 0, -length);
  g.addColorStop(0, base);
  g.addColorStop(1, tip);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 0.7;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, -length * 0.14);
  ctx.lineTo(0, -length * 0.78);
  ctx.strokeStyle = 'rgba(214, 150, 170, 0.35)';
  ctx.lineWidth = 0.6;
  ctx.stroke();
  ctx.restore();
}

function buildBlossomSprite(kind: 'open' | 'bud', size: number, pixelScale: number): HTMLCanvasElement {
  const half = size + 3;
  const { canvas, ctx } = makeCanvas(half * 2 * pixelScale);
  if (!ctx) return canvas;
  ctx.scale(pixelScale, pixelScale);
  ctx.translate(half, half);

  if (kind === 'bud') {
    const g = ctx.createLinearGradient(0, size * 0.5, 0, -size * 0.55);
    g.addColorStop(0, '#F9D9E3');
    g.addColorStop(1, '#EF9DBB');
    ctx.beginPath();
    ctx.moveTo(0, size * 0.5);
    ctx.bezierCurveTo(size * 0.5, size * 0.2, size * 0.36, -size * 0.4, 0, -size * 0.58);
    ctx.bezierCurveTo(-size * 0.36, -size * 0.4, -size * 0.5, size * 0.2, 0, size * 0.5);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = 'rgba(170, 90, 120, 0.4)';
    ctx.lineWidth = 0.7;
    ctx.stroke();
    // Sepals clasping the base.
    ctx.fillStyle = 'rgba(86, 130, 72, 0.92)';
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(0, size * 0.52);
      ctx.quadraticCurveTo(side * size * 0.5, size * 0.3, side * size * 0.3, -size * 0.12);
      ctx.quadraticCurveTo(side * size * 0.16, size * 0.24, 0, size * 0.52);
      ctx.fill();
    }
    return canvas;
  }

  // Soft contact shadow so the flower sits on the pad.
  const seat = ctx.createRadialGradient(0, 0, size * 0.2, 0, 0, size);
  seat.addColorStop(0, 'rgba(12, 45, 34, 0.3)');
  seat.addColorStop(1, 'rgba(12, 45, 34, 0)');
  ctx.fillStyle = seat;
  ctx.fillRect(-size, -size, size * 2, size * 2);

  const outer = 9;
  for (let i = 0; i < outer; i++) {
    petal(ctx, (i / outer) * Math.PI * 2, size, size * 0.3, '#FFFCF8', '#F9D3E0', 'rgba(190, 120, 140, 0.35)');
  }
  const inner = 7;
  for (let i = 0; i < inner; i++) {
    petal(
      ctx,
      ((i + 0.5) / inner) * Math.PI * 2,
      size * 0.66,
      size * 0.24,
      '#FFF6F0',
      '#F5B2CB',
      'rgba(180, 105, 130, 0.35)'
    );
  }

  ctx.beginPath();
  ctx.arc(0, 0, size * 0.2, 0, Math.PI * 2);
  ctx.fillStyle = '#F2C94C';
  ctx.fill();
  ctx.fillStyle = '#E39A2E';
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(Math.cos(a) * size * 0.12, Math.sin(a) * size * 0.12, size * 0.035, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.beginPath();
  ctx.arc(-size * 0.05, -size * 0.06, size * 0.06, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255, 250, 220, 0.8)';
  ctx.fill();

  return canvas;
}

/** Tapered ribbon through the given centre line, drawn as one filled shape. */
function fillRibbon(ctx: CanvasRenderingContext2D, pts: RibbonPoint[], fill: string): void {
  const n = pts.length;
  if (n < 2) return;
  const normals: Array<[number, number]> = [];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(n - 1, i + 1)];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    normals.push([-dy / len, dx / len]);
  }
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const [nx, ny] = normals[i];
    const px = pts[i].x + nx * pts[i].w;
    const py = pts[i].y + ny * pts[i].w;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  for (let i = n - 1; i >= 0; i--) {
    const [nx, ny] = normals[i];
    ctx.lineTo(pts[i].x - nx * pts[i].w, pts[i].y - ny * pts[i].w);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function strokeRibbon(ctx: CanvasRenderingContext2D, pts: RibbonPoint[], offsetX: number, offsetY: number): void {
  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    const x = pts[i].x + offsetX;
    const y = pts[i].y + offsetY;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
}

/** A reed blade: a bent, tapering leaf that sways with the wind. */
function reedPoints(b: Blade, timeSec: number): RibbonPoint[] {
  const sway =
    Math.sin(timeSec * 0.8 + b.phase) * b.sway + Math.sin(timeSec * 0.31 + b.phase * 1.7) * b.sway * 0.6;
  const dx = Math.cos(b.dir);
  const dy = Math.sin(b.dir);
  const px = -dy;
  const py = dx;
  const len = b.length;
  const cx = b.x + dx * len * 0.5 + px * (b.bend * 0.5 + sway * 0.45) * len;
  const cy = b.y + dy * len * 0.5 + py * (b.bend * 0.5 + sway * 0.45) * len;
  const tx = b.x + dx * len + px * (b.bend * 1.9 + sway) * len;
  const ty = b.y + dy * len + py * (b.bend * 1.9 + sway) * len;

  const steps = 8;
  const pts: RibbonPoint[] = [];
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const inv = 1 - u;
    pts.push({
      x: inv * inv * b.x + 2 * inv * u * cx + u * u * tx,
      y: inv * inv * b.y + 2 * inv * u * cy + u * u * ty,
      w: b.width * 0.5 * Math.pow(1 - u, 0.7) * (0.72 + 0.28 * Math.min(1, u * 4)),
    });
  }
  return pts;
}

/** A submerged ribbon leaf: a wavy blade that leans with the current. */
function weedPoints(b: WeedBlade, timeSec: number): RibbonPoint[] {
  const lean = Math.sin(timeSec * 0.55 + b.phase) * 0.16 + Math.sin(timeSec * 0.23 + b.phase * 1.7) * 0.1;
  const dir = b.dir + lean * 0.6;
  const dx = Math.cos(dir);
  const dy = Math.sin(dir);
  const px = -dy;
  const py = dx;
  const steps = 9;
  const pts: RibbonPoint[] = [];
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const along = b.length * u;
    const wave = Math.sin(u * 5 + b.phase + timeSec * 0.7) * b.length * 0.1 * u;
    const curl = b.curl * b.length * u * u;
    pts.push({
      x: b.x + dx * along + px * (wave + curl),
      y: b.y + dy * along + py * (wave + curl),
      w: b.width * 0.5 * Math.pow(1 - u, 0.6) + 0.3,
    });
  }
  return pts;
}

function padPosition(pad: Pad, timeSec: number): { x: number; y: number } {
  return {
    x: pad.x + pad.ox + Math.sin(timeSec * 0.23 + pad.phase) * 2.2,
    y: pad.y + pad.oy + Math.cos(timeSec * 0.19 + pad.phase * 1.7) * 1.8,
  };
}

/** A passing ripple front nudges floating plants away from its centre. */
function pushByRipples(
  body: Drifter,
  gain: number,
  timeSec: number,
  ripples: readonly RippleEvent[]
): number {
  let torque = 0;
  for (const r of ripples) {
    const age = timeSec - r.bornSec;
    if (age <= 0 || age > RIPPLE_LIFETIME) continue;
    const dx = body.x + body.ox - r.x;
    const dy = body.y + body.oy - r.y;
    const dist = Math.hypot(dx, dy) || 1;
    const front = age * RIPPLE_SPEED;
    const envelope = Math.exp(-Math.abs(dist - front) * 0.05) * Math.exp(-age * 0.8) * r.strength;
    if (envelope < 0.02) continue;
    body.vx += (dx / dist) * envelope * gain;
    body.vy += (dy / dist) * envelope * gain;
    torque += ((dx * 0.6 - dy * 0.8) / dist) * envelope * gain;
  }
  return torque;
}

/** Drift back toward the rest position: a weak spring with damping. */
function settle(body: Drifter, dt: number, spring: number, damping: number): void {
  body.vx -= body.ox * spring * dt;
  body.vy -= body.oy * spring * dt;
  const k = Math.exp(-dt * damping);
  body.vx *= k;
  body.vy *= k;
  body.ox += body.vx * dt;
  body.oy += body.vy * dt;
}

function buildLayout(
  width: number,
  height: number,
  sizeScale: number,
  pixelScale: number
): { pads: Pad[]; clumps: Clump[]; weeds: WeedPatch[]; specks: Speck[] } {
  const rand = mulberry32(20261210);
  const pads: Pad[] = [];

  for (const cluster of PAD_CLUSTERS) {
    const local: Pad[] = [];
    for (let i = 0; i < cluster.count; i++) {
      const r = (i === 0 ? cluster.rMax * 0.92 : cluster.rMin + rand() * (cluster.rMax - cluster.rMin)) * sizeScale;
      for (let attempt = 0; attempt < 30; attempt++) {
        const a = rand() * Math.PI * 2;
        const dist = i === 0 ? 0 : (local[0].r + r) * (0.92 + rand() * 0.2) + attempt * 3;
        const x = width * cluster.nx + Math.cos(a) * dist;
        const y = height * cluster.ny + Math.sin(a) * dist;
        if (!local.every((p) => Math.hypot(p.x - x, p.y - y) >= (p.r + r) * 0.88)) continue;
        const pad: Pad = {
          x,
          y,
          r,
          squash: 0.86 + rand() * 0.1,
          notch: rand() * Math.PI * 2,
          tone: Math.floor(rand() * PAD_TONES.length),
          seed: rand() * 10,
          phase: rand() * Math.PI * 2,
          ox: 0,
          oy: 0,
          vx: 0,
          vy: 0,
          spin: 0,
          spinVel: 0,
          sprite: document.createElement('canvas'),
          blossom: null,
        };
        pad.sprite = buildPadSprite(pad, pixelScale);
        local.push(pad);
        break;
      }
    }

    for (const spec of cluster.blossoms) {
      const pad = local[spec.pad % Math.max(1, local.length)];
      if (!pad) continue;
      const a = rand() * Math.PI * 2;
      const d = pad.r * (0.3 + rand() * 0.25);
      const size = (spec.kind === 'open' ? 17 + rand() * 8 : 11 + rand() * 4) * sizeScale;
      pad.blossom = {
        kind: spec.kind,
        dx: Math.cos(a) * d,
        dy: Math.sin(a) * d * pad.squash,
        size,
        rot: rand() * Math.PI * 2,
        phase: rand() * Math.PI * 2,
        sprite: buildBlossomSprite(spec.kind, size, pixelScale),
      };
    }

    pads.push(...local);
  }
  pads.sort((a, b) => b.r - a.r);

  const clumps: Clump[] = REED_CLUMPS.map((c, ci) => {
    const x = width * c.nx;
    const y = height * c.ny;
    const blades: Blade[] = [];
    for (let i = 0; i < c.count; i++) {
      const jitter = rand() * 14 * sizeScale;
      const ja = rand() * Math.PI * 2;
      blades.push({
        x: x + Math.cos(ja) * jitter,
        y: y + Math.sin(ja) * jitter,
        dir: c.inward + (rand() - 0.5) * 1.15,
        length: c.len * (0.5 + rand() * 0.6) * sizeScale,
        bend: (rand() - 0.5) * 0.56,
        width: (6 + rand() * 6) * sizeScale,
        tone: Math.floor(Math.pow(rand(), 1.3) * REED_TONES.length),
        phase: rand() * Math.PI * 2,
        sway: 0.05 + rand() * 0.07,
        head: rand() < 0.18,
      });
    }
    blades.sort((a, b) => a.tone - b.tone);
    return { x, y, inward: c.inward, blades, nextRippleSec: 4 + ci * 2.7 };
  });

  const weeds: WeedPatch[] = WEED_PATCHES.map((p, pi) => {
    const x = width * p.nx;
    const y = height * p.ny;
    // Every patch trails the same gentle current, so the leaves read as one drifting tuft
    // rather than a starburst.
    const lean = 0.5 + (pi % 3) * 0.24 + (rand() - 0.5) * 0.3;
    const blades: WeedBlade[] = [];
    for (let i = 0; i < p.count; i++) {
      const a = rand() * Math.PI * 2;
      const d = rand() * 14 * sizeScale;
      blades.push({
        x: x + Math.cos(a) * d,
        y: y + Math.sin(a) * d,
        dir: lean + (rand() - 0.5) * 1.5,
        length: p.len * (0.45 + rand() * 0.7) * sizeScale,
        width: (7 + rand() * 6) * sizeScale,
        tone: Math.floor(rand() * WEED_TONES.length),
        phase: rand() * Math.PI * 2,
        curl: (rand() - 0.5) * 0.3,
      });
    }
    blades.sort((a, b) => a.length - b.length);
    return { x, y, radius: p.len * sizeScale, blades };
  });

  const specks: Speck[] = [];
  for (const g of DUCKWEED_GROUPS) {
    for (let i = 0; i < g.count; i++) {
      const a = rand() * Math.PI * 2;
      const d = Math.sqrt(rand()) * g.radius * sizeScale;
      specks.push({
        x: width * g.nx + Math.cos(a) * d,
        y: height * g.ny + Math.sin(a) * d * 0.8,
        r: (1.6 + rand() * 1.9) * sizeScale,
        tone: Math.floor(rand() * DUCKWEED_TONES.length),
        phase: rand() * Math.PI * 2,
        ox: 0,
        oy: 0,
        vx: 0,
        vy: 0,
      });
    }
  }

  return { pads, clumps, weeds, specks };
}

export function createPlantLayer(
  onRipple: (x: number, y: number, strength: number) => void
): PlantLayer {
  let pads: Pad[] = [];
  let clumps: Clump[] = [];
  let weeds: WeedPatch[] = [];
  let specks: Speck[] = [];
  const shadowSprite = buildShadowSprite();
  const rand = mulberry32(77123);

  return {
    resize(bed, pixelScale) {
      const sizeScale = Math.max(0.72, Math.min(1.3, Math.min(bed.width, bed.height) / 900));
      const layout = buildLayout(bed.width, bed.height, sizeScale, pixelScale);
      pads = layout.pads;
      clumps = layout.clumps;
      weeds = layout.weeds;
      specks = layout.specks;
    },

    update(dt, timeSec, ripples) {
      for (const pad of pads) {
        const torque = pushByRipples(pad, 90 * dt, timeSec, ripples);
        pad.spinVel += torque * 0.02;
        settle(pad, dt, 0.5, 1.4);
        pad.spinVel -= pad.spin * 0.6 * dt;
        pad.spinVel *= Math.exp(-dt * 1.2);
        pad.spin += pad.spinVel * dt;
      }
      for (const speck of specks) {
        pushByRipples(speck, 130 * dt, timeSec, ripples);
        settle(speck, dt, 0.35, 1.1);
      }
      // Now and then something touches the water at the foot of a reed clump.
      for (const clump of clumps) {
        if (timeSec < clump.nextRippleSec) continue;
        clump.nextRippleSec = timeSec + 6 + rand() * 9;
        onRipple(
          clump.x + Math.cos(clump.inward) * 46 + (rand() - 0.5) * 30,
          clump.y + Math.sin(clump.inward) * 46 + (rand() - 0.5) * 30,
          0.28
        );
      }
    },

    drawSubmerged(ctx, timeSec) {
      for (const patch of weeds) {
        const seat = patch.radius * 0.62;
        ctx.drawImage(shadowSprite, patch.x - seat, patch.y - seat, seat * 2, seat * 2);
        for (const blade of patch.blades) {
          const pts = weedPoints(blade, timeSec);
          fillRibbon(ctx, pts, WEED_TONES[blade.tone]);
          ctx.strokeStyle = 'rgba(190, 230, 200, 0.16)';
          ctx.lineWidth = 0.9;
          strokeRibbon(ctx, pts, 0, 0);
        }
      }
    },

    drawShadows(ctx, timeSec) {
      for (const pad of pads) {
        const pos = padPosition(pad, timeSec);
        const reach = pad.r * 1.16;
        ctx.drawImage(
          shadowSprite,
          pos.x + SHADOW_X - reach,
          pos.y + SHADOW_Y - reach * pad.squash,
          reach * 2,
          reach * 2 * pad.squash
        );
      }

      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const clump of clumps) {
        for (const blade of clump.blades) {
          const pts = reedPoints(blade, timeSec);
          // Two passes stand in for a blur: a wide faint stroke under a narrower darker one.
          ctx.strokeStyle = 'rgba(6, 32, 28, 0.07)';
          ctx.lineWidth = blade.width * 2.6;
          strokeRibbon(ctx, pts, SHADOW_X * 1.4, SHADOW_Y * 1.4);
          ctx.strokeStyle = 'rgba(6, 32, 28, 0.13)';
          ctx.lineWidth = blade.width * 1.3;
          strokeRibbon(ctx, pts, SHADOW_X * 1.4, SHADOW_Y * 1.4);
        }
      }
    },

    drawSurface(ctx, timeSec) {
      for (const speck of specks) {
        const x = speck.x + speck.ox + Math.sin(timeSec * 0.4 + speck.phase) * 1.4;
        const y = speck.y + speck.oy + Math.cos(timeSec * 0.33 + speck.phase * 1.3) * 1.2;
        ctx.beginPath();
        ctx.arc(x, y, speck.r, 0, Math.PI * 2);
        ctx.fillStyle = DUCKWEED_TONES[speck.tone];
        ctx.fill();
        if (speck.r > 2.3) {
          ctx.beginPath();
          ctx.arc(x - speck.r * 0.3, y - speck.r * 0.3, speck.r * 0.35, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(244, 252, 214, 0.7)';
          ctx.fill();
        }
      }

      for (const pad of pads) {
        const pos = padPosition(pad, timeSec);
        const size = (pad.r + PAD_MARGIN) * 2;
        ctx.save();
        ctx.translate(pos.x, pos.y);
        ctx.rotate(pad.spin + Math.sin(timeSec * 0.17 + pad.phase) * 0.05);
        // Tight contact shadow seats the leaf on the surface.
        ctx.beginPath();
        ctx.ellipse(2, 3, pad.r * 0.99, pad.r * pad.squash * 0.99, 0, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(8, 36, 30, 0.18)';
        ctx.fill();
        ctx.drawImage(pad.sprite, -size / 2, -size / 2, size, size);
        ctx.restore();

        const blossom = pad.blossom;
        if (blossom) {
          const half = (blossom.size + 3) * 2;
          ctx.save();
          ctx.translate(
            pos.x + blossom.dx + Math.sin(timeSec * 0.3 + blossom.phase) * 0.8,
            pos.y + blossom.dy + Math.cos(timeSec * 0.27 + blossom.phase) * 0.8
          );
          ctx.rotate(blossom.rot + Math.sin(timeSec * 0.21 + blossom.phase) * 0.06);
          ctx.drawImage(blossom.sprite, -half / 2, -half / 2, half, half);
          ctx.restore();
        }
      }

      for (const clump of clumps) {
        const seat = 54;
        ctx.drawImage(shadowSprite, clump.x - seat, clump.y - seat, seat * 2, seat * 2);
        for (const blade of clump.blades) {
          const pts = reedPoints(blade, timeSec);
          fillRibbon(ctx, pts, REED_TONES[blade.tone]);
          if (blade.width > 6.4) {
            ctx.strokeStyle = 'rgba(226, 238, 196, 0.22)';
            ctx.lineWidth = 0.8;
            strokeRibbon(ctx, pts, 0, 0);
          }
          if (blade.head) {
            const tip = pts[pts.length - 1];
            const prev = pts[pts.length - 2];
            ctx.save();
            ctx.translate(tip.x, tip.y);
            ctx.rotate(Math.atan2(tip.y - prev.y, tip.x - prev.x));
            ctx.beginPath();
            ctx.ellipse(-3, 0, 7.5, 2.6, 0, 0, Math.PI * 2);
            ctx.fillStyle = '#7A5A3C';
            ctx.fill();
            ctx.beginPath();
            ctx.ellipse(-3, -0.8, 6, 1.1, 0, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(214, 186, 150, 0.45)';
            ctx.fill();
            ctx.restore();
          }
        }
      }
    },
  };
}
