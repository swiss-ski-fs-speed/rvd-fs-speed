// Builds the FS Speed page from the Alpine Race Venue Dossier (race-venue-dossier/rvd, pinned in upstream.json).
// Usage: node scripts/patch-page.mjs <alpine index.html> <output index.html>
// Every replacement must match exactly as often as expected; otherwise the build fails loudly instead of
// producing a half-patched page (upstream changed → adjust the rule or keep the old pin).
import fs from 'node:fs';

const [src, dst] = process.argv.slice(2);
if (!src || !dst) { console.error('usage: node scripts/patch-page.mjs <in> <out>'); process.exit(2); }
let s = fs.readFileSync(src, 'utf8');
const fails = [];

// [label, find (string or RegExp with g flag), replace, expected count]
function rep(label, find, to, n = 1) {
  const cnt = typeof find === 'string' ? s.split(find).length - 1 : (s.match(find) || []).length;
  if (cnt !== n) { fails.push(`${label}: expected ${n}, found ${cnt}`); return; }
  s = typeof find === 'string' ? s.split(find).join(to) : s.replace(find, to);
}

const REPO = 'swiss-ski-fs-speed/rvd-fs-speed';
const PAGE = 'https://swiss-ski-fs-speed.github.io/rvd-fs-speed/';
const BOARD_RVD = '18443769724';

// ── Branding ──
rep('title', '<title>Race Venue Dossier</title>', '<title>Race Venue Dossier · FS Speed</title>');
rep('app title', 'content="Venue Dossier"', 'content="RVD FS Speed"');
rep('gate kicker', '<span class="gkick"><i></i>Swiss-Ski · FEA</span>', '<span class="gkick"><i></i>Swiss-Ski · FEA · Freestyle Speed</span>');
rep('gate lead',
  'Alle Weltcuprennen und Grossanlässe Ski Alpin auf einen Blick: Resultate, Kurssetzungen, Analysen und die Einsätze des FEA-Teams.',
  'Alle Weltcuprennen und Grossanlässe in Snowboardcross, Skicross und Snowboard Alpin auf einen Blick: Resultate, Kurse, Analysen und die Einsätze des FEA-Teams.', 2);
rep('gate lead EN', 'All alpine World Cup races and major events at a glance: results, course settings, analyses and the FEA',
  'All snowboard cross, ski cross and snowboard alpine World Cup races and major events at a glance: results, courses, analyses and the FEA');
rep('gate features', /<p class="gfeat">[\s\S]*?<\/p>/g,
  '<p class="gfeat">Resultate<i></i>Snowboardcross<i></i>Skicross<i></i>Snowboard Alpin<i></i>Videos<i></i>Einsätze FEA</p>');
rep('footer brand', '<span>Race Venue Dossier · Swiss-Ski FEA</span>', '<span>Race Venue Dossier FS Speed · Swiss-Ski FEA</span>');
rep('header brand', '<span>Race Venue Dossier · FEA</span>', '<span>Race Venue Dossier · FS Speed</span>');
rep('share title', "title:'Race Venue Dossier – '", "title:'RVD FS Speed – '");

// Swiss-Ski brand red (Brand Management template 2026) instead of #DA291C; logos stay red on white (logo rules 2026)
rep('brand red', /#DA291C/gi, '#E2001A', 10);

// ── Disciplines: Snowboard Cross, Ski Cross, Snowboard Alpine (parallel) ──
rep('disc names', "var DISC={DH:'Abfahrt',",
  "var DISC={SBX:'Snowboardcross',SX:'Skicross',PGS:'Parallel-Riesenslalom',PSL:'Parallelslalom',SBXT:'Snowboardcross Team',SXT:'Skicross Team',PT:'Parallel-Team',DH:'Abfahrt',");
rep('disc short', "var DSHORT={DHT:'DH-Tr.',", "var DSHORT={SBXT:'SBX-T',SXT:'SX-T',PT:'PAR-T',DHT:'DH-Tr.',");
// Areas: «Tech» = Snowboard Alpine (parallel), «Speed» = cross. The filter below splits cross into SBX and SX.
rep('areas', "var TECH=['GS','SL','TP','GSQ','SLQ','TC'], SPEED=['DH','SG','DHT','TC'];",
  "var TECH=['PGS','PSL','PT'], SPEED=['SBX','SX','SBXT','SXT'];");
rep('grpOf', 'function grpOf(ev){\n  var t=false,s=false;\n  (ev.races||[]).forEach(function(r){ if(TECH.indexOf(r.disc)>=0) t=true; if(SPEED.indexOf(r.disc)>=0) s=true; });',
  "function grpOf(ev){\n  var t=false,s=false,o={};\n  (ev.races||[]).forEach(function(r){ if(TECH.indexOf(r.disc)>=0) t=true; if(SPEED.indexOf(r.disc)>=0) s=true; var a=fsArea(r.disc); if(a) o[a]=true; });\n  if(o.sbx||o.sx||o.sba) return {t:t,s:s,sbx:!!o.sbx,sx:!!o.sx,sba:!!o.sba};");
rep('fsArea helper', 'function okUrl(u){', "function fsArea(d){ return /^SBX/.test(d)?'sbx':/^SX/.test(d)?'sx':/^(PGS|PSL|PT)$/.test(d)?'sba':''; }\n" +
  "/* FS Speed: FIS and monday name some venues differently; every name of a group matches the others */\n" +
  "var FS_ALIAS=[['innichen','san candido','3 zinnen dolomites'],['sarajevo','jahorina'],['zhangjiakou','secret garden','genting']];\n" +
  "function fsAlias(f){ var t=' '+f+' '; FS_ALIAS.forEach(function(g){ if(g.some(function(w){ return t.indexOf(' '+w+' ')>=0; })) t+=g.join(' ')+' '; }); return t.trim(); }\nfunction okUrl(u){");
rep('venue alias in lMatch', "var nm=' '+lfold(name)+' ';\n  var cand=S.events", "var nm=' '+fsAlias(lfold(name))+' ';\n  var cand=S.events");
rep('filter check', "if(S.grp==='tech'&&!g.t) return false; if(S.grp==='speed'&&!g.s) return false;", 'if(!g[S.grp]) return false;');
rep('filter buttons', "seg('f-grp','grp',S.grp,[['all','Alle'],['tech','Tech'],['speed','Speed']])",
  "seg('f-grp','grp',S.grp,[['all','Alle'],['sbx','SBX'],['sx','SX'],['sba','SBA']])");
rep('cal area', "function calArea(dc){ return /^(DH|SG|DHT)$/.test(dc)?'S':/^(GS|SL|GSQ|SLQ|PAR|TP|PGS|PSL)$/.test(dc)?'T':''; }",
  "function calArea(dc){ return /^(SBX|SX|SBXT|SXT)$/.test(dc)?'S':/^(PGS|PSL|PT)$/.test(dc)?'T':''; }");
rep('cal race kind', "var k=r.disc==='DHT'?'T':/Q$/.test(r.disc)?'Q':'R';", "var k=/Q$/.test(r.disc)?'Q':'R';");

// monday «Art» extended for FS Speed: Kurskalkulation (SBA) as its own kind next to the alpine ones
rep('kind kurskalkulation', "  {k:'div',a:'DIV',n:'Weitere',s:'Weitere'}\n];", "  {k:'kk',a:'KK',n:'Kurskalkulation',s:'Kurskalkulation'},\n  {k:'div',a:'DIV',n:'Weitere',s:'Weitere'}\n];");
rep('kind plural', "div:['Weitere','Weitere']};", "kk:['Kurskalkulation','Kurskalkulationen'],div:['Weitere','Weitere']};");
rep('kind from monday', "var RART={'Kurssetzung':'ks',", "var RART={'Kurskalkulation':'kk','Kurssetzung':'ks',");

// ── monday: own RVD board, «Sport Science Support» filtered to Freestyle Speed ──
rep('rvd board', "'18434554343'", `'${BOARD_RVD}'`, 1);
rep('rvd board (num)', /18434554343/g, BOARD_RVD, 1);
rep('einsatz sport', "if(lstr(c.sport)!=='Ski Alpin') return;", "if(lstr(c.sport)!=='Freestyle') return;");
rep('einsatz name',
  "if(!/^(WC|WM)\\s+Ski Alpin/i.test(it.name||'')||/training|test/i.test(it.name||'')) return;",
  "if(!/^(WC|WM)\\s+(SBX|SX|SBA|Ski\\s*cross|Skicross|Snowboard\\s*cross|Snowboardcross)\\b/i.test(it.name||'')||/training|test/i.test(it.name||'')) return;");
rep('einsatz part', "var part=/SPEED/i.test(it.name)?'Speed':/TECH/i.test(it.name)?'Technik':'';",
  "var part=/\\bSBX\\b|Snowboard\\s*cross/i.test(it.name)?'SBX':/\\bSX\\b|Ski\\s*cross/i.test(it.name)?'SX':/\\bSBA\\b/i.test(it.name)?'SBA':'';");
rep('einsatz match name', "lMatch(it.name.replace(/WC Ski Alpin|WM Ski Alpin|FINALS/gi,''),g,tl[1],tl[2])",
  "lMatch(it.name.replace(/^(WC|WM)\\s+(SBX|SX|SBA|Ski\\s*cross|Skicross|Snowboard\\s*cross|Snowboardcross)\\b/i,'').replace(/Kurskalkulation|Videosupport|\\bWM\\b|FINALS/gi,' '),g,tl[1],tl[2])");
rep('team clean', "n.replace(/^(WC|WM) Ski Alpin\\s*/,'').replace(/\\s*\\b(SPEED|TECH)\\b\\s*/,' ')",
  "n.replace(/^(WC|WM)\\s+(SBX|SX|SBA|Skicross|Snowboardcross)\\s*/i,'').replace(/\\s*\\b(Kurskalkulation|Videosupport)\\b\\s*/gi,' ')");
rep('team kind', "var kindT=/SPEED/.test(p.name)?'Speed':/TECH/.test(p.name)?'Technik':'',kind=kindT?'<span class=\"lvk '+(kindT==='Speed'?'sp':'te')+'\">'+kindT+'</span>':'';",
  "var kindT=/\\bSBX\\b|Snowboard\\s*cross/i.test(p.name)?'SBX':/\\bSX\\b|Ski\\s*cross/i.test(p.name)?'SX':/\\bSBA\\b/.test(p.name)?'SBA':'',kind=kindT?'<span class=\"lvk '+(kindT==='SBA'?'te':'sp')+'\">'+kindT+'</span>':'';");
rep('team source', 'Quelle: Board «Sport Science Support», nur Ski Alpin.', 'Quelle: Board «Sport Science Support», nur Freestyle Speed (SBX, SX, SBA).', 2);
rep('team source EN', 'alpine skiing only. Changes in monday', 'freestyle speed only (SBX, SX, SBA). Changes in monday');

// ── Links to this repository / page ──
rep('gh runs', 'https://api.github.com/repos/Race-Venue-Dossier/rvd/actions/workflows/monday-sync.yml/runs',
  `https://api.github.com/repos/${REPO}/actions/workflows/monday-sync.yml/runs`);
rep('live page', 'https://race-venue-dossier.github.io/rvd/', PAGE);

rep('fis link sector', "event-details.html?sectorcode=AL&eventid='+m[2]",
  "event-details.html?sectorcode='+(ev.sec||(/^(SX|SXT)$/.test(((ev.races||[])[0]||{}).disc)?'FS':'SB'))+'&eventid='+m[2]");

// ── Tabs: «Analyse» (FIS sector times, Slope Analysis) only exists for alpine data → hidden ──
rep('tabs', /\n  \{id:'speed',n:'Analyse',i:'[^']*'\},/g, '');

// ── Login map: Freestyle Speed venues ──
const VENUES = [[45.297, 6.580], [46.778, 9.679], [46.733, 12.283], [46.540, 12.135], [46.410, 11.600], [46.800, 9.830], [46.800, 10.300], [47.370, 13.670],
  [41.830, 23.490], [46.430, 11.700], [46.450, 15.330], [47.110, 13.130], [46.200, 7.330], [46.880, 11.360], [43.730, 18.570], [43.280, 20.810],
  [49.420, 20.960], [67.130, 20.660], [47.020, 9.970], [44.510, -80.350], [51.190, 8.530], [45.930, 7.630], [46.500, 9.840], [61.860, 12.710],
  [47.870, 8.000], [47.070, -70.900], [47.240, 11.880], [46.130, 6.860]];
rep('gate map points', /var P=\[\[39\.502,-106\.151\][^;]*;/g, 'var P=' + JSON.stringify(VENUES) + ';');
rep('gate map bounds', 'm.fitBounds([[28,-118],[58,26]]', 'm.fitBounds([[38,-84],[66,26]]');

// ── monday group «Allgemein (alle Events)»: documents shown on every event of the matching area (column «Sportart») ──
rep('live state', "var LIVE={staff:{},cond:{},plan:[],items:{},info:{},ath:{},todo:{},chk:[],fis:{},at:{},src:'',err:{}};",
  "var LIVE={staff:{},cond:{},plan:[],items:{},info:{},ath:{},todo:{},chk:[],fis:{},at:{},src:'',err:{},gh:[]};");
rep('live raw gh', '  if(j.fis) LIVE.fis=j.fis;\n}', '  if(j.fis) LIVE.fis=j.fis;\n  if(j.gh) LIVE.gh=j.gh;\n}');
rep('general items', 'function liveRvd(items,at){\n  var out={},info={},ath={},athT={},todo={},chk=[];\n  (items||[]).forEach(function(p){',
  `/* FS Speed: Elemente der Gruppe «Allgemein …» gelten für alle Events ihres Bereichs (Spalte Sportart SBX/SX/SBA, leer = alle).
   Nur Unterelemente mit Inhalt; ohne Datum erscheinen sie beim ganzen Event. */
function fsExpand(items){
  var gen=[],rest=[];
  (items||[]).forEach(function(p){ (/^Allgemein/i.test(p.grp||'')?gen:rest).push(p); });
  gen.forEach(function(p){
    var want=(p.sport||'').split(',').map(function(x){return x.trim().toLowerCase();}).filter(Boolean);
    var subs=(p.sub||[]).filter(function(s){ return !s.e; }).map(function(s){ return Object.assign({},s,{gen:1,st:'erledigt'}); });
    if(!subs.length) return;
    S.events.forEach(function(e){ var g=grpOf(e); if(want.length&&!want.some(function(a){ return g[a]; })) return;
      rest.push({id:'',name:p.name,did:e.id,span:'',g:'',info:'',ath:'',athT:'',sub:subs}); });
  });
  return rest;
}
function liveRvd(items,at){
  var out={},info={},ath={},athT={},todo={},chk=[];
  items=fsExpand(items);
  (items||[]).forEach(function(p){`);
rep('no date check for general', "if(!s.d) prob.push('Datum fehlt');", "if(!s.d&&!s.gen) prob.push('Datum fehlt');");

// ── Gegenhangkamera (monday doc «Gegenhangkamera», sections «Venues …»): card on the event page ──
rep('gegenhang card', '/* Disziplinen mit eigener Vorschau-', `/* FS Speed: Gegenhang-Positionen aus dem monday-Dokument «Gegenhangkamera» zum Ort des Events */
function ghOf(ev){ var n=' '+fsAlias(lfold(ev.name))+' ';
  return (LIVE.gh||[]).filter(function(x){ var v=lfold(x.v); return v&&(n.indexOf(' '+v+' ')>=0||v.split(' ').some(function(w){ return w.length>=5&&n.indexOf(' '+w+' ')>=0; })); }); }
function ghMd(md){
  var inl=function(t){ t=h(t);
    t=t.replace(/!\\[[^\\]]*\\]\\((https:[^)\\s]+)\\)/g,'<a href="$1" target="_blank" rel="noopener" data-act="ext">Bild (in monday)</a>');
    t=t.replace(/\\[([^\\]]+)\\]\\((https?:[^)\\s]+)\\)/g,'<a href="$2" target="_blank" rel="noopener" data-act="ext">$1</a>');
    t=t.replace(/\\*\\*([^*]+)\\*\\*/g,'<b>$1</b>').replace(/&lt;\\/?u&gt;/g,'');
    return t; };
  var out='',inList=false;
  String(md||'').split('\\n').forEach(function(l){ var t=l.trim(); if(!t||t==='/'){ if(inList){ out+='</ul>'; inList=false; } return; }
    var m;
    if((m=/^#{2,4}\\s*(.*)$/.exec(t))){ if(inList){ out+='</ul>'; inList=false; } if(m[1].trim()) out+='<p class="h3">'+inl(m[1])+'</p>'; return; }
    if((m=/^(?:-|\\d+\\.)\\s+(.*)$/.exec(t))){ if(!m[1].trim()) return; if(!inList){ out+='<ul class="ghl">'; inList=true; } out+='<li>'+inl(m[1])+'</li>'; return; }
    if(inList){ out+='</ul>'; inList=false; }
    out+='<p>'+inl(t)+'</p>'; });
  return out+(inList?'</ul>':''); }
function ghCard(ev){ var L=ghOf(ev); if(!L.length) return '';
  return '<section class="card ghc"><div class="ch"><h2>Gegenhangkamera</h2><span class="h3v">aus monday · Dokument «Gegenhangkamera»</span></div>'+
    L.map(function(x){ return '<div class="ghv"><p class="h3">'+h(x.v)+(x.nat?' <span class="nat">'+h(x.nat)+'</span>':'')+(x.kind?' · '+h(x.kind):'')+'</p>'+ghMd(x.md)+'</div>'; }).join('')+'</section>'; }
var _fsVD=viewDetail; viewDetail=function(ev){ return _fsVD(ev)+ghCard(ev); };
/* Disziplinen mit eigener Vorschau-`);
rep('gegenhang css', '\n</head>', '\n<style>.ghc .ghv{margin-top:12px}.ghc .ghv p{margin:6px 0;line-height:1.45}.ghc ul.ghl{margin:4px 0 8px 18px;padding:0}.ghc ul.ghl li{margin:2px 0}.ghc a{color:var(--red);word-break:break-word}</style>\n</head>');

// ── Tab «Analyse» from the FIS results archive (scripts/fsa-page.js, data/res.gz.enc) ──
// fsa-page.js version: 2 (bump this line when fsa-page.js changes, so the page build runs)
const FSA_JS = fs.readFileSync(new URL('./fsa-page.js', import.meta.url), 'utf8');
rep('tab analyse', "  {id:'analysen',n:'Datenbank'", "  {id:'fsa',n:'Analyse',i:'<path d=\"M4 20V10M10 20V4M16 20v-7M22 20H2\"/>'},\n  {id:'analysen',n:'Datenbank'");
rep('route analyse', "S.tab==='analysen'?viewAnalysen():", "S.tab==='analysen'?viewAnalysen():S.tab==='fsa'?viewFsa():");
rep('filters analyse', "S.ev||S.tab==='speed'){ el.hidden=true", "S.ev||S.tab==='speed'||S.tab==='fsa'){ el.hidden=true");
rep('hash analyse', "['events','team','analysen','speed'].indexOf(p[0])>=0", "['events','team','analysen','speed','fsa'].indexOf(p[0])>=0");
rep('fsa module', '/* Disziplinen mit eigener Vorschau-', FSA_JS + '\n/* Disziplinen mit eigener Vorschau-');
rep('fsa css', '\n</head>', '\n<style>' + [
  '.fsa-ctl{display:flex;flex-wrap:wrap;gap:10px 18px;margin-top:10px}',
  '.fsa-note{color:var(--muted);font-size:13px;margin:10px 0 0;line-height:1.45}.fsa-foot{margin:4px 4px 24px}',
  '.fsa-t td.num,.fsa-t th.num{text-align:right;font-variant-numeric:tabular-nums}.fsa-t td.fsa-n{white-space:nowrap;font-weight:600}',
  '.fsa-t .lnk{background:none;border:0;padding:0;font:inherit;color:inherit;cursor:pointer;text-align:left}.fsa-t .lnk:hover{color:var(--red)}',
  '.fsa-t tr.on td{background:var(--red-soft)}',
  '.fsa-bar{display:flex;width:140px;height:12px;border-radius:4px;overflow:hidden;background:var(--surface-2)}.fsa-bar i{display:block;height:100%}',
  '.fsa-r0{background:#B11E14;color:#fff}.fsa-r1{background:#E2001A;color:#fff}.fsa-r2{background:#f08a7e;color:#3b0a05}.fsa-r3{background:#f7c4bd;color:#3b0a05}.fsa-r4{background:#e3e7ec;color:#3a4350}.fsa-r5{background:#f4f6f9;color:#5f6b79}',
  '.fsa-leg{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:12px;color:var(--muted);margin-top:8px}.fsa-leg i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:5px;vertical-align:-1px}',
  '.fsa-mx th.fsa-c{text-align:center;font-weight:600;min-width:46px;vertical-align:bottom}.fsa-mx th.fsa-c span{display:block;font-size:11.5px}.fsa-mx th.fsa-c small{display:block;font-weight:400;color:var(--muted);font-size:10.5px}',
  '.fsa-m{text-align:center;padding:4px 3px!important}.fsa-m small{display:block;font-size:10px;color:var(--muted);margin-top:1px}',
  '.fsa-k{display:inline-block;min-width:26px;padding:2px 4px;border-radius:5px;font-weight:700;font-size:12.5px;font-variant-numeric:tabular-nums}.fsa-dnf{color:var(--muted)}',
  '.fsa-mx .stick{position:sticky;left:0;background:var(--surface);z-index:1}.fsa-win td{border-top:1px solid var(--line)}',
  '.fsa-two{display:grid;grid-template-columns:minmax(0,380px) minmax(0,1fr);gap:18px;align-items:start;margin-top:8px}@media(max-width:760px){.fsa-two{grid-template-columns:1fr}}',
  '.fsa-sc{width:100%;height:auto;font-size:10px;fill:var(--muted)}.fsa-sc .fsa-ax{font-size:11px;fill:var(--ink-2)}',
  '.fsa-gl{stroke:var(--line);stroke-width:1}.fsa-dg{stroke:var(--line-2);stroke-dasharray:4 3}',
  '.fsa-up{fill:#2563c9;fill-opacity:.8}.fsa-dn{fill:#E2001A;fill-opacity:.75}.fsa-eq{fill:#5f6b79;fill-opacity:.7}.fsa-upt{color:#2563c9}.fsa-dnt{color:#E2001A}',
  '.fsa-sp{width:260px;height:56px;display:block}.fsa-ln{fill:none;stroke:var(--ink-2);stroke-width:1.5}.fsa-pt{fill:var(--red)}',
].join('') + '</style>\n</head>');

if (fails.length) { console.error('Patch failed – upstream page changed:\n  ' + fails.join('\n  ')); process.exit(1); }
fs.writeFileSync(dst, s);
console.log('patched →', dst, (s.length / 1024).toFixed(0) + ' KB');
