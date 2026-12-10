export type Team = 'blue' | 'red';
export type KiteShape = 'fighter' | 'hexagon' | 'diamond' | 'butterfly' | 'bird' | 'delta' | 'star' | 'heart' | 'fish' | 'crescent' | 'rokkaku' | 'lotus';
export type KitePattern =
  | 'quarters' | 'cross' | 'moon' | 'face' | 'rays' | 'stripes' | 'spots' | 'solid'
  | 'checker' | 'zigzag' | 'peacock' | 'sun' | 'stars' | 'waves' | 'halves' | 'sash'
  | 'fireworks' | 'water' | 'lantern' | 'balloon';
export type Scenery = 'park' | 'jetty' | 'moat' | 'bagan' | 'inle' | 'station' | 'kandawgyi' | 'ubein' | 'beach' | 'karst' | 'kohdoot' | 'thanlwin' | 'cove' | 'snow' | 'balloons';

export interface KiteConfig {
  shape: KiteShape;
  primary: string;
  secondary: string;
  accent: string;
  pattern: KitePattern;
  strength: number;
}

export interface LocationDef {
  id: string;
  name: string;
  nameMy: string;
  area: string;
  city: string;
  lat: number;
  lng: number;
  scenery: Scenery;
  facing: number;
  real?: boolean;
  skyTop: string;
  skyHorizon: string;
  ground: string;
  windBase: number;
  standHeight: number;
  weather: string;
  tempC: number;
}

export const LOCATIONS: LocationDef[] = [
  {
    id: 'pyithu',
    name: 'Pyithu Yin Pyin',
    nameMy: 'ပြည်သူ့ရင်ပြင်',
    area: "People's Square, Yangon",
    city: 'Yangon',
    lat: 16.7979,
    lng: 96.1497,
    scenery: 'park',
    facing: 94,
    real: true,
    skyTop: '#3f72cf',
    skyHorizon: '#f3c9a2',
    ground: '#5d8f3c',
    windBase: 16,
    standHeight: 0,
    weather: 'Sunny',
    tempC: 31,
  },
  {
    id: 'botahtaung',
    name: 'Botahtaung Kanar',
    nameMy: 'ဗိုလ်တထောင် ကမ်းနား',
    area: 'Botahtaung riverside, Yangon',
    city: 'Yangon',
    lat: 16.7697,
    lng: 96.1716,
    scenery: 'jetty',
    facing: 178,
    real: true,
    skyTop: '#3a4f9e',
    skyHorizon: '#f39a68',
    ground: '#77706a',
    windBase: 22,
    standHeight: 0,
    weather: 'Breezy',
    tempC: 29,
  },
  {
    id: 'mandalay',
    name: 'Mandalay Moat',
    nameMy: 'မန္တလေး ကျုံးဘေး',
    area: 'Palace moat, Mandalay',
    city: 'Mandalay',
    lat: 21.9925,
    lng: 96.096,
    scenery: 'moat',
    facing: 18,
    real: true,
    skyTop: '#5a8ad6',
    skyHorizon: '#fbe2ae',
    ground: '#8c7b52',
    windBase: 18,
    standHeight: 0,
    weather: 'Clear',
    tempC: 33,
  },
  {
    id: 'bagan',
    name: 'Bagan Plain',
    nameMy: 'ပုဂံ',
    area: 'Old Bagan temples',
    city: 'Bagan',
    lat: 21.1717,
    lng: 94.8585,
    scenery: 'bagan',
    facing: 305,
    real: true,
    skyTop: '#6a80c6',
    skyHorizon: '#f7b585',
    ground: '#b2875a',
    windBase: 12,
    standHeight: 0,
    weather: 'Dawn haze',
    tempC: 24,
  },
  {
    id: 'inle',
    name: 'Inle Lake',
    nameMy: 'အင်းလေးကန်',
    area: 'Inle Lake, Shan State',
    city: 'Inle',
    lat: 20.55,
    lng: 96.92,
    scenery: 'inle',
    facing: 224,
    real: true,
    skyTop: '#4a96d6',
    skyHorizon: '#d9eef6',
    ground: '#3b7c88',
    windBase: 20,
    standHeight: 0,
    weather: 'Cool',
    tempC: 21,
  },
  {
    id: 'kyimyindaing',
    name: 'Kyimyindaing Station',
    nameMy: 'ကြည့်မြင်တိုင် ဘူတာ',
    area: 'Circular railway, Yangon',
    city: 'Yangon',
    lat: 16.8138,
    lng: 96.1254,
    scenery: 'station',
    facing: 124,
    real: true,
    skyTop: '#4677c9',
    skyHorizon: '#f2c39a',
    ground: '#7d7a63',
    windBase: 15,
    standHeight: 0,
    weather: 'Humid',
    tempC: 30,
  },
  {
    id: 'kandawgyi',
    name: 'Kandawgyi Lake',
    nameMy: 'ကန်တော်ကြီး',
    area: 'Shwedagon view, Yangon',
    city: 'Yangon',
    lat: 16.79,
    lng: 96.16,
    scenery: 'kandawgyi',
    facing: 276,
    real: true,
    skyTop: '#3d6cc4',
    skyHorizon: '#f6c592',
    ground: '#5b8c3e',
    windBase: 14,
    standHeight: 0,
    weather: 'Warm',
    tempC: 30,
  },
  {
    id: 'ubein',
    name: 'U Bein Bridge',
    nameMy: 'ဦးပိန်တံတား',
    area: 'Taungthaman Lake, Amarapura',
    city: 'Amarapura',
    lat: 21.892,
    lng: 96.059,
    scenery: 'ubein',
    facing: 291,
    real: true,
    skyTop: '#5b5fa8',
    skyHorizon: '#f7a25e',
    ground: '#8f9a5a',
    windBase: 15,
    standHeight: 0,
    weather: 'Sunset',
    tempC: 28,
  },
  {
    id: 'ngapali',
    name: 'Ngapali Beach',
    nameMy: 'ငပလီ ကမ်းခြေ',
    area: 'Thandwe, Rakhine',
    city: 'Ngapali',
    lat: 18.411,
    lng: 94.312,
    scenery: 'beach',
    facing: 268,
    real: true,
    skyTop: '#2f86d6',
    skyHorizon: '#cfeefa',
    ground: '#e8d6a8',
    windBase: 24,
    standHeight: 0,
    weather: 'Sea breeze',
    tempC: 29,
  },
  {
    id: 'hpaan',
    name: 'Hpa-An Fields',
    nameMy: 'ဘားအံ လယ်ကွင်း',
    area: 'Mount Zwegabin, Kayin',
    city: 'Hpa-An',
    lat: 16.889,
    lng: 97.634,
    scenery: 'karst',
    facing: 167,
    real: true,
    skyTop: '#4f8fd2',
    skyHorizon: '#e6efd8',
    ground: '#7fb04a',
    windBase: 13,
    standHeight: 0,
    weather: 'Green',
    tempC: 27,
  },
  {
    id: 'kohdoot',
    name: 'Koh Doot Beach',
    nameMy: 'ကော့ဒွတ် ကမ်းခြေ',
    area: 'Ye Township, Mon State',
    city: 'Ye',
    lat: 15.5161,
    lng: 97.7825,
    scenery: 'kohdoot',
    facing: 270,
    real: true,
    skyTop: '#3a7fc9',
    skyHorizon: '#ffd3a1',
    ground: '#d9c48f',
    windBase: 20,
    standHeight: 0,
    weather: 'Sea breeze',
    tempC: 29,
  },
  {
    id: 'mawlamyine',
    name: 'Mawlamyine Strand',
    nameMy: 'မော်လမြိုင် ကမ်းနား',
    area: 'Thanlwin riverside, Mon State',
    city: 'Mawlamyine',
    lat: 16.4905,
    lng: 97.6283,
    scenery: 'thanlwin',
    facing: 346,
    real: true,
    skyTop: '#4a78c4',
    skyHorizon: '#f7b98a',
    ground: '#6f8a4a',
    windBase: 17,
    standHeight: 0,
    weather: 'Warm',
    tempC: 30,
  },
  {
    id: 'dawei',
    name: 'Maungmagan Beach',
    nameMy: 'မောင်းမကန် ကမ်းခြေ',
    area: 'Dawei, Tanintharyi',
    city: 'Dawei',
    lat: 14.1517,
    lng: 98.0947,
    scenery: 'cove',
    facing: 270,
    real: true,
    skyTop: '#2f8ad3',
    skyHorizon: '#d6f0f6',
    ground: '#e6d6a6',
    windBase: 21,
    standHeight: 0,
    weather: 'Sea breeze',
    tempC: 29,
  },
  {
    id: 'putao',
    name: 'Putao Valley',
    nameMy: 'ပူတာအို',
    area: 'Snow peaks, Kachin State',
    city: 'Putao',
    lat: 27.3292,
    lng: 97.4264,
    scenery: 'snow',
    facing: 14,
    real: true,
    skyTop: '#3f7fd6',
    skyHorizon: '#e8f1fb',
    ground: '#6e9e4e',
    windBase: 14,
    standHeight: 0,
    weather: 'Cold',
    tempC: 12,
  },
  {
    id: 'taunggyi',
    name: 'Taunggyi Hills',
    nameMy: 'တောင်ကြီး',
    area: 'Fire balloon hills, Shan State',
    city: 'Taunggyi',
    lat: 20.7892,
    lng: 97.0378,
    scenery: 'balloons',
    facing: 264,
    real: true,
    skyTop: '#2e3f86',
    skyHorizon: '#f6a56b',
    ground: '#6f8f4a',
    windBase: 15,
    standHeight: 0,
    weather: 'Cool',
    tempC: 19,
  },
];

export const SHAPES: KiteShape[] = ['fighter', 'hexagon', 'diamond', 'butterfly', 'bird', 'delta', 'star', 'heart', 'fish', 'crescent', 'rokkaku', 'lotus'];
export const PATTERNS: KitePattern[] = ['quarters', 'cross', 'moon', 'face', 'rays', 'stripes', 'spots', 'solid', 'checker', 'zigzag', 'peacock', 'sun', 'stars', 'waves', 'halves', 'sash', 'fireworks', 'water', 'lantern', 'balloon'];
export const PALETTE = [
  '#ff4f9a', '#1b1b1b', '#f7f4ec', '#0f9d58', '#6a2fc0', '#ffd400',
  '#1565ff', '#ff3d2e', '#ff8a1f', '#25b7d3', '#8bc34a', '#8a5a2b',
];

export const SHAPE_DEFAULTS: Record<KiteShape, KitePattern> = {
  fighter: 'quarters',
  hexagon: 'face',
  diamond: 'solid',
  butterfly: 'spots',
  bird: 'stripes',
  delta: 'rays',
  star: 'quarters',
  heart: 'solid',
  fish: 'stripes',
  crescent: 'moon',
  rokkaku: 'cross',
  lotus: 'rays',
};

export const TEAM_COLORS: Record<Team, string> = { blue: '#2f6bff', red: '#ff3b4a' };

export const DEFAULT_KITE: KiteConfig = {
  shape: 'fighter',
  primary: '#ff4f9a',
  secondary: '#0f9d58',
  accent: '#1b1b1b',
  pattern: 'quarters',
  strength: 3,
};

export const MIN_STRENGTH = 1;
export const MAX_STRENGTH = 5;

export function stringStats(strength: number): { mult: number; maxLine: number } {
  const s = Math.min(MAX_STRENGTH, Math.max(MIN_STRENGTH, Math.round(strength)));
  return { mult: 0.8 + 0.15 * (s - 1), maxLine: 150 - 15 * (s - 1) };
}

export function findLocation(id: string): LocationDef {
  return LOCATIONS.find((l) => l.id === id) ?? LOCATIONS[0];
}

export function sanitizeKite(k: Partial<KiteConfig> | undefined): KiteConfig {
  const hex = /^#[0-9a-fA-F]{6}$/;
  return {
    shape: SHAPES.includes(k?.shape as KiteShape) ? (k!.shape as KiteShape) : DEFAULT_KITE.shape,
    pattern: PATTERNS.includes(k?.pattern as KitePattern) ? (k!.pattern as KitePattern) : DEFAULT_KITE.pattern,
    primary: hex.test(k?.primary ?? '') ? k!.primary! : DEFAULT_KITE.primary,
    secondary: hex.test(k?.secondary ?? '') ? k!.secondary! : DEFAULT_KITE.secondary,
    accent: hex.test(k?.accent ?? '') ? k!.accent! : DEFAULT_KITE.accent,
    strength: Math.min(MAX_STRENGTH, Math.max(MIN_STRENGTH, Math.round(Number(k?.strength) || DEFAULT_KITE.strength))),
  };
}

export const TEAM_SIZES = [1, 2, 3, 4, 5];
export const TARGET_CUTS = [5, 8, 12];
export const DURATIONS = [120, 180, 300];
export const DEFAULT_ROOM = { teamSize: TEAM_SIZES[0], targetCuts: TARGET_CUTS[0], duration: DURATIONS[0], bots: false };
