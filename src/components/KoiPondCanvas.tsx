import React, { useEffect, useRef, useState } from 'react';
import {
  KOI_PALETTES,
  type PondFeedState,
  type PondPhase,
  type PondProjectKoi,
  type PondRippleEvent,
} from '../lib/pondPhaseEngine';

interface KoiPondCanvasProps {
  phase: PondPhase;
  stillWater: boolean;
  latestRipple: PondRippleEvent | null;
  projectKois: PondProjectKoi[];
  feedState: PondFeedState | null;
  /** True when Graph view ("Beneath the Surface") is active so pond is unobstructed */
  immersiveGraph?: boolean;
  onSelectProjectKoi?: (projectId: string) => void;
}

interface SpinePoint {
  x: number;
  y: number;
}

interface KoiMark {
  t: number;
  radius: number;
  offsetSide: number;
  color: string;
}

interface KoiFish {
  uid: string;
  projectId?: string;
  projectTitle?: string;
  connectedCount: number;
  hasAttention: boolean;
  isAmbient: boolean;
  x: number;
  y: number;
  angle: number;
  speed: number;
  baseSpeed: number;
  length: number;
  targetLength: number;
  width: number;
  targetWidth: number;
  phaseOffset: number;
  turnNoiseSeed: number;
  lastAttentionRippleMs: number;
  baseColor: string;
  finColor: string;
  marks: KoiMark[];
  spine: SpinePoint[];
}

interface FeedPellet {
  x: number;
  y: number;
  radius: number;
  bobPhase: number;
  eaten: boolean;
  fadeAlpha: number;
}

interface WaterRipple {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  alpha: number;
  lineWidth: number;
  tint: string;
  rings: number;
}

interface LilyPad {
  nx: number;
  ny: number;
  radius: number;
  notchAngle: number;
  bobPhase: number;
  hasBlossom?: 'ivory' | 'blush';
}

interface SurfaceBubble {
  nx: number;
  ny: number;
  r: number;
  phase: number;
}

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

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function drawOrganicBlob(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  seed: number,
  lobes = 7
): void {
  const steps = 42;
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

function buildPondBedBuffer(width: number, height: number): HTMLCanvasElement {
  const off = document.createElement('canvas');
  off.width = Math.max(1, Math.floor(width));
  off.height = Math.max(1, Math.floor(height));
  const ctx = off.getContext('2d');
  if (!ctx) return off;

  const rand = mulberry32(4219);

  // 1. Base celadon-sage depth gradient (Ripple House palette)
  const bg = ctx.createRadialGradient(
    width * 0.52,
    height * 0.44,
    Math.min(width, height) * 0.06,
    width * 0.5,
    height * 0.5,
    Math.max(width, height) * 0.85
  );
  bg.addColorStop(0, '#72A99A');
  bg.addColorStop(0.42, '#558E80');
  bg.addColorStop(0.78, '#3B7267');
  bg.addColorStop(1, '#29574F');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // 2. Painterly topographic shallow contours
  const shoals = [
    { nx: 0.44, ny: 0.46, rx: 0.25, ry: 0.19, seed: 1.2, fill: 'rgba(176, 212, 198, 0.36)' },
    { nx: 0.45, ny: 0.48, rx: 0.16, ry: 0.12, seed: 2.7, fill: 'rgba(220, 232, 214, 0.46)' },
    { nx: 0.47, ny: 0.49, rx: 0.09, ry: 0.07, seed: 4.1, fill: 'rgba(238, 241, 226, 0.52)' },
    { nx: 0.84, ny: 0.78, rx: 0.24, ry: 0.21, seed: 3.3, fill: 'rgba(170, 206, 191, 0.38)' },
    { nx: 0.88, ny: 0.81, rx: 0.14, ry: 0.13, seed: 5.1, fill: 'rgba(224, 234, 215, 0.50)' },
    { nx: 0.16, ny: 0.82, rx: 0.20, ry: 0.16, seed: 6.4, fill: 'rgba(164, 202, 187, 0.30)' },
    { nx: 0.14, ny: 0.84, rx: 0.11, ry: 0.09, seed: 2.1, fill: 'rgba(218, 229, 211, 0.42)' },
    { nx: 0.78, ny: 0.18, rx: 0.19, ry: 0.14, seed: 0.8, fill: 'rgba(155, 196, 182, 0.25)' },
    { nx: 0.22, ny: 0.20, rx: 0.18, ry: 0.15, seed: 4.8, fill: 'rgba(148, 190, 177, 0.22)' },
  ];

  for (const s of shoals) {
    ctx.save();
    drawOrganicBlob(ctx, width * s.nx, height * s.ny, width * s.rx, height * s.ry, s.seed, 6);
    ctx.fillStyle = s.fill;
    ctx.fill();
    ctx.restore();
  }

  // 3. Soft submerged river pebbles in shallow patches (Bide warmth)
  const pebbleZones = [
    { nx: 0.12, ny: 0.16, r: 0.16 },
    { nx: 0.88, ny: 0.82, r: 0.18 },
    { nx: 0.16, ny: 0.84, r: 0.15 },
    { nx: 0.84, ny: 0.18, r: 0.14 },
    { nx: 0.46, ny: 0.50, r: 0.15 },
  ];
  const pebbleColors = ['#7D968D', '#8C9B8E', '#A8A99A', '#6D8881', '#B7BAA8', '#99A698'];

  for (const zone of pebbleZones) {
    for (let i = 0; i < 18; i++) {
      const a = rand() * Math.PI * 2;
      const dist = Math.sqrt(rand()) * Math.min(width, height) * zone.r;
      const px = width * zone.nx + Math.cos(a) * dist;
      const py = height * zone.ny + Math.sin(a) * dist;
      const rx = 6 + rand() * 14;
      const ry = rx * (0.62 + rand() * 0.34);
      const rot = rand() * Math.PI;
      const col = pebbleColors[Math.floor(rand() * pebbleColors.length)];

      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(rot);

      ctx.beginPath();
      ctx.ellipse(2, 3, rx, ry, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(20, 52, 46, 0.13)';
      ctx.fill();

      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.fillStyle = col;
      ctx.globalAlpha = 0.34 + rand() * 0.18;
      ctx.fill();

      ctx.beginPath();
      ctx.ellipse(-rx * 0.22, -ry * 0.24, rx * 0.45, ry * 0.36, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(246, 250, 242, 0.24)';
      ctx.fill();
      ctx.restore();
    }
  }

  return off;
}

const LILY_PADS: LilyPad[] = [
  { nx: 0.06, ny: 0.14, radius: 34, notchAngle: 0.6, bobPhase: 0.3 },
  { nx: 0.11, ny: 0.21, radius: 22, notchAngle: 2.2, bobPhase: 1.7, hasBlossom: 'ivory' },
  { nx: 0.94, ny: 0.16, radius: 38, notchAngle: 2.5, bobPhase: 2.4 },
  { nx: 0.88, ny: 0.23, radius: 24, notchAngle: 4.1, bobPhase: 3.1, hasBlossom: 'blush' },
  { nx: 0.93, ny: 0.84, radius: 42, notchAngle: 3.8, bobPhase: 1.1 },
  { nx: 0.86, ny: 0.90, radius: 26, notchAngle: 5.4, bobPhase: 4.2, hasBlossom: 'ivory' },
  { nx: 0.07, ny: 0.86, radius: 32, notchAngle: 5.2, bobPhase: 2.8 },
  { nx: 0.56, ny: 0.89, radius: 20, notchAngle: 1.4, bobPhase: 0.9 },
];

const SURFACE_BUBBLES: SurfaceBubble[] = [
  { nx: 0.19, ny: 0.34, r: 5.5, phase: 0.4 },
  { nx: 0.82, ny: 0.42, r: 7.0, phase: 1.8 },
  { nx: 0.74, ny: 0.68, r: 4.5, phase: 2.9 },
  { nx: 0.28, ny: 0.76, r: 6.2, phase: 4.1 },
  { nx: 0.49, ny: 0.14, r: 5.0, phase: 5.0 },
  { nx: 0.91, ny: 0.58, r: 4.2, phase: 3.5 },
];

function computeKoiTargetDimensions(connectedCount: number): { length: number; width: number } {
  // Tasteful growth curve: sleek young koi (44px) -> mature stately koi (76px max)
  const length = 44 + Math.min(32, Math.sqrt(Math.max(0, connectedCount)) * 9.5);
  const width = length * 0.235;
  return { length, width };
}

function makeSpine(startX: number, startY: number, angle: number, length: number): SpinePoint[] {
  const segmentCount = 12;
  const segLen = length / (segmentCount - 1);
  const spine: SpinePoint[] = [];
  for (let i = 0; i < segmentCount; i++) {
    spine.push({
      x: startX - Math.cos(angle) * i * segLen,
      y: startY - Math.sin(angle) * i * segLen,
    });
  }
  return spine;
}

function createAmbientMinnows(width: number, height: number): KoiFish[] {
  const configs = [
    {
      uid: 'ambient_silver_1',
      nx: 0.23,
      ny: 0.28,
      angle: 0.55,
      length: 36,
      width: 8.6,
      speed: 0.42,
      baseColor: '#EEF4F2',
      finColor: 'rgba(242, 250, 248, 0.58)',
      marks: [{ t: 0.32, radius: 4.2, offsetSide: 0, color: '#CFE0DC' }],
    },
    {
      uid: 'ambient_gold_2',
      nx: 0.82,
      ny: 0.66,
      angle: -2.4,
      length: 34,
      width: 8.2,
      speed: 0.45,
      baseColor: '#F3E3BF',
      finColor: 'rgba(255, 245, 220, 0.55)',
      marks: [{ t: 0.28, radius: 4.0, offsetSide: 0, color: '#E6B768' }],
    },
  ];
  return configs.map((c, idx) => {
    const sx = width * c.nx;
    const sy = height * c.ny;
    return {
      uid: c.uid,
      connectedCount: 0,
      hasAttention: false,
      isAmbient: true,
      x: sx,
      y: sy,
      angle: c.angle,
      speed: c.speed,
      baseSpeed: c.speed,
      length: c.length,
      targetLength: c.length,
      width: c.width,
      targetWidth: c.width,
      phaseOffset: idx * 2.1 + 0.7,
      turnNoiseSeed: idx * 17.3 + 5.2,
      lastAttentionRippleMs: 0,
      baseColor: c.baseColor,
      finColor: c.finColor,
      marks: c.marks,
      spine: makeSpine(sx, sy, c.angle, c.length),
    };
  });
}

function createProjectKoiFish(
  proj: PondProjectKoi,
  idx: number,
  width: number,
  height: number,
  emergeFromPad: boolean
): KoiFish {
  const palette = KOI_PALETTES[proj.colorIndex % KOI_PALETTES.length];
  const dims = computeKoiTargetDimensions(proj.connectedCount);
  const pad = LILY_PADS[idx % LILY_PADS.length];

  const startX = emergeFromPad
    ? width * pad.nx
    : width * (0.18 + ((idx * 0.29) % 0.66));
  const startY = emergeFromPad
    ? height * pad.ny
    : height * (0.22 + ((idx * 0.37) % 0.58));
  const angle = Math.atan2(height * 0.5 - startY, width * 0.5 - startX) + (idx % 2 ? 0.35 : -0.35);

  return {
    uid: `proj_${proj.id}`,
    projectId: proj.id,
    projectTitle: proj.title,
    connectedCount: proj.connectedCount,
    hasAttention: Boolean(proj.hasAttention),
    isAmbient: false,
    x: startX,
    y: startY,
    angle,
    speed: 0.44,
    baseSpeed: 0.38 + (idx % 3) * 0.04,
    length: emergeFromPad ? dims.length * 0.85 : dims.length,
    targetLength: dims.length,
    width: emergeFromPad ? dims.width * 0.85 : dims.width,
    targetWidth: dims.width,
    phaseOffset: idx * 1.45 + 0.3,
    turnNoiseSeed: idx * 21.7 + 4.4,
    lastAttentionRippleMs: 0,
    baseColor: palette.baseColor,
    finColor: palette.finColor,
    marks: palette.marks,
    spine: makeSpine(startX, startY, angle, dims.length),
  };
}

function drawKoiFish(
  ctx: CanvasRenderingContext2D,
  fish: KoiFish,
  timeSec: number,
  shadowOnly: boolean
): void {
  const spine = fish.spine;
  const n = spine.length;
  if (n < 4) return;

  const sizeScale = fish.length / 56;
  const halfWidthAt = (t: number): number => {
    if (t < 0.22) {
      return fish.width * Math.sin((t / 0.22) * (Math.PI / 2)) * 0.98;
    }
    return fish.width * Math.pow(1 - (t - 0.22) / 0.82, 1.38);
  };

  const leftPts: SpinePoint[] = [];
  const rightPts: SpinePoint[] = [];

  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const curr = spine[i];
    const prev = spine[Math.max(0, i - 1)];
    const next = spine[Math.min(n - 1, i + 1)];
    const tx = next.x - prev.x;
    const ty = next.y - prev.y;
    const len = Math.hypot(tx, ty) || 1;
    const nx = -ty / len;
    const ny = tx / len;
    const hw = halfWidthAt(t);
    leftPts.push({ x: curr.x + nx * hw, y: curr.y + ny * hw });
    rightPts.push({ x: curr.x - nx * hw, y: curr.y - ny * hw });
  }

  ctx.save();
  if (shadowOnly) {
    ctx.translate(7 * sizeScale, 11 * sizeScale);
  }

  const head = spine[0];
  const neck = spine[2];
  const tailBase = spine[n - 2];
  const tailTip = spine[n - 1];
  const tailAngle = Math.atan2(tailTip.y - tailBase.y, tailTip.x - tailBase.x);
  const tailSway = Math.sin(timeSec * 5.6 + fish.phaseOffset) * 0.28;

  // 1. Pectoral fins
  const shoulderAngle = Math.atan2(head.y - neck.y, head.x - neck.x);
  const finFlutter = Math.sin(timeSec * 3.4 + fish.phaseOffset) * 0.16;
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.translate(neck.x, neck.y);
    ctx.rotate(shoulderAngle + side * (1.08 + finFlutter));
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(
      fish.width * 0.95,
      side * fish.width * 0.55,
      fish.width * 1.45,
      side * fish.width * 0.1
    );
    ctx.quadraticCurveTo(fish.width * 0.85, -side * fish.width * 0.25, 0, 0);
    ctx.fillStyle = shadowOnly ? 'rgba(13, 42, 37, 0.13)' : fish.finColor;
    ctx.fill();
    ctx.restore();
  }

  // 2. Flowing translucent tail fin
  ctx.save();
  ctx.translate(tailTip.x, tailTip.y);
  ctx.rotate(tailAngle + tailSway);
  ctx.beginPath();
  ctx.moveTo(-2, 0);
  ctx.quadraticCurveTo(
    fish.length * 0.14,
    -fish.width * 0.85,
    fish.length * 0.26,
    -fish.width * 0.62
  );
  ctx.quadraticCurveTo(
    fish.length * 0.15,
    0,
    fish.length * 0.26,
    fish.width * 0.62
  );
  ctx.quadraticCurveTo(fish.length * 0.14, fish.width * 0.85, -2, 0);
  ctx.closePath();
  ctx.fillStyle = shadowOnly ? 'rgba(13, 42, 37, 0.14)' : fish.finColor;
  ctx.fill();
  ctx.restore();

  // 3. Smooth tapered body
  ctx.beginPath();
  const snoutDirX = head.x - spine[1].x;
  const snoutDirY = head.y - spine[1].y;
  const snoutLen = Math.hypot(snoutDirX, snoutDirY) || 1;
  const noseX = head.x + (snoutDirX / snoutLen) * (fish.width * 0.42);
  const noseY = head.y + (snoutDirY / snoutLen) * (fish.width * 0.42);

  ctx.moveTo(noseX, noseY);
  for (let i = 1; i < n; i++) ctx.lineTo(leftPts[i].x, leftPts[i].y);
  ctx.lineTo(tailTip.x, tailTip.y);
  for (let i = n - 1; i >= 1; i--) ctx.lineTo(rightPts[i].x, rightPts[i].y);
  ctx.closePath();

  if (shadowOnly) {
    ctx.fillStyle = 'rgba(12, 40, 35, 0.22)';
    ctx.fill();
    ctx.restore();
    return;
  }

  ctx.fillStyle = fish.baseColor;
  ctx.fill();

  // Clipped koi markings scaled smoothly with koi growth
  ctx.save();
  ctx.clip();
  for (const mark of fish.marks) {
    const idx = Math.min(n - 2, Math.max(0, Math.round(mark.t * (n - 1))));
    const pt = spine[idx];
    const nxt = spine[Math.min(n - 1, idx + 1)];
    const dx = nxt.x - pt.x;
    const dy = nxt.y - pt.y;
    const dLen = Math.hypot(dx, dy) || 1;
    const nx = -dy / dLen;
    const ny = dx / dLen;
    ctx.beginPath();
    ctx.ellipse(
      pt.x + nx * mark.offsetSide * fish.width * 0.6,
      pt.y + ny * mark.offsetSide * fish.width * 0.6,
      mark.radius * 1.25 * sizeScale,
      mark.radius * 0.85 * sizeScale,
      Math.atan2(dy, dx),
      0,
      Math.PI * 2
    );
    ctx.fillStyle = mark.color;
    ctx.fill();
  }

  ctx.beginPath();
  for (let i = 1; i < n - 2; i++) {
    if (i === 1) ctx.moveTo(spine[i].x, spine[i].y);
    else ctx.lineTo(spine[i].x, spine[i].y);
  }
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
  ctx.lineWidth = fish.width * 0.42;
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.restore();

  // Subtle dark eyes
  const eyePt = spine[1];
  const eDx = head.x - eyePt.x;
  const eDy = head.y - eyePt.y;
  const eLen = Math.hypot(eDx, eDy) || 1;
  const eNx = -eDy / eLen;
  const eNy = eDx / eLen;
  const eyeSpread = fish.width * 0.42;
  ctx.fillStyle = 'rgba(24, 34, 32, 0.72)';
  ctx.beginPath();
  ctx.arc(eyePt.x + eNx * eyeSpread, eyePt.y + eNy * eyeSpread, 1.35 * Math.max(0.85, sizeScale), 0, Math.PI * 2);
  ctx.arc(eyePt.x - eNx * eyeSpread, eyePt.y - eNy * eyeSpread, 1.35 * Math.max(0.85, sizeScale), 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawLilyPad(
  ctx: CanvasRenderingContext2D,
  pad: LilyPad,
  width: number,
  height: number,
  timeSec: number
): void {
  const cx = width * pad.nx + Math.sin(timeSec * 0.55 + pad.bobPhase) * 2.5;
  const cy = height * pad.ny + Math.cos(timeSec * 0.45 + pad.bobPhase) * 2.0;
  const r = pad.radius;
  const notchHalf = 0.22;

  ctx.save();

  ctx.beginPath();
  ctx.moveTo(cx + 5, cy + 7);
  ctx.arc(cx + 5, cy + 7, r, pad.notchAngle + notchHalf, pad.notchAngle + Math.PI * 2 - notchHalf);
  ctx.closePath();
  ctx.fillStyle = 'rgba(18, 48, 42, 0.20)';
  ctx.fill();

  const grad = ctx.createRadialGradient(cx - r * 0.25, cy - r * 0.25, r * 0.1, cx, cy, r);
  grad.addColorStop(0, '#B2D47C');
  grad.addColorStop(0.65, '#86B358');
  grad.addColorStop(0.95, '#689343');
  grad.addColorStop(1, '#8D6E4C');

  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.arc(cx, cy, r, pad.notchAngle + notchHalf, pad.notchAngle + Math.PI * 2 - notchHalf);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(138, 92, 66, 0.35)';
  ctx.stroke();

  ctx.strokeStyle = 'rgba(228, 245, 198, 0.24)';
  ctx.lineWidth = 0.85;
  for (let i = 0; i < 6; i++) {
    const va = pad.notchAngle + notchHalf + 0.4 + i * 0.92;
    if (va < pad.notchAngle + Math.PI * 2 - notchHalf - 0.15) {
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(va) * r * 0.82, cy + Math.sin(va) * r * 0.82);
      ctx.stroke();
    }
  }

  if (pad.hasBlossom) {
    const bx = cx - Math.cos(pad.notchAngle) * r * 0.22;
    const by = cy - Math.sin(pad.notchAngle) * r * 0.22;
    const petalCount = 8;
    const petalLen = Math.max(7, r * 0.34);
    for (let i = 0; i < petalCount; i++) {
      const a = (i / petalCount) * Math.PI * 2 + timeSec * 0.05;
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(a);
      ctx.beginPath();
      ctx.ellipse(petalLen * 0.55, 0, petalLen * 0.55, petalLen * 0.24, 0, 0, Math.PI * 2);
      ctx.fillStyle = pad.hasBlossom === 'blush' ? '#FCE6EA' : '#FCFBF5';
      ctx.fill();
      ctx.restore();
    }
    ctx.beginPath();
    ctx.arc(bx, by, petalLen * 0.22, 0, Math.PI * 2);
    ctx.fillStyle = '#E8BA4D';
    ctx.fill();
  }

  ctx.restore();
}

function drawFeedPellets(
  ctx: CanvasRenderingContext2D,
  pellets: FeedPellet[],
  timeSec: number
): void {
  for (const p of pellets) {
    if (p.eaten || p.fadeAlpha <= 0.02) continue;
    const bobX = Math.sin(timeSec * 2.1 + p.bobPhase) * 1.4;
    const bobY = Math.cos(timeSec * 1.8 + p.bobPhase) * 1.4;
    const px = p.x + bobX;
    const py = p.y + bobY;

    ctx.save();
    ctx.globalAlpha = p.fadeAlpha;

    // Gentle floating water meniscus ring around pellet
    ctx.beginPath();
    ctx.arc(px, py, p.radius + 4 + Math.sin(timeSec * 3.2 + p.bobPhase) * 1.2, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(252, 244, 214, 0.42)';
    ctx.lineWidth = 0.9;
    ctx.stroke();

    // Soft shadow beneath
    ctx.beginPath();
    ctx.arc(px + 2, py + 3, p.radius, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(18, 48, 42, 0.24)';
    ctx.fill();

    // Warm golden feed pellet
    ctx.beginPath();
    ctx.arc(px, py, p.radius, 0, Math.PI * 2);
    ctx.fillStyle = '#EBB244';
    ctx.fill();
    ctx.strokeStyle = 'rgba(176, 114, 26, 0.55)';
    ctx.lineWidth = 0.8;
    ctx.stroke();

    // Sunlit specular dot
    ctx.beginPath();
    ctx.arc(px - p.radius * 0.3, py - p.radius * 0.3, p.radius * 0.34, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 250, 232, 0.88)';
    ctx.fill();

    ctx.restore();
  }
}

export const KoiPondCanvas: React.FC<KoiPondCanvasProps> = ({
  phase,
  stillWater,
  latestRipple,
  projectKois,
  feedState,
  immersiveGraph = false,
  onSelectProjectKoi,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const phaseRef = useRef<PondPhase>(phase);
  const stillWaterRef = useRef<boolean>(stillWater);
  const feedStateRef = useRef<PondFeedState | null>(feedState);
  const onSelectProjectKoiRef = useRef(onSelectProjectKoi);

  const koiSchoolRef = useRef<KoiFish[]>([]);
  const pelletsRef = useRef<FeedPellet[]>([]);
  const lastFeedIdRef = useRef<number>(0);
  const ripplesRef = useRef<WaterRipple[]>([]);
  const attractRef = useRef<{ x: number; y: number; untilMs: number } | null>(null);
  const lastPointerRippleRef = useRef<{ x: number; y: number; ts: number }>({
    x: 0,
    y: 0,
    ts: 0,
  });

  const [hoveredKoi, setHoveredKoi] = useState<{
    projectId: string;
    title: string;
    connectedCount: number;
    x: number;
    y: number;
  } | null>(null);

  phaseRef.current = phase;
  stillWaterRef.current = stillWater;
  feedStateRef.current = feedState;
  onSelectProjectKoiRef.current = onSelectProjectKoi;

  // Synchronize living koi school with real Relate Projects (preserving positions & smooth growth!)
  useEffect(() => {
    const w = window.innerWidth || 1280;
    const h = window.innerHeight || 800;
    const existing = koiSchoolRef.current;

    if (existing.length === 0) {
      const ambient = createAmbientMinnows(w, h);
      const projectFish = projectKois.map((proj, idx) =>
        createProjectKoiFish(proj, idx, w, h, false)
      );
      koiSchoolRef.current = [...ambient, ...projectFish];
      return;
    }

    const existingByProjId = new Map<string, KoiFish>();
    const ambientFish = existing.filter((f) => f.isAmbient);
    for (const f of existing) {
      if (f.projectId) existingByProjId.set(f.projectId, f);
    }

    const syncedProjects: KoiFish[] = projectKois.map((proj, idx) => {
      const prev = existingByProjId.get(proj.id);
      const dims = computeKoiTargetDimensions(proj.connectedCount);
      const palette = KOI_PALETTES[proj.colorIndex % KOI_PALETTES.length];
      if (prev) {
        prev.projectTitle = proj.title;
        prev.connectedCount = proj.connectedCount;
        prev.hasAttention = Boolean(proj.hasAttention);
        prev.targetLength = dims.length;
        prev.targetWidth = dims.width;
        prev.baseColor = palette.baseColor;
        prev.finColor = palette.finColor;
        prev.marks = palette.marks;
        return prev;
      }
      // Brand new project -> glide gracefully out from beneath a lily pad!
      const newcomer = createProjectKoiFish(proj, idx, w, h, true);
      ripplesRef.current.push({
        x: newcomer.x,
        y: newcomer.y,
        radius: 8,
        maxRadius: 95,
        alpha: 0.5,
        lineWidth: 1.5,
        tint: '240, 253, 247',
        rings: 2,
      });
      return newcomer;
    });

    koiSchoolRef.current = [
      ...(ambientFish.length > 0 ? ambientFish : createAmbientMinnows(w, h)),
      ...syncedProjects,
    ];
  }, [projectKois]);

  // Spawn or clear floating fish feed pellets when feedState changes
  useEffect(() => {
    if (!feedState) {
      pelletsRef.current = [];
      lastFeedIdRef.current = 0;
      return;
    }
    if (feedState.id !== lastFeedIdRef.current) {
      lastFeedIdRef.current = feedState.id;
      const w = window.innerWidth || 1280;
      const h = window.innerHeight || 800;
      // Place pellets cleanly in visible pond space (slightly nudged away from edges)
      const cx = Math.max(120, Math.min(w - 120, feedState.x * w));
      const cy = Math.max(110, Math.min(h - 140, feedState.y * h));
      const count = Math.max(2, Math.min(5, feedState.pelletCount));
      const nextPellets: FeedPellet[] = [];
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + 0.4;
        const spread = count === 1 ? 0 : 10 + (i % 2) * 14;
        nextPellets.push({
          x: cx + Math.cos(a) * spread,
          y: cy + Math.sin(a) * spread,
          radius: 4.2 + (i % 2) * 1.1,
          bobPhase: i * 1.4,
          eaten: false,
          fadeAlpha: 1,
        });
      }
      pelletsRef.current = nextPellets;
      ripplesRef.current.push({
        x: cx,
        y: cy,
        radius: 8,
        maxRadius: 175,
        alpha: 0.65,
        lineWidth: 2.0,
        tint: '254, 247, 219',
        rings: 3,
      });
    }
  }, [feedState]);

  // Respond to coordinated PondRippleEvents
  useEffect(() => {
    if (!latestRipple) return;
    const w = window.innerWidth || 1280;
    const h = window.innerHeight || 800;
    const px = latestRipple.x * w;
    const py = latestRipple.y * h;

    const cfg =
      latestRipple.strength === 'confirm'
        ? { maxRadius: 185, alpha: 0.62, lineWidth: 2.0, tint: '234, 255, 245', rings: 3 }
        : latestRipple.strength === 'drop'
          ? { maxRadius: 210, alpha: 0.68, lineWidth: 2.2, tint: '248, 254, 250', rings: 3 }
          : { maxRadius: 110, alpha: 0.45, lineWidth: 1.4, tint: '245, 252, 248', rings: 2 };

    ripplesRef.current.push({
      x: px,
      y: py,
      radius: 10,
      ...cfg,
    });

    if (latestRipple.attractKoi) {
      attractRef.current = {
        x: px,
        y: py,
        untilMs: performance.now() + 4500,
      };
    }
  }, [latestRipple]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let bedBuffer = buildPondBedBuffer(width, height);

    if (koiSchoolRef.current.length === 0) {
      koiSchoolRef.current = createAmbientMinnows(width, height);
    }

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      bedBuffer = buildPondBedBuffer(width, height);
    };
    resize();

    const findProjectKoiAt = (clientX: number, clientY: number): KoiFish | null => {
      for (const fish of koiSchoolRef.current) {
        if (!fish.projectId) continue;
        // Check proximity to snout or mid-body
        const mid = fish.spine[3] ?? { x: fish.x, y: fish.y };
        if (Math.hypot(clientX - mid.x, clientY - mid.y) < Math.max(26, fish.width * 2.1)) {
          return fish;
        }
      }
      return null;
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (stillWaterRef.current || prefersReducedMotion) return;
      const target = e.target as HTMLElement | null;
      const overUi = Boolean(
        target && target.closest('button, input, textarea, select, a, [data-no-ripple]')
      );

      if (!overUi) {
        const hitKoi = findProjectKoiAt(e.clientX, e.clientY);
        if (hitKoi && hitKoi.projectId && hitKoi.projectTitle) {
          setHoveredKoi({
            projectId: hitKoi.projectId,
            title: hitKoi.projectTitle,
            connectedCount: hitKoi.connectedCount,
            x: hitKoi.x,
            y: hitKoi.y,
          });
        } else {
          setHoveredKoi((curr) => (curr ? null : curr));
        }
      } else {
        setHoveredKoi((curr) => (curr ? null : curr));
      }

      const now = performance.now();
      const prev = lastPointerRippleRef.current;
      const dist = Math.hypot(e.clientX - prev.x, e.clientY - prev.y);
      if (dist > 46 && now - prev.ts > 85) {
        lastPointerRippleRef.current = { x: e.clientX, y: e.clientY, ts: now };
        if (ripplesRef.current.length < 18) {
          ripplesRef.current.push({
            x: e.clientX,
            y: e.clientY,
            radius: 5,
            maxRadius: 68,
            alpha: 0.34,
            lineWidth: 1.15,
            tint: '245, 252, 248',
            rings: 1,
          });
        }
      }
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (stillWaterRef.current) return;
      const target = e.target as HTMLElement | null;
      if (target && target.closest('button, input, textarea, select, a, [data-no-ripple]')) {
        return;
      }

      const hitKoi = findProjectKoiAt(e.clientX, e.clientY);
      if (hitKoi && hitKoi.projectId && onSelectProjectKoiRef.current) {
        ripplesRef.current.push({
          x: hitKoi.x,
          y: hitKoi.y,
          radius: 8,
          maxRadius: 110,
          alpha: 0.55,
          lineWidth: 1.6,
          tint: '234, 255, 245',
          rings: 2,
        });
        onSelectProjectKoiRef.current(hitKoi.projectId);
        return;
      }

      ripplesRef.current.push({
        x: e.clientX,
        y: e.clientY,
        radius: 6,
        maxRadius: 130,
        alpha: 0.5,
        lineWidth: 1.5,
        tint: '248, 254, 250',
        rings: 2,
      });
      attractRef.current = {
        x: e.clientX,
        y: e.clientY,
        untilMs: performance.now() + 3600,
      };
    };

    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerdown', handlePointerDown, { passive: true });

    let rafId = 0;
    let lastMs = performance.now();

    const renderFrame = (nowMs: number) => {
      const dt = Math.min(0.05, (nowMs - lastMs) / 1000);
      lastMs = nowMs;
      const timeSec = nowMs * 0.001;

      // 1. Pre-rendered painterly pond bed
      ctx.drawImage(bedBuffer, 0, 0, width, height);

      // 2. Soft sunlit caustic ribbons
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.strokeStyle = 'rgba(232, 248, 238, 0.095)';
      ctx.lineWidth = 1.6;
      const causticDriftX = (timeSec * 14) % 240;
      const causticDriftY = (timeSec * 8) % 240;
      for (let i = -1; i < 6; i++) {
        const bx = (i * width) / 4.5 + causticDriftX - 120;
        ctx.beginPath();
        for (let y = 0; y <= height; y += 70) {
          const wave =
            Math.sin(y * 0.009 + timeSec * 0.65 + i * 1.4) * 34 +
            Math.cos(y * 0.014 - timeSec * 0.4 + i) * 18;
          const x = bx + wave + causticDriftY * 0.35;
          if (y === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.restore();

      // 3. Update & draw koi school (Project Koi + Ambient Minnows)
      const koiSchool = koiSchoolRef.current;
      const activeFeed = feedStateRef.current;
      const uneatenPellets = pelletsRef.current.filter((p) => !p.eaten);
      const feedCentroid =
        uneatenPellets.length > 0
          ? {
              x: uneatenPellets.reduce((s, p) => s + p.x, 0) / uneatenPellets.length,
              y: uneatenPellets.reduce((s, p) => s + p.y, 0) / uneatenPellets.length,
            }
          : null;

      const attract =
        attractRef.current && nowMs < attractRef.current.untilMs
          ? attractRef.current
          : null;

      if (!prefersReducedMotion && !stillWaterRef.current) {
        for (let idx = 0; idx < koiSchool.length; idx++) {
          const fish = koiSchool[idx];

          // Smooth growth easing as Relate connections increase
          fish.length += (fish.targetLength - fish.length) * 0.04;
          fish.width += (fish.targetWidth - fish.width) * 0.04;

          // Determine if THIS koi is the winning project koi for the dropped file feed
          const isFeedWinner = Boolean(
            activeFeed &&
              feedCentroid &&
              ((activeFeed.targetProjectId && fish.projectId === activeFeed.targetProjectId) ||
                (!activeFeed.targetProjectId &&
                  activeFeed.status === 'eating' &&
                  idx === 0))
          );
          const isEating = Boolean(isFeedWinner && activeFeed?.status === 'eating');

          // Speed tuning
          const targetSpeed = isEating
            ? fish.baseSpeed * 2.35
            : isFeedWinner
              ? fish.baseSpeed * 1.45
              : phaseRef.current === 'drop_ready' || phaseRef.current === 'thinking'
                ? fish.baseSpeed * 1.15
                : fish.baseSpeed;
          fish.speed += (targetSpeed - fish.speed) * 0.06;

          let turnRate =
            Math.sin(timeSec * 0.42 + fish.turnNoiseSeed) * 0.011 +
            Math.cos(timeSec * 0.23 + fish.turnNoiseSeed * 1.7) * 0.007;

          if (isFeedWinner && feedCentroid) {
            // Aim at the nearest uneaten pellet when eating, or orbit gracefully when claimed!
            const targetPt =
              isEating && uneatenPellets[0]
                ? uneatenPellets[0]
                : feedCentroid;
            const dx = targetPt.x - fish.x;
            const dy = targetPt.y - fish.y;
            const dist = Math.hypot(dx, dy);

            if (isEating) {
              const desired = Math.atan2(dy, dx);
              const diff = normalizeAngle(desired - fish.angle);
              turnRate += Math.max(-0.11, Math.min(0.11, diff * 0.14));
              // Eat any pellet within snout range with a golden-jade ripple!
              for (const pellet of uneatenPellets) {
                if (Math.hypot(pellet.x - fish.x, pellet.y - fish.y) < 26) {
                  pellet.eaten = true;
                  ripplesRef.current.push({
                    x: pellet.x,
                    y: pellet.y,
                    radius: 6,
                    maxRadius: 120,
                    alpha: 0.65,
                    lineWidth: 2.0,
                    tint: '245, 250, 215',
                    rings: 2,
                  });
                }
              }
            } else if (dist > 52) {
              // Glide right up to the claimed feed and circle politely while user reviews File-It sheet
              const desired = Math.atan2(dy, dx);
              const diff = normalizeAngle(desired - fish.angle);
              turnRate += Math.max(-0.065, Math.min(0.065, diff * 0.075));
            } else {
              // Gentle curious circle just below the pellets
              turnRate += 0.035;
            }
          } else if (activeFeed && feedCentroid && !activeFeed.targetProjectId && idx < 3) {
            // While AI is still reading the file, nearby koi drift inquisitively without eating
            const dx = feedCentroid.x - fish.x;
            const dy = feedCentroid.y - fish.y;
            const dist = Math.hypot(dx, dy);
            if (dist > 95 && dist < 440) {
              const desired = Math.atan2(dy, dx);
              const diff = normalizeAngle(desired - fish.angle);
              turnRate += Math.max(-0.03, Math.min(0.03, diff * 0.035));
            }
          } else if (attract && idx < 3) {
            const dx = attract.x - fish.x;
            const dy = attract.y - fish.y;
            const dist = Math.hypot(dx, dy);
            if (dist > 65 && dist < 560) {
              const desired = Math.atan2(dy, dx);
              const diff = normalizeAngle(desired - fish.angle);
              turnRate += Math.max(-0.038, Math.min(0.038, diff * 0.045));
            }
          }

          // Soft calm ripple from project koi that have an open attention item
          if (
            fish.hasAttention &&
            !isFeedWinner &&
            nowMs - fish.lastAttentionRippleMs > 5200 &&
            ripplesRef.current.length < 14
          ) {
            fish.lastAttentionRippleMs = nowMs;
            ripplesRef.current.push({
              x: fish.x,
              y: fish.y,
              radius: 5,
              maxRadius: 56,
              alpha: 0.28,
              lineWidth: 1.1,
              tint: '245, 252, 248',
              rings: 1,
            });
          }

          // Soft boundary cushion
          const margin = 75;
          if (
            fish.x < margin ||
            fish.x > width - margin ||
            fish.y < margin ||
            fish.y > height - margin
          ) {
            const toCenter = Math.atan2(height * 0.5 - fish.y, width * 0.5 - fish.x);
            const diff = normalizeAngle(toCenter - fish.angle);
            turnRate += Math.max(-0.045, Math.min(0.045, diff * 0.06));
          }

          fish.angle = normalizeAngle(fish.angle + turnRate * (dt * 60));
          const stepDist = fish.speed * (dt * 60);
          fish.x += Math.cos(fish.angle) * stepDist;
          fish.y += Math.sin(fish.angle) * stepDist;

          // Update 12-segment curving spine
          const segLen = fish.length / (fish.spine.length - 1);
          fish.spine[0].x = fish.x;
          fish.spine[0].y = fish.y;
          for (let s = 1; s < fish.spine.length; s++) {
            const prev = fish.spine[s - 1];
            const curr = fish.spine[s];
            const dx = curr.x - prev.x;
            const dy = curr.y - prev.y;
            const a = Math.atan2(dy, dx);
            const sway =
              Math.sin(timeSec * (isEating ? 7.4 : 5.2) - s * 0.58 + fish.phaseOffset) *
              (s / fish.spine.length) *
              0.085;
            const finalA = a + sway * 0.18;
            curr.x = prev.x + Math.cos(finalA) * segLen;
            curr.y = prev.y + Math.sin(finalA) * segLen;
          }
        }
      }

      for (const fish of koiSchool) drawKoiFish(ctx, fish, timeSec, true);
      for (const fish of koiSchool) drawKoiFish(ctx, fish, timeSec, false);

      // 4. Floating golden fish feed pellets (drawn above koi so koi swim underneath and snap them up!)
      if (pelletsRef.current.length > 0) {
        drawFeedPellets(ctx, pelletsRef.current, timeSec);
      }

      // 5. Translucent surface bubbles
      for (const b of SURFACE_BUBBLES) {
        const bx = ((b.nx + Math.sin(timeSec * 0.14 + b.phase) * 0.015) * width + width) % width;
        const by = ((b.ny + Math.cos(timeSec * 0.12 + b.phase) * 0.015) * height + height) % height;
        ctx.save();
        ctx.beginPath();
        ctx.arc(bx, by, b.r, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(240, 250, 246, 0.18)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
        ctx.lineWidth = 0.9;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(bx - b.r * 0.3, by - b.r * 0.32, b.r * 0.25, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
        ctx.fill();
        ctx.restore();
      }

      // 6. Concentric water ripples
      const nextRipples: WaterRipple[] = [];
      for (const r of ripplesRef.current) {
        r.radius += (1.55 + (1 - r.radius / r.maxRadius) * 1.4) * (dt * 60);
        const progress = r.radius / r.maxRadius;
        if (progress < 1) {
          const fade = Math.pow(1 - progress, 1.5) * r.alpha;
          for (let ring = 0; ring < r.rings; ring++) {
            const rr = r.radius - ring * 18;
            if (rr <= 2) continue;
            ctx.beginPath();
            ctx.arc(r.x, r.y, rr, 0, Math.PI * 2);
            ctx.strokeStyle = `rgba(${r.tint}, ${(fade * (1 - ring * 0.28)).toFixed(3)})`;
            ctx.lineWidth = Math.max(0.6, r.lineWidth * (1 - progress * 0.5));
            ctx.stroke();
          }
          nextRipples.push(r);
        }
      }
      ripplesRef.current = nextRipples;

      // 7. Framing lily pads & blossoms
      for (const pad of LILY_PADS) {
        drawLilyPad(ctx, pad, width, height, timeSec);
      }

      if (!prefersReducedMotion && !stillWaterRef.current && !document.hidden) {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    renderFrame(performance.now());

    const handleVisibilityChange = () => {
      if (!document.hidden && !stillWaterRef.current && !prefersReducedMotion) {
        lastMs = performance.now();
        window.cancelAnimationFrame(rafId);
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [stillWater]);

  return (
    <div
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden select-none"
      aria-hidden="true"
    >
      <canvas ref={canvasRef} className="block h-full w-full" />

      {/* Subtle project koi whisper pill when hovering a project koi in open water / Pond Graph */}
      {hoveredKoi && !stillWater && (
        <div
          style={{
            left: `${Math.max(80, Math.min((window.innerWidth || 1280) - 140, hoveredKoi.x))}px`,
            top: `${Math.max(36, hoveredKoi.y - 34)}px`,
          }}
          className="fixed z-20 -translate-x-1/2 rounded-full bg-[#12342D]/82 px-3 py-1 text-[11px] font-medium text-white backdrop-blur-md shadow-sm whitespace-nowrap"
        >
          {hoveredKoi.title}
          {hoveredKoi.connectedCount > 0 && (
            <span className="ml-1.5 text-emerald-200/90 tabular-nums">
              · {hoveredKoi.connectedCount}
            </span>
          )}
        </div>
      )}

      {/* Subtle atmospheric veil */}
      <div
        className={`absolute inset-0 transition-opacity duration-700 ${
          stillWater
            ? 'bg-[#F3F6F4]/94 opacity-100'
            : immersiveGraph
              ? 'bg-[#214B43]/8 opacity-100'
              : 'bg-[#EEF4F1]/14 opacity-100'
        }`}
      />
    </div>
  );
};
