/**
 * Coordinated Phase Engine & optional procedural Web Audio water sound for
 * Ambient's living koi pond workspace.
 *
 * State transitions flow cleanly:
 *   idle -> drop_ready -> thinking -> filing -> done -> idle
 */

export type PondPhase = 'idle' | 'drop_ready' | 'thinking' | 'filing' | 'done';

export interface PondRippleEvent {
  id: number;
  /** Normalized viewport X coordinate (0..1) */
  x: number;
  /** Normalized viewport Y coordinate (0..1) */
  y: number;
  strength: 'soft' | 'drop' | 'confirm';
  attractKoi?: boolean;
}

export interface PondProjectKoi {
  id: string;
  title: string;
  colorIndex: number;
  /** Total connected files, notes, tasks, people, and meetings in Relate */
  connectedCount: number;
  /** True if this project currently has an open attention item */
  hasAttention?: boolean;
}

export interface PondFeedState {
  id: number;
  /** Normalized viewport X (0..1) where the file landed */
  x: number;
  /** Normalized viewport Y (0..1) where the file landed */
  y: number;
  status: 'floating' | 'claimed' | 'eating';
  /** The Relate projectId whose koi should swim over and eat the feed */
  targetProjectId?: string;
  pelletCount: number;
}

export interface KoiPalettePreset {
  name: string;
  dotColor: string;
  baseColor: string;
  finColor: string;
  marks: Array<{ t: number; radius: number; offsetSide: number; color: string }>;
}

/**
 * Signature koi colorways shared between sidebar project dots and living pond koi
 * so each project is visually unmistakable at a glance.
 */
export const KOI_PALETTES: KoiPalettePreset[] = [
  {
    name: 'Kohaku',
    dotColor: '#DC4B2B',
    baseColor: '#FBF7F0',
    finColor: 'rgba(255, 249, 240, 0.7)',
    marks: [
      { t: 0.18, radius: 7.2, offsetSide: 0.08, color: '#E2512D' },
      { t: 0.44, radius: 8.6, offsetSide: -0.1, color: '#DC4726' },
      { t: 0.68, radius: 5.5, offsetSide: 0.12, color: '#E45C36' },
    ],
  },
  {
    name: 'Yamabuki',
    dotColor: '#DFA02B',
    baseColor: '#F4C65F',
    finColor: 'rgba(252, 232, 168, 0.7)',
    marks: [
      { t: 0.22, radius: 6.8, offsetSide: 0, color: '#E69F2A' },
      { t: 0.52, radius: 7.4, offsetSide: 0.05, color: '#F9DB8A' },
    ],
  },
  {
    name: 'Tangerine',
    dotColor: '#E0723B',
    baseColor: '#ED7840',
    finColor: 'rgba(255, 218, 192, 0.68)',
    marks: [
      { t: 0.26, radius: 6.2, offsetSide: -0.05, color: '#FCF6EE' },
      { t: 0.6, radius: 5.2, offsetSide: 0.1, color: '#DF552B' },
    ],
  },
  {
    name: 'Sanke',
    dotColor: '#6D548E',
    baseColor: '#FAF5EC',
    finColor: 'rgba(255, 248, 238, 0.68)',
    marks: [
      { t: 0.2, radius: 6.8, offsetSide: 0.06, color: '#DF4C2A' },
      { t: 0.48, radius: 7.0, offsetSide: -0.1, color: '#E05532' },
      { t: 0.34, radius: 3.4, offsetSide: -0.25, color: '#2A3331' },
      { t: 0.62, radius: 3.1, offsetSide: 0.22, color: '#2A3331' },
    ],
  },
  {
    name: 'Asagi',
    dotColor: '#3B749A',
    baseColor: '#E5EFF2',
    finColor: 'rgba(232, 244, 248, 0.68)',
    marks: [
      { t: 0.25, radius: 6.6, offsetSide: 0, color: '#6596B0' },
      { t: 0.52, radius: 7.0, offsetSide: 0.05, color: '#4F809B' },
      { t: 0.74, radius: 4.5, offsetSide: -0.1, color: '#E06E4B' },
    ],
  },
  {
    name: 'Jade Pearl',
    dotColor: '#1F6E5C',
    baseColor: '#F3F8F6',
    finColor: 'rgba(235, 250, 245, 0.68)',
    marks: [
      { t: 0.26, radius: 6.5, offsetSide: 0.05, color: '#63A896' },
      { t: 0.56, radius: 6.2, offsetSide: -0.06, color: '#3E8B78' },
    ],
  },
];

class PondAudioController {
  private ctx: AudioContext | null = null;
  private ambienceGain: GainNode | null = null;
  private ambienceSource: AudioBufferSourceNode | null = null;
  private enabled = false;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public setEnabled(next: boolean): void {
    this.enabled = next;
    if (next) {
      this.startAmbience();
      this.playDroplet('soft');
    } else {
      this.stopAmbience();
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  private startAmbience(): void {
    const ctx = this.ensureContext();
    if (!ctx || this.ambienceSource) return;

    // Gentle filtered pink-ish noise loop resembling distant soft water surface
    const durationSec = 4;
    const sampleRate = ctx.sampleRate;
    const buffer = ctx.createBuffer(1, sampleRate * durationSec, sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < data.length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      // Seamless crossfade near edges
      const edgeFade = Math.min(1, i / (sampleRate * 0.25), (data.length - i) / (sampleRate * 0.25));
      data[i] = (b0 + b1 + b2) * 0.14 * edgeFade;
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 520;
    filter.Q.value = 0.7;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.035, ctx.currentTime + 0.9);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start();

    this.ambienceSource = src;
    this.ambienceGain = gain;
  }

  private stopAmbience(): void {
    if (this.ambienceGain && this.ctx) {
      try {
        const now = this.ctx.currentTime;
        this.ambienceGain.gain.cancelScheduledValues(now);
        this.ambienceGain.gain.setValueAtTime(
          Math.max(0.0001, this.ambienceGain.gain.value),
          now
        );
        this.ambienceGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);
      } catch {
        // Ignore ramp errors on closing context
      }
    }
    const src = this.ambienceSource;
    this.ambienceSource = null;
    this.ambienceGain = null;
    if (src) {
      window.setTimeout(() => {
        try {
          src.stop();
          src.disconnect();
        } catch {
          // Ignore already stopped source
        }
      }, 380);
    }
  }

  /** Plays a soft procedural water-droplet chime when sound is enabled. */
  public playDroplet(kind: 'soft' | 'drop' | 'confirm'): void {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;

    const triggerTone = (
      startOffset: number,
      startFreq: number,
      endFreq: number,
      peakGain: number,
      dur: number
    ) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(startFreq, now + startOffset);
      osc.frequency.exponentialRampToValueAtTime(endFreq, now + startOffset + dur);

      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(peakGain, now + startOffset + 0.014);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + dur);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + dur + 0.02);
    };

    if (kind === 'soft') {
      triggerTone(0, 440, 760, 0.035, 0.14);
    } else if (kind === 'drop') {
      triggerTone(0, 320, 620, 0.055, 0.17);
      triggerTone(0.06, 540, 880, 0.028, 0.16);
    } else {
      // Gentle rising two-note pearl chime on successful vault filing
      triggerTone(0, 523.25, 659.25, 0.045, 0.22);
      triggerTone(0.09, 659.25, 880, 0.04, 0.28);
    }
  }
}

export const pondAudio = new PondAudioController();
