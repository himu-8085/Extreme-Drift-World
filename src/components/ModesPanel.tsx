import { useState } from 'react';
import { Check, MapPin, Play, X } from 'lucide-react';
import { MISSIONS, MODE_LABELS, WORLD_ZONES } from '../game/catalog';
import { MissionDef, SaveData, ZoneId } from '../game/types';

interface ModesPanelProps {
  save: SaveData;
  activeMissionId: string;
  onStartMission: (m: MissionDef) => void;
  onTeleport: (zoneId: ZoneId) => void;
  onClose: () => void;
}

export function ModesPanel({
  save,
  activeMissionId,
  onStartMission,
  onTeleport,
  onClose,
}: ModesPanelProps) {
  const [tab, setTab] = useState<'modes' | 'map'>('modes');

  return (
    <div className="fixed inset-0 flex items-center justify-center p-4 bg-black/55 z-30 pointer-events-auto">
      <div className="hud-surface-strong w-full max-w-[680px] max-h-[84vh] rounded-2xl flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
          <div>
            <h2 className="font-display font-bold text-xl text-white">Game Modes & Fast Travel</h2>
            <p className="text-xs text-slate-400">
              {save.completedMissions.length}/{MISSIONS.length - 1} challenges completed · Best Drift {save.bestDriftCombo.toLocaleString()}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-lg bg-white/5 hover:bg-white/15 flex items-center justify-center text-slate-300"
            aria-label="Close Modes"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 pt-3 pb-2 flex gap-2">
          <button
            type="button"
            onClick={() => setTab('modes')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold ${
              tab === 'modes' ? 'bg-orange-500 text-white' : 'bg-white/5 text-slate-300 hover:bg-white/10'
            }`}
          >
            Missions & Modes ({MISSIONS.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('map')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold ${
              tab === 'map' ? 'bg-orange-500 text-white' : 'bg-white/5 text-slate-300 hover:bg-white/10'
            }`}
          >
            World Zones ({WORLD_ZONES.length})
          </button>
        </div>

        <div className="flex-1 overflow-y-auto thin-scroll p-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
          {tab === 'modes'
            ? MISSIONS.map((m) => {
                const done = save.completedMissions.includes(m.id);
                const active = activeMissionId === m.id;
                const modeInfo = MODE_LABELS[m.mode];
                return (
                  <div
                    key={m.id}
                    className={`p-3.5 rounded-xl border flex flex-col justify-between gap-3 ${
                      active
                        ? 'bg-orange-500/15 border-orange-500/50'
                        : 'bg-white/[0.03] border-white/10 hover:bg-white/[0.06]'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
                        <span className="font-semibold text-orange-400">{modeInfo.title}</span>
                        {done && (
                          <span className="flex items-center gap-0.5 text-emerald-400">
                            <Check className="w-3 h-3" /> Cleared
                          </span>
                        )}
                      </div>
                      <h3 className="font-display font-bold text-base text-white mt-0.5">{m.title}</h3>
                      <p className="text-xs text-slate-300 mt-1">{m.subtitle}</p>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-mono-num text-amber-400">
                        {m.reward > 0 ? `+$${m.reward.toLocaleString()}` : 'Open World'}
                      </span>
                      <button
                        type="button"
                        onClick={() => onStartMission(m)}
                        className="px-3.5 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-400 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        {active ? 'Restart' : 'Start'}
                      </button>
                    </div>
                  </div>
                );
              })
            : WORLD_ZONES.map((z) => (
                <button
                  key={z.id}
                  type="button"
                  onClick={() => onTeleport(z.id)}
                  className="text-left p-3.5 rounded-xl bg-white/[0.03] border border-white/10 hover:bg-white/[0.08] transition-colors flex items-start justify-between gap-3"
                >
                  <div>
                    <div className="font-display font-bold text-sm text-white">{z.name}</div>
                    <p className="text-xs text-slate-400 mt-0.5">{z.description}</p>
                  </div>
                  <MapPin className="w-4 h-4 shrink-0 mt-0.5" style={{ color: z.color }} />
                </button>
              ))}
        </div>
      </div>
    </div>
  );
}
