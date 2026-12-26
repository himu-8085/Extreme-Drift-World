import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CloudRain,
  Compass,
  Moon,
  Pause,
  Play,
  RotateCcw,
  Sun,
  Volume2,
  VolumeX,
  Wrench,
} from 'lucide-react';
import { GaragePanel } from './components/GaragePanel';
import { MiniMap } from './components/MiniMap';
import { ModesPanel } from './components/ModesPanel';
import { SettingsPanel } from './components/SettingsPanel';
import { Speedometer } from './components/Speedometer';
import { TouchControls } from './components/TouchControls';
import { getCarSpec, MISSIONS, upgradeCost } from './game/catalog';
import { EngineUiMode, GameEngine } from './game/engine';
import { createDefaultSave, loadSave, persistSave } from './game/storage';
import {
  CarCustomization,
  CarSpec,
  GameSettings,
  HudSnapshot,
  MissionDef,
  SaveData,
  TimeOfDay,
  ZoneId,
} from './game/types';

const TIME_ORDER: TimeOfDay[] = ['dawn', 'day', 'sunset', 'night'];

const INITIAL_HUD: HudSnapshot = {
  speedKmh: 0,
  rpm: 950,
  redlineRpm: 7800,
  gear: 1,
  nitro: 100,
  nitroActive: false,
  driftActive: false,
  driftScore: 0,
  driftAngle: 0,
  driftDistance: 0,
  driftMultiplier: 1,
  driftComboTimer: 0,
  driftToast: '',
  driftToastKind: '',
  totalBankedDrift: 0,
  airborne: false,
  zoneName: 'Mega City Plaza',
  cameraMode: 'chase',
  playerX: 0,
  playerZ: 24,
  playerHeading: 0,
  actors: [],
  mission: {
    active: false,
    missionId: 'free_roam_main',
    mode: 'free_roam',
    title: 'Free Roam',
    timeRemaining: 0,
    elapsed: 0,
    checkpointIndex: 0,
    checkpointTotal: 0,
    lap: 1,
    totalLaps: 1,
    score: 0,
    targetScore: 0,
    speedPeak: 0,
    targetSpeed: 0,
    position: 1,
    totalRacers: 1,
    parkingAlign: 0,
    parkingHold: 0,
    finished: false,
    passed: false,
    rewardEarned: 0,
    summaryText: '',
  },
  credits: 35000,
  fps: 60,
  surface: 'asphalt',
  speedTrapsHit: 0,
};

export default function App() {
  const mountRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<GameEngine | null>(null);

  const [save, setSave] = useState<SaveData>(() => loadSave());
  const [uiMode, setUiMode] = useState<EngineUiMode>('title');
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [webglError, setWebglError] = useState<string | null>(null);

  // Persist save changes to localStorage
  const updateSave = useCallback((updater: (prev: SaveData) => SaveData) => {
    setSave((prev) => {
      const next = updater(prev);
      persistSave(next);
      return next;
    });
  }, []);

  // Initialize Three.js + Rapier3D engine once
  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;
    const initialSave = loadSave();
    const spec = getCarSpec(initialSave.selectedCarId);
    const custom = initialSave.customizations[spec.id];

    let engine: GameEngine | null = null;
    try {
      engine = new GameEngine(
        el,
        spec,
        custom,
        initialSave.settings,
        initialSave.credits,
        {
          onHudUpdate: (snap) => setHud(snap),
          onCreditsEarned: (amount) => {
            updateSave((prev) => ({
              ...prev,
              credits: prev.credits + amount,
            }));
          },
          onRecordUpdate: ({ bestDrift, topSpeed }) => {
            updateSave((prev) => {
              let changed = false;
              let bDrift = prev.bestDriftCombo;
              let tSpeed = prev.topSpeedEver;
              if (bestDrift && bestDrift > bDrift) {
                bDrift = bestDrift;
                changed = true;
              }
              if (topSpeed && topSpeed > tSpeed) {
                tSpeed = topSpeed;
                changed = true;
              }
              if (!changed) return prev;
              return { ...prev, bestDriftCombo: bDrift, topSpeedEver: tSpeed };
            });
          },
          onMissionComplete: (mission, passed, score, elapsed, reward) => {
            updateSave((prev) => {
              const completed =
                passed && !prev.completedMissions.includes(mission.id)
                  ? [...prev.completedMissions, mission.id]
                  : prev.completedMissions;
              const bestTimes = { ...prev.bestMissionTimes };
              if (passed && (!bestTimes[mission.id] || elapsed < bestTimes[mission.id])) {
                bestTimes[mission.id] = Number(elapsed.toFixed(2));
              }
              const bestScores = { ...prev.bestMissionScores };
              if (score > (bestScores[mission.id] || 0)) {
                bestScores[mission.id] = score;
              }
              return {
                ...prev,
                credits: prev.credits + reward,
                completedMissions: completed,
                bestMissionTimes: bestTimes,
                bestMissionScores: bestScores,
              };
            });
          },
          onWebglError: (msg) => setWebglError(msg),
        },
      );
      engineRef.current = engine;
    } catch {
      // handled via onWebglError
    }

    return () => {
      engine?.dispose();
      engineRef.current = null;
    };
  }, [updateSave]);

  // Keep engine UI mode synced
  const changeMode = useCallback((next: EngineUiMode) => {
    setUiMode(next);
    engineRef.current?.setUiMode(next);
  }, []);

  // Keyboard Escape toggles pause
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        if (uiMode === 'playing') changeMode('paused');
        else if (uiMode === 'paused' || uiMode === 'garage' || uiMode === 'modes') changeMode('playing');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [uiMode, changeMode]);

  // Actions
  const handleSelectCar = (spec: CarSpec) => {
    updateSave((prev) => {
      const next = { ...prev, selectedCarId: spec.id };
      engineRef.current?.selectCar(spec, next.customizations[spec.id]);
      return next;
    });
  };

  const handleBuyCar = (spec: CarSpec) => {
    updateSave((prev) => {
      if (prev.credits < spec.price || prev.ownedCars.includes(spec.id)) return prev;
      const next: SaveData = {
        ...prev,
        credits: prev.credits - spec.price,
        ownedCars: [...prev.ownedCars, spec.id],
        selectedCarId: spec.id,
      };
      engineRef.current?.setCredits(next.credits);
      engineRef.current?.selectCar(spec, next.customizations[spec.id]);
      return next;
    });
  };

  const handleUpdateCustom = (carId: string, patch: Partial<CarCustomization>) => {
    updateSave((prev) => {
      const updated = { ...prev.customizations[carId], ...patch };
      if (carId === prev.selectedCarId) {
        engineRef.current?.updateCustomization(updated);
      }
      return {
        ...prev,
        customizations: { ...prev.customizations, [carId]: updated },
      };
    });
  };

  const handleUpgrade = (carId: string, part: 'engineLevel' | 'turboLevel' | 'brakeLevel') => {
    updateSave((prev) => {
      const cur = prev.customizations[carId];
      const lvl = cur[part];
      if (lvl >= 5) return prev;
      const cost = upgradeCost(lvl);
      if (prev.credits < cost) return prev;
      const updated = { ...cur, [part]: lvl + 1 };
      const nextCredits = prev.credits - cost;
      engineRef.current?.setCredits(nextCredits);
      if (carId === prev.selectedCarId) {
        engineRef.current?.updateCustomization(updated);
      }
      return {
        ...prev,
        credits: nextCredits,
        customizations: { ...prev.customizations, [carId]: updated },
      };
    });
  };

  const handleUpdateSettings = (patch: Partial<GameSettings>) => {
    updateSave((prev) => {
      const nextSettings = { ...prev.settings, ...patch };
      engineRef.current?.updateSettings(nextSettings);
      return { ...prev, settings: nextSettings };
    });
  };

  const handleStartMission = (mission: MissionDef) => {
    engineRef.current?.startMission(mission);
    changeMode('playing');
  };

  const handleTeleport = (zoneId: ZoneId) => {
    engineRef.current?.teleportToZone(zoneId);
    changeMode('playing');
  };

  const handleResetSave = () => {
    const fresh = createDefaultSave();
    persistSave(fresh);
    setSave(fresh);
    engineRef.current?.setCredits(fresh.credits);
    engineRef.current?.updateSettings(fresh.settings);
    const spec = getCarSpec(fresh.selectedCarId);
    engineRef.current?.selectCar(spec, fresh.customizations[spec.id]);
    engineRef.current?.startMission(MISSIONS[0]);
    changeMode('playing');
  };

  const cycleTimeOfDay = () => {
    const idx = TIME_ORDER.indexOf(save.settings.timeOfDay);
    handleUpdateSettings({ timeOfDay: TIME_ORDER[(idx + 1) % TIME_ORDER.length] });
  };

  const speedLinesOpacity =
    uiMode === 'playing'
      ? Math.min(0.62, Math.max(0, (hud.speedKmh - 190) / 260) + (hud.nitroActive ? 0.34 : 0))
      : 0;

  const activeMissionObj = MISSIONS.find((m) => m.id === hud.mission.missionId) || MISSIONS[0];

  if (webglError) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-[#080b10] p-6 text-center">
        <div className="max-w-md space-y-3">
          <h1 className="font-display font-bold text-2xl text-white">Extreme Drift World</h1>
          <p className="text-sm text-slate-300">{webglError}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#080b10]">
      {/* Dedicated WebGL Mount Container */}
      <div ref={mountRef} className="fixed inset-0 z-0" />

      {/* Speed Lines Overlay */}
      <div
        className="speed-lines fixed inset-0 z-10 pointer-events-none transition-opacity duration-150"
        style={{ opacity: speedLinesOpacity }}
      />

      {/* === TITLE SCREEN (Live 3D Orbiting Hero Car) === */}
      {uiMode === 'title' && (
        <div className="fixed inset-0 z-20 flex flex-col justify-between p-6 sm:p-10 pointer-events-none">
          <div className="flex items-start justify-between">
            <div className="text-xs font-mono-num text-white/80 tracking-wider">
              ${save.credits.toLocaleString()} · {save.ownedCars.length}/12 Cars
            </div>
            <div className="flex items-center gap-2 pointer-events-auto">
              <button
                type="button"
                onClick={cycleTimeOfDay}
                className="hud-surface px-3 py-1.5 rounded-lg text-xs font-medium text-slate-200 hover:bg-white/15 flex items-center gap-1.5 capitalize"
              >
                {save.settings.timeOfDay === 'night' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
                <span>{save.settings.timeOfDay}</span>
              </button>
              <button
                type="button"
                onClick={() => handleUpdateSettings({ weather: save.settings.weather === 'rain' ? 'clear' : 'rain' })}
                className={`hud-surface px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 ${
                  save.settings.weather === 'rain' ? 'text-sky-300 border-sky-400/50' : 'text-slate-200'
                }`}
              >
                <CloudRain className="w-3.5 h-3.5" />
                <span>{save.settings.weather === 'rain' ? 'Rain' : 'Clear'}</span>
              </button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-6">
            <div className="space-y-2 max-w-xl" style={{ textShadow: '0 4px 28px rgba(0,0,0,0.65)' }}>
              <h1 className="font-display font-extrabold text-4xl sm:text-6xl tracking-tight text-white leading-[0.98]">
                Extreme Drift World
              </h1>
              <p className="text-sm sm:text-base text-slate-200/90">
                13 connected open-world zones · 12 customizable cars · Rapier 3D physics · 8 racing & drift modes
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 pointer-events-auto">
              <button
                type="button"
                onClick={() => changeMode('garage')}
                className="hud-surface hover:bg-white/15 px-5 py-3.5 rounded-xl text-sm font-semibold text-white flex items-center gap-2 transition-colors"
              >
                <Wrench className="w-4 h-4" />
                Garage
              </button>
              <button
                type="button"
                onClick={() => changeMode('modes')}
                className="hud-surface hover:bg-white/15 px-5 py-3.5 rounded-xl text-sm font-semibold text-white flex items-center gap-2 transition-colors"
              >
                <Compass className="w-4 h-4" />
                Modes
              </button>
              <button
                type="button"
                onClick={() => changeMode('playing')}
                className="bg-orange-500 hover:bg-orange-400 active:scale-[0.98] px-8 py-3.5 rounded-xl font-display font-bold text-base tracking-wide text-white flex items-center gap-2 shadow-lg shadow-orange-500/30 transition-all"
              >
                <Play className="w-5 h-5 fill-current" />
                DRIVE
              </button>
            </div>
          </div>
        </div>
      )}

      {/* === ACTIVE IN-GAME HUD === */}
      {uiMode === 'playing' && (
        <div className="fixed inset-0 z-20 pointer-events-none">
          {/* Top-Left: Mini-Map */}
          <div className="fixed top-3.5 left-3.5 sm:top-4 sm:left-4">
            <MiniMap
              playerX={hud.playerX}
              playerZ={hud.playerZ}
              playerHeading={hud.playerHeading}
              zoneName={hud.zoneName}
              actors={hud.actors}
            />
          </div>

          {/* Top-Right: Credits & Quick Toolbar */}
          <div className="fixed top-3.5 right-3.5 sm:top-4 sm:right-4 flex flex-col items-end gap-2 pointer-events-auto">
            <div className="flex items-center gap-1.5">
              <div className="hud-surface px-3 py-1.5 rounded-lg text-xs font-mono-num font-bold text-amber-400 whitespace-nowrap">
                ${hud.credits.toLocaleString()}
              </div>
              <button
                type="button"
                onClick={() => changeMode('garage')}
                title="Garage"
                aria-label="Open Garage"
                className="hud-surface hover:bg-white/15 w-9 h-9 rounded-lg flex items-center justify-center text-white"
              >
                <Wrench className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => changeMode('modes')}
                title="Modes & Fast Travel"
                aria-label="Open Modes and Map"
                className="hud-surface hover:bg-white/15 w-9 h-9 rounded-lg flex items-center justify-center text-white"
              >
                <Compass className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.setCameraMode()}
                title="Change Camera (C)"
                aria-label="Change Camera"
                className="hud-surface hover:bg-white/15 w-9 h-9 rounded-lg flex items-center justify-center text-white"
              >
                <Camera className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => handleUpdateSettings({ muted: !save.settings.muted })}
                title="Mute / Unmute"
                aria-label="Toggle Sound"
                className="hud-surface hover:bg-white/15 w-9 h-9 rounded-lg flex items-center justify-center text-white"
              >
                {save.settings.muted ? <VolumeX className="w-4 h-4 text-red-400" /> : <Volume2 className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => changeMode('paused')}
                title="Pause & Settings (Esc)"
                aria-label="Pause Game"
                className="hud-surface hover:bg-white/15 w-9 h-9 rounded-lg flex items-center justify-center text-white"
              >
                <Pause className="w-4 h-4" />
              </button>
            </div>

            {/* Subtle quick environment toggles */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={cycleTimeOfDay}
                className="hud-surface hover:bg-white/15 px-2.5 py-1 rounded text-[11px] text-slate-200 flex items-center gap-1 capitalize"
              >
                {save.settings.timeOfDay === 'night' ? <Moon className="w-3 h-3" /> : <Sun className="w-3 h-3" />}
                {save.settings.timeOfDay}
              </button>
              <button
                type="button"
                onClick={() => handleUpdateSettings({ weather: save.settings.weather === 'rain' ? 'clear' : 'rain' })}
                className={`hud-surface hover:bg-white/15 px-2.5 py-1 rounded text-[11px] flex items-center gap-1 ${
                  save.settings.weather === 'rain' ? 'text-sky-300' : 'text-slate-200'
                }`}
              >
                <CloudRain className="w-3 h-3" />
                {save.settings.weather === 'rain' ? 'Rain' : 'Dry'}
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.resetCar()}
                title="Reset Car (R)"
                className="hud-surface hover:bg-white/15 px-2 py-1 rounded text-[11px] text-slate-200 flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" />
              </button>
            </div>
          </div>

          {/* Top-Center: Active Mission Bar & Drift Score Combo */}
          <div className="fixed top-3.5 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2 max-w-[min(360px,54vw)]">
            {hud.mission.active && !hud.mission.finished && (
              <div className="hud-surface px-4 py-2 rounded-xl flex items-center gap-4 text-xs">
                <div className="font-display font-bold text-white whitespace-nowrap truncate max-w-[140px]">
                  {hud.mission.title}
                </div>
                {hud.mission.timeRemaining > 0 && (
                  <div className={`font-mono-num font-bold ${hud.mission.timeRemaining < 12 ? 'text-red-400' : 'text-amber-300'}`}>
                    {hud.mission.timeRemaining.toFixed(1)}s
                  </div>
                )}
                {(hud.mission.mode === 'street_racing' || hud.mission.mode === 'highway_racing') && (
                  <div className="font-mono-num text-sky-300 font-bold">
                    P{hud.mission.position}/{hud.mission.totalRacers} · L{hud.mission.lap}/{hud.mission.totalLaps}
                  </div>
                )}
                {hud.mission.mode === 'time_trial' && (
                  <div className="font-mono-num text-sky-300 font-bold">
                    {hud.mission.checkpointIndex}/{hud.mission.checkpointTotal}
                  </div>
                )}
                {(hud.mission.mode === 'drift_challenge' || hud.mission.mode === 'stunt_challenge') && (
                  <div className="font-mono-num text-orange-300 font-bold">
                    {hud.mission.score.toLocaleString()} / {hud.mission.targetScore.toLocaleString()}
                  </div>
                )}
                {hud.mission.mode === 'speed_challenge' && (
                  <div className="font-mono-num text-sky-300 font-bold">
                    {hud.mission.speedPeak}/{hud.mission.targetSpeed} km/h
                  </div>
                )}
                {hud.mission.mode === 'parking' && (
                  <div className="font-mono-num text-emerald-300 font-bold">
                    Bay {hud.mission.checkpointIndex + 1}/{hud.mission.checkpointTotal} · {hud.mission.parkingAlign}%
                  </div>
                )}
              </div>
            )}

            {/* Parking hold progress bar */}
            {hud.mission.active && hud.mission.mode === 'parking' && hud.mission.parkingHold > 0.02 && (
              <div className="hud-surface px-3 py-1.5 rounded-lg w-48">
                <div className="text-[10px] text-emerald-300 font-semibold text-center mb-1">HOLD POSITION</div>
                <div className="h-1.5 rounded-full bg-white/15 overflow-hidden">
                  <div
                    className="h-full bg-emerald-400"
                    style={{ width: `${Math.round(hud.mission.parkingHold * 100)}%` }}
                  />
                </div>
              </div>
            )}

            {/* Active Drift Scoring Combo */}
            {hud.driftActive && hud.driftScore > 0 && (
              <div className="hud-surface px-4 py-2 rounded-xl flex flex-col items-center min-w-[180px]">
                <div className="flex items-baseline gap-2">
                  <span className="font-display font-extrabold text-2xl text-orange-400 font-mono-num">
                    +{hud.driftScore.toLocaleString()}
                  </span>
                  <span className="font-display font-bold text-sm text-amber-300">
                    x{hud.driftMultiplier}
                  </span>
                </div>
                <div className="text-[11px] font-mono-num text-slate-300">
                  {hud.driftAngle}° · {hud.driftDistance}m
                </div>
                <div className="w-full h-1 rounded-full bg-white/10 mt-1.5 overflow-hidden">
                  <div
                    className="h-full bg-orange-400"
                    style={{ width: `${Math.round(hud.driftComboTimer * 100)}%` }}
                  />
                </div>
              </div>
            )}

            {/* Toast feedback (Banked, Perfect Drift, Big Air, Speed Trap, Lost) */}
            {hud.driftToast && (
              <div
                className={`px-3.5 py-1 rounded-lg text-xs font-display font-bold tracking-wide shadow ${
                  hud.driftToastKind === 'fail'
                    ? 'bg-red-500/85 text-white'
                    : hud.driftToastKind === 'perfect' || hud.driftToastKind === 'stunt'
                    ? 'bg-orange-500/90 text-white'
                    : hud.driftToastKind === 'speed'
                    ? 'bg-sky-500/90 text-slate-950'
                    : 'bg-emerald-500/85 text-slate-950'
                }`}
              >
                {hud.driftToast}
              </div>
            )}
          </div>

          {/* Bottom-Right: Speedometer / RPM / Gear / Nitro */}
          <div
            className={`fixed right-3.5 sm:right-4 transition-all ${
              save.settings.showTouchControls ? 'bottom-44' : 'bottom-4'
            }`}
          >
            <Speedometer
              speedKmh={hud.speedKmh}
              rpm={hud.rpm}
              redlineRpm={hud.redlineRpm}
              gear={hud.gear}
              nitro={hud.nitro}
              nitroActive={hud.nitroActive}
            />
          </div>

          {/* Bottom-Left: Quiet single-line desktop control legend */}
          {!save.settings.showTouchControls && (
            <div className="fixed bottom-4 left-4 hud-surface px-3 py-1.5 rounded-lg text-[11px] text-slate-300 hidden sm:flex items-center gap-2.5">
              <span>WASD Drive</span>
              <span className="text-white/25">·</span>
              <span>Space Drift</span>
              <span className="text-white/25">·</span>
              <span>Shift Nitro</span>
              <span className="text-white/25">·</span>
              <span>C Cam ({hud.cameraMode})</span>
              <span className="text-white/25">·</span>
              <span>R Reset</span>
            </div>
          )}

          {/* Mobile Touch Controls */}
          {save.settings.showTouchControls && (
            <TouchControls onInput={(p) => engineRef.current?.setTouchInput(p)} />
          )}

          {/* Mission Complete / Failed Modal */}
          {hud.mission.active && hud.mission.finished && (
            <div className="fixed inset-0 flex items-center justify-center bg-black/55 p-4 pointer-events-auto z-30">
              <div className="hud-surface-strong w-full max-w-sm rounded-2xl p-6 text-center space-y-4">
                <div className="text-xs font-semibold tracking-wider uppercase text-slate-400">
                  {hud.mission.title}
                </div>
                <h2
                  className={`font-display font-extrabold text-3xl ${
                    hud.mission.passed ? 'text-emerald-400' : 'text-red-400'
                  }`}
                >
                  {hud.mission.passed ? 'CHALLENGE CLEARED' : 'TRY AGAIN'}
                </h2>
                <p className="text-sm text-slate-200">{hud.mission.summaryText}</p>
                <div className="text-lg font-mono-num font-bold text-amber-400">
                  +${hud.mission.rewardEarned.toLocaleString()}
                </div>
                <div className="grid grid-cols-3 gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => handleStartMission(activeMissionObj)}
                    className="py-2.5 rounded-lg bg-orange-500 hover:bg-orange-400 text-xs font-semibold text-white"
                  >
                    Retry
                  </button>
                  <button
                    type="button"
                    onClick={() => changeMode('modes')}
                    className="py-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-white"
                  >
                    Modes
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStartMission(MISSIONS[0])}
                    className="py-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-white"
                  >
                    Free Roam
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* === GARAGE PANEL (Live 3D Car Orbit View) === */}
      {uiMode === 'garage' && (
        <GaragePanel
          save={save}
          onSelectCar={handleSelectCar}
          onBuyCar={handleBuyCar}
          onUpdateCustom={handleUpdateCustom}
          onUpgrade={handleUpgrade}
          onClose={() => changeMode('playing')}
        />
      )}

      {/* === MODES & FAST TRAVEL PANEL === */}
      {uiMode === 'modes' && (
        <ModesPanel
          save={save}
          activeMissionId={hud.mission.missionId}
          onStartMission={handleStartMission}
          onTeleport={handleTeleport}
          onClose={() => changeMode('playing')}
        />
      )}

      {/* === PAUSE & SETTINGS PANEL === */}
      {uiMode === 'paused' && (
        <SettingsPanel
          settings={save.settings}
          onUpdate={handleUpdateSettings}
          onResume={() => changeMode('playing')}
          onOpenGarage={() => changeMode('garage')}
          onOpenModes={() => changeMode('modes')}
          onResetCar={() => engineRef.current?.resetCar()}
          onResetSave={handleResetSave}
        />
      )}
    </div>
  );
}
