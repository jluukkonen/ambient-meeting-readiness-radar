import {
  KOI_PALETTES,
  type PondFeedState,
  type PondPhase,
  type PondProjectKoi,
} from '../../lib/pondPhaseEngine';
import type { PondBed } from './bedLayer';

export interface KoiHit {
  projectId: string;
  title: string;
  connectedCount: number;
  x: number;
  y: number;
}

export interface KoiLayer {
  resize(bed: PondBed): void;
  sync(projectKois: readonly PondProjectKoi[]): void;
  setFeed(feed: PondFeedState | null): void;
  setPhase(phase: PondPhase): void;
  update(dt: number, timeSec: number): void;
  draw(ctx: CanvasRenderingContext2D, timeSec: number): void;
  hitTest(x: number, y: number): KoiHit | null;
}

interface SpinePoint {
  x: number;
  y: number;
}

interface Mark {
  t: number;
  radius: number;
  offsetSide: number;
  color: string;
}

interface Koi {
  uid: string;
  projectId?: string;
  title: string;
  connectedCount: number;
  hasAttention: boolean;
  x: number;
  y: number;
  angle: number;
  speed: number;
  baseSpeed: number;
  length: number;
  targetLength: number;
  /** Half-width at the widest point. */
  width: number;
  targetWidth: number;
  phaseOffset: number;
  turnSeed: number;
  lastAttentionSec: number;
  baseColor: string;
  finColor: string;
  marks: Mark[];
  /** Spine as drawn, including the swimming wave. */
  spine: SpinePoint[];
  /** Undisplaced follow-the-leader spine the wave is applied to. */
  base: SpinePoint[];
}

interface Pellet {
  x: number;
  y: number;
  radius: number;
  bobPhase: number;
  eaten: boolean;
}

const SPINE_SEGMENTS = 20;
const EAT_RADIUS = 26;
const EAT_RIPPLE_STRENGTH = 0.8;
const ATTENTION_INTERVAL = 5.2;

/**
 * Background life: a shoal of small, slender fish that moves as one group, bolts together every
 * few seconds and gives way to the koi. They are not projects, so they carry no palette, title or
 * hover pill, and they are never hit-tested.
 */
interface ShoalFish {
  x: number;
  y: number;
  angle: number;
  baseSpeed: number;
  length: number;
  width: number;
  phase: number;
  /** Slot offset from the shoal centre, in the shoal's own frame. */
  slotX: number;
  slotY: number;
  /** 0..1 burst energy from a dart. */
  dart: number;
  warm: boolean;
  spine: SpinePoint[];
  base: SpinePoint[];
}

const SHOAL_COUNT = 16;
const SHOAL_SEGMENTS = 6;
const SHOAL_SPREAD_X = 150;
const SHOAL_SPREAD_Y = 95;

/** Small deterministic PRNG so the shoal behaves the same on every load. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeShoalSpine(x: number, y: number, angle: number, length: number): SpinePoint[] {
  const seg = length / (SHOAL_SEGMENTS - 1);
  const spine: SpinePoint[] = [];
  for (let i = 0; i < SHOAL_SEGMENTS; i++) {
    spine.push({ x: x - Math.cos(angle) * i * seg, y: y - Math.sin(angle) * i * seg });
  }
  return spine;
}

function shoalHalfWidth(width: number, t: number): number {
  if (t < 0.3) return width * Math.pow(Math.sin((t / 0.3) * (Math.PI / 2)), 0.7);
  const v = (t - 0.3) / 0.7;
  return width * (0.22 + 0.78 * Math.pow(Math.max(0, 1 - v), 1.2));
}

/** Closed body outline: nose, left flank, tail, right flank. */
function shoalRing(f: ShoalFish): SpinePoint[] {
  const n = f.spine.length;
  const head = f.spine[0];
  const neck = f.spine[1];
  const dx = head.x - neck.x;
  const dy = head.y - neck.y;
  const d = Math.hypot(dx, dy) || 1;
  const ring: SpinePoint[] = [{ x: head.x + (dx / d) * f.width * 0.5, y: head.y + (dy / d) * f.width * 0.5 }];
  const right: SpinePoint[] = [];
  for (let i = 1; i < n; i++) {
    const prev = f.spine[i - 1];
    const next = f.spine[Math.min(n - 1, i + 1)];
    const tx = next.x - prev.x;
    const ty = next.y - prev.y;
    const len = Math.hypot(tx, ty) || 1;
    const nx = -ty / len;
    const ny = tx / len;
    const hw = shoalHalfWidth(f.width, i / (n - 1));
    ring.push({ x: f.spine[i].x + nx * hw, y: f.spine[i].y + ny * hw });
    right.push({ x: f.spine[i].x - nx * hw, y: f.spine[i].y - ny * hw });
  }
  ring.push(f.spine[n - 1]);
  for (let i = right.length - 1; i >= 0; i--) ring.push(right[i]);
  return ring;
}

function drawShoalShadow(ctx: CanvasRenderingContext2D, f: ShoalFish, offset: number, alpha: number): void {
  ctx.save();
  ctx.translate(offset * 0.62, offset);
  smoothClosedPath(ctx, shoalRing(f));
  ctx.fillStyle = 'rgba(9, 38, 33, ' + alpha.toFixed(3) + ')';
  ctx.fill();
  ctx.restore();
}

function drawShoalFish(ctx: CanvasRenderingContext2D, f: ShoalFish, timeSec: number, shallow: number): void {
  const n = f.spine.length;
  const head = f.spine[0];
  const neck = f.spine[1];
  const tailBase = f.spine[n - 2];
  const tailTip = f.spine[n - 1];
  const forward = Math.atan2(head.y - neck.y, head.x - neck.x);
  const tailAngle = Math.atan2(tailTip.y - tailBase.y, tailTip.x - tailBase.x);
  const flutter = Math.sin(timeSec * 6 + f.phase) * 0.2;
  const finColor = f.warm ? 'rgba(250, 238, 205, 0.5)' : 'rgba(238, 246, 244, 0.5)';

  ctx.save();

  // Fins under the body.
  const tailLen = f.length * 0.3;
  const tailSpread = f.length * 0.14;
  ctx.save();
  ctx.translate(tailTip.x, tailTip.y);
  ctx.rotate(tailAngle);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(tailLen * 0.4, -tailSpread, tailLen, -tailSpread * 0.8);
  ctx.quadraticCurveTo(tailLen * 0.55, 0, tailLen, tailSpread * 0.8);
  ctx.quadraticCurveTo(tailLen * 0.4, tailSpread, 0, 0);
  ctx.fillStyle = finColor;
  ctx.fill();
  ctx.restore();

  const pecLen = f.length * 0.2;
  const pecSpread = f.length * 0.06;
  for (const side of [1, -1]) {
    ctx.save();
    ctx.translate(neck.x, neck.y);
    ctx.rotate(forward + side * (2.0 + flutter));
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(pecLen * 0.5, -pecSpread, pecLen, 0);
    ctx.quadraticCurveTo(pecLen * 0.5, pecSpread, 0, 0);
    ctx.fillStyle = finColor;
    ctx.fill();
    ctx.restore();
  }

  // Body
  const ring = shoalRing(f);
  smoothClosedPath(ctx, ring);
  ctx.fillStyle = f.warm ? '#E8DCBC' : '#DCE6E3';
  ctx.fill();

  ctx.save();
  smoothClosedPath(ctx, ring);
  ctx.clip();

  // Darker back, so it reads from above.
  ctx.beginPath();
  for (let i = 1; i < n; i++) {
    if (i === 1) ctx.moveTo(f.spine[i].x, f.spine[i].y);
    else ctx.lineTo(f.spine[i].x, f.spine[i].y);
  }
  ctx.strokeStyle = 'rgba(46, 78, 72, 0.28)';
  ctx.lineWidth = f.width * 0.9;
  ctx.lineCap = 'round';
  ctx.stroke();

  // They swim deeper than the koi, so the water takes more of their colour.
  const tint = 0.22 + (1 - shallow) * 0.3;
  ctx.fillStyle = 'rgba(74, 140, 126, ' + tint.toFixed(3) + ')';
  ctx.fillRect(head.x - f.length, head.y - f.length, f.length * 2, f.length * 2);
  ctx.restore();

  // Eyes
  const eDx = head.x - neck.x;
  const eDy = head.y - neck.y;
  const eLen = Math.hypot(eDx, eDy) || 1;
  const eyeSpread = f.width * 0.62;
  const eyeRadius = Math.max(0.8, f.length * 0.03);
  ctx.fillStyle = 'rgba(22, 32, 30, 0.7)';
  ctx.beginPath();
  ctx.arc(neck.x - (eDy / eLen) * eyeSpread, neck.y + (eDx / eLen) * eyeSpread, eyeRadius, 0, Math.PI * 2);
  ctx.arc(neck.x + (eDy / eLen) * eyeSpread, neck.y - (eDx / eLen) * eyeSpread, eyeRadius, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/** Tasteful growth curve: sleek young koi -> stately mature koi. */
function targetDimensions(connectedCount: number): { length: number; width: number } {
  const length = 96 + Math.min(52, Math.sqrt(Math.max(0, connectedCount)) * 13);
  return { length, width: length * 0.18 };
}

function makeSpine(x: number, y: number, angle: number, length: number): SpinePoint[] {
  const seg = length / (SPINE_SEGMENTS - 1);
  const spine: SpinePoint[] = [];
  for (let i = 0; i < SPINE_SEGMENTS; i++) {
    spine.push({ x: x - Math.cos(angle) * i * seg, y: y - Math.sin(angle) * i * seg });
  }
  return spine;
}

function halfWidthAt(k: Koi, t: number): number {
  // Blunt, rounded head; widest just behind the shoulders; long even taper to a thick tail stalk.
  if (t < 0.32) return k.width * Math.pow(Math.sin((t / 0.32) * (Math.PI / 2)), 0.62);
  const v = (t - 0.32) / 0.68;
  return k.width * (0.24 + 0.76 * Math.pow(Math.max(0, 1 - v), 1.25));
}

interface Outline {
  left: SpinePoint[];
  right: SpinePoint[];
  nose: SpinePoint;
  tail: SpinePoint;
}

function computeOutline(k: Koi, factor = 1): Outline {
  const spine = k.spine;
  const n = spine.length;
  const left: SpinePoint[] = [];
  const right: SpinePoint[] = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const prev = spine[Math.max(0, i - 1)];
    const next = spine[Math.min(n - 1, i + 1)];
    const tx = next.x - prev.x;
    const ty = next.y - prev.y;
    const len = Math.hypot(tx, ty) || 1;
    const nx = -ty / len;
    const ny = tx / len;
    const hw = halfWidthAt(k, t) * factor;
    left.push({ x: spine[i].x + nx * hw, y: spine[i].y + ny * hw });
    right.push({ x: spine[i].x - nx * hw, y: spine[i].y - ny * hw });
  }
  const head = spine[0];
  const neck = spine[1];
  const dx = head.x - neck.x;
  const dy = head.y - neck.y;
  const d = Math.hypot(dx, dy) || 1;
  return {
    left,
    right,
    nose: { x: head.x + (dx / d) * k.width * 0.3, y: head.y + (dy / d) * k.width * 0.3 },
    tail: spine[n - 1],
  };
}

/** Closed smooth path through a ring of points (quadratic segments through the midpoints). */
function smoothClosedPath(ctx: CanvasRenderingContext2D, pts: SpinePoint[]): void {
  const m = pts.length;
  ctx.beginPath();
  const last = pts[m - 1];
  const first = pts[0];
  ctx.moveTo((last.x + first.x) / 2, (last.y + first.y) / 2);
  for (let i = 0; i < m; i++) {
    const p = pts[i];
    const next = pts[(i + 1) % m];
    ctx.quadraticCurveTo(p.x, p.y, (p.x + next.x) / 2, (p.y + next.y) / 2);
  }
  ctx.closePath();
}

function traceBody(ctx: CanvasRenderingContext2D, o: Outline): void {
  const n = o.left.length;
  const ring: SpinePoint[] = [o.nose];
  for (let i = 1; i < n; i++) ring.push(o.left[i]);
  ring.push(o.tail);
  for (let i = n - 1; i >= 1; i--) ring.push(o.right[i]);
  smoothClosedPath(ctx, ring);
}

/** Irregular colour patch, so markings read as koi patterning rather than dots. */
function patchPath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  rotation: number,
  seed: number
): void {
  const steps = 28;
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  const ring: SpinePoint[] = [];
  for (let i = 0; i < steps; i++) {
    const theta = (i / steps) * Math.PI * 2;
    const wobble =
      1 +
      0.13 * Math.sin(theta * 2 + seed) +
      0.08 * Math.cos(theta * 3 - seed * 1.7) +
      0.04 * Math.sin(theta * 5 + seed * 0.6);
    const lx = Math.cos(theta) * rx * wobble;
    const ly = Math.sin(theta) * ry * wobble;
    ring.push({ x: cx + lx * cos - ly * sin, y: cy + lx * sin + ly * cos });
  }
  smoothClosedPath(ctx, ring);
}

function drawFin(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  length: number,
  spread: number,
  color: string,
  rays: number
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(length * 0.3, -spread, length * 0.85, -spread * 0.7, length, 0);
  ctx.bezierCurveTo(length * 0.85, spread * 0.7, length * 0.3, spread, 0, 0);
  ctx.globalAlpha = 0.82;
  ctx.fillStyle = color;
  ctx.fill();
  ctx.globalAlpha = 1;

  // Thicker at the root, thinning out toward the tip.
  const sheen = ctx.createLinearGradient(0, 0, length, 0);
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0.22)');
  sheen.addColorStop(0.55, 'rgba(255, 255, 255, 0.04)');
  sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = sheen;
  ctx.fill();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.lineWidth = 0.6;
  for (let i = 1; i <= rays; i++) {
    const f = i / (rays + 1);
    ctx.beginPath();
    ctx.moveTo(length * 0.12, 0);
    ctx.lineTo(length * 0.92, (f - 0.5) * spread * 1.3);
    ctx.stroke();
  }
  ctx.restore();
}

function drawTailFin(
  ctx: CanvasRenderingContext2D,
  k: Koi,
  angle: number,
  sway: number,
  color: string
): void {
  const len = k.length * 0.36;
  const spread = k.length * 0.24;
  ctx.save();
  ctx.translate(k.spine[k.spine.length - 1].x, k.spine[k.spine.length - 1].y);
  ctx.rotate(angle + sway);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(len * 0.35, -spread * 0.95, len, -spread * 0.78);
  ctx.quadraticCurveTo(len * 0.58, -spread * 0.18, len * 0.5, 0);
  ctx.quadraticCurveTo(len * 0.58, spread * 0.18, len, spread * 0.78);
  ctx.quadraticCurveTo(len * 0.35, spread * 0.95, 0, 0);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();

  const sheen = ctx.createLinearGradient(0, 0, len, 0);
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0.2)');
  sheen.addColorStop(0.6, 'rgba(255, 255, 255, 0.03)');
  sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = sheen;
  ctx.fill();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.26)';
  ctx.lineWidth = 0.6;
  for (let i = -3; i <= 3; i++) {
    if (i === 0) continue;
    ctx.beginPath();
    ctx.moveTo(len * 0.1, 0);
    ctx.quadraticCurveTo(len * 0.5, i * spread * 0.12, len * 0.92, i * spread * 0.24);
    ctx.stroke();
  }
  ctx.restore();
}

function drawShadow(ctx: CanvasRenderingContext2D, k: Koi, offset: number, alpha: number): void {
  const o = computeOutline(k);
  ctx.save();
  ctx.translate(offset * 0.62, offset);
  traceBody(ctx, o);
  ctx.fillStyle = 'rgba(9, 38, 33, ' + alpha.toFixed(3) + ')';
  ctx.fill();
  ctx.restore();
}

function drawKoi(ctx: CanvasRenderingContext2D, k: Koi, timeSec: number, shallow: number): void {
  const spine = k.spine;
  const n = spine.length;
  if (n < 4) return;

  const scale = k.length / 56;
  const head = spine[0];
  const neck = spine[2];
  const tailBase = spine[n - 2];
  const tailTip = spine[n - 1];
  const tailAngle = Math.atan2(tailTip.y - tailBase.y, tailTip.x - tailBase.x);
  const shoulderAngle = Math.atan2(head.y - neck.y, head.x - neck.x);
  const flutter = Math.sin(timeSec * 3.4 + k.phaseOffset) * 0.16;
  const tailSway = Math.sin(timeSec * 5.6 + k.phaseOffset) * 0.3;

  ctx.save();

  // Fins first so the body overlaps their roots. They sweep back from the body edge.
  const finRoot = (idx: number): { x: number; y: number; nx: number; ny: number; angle: number } => {
    const at = spine[idx];
    const before = spine[Math.max(0, idx - 1)];
    const after = spine[Math.min(n - 1, idx + 1)];
    const fx = before.x - after.x;
    const fy = before.y - after.y;
    const fd = Math.hypot(fx, fy) || 1;
    const hw = halfWidthAt(k, idx / (n - 1)) * 0.72;
    return {
      x: at.x,
      y: at.y,
      nx: (-fy / fd) * hw,
      ny: (fx / fd) * hw,
      angle: Math.atan2(fy, fx),
    };
  };

  const pec = finRoot(Math.round((n - 1) * 0.2));
  drawFin(
    ctx,
    pec.x + pec.nx,
    pec.y + pec.ny,
    pec.angle + 2.0 + flutter,
    k.length * 0.3,
    k.length * 0.085,
    k.finColor,
    3
  );
  drawFin(
    ctx,
    pec.x - pec.nx,
    pec.y - pec.ny,
    pec.angle - 2.0 - flutter,
    k.length * 0.3,
    k.length * 0.085,
    k.finColor,
    3
  );

  const belly = finRoot(Math.round((n - 1) * 0.52));
  drawFin(
    ctx,
    belly.x + belly.nx,
    belly.y + belly.ny,
    belly.angle + 2.25,
    k.length * 0.18,
    k.length * 0.055,
    k.finColor,
    2
  );
  drawFin(
    ctx,
    belly.x - belly.nx,
    belly.y - belly.ny,
    belly.angle - 2.25,
    k.length * 0.18,
    k.length * 0.055,
    k.finColor,
    2
  );
  drawTailFin(ctx, k, tailAngle, tailSway, k.finColor);

  // Body
  const outline = computeOutline(k);
  traceBody(ctx, outline);
  ctx.fillStyle = k.baseColor;
  ctx.fill();

  ctx.save();
  traceBody(ctx, outline);
  ctx.clip();

  // Colour patches: bold saddles across the back, plus a head and a tail-base patch.
  const patchAt = (
    t: number,
    along: number,
    across: number,
    side: number,
    color: string,
    seed: number
  ): void => {
    const idx = Math.min(n - 2, Math.max(0, Math.round(t * (n - 1))));
    const pt = spine[idx];
    const nxt = spine[Math.min(n - 1, idx + 1)];
    const dx = nxt.x - pt.x;
    const dy = nxt.y - pt.y;
    const d = Math.hypot(dx, dy) || 1;
    const nx = -dy / d;
    const ny = dx / d;
    patchPath(
      ctx,
      pt.x + nx * side * k.width * 1.2,
      pt.y + ny * side * k.width * 1.2,
      along,
      across,
      Math.atan2(dy, dx),
      seed
    );
    ctx.fillStyle = color;
    ctx.fill();
  };

  for (let m = 0; m < k.marks.length; m++) {
    const mark = k.marks[m];
    patchAt(
      mark.t,
      mark.radius * 2.1 * scale,
      mark.radius * 1.5 * scale,
      mark.offsetSide,
      mark.color,
      k.turnSeed + m * 2.3
    );
  }
  if (k.marks.length > 0) {
    const first = k.marks[0];
    const last = k.marks[k.marks.length - 1];
    patchAt(
      0.07,
      first.radius * 1.1 * scale,
      first.radius * 0.95 * scale,
      first.offsetSide * 0.5,
      first.color,
      k.turnSeed + 9.1
    );
    patchAt(
      0.9,
      last.radius * 0.9 * scale,
      last.radius * 0.75 * scale,
      -last.offsetSide,
      last.color,
      k.turnSeed + 14.7
    );
  }

  // Scales: faint overlapping arcs, only on fish big enough to carry them.
  if (k.length > 60) {
    ctx.strokeStyle = 'rgba(20, 52, 46, 0.085)';
    ctx.lineWidth = 0.7;
    const step = k.width * 0.3;
    const rows = Math.max(4, Math.floor((k.length * 0.74) / step));
    for (let r = 0; r < rows; r++) {
      const t = 0.17 + (r / rows) * 0.74;
      const idx = Math.min(n - 2, Math.max(1, Math.round(t * (n - 1))));
      const pt = spine[idx];
      const nxt = spine[idx + 1];
      const dx = nxt.x - pt.x;
      const dy = nxt.y - pt.y;
      const d = Math.hypot(dx, dy) || 1;
      const ux = dx / d;
      const uy = dy / d;
      const hw = halfWidthAt(k, t) * 0.84;
      const cols = Math.max(2, Math.round(hw / (step * 0.5)));
      const stagger = r % 2 === 0 ? 0 : step * 0.25;
      for (let c = 0; c < cols; c++) {
        const f = (c / (cols - 1)) * 2 - 1;
        const cx = pt.x - uy * (f * hw + stagger * 0.4) + ux * stagger;
        const cy = pt.y + ux * (f * hw + stagger * 0.4) + uy * stagger;
        const facing = Math.atan2(uy, ux);
        ctx.beginPath();
        ctx.arc(cx, cy, step * 0.55, facing - 1.15, facing + 1.15);
        ctx.stroke();
      }
    }
  }

  // Roundness: flanks fall into shadow, the back catches the light.
  for (let j = 1; j <= 3; j++) {
    traceBody(ctx, computeOutline(k, 1 - j * 0.22));
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.075)';
    ctx.lineWidth = k.width * 0.44;
    ctx.stroke();
  }
  traceBody(ctx, outline);
  ctx.strokeStyle = 'rgba(16, 44, 39, 0.16)';
  ctx.lineWidth = k.width * 1.1;
  ctx.stroke();
  traceBody(ctx, outline);
  ctx.strokeStyle = 'rgba(16, 44, 39, 0.24)';
  ctx.lineWidth = k.width * 0.5;
  ctx.stroke();

  // Dorsal ridge along the back
  const ridgeStart = Math.round((n - 1) * 0.24);
  const ridgeEnd = Math.round((n - 1) * 0.7);
  ctx.beginPath();
  for (let i = ridgeStart; i <= ridgeEnd; i++) {
    if (i === ridgeStart) ctx.moveTo(spine[i].x, spine[i].y);
    else ctx.lineTo(spine[i].x, spine[i].y);
  }
  ctx.globalAlpha = 0.5;
  ctx.strokeStyle = k.finColor;
  ctx.lineWidth = k.width * 0.16;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.globalAlpha = 1;

  // Light from the upper left: a broad sheen plus a narrow core, both shifted toward the light.
  ctx.beginPath();
  for (let i = 1; i < n - 2; i++) {
    const hw = halfWidthAt(k, i / (n - 1));
    const px = spine[i].x - 0.55 * hw * 0.34;
    const py = spine[i].y - 0.83 * hw * 0.34;
    if (i === 1) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // A blurred glow rather than a hard line, so it reads as wet sheen and not as a marking.
  ctx.shadowColor = 'rgba(255, 255, 255, 0.55)';
  ctx.shadowBlur = k.width * 0.38;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = k.width * 0.3;
  ctx.stroke();
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;

  // Water absorption: deeper water tints the fish toward celadon.
  const tint = (1 - shallow) * 0.36;
  if (tint > 0.01) {
    ctx.fillStyle = 'rgba(74, 140, 126, ' + tint.toFixed(3) + ')';
    ctx.fillRect(head.x - k.length, head.y - k.length, k.length * 2, k.length * 2);
  }

  // Drifting sunlight on the back
  const dap = Math.sin(timeSec * 0.9 + k.phaseOffset) * k.width * 0.6;
  ctx.fillStyle = 'rgba(255, 252, 236, 0.10)';
  ctx.beginPath();
  ctx.ellipse(spine[3].x + dap, spine[3].y - dap * 0.6, k.width * 0.9, k.width * 0.4, shoulderAngle, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(spine[8].x - dap, spine[8].y + dap * 0.6, k.width * 0.8, k.width * 0.36, shoulderAngle, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();

  // Eyes and barbels
  const eyeIdx = Math.round((n - 1) * 0.1);
  const eyeBase = spine[eyeIdx];
  const eDx = head.x - eyeBase.x;
  const eDy = head.y - eyeBase.y;
  const eLen = Math.hypot(eDx, eDy) || 1;
  const eNx = -eDy / eLen;
  const eNy = eDx / eLen;
  const spread = halfWidthAt(k, eyeIdx / (n - 1)) * 0.72;
  ctx.fillStyle = 'rgba(22, 32, 30, 0.78)';
  ctx.beginPath();
  ctx.arc(eyeBase.x + eNx * spread, eyeBase.y + eNy * spread, 1.35 * Math.max(0.85, scale), 0, Math.PI * 2);
  ctx.arc(eyeBase.x - eNx * spread, eyeBase.y - eNy * spread, 1.35 * Math.max(0.85, scale), 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  ctx.moveTo(outline.nose.x + eNx * k.width * 0.28, outline.nose.y + eNy * k.width * 0.28);
  ctx.lineTo(
    outline.nose.x + eNx * k.width * 0.5 + (head.x - neck.x) * 0.12,
    outline.nose.y + eNy * k.width * 0.5 + (head.y - neck.y) * 0.12
  );
  ctx.moveTo(outline.nose.x - eNx * k.width * 0.28, outline.nose.y - eNy * k.width * 0.28);
  ctx.lineTo(
    outline.nose.x - eNx * k.width * 0.5 + (head.x - neck.x) * 0.12,
    outline.nose.y - eNy * k.width * 0.5 + (head.y - neck.y) * 0.12
  );
  ctx.stroke();

  ctx.restore();
}

function drawPellet(ctx: CanvasRenderingContext2D, p: Pellet, timeSec: number): void {
  const x = p.x + Math.sin(timeSec * 2.1 + p.bobPhase) * 1.4;
  const y = p.y + Math.cos(timeSec * 1.8 + p.bobPhase) * 1.4;
  const r = p.radius;

  ctx.save();
  ctx.beginPath();
  ctx.arc(x + 2, y + 3, r * 1.05, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(12, 44, 38, 0.22)';
  ctx.fill();

  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  g.addColorStop(0, '#FFF4C9');
  g.addColorStop(0.55, '#E8B54A');
  g.addColorStop(1, '#B67A22');
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.restore();
}

export function createKoiLayer(onRipple: (x: number, y: number, strength: number) => void): KoiLayer {
  let width = 1280;
  let height = 800;
  let depthData: Uint8ClampedArray | null = null;
  let depthW = 1;
  let depthH = 1;

  let phase: PondPhase = 'idle';
  let feed: PondFeedState | null = null;
  let lastFeedId = 0;
  let pellets: Pellet[] = [];

  const koi: Koi[] = [];

  const random = mulberry32(20261209);
  const shoal = {
    x: width * 0.5,
    y: height * 0.42,
    angle: -0.4,
    speed: 0.34,
    nextDart: 4,
    fish: [] as ShoalFish[],
  };

  const makeShoalFish = (i: number): ShoalFish => {
    const length = 22 + random() * 9;
    const a = random() * Math.PI * 2;
    const r = Math.sqrt(random());
    const slotX = Math.cos(a) * r * SHOAL_SPREAD_X;
    const slotY = Math.sin(a) * r * SHOAL_SPREAD_Y;
    const x = shoal.x + slotX;
    const y = shoal.y + slotY;
    return {
      x,
      y,
      angle: shoal.angle,
      baseSpeed: 0.3 + random() * 0.12,
      length,
      width: length * 0.11,
      phase: random() * 6.28,
      slotX,
      slotY,
      dart: 0,
      warm: i % 5 === 0,
      spine: makeShoalSpine(x, y, shoal.angle, length),
      base: makeShoalSpine(x, y, shoal.angle, length),
    };
  };

  const layoutShoal = (): void => {
    shoal.x = width * 0.5;
    shoal.y = height * 0.42;
    shoal.fish = Array.from({ length: SHOAL_COUNT }, (_, i) => makeShoalFish(i));
  };
  layoutShoal();
  const shallownessAt = (x: number, y: number): number => {
    if (!depthData) return 0.5;
    const u = Math.min(0.999, Math.max(0, x / width));
    const v = Math.min(0.999, Math.max(0, y / height));
    const px = Math.floor(u * depthW);
    const py = Math.floor(v * depthH);
    return depthData[(py * depthW + px) * 4] / 255;
  };

  const updateShoal = (
    dt: number,
    timeSec: number,
    centroid: { x: number; y: number } | null
  ): void => {
    const frame = dt * 60;

    // The group as a whole meanders, and eases back toward open water.
    let turn = Math.sin(timeSec * 0.31) * 0.004 + Math.cos(timeSec * 0.19 + 1.3) * 0.003;
    const margin = 190;
    if (shoal.x < margin || shoal.x > width - margin || shoal.y < margin || shoal.y > height - margin) {
      const toCentre = Math.atan2(height * 0.5 - shoal.y, width * 0.5 - shoal.x);
      turn += Math.max(-0.016, Math.min(0.016, normalizeAngle(toCentre - shoal.angle) * 0.04));
    }
    if (feed && centroid && !feed.targetProjectId) {
      const dx = centroid.x - shoal.x;
      const dy = centroid.y - shoal.y;
      if (Math.hypot(dx, dy) > 110) {
        turn += Math.max(-0.012, Math.min(0.012, normalizeAngle(Math.atan2(dy, dx) - shoal.angle) * 0.03));
      }
    }
    shoal.angle = normalizeAngle(shoal.angle + turn * frame);
    shoal.x += Math.cos(shoal.angle) * shoal.speed * frame;
    shoal.y += Math.sin(shoal.angle) * shoal.speed * frame;

    // Every few seconds the whole group bolts, as real shoals do.
    if (timeSec > shoal.nextDart) {
      for (const f of shoal.fish) f.dart = 0.55 + random() * 0.45;
      shoal.nextDart = timeSec + 5 + random() * 7;
    }

    const cosA = Math.cos(shoal.angle);
    const sinA = Math.sin(shoal.angle);
    for (const f of shoal.fish) {
      const tx = shoal.x + f.slotX * cosA - f.slotY * sinA;
      const ty = shoal.y + f.slotX * sinA + f.slotY * cosA;
      const dx = tx - f.x;
      const dy = ty - f.y;
      const dist = Math.hypot(dx, dy);
      // Near its slot a fish holds the group's heading; drifted, it steers back.
      const pull = Math.min(1, dist / 70);
      const want =
        f.angle +
        normalizeAngle(Math.atan2(dy, dx) - f.angle) * pull +
        normalizeAngle(shoal.angle - f.angle) * (1 - pull) * 0.6;
      let rate = Math.max(-0.07, Math.min(0.07, normalizeAngle(want - f.angle) * 0.09));

      // Give way to koi.
      for (const k of koi) {
        if (!k.projectId) continue;
        const kx = f.x - k.x;
        const ky = f.y - k.y;
        const kd = Math.hypot(kx, ky);
        if (kd < 95 && kd > 1) {
          rate += Math.max(-0.09, Math.min(0.09, normalizeAngle(Math.atan2(ky, kx) - f.angle) * 0.12));
          if (f.dart < 0.7) f.dart = 0.7;
        }
      }

      f.angle = normalizeAngle(f.angle + rate * frame);
      f.dart = Math.max(0, f.dart - dt * 1.3);
      const speed = f.baseSpeed * (1 + f.dart * 2.3);
      f.x += Math.cos(f.angle) * speed * frame;
      f.y += Math.sin(f.angle) * speed * frame;

      // Body: a short trailing chain, plus a quick tail beat.
      const count = f.spine.length;
      const seg = f.length / (count - 1);
      f.base[0].x = f.x;
      f.base[0].y = f.y;
      let prevDir = f.angle + Math.PI;
      for (let s = 1; s < count; s++) {
        const prev = f.base[s - 1];
        const curr = f.base[s];
        const raw = Math.atan2(curr.y - prev.y, curr.x - prev.x);
        prevDir += Math.max(-0.12, Math.min(0.12, normalizeAngle(raw - prevDir)));
        curr.x = prev.x + Math.cos(prevDir) * seg;
        curr.y = prev.y + Math.sin(prevDir) * seg;
      }
      const beat = timeSec * (7 + f.dart * 6) + f.phase;
      const amp = f.length * 0.07 * (1 + f.dart);
      for (let s = 0; s < count; s++) {
        const from = f.base[Math.max(0, s - 1)];
        const to = f.base[Math.min(count - 1, s + 1)];
        const bx = to.x - from.x;
        const by = to.y - from.y;
        const bd = Math.hypot(bx, by) || 1;
        const w = amp * Math.pow(s / (count - 1), 1.3) * Math.sin(beat - s * 0.9);
        f.spine[s].x = f.base[s].x + (-by / bd) * w;
        f.spine[s].y = f.base[s].y + (bx / bd) * w;
      }
    }
  };

  return {
    resize(bed) {
      width = bed.width;
      height = bed.height;
      const ctx = bed.depth.getContext('2d');
      if (ctx) {
        const img = ctx.getImageData(0, 0, bed.depth.width, bed.depth.height);
        depthData = img.data;
        depthW = bed.depth.width;
        depthH = bed.depth.height;
      }
      layoutShoal();
    },

    sync(projectKois) {
      const existing = new Map<string, Koi>();
      for (const k of koi) if (k.projectId) existing.set(k.projectId, k);

      const next: Koi[] = [];

      projectKois.forEach((proj, idx) => {
        const palette = KOI_PALETTES[proj.colorIndex % KOI_PALETTES.length];
        const dims = targetDimensions(proj.connectedCount);
        const prev = existing.get(proj.id);
        if (prev) {
          prev.title = proj.title;
          prev.connectedCount = proj.connectedCount;
          prev.hasAttention = Boolean(proj.hasAttention);
          prev.targetLength = dims.length;
          prev.targetWidth = dims.width;
          prev.baseColor = palette.baseColor;
          prev.finColor = palette.finColor;
          prev.marks = palette.marks;
          next.push(prev);
          return;
        }
        const nx = 0.2 + ((idx * 0.29) % 0.6);
        const ny = 0.25 + ((idx * 0.37) % 0.5);
        const angle = Math.atan2(height * 0.5 - height * ny, width * 0.5 - width * nx);
        const newcomer: Koi = {
          uid: 'project-' + proj.id,
          projectId: proj.id,
          title: proj.title,
          connectedCount: proj.connectedCount,
          hasAttention: Boolean(proj.hasAttention),
          x: width * nx,
          y: height * ny,
          angle,
          speed: 0.44,
          baseSpeed: 0.38 + (idx % 3) * 0.04,
          length: dims.length * 0.8,
          targetLength: dims.length,
          width: dims.width * 0.8,
          targetWidth: dims.width,
          phaseOffset: idx * 1.45 + 0.3,
          turnSeed: idx * 21.7 + 4.4,
          lastAttentionSec: -10,
          baseColor: palette.baseColor,
          finColor: palette.finColor,
          marks: palette.marks,
          spine: makeSpine(width * nx, height * ny, angle, dims.length * 0.8),
          base: makeSpine(width * nx, height * ny, angle, dims.length * 0.8),
        };
        next.push(newcomer);
        onRipple(newcomer.x, newcomer.y, 0.7);
      });

      koi.length = 0;
      koi.push(...next);
    },

    setFeed(next) {
      feed = next;
      if (!next) {
        pellets = [];
        lastFeedId = 0;
        return;
      }
      if (next.id === lastFeedId) return;
      lastFeedId = next.id;
      const cx = Math.max(120, Math.min(width - 120, next.x * width));
      const cy = Math.max(110, Math.min(height - 140, next.y * height));
      const count = Math.max(2, Math.min(5, next.pelletCount));
      const created: Pellet[] = [];
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + 0.4;
        const spread = count === 1 ? 0 : 10 + (i % 2) * 14;
        created.push({
          x: cx + Math.cos(a) * spread,
          y: cy + Math.sin(a) * spread,
          radius: 4.2 + (i % 2) * 1.1,
          bobPhase: i * 1.4,
          eaten: false,
        });
      }
      pellets = created;
      onRipple(cx, cy, 0.9);
    },

    setPhase(next) {
      phase = next;
    },

    update(dt, timeSec) {
      const uneaten = pellets.filter((p) => !p.eaten);
      const centroid =
        uneaten.length > 0
          ? {
              x: uneaten.reduce((s, p) => s + p.x, 0) / uneaten.length,
              y: uneaten.reduce((s, p) => s + p.y, 0) / uneaten.length,
            }
          : null;

      updateShoal(dt, timeSec, centroid);

      for (let idx = 0; idx < koi.length; idx++) {
        const k = koi[idx];

        k.length += (k.targetLength - k.length) * Math.min(1, dt * 2.4);
        k.width += (k.targetWidth - k.width) * Math.min(1, dt * 2.4);

        const isWinner = Boolean(
          feed &&
            centroid &&
            ((feed.targetProjectId && k.projectId === feed.targetProjectId) ||
              (!feed.targetProjectId && feed.status === 'eating' && idx === 0))
        );
        const isEating = Boolean(isWinner && feed && feed.status === 'eating');

        const targetSpeed = isEating
          ? k.baseSpeed * 2.3
          : isWinner
            ? k.baseSpeed * 1.45
            : phase === 'drop_ready' || phase === 'thinking'
              ? k.baseSpeed * 1.15
              : k.baseSpeed;
        k.speed += (targetSpeed - k.speed) * Math.min(1, dt * 3.5);

        // Lazy meander: slow, wide S-curves rather than loops.
        let turnRate =
          Math.sin(timeSec * 0.42 + k.turnSeed) * 0.0035 +
          Math.cos(timeSec * 0.23 + k.turnSeed * 1.7) * 0.002;

        if (isWinner && centroid) {
          const aim = isEating && uneaten[0] ? uneaten[0] : centroid;
          const dx = aim.x - k.x;
          const dy = aim.y - k.y;
          const dist = Math.hypot(dx, dy);
          if (isEating) {
            turnRate += Math.max(-0.05, Math.min(0.05, normalizeAngle(Math.atan2(dy, dx) - k.angle) * 0.1));
            for (const p of uneaten) {
              if (Math.hypot(p.x - k.x, p.y - k.y) < Math.max(EAT_RADIUS, k.width * 2.2)) {
                p.eaten = true;
                onRipple(p.x, p.y, EAT_RIPPLE_STRENGTH);
              }
            }
          } else if (dist > 52) {
            turnRate += Math.max(-0.035, Math.min(0.035, normalizeAngle(Math.atan2(dy, dx) - k.angle) * 0.06));
          } else {
            turnRate += 0.025;
          }
        }

        // Ease back toward open water well before the edge, with a gentle arc instead of a snap.
        const margin = 130;
        if (k.x < margin || k.x > width - margin || k.y < margin || k.y > height - margin) {
          const toCenter = Math.atan2(height * 0.5 - k.y, width * 0.5 - k.x);
          turnRate += Math.max(-0.02, Math.min(0.02, normalizeAngle(toCenter - k.angle) * 0.045));
        }

        k.angle = normalizeAngle(k.angle + turnRate * (dt * 60));
        const step = k.speed * (dt * 60);
        k.x += Math.cos(k.angle) * step;
        k.y += Math.sin(k.angle) * step;

        const count = k.spine.length;
        const seg = k.length / (count - 1);
        // A long body can only curl so far: cap the bend per segment so it never folds.
        const maxBend = 1.15 / (count - 1);
        k.base[0].x = k.x;
        k.base[0].y = k.y;
        // The chain runs from the head toward the tail, so it starts opposite the heading.
        let prevDir = k.angle + Math.PI;
        for (let s = 1; s < count; s++) {
          const prev = k.base[s - 1];
          const curr = k.base[s];
          const raw = Math.atan2(curr.y - prev.y, curr.x - prev.x);
          prevDir += Math.max(-maxBend, Math.min(maxBend, normalizeAngle(raw - prevDir)));
          curr.x = prev.x + Math.cos(prevDir) * seg;
          curr.y = prev.y + Math.sin(prevDir) * seg;
        }

        // Travelling swim wave: still at the head, growing toward the tail.
        // Asymmetric beat: a quick flick followed by a slower glide.
        const beat = timeSec * (isEating ? 7.4 : 5.2) + k.phaseOffset;
        const waveStep = (0.58 * 13) / (count - 1);
        const waveAmp = k.length * (isEating ? 0.075 : 0.05);
        for (let s = 0; s < count; s++) {
          const f = s / (count - 1);
          const from = k.base[Math.max(0, s - 1)];
          const to = k.base[Math.min(count - 1, s + 1)];
          const dx = to.x - from.x;
          const dy = to.y - from.y;
          const d = Math.hypot(dx, dy) || 1;
          const p = beat - s * waveStep;
          const w = waveAmp * Math.pow(f, 1.35) * Math.sin(p + 0.35 * Math.sin(p));
          k.spine[s].x = k.base[s].x + (-dy / d) * w;
          k.spine[s].y = k.base[s].y + (dx / d) * w;
        }

        if (
          k.hasAttention &&
          !isWinner &&
          timeSec - k.lastAttentionSec > ATTENTION_INTERVAL
        ) {
          k.lastAttentionSec = timeSec;
          onRipple(k.x, k.y, 0.4);
        }
      }
    },

    draw(ctx, timeSec) {
      // The engine clears this canvas before drawing the submerged plants underneath the fish.

      for (const f of shoal.fish) {
        const shallow = shallownessAt(f.x, f.y);
        drawShoalShadow(ctx, f, 4, 0.18 - shallow * 0.05);
      }
      for (const f of shoal.fish) {
        drawShoalFish(ctx, f, timeSec, shallownessAt(f.x, f.y));
      }
      for (const k of koi) {
        const shallow = shallownessAt(k.x, k.y);
        const scale = k.length / 56;
        drawShadow(ctx, k, 10 * scale, 0.24 - shallow * 0.06);
      }
      for (const k of koi) {
        drawKoi(ctx, k, timeSec, shallownessAt(k.x, k.y));
      }
      for (const p of pellets) {
        if (!p.eaten) drawPellet(ctx, p, timeSec);
      }
    },

    hitTest(x, y) {
      for (const k of koi) {
        if (!k.projectId) continue;
        const reach = Math.max(24, k.width * 2.4);
        for (let i = 0; i <= 6; i++) {
          const pt = k.spine[i];
          if (pt && Math.hypot(x - pt.x, y - pt.y) < reach) {
            return {
              projectId: k.projectId,
              title: k.title,
              connectedCount: k.connectedCount,
              x: k.x,
              y: k.y,
            };
          }
        }
      }
      return null;
    },
  };
}
