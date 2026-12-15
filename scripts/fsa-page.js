/* FS Speed – tab «Analyse»: analyses from the FIS results archive (data/res.gz.enc, written by scripts/sync-monday.mjs).
   Inserted into index.html by scripts/patch-page.mjs. ES5 like the rest of the page.
   Analyses: season record per athlete (round reached), race matrix, qualification → final, qualification gap in %,
   venue history (also as a card on the event page). Team races are left out of the individual analyses. */
var FSA={st:'idle',data:null,err:'',area:'sx',g:'M',season:'',ath:'',venue:'',nat:'SUI'};
var FSA_TEAM=['SBXT','SXT','PT'],FSA_PAR=['PGS','PSL'];
function fsaLoad(){
  if(FSA.st!=='idle') return;
  if(!window.__encFetch){ FSA.st='err'; FSA.err='Die Resultate-Datenbank ist nur auf der Online-Seite verfügbar.'; return; }
  FSA.st='load';
  window.__encFetch('data/res.gz.enc').then(function(b){
    return new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  }).then(function(t){ FSA.data=fsaPrep(JSON.parse(t)); FSA.st='ok'; render(); })
    .catch(function(e){ FSA.st='err'; FSA.err='Resultate konnten nicht geladen werden ('+(e&&e.message||e)+').'; render(); });
}
function fsaSec(s){ var m=/^(?:(\d+):)?(\d{1,2}\.\d\d)$/.exec(s||''); return m?(+(m[1]||0))*60+parseFloat(m[2]):null; }
/* one result row: FIS shows rank, bib, FIS code, name, year, result (time), and in finals FIS points and WC points */
function fsaRow(x,q,hasPts){
  var c=x.c||[],i=c.indexOf(x.n),t=i>=0?c.slice(i+1):[],code=i>0&&/^\d{5,8}$/.test(c[i-1])?c[i-1]:'',yob='',wc=null,pts=null;
  if(t.length&&/^\d{4}$/.test(t[0])) yob=t.shift();
  if(!q&&hasPts){ if(t.length&&/^\d+$/.test(t[t.length-1])) wc=+t.pop(); if(t.length&&/^\d+\.\d\d$/.test(t[t.length-1])) pts=+t.pop(); }
  var ts=t[0]&&fsaSec(t[0])!=null?t[0]:'';
  return {id:code||(x.n+'|'+x.nat),n:x.n,nat:x.nat,rk:x.rk||null,bib:x.bib,yob:yob,ts:ts,t:fsaSec(ts),pts:pts,wc:wc};
}
function fsaArea(disc){ disc=String(disc||'').replace(/Q$/,''); return disc==='SX'||disc==='SXT'?'sx':disc==='SBX'||disc==='SBXT'?'sbx':'sba'; }
function fsaPrep(raw){
  var ev=raw.ev||{},races=[],byDid={};
  Object.keys(raw.races||{}).forEach(function(rid){
    var r=raw.races[rid]; if(!r||r.kind!=='res'||!r.rows||!r.rows.length||!r.rows[0].c) return;
    var p=String(r.did).split('-'),e=ev[p[0]+'-'+p[1]]||{};
    var hasPts=!r.q&&r.rows.some(function(x){ var c=x.c||[],i=c.indexOf(x.n); return i>=0&&c.length-i-1>=3; });
    var R={rid:rid,did:r.did,season:+p[0],eid:p[1],g:r.g,d:r.d,disc:String(r.disc).replace(/Q$/,''),q:!!r.q,team:FSA_TEAM.indexOf(r.disc)>=0,
      place:e.place||'',nat:e.nat||'',cat:e.cat||'',rows:r.rows.map(function(x){ return fsaRow(x,r.q,hasPts); })};
    R.area=fsaArea(R.disc); R.n=R.rows.length;
    races.push(R); (byDid[R.did]=byDid[R.did]||[]).push(R);
  });
  /* finals: qualification rank and gap from the matching qualification (same event and discipline, latest one before),
     else from the times shown in the final (FIS shows the qualification time there) */
  races.forEach(function(R){
    if(R.q||R.team) return;
    var Q=(byDid[R.did]||[]).filter(function(x){ return x.q&&x.disc===R.disc&&x.d<=R.d; }).sort(function(a,b){ return a.d<b.d?1:-1; })[0];
    /* the final shows the qualification time of its own race: use it when most starters have one (several races at one venue
       would otherwise mix up their qualifications); else the latest qualification before the final */
    var own=R.rows.filter(function(x){ return x.t!=null; }).length>=R.rows.length/2,src=own||!Q?R.rows:Q.rows;
    /* incomplete runs (parallel: one run only, cross: crash) show far shorter or longer times: keep times near the median */
    var tt=src.filter(function(x){ return x.t!=null; }).map(function(x){ return x.t; }).sort(function(a,b){ return a-b; }),med=tt.length?tt[tt.length>>1]:0;
    var timed=src.filter(function(x){ return x.t!=null&&x.t>=med*0.85&&x.t<=med*1.25; }).slice().sort(function(a,b){ return a.t-b.t; }),best=timed.length?timed[0].t:null,qr={};
    if(!own&&Q) Q.rows.forEach(function(x){ if(x.rk) qr[x.id]={rk:x.rk,t:x.t!=null&&x.t>=med*0.85&&x.t<=med*1.25?x.t:null}; });
    else timed.forEach(function(x,i){ qr[x.id]={rk:i+1,t:x.t}; });
    R.F=FSA_PAR.indexOf(R.disc)>=0?16:fsaPow(R.n);
    R.rows.forEach(function(x){ var o=qr[x.id]; x.qrk=o?o.rk:null; x.qgap=o&&o.t!=null&&best?(o.t-best)/best*100:null; x.rd=fsaRound(R,x.rk); });
    R.qsrc=own?'final':Q?'quali':'';
  });
  races.sort(function(a,b){ return a.d<b.d?-1:a.d>b.d?1:0; });
  var seasons={}; races.forEach(function(R){ seasons[R.season]=1; });
  return {races:races,seasons:Object.keys(seasons).map(Number).sort(function(a,b){ return b-a; }),at:raw.at};
}
function fsaPow(n){ var f=4; while(f*2<=Math.min(n,64)) f*=2; return f; }
/* round reached, from the final rank: parallel = 16 in the elimination rounds; cross = heats of four,
   heat field = largest power of two not above the number of ranked starters */
var FSA_RD=['Final','Kl. Final','Viertelfinal','Achtelfinal','1/16-Final','Quali'];
var FSA_RDP=['Final','Kl. Final','Viertelfinal','Achtelfinal','','Quali'];
function fsaRound(R,rk){
  if(!rk) return null;
  if(FSA_PAR.indexOf(R.disc)>=0) return rk<=2?0:rk<=4?1:rk<=8?2:rk<=16?3:5;
  if(rk>R.F) return 5;
  return rk<=4?0:rk<=8?1:rk<=16?2:rk<=32?3:4;
}
function fsaRdName(R,i){ return i==null?'':(FSA_PAR.indexOf(R.disc)>=0?FSA_RDP:FSA_RD)[i]; }
function fsaSeasonLbl(s){ s=+s; return String(s-1).slice(2)+'/'+String(s).slice(2); }
function fsaDate(d){ var a=String(d||'').split('-'); return a.length===3?a[2]+'.'+a[1]+'.':''; }
function fsaShort(p){ return String(p||'').replace(/\s*\(.*$/,'').replace(/^3 Zinnen Dolomites$/,'Innichen').split(/[ -]/)[0]; }
/* races in the current selection (finals, individual) */
function fsaScope(all){
  var D=FSA.data; if(!D) return [];
  return D.races.filter(function(R){ return !R.q&&!R.team&&R.area===FSA.area&&R.g===FSA.g&&(all||!FSA.season||String(R.season)===String(FSA.season)); });
}
function fsaSeg(key,cur,opts){
  return '<div class="seg" role="group" id="fsa-'+key+'">'+opts.map(function(o){
    return '<button type="button" data-fsa="'+key+'" data-v="'+h(o[0])+'" aria-pressed="'+(String(cur)===String(o[0]))+'">'+h(o[1])+'</button>'; }).join('')+'</div>'+
    '<select class="sel segsel" data-chg="seg" data-for="fsa-'+key+'">'+opts.map(function(o){ return '<option value="'+h(o[0])+'"'+(String(cur)===String(o[0])?' selected':'')+'>'+h(o[1])+'</option>'; }).join('')+'</select>';
}
function fsaRk(x){ return x==null?'–':x+'.'; }
function fsaPct(v){ return v==null?'–':'+'+v.toFixed(2)+' %'; }
function fsaAvg(L){ L=L.filter(function(v){ return v!=null&&isFinite(v); }); return L.length?L.reduce(function(a,b){ return a+b; },0)/L.length:null; }
function fsaNameS(n){ var p=String(n||'').split(' '),last=[],first=[]; p.forEach(function(w){ (w===w.toUpperCase()&&/[A-Z]/.test(w)?last:first).push(w); });
  return (first.join(' ')+' '+last.map(function(w){ return w.charAt(0)+w.slice(1).toLowerCase(); }).join(' ')).trim(); }

function viewFsa(){
  fsaLoad();
  var head='<section class="card fsa"><div class="ch"><h2>Analyse</h2><span class="h3v">aus den FIS-Ranglisten'+(FSA.data&&FSA.data.at?' · Stand '+new Date(FSA.data.at).toLocaleDateString('de-CH'):'')+'</span></div>';
  if(FSA.st==='load'||FSA.st==='idle') return head+'<p class="fsa-note">Resultate werden geladen …</p></section>';
  if(FSA.st==='err') return head+'<p class="fsa-note">'+h(FSA.err)+'</p></section>';
  var D=FSA.data;
  if(!FSA.season&&D.seasons.length) FSA.season=String(D.seasons[0]);
  var ctl='<div class="fsa-ctl">'+
    '<div class="fg"><span class="lab">Bereich</span>'+fsaSeg('area',FSA.area,[['sbx','SBX'],['sx','SX'],['sba','SBA']])+'</div>'+
    '<div class="fg"><span class="lab">Geschlecht</span>'+fsaSeg('g',FSA.g,[['M','Männer'],['W','Frauen']])+'</div>'+
    '<div class="fg"><span class="lab">Saison</span>'+fsaSeg('season',FSA.season,D.seasons.map(function(s){ return [String(s),fsaSeasonLbl(s)]; }).concat([['','Alle']]))+'</div>'+
    '</div>';
  var L=fsaScope();
  if(!L.length) return head+ctl+'<p class="fsa-note">Für diese Auswahl gibt es noch keine Ranglisten. Das Archiv füllt sich mit jedem Abgleich (frühere Saisons werden nach und nach nachgeholt).</p></section>';
  return head+ctl+'</section>'+fsaRecord(L)+fsaMatrix(L)+fsaQF(L)+fsaGap(L)+fsaVenue()+fsaFoot();
}

/* 1 · season record per athlete, with the round reached */
function fsaAthletes(L){
  var A={};
  L.forEach(function(R){ R.rows.forEach(function(x){ if(x.nat!==FSA.nat||!x.rk) return;
    var a=A[x.id]=A[x.id]||{id:x.id,n:x.n,res:[]}; a.res.push({R:R,x:x}); }); });
  return Object.keys(A).map(function(k){ return A[k]; }).sort(function(a,b){ return b.res.length-a.res.length||fsaAvg(a.res.map(function(r){ return r.x.rk; }))-fsaAvg(b.res.map(function(r){ return r.x.rk; })); });
}
function fsaRecord(L){
  var A=fsaAthletes(L),par=FSA.area==='sba';
  if(!A.length) return '<section class="card"><div class="ch"><h2>Saisonbilanz Swiss-Ski</h2></div><p class="fsa-note">Keine Schweizer Resultate in dieser Auswahl.</p></section>';
  var rows=A.map(function(a){
    var rk=a.res.map(function(r){ return r.x.rk; }),cnt=[0,0,0,0,0,0];
    a.res.forEach(function(r){ if(r.x.rd!=null) cnt[r.x.rd]++; });
    var dl=a.res.filter(function(r){ return r.x.qrk&&r.x.rd!=null&&r.x.rd<5; }).map(function(r){ return r.x.qrk-r.x.rk; });
    var bar=cnt.map(function(n,i){ return n?'<i class="fsa-r'+i+'" style="flex:'+n+'" title="'+h((par?FSA_RDP:FSA_RD)[i]||'')+': '+n+'"></i>':''; }).join('');
    return '<tr><td class="fsa-n"><button type="button" class="lnk" data-fsa="ath" data-v="'+h(a.id)+'">'+h(fsaNameS(a.n))+'</button></td>'+
      '<td class="num">'+a.res.length+'</td><td class="num">'+rk.filter(function(v){ return v===1; }).length+'</td><td class="num">'+rk.filter(function(v){ return v<=3; }).length+'</td>'+
      '<td class="num">'+cnt[0]+'</td><td class="num">'+rk.filter(function(v){ return v<=8; }).length+'</td><td class="num">'+rk.filter(function(v){ return v<=16; }).length+'</td>'+
      '<td class="num">'+Math.min.apply(null,rk)+'.</td><td class="num">'+fsaAvg(rk).toFixed(1)+'</td>'+
      '<td class="num">'+(fsaAvg(a.res.map(function(r){ return r.x.qrk; }))!=null?fsaAvg(a.res.map(function(r){ return r.x.qrk; })).toFixed(1):'–')+'</td>'+
      '<td class="num">'+(dl.length?(fsaAvg(dl)>=0?'+':'')+fsaAvg(dl).toFixed(1):'–')+'</td>'+
      '<td class="num">'+fsaPct(fsaAvg(a.res.map(function(r){ return r.x.qgap; })))+'</td>'+
      '<td><div class="fsa-bar">'+bar+'</div></td></tr>';
  }).join('');
  var leg=(par?FSA_RDP:FSA_RD).map(function(n,i){ return n?'<span><i class="fsa-r'+i+'"></i>'+n+'</span>':''; }).join('');
  return '<section class="card"><div class="ch"><h2>Saisonbilanz Swiss-Ski</h2><span class="h3v">'+L.length+' Rennen · Endrang, Quali und erreichte Runde</span></div>'+
    '<div class="tw"><table class="srt fsa-t" data-sid="fsa-rec"><thead><tr><th>Athlet:in</th><th class="num">Rennen</th><th class="num">Siege</th><th class="num">Podest</th><th class="num">Final</th><th class="num">Top 8</th><th class="num">Top 16</th><th class="num">Bester</th><th class="num">Ø Rang</th><th class="num">Ø Quali</th><th class="num" title="Plätze gewonnen (+) oder verloren (−) von der Quali zum Endrang, nur Starts in Heats bzw. K.-o.">Ø Quali→Final</th><th class="num" title="Rückstand auf die Bestzeit der Qualifikation">Ø Rückstand Quali</th><th>Erreichte Runde</th></tr></thead><tbody>'+rows+'</tbody></table></div>'+
    '<div class="fsa-leg">'+leg+'</div></section>';
}

/* 2 · race matrix: final rank per race, coloured by round, qualification rank below */
function fsaMatrix(L){
  var A=fsaAthletes(L); if(!A.length) return '';
  var cols=L.slice(-24);
  var hd=cols.map(function(R){ return '<th class="fsa-c" title="'+h(R.place+' · '+R.disc+' · '+R.d)+'"><span>'+h(fsaShort(R.place))+'</span><small>'+fsaDate(R.d)+(FSA.season?'':fsaSeasonLbl(R.season).slice(-2))+'</small></th>'; }).join('');
  var body=A.map(function(a){
    var by={}; a.res.forEach(function(r){ by[r.R.rid]=r.x; });
    return '<tr><td class="fsa-n stick">'+h(fsaNameS(a.n))+'</td>'+cols.map(function(R){ var x=by[R.rid];
      if(!x){ var s=R.rows.filter(function(y){ return y.id===a.id; })[0]; return '<td class="fsa-m">'+(s?'<span class="fsa-dnf">–</span>':'')+'</td>'; }
      return '<td class="fsa-m"><span class="fsa-k fsa-r'+(x.rd==null?5:x.rd)+'" title="'+h(fsaRdName(R,x.rd)+(x.qrk?' · Quali '+x.qrk+'.':''))+'">'+x.rk+'</span>'+(x.qrk?'<small>Q'+x.qrk+'</small>':'')+'</td>'; }).join('')+'</tr>';
  }).join('');
  return '<section class="card"><div class="ch"><h2>Rennen im Überblick</h2><span class="h3v">Endrang · darunter Quali-Rang'+(L.length>24?' · letzte 24 Rennen':'')+'</span></div>'+
    '<div class="tw fsa-mx"><table class="fsa-t"><thead><tr><th class="stick">Athlet:in</th>'+hd+'</tr></thead><tbody>'+body+'</tbody></table></div></section>';
}

/* 3 · qualification → final: scatter of all Swiss starts, list per athlete */
function fsaQF(L){
  var P=[]; L.forEach(function(R){ R.rows.forEach(function(x){ if(x.nat===FSA.nat&&x.rk&&x.qrk&&x.rd!=null&&x.rd<5) P.push({R:R,x:x}); }); });
  if(!P.length) return '';
  var mx=Math.max(16,Math.max.apply(null,P.map(function(p){ return Math.max(p.x.rk,p.x.qrk); })));
  mx=Math.min(64,Math.ceil(mx/8)*8);
  var W=360,H=360,pad=34,sc=function(v){ return pad+(Math.min(v,mx)-1)/(mx-1)*(W-pad-10); };
  var dots=P.filter(function(p){ return !FSA.ath||p.x.id===FSA.ath; }).map(function(p){
    var up=p.x.rk<p.x.qrk,eq=p.x.rk===p.x.qrk;
    return '<circle cx="'+sc(p.x.qrk).toFixed(1)+'" cy="'+sc(p.x.rk).toFixed(1)+'" r="4.5" class="'+(eq?'fsa-eq':up?'fsa-up':'fsa-dn')+'"><title>'+h(fsaNameS(p.x.n)+' · '+p.R.place+' '+fsaDate(p.R.d)+' · Quali '+p.x.qrk+'. → '+p.x.rk+'.')+'</title></circle>'; }).join('');
  var ticks=[1,8,16,32,64].filter(function(v){ return v<=mx; }).map(function(v){
    return '<text x="'+(sc(v)).toFixed(1)+'" y="'+(H-12)+'" text-anchor="middle">'+v+'</text><text x="'+(pad-8)+'" y="'+(sc(v)+4).toFixed(1)+'" text-anchor="end">'+v+'</text>'+
      '<line x1="'+sc(v).toFixed(1)+'" y1="'+pad+'" x2="'+sc(v).toFixed(1)+'" y2="'+(H-pad+10)+'" class="fsa-gl"/><line x1="'+pad+'" y1="'+sc(v).toFixed(1)+'" x2="'+(W-10)+'" y2="'+sc(v).toFixed(1)+'" class="fsa-gl"/>'; }).join('');
  var svg='<svg viewBox="0 0 '+W+' '+H+'" class="fsa-sc" role="img" aria-label="Quali-Rang gegen Endrang">'+ticks+
    '<line x1="'+sc(1)+'" y1="'+sc(1)+'" x2="'+sc(mx)+'" y2="'+sc(mx)+'" class="fsa-dg"/>'+dots+
    '<text x="'+(W/2)+'" y="'+(H-0)+'" text-anchor="middle" class="fsa-ax">Quali-Rang</text><text x="10" y="'+(H/2)+'" text-anchor="middle" class="fsa-ax" transform="rotate(-90 10 '+(H/2)+')">Endrang</text></svg>';
  var A=fsaAthletes(L).map(function(a){ var r=a.res.filter(function(r){ return r.x.qrk&&r.x.rd!=null&&r.x.rd<5; }); if(!r.length) return '';
    var up=r.filter(function(z){ return z.x.rk<z.x.qrk; }).length,dn=r.filter(function(z){ return z.x.rk>z.x.qrk; }).length,d=fsaAvg(r.map(function(z){ return z.x.qrk-z.x.rk; }));
    return '<tr'+(FSA.ath===a.id?' class="on"':'')+'><td class="fsa-n"><button type="button" class="lnk" data-fsa="ath" data-v="'+h(FSA.ath===a.id?'':a.id)+'">'+h(fsaNameS(a.n))+'</button></td><td class="num">'+r.length+'</td><td class="num fsa-upt">'+up+'</td><td class="num fsa-dnt">'+dn+'</td><td class="num">'+(d>=0?'+':'')+d.toFixed(1)+'</td></tr>'; }).join('');
  return '<section class="card"><div class="ch"><h2>Von der Quali zum Endrang</h2><span class="h3v">nur Starts in der K.-o.-Runde bzw. den Heats · unter der Linie = Plätze gewonnen</span></div>'+
    '<div class="fsa-two"><div>'+svg+'</div><div class="tw"><table class="fsa-t"><thead><tr><th>Athlet:in</th><th class="num">Rennen</th><th class="num">besser</th><th class="num">schlechter</th><th class="num">Ø Plätze</th></tr></thead><tbody>'+A+'</tbody></table>'+
    '<p class="fsa-note">Klick auf einen Namen zeigt nur diese Punkte. Zeigt, wer im Rennen mit anderen (Heats, Duelle) stärker ist als im Zeitlauf.</p></div></div></section>';
}

/* 4 · qualification gap to the best time, in % (comparable across courses), per athlete over the races */
function fsaGap(L){
  var A=fsaAthletes(L).filter(function(a){ return a.res.some(function(r){ return r.x.qgap!=null; }); });
  if(!A.length) return '';
  var cols=L.filter(function(R){ return R.rows.some(function(x){ return x.qgap!=null; }); });
  var mxv=0; A.forEach(function(a){ a.res.forEach(function(r){ if(r.x.qgap!=null) mxv=Math.max(mxv,r.x.qgap); }); });
  mxv=Math.max(2,Math.min(12,Math.ceil(mxv)));
  var W=260,H=56,sx=function(i){ return 6+i*(W-12)/Math.max(1,cols.length-1); },sy=function(v){ return 6+Math.min(v,mxv)/mxv*(H-12); };
  var rows=A.map(function(a){
    var by={}; a.res.forEach(function(r){ by[r.R.rid]=r.x; });
    var pts=[]; cols.forEach(function(R,i){ var x=by[R.rid]; if(x&&x.qgap!=null) pts.push([sx(i),sy(x.qgap),x,R]); });
    var line=pts.length>1?'<polyline points="'+pts.map(function(p){ return p[0].toFixed(1)+','+p[1].toFixed(1); }).join(' ')+'" class="fsa-ln"/>':'';
    var dots=pts.map(function(p){ return '<circle cx="'+p[0].toFixed(1)+'" cy="'+p[1].toFixed(1)+'" r="3" class="fsa-pt"><title>'+h(p[3].place+' '+fsaDate(p[3].d)+': '+fsaPct(p[2].qgap)+' (Quali '+p[2].qrk+'.)')+'</title></circle>'; }).join('');
    var g=a.res.map(function(r){ return r.x.qgap; }).filter(function(v){ return v!=null; });
    return '<tr><td class="fsa-n">'+h(fsaNameS(a.n))+'</td><td><svg viewBox="0 0 '+W+' '+H+'" class="fsa-sp"><line x1="0" y1="'+sy(0)+'" x2="'+W+'" y2="'+sy(0)+'" class="fsa-gl"/>'+line+dots+'</svg></td>'+
      '<td class="num">'+fsaPct(Math.min.apply(null,g))+'</td><td class="num">'+fsaPct(fsaAvg(g))+'</td><td class="num">'+fsaPct(g[g.length-1])+'</td></tr>';
  }).join('');
  return '<section class="card"><div class="ch"><h2>Rückstand in der Quali</h2><span class="h3v">auf die Bestzeit, in % · oben = näher an der Bestzeit (Skala 0 bis '+mxv+' %)</span></div>'+
    '<div class="tw"><table class="fsa-t"><thead><tr><th>Athlet:in</th><th>Verlauf</th><th class="num">Bester</th><th class="num">Ø</th><th class="num">Letzter</th></tr></thead><tbody>'+rows+'</tbody></table></div></section>';
}

/* 5 · venue history: Swiss results at one venue over the seasons */
function fsaVenueKey(p){ return typeof fsAlias==='function'?fsAlias(lfold(p)).split(' ').filter(function(w){ return w.length>=4; }).sort().join(' '):lfold(p); }
function fsaSameVenue(a,b){ var A=' '+(typeof fsAlias==='function'?fsAlias(lfold(a)):lfold(a))+' ',B=lfold(b).split(' ').filter(function(w){ return w.length>=4&&['mountain','valley','resort'].indexOf(w)<0; });
  return B.some(function(w){ return A.indexOf(' '+w+' ')>=0; }); }
function fsaHist(place,area,g,excludeDid){
  var D=FSA.data; if(!D) return [];
  return D.races.filter(function(R){ return !R.q&&!R.team&&R.area===area&&(!g||R.g===g)&&R.did!==excludeDid&&fsaSameVenue(R.place,place); });
}
function fsaHistTable(L,nat){
  var A={},cols=L;
  L.forEach(function(R){ R.rows.forEach(function(x){ if(x.nat!==nat||!x.rk) return; var a=A[x.id]=A[x.id]||{n:x.n,by:{},best:99}; a.by[R.rid]=x; a.best=Math.min(a.best,x.rk); }); });
  var K=Object.keys(A).sort(function(a,b){ return A[a].best-A[b].best; });
  var pod=cols.map(function(R){ var w=R.rows.filter(function(x){ return x.rk===1; })[0]; return w?fsaNameS(w.n)+' '+w.nat:''; });
  return '<div class="tw fsa-mx"><table class="fsa-t"><thead><tr><th class="stick">Athlet:in</th>'+cols.map(function(R){ return '<th class="fsa-c" title="'+h(R.disc+' · '+R.d)+'"><span>'+fsaSeasonLbl(R.season)+'</span><small>'+fsaDate(R.d)+' '+h(R.disc)+'</small></th>'; }).join('')+'</tr></thead><tbody>'+
    (K.length?K.map(function(k){ var a=A[k]; return '<tr><td class="fsa-n stick">'+h(fsaNameS(a.n))+'</td>'+cols.map(function(R){ var x=a.by[R.rid]; return '<td class="fsa-m">'+(x?'<span class="fsa-k fsa-r'+(x.rd==null?5:x.rd)+'" title="'+h(fsaRdName(R,x.rd)+(x.qrk?' · Quali '+x.qrk+'.':''))+'">'+x.rk+'</span>'+(x.qrk?'<small>Q'+x.qrk+'</small>':''):'')+'</td>'; }).join('')+'</tr>'; }).join(''):'<tr><td colspan="'+(cols.length+1)+'">Keine Schweizer Resultate.</td></tr>')+
    '<tr class="fsa-win"><td class="stick">Sieg</td>'+pod.map(function(p){ return '<td class="fsa-m"><small>'+h(p)+'</small></td>'; }).join('')+'</tr></tbody></table></div>';
}
function fsaVenue(){
  var D=FSA.data,V={};
  D.races.forEach(function(R){ if(!R.q&&!R.team&&R.area===FSA.area&&R.g===FSA.g&&R.place) V[fsaShort(R.place)]=R.place; });
  var names=Object.keys(V).sort(function(a,b){ return a.localeCompare(b,'de'); });
  if(!names.length) return '';
  if(!FSA.venue||!V[FSA.venue]) FSA.venue=names[0];
  var L=fsaHist(V[FSA.venue],FSA.area,FSA.g,null);
  return '<section class="card"><div class="ch"><h2>Historie pro Ort</h2><span class="h3v">alle Saisons im Archiv</span></div>'+
    '<div class="fsa-ctl"><div class="fg grow"><label for="fsa-venue">Ort</label><select class="sel" id="fsa-venue" data-fsav="1">'+names.map(function(n){ return '<option'+(n===FSA.venue?' selected':'')+'>'+h(n)+'</option>'; }).join('')+'</select></div></div>'+
    fsaHistTable(L,FSA.nat)+'</section>';
}
function fsaFoot(){
  return '<p class="fsa-note fsa-foot">Quelle: FIS-Ranglisten (Quali und Final), nur Einzelrennen. Erreichte Runde aus dem Endrang abgeleitet: Parallel mit 16 im K.-o.; Cross in Heats zu viert, Feldgrösse aus der Zahl der Klassierten. '+
    'Duell- und Heat-Details liefert die FIS-Rangliste nicht; dafür bräuchte es die Heat-Ansicht. Das Archiv holt frühere Saisons bei jedem Abgleich nach und nach nach.</p>';
}
/* event page: «Historie an diesem Ort» */
function fsaEvCard(ev){
  if(!ev||!ev.id) return '';
  fsaLoad();
  if(FSA.st!=='ok') return '';
  var g=/-W$/.test(ev.id)?'W':/-M$/.test(ev.id)?'M':'',areas={};
  (ev.races||[]).forEach(function(r){ areas[fsaArea(r.disc)]=1; });
  return Object.keys(areas).map(function(a){
    var L=fsaHist(ev.name,a,g,ev.id).filter(function(R){ return R.d<(ev.frm||'9999'); });
    if(!L.length) return '';
    return '<section class="card fsa"><div class="ch"><h2>Historie an diesem Ort</h2><span class="h3v">'+({sx:'Skicross',sbx:'Snowboardcross',sba:'Snowboard Alpin'})[a]+' · frühere Rennen aus dem FIS-Archiv</span></div>'+fsaHistTable(L,FSA.nat)+'</section>';
  }).join('');
}
var _fsaVD=viewDetail; viewDetail=function(ev){ return _fsaVD(ev)+fsaEvCard(ev); };
document.addEventListener('click',function(e){
  var b=e.target.closest&&e.target.closest('[data-fsa]'); if(!b) return;
  var k=b.getAttribute('data-fsa'),v=b.getAttribute('data-v')||'';
  if(k==='ath') FSA.ath=FSA.ath===v?'':v; else { FSA[k]=v; if(k!=='season') FSA.ath=''; }
  e.preventDefault(); render();
});
document.addEventListener('change',function(e){ var t=e.target; if(t&&t.getAttribute&&t.getAttribute('data-fsav')){ FSA.venue=t.value; render(); } });
