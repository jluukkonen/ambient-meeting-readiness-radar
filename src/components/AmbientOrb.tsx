import React from 'react';
import type { PondPhase } from '../lib/pondPhaseEngine';

interface AmbientOrbProps {
  phase: PondPhase;
  size?: 'sm' | 'md' | 'lg';
  ollamaActive?: boolean;
  onClick?: () => void;
  title?: string;
}

const SIZE_CLASSES: Record<'sm' | 'md' | 'lg', string> = {
  sm: 'h-7 w-7',
  md: 'h-9 w-9',
  lg: 'h-14 w-14',
};

/**
 * A droplet lifted out of the pond.
 *
 * The body is deep water lit from the same upper-left sun as the pond: a dark teal volume, a
 * refracted crescent of light on the far side, caustic filaments drifting through it and a crisp
 * meniscus glint. Phase light and the three motes inside follow the same choreography as the
 * pond's mote layer, so the orb reads as a piece of the same water.
 *
 * Everything is CSS on compositor-friendly properties; the styling lives in index.css under
 * `.ambient-orb`.
 */
export const AmbientOrb: React.FC<AmbientOrbProps> = ({
  phase,
  size = 'md',
  ollamaActive = false,
  onClick,
  title,
}) => {
  const orbBody = (
    <span
      className={`ambient-orb ambient-orb--${size} ambient-orb--${phase}${
        ollamaActive ? ' ambient-orb--live' : ''
      } relative inline-flex items-center justify-center rounded-full shrink-0 select-none ${SIZE_CLASSES[size]}`}
      aria-hidden={!onClick}
    >
      {/* Ripple rings leaving the droplet on active phases */}
      <span className="ambient-orb__rings" aria-hidden="true">
        <span className="ambient-orb__ring ambient-orb__ring--a" />
        <span className="ambient-orb__ring ambient-orb__ring--b" />
      </span>

      <span className="ambient-orb__body">
        {/* Caustic network: two sheets of light drifting against each other */}
        <svg
          className="ambient-orb__caustics ambient-orb__caustics--a"
          viewBox="-20 -20 140 140"
          aria-hidden="true"
        >
          <path d="M-26 26 C 2 4, 34 46, 62 22 S 108 6, 134 32" />
          <path d="M-22 70 C 12 50, 44 88, 76 62 S 116 52, 136 74" />
          <path d="M20 -24 C 38 6, 10 40, 34 70 S 62 110, 44 132" />
        </svg>
        <svg
          className="ambient-orb__caustics ambient-orb__caustics--b"
          viewBox="-20 -20 140 140"
          aria-hidden="true"
        >
          <path d="M-24 48 C 8 30, 40 66, 70 42 S 112 30, 134 52" />
          <path d="M74 -22 C 92 10, 62 46, 86 76 S 104 112, 90 134" />
        </svg>

        {/* Phase light: the same wash the pond breathes with */}
        <span className="ambient-orb__lumen" />

        {/* Orbit tracks for the thinking phase */}
        <svg className="ambient-orb__tracks" viewBox="0 0 100 100" aria-hidden="true">
          <circle className="ambient-orb__track ambient-orb__track--outer" cx="50" cy="50" r="27" />
          <circle className="ambient-orb__track ambient-orb__track--inner" cx="50" cy="50" r="15.5" />
        </svg>

        {/* Motes: wander, lift, orbit, stream or bloom with the phase */}
        <span className="ambient-orb__orbit ambient-orb__orbit--outer">
          <span className="ambient-orb__mote ambient-orb__mote--1" />
          <span className="ambient-orb__mote ambient-orb__mote--2" />
        </span>
        <span className="ambient-orb__orbit ambient-orb__orbit--inner">
          <span className="ambient-orb__mote ambient-orb__mote--3" />
        </span>

        <span className="ambient-orb__flow" />
        <span className="ambient-orb__flare" />
        <span className="ambient-orb__bounce" />
        <span className="ambient-orb__meniscus" />
        <span className="ambient-orb__glint" />
      </span>
    </span>
  );

  if (!onClick) return orbBody;

  return (
    <button
      type="button"
      onClick={onClick}
      title={title ?? 'Open Ambient AI'}
      aria-label={title ?? 'Open Ambient AI'}
      className="ambient-orb-button group inline-flex items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F6E5C] cursor-pointer"
    >
      {orbBody}
    </button>
  );
};
