import fragmentSource from './water.frag.glsl?raw';
import vertexSource from './water.vert.glsl?raw';
import type { PondBed } from './bedLayer';

/** Ripple events the water surface can carry at once. */
export const MAX_RIPPLES = 8;
/** Surface wave speed in CSS px per second, shared by the shader and the 2D fallback. */
export const RIPPLE_SPEED = 118;
export const RIPPLE_LIFETIME = 3.6;

export interface RippleEvent {
  x: number;
  y: number;
  /** Seconds on the engine clock. */
  bornSec: number;
  strength: number;
}

export interface WaterState {
  timeSec: number;
  /** 0 = calm, 1 = the AI is working. Brightens caustics and shafts. */
  mood: number;
  /** Strength of the phase light wash from the sun side. */
  bloom: number;
  /** Colour of that wash. */
  bloomTint: readonly [number, number, number];
  ripples: readonly RippleEvent[];
}

export interface WaterRenderer {
  readonly backend: 'webgl2' | 'canvas2d';
  resize(bed: PondBed): void;
  /**
   * Creature layer to composite under the surface. The WebGL2 backend samples it with the same
   * refraction as the bed and lays caustics over it; the Canvas2D backend ignores it because the
   * caller stacks that canvas above the water instead.
   */
  setOverlay(source: HTMLCanvasElement | null): void;
  /**
   * Layer of floating and emergent plants to composite on top of the finished water, untouched by
   * refraction, glints or the vignette. The Canvas2D backend ignores it because the caller stacks
   * that canvas above the water instead.
   */
  setCanopy(source: HTMLCanvasElement | null): void;
  render(state: WaterState): void;
  dispose(): void;
}

export interface WaterHandle {
  canvas: HTMLCanvasElement;
  renderer: WaterRenderer;
}

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    console.warn('[pond] water shader failed to compile:', gl.getShaderInfoLog(shader));
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function link(gl: WebGL2RenderingContext, vs: WebGLShader, fs: WebGLShader): WebGLProgram | null {
  const program = gl.createProgram();
  if (!program) return null;
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn('[pond] water program failed to link:', gl.getProgramInfoLog(program));
    gl.deleteProgram(program);
    return null;
  }
  return program;
}

function createTexture(gl: WebGL2RenderingContext): WebGLTexture | null {
  const texture = gl.createTexture();
  if (!texture) return null;
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return texture;
}

/** Hand-written WebGL2 water: refraction, caustics, sun shafts, glints. No dependencies. */
export function createWebGLWater(): WaterHandle | null {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', {
    antialias: false,
    alpha: false,
    depth: false,
    stencil: false,
    powerPreference: 'high-performance',
  });
  if (!gl) return null;

  const vs = compile(gl, gl.VERTEX_SHADER, vertexSource);
  const fs = compile(gl, gl.FRAGMENT_SHADER, fragmentSource);
  if (!vs || !fs) return null;
  const program = link(gl, vs, fs);
  if (!program) return null;

  const vao = gl.createVertexArray();
  const quad = gl.createBuffer();
  const bedTexture = createTexture(gl);
  const depthTexture = createTexture(gl);
  const creatureTexture = createTexture(gl);
  const canopyTexture = createTexture(gl);
  if (!vao || !quad || !bedTexture || !depthTexture || !creatureTexture || !canopyTexture) return null;

  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const posLoc = gl.getAttribLocation(program, 'aPos');
  gl.enableVertexAttribArray(posLoc);
  gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

  const uBed = gl.getUniformLocation(program, 'uBed');
  const uDepth = gl.getUniformLocation(program, 'uDepth');
  const uSize = gl.getUniformLocation(program, 'uSize');
  const uTime = gl.getUniformLocation(program, 'uTime');
  const uMood = gl.getUniformLocation(program, 'uMood');
  const uRipples = gl.getUniformLocation(program, 'uRipples');
  const uRippleCount = gl.getUniformLocation(program, 'uRippleCount');
  const uBloom = gl.getUniformLocation(program, 'uBloom');
  const uBloomTint = gl.getUniformLocation(program, 'uBloomTint');
  const uCreature = gl.getUniformLocation(program, 'uCreature');
  const uHasCreature = gl.getUniformLocation(program, 'uHasCreature');
  const uCanopy = gl.getUniformLocation(program, 'uCanopy');
  const uHasCanopy = gl.getUniformLocation(program, 'uHasCanopy');

  let width = 1;
  let height = 1;
  let overlay: HTMLCanvasElement | null = null;
  let overlayWidth = 0;
  let overlayHeight = 0;
  let canopy: HTMLCanvasElement | null = null;
  let canopyWidth = 0;
  let canopyHeight = 0;
  const rippleData = new Float32Array(MAX_RIPPLES * 4);

  const renderer: WaterRenderer = {
    backend: 'webgl2',
    resize(bed) {
      width = bed.width;
      height = bed.height;
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.bindTexture(gl.TEXTURE_2D, bedTexture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bed.color);
      gl.bindTexture(gl.TEXTURE_2D, depthTexture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bed.depth);
    },
    setOverlay(source) {
      overlay = source;
    },
    setCanopy(source) {
      canopy = source;
    },
    render(state) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(program);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, bedTexture);
      gl.uniform1i(uBed, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, depthTexture);
      gl.uniform1i(uDepth, 1);

      // Creature layer: re-uploaded every frame, so the water refracts this frame's fish.
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, creatureTexture);
      gl.uniform1i(uCreature, 2);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      if (overlay) {
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        if (overlay.width !== overlayWidth || overlay.height !== overlayHeight) {
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, overlay);
          overlayWidth = overlay.width;
          overlayHeight = overlay.height;
        } else {
          gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, overlay);
        }
        gl.uniform1f(uHasCreature, 1);
      } else {
        gl.uniform1f(uHasCreature, 0);
      }

      // Canopy layer: kept premultiplied so its filtered edges do not fringe.
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, canopyTexture);
      gl.uniform1i(uCanopy, 3);
      if (canopy) {
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        if (canopy.width !== canopyWidth || canopy.height !== canopyHeight) {
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canopy);
          canopyWidth = canopy.width;
          canopyHeight = canopy.height;
        } else {
          gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, canopy);
        }
        gl.uniform1f(uHasCanopy, 1);
      } else {
        gl.uniform1f(uHasCanopy, 0);
      }

      gl.uniform2f(uSize, width, height);
      gl.uniform1f(uTime, state.timeSec);
      gl.uniform1f(uMood, state.mood);

      for (let i = 0; i < MAX_RIPPLES; i++) {
        const r = state.ripples[i];
        const o = i * 4;
        rippleData[o] = r ? r.x : 0;
        rippleData[o + 1] = r ? r.y : 0;
        rippleData[o + 2] = r ? r.bornSec : -1000;
        rippleData[o + 3] = r ? r.strength : 0;
      }
      gl.uniform4fv(uRipples, rippleData);
      gl.uniform1i(uRippleCount, Math.min(state.ripples.length, MAX_RIPPLES));
      gl.uniform1f(uBloom, state.bloom);
      gl.uniform3f(uBloomTint, state.bloomTint[0], state.bloomTint[1], state.bloomTint[2]);

      gl.bindVertexArray(vao);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
    dispose() {
      overlay = null;
      canopy = null;
      gl.deleteTexture(bedTexture);
      gl.deleteTexture(depthTexture);
      gl.deleteTexture(creatureTexture);
      gl.deleteTexture(canopyTexture);
      gl.deleteBuffer(quad);
      gl.deleteVertexArray(vao);
      gl.deleteProgram(program);
      const lose = gl.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();
    },
  };

  return { canvas, renderer };
}

/** Canvas2D safety net for machines without WebGL2. Same inputs, simpler look. */
export function createCanvasWater(): WaterHandle {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  let bed: PondBed | null = null;

  const renderer: WaterRenderer = {
    backend: 'canvas2d',
    resize(next) {
      bed = next;
    },
    setOverlay() {},
    setCanopy() {},
    render(state) {
      if (!ctx || !bed) return;
      const w = bed.width;
      const h = bed.height;
      const t = state.timeSec;

      // Draw in CSS pixels scaled to the backing store, and repaint the whole canvas each frame:
      // without this the bed lands in one corner and the light strokes pile up outside it.
      ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(bed.color, 0, 0, w, h);

      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.strokeStyle = 'rgba(240, 250, 236, ' + (0.09 + state.mood * 0.05).toFixed(3) + ')';
      ctx.lineWidth = 1.6;
      for (let i = -1; i < 7; i++) {
        const bx = (i * w) / 5 + ((t * 12) % 220) - 110;
        ctx.beginPath();
        for (let y = 0; y <= h; y += 64) {
          const x =
            bx +
            Math.sin(y * 0.009 + t * 0.6 + i * 1.4) * 36 +
            Math.cos(y * 0.014 - t * 0.4 + i) * 18;
          if (y === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.restore();

      for (const r of state.ripples) {
        const age = t - r.bornSec;
        if (age <= 0 || age > RIPPLE_LIFETIME) continue;
        const front = age * RIPPLE_SPEED;
        const energy = Math.exp(-age * 0.8);
        for (let ring = 0; ring < 3; ring++) {
          const rr = front - ring * 15;
          if (rr <= 2) continue;
          const alpha = 0.5 * energy * Math.exp(-ring * 0.55) * r.strength;
          if (alpha < 0.01) continue;
          ctx.beginPath();
          ctx.arc(r.x, r.y, rr, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(245, 252, 248, ' + alpha.toFixed(3) + ')';
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
      }

      if (state.bloom > 0.001) {
        const wash = ctx.createRadialGradient(w * 0.3, h * 0.08, 0, w * 0.3, h * 0.08, Math.max(w, h) * 0.95);
        const rgb =
          Math.round(state.bloomTint[0] * 255) +
          ', ' +
          Math.round(state.bloomTint[1] * 255) +
          ', ' +
          Math.round(state.bloomTint[2] * 255);
        wash.addColorStop(0, 'rgba(' + rgb + ', ' + (state.bloom * 0.5).toFixed(3) + ')');
        wash.addColorStop(1, 'rgba(' + rgb + ', 0)');
        ctx.fillStyle = wash;
        ctx.fillRect(0, 0, w, h);
      }

      const vignette = ctx.createRadialGradient(
        w / 2,
        h / 2,
        Math.min(w, h) * 0.35,
        w / 2,
        h / 2,
        Math.max(w, h) * 0.75
      );
      vignette.addColorStop(0, 'rgba(10, 40, 35, 0)');
      vignette.addColorStop(1, 'rgba(10, 40, 35, 0.22)');
      ctx.fillStyle = vignette;
      ctx.fillRect(0, 0, w, h);
    },
    dispose() {},
  };

  return { canvas, renderer };
}
