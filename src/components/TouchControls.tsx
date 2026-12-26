import { ChevronLeft, ChevronRight, Flame } from 'lucide-react';
import { InputState } from '../game/types';

interface TouchControlsProps {
  onInput: (partial: Partial<InputState>) => void;
}

export function TouchControls({ onInput }: TouchControlsProps) {
  const bind = (key: keyof InputState) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      onInput({ [key]: true });
    },
    onPointerUp: (e: React.PointerEvent) => {
      e.preventDefault();
      onInput({ [key]: false });
    },
    onPointerCancel: () => onInput({ [key]: false }),
    onPointerLeave: () => onInput({ [key]: false }),
  });

  return (
    <div className="fixed inset-x-0 bottom-3 px-4 flex items-end justify-between pointer-events-none z-20">
      {/* Left: Steering */}
      <div className="flex items-center gap-3 pointer-events-auto">
        <button
          type="button"
          aria-label="Steer Left"
          {...bind('left')}
          className="hud-surface active:bg-orange-500/40 w-16 h-16 sm:w-[72px] sm:h-[72px] rounded-2xl flex items-center justify-center text-white active:scale-95 transition-transform"
        >
          <ChevronLeft className="w-8 h-8" />
        </button>
        <button
          type="button"
          aria-label="Steer Right"
          {...bind('right')}
          className="hud-surface active:bg-orange-500/40 w-16 h-16 sm:w-[72px] sm:h-[72px] rounded-2xl flex items-center justify-center text-white active:scale-95 transition-transform"
        >
          <ChevronRight className="w-8 h-8" />
        </button>
      </div>

      {/* Right: Nitro, Drift, Brake, Gas */}
      <div className="flex flex-col items-end gap-2.5 pointer-events-auto">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            aria-label="Nitro Boost"
            {...bind('nitro')}
            className="bg-sky-500/30 border border-sky-400/50 active:bg-sky-400/60 w-14 h-12 rounded-xl flex items-center justify-center gap-1 text-xs font-display font-bold text-sky-100 active:scale-95 transition-transform"
          >
            <Flame className="w-4 h-4" />
            <span>NOS</span>
          </button>
          <button
            type="button"
            aria-label="Handbrake Drift"
            {...bind('handbrake')}
            className="bg-orange-500/30 border border-orange-400/50 active:bg-orange-500/65 w-16 h-12 rounded-xl flex items-center justify-center text-xs font-display font-bold text-orange-100 active:scale-95 transition-transform"
          >
            DRIFT
          </button>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            aria-label="Brake or Reverse"
            {...bind('brake')}
            className="bg-red-500/30 border border-red-400/50 active:bg-red-500/65 w-16 h-16 rounded-2xl flex items-center justify-center text-xs font-display font-bold text-red-100 active:scale-95 transition-transform"
          >
            BRK
          </button>
          <button
            type="button"
            aria-label="Accelerate"
            {...bind('throttle')}
            className="bg-emerald-500/35 border border-emerald-400/60 active:bg-emerald-500/70 w-[72px] h-20 rounded-2xl flex items-center justify-center text-sm font-display font-bold text-emerald-50 active:scale-95 transition-transform"
          >
            GAS
          </button>
        </div>
      </div>
    </div>
  );
}
