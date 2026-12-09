import { LOCATIONS } from '../shared/config.ts';
import type { LiveWeather } from '../shared/protocol.ts';
import { skyPhase } from '../shared/weather.ts';

const REFRESH_MS = 10 * 60 * 1000;
const STALE_MS = 45 * 60 * 1000;
const TIMEOUT_MS = 8000;
const API = 'https://api.open-meteo.com/v1/forecast';

interface OpenMeteo {
  current: {
    time: string;
    temperature_2m: number;
    wind_speed_10m: number;
    wind_gusts_10m: number;
    wind_direction_10m: number;
    cloud_cover: number;
    precipitation: number;
    weather_code: number;
  };
  daily: { sunrise: string[]; sunset: string[] };
}

let cache: Record<string, LiveWeather> = {};
let fetchedAt = 0;

export function liveWeather(id: string): LiveWeather | null {
  if (Date.now() - fetchedAt > STALE_MS) return null;
  return cache[id] ?? null;
}

export function allWeather(): Record<string, LiveWeather> {
  return Date.now() - fetchedAt > STALE_MS ? {} : cache;
}

async function refresh(): Promise<void> {
  const params = new URLSearchParams({
    latitude: LOCATIONS.map((l) => l.lat).join(','),
    longitude: LOCATIONS.map((l) => l.lng).join(','),
    current: 'temperature_2m,wind_speed_10m,wind_gusts_10m,wind_direction_10m,cloud_cover,precipitation,weather_code',
    daily: 'sunrise,sunset',
    forecast_days: '1',
    timezone: 'auto',
  });
  const res = await fetch(`${API}?${params}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`weather ${res.status}`);
  const body = (await res.json()) as OpenMeteo | OpenMeteo[];
  const list = Array.isArray(body) ? body : [body];
  const next: Record<string, LiveWeather> = {};
  LOCATIONS.forEach((loc, i) => {
    const d = list[i];
    if (!d?.current) return;
    const c = d.current;
    next[loc.id] = {
      temp: Math.round(c.temperature_2m),
      wind: Math.round(c.wind_speed_10m),
      gust: Math.round(c.wind_gusts_10m),
      dir: Math.round(c.wind_direction_10m),
      cloud: Math.round(c.cloud_cover),
      rain: c.precipitation,
      code: c.weather_code,
      phase: skyPhase(c.time, d.daily.sunrise[0], d.daily.sunset[0]),
    };
  });
  cache = next;
  fetchedAt = Date.now();
}

export function startWeather(): void {
  const run = () => refresh().catch((e) => console.warn('weather refresh failed:', (e as Error).message));
  void run();
  setInterval(run, REFRESH_MS).unref();
}
