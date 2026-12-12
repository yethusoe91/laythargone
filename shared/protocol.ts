import type { KiteConfig, Team } from './config.ts';
import type { Vec3 } from './sim.ts';

export type VoiceChannel = 'team' | 'near';

export interface IceServer {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export type BotLevel = 'easy' | 'normal' | 'hard';
export const BOT_LEVELS: BotLevel[] = ['easy', 'normal', 'hard'];

export interface Profile {
  cuts: number;
  matches: number;
  wins: number;
  best: number;
}

export interface LeaderLine {
  name: string;
  cuts: number;
  kite: KiteConfig | null;
}

export type Phase = 'lobby' | 'playing' | 'ended';

export interface RoomSettings {
  location: string;
  teamSize: number;
  targetCuts: number;
  duration: number;
  practice?: boolean;
  solo?: BotLevel;
  quick?: boolean;
  bots: boolean;
}

export interface PlayerInfo {
  id: string;
  name: string;
  team: Team;
  kite: KiteConfig;
  bot: boolean;
  anchor: Vec3;
  maxLine: number;
  away: boolean;
  slot: number;
}

export interface ScoreLine {
  id: string;
  cuts: number;
  points: number;
  streak: number;
}

export interface RoomInfo {
  code: string;
  hostId: string;
  phase: Phase;
  settings: RoomSettings;
  players: PlayerInfo[];
  winner: Team | 'draw' | null;
  facing: number;
}

export type KiteSnap = [
  id: string,
  phi: number,
  theta: number,
  len: number,
  heading: number,
  alive: 0 | 1,
  wear: number,
  pulling: 0 | 1,
  lettingOut: 0 | 1,
  hooked: 0 | 1,
  life: number,
  spinDir: number,
];

export interface Snapshot {
  t: 'snap';
  time: number;
  timeLeft: number;
  wind: number;
  cross?: number;
  scores: { blue: number; red: number };
  kites: KiteSnap[];
  touch: [string, string][];
  board?: ScoreLine[];
}

export interface CutMsg {
  t: 'cut';
  winner: string;
  loser: string;
  at: Vec3;
  streak: number;
  points: number;
}

export type ClientMsg =
  | { t: 'create'; name: string; kite: KiteConfig; settings: RoomSettings; team?: Team; pid?: string }
  | { t: 'join'; code: string; name: string; kite: KiteConfig; team?: Team; pid?: string }
  | { t: 'quick'; name: string; kite: KiteConfig; location: string; pid?: string }
  | { t: 'profile'; pid: string }
  | { t: 'leaderboard'; place: string }
  | { t: 'input'; steer: number; pull: boolean; letOut: boolean }
  | { t: 'state'; life: number; phi: number; theta: number; len: number; heading: number; pulling: boolean; letOut: boolean }
  | { t: 'switch' }
  | { t: 'kite'; kite: KiteConfig }
  | { t: 'bots'; on: boolean }
  | { t: 'place'; location: string }
  | { t: 'start' }
  | { t: 'rematch' }
  | { t: 'leave' }
  | { t: 'resume'; code: string; id: string; token: string }
  | { t: 'ping' }
  | { t: 'ice' }
  | { t: 'voice'; on: boolean }
  | { t: 'rtc'; to: string; data: unknown }
  | { t: 'talk'; on: boolean; channel: VoiceChannel };

export type ServerMsg =
  | { t: 'joined'; you: string; code: string; token: string; solo?: boolean; slot?: number }
  | { t: 'resume-failed' }
  | { t: 'pong' }
  | { t: 'profile'; profile: Profile | null }
  | { t: 'leaderboard'; place: string; week: string; top: LeaderLine[] }
  | { t: 'board'; board: ScoreLine[] }
  | { t: 'ice'; servers: IceServer[] }
  | { t: 'room'; room: RoomInfo }
  | Snapshot
  | CutMsg
  | { t: 'error'; message: string }
  | { t: 'update' }
  | { t: 'voice-peers'; ids: string[] }
  | { t: 'voice-join'; id: string }
  | { t: 'voice-leave'; id: string }
  | { t: 'rtc'; from: string; data: unknown }
  | { t: 'talk'; id: string; on: boolean; channel: VoiceChannel };

export type SkyPhase = 'dawn' | 'day' | 'dusk' | 'night';

export interface LiveWeather {
  temp: number;
  wind: number;
  gust: number;
  dir: number;
  cloud: number;
  rain: number;
  code: number;
  phase: SkyPhase;
}
