import { readFileSync } from 'node:fs';

const file = process.argv[2] || '.data/store.json';
const data = JSON.parse(readFileSync(file, 'utf8'));
const days = Object.keys(data.usage ?? {}).sort().slice(-14);
const pad = (s, n) => String(s).padEnd(n);
console.log(`${pad('day', 12)}${pad('players', 9)}${pad('peak', 6)}${pad('matches', 9)}by mode / top places`);
for (const d of days) {
  const u = data.usage[d];
  const total = Object.values(u.matches).reduce((a, b) => a + b, 0);
  const modes = Object.entries(u.matches).map(([k, v]) => `${k} ${v}`).join(', ');
  const places = Object.entries(u.places).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${k} ${v}`).join(', ');
  console.log(`${pad(d, 12)}${pad(u.players, 9)}${pad(u.peak, 6)}${pad(total, 9)}${modes} | ${places}`);
}
console.log(`\nplayers ever: ${Object.keys(data.profiles ?? {}).length}`);
