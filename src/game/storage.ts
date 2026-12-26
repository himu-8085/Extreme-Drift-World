import { CAR_CATALOG, defaultCustomizationForCar } from './catalog';
import { CarCustomization, SaveData } from './types';

const STORAGE_KEY = 'extreme_drift_world_save_v1';

export function createDefaultSave(): SaveData {
  const customizations: Record<string, CarCustomization> = {};
  for (const car of CAR_CATALOG) {
    customizations[car.id] = defaultCustomizationForCar(car);
  }
  const isTouch =
    typeof window !== 'undefined' &&
    ('ontouchstart' in window || navigator.maxTouchPoints > 0 || window.innerWidth < 768);

  return {
    credits: 35000,
    selectedCarId: CAR_CATALOG[0].id,
    ownedCars: [CAR_CATALOG[0].id],
    customizations,
    bestDriftCombo: 0,
    totalDriftPoints: 0,
    topSpeedEver: 0,
    completedMissions: [],
    bestMissionTimes: {},
    bestMissionScores: {},
    settings: {
      graphics: 'high',
      timeOfDay: 'sunset',
      weather: 'clear',
      trafficEnabled: true,
      muted: false,
      volume: 0.7,
      showTouchControls: isTouch,
      steeringSensitivity: 1.0,
    },
  };
}

export function loadSave(): SaveData {
  const fallback = createDefaultSave();
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<SaveData>;
    const mergedCustomizations: Record<string, CarCustomization> = { ...fallback.customizations };
    if (parsed.customizations) {
      for (const key of Object.keys(mergedCustomizations)) {
        if (parsed.customizations[key]) {
          mergedCustomizations[key] = {
            ...mergedCustomizations[key],
            ...parsed.customizations[key],
          };
        }
      }
    }
    const owned = Array.isArray(parsed.ownedCars) && parsed.ownedCars.length > 0
      ? parsed.ownedCars
      : fallback.ownedCars;
    const selected =
      parsed.selectedCarId && owned.includes(parsed.selectedCarId)
        ? parsed.selectedCarId
        : owned[0];
    return {
      ...fallback,
      ...parsed,
      ownedCars: owned,
      selectedCarId: selected,
      customizations: mergedCustomizations,
      settings: {
        ...fallback.settings,
        ...(parsed.settings || {}),
      },
    };
  } catch {
    return fallback;
  }
}

export function persistSave(data: SaveData): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Storage quota or private mode - ignore gracefully
  }
}
