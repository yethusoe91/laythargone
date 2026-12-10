import { describe, expect, it } from 'vitest';
import { MAX_GAME_WIND, MIN_GAME_WIND, gameWind, skyPhase, weatherKind } from '../shared/weather.ts';
import type { LiveWeather } from '../shared/protocol.ts';

const live = (wind: number, gust: number): LiveWeather => ({ temp: 30, wind, gust, dir: 0, cloud: 20, rain: 0, code: 1, phase: 'day' });

describe('weather', () => {
  it('falls back to the place wind without live data', () => {
    expect(gameWind(16, null)).toEqual({ base: 16, swing: 4 });
  });

  it('keeps live wind inside the playable range', () => {
    expect(gameWind(16, live(2, 4)).base).toBe(MIN_GAME_WIND);
    expect(gameWind(16, live(80, 120)).base).toBe(MAX_GAME_WIND);
    expect(gameWind(16, live(14, 30))).toEqual({ base: 14, swing: 5 });
  });

  it('finds the sky phase from local time', () => {
    expect(skyPhase('2026-12-09T06:30', '2026-12-09T06:22', '2026-12-09T17:32')).toBe('dawn');
    expect(skyPhase('2026-12-09T12:00', '2026-12-09T06:22', '2026-12-09T17:32')).toBe('day');
    expect(skyPhase('2026-12-09T17:50', '2026-12-09T06:22', '2026-12-09T17:32')).toBe('dusk');
    expect(skyPhase('2026-12-09T22:00', '2026-12-09T06:22', '2026-12-09T17:32')).toBe('night');
  });

  it('maps WMO codes', () => {
    expect(weatherKind(0)).toBe('clear');
    expect(weatherKind(3)).toBe('cloudy');
    expect(weatherKind(61)).toBe('rain');
    expect(weatherKind(95)).toBe('storm');
  });
});
