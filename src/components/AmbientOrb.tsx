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
 * Refined Apple liquid-glass water-drop orb synchronized with the PondPhaseEngine.
 * Subtle celadon-pearl refraction with specular meniscus highlight.
 */
export const AmbientOrb: React.FC<AmbientOrbProps> = ({
  phase,
  size = 'md',
  ollamaActive = false,
  onClick,
  title,
}) => {
  const isBusy = phase === 'thinking' || phase === 'filing';
  const isDrop = phase === 'drop_ready';
  const isDone = phase === 'done';

  const orbBody = (
    <span
      className={`relative inline-flex items-center justify-center rounded-full shrink-0 select-none ${SIZE_CLASSES[size]}`}
      aria-hidden={!onClick}
    >
      {/* Expanding outer ripple halo on active phases */}
      {(isDrop || isBusy || isDone) && (
        <span
          className={`pointer-events-none absolute -inset-1.5 rounded-full transition-all duration-500 ${
            isDone
              ? 'ambient-orb-confirm-ring border border-emerald-500/70'
              : isDrop
                ? 'ambient-orb-drop-ring border border-teal-500/60 bg-teal-400/15'
                : 'ambient-orb-think-ring border border-teal-600/45 bg-teal-300/15'
          }`}
        />
      )}

      {/* Liquid-glass dewdrop sphere */}
      <span
        className={`relative block h-full w-full overflow-hidden rounded-full transition-transform duration-500 ${
          isBusy
            ? 'ambient-orb-thinking'
            : isDrop
              ? 'scale-110'
              : isDone
                ? 'scale-105'
                : 'ambient-orb-breathe'
        }`}
        style={{
          background: isDone
            ? 'radial-gradient(circle at 30% 26%, #F6FFF9 0%, #A9E6CC 34%, #2B8A72 72%, #174F43 100%)'
            : ollamaActive
              ? 'radial-gradient(circle at 30% 26%, #FFFFFF 0%, #D4EFE7 30%, #6EB5A5 64%, #2B6D62 100%)'
              : 'radial-gradient(circle at 30% 26%, #FFFFFF 0%, #E4ECE9 34%, #95B4AC 68%, #476861 100%)',
          boxShadow: isBusy
            ? '0 0 18px 2px rgba(45, 138, 114, 0.42), inset 0 -4px 8px rgba(17, 54, 47, 0.34), inset 0 1px 2px rgba(255,255,255,0.85)'
            : isDrop
              ? '0 0 22px 4px rgba(45, 138, 114, 0.52), inset 0 -4px 8px rgba(17, 54, 47, 0.30)'
              : '0 2px 10px rgba(23, 74, 65, 0.24), inset 0 -4px 8px rgba(17, 54, 47, 0.28), inset 0 1px 2px rgba(255,255,255,0.9)',
        }}
      >
        {/* Subtle internal liquid-caustic shimmer when thinking */}
        <span
          className={`pointer-events-none absolute inset-0 rounded-full transition-opacity duration-500 ${
            isBusy ? 'opacity-85 ambient-orb-shimmer' : 'opacity-30'
          }`}
          style={{
            background:
              'conic-gradient(from 40deg, rgba(255,255,255,0.0), rgba(214,250,238,0.65), rgba(145,219,205,0.2), rgba(255,235,210,0.45), rgba(255,255,255,0.0))',
          }}
        />

        {/* Top-left water meniscus specular highlight */}
        <span
          className="pointer-events-none absolute left-[18%] top-[14%] h-[28%] w-[40%] -rotate-[22deg] rounded-full bg-white/85 blur-[0.6px]"
        />
        {/* Tiny lower bounce refraction */}
        <span
          className="pointer-events-none absolute bottom-[14%] right-[20%] h-[14%] w-[26%] rounded-full bg-emerald-100/55 blur-[1px]"
        />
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
      className="group inline-flex items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F6E5C] cursor-pointer"
    >
      {orbBody}
    </button>
  );
};
