// Race Venue Dossier FS Speed – sync from monday and FIS (GitHub Action, see .github/workflows/monday-sync.yml).
// Sources:
//   - monday «RVD Sync FS Speed» (event content: files, links, videos, notes, athletes at start)
//   - monday «Sport Science Support» (FEA staff per event; only Sport = Freestyle)
//   - monday doc «Gegenhangkamera» (only the «Venues …» sections for freestyle speed, not alpine)
//   - FIS calendar and results: Snowboard Cross, Snowboard Alpine (PGS/PSL), Ski Cross
// Output: data/live.enc (encrypted), data/live.sha, data/cal.json (public FIS calendar), monasset/<id>.enc.
// Secrets: MONDAY_TOKEN, RVD_PASS.
import fs from 'node:fs';
import crypto from 'node:crypto';
import zlib from 'node:zlib';

const TOKEN = process.env.MONDAY_TOKEN, PASS = process.env.RVD_PASS;
if (!TOKEN || !PASS) { console.log('Secrets MONDAY_TOKEN und RVD_PASS fehlen noch – Abgleich übersprungen.'); process.exit(0); }
if (!fs.existsSync('key.json')) { console.log('key.json fehlt noch (entsteht im Schritt «Schlüssel und Eventdaten»).'); process.exit(0); }
const TEST = (process.env.FIS_TEST || '').trim();

const RVD = 18443769724, RVD_SUB = 18443769727;            // «RVD Sync FS Speed»
const EINSATZ = 18385700928;                               // «Sport Science Support 26/27»
const GH_DOC = 18021250984;                                // monday doc «Gegenhangkamera» (object id)

async function gql(query, variables, version = '2024-10') {
  const r = await fetch('https://api.monday.com/v2', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: TOKEN, 'API-Version': version },
    body: JSON.stringify({ query, variables }),
  });
  const j = await r.json();
  if (!r.ok || j.errors) throw new Error(JSON.stringify(j.errors || j).slice(0, 500));
  return j.data;
}
async function board(id, cols) {
  const items = [];
  const F = 'cursor items{ id name url group{title} column_values(ids:$cols){ id text } }';
  let d = await gql(`query($id:[ID!],$cols:[String!]){ boards(ids:$id){ items_page(limit:500){ ${F} } } }`, { id: [id], cols });
  let page = d.boards[0].items_page;
  for (;;) {
    for (const it of page.items) { const cv = {}; for (const c of it.column_values) cv[c.id] = c.text || null; items.push({ id: it.id, name: it.name, url: it.url, group: it.group, column_values: cv }); }
    if (!page.cursor) break;
    d = await gql(`query($c:String!,$cols:[String!]){ next_items_page(limit:500,cursor:$c){ ${F} } }`, { c: page.cursor, cols });
    page = d.next_items_page;
  }
  return items;
}

// ───────────── FIS ─────────────
const UA = { 'User-Agent': 'Swiss-Ski FEA Race Venue Dossier (internal; contact via swiss-ski.ch)', 'Accept-Language': 'en' };
let ROBOTS = null;
async function robotsOk(path) {   // robots.txt (RFC 9309), group «*», longest rule wins
  if (!ROBOTS) {
    const r = await fetch('https://www.fis-ski.com/robots.txt', { headers: UA });
    ROBOTS = { ok: r.ok, rules: [] };
    if (r.ok) {
      let agents = [], inRules = false;
      for (const raw of (await r.text()).split(/\r?\n/)) {
        const l = raw.replace(/#.*$/, ''), m = l.match(/^\s*([A-Za-z-]+)\s*:\s*(.*)$/); if (!m) continue;
        const k = m[1].toLowerCase(), v = m[2].trim();
        if (k === 'user-agent') { if (inRules) { agents = []; inRules = false; } agents.push(v.toLowerCase()); }
        else if (k === 'allow' || k === 'disallow') { inRules = true; if (agents.includes('*') && v) ROBOTS.rules.push([k, v]); }
      }
    }
  }
  if (!ROBOTS.ok) return true;
  const hit = pat => new RegExp('^' + pat.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$')).test(path);
  let best = null;
  for (const [k, v] of ROBOTS.rules) if (hit(v) && (!best || v.length > best[1].length || (v.length === best[1].length && k === 'allow'))) best = [k, v];
  return !best || best[0] === 'allow';
}
const ent = s => s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
const strip = s => ent(s.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const sleep = ms => new Promise(r => setTimeout(r, ms));
// Discipline names on FIS pages → codes (order matters: team and «parallel» variants first)
const DISCS = [['Snowboard Cross Team', 'SBXT'], ['Ski Cross Team', 'SXT'], ['Team Snowboard Cross', 'SBXT'], ['Team Ski Cross', 'SXT'], ['Parallel Team', 'PT'], ['Team Parallel', 'PT'],
  ['Snowboard Cross', 'SBX'], ['Ski Cross', 'SX'], ['Parallel Giant Slalom', 'PGS'], ['Parallel Slalom', 'PSL'], ['Giant Slalom', 'PGS'], ['Slalom', 'PSL'],
  ['\\bSBX\\b', 'SBX'], ['\\bSX\\b', 'SX'], ['\\bPGS\\b', 'PGS'], ['\\bPSL\\b', 'PSL']];
const discOf = t => (DISCS.find(x => new RegExp(x[0], 'i').test(t)) || [])[1] || '';
// FIS sectors: calendar path, calendar filters and the disciplines we follow.
// Only Snowboard Alpine (PGS, PSL), Snowboard Cross and Ski Cross – no halfpipe, slopestyle, big air, moguls, aerials.
const SECTORS = [
  { sec: 'SB', path: 'snowboard', cal: ['SBX', 'PGS', 'PSL'], discs: ['SBX', 'PGS', 'PSL', 'SBXT', 'PT'] },
  { sec: 'FS', path: 'freestyle-freeski/freeski', cal: ['SX'], discs: ['SX', 'SXT'] },
];
async function calEvent(eid, season, sec) {
  const eh = await (await fetch(`https://www.fis-ski.com/DB/general/event-details.html?sectorcode=${sec.sec}&eventid=${eid}&seasoncode=${season}`, { headers: UA })).text();
  const head = strip((eh.match(/<h1[\s\S]*?<\/h1>/) || [''])[0]), nat = (head.match(/\(([A-Z]{3})\)/) || [])[1] || '', place = head.replace(/\s*\([A-Z]{3}\).*$/, '').trim();
  const re = new RegExp(`results\\.html\\?sectorcode=${sec.sec}(?:&amp;|&)raceid=(\\d+)`, 'g');
  const pos = [...eh.matchAll(re)].map(x => [x.index, x[1]]);
  const order = []; for (const [, r] of pos) if (!order.includes(r)) order.push(r);
  const races = [];
  for (const rid of order) {
    const st = pos.find(x => x[1] === rid)[0], nx = pos.find(x => x[0] > st && x[1] !== rid), seg = eh.slice(Math.max(0, eh.lastIndexOf('table-row', st)), nx ? nx[0] : st + 6000);
    const txt = strip(seg), d = (seg.match(/data-date="(\d{4}-\d\d-\d\d)"/) || [])[1] || '';
    let disc = discOf(txt);
    if (/Qualif/i.test(txt) && disc) disc += 'Q';
    if (!sec.discs.includes(disc.replace(/Q$/, ''))) continue;
    const g = /\bWomen\b|\bLadies\b|\bW\b/.test(txt) ? 'W' : /\bMen\b|\bM\b/.test(txt) ? 'M' : /Mixed|Team/.test(txt) ? 'A' : '';
    const cx = (txt.match(/\b(\d{4})\b/) || [])[1] || '';
    let tm = [...txt.matchAll(/\b(?:1st|2nd|3rd)\s+(\d{1,2}:\d\d)/g)].map(x => x[1]);
    if (!tm.length) { const m1 = txt.match(/\b\d{1,2}\s+[A-Z][a-z]{2}\s+(\d{1,2}:\d\d)\b/); if (m1) tm = [m1[1]]; }
    races.push({ id: +rid, d, cx, disc, g, x: /title="Cancelled"/.test(seg) ? 1 : 0, ...(tm.length ? { tm } : {}), t: txt.slice(0, 160) });
  }
  return { eid: +eid, sec: sec.sec, place, nat, races };
}
const SEASON = (() => { const n = new Date(); return n.getUTCMonth() >= 6 ? n.getUTCFullYear() + 1 : n.getUTCFullYear(); })();
async function calSync(test, season = SEASON) {
  const evs = [];
  const calIds = async (sec, cat, dc) => {
    const html = await (await fetch(`https://www.fis-ski.com/DB/${sec.path}/calendar-results.html?eventselection=&place=&sectorcode=${sec.sec}&seasoncode=${season}&categorycode=${cat}&disciplinecode=${dc}&gendercode=&racedate=&racecodex=&nationcode=&seasonmonth=X-${season}&saveselection=-1&seasonselection=`, { headers: UA })).text();
    return [...new Set([...html.matchAll(/eventid=(\d+)/g)].map(x => x[1]))];
  };
  for (const sec of SECTORS) for (const cat of ['WC', 'WSC', 'OWG']) {
    // calendar filtered by discipline (fewer event pages to read); events without our disciplines are dropped in calEvent
    let ids = [];
    for (const dc of sec.cal) { await sleep(400); ids.push(...await calIds(sec, cat, dc)); }
    ids = [...new Set(ids)];
    if (!ids.length && cat === 'WC') { console.log('FIS-Kalender ' + sec.sec + ': Filter nach Disziplin ergab nichts, lese ungefiltert'); ids = await calIds(sec, cat, ''); }
    for (const eid of (test ? ids.slice(0, 3) : ids)) {
      if (evs.some(e => e.eid === +eid && e.sec === sec.sec)) continue;
      await sleep(700);
      const e = await calEvent(eid, season, sec).catch(() => null);
      if (e && e.races.length) { e.cat = cat; evs.push(e); }
    }
  }
  return { season, evs };
}
if (TEST === 'cal') {
  const N = m => console.log('::notice title=FIS-Kalender::' + m.slice(0, 3800));
  const c = await calSync(true);
  for (const e of c.evs) N(e.sec + ' ' + e.cat + ' ' + e.eid + ' ' + e.place + ' (' + e.nat + '): ' + e.races.map(r => r.id + ' ' + r.d + ' ' + r.cx + ' ' + r.disc + ' ' + r.g + (r.tm ? ' ' + r.tm.join('/') : '') + (r.x ? ' ABGESAGT' : '')).join(' | '));
  if (!c.evs.length) N('nichts erkannt – FIS-Seiten anders aufgebaut als erwartet');
  else N('Rohtext erstes Rennen: ' + ((c.evs[0] || {}).races || [{}])[0].t);
  process.exit(0);
}
function parseRows(html) {
  const rows = [];
  const re = /<a[^>]*class="[^"]*table-row[^"]*"[^>]*>([\s\S]*?)<\/a>/g; let m;
  while ((m = re.exec(html))) {
    const inner = m[1];
    const nat = (inner.match(/country__name-short[^>]*>\s*([A-Z]{3})\s*</) || [])[1] || '';
    const cells = [...inner.matchAll(/<div[^>]*class="([^"]*)"[^>]*>([^<]*)<\/div>/g)].map(c => ({ c: c[1], t: ent(c[2]).trim() })).filter(c => c.t);
    const name = (cells.find(c => /justify-left/.test(c.c) && /[A-Za-z]{2}/.test(c.t) && !/^\d/.test(c.t)) || {}).t || '';
    if (!name || !nat) continue;
    const nums = cells.map(c => c.t);
    const rk = /^\d+$/.test(nums[0]) && /bold|pr-1/.test(cells[0].c) ? +nums[0] : null;
    const times = nums.filter(t => /^(\d+:)?\d{1,2}\.\d\d$/.test(t));
    const diff = nums.find(t => /^\+\d/.test(t)) || '';
    const bc = cells.find(c => /justify-center/.test(c.c) && /^\d{1,3}$/.test(c.t));
    rows.push({ n: name, nat, rk, t: times[times.length - 1] || '', diff, bib: bc ? +bc.t : /^\d{1,3}$/.test(nums[1] || '') ? +nums[1] : null, c: nums });
  }
  return rows;
}
// column labels of the results table (text before the first row)
function headCells(html) {
  const i = html.search(/<a[^>]*class="[^"]*table-row/); if (i < 0) return [];
  const h = html.slice(Math.max(0, i - 6000), i), j = h.lastIndexOf('table__head');
  return j < 0 ? [] : [...h.slice(j).matchAll(/<div[^>]*>([^<]+)<\/div>/g)].map(x => ent(x[1]).trim()).filter(Boolean).slice(0, 30);
}
// previous live data (decrypted), so stored FIS results and Gegenhangkamera positions survive a sync
function prevLive() {
  try {
    const kj = JSON.parse(fs.readFileSync('key.json', 'utf8')), kk = crypto.pbkdf2Sync(PASS, Buffer.from(kj.salt, 'base64'), kj.iter, 32, 'sha256');
    const b = fs.readFileSync('data/live.enc'), d = crypto.createDecipheriv('aes-256-gcm', kk, b.subarray(0, 12)); d.setAuthTag(b.subarray(b.length - 16));
    return JSON.parse(Buffer.concat([d.update(b.subarray(12, b.length - 16)), d.final()]).toString());
  } catch (e) { return {}; }
}

// Full results archive (data/res.gz.enc, encrypted): every race with the whole field, kept for good.
// { v, ev: { '<season>-<eid>': {season, eid, sec, place, nat, cat} }, races: { rid: {did, d, g, disc, q, kind, ti, hd, n, rows, at} } }
const RES_V = 2;
function readRes() {
  try {
    const kj = JSON.parse(fs.readFileSync('key.json', 'utf8')), kk = crypto.pbkdf2Sync(PASS, Buffer.from(kj.salt, 'base64'), kj.iter, 32, 'sha256');
    const b = fs.readFileSync('data/res.gz.enc'), d = crypto.createDecipheriv('aes-256-gcm', kk, b.subarray(0, 12)); d.setAuthTag(b.subarray(b.length - 16));
    return JSON.parse(zlib.gunzipSync(Buffer.concat([d.update(b.subarray(12, b.length - 16)), d.final()])).toString());
  } catch (e) { return null; }
}
async function fisSync(rvdItems, cals, RES) {
  const today = new Date(), day = d => new Date(d + 'T12:00:00Z'), tday = today.toISOString().slice(0, 10);
  const done = new Set(Object.values(RES.races).filter(r => r.v === RES_V && (r.kind === 'res' || (r.at && r.d && r.at > r.d))).map(r => r.did));   // results, or fetched after the race day
  const BACKFILL = 14; let bf = 0;
  const secOf = {};
  // all events of the FIS calendars (this season and the archive seasons), per gender
  const cands = [];
  for (const cal of cals) for (const e of cal.evs || []) {
    secOf[cal.season + '-' + e.eid] = e.sec;
    RES.ev[cal.season + '-' + e.eid] = { season: cal.season, eid: e.eid, sec: e.sec, place: e.place, nat: e.nat, cat: e.cat };
    for (const g of ['M', 'W']) {
      const ds = e.races.filter(r => (r.g === g || r.g === 'A') && r.d && !r.x).map(r => r.d).sort();
      if (ds.length) cands.push({ did: cal.season + '-' + e.eid + '-' + g, span: ds[0] + ' - ' + ds[ds.length - 1], end: ds[ds.length - 1] });
    }
  }
  for (const p of rvdItems) if (p.did && !cands.some(c => c.did === p.did)) cands.push({ did: p.did, span: p.span, end: (p.span || '').slice(-10) });
  cands.sort((a, b) => (b.end || '').localeCompare(a.end || ''));   // most recent first
  const near = cands.filter(p => {
    if (TEST) return p.did === TEST;
    const m = (p.span || '').match(/(\d{4}-\d\d-\d\d)\s*-\s*(\d{4}-\d\d-\d\d)/); if (!m || !/^\d{4}-\d+-[MW]$/.test(p.did || '')) return false;
    if ((day(m[1]) - today) / 864e5 <= 2 && (today - day(m[2])) / 864e5 <= 2) return true;
    // finished event without stored results: fetch once, a few per run (archive fills up over several runs)
    return day(m[2]) < today && !done.has(p.did) && bf++ < BACKFILL;
  });
  if (!near.length) { console.log('FIS: keine Events in der Nähe'); return; }
  if (!(await robotsOk('/DB/general/'))) { console.log('FIS: robots.txt erlaubt den Abruf nicht'); return; }
  let nNew = 0;
  for (const p of near) try {
    const [season, eid] = p.did.split('-'), sc = secOf[season + '-' + eid] || 'SB';
    const eh = await (await fetch(`https://www.fis-ski.com/DB/general/event-details.html?sectorcode=${sc}&eventid=${eid}&seasoncode=${season}`, { headers: UA })).text();
    const ids = [...new Set([...eh.matchAll(/raceid=(\d+)/g)].map(x => x[1]))];
    const rowInfo = rid => [...eh.matchAll(new RegExp('<a[^>]*raceid=' + rid + '[^0-9][^>]*>([\\s\\S]*?)</a>', 'g'))].map(x => strip(x[1])).filter(Boolean).join(' ');
    const wantG = p.did.slice(-1);
    for (const rid of ids) {
      const info = rowInfo(rid);
      const ig = /\bWomen\b|\bLadies\b|\bW\b/.test(info) ? 'W' : /\bMen\b|\bM\b/.test(info) ? 'M' : '';
      if (ig && ig !== wantG) continue;
      const disc = discOf(info);
      if (!disc) continue;
      await sleep(800);
      const html = await (await fetch(`https://www.fis-ski.com/DB/general/results.html?sectorcode=${sc}&raceid=${rid}`, { headers: UA })).text();
      const dm = info.match(/\b(\d{4}-\d\d-\d\d)\b/) || (html.match(/data-date="(\d{4}-\d\d-\d\d)"/) || []);
      const d = dm[1] || '';
      const rows = parseRows(html);
      // cross/parallel results often have no times: ranked rows on a past race day count as results
      const ranked = rows.some(r => r.rk) && (rows.some(r => r.t) || (d && d < tday && !/start\s*list/i.test(strip(html).slice(0, 4000))));
      const kind = rows.length ? (ranked ? 'res' : 'start') : 'none';
      if (kind === 'start') rows.forEach(r => { r.bib = r.bib || r.rk; r.rk = null; });
      const prev = RES.races[rid];
      if (prev && prev.kind === 'res' && kind !== 'res') continue;   // never replace a result by less
      const ti = strip((html.match(/<h1[\s\S]*?<\/h1>/) || [''])[0]) + ' · ' + info;
      RES.races[rid] = { v: RES_V, did: p.did, d, g: wantG, disc, q: /Qualif/i.test(info) ? 1 : 0, kind, ti: ti.slice(0, 200), hd: headCells(html), n: rows.length, rows, at: tday };
      nNew++;
      console.log(['FIS', p.did, rid, disc, wantG, d, kind, rows.length, 'Zeilen'].join(' ') + (TEST ? ' · ' + JSON.stringify({ hd: RES.races[rid].hd, r1: rows[0], ti }).slice(0, 1500) : ''));
    }
  } catch (e) { console.log('FIS ' + p.did + ' übersprungen: ' + String(e).slice(0, 120)); }
  console.log('FIS-Archiv: ' + nNew + ' Rennen neu, ' + Object.keys(RES.races).length + ' gesamt');
}
// result time of a row from its cells: rank, bib, FIS code, name, year, result, and in finals FIS points and WC points
// (reading by position, so FIS points are not taken for a time when a starter has none)
function rowTime(x, q, hasPts) {
  const c = x.c; if (!c) return x.t || '';
  const i = c.indexOf(x.n); if (i < 0) return '';
  const t = c.slice(i + 1); if (t.length && /^\d{4}$/.test(t[0])) t.shift();
  if (!q && hasPts) { if (t.length && /^\d+$/.test(t[t.length - 1])) t.pop(); if (t.length && /^\d+\.\d\d$/.test(t[t.length - 1])) t.pop(); }
  return t[0] && /^(\d+:)?\d{1,2}\.\d\d$/.test(t[0]) ? t[0] : '';
}
// light copy for the event pages (data/live.enc): this season, SUI rows and the podium
function fisLight(RES) {
  const o = {};
  for (const [rid, r] of Object.entries(RES.races)) {
    if (!String(r.did).startsWith(SEASON + '-')) continue;
    const hasPts = !r.q && r.rows.some(x => { const c = x.c || [], i = c.indexOf(x.n); return i >= 0 && c.length - i - 1 >= 3; });
    o[rid] = { did: r.did, d: r.d, g: r.g, disc: r.disc, q: r.q, kind: r.kind, n: r.n, pdf: '', rows: r.rows.filter(x => x.nat === 'SUI' || (x.rk && x.rk <= 3)).map(({ c, ...x }) => ({ ...x, t: rowTime({ ...x, c }, r.q, hasPts) })) };
  }
  return o;
}

// ── FIS calendar (data/cal.json), at most once per 20 h; race days every run ──
let cal = null; try { cal = JSON.parse(fs.readFileSync('data/cal.json', 'utf8')); } catch (e) {}
if (!TEST) {
  try {
    if (!cal || Date.now() - Date.parse(cal.at) > 20 * 3600e3 || (!cal.evs.some(e => e.sec === 'FS') && Date.now() - Date.parse(cal.at) > 3600e3)) {
      if (await robotsOk('/DB/')) {
        const c = await calSync(false), nr = c.evs.reduce((n, e) => n + e.races.length, 0);
        if (c.evs.length >= 3 && nr >= 6) { cal = { at: new Date().toISOString(), season: c.season, evs: c.evs.map(e => ({ ...e, races: e.races.map(({ t, ...r }) => r) })) }; fs.mkdirSync('data', { recursive: true }); fs.writeFileSync('data/cal.json', JSON.stringify(cal)); console.log('FIS-Kalender: ' + c.evs.length + ' Events, ' + nr + ' Rennen'); }
        else console.log('::warning title=FIS-Kalender::zu wenig gefunden (' + c.evs.length + ' Events, ' + nr + ' Rennen), alter Stand bleibt');
      }
    } else {
      const t0 = new Date(Date.now() - 864e5).toISOString().slice(0, 10), t1 = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10);
      const near = cal.evs.filter(e => e.races.some(r => r.d >= t0 && r.d <= t1)).slice(0, 6);
      let ch = 0;
      if (near.length && await robotsOk('/DB/')) for (const e of near) {
        await sleep(700);
        const sec = SECTORS.find(s => s.sec === e.sec) || SECTORS[0];
        const n = await calEvent(e.eid, cal.season, sec).catch(() => null);
        if (!n || !n.races.length) continue;
        const by = Object.fromEntries(n.races.map(r => [r.id, r]));
        e.races = e.races.map(r => { const x = by[r.id]; if (!x) return r; const { t, ...y } = x; if (y.x !== r.x || JSON.stringify(y.tm || []) !== JSON.stringify(r.tm || [])) ch++; return { ...r, ...y }; });
      }
      if (ch) { cal.atx = new Date().toISOString(); fs.writeFileSync('data/cal.json', JSON.stringify(cal)); console.log('FIS-Kalender Renntage: ' + ch + ' Änderungen'); }
    }
  } catch (e) { console.log('FIS-Kalender übersprungen: ' + String(e).slice(0, 160)); }
}
// archive calendars (past seasons, read once): data/cal-<season>.json
const ARCH = [SEASON - 1, SEASON - 2, SEASON - 3], cals = cal ? [cal] : [];
for (const se of ARCH) {
  const f = 'data/cal-' + se + '.json';
  if (fs.existsSync(f)) { try { cals.push(JSON.parse(fs.readFileSync(f, 'utf8'))); } catch (e) {} continue; }
  if (TEST || cals.fetched) continue;
  cals.fetched = true;   // at most one archive season per run
  try {
    if (await robotsOk('/DB/')) {
      const c = await calSync(false, se);
      if (c.evs.length >= 3) { const a = { at: new Date().toISOString(), season: se, evs: c.evs.map(e => ({ ...e, races: e.races.map(({ t, ...r }) => r) })) }; fs.writeFileSync(f, JSON.stringify(a)); cals.push(a); console.log('FIS-Archivkalender ' + se + ': ' + c.evs.length + ' Events'); }
      else console.log('::warning title=FIS-Archiv::Saison ' + se + ' – zu wenig gefunden (' + c.evs.length + ')');
    }
  } catch (e) { console.log('FIS-Archivkalender ' + se + ' übersprungen: ' + String(e).slice(0, 120)); }
}
// all known events (archive written by build-core.mjs) to link monday items without Dossier-ID
let EVS = {}; try { EVS = JSON.parse(fs.readFileSync('data/events.json', 'utf8')); } catch (e) {}
const fold = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
// FIS and monday name some venues differently; every name of a group matches the others (same list as the page)
const ALIAS = [['innichen', 'san candido', '3 zinnen dolomites'], ['sarajevo', 'jahorina'], ['zhangjiakou', 'secret garden', 'genting']];
const alias = f => { let t = ' ' + f + ' '; for (const g of ALIAS) if (g.some(w => t.includes(' ' + w + ' '))) t += g.join(' ') + ' '; return t.trim(); };
function didOf(name, g, a, b) {
  const nm = ' ' + alias(fold(name)) + ' ';
  const L = Object.entries(EVS).filter(([, e]) => (!g || e.g === g) && !(e.to < a || e.frm > b) &&
    fold(e.name).split(' ').some(w => w.length >= 3 && !['val', 'des', 'del', 'west', 'tbc', 'mountain', 'san'].includes(w) && nm.includes(' ' + w + ' ')));
  return L.length === 1 ? L[0][0] : '';
}

// ── monday «RVD Sync FS Speed» ──
const PCOLS = ['text_mm7y6990', 'timerange_mm7ynrqk', 'color_mm7y4pr', 'color_mm7y6xtz', 'long_text_mm7yahaq', 'dropdown_mm7zsj09', 'dropdown_mm9kp5ez', 'dropdown_mm9y4xp7', 'dropdown_mm7yt1qz'];
const SCOLS = ['status', 'date0', 'dropdown_mm7yqjaj', 'color_mm7y3pqp', 'file_mm7ys0e2', 'link_mm7yseny', 'long_text_mm7ya2cv', 'dropdown_mm7zem4t', 'color_mm7zkayz', 'person'];
const SUBQ = `id name updated_at parent_item{ id } column_values(ids:$sc){ id text value ... on FileValue{ files{ ... on FileAssetValue{ asset{ id name file_extension file_size public_url } } } } }`;
async function rvdBoard() {
  const parents = {};
  for (const it of await board(RVD, PCOLS)) {
    const cv = it.column_values, span = cv.timerange_mm7ynrqk || '', g = cv.color_mm7y4pr === 'Frauen' ? 'W' : cv.color_mm7y4pr === 'Männer' ? 'M' : '';
    const sp = span.match(/(\d{4}-\d\d-\d\d)\s*-\s*(\d{4}-\d\d-\d\d)/);
    const did = cv.text_mm7y6990 || (sp ? didOf(it.name.replace(/·.*$/, ''), g, sp[1], sp[2]) : '');
    parents[it.id] = { id: it.id, name: it.name, url: it.url, grp: it.group && it.group.title, did, span, g: cv.color_mm7y4pr || '', cat: cv.color_mm7y6xtz || '', info: cv.long_text_mm7yahaq || '',
      ath: cv.dropdown_mm7zsj09 || '', athT: cv.dropdown_mm9kp5ez || '', sport: cv.dropdown_mm9y4xp7 || '', discs: cv.dropdown_mm7yt1qz || '', sub: [] };
  }
  let d = await gql(`query($id:[ID!],$sc:[String!]){ boards(ids:$id){ items_page(limit:200){ cursor items{ ${SUBQ} } } } }`, { id: [RVD_SUB], sc: SCOLS });
  let page = d.boards[0].items_page;
  for (;;) {
    for (const it of page.items) {
      const p = it.parent_item && parents[it.parent_item.id]; if (!p) continue;
      const cv = {}, files = [];
      for (const c of it.column_values) { cv[c.id] = c.text || ''; if (c.files) for (const f of c.files) if (f.asset) files.push(f.asset); }
      let link = null;
      try { const lv = JSON.parse((it.column_values.find(c => c.id === 'link_mm7yseny') || {}).value || 'null'); if (lv && lv.url) link = { u: lv.url, t: lv.text || '' }; } catch (e) {}
      const base = { id: it.id, name: it.name, art: cv.status, d: cv.date0, disc: cv.dropdown_mm7yqjaj, run: cv.color_mm7y3pqp, st: cv.color_mm7zkayz || '', ath: cv.dropdown_mm7zem4t || '', who: cv.person || '' };
      if (!files.length && !link && !(cv.long_text_mm7ya2cv || '').trim()) { p.sub.push({ ...base, e: 1, files: [] }); continue; }
      p.sub.push({ ...base, note: cv.long_text_mm7ya2cv, link, files: files.map(a => ({ id: a.id, n: a.name, ext: (a.file_extension || '').replace(/^\./, '').toLowerCase(), size: +a.file_size || 0, url: a.public_url })) });
    }
    if (!page.cursor) break;
    d = await gql(`query($c:String!,$sc:[String!]){ next_items_page(limit:200,cursor:$c){ cursor items{ ${SUBQ} } } }`, { c: page.cursor, sc: SCOLS });
    page = d.next_items_page;
  }
  return Object.values(parents).filter(p => p.sub.length || p.info || p.ath || p.athT);
}

// ── monday doc «Gegenhangkamera»: sections «# Venues …» except the alpine one («# Venues») ──
async function ghDoc() {
  const d = await gql(`query{ docs(object_ids:[${GH_DOC}]){ id } }`, {}, '2025-10');
  const id = d.docs && d.docs[0] && d.docs[0].id; if (!id) return [];
  const x = await gql(`query{ export_markdown_from_doc(docId:${id}){ success error markdown } }`, {}, '2025-10');
  const md = x.export_markdown_from_doc && x.export_markdown_from_doc.markdown || '';
  const out = [];
  for (const sec of md.split(/^# /m).slice(1)) {
    const title = sec.split('\n')[0].trim();
    if (!/^Venues\s+\S/i.test(title)) continue;                 // «# Venues» alone = alpine downhill
    const kind = title.replace(/^Venues\s+/i, '').trim();
    for (const v of sec.split(/^## /m).slice(1)) {
      const head = v.split('\n')[0].replace(/\*\*/g, '').trim(); if (!head) continue;
      const nat = (head.match(/\(([A-Z]{3})\)/) || [])[1] || '';
      const body = v.split('\n').slice(1).join('\n').replace(/@\{user-\d+\}/g, '').replace(/\n{3,}/g, '\n\n').trim();
      out.push({ v: head.replace(/\s*\([A-Z]{3}\)\s*/, '').trim(), nat, kind, md: body });
    }
  }
  return out;
}

const out = { tech: { items: [] } };
out.einsatz = { items: (await board(EINSATZ, ['zeitleiste', 'dup__of_responsible__1', 'personen__1', 'dup__of_sport__1', 'sport', 'disziplin__1', 'label', 'status'])).filter(it => it.column_values.sport === 'Freestyle') };
out.rvd = { items: await rvdBoard() };
const PREV = prevLive();
// stored results must never be lost: if the previous data exist but cannot be read, write nothing
if (fs.existsSync('data/live.enc') && !PREV.at) { console.log('::error title=Live-Daten::data/live.enc nicht lesbar (Passwort geändert?) – nichts überschrieben, damit gespeicherte Resultate erhalten bleiben'); process.exit(1); }
out.gh = await ghDoc().catch(e => { console.log('::warning title=Gegenhangkamera::Dokument nicht gelesen: ' + String(e).slice(0, 200)); return null; });
if (!out.gh) out.gh = PREV.gh || [];   // doc not readable this time: keep the positions from the last sync
// Vimeo: may the video be embedded on this page?
{
  const L = []; for (const p of out.rvd.items) for (const s of p.sub) { const u = s.link && s.link.u; if (u && /vimeo\.com\/(?:video\/)?\d+/.test(u)) L.push(s); }
  let k = 0;
  const one = async s => { try { const r = await fetch('https://vimeo.com/api/oembed.json?url=' + encodeURIComponent(s.link.u), { headers: { Referer: 'https://swiss-ski-fs-speed.github.io/', 'User-Agent': UA['User-Agent'] } });
    if (r.status === 403) s.vchk = 'blocked'; else if (r.status === 404) s.vchk = /vimeo\.com\/(?:video\/)?\d+\/[0-9a-f]+|[?&]h=[0-9a-f]+/.test(s.link.u) ? 'missing' : 'nohash'; } catch (e) {} };
  await Promise.all([0, 1, 2, 3].map(async () => { while (k < L.length) await one(L[k++]); }));
}
// Files: monday download links expire after an hour → fetch once, store encrypted in monasset/
const MAXA = 40 * 1024 * 1024, assets = [];
for (const p of out.rvd.items) for (const s of p.sub) for (const f of s.files) { f.dup = false; f.ok = f.size <= MAXA && !!f.ext; if (f.ok) assets.push({ ...f }); delete f.url; }
// results archive; on first run seeded from the light results in live.enc
const RES = readRes() || { v: RES_V, ev: {}, races: {} };
if (fs.existsSync('data/res.gz.enc') && !RES.at) { console.log('::error title=FIS-Archiv::data/res.gz.enc nicht lesbar – nichts überschrieben'); process.exit(1); }
for (const [rid, r] of Object.entries(PREV.fis || {})) if (!RES.races[rid]) RES.races[rid] = { ...r, v: 1 };
await fisSync(out.rvd.items, cals, RES).catch(e => console.log('FIS übersprungen:', String(e).slice(0, 120)));
out.fis = fisLight(RES);
if (TEST) { console.log('FIS-Test beendet, nichts gespeichert'); process.exit(0); }

{ // results archive: written when it changed
  const { at, ...core } = RES, rb = JSON.stringify(core), rh = crypto.createHash('sha256').update(rb).digest('hex');
  if (!fs.existsSync('data/res.sha') || fs.readFileSync('data/res.sha', 'utf8').trim() !== rh) {
    const kj = JSON.parse(fs.readFileSync('key.json', 'utf8')), kk = crypto.pbkdf2Sync(PASS, Buffer.from(kj.salt, 'base64'), kj.iter, 32, 'sha256');
    const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', kk, iv);
    const z = zlib.gzipSync(Buffer.from(JSON.stringify({ ...core, at: Date.now() })), { level: 9 });
    fs.mkdirSync('data', { recursive: true });
    fs.writeFileSync('data/res.gz.enc', Buffer.concat([iv, c.update(z), c.final(), c.getAuthTag()]));
    fs.writeFileSync('data/res.sha', rh + '\n');
    console.log('FIS-Archiv gespeichert: ' + Object.keys(core.races).length + ' Rennen, ' + Math.round(z.length / 1024) + ' kB');
  }
}
const body = JSON.stringify(out), hash = crypto.createHash('sha256').update(body).digest('hex');
if (fs.existsSync('data/live.sha') && fs.readFileSync('data/live.sha', 'utf8').trim() === hash) { console.log('unverändert'); process.exit(0); }
const key = JSON.parse(fs.readFileSync('key.json', 'utf8'));
const k = crypto.pbkdf2Sync(PASS, Buffer.from(key.salt, 'base64'), key.iter, 32, 'sha256');
const enc = buf => { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', k, iv); return Buffer.concat([iv, c.update(buf), c.final(), c.getAuthTag()]); };
fs.mkdirSync('monasset', { recursive: true });
let nA = 0;
for (const f of assets) {
  const fp = 'monasset/' + f.id + '.enc'; if (fs.existsSync(fp)) continue;
  try { const r = await fetch(f.url); if (!r.ok) throw new Error(r.status); fs.writeFileSync(fp, enc(Buffer.from(await r.arrayBuffer()))); nA++; }
  catch (e) { console.log('Datei nicht geladen', f.id, f.n, String(e).slice(0, 80)); f.ok = false; }
}
out.at = Date.now();
fs.mkdirSync('data', { recursive: true });
fs.writeFileSync('data/live.enc', enc(Buffer.from(JSON.stringify(out))));
fs.writeFileSync('data/live.sha', hash + '\n');
console.log('aktualisiert:', out.einsatz.items.length, 'Einsätze Freestyle,', out.rvd.items.length, 'Events RVD Sync,', (out.gh || []).length, 'Gegenhang-Orte,', nA, 'neue Dateien');
