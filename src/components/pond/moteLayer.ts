import type { PondPhase } from '../../lib/pondPhaseEngine';
import type { PondBed } from './bedLayer';

/**
 * Phase-reactive motes: small points of light that drift above the pond and change their behaviour
 * with the phase, so the water itself shows what Ambient is doing.
 *
 *   idle        a few pale motes wander
 *   drop_ready  more of them wake and lift, as if the pond is holding its breath
 *   thinking    all of them circle the middle of the pond in slow rings, warm gold
 *   filing      they line up into one gentle stream
 *   done        a single outward bloom that settles back to calm
 *
 * They are drawn on the canopy canvas, above the plants and untouched by refraction.
 */
export interface MoteLayer {
  resize(bed: PondBed, pixelScale: number): void;
  setPhase(phase: PondPhase): void;
  update(dt: number, timeSec: number): void;
  draw(ctx: CanvasRenderingContext2D, timeSec: number): void;
}

interface Mote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Glow diameter in CSS pixels. */
  size: number;
  /** 0..1: decides whether this mote is awake in a calm phase. */
  rank: number;
  seeds: [number, number, number, number];
  /** Preferred orbit radius during thinking, as a fraction of half the shorter side. */
  band: number;
  /** 0..1 brightness. */
  energy: number;
}

interface PhaseLook {
  /** Fraction of the motes that are awake. */
  awake: number;
  /** Brightness of an awake mote. */
  energy: number;
  tint: [number, number, number];
}

const LOOKS: Record<PondPhase, PhaseLook> = {
  idle: { awake: 0.45, energy: 0.6, tint: [214, 240, 232] },
  drop_ready: { awake: 0.8, energy: 0.8, tint: [196, 246, 220] },
  thinking: { awake: 1, energy: 0.95, tint: [255, 224, 152] },
  filing: { awake: 0.85, energy: 0.75, tint: [186, 234, 228] },
  done: { awake: 1, energy: 1, tint: [255, 240, 200] },
};

const SPRITE_SIZE = 64;

/** Small deterministic PRNG so the motes start the same way on every load. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createMoteLayer(): MoteLayer {
  let width = 1;
  let height = 1;
  let phase: PondPhase = 'idle';
  let motes: Mote[] = [];
  let flare = 0;
  const tint: [number, number, number] = [...LOOKS.idle.tint];
  const spriteTint: [number, number, number] = [-1, -1, -1];
  const sprite = document.createElement('canvas');
  sprite.width = SPRITE_SIZE;
  sprite.height = SPRITE_SIZE;
  const spriteCtx = sprite.getContext('2d');

  const paintSprite = (): void => {
    if (!spriteCtx) return;
    const half = SPRITE_SIZE / 2;
    const g = spriteCtx.createRadialGradient(half, half, 0, half, half, half);
    const rgb = Math.round(tint[0]) + ', ' + Math.round(tint[1]) + ', ' + Math.round(tint[2]);
    g.addColorStop(0, 'rgba(255, 255, 255, 1)');
    g.addColorStop(0.2, 'rgba(' + rgb + ', 0.9)');
    g.addColorStop(0.5, 'rgba(' + rgb + ', 0.3)');
    g.addColorStop(1, 'rgba(' + rgb + ', 0)');
    spriteCtx.clearRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
    spriteCtx.fillStyle = g;
    spriteCtx.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
    spriteTint[0] = tint[0];
    spriteTint[1] = tint[1];
    spriteTint[2] = tint[2];
  };

  return {
    resize(bed) {
      width = bed.width;
      height = bed.height;
      const rand = mulberry32(4110);
      const count = Math.max(22, Math.min(60, Math.round((width * height) / 26000)));
      const scale = Math.max(0.72, Math.min(1.3, Math.min(width, height) / 900));
      motes = [];
      for (let i = 0; i < count; i++) {
        motes.push({
          x: rand() * width,
          y: rand() * height,
          vx: 0,
          vy: 0,
          size: (16 + rand() * 20) * scale,
          rank: rand(),
          seeds: [rand() * 6.28, rand() * 6.28, rand() * 6.28, rand() * 6.28],
          band: 0.18 + rand() * 0.3,
          energy: 0,
        });
      }
    },

    setPhase(next) {
      if (next === 'done' && phase !== 'done') {
        // One outward bloom from the middle of the pond.
        const cx = width / 2;
        const cy = height / 2;
        for (const m of motes) {
          const dx = m.x - cx;
          const dy = m.y - cy;
          const r = Math.hypot(dx, dy) || 1;
          const push = 70 + m.rank * 90;
          m.vx += (dx / r) * push;
          m.vy += (dy / r) * push;
          m.energy = 1;
        }
        flare = 1;
      }
      phase = next;
    },

    update(dt, timeSec) {
      const look = LOOKS[phase];
      const cx = width / 2;
      const cy = height / 2;
      const reach = Math.min(width, height) * 0.5;
      const ease = Math.min(1, dt * 2.2);
      const fade = Math.min(1, dt * 1.8);

      for (const m of motes) {
        const [s1, s2, s3, s4] = m.seeds;
        let tx: number;
        let ty: number;

        if (phase === 'thinking') {
          // Slow rings: tangent drift plus a pull toward this mote's own radius.
          const dx = m.x - cx;
          const dy = m.y - cy;
          const r = Math.hypot(dx, dy) || 1;
          const nx = dx / r;
          const ny = dy / r;
          const speed = 20 + 16 * (r / reach);
          const radial = (m.band * reach - r) * 0.35;
          tx = -ny * speed + nx * radial;
          ty = nx * speed + ny * radial;
        } else if (phase === 'filing') {
          // One stream, with a slight weave.
          const weave = Math.sin(timeSec * 1.2 + s1) * 9;
          tx = 0.86 * 26 - 0.5 * weave;
          ty = 0.5 * 26 + 0.86 * weave;
        } else {
          const lift = phase === 'drop_ready' ? -5 : 0;
          tx = (Math.sin(timeSec * 0.21 + s1) + 0.6 * Math.sin(timeSec * 0.13 + s2)) * 7;
          ty = (Math.cos(timeSec * 0.17 + s3) + 0.6 * Math.sin(timeSec * 0.11 + s4)) * 7 + lift;
        }

        m.vx += (tx - m.vx) * ease;
        m.vy += (ty - m.vy) * ease;
        m.x += m.vx * dt;
        m.y += m.vy * dt;

        if (phase === 'filing') {
          // The stream leaves the pond on the far side and re-enters on the near side.
          if (m.x > width + 30) m.x = -30;
          if (m.y > height + 30) m.y = -30;
        } else {
          const margin = 40;
          if (m.x < margin) m.vx += 30 * dt;
          if (m.x > width - margin) m.vx -= 30 * dt;
          if (m.y < margin) m.vy += 30 * dt;
          if (m.y > height - margin) m.vy -= 30 * dt;
        }

        const want = m.rank < look.awake ? look.energy : 0;
        m.energy += (want - m.energy) * fade;
      }

      const tintEase = Math.min(1, dt * 2.5);
      tint[0] += (look.tint[0] - tint[0]) * tintEase;
      tint[1] += (look.tint[1] - tint[1]) * tintEase;
      tint[2] += (look.tint[2] - tint[2]) * tintEase;
      flare *= Math.exp(-dt * 1.1);
    },

    draw(ctx, timeSec) {
      if (
        Math.abs(spriteTint[0] - tint[0]) > 3 ||
        Math.abs(spriteTint[1] - tint[1]) > 3 ||
        Math.abs(spriteTint[2] - tint[2]) > 3
      ) {
        paintSprite();
      }

      for (const m of motes) {
        const twinkle = 0.78 + 0.22 * Math.sin(timeSec * 1.7 + m.seeds[2]);
        const alpha = Math.min(1, m.energy * twinkle + flare * 0.6);
        if (alpha < 0.02) continue;
        ctx.globalAlpha = alpha;
        ctx.drawImage(sprite, m.x - m.size / 2, m.y - m.size / 2, m.size, m.size);
      }
      ctx.globalAlpha = 1;
    },
  };
}
