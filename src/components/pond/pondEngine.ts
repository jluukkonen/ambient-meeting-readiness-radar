import type { PondFeedState, PondPhase, PondProjectKoi } from '../../lib/pondPhaseEngine';
import { buildPondBed, type PondBed } from './bedLayer';
import { createKoiLayer, type KoiHit, type KoiLayer } from './koiLayer';
import { createMoteLayer, type MoteLayer } from './moteLayer';
import { createPlantLayer, type PlantLayer } from './plantLayer';
import {
  createCanvasWater,
  createWebGLWater,
  MAX_RIPPLES,
  RIPPLE_LIFETIME,
  type RippleEvent,
  type WaterHandle,
} from './waterRenderer';

export interface PondEngineOptions {
  onHoverKoi?: (hit: KoiHit | null) => void;
  onSelectKoi?: (projectId: string) => void;
}

export interface PondEngine {
  readonly backend: 'webgl2' | 'canvas2d';
  /** 0 = calm, 1 = working. */
  setMood(value: number): void;
  setStill(value: boolean): void;
  setPhase(phase: PondPhase): void;
  setKois(projectKois: readonly PondProjectKoi[]): void;
  setFeed(feed: PondFeedState | null): void;
  spawnRipple(x: number, y: number, strength?: number): void;
  dispose(): void;
}

const MAX_PIXEL_RATIO = 2;
const MIN_PIXEL_RATIO = 1;
/** A window of frames averaging slower than this (about 53 fps) counts as missing 60. */
const SLOW_FRAME_MS = (1000 / 60) * 1.12;
const TUNE_FRAMES = 40;

/** Phase light: how strongly the sun-side wash glows in the water, and in what colour. */
const PHASE_BLOOM: Record<PondPhase, number> = {
  idle: 0,
  drop_ready: 0.16,
  thinking: 0.3,
  filing: 0.22,
  done: 0.14,
};
const PHASE_TINT: Record<PondPhase, [number, number, number]> = {
  idle: [0.92, 1, 0.95],
  drop_ready: [0.9, 1, 0.94],
  thinking: [1, 0.93, 0.72],
  filing: [0.9, 0.98, 0.95],
  done: [1, 0.94, 0.76],
};

const UI_SELECTOR = 'button, input, textarea, select, a, [data-no-ripple]';

/**
 * Owns the pond canvases, the frame loop and the pause rules: still water, prefers-reduced-motion
 * and a hidden tab all stop the animation after one frame.
 *
 * Three canvases are drawn with Canvas2D every frame: the creatures (koi, shoal, weed and the
 * shadows the plants throw), the canopy (lily pads, blossoms, reeds) and the water itself. With
 * WebGL2 the water shader samples the other two, so only the water canvas reaches the page.
 */
export function createPondEngine(container: HTMLElement, options: PondEngineOptions = {}): PondEngine {
  const handle: WaterHandle = createWebGLWater() ?? createCanvasWater();
  const waterCanvas = handle.canvas;
  const creatureCanvas = document.createElement('canvas');
  const creatureCtx = creatureCanvas.getContext('2d');
  // Floating and emergent plants live above the surface, so they always get their own canvas.
  const canopyCanvas = document.createElement('canvas');
  const canopyCtx = canopyCanvas.getContext('2d');

  // With WebGL2 the creatures are drawn into the water itself, so only the water canvas is shown.
  // The Canvas2D fallback stacks the creature and canopy canvases above it instead.
  const creaturesInWater = handle.renderer.backend === 'webgl2';
  for (const canvas of [
    waterCanvas,
    ...(creaturesInWater ? [] : [creatureCanvas, canopyCanvas]),
  ]) {
    canvas.className = 'block h-full w-full';
    canvas.style.position = 'absolute';
    canvas.style.inset = '0';
    container.appendChild(canvas);
  }
  // With WebGL2 both extra layers are sampled by the water shader, which keeps the page down to a
  // single full-screen canvas: a second stacked canvas halves the frame rate on integrated GPUs.
  if (creaturesInWater) {
    handle.renderer.setOverlay(creatureCanvas);
    handle.renderer.setCanopy(canopyCanvas);
  }

  const startedAt = performance.now();
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const ripples: RippleEvent[] = [];
  const lastPointer = { x: 0, y: 0, ts: 0 };

  // Adaptive resolution: the pond renders at the highest pixel ratio that still holds 60 fps.
  const maxPixelRatio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
  let pixelRatio = maxPixelRatio;
  let tuneWindowMs = 0;
  let tuneFrames = 0;
  let goodWindows = 0;
  let slowWindows = 0;
  let settleFrames = 60;
  let lastStep: 'up' | 'down' | null = null;
  let upLocked = false;

  let bed: PondBed = buildPondBed(1, 1, 1);
  let still = false;
  let phase: PondPhase = 'idle';
  let targetMood = 0;
  let mood = 0;
  let targetBloom = 0;
  let bloom = 0;
  let targetTint: [number, number, number] = [...PHASE_TINT.idle];
  const bloomTint: [number, number, number] = [...PHASE_TINT.idle];
  let raf = 0;
  let lastFrame = performance.now();

  const koiLayer: KoiLayer = createKoiLayer((x, y, strength) => spawnRipple(x, y, strength));
  const plantLayer: PlantLayer = createPlantLayer((x, y, strength) => spawnRipple(x, y, strength));
  const moteLayer: MoteLayer = createMoteLayer();

  const shouldAnimate = (): boolean => !still && !reducedMotion.matches && !document.hidden;

  /**
   * Steps the pixel ratio down when a window of frames runs slow, and cautiously back up when
   * there is headroom. A busy machine gets a slightly softer pond instead of a choppy one; an
   * up-step that does not hold is remembered so the pond stops probing.
   */
  const tuneResolution = (frameMs: number): void => {
    if (settleFrames > 0) {
      settleFrames -= 1;
      return;
    }
    // A long gap is a pause (tab switch, still water resuming), not a slow frame.
    if (frameMs > 100) return;
    tuneWindowMs += frameMs;
    tuneFrames += 1;
    if (tuneFrames < TUNE_FRAMES) return;
    const average = tuneWindowMs / tuneFrames;
    tuneWindowMs = 0;
    tuneFrames = 0;

    if (average > SLOW_FRAME_MS) {
      goodWindows = 0;
      slowWindows += 1;
      // One slow window can be a hiccup (startup, a file being indexed); two in a row is load.
      if (slowWindows < 2) return;
      if (lastStep === 'up') upLocked = true;
      if (pixelRatio > MIN_PIXEL_RATIO) {
        pixelRatio = Math.max(MIN_PIXEL_RATIO, pixelRatio - 0.25);
        lastStep = 'down';
        applySize();
      }
      return;
    }

    slowWindows = 0;
    goodWindows += 1;
    if (goodWindows >= 4) lastStep = null;
    if (!upLocked && goodWindows >= 6 && pixelRatio < maxPixelRatio) {
      pixelRatio = Math.min(maxPixelRatio, pixelRatio + 0.25);
      lastStep = 'up';
      goodWindows = 0;
      applySize();
    }
  };

  const draw = (now: number): void => {
    const timeSec = (now - startedAt) / 1000;
    const frameMs = now - lastFrame;
    const dt = Math.min(0.05, Math.max(0, frameMs / 1000));
    lastFrame = now;

    // Eased by elapsed time, so a slow machine sees the same transition as a fast one.
    const ease = 1 - Math.exp(-dt * 2.4);
    mood += (targetMood - mood) * ease;
    bloom += (targetBloom - bloom) * (1 - Math.exp(-dt * 1.4));
    for (let i = 0; i < 3; i++) bloomTint[i] += (targetTint[i] - bloomTint[i]) * ease;

    for (let i = ripples.length - 1; i >= 0; i--) {
      if (timeSec - ripples[i].bornSec > RIPPLE_LIFETIME) ripples.splice(i, 1);
    }

    const animated = shouldAnimate();
    if (animated) {
      tuneResolution(frameMs);
      koiLayer.update(dt, timeSec);
      plantLayer.update(dt, timeSec, ripples);
      moteLayer.update(dt, timeSec);
    }

    // Creatures first: the water shader samples this frame's creature layer. Depth order inside
    // it is weed, fish, then the shadows the floating plants throw on both.
    if (creatureCtx) {
      creatureCtx.setTransform(creatureCtx.canvas.width / bed.width, 0, 0, creatureCtx.canvas.height / bed.height, 0, 0);
      creatureCtx.clearRect(0, 0, bed.width, bed.height);
      plantLayer.drawSubmerged(creatureCtx, timeSec);
      koiLayer.draw(creatureCtx, timeSec);
      plantLayer.drawShadows(creatureCtx, timeSec);
    }

    if (canopyCtx) {
      canopyCtx.setTransform(canopyCtx.canvas.width / bed.width, 0, 0, canopyCtx.canvas.height / bed.height, 0, 0);
      canopyCtx.clearRect(0, 0, bed.width, bed.height);
      plantLayer.drawSurface(canopyCtx, timeSec);
      moteLayer.draw(canopyCtx, timeSec);
    }

    // While a drop is pending the light breathes a little.
    const breathe = phase === 'drop_ready' ? 0.05 * Math.sin(timeSec * 1.7) : 0;
    handle.renderer.render({
      timeSec,
      mood,
      bloom: Math.max(0, bloom + breathe),
      bloomTint,
      ripples: ripples.slice(-MAX_RIPPLES),
    });
  };

  const renderOnce = (): void => draw(performance.now());

  const frame = (now: number): void => {
    raf = 0;
    draw(now);
    if (shouldAnimate()) raf = window.requestAnimationFrame(frame);
  };

  const kick = (): void => {
    if (raf || !shouldAnimate()) return;
    lastFrame = performance.now();
    raf = window.requestAnimationFrame(frame);
  };

  const applySize = (): void => {
    const w = window.innerWidth || 1280;
    const h = window.innerHeight || 800;
    const pr = pixelRatio;
    // A resize rebuilds textures and sprites, so let the next frames settle before judging them.
    settleFrames = 30;
    tuneWindowMs = 0;
    tuneFrames = 0;
    for (const canvas of [waterCanvas, creatureCanvas, canopyCanvas]) {
      canvas.width = Math.floor(w * pr);
      canvas.height = Math.floor(h * pr);
      canvas.style.width = w + 'px';
      canvas.style.height = h + 'px';
    }
    bed = buildPondBed(w, h, pr);
    handle.renderer.resize(bed);
    koiLayer.resize(bed);
    plantLayer.resize(bed, creatureCanvas.width / bed.width);
    moteLayer.resize(bed, creatureCanvas.width / bed.width);
  };

  function spawnRipple(x: number, y: number, strength = 1): void {
    ripples.push({ x, y, bornSec: (performance.now() - startedAt) / 1000, strength });
    if (ripples.length > MAX_RIPPLES * 2) ripples.splice(0, ripples.length - MAX_RIPPLES * 2);
    if (!shouldAnimate()) renderOnce();
  }

  const overUi = (target: EventTarget | null): boolean => {
    const el = target as HTMLElement | null;
    return Boolean(el && typeof el.closest === 'function' && el.closest(UI_SELECTOR));
  };

  const onPointerMove = (e: PointerEvent): void => {
    if (still || reducedMotion.matches || overUi(e.target)) {
      options.onHoverKoi?.(null);
      return;
    }
    options.onHoverKoi?.(koiLayer.hitTest(e.clientX, e.clientY));

    const now = performance.now();
    const dist = Math.hypot(e.clientX - lastPointer.x, e.clientY - lastPointer.y);
    if (dist > 46 && now - lastPointer.ts > 85) {
      lastPointer.x = e.clientX;
      lastPointer.y = e.clientY;
      lastPointer.ts = now;
      spawnRipple(e.clientX, e.clientY, 0.55);
    }
  };

  const onPointerDown = (e: PointerEvent): void => {
    if (still || overUi(e.target)) return;
    const hit = koiLayer.hitTest(e.clientX, e.clientY);
    if (hit) {
      spawnRipple(hit.x, hit.y, 0.9);
      options.onSelectKoi?.(hit.projectId);
      return;
    }
    spawnRipple(e.clientX, e.clientY, 1);
  };

  const onPointerLeave = (): void => options.onHoverKoi?.(null);

  const onResize = (): void => {
    applySize();
    renderOnce();
    kick();
  };

  const onVisibility = (): void => {
    if (shouldAnimate()) kick();
    else renderOnce();
  };

  window.addEventListener('resize', onResize);
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('pointerdown', onPointerDown, { passive: true });
  document.addEventListener('mouseleave', onPointerLeave);
  document.addEventListener('visibilitychange', onVisibility);
  if (typeof reducedMotion.addEventListener === 'function') {
    reducedMotion.addEventListener('change', onVisibility);
  }

  applySize();
  renderOnce();
  kick();

  return {
    backend: handle.renderer.backend,
    setMood(value) {
      targetMood = Math.max(0, Math.min(1, value));
      if (!shouldAnimate()) renderOnce();
    },
    setStill(value) {
      still = value;
      if (still) {
        if (raf) window.cancelAnimationFrame(raf);
        raf = 0;
        renderOnce();
      } else {
        kick();
      }
    },
    setPhase(next) {
      if (next === 'done' && phase !== 'done') bloom = 0.55;
      phase = next;
      targetBloom = PHASE_BLOOM[next];
      targetTint = PHASE_TINT[next];
      koiLayer.setPhase(next);
      moteLayer.setPhase(next);
      if (!shouldAnimate()) renderOnce();
    },
    setKois(projectKois) {
      koiLayer.sync(projectKois);
      if (!shouldAnimate()) renderOnce();
    },
    setFeed(feed) {
      koiLayer.setFeed(feed);
      if (!shouldAnimate()) renderOnce();
    },
    spawnRipple,
    dispose() {
      if (raf) window.cancelAnimationFrame(raf);
      raf = 0;
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('mouseleave', onPointerLeave);
      document.removeEventListener('visibilitychange', onVisibility);
      if (typeof reducedMotion.removeEventListener === 'function') {
        reducedMotion.removeEventListener('change', onVisibility);
      }
      handle.renderer.setOverlay(null);
      handle.renderer.setCanopy(null);
      handle.renderer.dispose();
      waterCanvas.remove();
      creatureCanvas.remove();
      canopyCanvas.remove();
    },
  };
}
