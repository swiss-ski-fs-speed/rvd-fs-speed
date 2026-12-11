// Creates key.json (once, from the RVD_PASS secret) and the encrypted event base data/core(.gz).enc
// from the FIS calendar (data/cal.json). Past seasons are kept in data/events.json, so the page keeps
// its history when the calendar moves on to the next season.
// Secret: RVD_PASS (page password). Runs in the monday-Sync workflow.
import fs from 'node:fs';
import crypto from 'node:crypto';
import zlib from 'node:zlib';

const PASS = process.env.RVD_PASS;
if (!PASS) { console.log('Secret RVD_PASS fehlt noch – Schlüssel und Eventdaten übersprungen.'); process.exit(0); }
const ITER = 600000;

// ── key.json: salt + check value («rvd-ok», AES-GCM), same format as the Alpine page ──
let key;
if (!fs.existsSync('key.json')) {
  const salt = crypto.randomBytes(16), k = crypto.pbkdf2Sync(PASS, salt, ITER, 32, 'sha256');
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', k, iv);
  const chk = Buffer.concat([iv, c.update('rvd-ok'), c.final(), c.getAuthTag()]);
  key = { v: 1, salt: salt.toString('base64'), iter: ITER, check: chk.toString('base64') };
  fs.writeFileSync('key.json', JSON.stringify(key));
  console.log('::notice title=Schlüssel::key.json aus RVD_PASS erzeugt');
} else key = JSON.parse(fs.readFileSync('key.json', 'utf8'));
const K = crypto.pbkdf2Sync(PASS, Buffer.from(key.salt, 'base64'), key.iter, 32, 'sha256');
{
  const chk = Buffer.from(key.check, 'base64'), d = crypto.createDecipheriv('aes-256-gcm', K, chk.subarray(0, 12));
  d.setAuthTag(chk.subarray(chk.length - 16));
  let ok = '';
  try { ok = Buffer.concat([d.update(chk.subarray(12, chk.length - 16)), d.final()]).toString(); } catch (e) {}
  if (ok !== 'rvd-ok') { console.error('RVD_PASS passt nicht zu key.json (Passwort geändert? Dann key.json löschen, damit sie neu entsteht).'); process.exit(1); }
}
const enc = buf => { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', K, iv); return Buffer.concat([iv, c.update(buf), c.final(), c.getAuthTag()]); };

// ── Events: archive + current FIS calendar ──
let arch = {};
try { arch = JSON.parse(fs.readFileSync('data/events.json', 'utf8')); } catch (e) {}
let cal = null;
try { cal = JSON.parse(fs.readFileSync('data/cal.json', 'utf8')); } catch (e) {}
if (cal && cal.evs) {
  const se = (cal.season - 1) + '/' + String(cal.season).slice(2);
  for (const c of cal.evs) for (const g of ['M', 'W']) {
    const R = c.races.filter(r => (r.g === g || r.g === 'A') && r.d);
    if (!R.length) continue;
    const id = cal.season + '-' + c.eid + '-' + g;
    const races = R.map(r => ({ id: r.id, d: r.d, cx: r.cx, disc: r.disc, kind: /Q$/.test(r.disc) ? 'Q' : 'R', ...(r.x ? { x: true } : {}), ...(r.tm ? { tm: r.tm } : {}) }))
      .sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : String(a.cx) < String(b.cx) ? -1 : 1);
    const live = races.filter(r => !r.x), all = live.length ? live : races;
    arch[id] = { season: se, fis: c.eid, sec: c.sec || '', name: c.place, nat: c.nat, g, cat: c.cat === 'WSC' ? 'WSC' : c.cat === 'OWG' ? 'OWG' : 'WC',
      frm: all[0].d, to: all[all.length - 1].d, races, staff: [], pts: [], hl: [], resnote: [], days: [], items: [], lf: [] };
  }
  // events of the current season no longer in the calendar: show as cancelled
  const inCal = new Set(cal.evs.map(e => e.eid));
  if (cal.evs.length >= 5) for (const e of Object.values(arch)) if (e.season === se && !inCal.has(e.fis)) e.races.forEach(r => { r.x = true; });
}
fs.mkdirSync('data', { recursive: true });
const archTxt = JSON.stringify(arch);
const seed = { events: arch, meta: cal && cal.at ? { fisSynced: cal.at.slice(0, 10) } : {} };
const body = JSON.stringify({ seed, speed: null, assets: {} });
const hash = crypto.createHash('sha256').update(body).digest('hex');
let old = ''; try { old = fs.readFileSync('data/core.sha', 'utf8').trim(); } catch (e) {}
if (old === hash && fs.existsSync('data/core.gz.enc')) { console.log('Eventdaten unverändert (' + Object.keys(arch).length + ' Events)'); process.exit(0); }
fs.writeFileSync('data/events.json', archTxt);
fs.writeFileSync('data/core.gz.enc', enc(zlib.gzipSync(Buffer.from(body))));
fs.writeFileSync('data/core.enc', enc(Buffer.from(body)));
fs.writeFileSync('data/core.sha', hash + '\n');
console.log('Eventdaten geschrieben: ' + Object.keys(arch).length + ' Events');
