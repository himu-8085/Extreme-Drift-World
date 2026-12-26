import { RotateCcw, Volume2, VolumeX, X } from 'lucide-react';
import { GameSettings, GraphicsQuality, TimeOfDay, WeatherMode } from '../game/types';

interface SettingsPanelProps {
  settings: GameSettings;
  onUpdate: (patch: Partial<GameSettings>) => void;
  onResume: () => void;
  onOpenGarage: () => void;
  onOpenModes: () => void;
  onResetCar: () => void;
  onResetSave: () => void;
}

export function SettingsPanel({
  settings,
  onUpdate,
  onResume,
  onOpenGarage,
  onOpenModes,
  onResetCar,
  onResetSave,
}: SettingsPanelProps) {
  return (
    <div className="fixed inset-0 flex items-center justify-center p-4 bg-black/58 z-30 pointer-events-auto">
      <div className="hud-surface-strong w-full max-w-[440px] max-h-[88vh] rounded-2xl flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
          <h2 className="font-display font-bold text-xl text-white">Paused & Settings</h2>
          <button
            type="button"
            onClick={onResume}
            className="w-9 h-9 rounded-lg bg-white/5 hover:bg-white/15 flex items-center justify-center text-slate-300"
            aria-label="Resume"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto thin-scroll p-5 space-y-4">
          {/* Quick Actions */}
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={onResume}
              className="py-2.5 rounded-lg bg-orange-500 hover:bg-orange-400 text-white text-xs font-semibold"
            >
              Resume
            </button>
            <button
              type="button"
              onClick={onOpenGarage}
              className="py-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-semibold"
            >
              Garage
            </button>
            <button
              type="button"
              onClick={onOpenModes}
              className="py-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-semibold"
            >
              Modes
            </button>
          </div>

          {/* Graphics Quality */}
          <div>
            <div className="text-xs font-semibold text-slate-300 mb-1.5">Graphics Quality</div>
            <div className="grid grid-cols-4 gap-1.5">
              {(['low', 'medium', 'high', 'ultra'] as GraphicsQuality[]).map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => onUpdate({ graphics: q })}
                  className={`py-2 rounded-lg text-xs font-medium capitalize ${
                    settings.graphics === q ? 'bg-orange-500 text-white' : 'bg-white/5 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  {q}
                </button>
              ))}
            </div>
          </div>

          {/* Time of Day */}
          <div>
            <div className="text-xs font-semibold text-slate-300 mb-1.5">Time of Day</div>
            <div className="grid grid-cols-4 gap-1.5">
              {(['dawn', 'day', 'sunset', 'night'] as TimeOfDay[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => onUpdate({ timeOfDay: t })}
                  className={`py-2 rounded-lg text-xs font-medium capitalize ${
                    settings.timeOfDay === t ? 'bg-sky-500 text-white' : 'bg-white/5 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          {/* Weather */}
          <div>
            <div className="text-xs font-semibold text-slate-300 mb-1.5">Weather</div>
            <div className="grid grid-cols-2 gap-1.5">
              {(['clear', 'rain'] as WeatherMode[]).map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => onUpdate({ weather: w })}
                  className={`py-2 rounded-lg text-xs font-medium capitalize ${
                    settings.weather === w ? 'bg-sky-500 text-white' : 'bg-white/5 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  {w === 'rain' ? 'Rain (Wet Roads)' : 'Clear Sky'}
                </button>
              ))}
            </div>
          </div>

          {/* Toggles */}
          <div className="space-y-2.5 pt-1">
            <label className="flex items-center justify-between text-xs text-slate-200 cursor-pointer">
              <span>Traffic Vehicles</span>
              <input
                type="checkbox"
                checked={settings.trafficEnabled}
                onChange={(e) => onUpdate({ trafficEnabled: e.target.checked })}
                className="accent-orange-500 w-4 h-4"
              />
            </label>
            <label className="flex items-center justify-between text-xs text-slate-200 cursor-pointer">
              <span>Touch Controls (Mobile)</span>
              <input
                type="checkbox"
                checked={settings.showTouchControls}
                onChange={(e) => onUpdate({ showTouchControls: e.target.checked })}
                className="accent-orange-500 w-4 h-4"
              />
            </label>
          </div>

          {/* Volume */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-300">
              <span>Master Volume</span>
              <button
                type="button"
                onClick={() => onUpdate({ muted: !settings.muted })}
                className="flex items-center gap-1 text-slate-200 hover:text-white"
              >
                {settings.muted ? <VolumeX className="w-4 h-4 text-red-400" /> : <Volume2 className="w-4 h-4" />}
                <span>{settings.muted ? 'Muted' : `${Math.round(settings.volume * 100)}%`}</span>
              </button>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={settings.volume}
              onChange={(e) => onUpdate({ volume: parseFloat(e.target.value), muted: false })}
              className="w-full accent-orange-500"
            />
          </div>

          {/* Steering Sensitivity */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-300">
              <span>Steering Sensitivity</span>
              <span className="font-mono-num">{settings.steeringSensitivity.toFixed(1)}x</span>
            </div>
            <input
              type="range"
              min={0.6}
              max={1.4}
              step={0.1}
              value={settings.steeringSensitivity}
              onChange={(e) => onUpdate({ steeringSensitivity: parseFloat(e.target.value) })}
              className="w-full accent-orange-500"
            />
          </div>

          {/* Utilities */}
          <div className="pt-2 border-t border-white/10 flex gap-2">
            <button
              type="button"
              onClick={() => {
                onResetCar();
                onResume();
              }}
              className="flex-1 py-2 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-slate-200 flex items-center justify-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset Car
            </button>
            <button
              type="button"
              onClick={onResetSave}
              className="px-3 py-2 rounded-lg bg-red-500/15 hover:bg-red-500/25 text-xs text-red-300"
            >
              Reset Progress
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
