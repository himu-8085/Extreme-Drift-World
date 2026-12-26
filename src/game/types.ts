export type CarClass = 'supercar' | 'hypercar' | 'drift' | 'muscle' | 'suv' | 'sedan';
export type EngineType = 'v10' | 'v12' | 'v8' | 'turbo4' | 'rotary' | 'ev';
export type WheelStyle = 'five_spoke' | 'mesh' | 'deep_dish' | 'aero_disc' | 'split_forged';
export type SpoilerStyle = 'none' | 'lip' | 'gt_wing' | 'carbon_aero';
export type PaintFinish = 'metallic' | 'matte' | 'pearl';

export type CameraMode = 'chase' | 'cockpit' | 'hood' | 'cinematic';
export type TimeOfDay = 'dawn' | 'day' | 'sunset' | 'night';
export type WeatherMode = 'clear' | 'rain';
export type GraphicsQuality = 'low' | 'medium' | 'high' | 'ultra';

export type GameMode =
  | 'free_roam'
  | 'drift_challenge'
  | 'street_racing'
  | 'highway_racing'
  | 'time_trial'
  | 'speed_challenge'
  | 'stunt_challenge'
  | 'parking';

export type ZoneId =
  | 'downtown'
  | 'highway'
  | 'mountain'
  | 'desert'
  | 'airport'
  | 'beach'
  | 'forest'
  | 'tunnel'
  | 'bridge'
  | 'drift_arena'
  | 'stunt_park'
  | 'offroad'
  | 'parking';

export interface CarSpec {
  id: string;
  name: string;
  brand: string;
  carClass: CarClass;
  engineType: EngineType;
  price: number;
  defaultColor: string;
  defaultWheel: WheelStyle;
  defaultSpoiler: SpoilerStyle;
  /** Top speed in km/h (base before upgrades) */
  topSpeed: number;
  /** 0-100 acceleration factor (higher = quicker) */
  accel: number;
  /** Lateral grip & turn-in sharpness (0.6 - 1.2) */
  handling: number;
  /** Drift ease / tail slip factor (0.6 - 1.35) */
  driftFactor: number;
  /** Braking power factor (0.7 - 1.3) */
  braking: number;
  /** Mass in kg */
  mass: number;
  /** Dimensions in meters */
  length: number;
  width: number;
  bodyHeight: number;
  cabinHeight: number;
  wheelRadius: number;
  rideHeight: number;
  awd: boolean;
  gears: number;
  redlineRpm: number;
}

export interface CarCustomization {
  color: string;
  finish: PaintFinish;
  wheelStyle: WheelStyle;
  wheelColor: string;
  caliperColor: string;
  spoiler: SpoilerStyle;
  neonColor: string; // '' means off
  engineLevel: number; // 0..5
  turboLevel: number; // 0..5
  brakeLevel: number; // 0..5
}

export interface WorldZone {
  id: ZoneId;
  name: string;
  description: string;
  x: number;
  z: number;
  heading: number; // spawn facing yaw in radians (0 = +Z? We'll use -Z as forward at yaw 0)
  color: string;
}

export interface CheckpointPoint {
  x: number;
  z: number;
  y?: number;
  radius?: number;
  heading?: number;
}

export interface MissionDef {
  id: string;
  mode: GameMode;
  title: string;
  subtitle: string;
  zone: ZoneId;
  startX: number;
  startZ: number;
  startHeading: number;
  timeLimit: number; // seconds, 0 = none
  targetScore?: number; // drift / stunt points
  targetSpeed?: number; // km/h for speed challenge
  laps?: number;
  reward: number;
  checkpoints: CheckpointPoint[];
  aiCount?: number;
}

export interface GameSettings {
  graphics: GraphicsQuality;
  timeOfDay: TimeOfDay;
  weather: WeatherMode;
  trafficEnabled: boolean;
  muted: boolean;
  volume: number; // 0..1
  showTouchControls: boolean;
  steeringSensitivity: number; // 0.5..1.5
}

export interface SaveData {
  credits: number;
  selectedCarId: string;
  ownedCars: string[];
  customizations: Record<string, CarCustomization>;
  bestDriftCombo: number;
  totalDriftPoints: number;
  topSpeedEver: number;
  completedMissions: string[];
  bestMissionTimes: Record<string, number>;
  bestMissionScores: Record<string, number>;
  settings: GameSettings;
}

export interface InputState {
  throttle: boolean;
  brake: boolean;
  left: boolean;
  right: boolean;
  handbrake: boolean;
  nitro: boolean;
  steerAnalog: number; // -1..1
}

export interface MinimapActor {
  x: number;
  z: number;
  heading: number;
  kind: 'player' | 'traffic' | 'rival' | 'checkpoint' | 'parking';
}

export interface MissionHudState {
  active: boolean;
  missionId: string;
  mode: GameMode;
  title: string;
  timeRemaining: number;
  elapsed: number;
  checkpointIndex: number;
  checkpointTotal: number;
  lap: number;
  totalLaps: number;
  score: number;
  targetScore: number;
  speedPeak: number;
  targetSpeed: number;
  position: number;
  totalRacers: number;
  parkingAlign: number; // 0..100
  parkingHold: number; // 0..1
  finished: boolean;
  passed: boolean;
  rewardEarned: number;
  summaryText: string;
}

export interface HudSnapshot {
  speedKmh: number;
  rpm: number;
  redlineRpm: number;
  gear: number; // -1 = R, 0 = N, 1..7
  nitro: number; // 0..100
  nitroActive: boolean;
  driftActive: boolean;
  driftScore: number;
  driftAngle: number;
  driftDistance: number;
  driftMultiplier: number;
  driftComboTimer: number; // 0..1
  driftToast: string;
  driftToastKind: 'bank' | 'perfect' | 'fail' | 'stunt' | 'speed' | '';
  totalBankedDrift: number;
  airborne: boolean;
  zoneName: string;
  cameraMode: CameraMode;
  playerX: number;
  playerZ: number;
  playerHeading: number;
  actors: MinimapActor[];
  mission: MissionHudState;
  credits: number;
  fps: number;
  surface: string;
  speedTrapsHit: number;
}
