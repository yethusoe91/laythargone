import type { LiveWeather, SkyPhase } from './protocol.ts';

export const MIN_GAME_WIND = 9;
export const MAX_GAME_WIND = 32;
const TWILIGHT_MIN = 40;

export function gameWind(baseKmh: number, live: LiveWeather | null | undefined): { base: number; swing: number } {
  if (!live) return { base: baseKmh, swing: 4 };
  const base = Math.min(MAX_GAME_WIND, Math.max(MIN_GAME_WIND, live.wind));
  const swing = Math.min(8, Math.max(2, (live.gust - live.wind) / 2));
  return { base, swing };
}

export function skyPhase(now: string, sunrise: string, sunset: string): SkyPhase {
  const mins = (iso: string) => {
    const [h, m] = iso.slice(11, 16).split(':').map(Number);
    return h * 60 + m;
  };
  const t = mins(now);
  const rise = mins(sunrise);
  const set = mins(sunset);
  if (Math.abs(t - rise) <= TWILIGHT_MIN) return 'dawn';
  if (Math.abs(t - set) <= TWILIGHT_MIN) return 'dusk';
  return t > rise && t < set ? 'day' : 'night';
}

export type WeatherKind = 'clear' | 'cloudy' | 'fog' | 'rain' | 'storm';

export function weatherKind(code: number): WeatherKind {
  if (code >= 95) return 'storm';
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
  if (code === 45 || code === 48) return 'fog';
  if (code >= 2) return 'cloudy';
  return 'clear';
}

export function weatherIcon(w: LiveWeather): string {
  const kind = weatherKind(w.code);
  if (kind === 'storm') return '⛈';
  if (kind === 'rain') return '🌧';
  if (kind === 'fog') return '🌫';
  if (w.phase === 'night') return kind === 'cloudy' ? '☁' : '🌙';
  if (kind === 'cloudy') return w.cloud > 70 ? '☁' : '⛅';
  return '☀';
}
