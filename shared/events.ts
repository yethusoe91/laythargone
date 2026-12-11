import type { KitePattern } from './config.ts';

export interface FestivalEvent {
  id: string;
  name: { en: string; my: string; th: string };
  start: string;
  end: string;
  place: string;
  pattern: KitePattern;
  icon: string;
}

export const EVENTS: FestivalEvent[] = [
  {
    id: 'launch',
    name: { en: 'Launch week', my: 'ဖွင့်ပွဲ ရက်သတ္တပတ်', th: 'สัปดาห์เปิดตัว' },
    start: '2026-12-10',
    end: '2026-12-31',
    place: 'kandawgyi',
    pattern: 'fireworks',
    icon: '🎆',
  },
  {
    id: 'thingyan',
    name: { en: 'Thingyan water festival', my: 'သင်္ကြန် ရေပွဲတော်', th: 'เทศกาลน้ำตินจาน' },
    start: '04-13',
    end: '04-17',
    place: 'kandawgyi',
    pattern: 'water',
    icon: '💦',
  },
  {
    id: 'thadingyut',
    name: { en: 'Thadingyut festival of lights', my: 'သီတင်းကျွတ် မီးထွန်းပွဲ', th: 'เทศกาลแสงไฟตะดิงจุ๊' },
    start: '2027-10-13',
    end: '2027-10-17',
    place: 'mandalay',
    pattern: 'lantern',
    icon: '🏮',
  },
  {
    id: 'tazaungdaing',
    name: { en: 'Tazaungdaing fire balloons', my: 'တန်ဆောင်တိုင် မီးပုံးပျံပွဲ', th: 'เทศกาลบอลลูนไฟตาซองได' },
    start: '2027-11-11',
    end: '2027-11-16',
    place: 'taunggyi',
    pattern: 'balloon',
    icon: '🎈',
  },
  {
    id: 'pattayakites',
    name: { en: 'Pattaya Kite on the Beach', my: 'ပတ္တယား ကမ်းခြေ စွန်ပွဲ', th: 'งานว่าวริมหาดพัทยา' },
    start: '02-25',
    end: '03-01',
    place: 'pattaya',
    pattern: 'chula',
    icon: '🪁',
  },
  {
    id: 'chaamkites',
    name: { en: 'Cha-am International Kite Festival', my: 'ချာအမ် နိုင်ငံတကာ စွန်ပွဲ', th: 'เทศกาลว่าวนานาชาติชะอำ' },
    start: '03-20',
    end: '03-23',
    place: 'chaam',
    pattern: 'chula',
    icon: '🪁',
  },
];

function inRange(e: FestivalEvent, d: Date): boolean {
  const iso = d.toISOString().slice(0, 10);
  if (e.start.length === 10) return iso >= e.start && iso <= e.end;
  const md = iso.slice(5);
  return md >= e.start && md <= e.end;
}

export function activeEvent(d = new Date()): FestivalEvent | null {
  return EVENTS.find((e) => inRange(e, d)) ?? null;
}

export const FESTIVAL_PATTERNS: KitePattern[] = [...new Set(EVENTS.map((e) => e.pattern))];
