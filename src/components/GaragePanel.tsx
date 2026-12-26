import { useState } from 'react';
import { Check, Lock, X } from 'lucide-react';
import {
  CAR_CATALOG,
  getEffectiveCarStats,
  NEON_COLORS,
  PAINT_COLORS,
  SPOILER_STYLES,
  upgradeCost,
  WHEEL_COLORS,
  WHEEL_STYLES,
} from '../game/catalog';
import { CarCustomization, CarSpec, PaintFinish, SaveData } from '../game/types';

interface GaragePanelProps {
  save: SaveData;
  onSelectCar: (spec: CarSpec) => void;
  onBuyCar: (spec: CarSpec) => void;
  onUpdateCustom: (carId: string, patch: Partial<CarCustomization>) => void;
  onUpgrade: (carId: string, part: 'engineLevel' | 'turboLevel' | 'brakeLevel') => void;
  onClose: () => void;
}

type GarageTab = 'cars' | 'style' | 'tune';

function StatBar({ label, value, max, color }: { label: string; value: number; max: number; color: string }) {
  const pct = Math.min(100, Math.max(8, (value / max) * 100));
  return (
    <div className="flex items-center gap-2 text-xs">
      <span className="w-16 text-slate-400">{label}</span>
      <div className="flex-1 h-1.5 rounded-full bg-white/10 overflow-hidden">
        <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: color }} />
      </div>
      <span className="w-10 text-right font-mono-num text-slate-200">{value}</span>
    </div>
  );
}

export function GaragePanel({
  save,
  onSelectCar,
  onBuyCar,
  onUpdateCustom,
  onUpgrade,
  onClose,
}: GaragePanelProps) {
  const [tab, setTab] = useState<GarageTab>('cars');
  const selectedSpec = CAR_CATALOG.find((c) => c.id === save.selectedCarId) || CAR_CATALOG[0];
  const custom = save.customizations[selectedSpec.id];
  const stats = getEffectiveCarStats(selectedSpec, custom);

  return (
    <div className="fixed inset-y-4 right-4 w-[min(370px,calc(100vw-32px))] hud-surface-strong rounded-2xl flex flex-col overflow-hidden z-30 pointer-events-auto">
      {/* Header */}
      <div className="px-4 py-3.5 border-b border-white/10 flex items-center justify-between">
        <div>
          <h2 className="font-display font-bold text-lg text-white leading-tight">Garage</h2>
          <p className="text-xs text-amber-400 font-mono-num">${save.credits.toLocaleString()} credits</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="w-9 h-9 rounded-lg bg-white/5 hover:bg-white/15 flex items-center justify-center text-slate-300"
          aria-label="Close Garage"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Tabs */}
      <div className="px-4 pt-3 pb-2 flex items-center gap-1.5">
        {(['cars', 'style', 'tune'] as GarageTab[]).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`flex-1 py-2 text-xs font-semibold rounded-lg capitalize transition-colors ${
              tab === t
                ? 'bg-orange-500 text-white'
                : 'bg-white/5 text-slate-300 hover:bg-white/10'
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {/* Active car summary */}
      <div className="px-4 py-2.5 border-b border-white/10 space-y-1.5">
        <div className="flex items-baseline justify-between">
          <span className="font-display font-bold text-base text-white truncate">{selectedSpec.name}</span>
          <span className="text-xs text-slate-400 capitalize">{selectedSpec.carClass}</span>
        </div>
        <StatBar label="Speed" value={stats.topSpeed} max={480} color="#38bdf8" />
        <StatBar label="Accel" value={Math.round(stats.accel * 62)} max={115} color="#f97316" />
        <StatBar label="Handling" value={Math.round(stats.handling * 78)} max={105} color="#22c55e" />
        <StatBar label="Drift" value={Math.round(stats.driftFactor * 72)} max={105} color="#ef4444" />
      </div>

      {/* Scrollable tab body */}
      <div className="flex-1 overflow-y-auto thin-scroll p-4 space-y-4">
        {tab === 'cars' && (
          <div className="space-y-2">
            {CAR_CATALOG.map((car) => {
              const owned = save.ownedCars.includes(car.id);
              const active = save.selectedCarId === car.id;
              const canAfford = save.credits >= car.price;
              return (
                <div
                  key={car.id}
                  className={`p-3 rounded-xl border transition-colors flex items-center justify-between gap-2 ${
                    active
                      ? 'bg-orange-500/15 border-orange-500/60'
                      : 'bg-white/[0.03] border-white/10 hover:bg-white/[0.06]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-display font-semibold text-sm text-white truncate">{car.name}</div>
                    <div className="text-[11px] text-slate-400 capitalize">
                      {car.carClass} · {car.topSpeed} km/h · {car.engineType.toUpperCase()}
                    </div>
                  </div>
                  {owned ? (
                    <button
                      type="button"
                      onClick={() => onSelectCar(car)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 flex items-center gap-1 ${
                        active ? 'bg-orange-500 text-white' : 'bg-white/10 hover:bg-white/20 text-white'
                      }`}
                    >
                      {active && <Check className="w-3.5 h-3.5" />}
                      {active ? 'Active' : 'Drive'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={!canAfford}
                      onClick={() => onBuyCar(car)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-mono-num font-semibold whitespace-nowrap shrink-0 flex items-center gap-1 ${
                        canAfford
                          ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                          : 'bg-white/5 text-slate-500 cursor-not-allowed'
                      }`}
                    >
                      {!canAfford && <Lock className="w-3 h-3" />}
                      ${car.price.toLocaleString()}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {tab === 'style' && (
          <div className="space-y-4">
            {/* Paint */}
            <div>
              <div className="text-xs font-semibold text-slate-300 mb-2">Paint Color</div>
              <div className="grid grid-cols-6 gap-2">
                {PAINT_COLORS.map((p) => (
                  <button
                    key={p.hex}
                    type="button"
                    title={p.name}
                    onClick={() => onUpdateCustom(selectedSpec.id, { color: p.hex })}
                    className={`h-8 rounded-lg border-2 transition-transform active:scale-95 ${
                      custom.color === p.hex ? 'border-white scale-105' : 'border-transparent'
                    }`}
                    style={{ backgroundColor: p.hex }}
                  />
                ))}
              </div>
            </div>

            {/* Finish */}
            <div>
              <div className="text-xs font-semibold text-slate-300 mb-2">Paint Finish</div>
              <div className="grid grid-cols-3 gap-1.5">
                {(['metallic', 'pearl', 'matte'] as PaintFinish[]).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => onUpdateCustom(selectedSpec.id, { finish: f })}
                    className={`py-2 rounded-lg text-xs font-medium capitalize ${
                      custom.finish === f ? 'bg-orange-500 text-white' : 'bg-white/5 text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>

            {/* Wheels */}
            <div>
              <div className="text-xs font-semibold text-slate-300 mb-2">Wheel Style</div>
              <div className="grid grid-cols-3 gap-1.5">
                {WHEEL_STYLES.map((w) => (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => onUpdateCustom(selectedSpec.id, { wheelStyle: w.id })}
                    className={`py-2 px-1 rounded-lg text-xs font-medium whitespace-nowrap ${
                      custom.wheelStyle === w.id ? 'bg-orange-500 text-white' : 'bg-white/5 text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    {w.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Wheel Color */}
            <div>
              <div className="text-xs font-semibold text-slate-300 mb-2">Wheel Color</div>
              <div className="grid grid-cols-6 gap-2">
                {WHEEL_COLORS.map((wc) => (
                  <button
                    key={wc.hex}
                    type="button"
                    title={wc.name}
                    onClick={() => onUpdateCustom(selectedSpec.id, { wheelColor: wc.hex })}
                    className={`h-7 rounded-lg border-2 ${
                      custom.wheelColor === wc.hex ? 'border-orange-400' : 'border-white/10'
                    }`}
                    style={{ backgroundColor: wc.hex }}
                  />
                ))}
              </div>
            </div>

            {/* Spoiler */}
            <div>
              <div className="text-xs font-semibold text-slate-300 mb-2">Spoiler</div>
              <div className="grid grid-cols-4 gap-1.5">
                {SPOILER_STYLES.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => onUpdateCustom(selectedSpec.id, { spoiler: s.id })}
                    className={`py-2 rounded-lg text-xs font-medium whitespace-nowrap ${
                      custom.spoiler === s.id ? 'bg-orange-500 text-white' : 'bg-white/5 text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Neon Underglow */}
            <div>
              <div className="text-xs font-semibold text-slate-300 mb-2">Neon Underglow</div>
              <div className="grid grid-cols-4 gap-1.5">
                {NEON_COLORS.map((n) => (
                  <button
                    key={n.name}
                    type="button"
                    onClick={() => onUpdateCustom(selectedSpec.id, { neonColor: n.hex })}
                    className={`py-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 ${
                      custom.neonColor === n.hex ? 'bg-white/20 text-white ring-1 ring-white/50' : 'bg-white/5 text-slate-300'
                    }`}
                  >
                    {n.hex && (
                      <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: n.hex }} />
                    )}
                    <span>{n.name}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === 'tune' && (
          <div className="space-y-3">
            {(
              [
                { key: 'engineLevel', label: 'Engine Block', desc: 'Boosts top speed & acceleration' },
                { key: 'turboLevel', label: 'Twin Turbo', desc: 'Boosts nitro & mid-range pull' },
                { key: 'brakeLevel', label: 'Carbon Brakes', desc: 'Shorter stopping distance' },
              ] as const
            ).map((item) => {
              const lvl = custom[item.key];
              const isMax = lvl >= 5;
              const cost = upgradeCost(lvl);
              const affordable = save.credits >= cost;
              return (
                <div key={item.key} className="p-3.5 rounded-xl bg-white/[0.03] border border-white/10 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-display font-semibold text-sm text-white">{item.label}</div>
                      <div className="text-[11px] text-slate-400">{item.desc}</div>
                    </div>
                    <span className="text-xs font-mono-num text-orange-400 font-semibold">Lv {lvl}/5</span>
                  </div>
                  <div className="flex gap-1">
                    {[0, 1, 2, 3, 4].map((idx) => (
                      <div
                        key={idx}
                        className={`h-1.5 flex-1 rounded-full ${idx < lvl ? 'bg-orange-500' : 'bg-white/10'}`}
                      />
                    ))}
                  </div>
                  <button
                    type="button"
                    disabled={isMax || !affordable}
                    onClick={() => onUpgrade(selectedSpec.id, item.key)}
                    className={`w-full py-2 rounded-lg text-xs font-semibold transition-colors ${
                      isMax
                        ? 'bg-white/5 text-slate-400 cursor-default'
                        : affordable
                        ? 'bg-orange-500 hover:bg-orange-400 text-white'
                        : 'bg-white/5 text-slate-500 cursor-not-allowed'
                    }`}
                  >
                    {isMax ? 'Max Level' : `Upgrade · $${cost.toLocaleString()}`}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
