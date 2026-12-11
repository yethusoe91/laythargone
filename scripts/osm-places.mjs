import { mkdir, readFile, writeFile } from 'node:fs/promises';

const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
const UA = 'laythargone-scene-builder';

export const PLACES = {
  pyithu: { stand: [16.7988, 96.1432], look: [16.79834, 96.14961], radius: 1500, levels: 3 },
  mandalay: { stand: [21.9817, 96.0961], look: [22.0152, 96.1075], radius: 1100, levels: 2, span: 9000, extra: [{ lat: 22.0152, lon: 96.1075, size: 22, name: 'Mandalay Hill' }] },
  ubein: { stand: [21.8905, 96.0629], look: [21.8928, 96.0560], radius: 1300, levels: 1 },
  botahtaung: { stand: [16.7688, 96.1712], look: [16.745, 96.172], radius: 1200, levels: 4 },
  bagan: { stand: [21.1645, 94.8705], look: [21.1696, 94.8628], radius: 1600, levels: 1, temples: true },
  inle: { stand: [20.6155, 96.9365], look: [20.585, 96.905], radius: 1200, levels: 1, span: 12000 },
  kyimyindaing: { stand: [16.8138, 96.1254], look: [16.79834, 96.14961], radius: 1200, levels: 2, features: [{ kind: 'trains' }] },
  kandawgyi: { stand: [16.7960, 96.1712], look: [16.79834, 96.14961], radius: 1300, levels: 3, features: [{ kind: 'karaweik', lat: 16.7939, lon: 96.1653 }] },
  ngapali: { stand: [18.4065, 94.3140], look: [18.405, 94.27], radius: 1200, levels: 1 },
  hpaan: { stand: [16.8420, 97.6560], look: [16.7856, 97.6697], radius: 1200, levels: 1, span: 14000, features: [{ kind: 'rockpagoda', lat: 16.8326, lon: 97.6589 }, { kind: 'zwegabin', lat: 16.7856, lon: 97.6697 }, { kind: 'karstfield' }] },
  kohdoot: { stand: [15.5161, 97.7700], look: [15.5161, 97.70], radius: 1200, levels: 1 },
  mawlamyine: { stand: [16.4885, 97.6243], look: [16.535, 97.612], radius: 1300, levels: 2, span: 9000, extra: [{ lat: 16.4870, lon: 97.6324, size: 18, name: 'Kyaikthanlan Pagoda' }] },
  dawei: { stand: [14.1380, 98.0950], look: [14.138, 98.05], radius: 1200, levels: 1, span: 9000 },
  putao: { stand: [27.3292, 97.4264], look: [27.6, 97.5], radius: 1200, levels: 1, span: 30000 },
  taunggyi: { stand: [20.7892, 97.0378], look: [20.78, 96.95], radius: 1300, levels: 2, span: 14000, features: [{ kind: 'balloons' }] },
  sanamluang: { stand: [13.7552, 100.4931], look: [13.7516, 100.4925], radius: 1300, levels: 3, features: [{ kind: 'grandpalace', lat: 13.7510, lon: 100.4918 }, { kind: 'prang', lat: 13.7437, lon: 100.4888 }] },
  pattaya: { stand: [12.93484, 100.88126], look: [12.9454, 100.8650], radius: 1300, levels: 6 },
  chaam: { stand: [12.7976, 99.9850], look: [12.7917, 100.0025], radius: 1200, levels: 2 },
  sukhothai: { stand: [17.0172, 99.7062], look: [17.0170, 99.7040], radius: 1400, levels: 1, temples: true, features: [{ kind: 'lotusbud', lat: 17.0170, lon: 99.7040 }] },
  chiangmai: { stand: [18.7877, 98.9942], look: [18.8049, 98.9217], radius: 1300, levels: 2, span: 18000, features: [{ kind: 'doisuthep', lat: 18.8049, lon: 98.9217 }, { kind: 'lanterns' }] },
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function cached(key, make) {
  const file = `.cache/osm/${key}.json`;
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    const value = await make();
    await mkdir('.cache/osm', { recursive: true });
    await writeFile(file, JSON.stringify(value));
    return value;
  }
}

async function overpass(query) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const url = OVERPASS[attempt % OVERPASS.length];
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded' }, body: `data=${encodeURIComponent(query)}` });
      const text = await res.text();
      if (res.ok && text.startsWith('{')) {
        const json = JSON.parse(text);
        if (json.elements?.length) return json;
        console.warn(`overpass ${url} empty result ${json.remark ?? ''}, retrying`);
      } else console.warn(`overpass ${url} ${res.status}, retrying`);
    } catch (e) {
      console.warn(`overpass ${url} ${e.message}, retrying`);
    }
    await sleep(5000 + attempt * 5000);
  }
  throw new Error('overpass failed');
}

async function elevations(points) {
  const out = [];
  for (let i = 0; i < points.length; i += 100) {
    const chunk = points.slice(i, i + 100);
    const url = `https://api.opentopodata.org/v1/srtm90m?locations=${chunk.map((p) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`).join('|')}`;
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(url, { headers: { 'User-Agent': UA } });
      if (res.ok) {
        const json = await res.json();
        out.push(...json.results.map((r) => r.elevation ?? 0));
        break;
      }
      if (attempt > 8) throw new Error(`elevation ${res.status}`);
      await sleep(5000 + attempt * 5000);
    }
    await sleep(1200);
  }
  return out;
}

const bearing = ([la1, lo1], [la2, lo2]) => {
  const r = Math.PI / 180;
  const y = Math.sin((lo2 - lo1) * r) * Math.cos(la2 * r);
  const x = Math.cos(la1 * r) * Math.sin(la2 * r) - Math.sin(la1 * r) * Math.cos(la2 * r) * Math.cos((lo2 - lo1) * r);
  return ((Math.atan2(y, x) / r) + 360) % 360;
};

function projector([lat0, lon0], facing) {
  const kx = Math.cos((lat0 * Math.PI) / 180) * 111320;
  const ky = 110540;
  const f = (facing * Math.PI) / 180;
  return (lat, lon) => {
    const e = (lon - lon0) * kx;
    const n = (lat - lat0) * ky;
    const fwd = e * Math.sin(f) + n * Math.cos(f);
    const right = e * Math.cos(f) - n * Math.sin(f);
    return [Math.round(right * 2) / 2, Math.round(-fwd * 2) / 2];
  };
}

function simplify(pts, tol) {
  if (pts.length < 4) return pts;
  const keep = new Array(pts.length).fill(false);
  keep[0] = keep[pts.length - 1] = true;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let best = -1;
    let dmax = tol;
    const [ax, az] = pts[a];
    const [bx, bz] = pts[b];
    const len = Math.hypot(bx - ax, bz - az) || 1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((bx - ax) * (az - pts[i][1]) - (ax - pts[i][0]) * (bz - az)) / len;
      if (d > dmax) {
        dmax = d;
        best = i;
      }
    }
    if (best > 0) {
      keep[best] = true;
      stack.push([a, best], [best, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

const area = (pts) => Math.abs(pts.reduce((s, [x, z], i) => { const [x2, z2] = pts[(i + 1) % pts.length]; return s + x * z2 - x2 * z; }, 0) / 2);
const centroid = (pts) => pts.reduce(([sx, sz], [x, z]) => [sx + x / pts.length, sz + z / pts.length], [0, 0]);

function heightOf(tags, levels, rng) {
  if (tags.height) return Math.min(120, parseFloat(tags.height) || 6);
  if (tags['building:levels']) return Math.min(40, parseFloat(tags['building:levels']) || 1) * 3.2;
  const lv = Math.max(1, Math.round(levels * (0.5 + rng())));
  return lv * 3.2;
}

function joinRings(ways) {
  const key = (g) => `${g.lat},${g.lon}`;
  const pending = ways.map((w) => [...w]);
  const rings = [];
  while (pending.length) {
    let cur = pending.shift();
    let grew = true;
    while (key(cur[0]) !== key(cur.at(-1)) && grew) {
      grew = false;
      for (let i = 0; i < pending.length; i++) {
        const w = pending[i];
        if (key(w[0]) === key(cur.at(-1))) cur = [...cur, ...w.slice(1)];
        else if (key(w.at(-1)) === key(cur.at(-1))) cur = [...cur, ...[...w].reverse().slice(1)];
        else continue;
        pending.splice(i, 1);
        grew = true;
        break;
      }
    }
    rings.push(cur);
  }
  return rings;
}

export async function buildPlace(id) {
  const cfg = PLACES[id];
  const facing = Math.round(bearing(cfg.stand, cfg.look));
  const proj = projector(cfg.stand, facing);
  const [lat, lon] = cfg.stand;
  const r = cfg.radius;
  const far = r * 2.5;
  const q = `[out:json][timeout:180];
(
  way[building](around:${r},${lat},${lon});
  way[natural=water](around:${far},${lat},${lon});
  relation[natural=water](around:${far},${lat},${lon});
  way[waterway~"river|canal|moat"](around:${far},${lat},${lon});
  way[leisure~"park|garden|pitch"](around:${r},${lat},${lon});
  way[landuse~"grass|forest|farmland|meadow|recreation_ground"](around:${r},${lat},${lon});
  way[natural~"wood|scrub"](around:${r},${lat},${lon});
  nwr[man_made=stupa](around:${far},${lat},${lon});
  nwr[building~"pagoda|temple|stupa"](around:${far},${lat},${lon});
  way[bridge][highway](around:${far},${lat},${lon});
  way[historic=city_wall](around:${far},${lat},${lon});
  way[barrier=city_wall](around:${far},${lat},${lon});
  way[natural=coastline](around:${Math.max(far, 6000)},${lat},${lon});
  way[railway=rail](around:${far},${lat},${lon});
);
out geom;`;
  const data = await cached(`${id}-${lat}-${lon}-${r}`, () => overpass(q));
  let seed = 7;
  const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const ring = (geom, tol = 1) => {
    const pts = geom.map((g) => proj(g.lat, g.lon));
    const closed = pts.length > 3 && pts[0][0] === pts.at(-1)[0] && pts[0][1] === pts.at(-1)[1];
    if (!closed) return simplify(pts, tol);
    const open = pts.slice(0, -1);
    let k = 0;
    open.forEach(([x, z], i) => {
      if (Math.hypot(x - open[0][0], z - open[0][1]) > Math.hypot(open[k][0] - open[0][0], open[k][1] - open[0][1])) k = i;
    });
    return [...simplify(open.slice(0, k + 1), tol), ...simplify([...open.slice(k), open[0]], tol).slice(1, -1)];
  };
  const out = { id, facing, stand: cfg.stand, buildings: [], water: [], rivers: [], green: [], stupas: [], bridges: [], walls: [], rails: [], features: [], terrain: null };
  const coast = [];
  const outerWays = (rel) => (rel.members || []).filter((m) => m.role === 'outer' && m.geometry).map((m) => m.geometry);
  for (const e of data.elements) {
    const t = e.tags || {};
    const geoms = e.type === 'relation' ? outerWays(e) : e.geometry ? [e.geometry] : [];
    const temple = cfg.temples && t.building && (t.amenity === 'place_of_worship' || t.historic === 'ruins' || t.ruins === 'temple' || t.building === 'temple' || t.building === 'ruins');
    const worship = temple || t.man_made === 'stupa' || /pagoda|stupa/.test(t.building || '');
    if (worship) {
      const g = e.type === 'node' ? [proj(e.lat, e.lon)] : geoms[0] ? ring(geoms[0]) : null;
      if (!g) continue;
      const [x, z] = g.length > 1 ? centroid(g) : g[0];
      const a = g.length > 2 ? area(g) : 30;
      out.stupas.push({ x, z, size: Math.round(Math.sqrt(a) * 10) / 10, height: t.height ? parseFloat(t.height) : null, name: t['name:en'] || t.name || '', style: temple ? 'temple' : 'stupa' });
      continue;
    }
    if (t.building) {
      const g = geoms[0] && ring(geoms[0], 0.8);
      if (!g || g.length < 3) continue;
      const a = area(g);
      const [cx, cz] = centroid(g);
      if (a < 15 || Math.hypot(cx, cz) < 60 || (cz < 0 && cz > -180 && Math.abs(cx) < 140)) continue;
      out.buildings.push({ p: g.flat(), h: Math.round(heightOf(t, cfg.levels, rng) * 10) / 10 });
      continue;
    }
    if (t.natural === 'water') {
      const holes = e.type === 'relation' ? joinRings((e.members || []).filter((m) => m.role === 'inner' && m.geometry).map((m) => m.geometry)).map((g) => ring(g, 2)).filter((g) => g.length >= 3) : [];
      const outers = e.type === 'relation' ? joinRings(geoms) : geoms;
      for (const geom of outers) {
        const g = ring(geom, 2);
        if (g.length >= 3 && area(g) > 50) out.water.push({ p: g.flat(), holes: holes.map((h) => h.flat()), name: t['name:en'] || t.name || t.water || '' });
      }
      continue;
    }
    if (t.waterway) {
      const g = geoms[0] && ring(geoms[0], 2);
      if (g) out.rivers.push({ p: g.flat(), w: parseFloat(t.width) || (t.waterway === 'river' ? 40 : 10) });
      continue;
    }
    if (t.bridge && t.highway) {
      const g = geoms[0] && ring(geoms[0], 0.5);
      if (g && g.length >= 2) out.bridges.push({ p: g.flat(), kind: t.highway, name: t['name:en'] || t.name || '' });
      continue;
    }
    if (t.natural === 'coastline') {
      if (geoms[0]) coast.push(geoms[0]);
      continue;
    }
    if (t.railway === 'rail') {
      const g = geoms[0] && ring(geoms[0], 1);
      if (g && g.length >= 2) out.rails.push(g.flat());
      continue;
    }
    if (t.historic === 'city_wall' || t.barrier === 'city_wall') {
      const g = geoms[0] && ring(geoms[0], 1);
      if (g) out.walls.push(g.flat());
      continue;
    }
    for (const geom of geoms) {
      const g = ring(geom, 2);
      if (g.length >= 3 && area(g) > 200) out.green.push({ p: g.flat(), kind: t.natural === 'wood' || t.landuse === 'forest' ? 'wood' : 'grass' });
    }
  }
  const centreDist = (b) => {
    let sx = 0;
    let sz = 0;
    for (let i = 0; i < b.p.length; i += 2) {
      sx += b.p[i];
      sz += b.p[i + 1];
    }
    return Math.hypot(sx, sz) / (b.p.length / 2);
  };
  out.buildings = out.buildings.map((b) => [b, centreDist(b)]).sort((a, b) => a[1] - b[1]).slice(0, 2600).map(([b]) => b);
  for (const chain of joinRings(coast)) {
    const pts = chain.map((g) => proj(g.lat, g.lon));
    if (pts.length < 2) continue;
    const closed = pts.length > 3 && pts[0][0] === pts.at(-1)[0] && pts[0][1] === pts.at(-1)[1];
    if (closed) continue;
    const [ax, az] = pts[0];
    const [bx, bz] = pts.at(-1);
    const len = Math.hypot(bx - ax, bz - az) || 1;
    const rx = -(bz - az) / len;
    const rz = (bx - ax) / len;
    const far2 = 40000;
    const sea = [...simplify(pts, 3), [bx + rx * far2 + (bx - ax) / len * far2, bz + rz * far2 + (bz - az) / len * far2], [ax + rx * far2 - (bx - ax) / len * far2, az + rz * far2 - (bz - az) / len * far2]];
    out.water.push({ p: sea.flat(), holes: [], name: 'sea' });
  }
  for (const f of cfg.features ?? []) {
    const [fx, fz] = f.lat ? proj(f.lat, f.lon) : [0, 0];
    out.features.push({ kind: f.kind, x: fx, z: fz });
  }
  for (const x of cfg.extra ?? []) {
    const [ex, ez] = proj(x.lat, x.lon);
    out.stupas.push({ x: ex, z: ez, size: x.size, height: null, name: x.name });
  }
  const n = 33;
  const span = cfg.span ?? 6000;
  const grid = [];
  const kx = Math.cos((lat * Math.PI) / 180) * 111320;
  const f = (facing * Math.PI) / 180;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const gx = -span / 2 + (span * i) / (n - 1);
      const gz = -span / 2 + (span * j) / (n - 1);
      const fwd = -gz;
      const e = gx * Math.cos(f) + fwd * Math.sin(f);
      const nn = -gx * Math.sin(f) + fwd * Math.cos(f);
      grid.push([lat + nn / 110540, lon + e / kx]);
    }
  }
  const ele = await cached(`${id}-ele-${lat}-${lon}-${facing}-${n}`, () => elevations(grid));
  const base = ele[Math.floor(n / 2) * n + Math.floor(n / 2)];
  out.terrain = { n, span, h: ele.map((v) => Math.round((v - base) * 10) / 10) };
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await mkdir('client/public/places', { recursive: true });
  for (const id of process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(PLACES)) {
    const place = await buildPlace(id);
    const json = JSON.stringify(place);
    await writeFile(`client/public/places/${id}.json`, json);
    console.log(`${id}: facing ${place.facing}°, ${place.buildings.length} buildings, ${place.water.length} water, ${place.rivers.length} rivers, ${place.green.length} green, ${place.stupas.length} stupas, ${place.bridges.length} bridges, ${place.walls.length} walls, terrain ${Math.min(...place.terrain.h)}..${Math.max(...place.terrain.h)} m, ${(json.length / 1024).toFixed(0)} KB`);
    await sleep(8000);
  }
}
