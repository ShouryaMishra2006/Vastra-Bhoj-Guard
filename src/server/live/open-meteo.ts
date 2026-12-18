import type { ClimateProfile } from '../domain/types';

export type DataSourceBadge = 'LIVE' | 'REPLAY';

export interface LiveCityWeather {
  readonly cityId: string;
  readonly cityName: string;
  readonly arrivalDateIso: string;
  readonly currentTempC: number;
  readonly minTempC: number;
  readonly maxTempC: number;
  readonly visibilityMeters: number;
  readonly windSpeedKmh: number;
  readonly climateProfile: ClimateProfile;
  readonly dataSource: DataSourceBadge;
  readonly fetchedAtIso: string;
}

export interface LiveCorridorVisibility {
  readonly corridorId: string;
  readonly corridorName: string;
  readonly visibilityMeters: number;
  readonly tempC: number;
  readonly windSpeedKmh: number;
  readonly fogAlertActive: boolean;
  readonly recommendedDelayShiftMin: number;
  readonly dataSource: DataSourceBadge;
  readonly fetchedAtIso: string;
}

interface CityCoord {
  readonly name: string;
  readonly lat: number;
  readonly lon: number;
  readonly replay: { temp: number; min: number; max: number; vis: number; wind: number; profile: ClimateProfile };
}

const KNOWN_CITIES: Record<string, CityCoord> = {
  GORAKHPUR: {
    name: 'Gorakhpur',
    lat: 26.7606,
    lon: 83.3732,
    replay: { temp: 12.0, min: 6.0, max: 18.0, vis: 40, wind: 8, profile: 'MILD_WINTER_DRY' },
  },
  NEW_DELHI: {
    name: 'New Delhi',
    lat: 28.6139,
    lon: 77.209,
    replay: { temp: 11.5, min: 5.0, max: 17.0, vis: 45, wind: 9, profile: 'MILD_WINTER_DRY' },
  },
  MANALI: {
    name: 'Manali',
    lat: 32.2396,
    lon: 77.1887,
    replay: { temp: -1.5, min: -4.0, max: 5.0, vis: 80, wind: 14, profile: 'SUBZERO_FOG_WINDY' },
  },
  SHIMLA: {
    name: 'Shimla',
    lat: 31.1048,
    lon: 77.1734,
    replay: { temp: 2.0, min: -1.0, max: 7.0, vis: 120, wind: 12, profile: 'SUBZERO_FOG_WINDY' },
  },
  LEH: {
    name: 'Leh',
    lat: 34.1526,
    lon: 77.5771,
    replay: { temp: -7.0, min: -12.0, max: -1.0, vis: 300, wind: 16, profile: 'SUBZERO_FOG_WINDY' },
  },
  SRINAGAR: {
    name: 'Srinagar',
    lat: 34.0837,
    lon: 74.7973,
    replay: { temp: 1.5, min: -2.0, max: 6.0, vis: 90, wind: 10, profile: 'RAIN_CHILL' },
  },
  AGRA: {
    name: 'Agra',
    lat: 27.1767,
    lon: 78.0081,
    replay: { temp: 11.0, min: 5.0, max: 16.0, vis: 35, wind: 7, profile: 'MILD_WINTER_DRY' },
  },
  MUMBAI: {
    name: 'Mumbai',
    lat: 19.076,
    lon: 72.8777,
    replay: { temp: 24.0, min: 19.0, max: 29.0, vis: 3500, wind: 12, profile: 'MILD_WINTER_DRY' },
  },
};

const KNOWN_CORRIDORS: Record<string, { name: string; lat: number; lon: number; replayVis: number; replayTemp: number }> = {
  'GKP-NDLS-NH27': {
    name: 'NH-27 (Gorakhpur – Barabanki – Lucknow)',
    lat: 26.925,
    lon: 81.1833,
    replayVis: 32,
    replayTemp: 9.5,
  },
  'YAMUNA-NH44-MANALI': {
    name: 'Yamuna Expressway & NH-44 North',
    lat: 28.126,
    lon: 77.556,
    replayVis: 42,
    replayTemp: 8.5,
  },
  'NDLS-JCT-APPROACH': {
    name: 'New Delhi Ring & NCR Approach',
    lat: 28.642,
    lon: 77.219,
    replayVis: 48,
    replayTemp: 10.0,
  },
};

const CACHE_TTL_MS = 5 * 60_000;
const cityCache = new Map<string, { expiresAt: number; value: LiveCityWeather }>();
const corridorCache = new Map<string, { expiresAt: number; value: LiveCorridorVisibility }>();

export function deriveClimateProfile(minTempC: number, windKmh: number, precipProb = 0): ClimateProfile {
  if (minTempC <= 3 || (minTempC <= 6 && windKmh >= 18)) {
    return 'SUBZERO_FOG_WINDY';
  }
  if (precipProb >= 45 && minTempC <= 12) {
    return 'RAIN_CHILL';
  }
  return 'MILD_WINTER_DRY';
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 3500): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function geocodeCity(query: string): Promise<{ name: string; lat: number; lon: number } | null> {
  const norm = query.trim().toUpperCase().replace(/\s+/g, '_');
  if (KNOWN_CITIES[norm]) {
    return { name: KNOWN_CITIES[norm]!.name, lat: KNOWN_CITIES[norm]!.lat, lon: KNOWN_CITIES[norm]!.lon };
  }
  try {
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=1&language=en&format=json`;
    const data = (await fetchJsonWithTimeout(url, 3000)) as {
      results?: Array<{ name: string; latitude: number; longitude: number }>;
    };
    const first = data.results?.[0];
    if (first) {
      return { name: first.name, lat: first.latitude, lon: first.longitude };
    }
  } catch {
    // Offline fallback handled by caller
  }
  return null;
}

export async function fetchLiveCityWeather(
  cityId: string,
  arrivalDateIso?: string,
): Promise<LiveCityWeather> {
  const normalized = cityId.trim().toUpperCase().replace(/\s+/g, '_');
  const dateIso = arrivalDateIso || new Date().toISOString().slice(0, 10);
  const cacheKey = `${normalized}:${dateIso}`;
  const cached = cityCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  let known = KNOWN_CITIES[normalized];
  let lat = known?.lat;
  let lon = known?.lon;
  let cityName = known?.name || cityId;

  if (lat === undefined || lon === undefined) {
    const geo = await geocodeCity(cityId);
    if (geo) {
      lat = geo.lat;
      lon = geo.lon;
      cityName = geo.name;
    } else {
      const fallback = KNOWN_CITIES.NEW_DELHI!;
      known = fallback;
      lat = fallback.lat;
      lon = fallback.lon;
      cityName = cityId;
    }
  }

  const nowIso = new Date().toISOString();
  try {
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
      `&current=temperature_2m,wind_speed_10m,visibility` +
      `&daily=temperature_2m_min,temperature_2m_max,precipitation_probability_max` +
      `&forecast_days=7&timezone=Asia%2FKolkata`;

    const data = (await fetchJsonWithTimeout(url, 3500)) as {
      current?: { temperature_2m?: number; wind_speed_10m?: number; visibility?: number };
      daily?: {
        time?: string[];
        temperature_2m_min?: number[];
        temperature_2m_max?: number[];
        precipitation_probability_max?: number[];
      };
    };

    const currentTempC = Number(data.current?.temperature_2m ?? known?.replay.temp ?? 12);
    const windSpeedKmh = Number(data.current?.wind_speed_10m ?? known?.replay.wind ?? 8);
    const visibilityMeters = Math.round(Number(data.current?.visibility ?? known?.replay.vis ?? 200));

    const times = data.daily?.time ?? [];
    const idx = Math.max(0, times.indexOf(dateIso));
    const minTempC = Number(data.daily?.temperature_2m_min?.[idx] ?? currentTempC - 4);
    const maxTempC = Number(data.daily?.temperature_2m_max?.[idx] ?? currentTempC + 6);
    const precipProb = Number(data.daily?.precipitation_probability_max?.[idx] ?? 0);

    const value: LiveCityWeather = {
      cityId: normalized,
      cityName,
      arrivalDateIso: dateIso,
      currentTempC: Math.round(currentTempC * 10) / 10,
      minTempC: Math.round(minTempC * 10) / 10,
      maxTempC: Math.round(maxTempC * 10) / 10,
      visibilityMeters,
      windSpeedKmh: Math.round(windSpeedKmh * 10) / 10,
      climateProfile: deriveClimateProfile(minTempC, windSpeedKmh, precipProb),
      dataSource: 'LIVE',
      fetchedAtIso: nowIso,
    };
    cityCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, value });
    return value;
  } catch {
    const r = known?.replay ?? KNOWN_CITIES.NEW_DELHI!.replay;
    const value: LiveCityWeather = {
      cityId: normalized,
      cityName,
      arrivalDateIso: dateIso,
      currentTempC: r.temp,
      minTempC: r.min,
      maxTempC: r.max,
      visibilityMeters: r.vis,
      windSpeedKmh: r.wind,
      climateProfile: r.profile,
      dataSource: 'REPLAY',
      fetchedAtIso: nowIso,
    };
    return value;
  }
}

export async function fetchLiveCorridorVisibility(corridorId: string): Promise<LiveCorridorVisibility> {
  const normalized = corridorId.trim().toUpperCase();
  const cached = corridorCache.get(normalized);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const info = KNOWN_CORRIDORS[normalized] ?? KNOWN_CORRIDORS['GKP-NDLS-NH27']!;
  const nowIso = new Date().toISOString();

  try {
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${info.lat}&longitude=${info.lon}` +
      `&current=temperature_2m,wind_speed_10m,visibility&timezone=Asia%2FKolkata`;
    const data = (await fetchJsonWithTimeout(url, 3500)) as {
      current?: { temperature_2m?: number; wind_speed_10m?: number; visibility?: number };
    };
    const visibilityMeters = Math.round(Number(data.current?.visibility ?? info.replayVis));
    const tempC = Math.round(Number(data.current?.temperature_2m ?? info.replayTemp) * 10) / 10;
    const windSpeedKmh = Math.round(Number(data.current?.wind_speed_10m ?? 8) * 10) / 10;
    const fogAlertActive = visibilityMeters < 50;
    const recommendedDelayShiftMin = visibilityMeters < 50 ? 45 : visibilityMeters < 200 ? 20 : 0;

    const value: LiveCorridorVisibility = {
      corridorId: normalized,
      corridorName: info.name,
      visibilityMeters,
      tempC,
      windSpeedKmh,
      fogAlertActive,
      recommendedDelayShiftMin,
      dataSource: 'LIVE',
      fetchedAtIso: nowIso,
    };
    corridorCache.set(normalized, { expiresAt: Date.now() + CACHE_TTL_MS, value });
    return value;
  } catch {
    return {
      corridorId: normalized,
      corridorName: info.name,
      visibilityMeters: info.replayVis,
      tempC: info.replayTemp,
      windSpeedKmh: 8,
      fogAlertActive: info.replayVis < 50,
      recommendedDelayShiftMin: info.replayVis < 50 ? 45 : 15,
      dataSource: 'REPLAY',
      fetchedAtIso: nowIso,
    };
  }
}
