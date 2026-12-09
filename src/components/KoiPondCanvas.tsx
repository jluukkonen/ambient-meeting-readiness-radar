import React, { useEffect, useRef, useState } from 'react';
import type {
  PondFeedState,
  PondPhase,
  PondProjectKoi,
  PondRippleEvent,
} from '../lib/pondPhaseEngine';
import type { KoiHit } from './pond/koiLayer';
import { createPondEngine, type PondEngine } from './pond/pondEngine';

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

/** How alive the water should feel for each phase: 0 calm, 1 working. */
function moodForPhase(phase: PondPhase): number {
  switch (phase) {
    case 'thinking':
    case 'filing':
      return 1;
    case 'drop_ready':
      return 0.55;
    case 'done':
      return 0.3;
    default:
      return 0;
  }
}

function strengthForRipple(strength: PondRippleEvent['strength']): number {
  switch (strength) {
    case 'drop':
      return 1;
    case 'confirm':
      return 0.85;
    default:
      return 0.6;
  }
}

/**
 * Living pond backdrop.
 *
 * This component only wires the app's pond state into the engine in ./pond: it mounts the canvases,
 * forwards phase, koi, feed, still water and ripple events, and layers the lens, veil and the koi
 * whisper pill on top. The water, bed, koi, shoal, plants and motes live in ./pond.
 */
export const KoiPondCanvas: React.FC<KoiPondCanvasProps> = ({
  phase,
  stillWater,
  latestRipple,
  projectKois,
  feedState,
  immersiveGraph = false,
  onSelectProjectKoi,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<PondEngine | null>(null);
  const onSelectRef = useRef(onSelectProjectKoi);
  onSelectRef.current = onSelectProjectKoi;

  const [hovered, setHovered] = useState<KoiHit | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const engine = createPondEngine(container, {
      onHoverKoi: (hit) => setHovered(hit),
      onSelectKoi: (projectId) => onSelectRef.current?.(projectId),
    });
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    engineRef.current?.setPhase(phase);
    engineRef.current?.setMood(moodForPhase(phase));
  }, [phase]);

  useEffect(() => {
    engineRef.current?.setStill(stillWater);
  }, [stillWater]);

  useEffect(() => {
    engineRef.current?.setKois(projectKois);
  }, [projectKois]);

  useEffect(() => {
    engineRef.current?.setFeed(feedState);
  }, [feedState]);

  useEffect(() => {
    if (!latestRipple) return;
    const w = window.innerWidth || 1280;
    const h = window.innerHeight || 800;
    engineRef.current?.spawnRipple(
      latestRipple.x * w,
      latestRipple.y * h,
      strengthForRipple(latestRipple.strength)
    );
  }, [latestRipple]);

  return (
    <div
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden select-none"
      aria-hidden="true"
    >
      <div ref={containerRef} className="absolute inset-0" />

      {/* Miniature lens: soft blur toward the top and bottom edges of the water */}
      <div className="pond-lens absolute inset-0" />

      {/* Atmospheric veil: opaque while the water is still, lighter in the graph view */}
      <div
        className={
          'absolute inset-0 transition-opacity duration-700 ' +
          (stillWater
            ? 'bg-[#F3F6F4]/94 opacity-100'
            : immersiveGraph
              ? 'bg-[#214B43]/8 opacity-100'
              : 'bg-[#EEF4F1]/14 opacity-100')
        }
      />

      {/* Whisper pill for the project koi under the pointer */}
      {hovered && !stillWater && (
        <div
          style={{
            left:
              Math.max(80, Math.min((window.innerWidth || 1280) - 140, hovered.x)) + 'px',
            top: Math.max(36, hovered.y - 34) + 'px',
          }}
          className="fixed z-20 -translate-x-1/2 rounded-full bg-[#12342D]/82 px-3 py-1 text-[11px] font-medium text-white backdrop-blur-md shadow-sm whitespace-nowrap"
        >
          {hovered.title}
          {hovered.connectedCount > 0 && (
            <span className="ml-1.5 text-emerald-200/90 tabular-nums">
              · {hovered.connectedCount}
            </span>
          )}
        </div>
      )}
    </div>
  );
};
