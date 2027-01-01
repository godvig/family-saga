/* Släktsagan · domain.js — Family logic on top of the store: names, places, relatives, ancestors, blobs and thumbnails. */
import { loadImg } from './media.js?v=82';
import { renderAll, select, setFocus } from './router.js?v=82';
import { Share } from './share.js?v=82';
import { ALL, S, applyView, bumpRev, ui } from './state.js?v=82';
import { Store } from './store.js?v=82';
import { NOW_Y, clone, dateKey, esc, norm, toast, uid, yearOf } from './util.js?v=82';

/* ============ Domain helpers ============ */
const P=id=>S.persons[id];
/* Call name (tilltalsnamn): p.callName is normally one of the given names. */
const givenName=p=>ui.nameMode==='call'?(p.callName||(p.given||'').trim().split(/\s+/)[0]||''):(p.given||'');
const shortName=p=>p?(p.callName||p.given||fullName(p)):'Okänd';
const fullName=p=>p?([givenName(p),p.surname].filter(Boolean).join(' ')||'Namnlös'):'Okänd';
/** Kinds of former name, as in GEDCOM's NAME TYPE. */
const NAME_TYPES={birth:'Födelsenamn',married:'Namn i tidigare gifte',aka:'Annat tidigare namn'};
/**
 * Former names in the Swedish way: "f. Sjöberg" for a birth surname, otherwise "tidigare Lisbeth",
 * "tidigare Lena Sjöberg". Empty when there are none.
 */
function formerNamesText(p){
  const out=[]; for(const n of (p&&p.formerNames)||[]){
    const nm=[n.given,n.surname].filter(Boolean).join(' '); if(!nm) continue;
    out.push(n.type==='birth'&&!n.given?'f. '+n.surname:(n.type==='birth'?'f. ':'tidigare ')+nm);
  }
  return out.join(', ');
}
/** Every name someone has gone by, for search and duplicate checks. */
const allNames=p=>[fullName(p),...((p&&p.formerNames)||[]).map(n=>[n.given||p.given,n.surname||p.surname].filter(Boolean).join(' '))].join(' ');
/** Given names with the call name underlined, Swedish style. */
const givenHtml=p=>{const g=p.given||''; if(!p.callName) return esc(g); const ws=g.split(/\s+/); const i=ws.findIndex(w=>w.replace(/[()]/g,'')===p.callName);
  return i<0?esc(g)+` <span class="muted">(${esc(p.callName)})</span>`:ws.map((w,j)=>j===i?`<u class="tn" title="Tilltalsnamn">${esc(w)}</u>`:esc(w)).join(' ');};
const fullHtml=p=>ui.nameMode==='call'?esc(fullName(p)):([givenHtml(p),esc(p.surname||'')].filter(Boolean).join(' ')||'Namnlös');
/** Two letters for a card without a photo: the name they went by (tilltalsnamn) and the surname. */
const initials=p=>{const ok=x=>x&&/^[A-ZÅÄÖÉŁ]/i.test(x)&&!/^(av|von|de|af|van)$/i.test(x);
  const gs=String(p.given||'').split(/\s+/).filter(ok), ss=String(p.surname||'').split(/\s+/).filter(ok);
  const first=(p.callName&&ok(p.callName)?p.callName:gs[0])||ss[0]||'?';
  const second=ss.length?(first===ss[0]?ss[1]:ss[0]):gs.find(w=>w!==first&&!/^[IVX]+$/.test(w));
  return (first[0]+(second?second[0]:'')).toUpperCase();};
/* Certainty: how sure the researcher is that the person existed and belongs where they stand.
   No field means attested (belagd); unknown values read as attested and are left alone. */
const certOf=p=>KinCore.certaintyOf(p);
const CERT_SV=KinCore.CERTAINTY_SV;
const CERT_HINT='Belagd: du har sett källan själv. Trolig: flera uppgifter pekar åt samma håll. Overifierad: hämtad från någon annans träd eller en gissning.';
/** A small label for a probable or unverified person, '' for an attested one. As a button when it opens the choice. */
function certTag(p,button){const c=certOf(p); if(!c) return ''; const inner=`<span class="cert-ico" aria-hidden="true">${c==='unverified'?'?':''}</span>${CERT_SV[c]}`;
  return button?`<button type="button" class="cert-tag cert-${c}" data-cert title="Hur säker är personen? Tryck för att ändra">${inner}</button>`:`<span class="cert-tag cert-${c}" title="${CERT_SV[c]}">${inner}</span>`;}
function lifespan(p){const b=yearOf(p.birthDate),d=yearOf(p.deathDate); if(!b&&!d) return p.deceased?'†':''; return (b||'?')+' – '+(d||(p.deceased?'?':b&&NOW_Y-b<105?'':'?'));}
const sexColor=p=>p&&p.sex==='M'?'var(--male)':p&&p.sex==='K'?'var(--female)':'var(--unk)';
const placeName=id=>id&&S.places[id]?S.places[id].name:'';
/* Children by parent, rebuilt only when the set of people shown changes (applyView and
   withAll swap S.persons for a new object, so its identity is the cache key). Walking the
   whole archive for every children() call made one edit cost ~120 ms at 1 500 people. */
let _kidsOf=null,_kids=new Map();
function kidsIndex(){
  if(_kidsOf===S.persons) return _kids;
  const m=new Map(); for(const c of Object.values(S.persons)) for(const k of [c.fatherId,c.motherId]) if(k){ let a=m.get(k); if(!a) m.set(k,a=[]); if(!a.includes(c)) a.push(c); }
  const key=new Map(); const k=c=>{let v=key.get(c); if(v===undefined){v=dateKey(c.birthDate)||9999; key.set(c,v);} return v;};
  for(const a of m.values()) if(a.length>1) a.sort((x,y)=>k(x)-k(y));
  _kidsOf=S.persons; _kids=m; return m;
}
function children(id){const a=kidsIndex().get(id); return a?a.slice():[];}
function partners(p){const set=new Set(p.spouseIds||[]); for(const c of children(p.id)){const o=c.fatherId===p.id?c.motherId:c.fatherId; if(o) set.add(o);} set.delete(p.id); return [...set].map(P).filter(Boolean);}
function siblings(p){if(!p.fatherId&&!p.motherId) return []; return Object.values(S.persons).filter(s=>s.id!==p.id&&((p.fatherId&&s.fatherId===p.fatherId)||(p.motherId&&s.motherId===p.motherId))).sort((a,b)=>(dateKey(a.birthDate)||9999)-(dateKey(b.birthDate)||9999));}
const isImg=m=>/^image\//.test(m&&m.contentType||'');
const isAudio=m=>/^audio\//.test(m&&m.contentType||'');
/** Profile image entry (media item) for a person, or null. */
function avatarMedia(p){const imgs=(p.media||[]).filter(isImg); return imgs.find(m=>m.profile)||imgs[0]||null;}
/* Photo framing: m.focus={x,y,z,nw,nh}. x/y = point (0–1) of the image that should sit
   in the centre of the frame, z = zoom (1 = just covers the frame), nw/nh = natural size.
   Returns the image box in % of a frame with aspect ratio A (width/height). */
function cropPct(m,A){const f=m&&m.focus; if(!f||!f.nw||!f.nh) return null;
  const s=Math.max(A/f.nw,1/f.nh)*(f.z||1), w=f.nw*s, h=f.nh*s;
  const l=Math.min(0,Math.max(A-w,A/2-f.x*w)), t=Math.min(0,Math.max(1-h,.5-f.y*h));
  return {w:w/A*100,h:h*100,l:l/A*100,t:t*100};}
/** <img> for a person's avatar in a frame of aspect A, honouring the saved framing. If it can't be fetched the initials take its place. */
function avImg(p,A=1){const m=avatarMedia(p); if(!m) return ''; const c=cropPct(m,A), or=`data-ini="${esc(initials(p))}" onerror="this.replaceWith(this.dataset.ini)"`;
  return c?`<img src="${esc(thumbUrl(m))}" alt="" style="position:absolute;max-width:none;object-fit:fill;width:${c.w}%;height:${c.h}%;left:${c.l}%;top:${c.t}%" ${or}>`:`<img src="${esc(thumbUrl(m))}" alt="" ${or}>`;}
/* ---- Image store ----
   Photos live in IndexedDB on this device (localStorage is far too small) and are
   referenced from the data as "kl:<id>". In a shared tree they are also stored on the
   server, each one encrypted with the tree's key, and fetched when first needed. */
const BLOB={}, BLOB_WAIT=new Set();
/* IndexedDB, two stores: "blobs" (photos, voice memories) and "archive" (the text of each
   archive: the local one and every shared tree, keyed like the old localStorage keys).
   The version stays at 2: an older version of the app cannot open a later one. */
const IDB={_db:null,
  open(){return this._db||(this._db=new Promise((ok,bad)=>{const r=indexedDB.open('klansagan',2);
    r.onupgradeneeded=()=>{const db=r.result; for(const n of ['blobs','archive']) if(!db.objectStoreNames.contains(n)) db.createObjectStore(n);};
    r.onsuccess=()=>{const db=r.result; db.onversionchange=()=>{db.close(); IDB._db=null;}; ok(db);}; r.onerror=()=>bad(r.error); r.onblocked=()=>bad(new Error('blocked'));}));},
  /** One transaction. A connection can be lost while the app is open: then the database is opened again and the same is tried once more. */
  async tx(mode,fn,store='blobs',again=true){
    const from=this.open();
    try{ const db=await from; return await new Promise((ok,bad)=>{const t=db.transaction(store,mode); const st=t.objectStore(store); const out=fn(st); t.oncomplete=()=>ok(out?out.result:undefined); t.onerror=e=>bad(e.target.error); t.onabort=()=>bad(t.error||new Error('aborted'));}); }
    catch(e){
      if(e&&e.name==='QuotaExceededError') throw e; // it is full, and would be the next time too
      if(this._db===from) this._db=null; from.then(db=>db.close(),()=>{});
      if(!again) throw e; return this.tx(mode,fn,store,false);
    }
  },
  get(id){return this.tx('readonly',st=>st.get(id));},
  put(id,v){return this.tx('readwrite',st=>st.put(v,id));},
  /* the archive itself: a browser that has no IndexedDB at all keeps it in localStorage */
  async aget(k){return typeof indexedDB==='undefined'?JSON.parse(localStorage.getItem(k)||'null'):this.tx('readonly',st=>st.get(k),'archive');},
  /** Put v there, unless what is there is another copy than one that this page knows (same): then nothing is written, and that copy is the answer. */
  async aswap(k,v,same){
    let other=null; const swap=(d,put)=>{ other=d&&!same(d)?d:null; if(!other) put(); };
    if(typeof indexedDB==='undefined') swap(JSON.parse(localStorage.getItem(k)||'null'),()=>localStorage.setItem(k,JSON.stringify(v)));
    // reading and writing a large archive takes a moment each on a phone: with a question in between, whoever is using the page does not have to wait for both
    else await this.tx('readwrite',st=>{const q=st.get(k); q.onsuccess=()=>swap(q.result,()=>{ st.getKey(k).onsuccess=()=>st.put(v,k); });},'archive');
    return other;
  },
};
const PIXEL='data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
const blobId=m=>m&&typeof m.url==='string'&&m.url.startsWith('kl:')?m.url.slice(3):null;
/** URL to show for a media item. Stored photos load in the background and the page redraws. */
/** Small version for trees, lists and avatars; falls back to the full image. */
/* Photos added before 2026-11-15 have soft 240 px thumbnails. Rather than changing the documents
   (which in a shared tree would collide with everyone else doing the same), each device makes its
   own sharper 480 px copy from the full photo and keeps it locally under "t2:<photo id>". */
const T2=m=>'t2:'+blobId(m);
function thumbUrl(m){ if(!m) return ''; if(!m.tv&&m.thumb&&BLOB[T2(m)]) return BLOB[T2(m)]; if(m.thumb){ const tid=blobId({url:m.thumb}); if(BLOB[tid]) return BLOB[tid]; const fid=blobId(m); if(fid&&BLOB[fid]) return BLOB[fid]; return murl({url:m.thumb}); } return murl(m); }
/** Scale a data URL down to at most `max` px on the long side. */
/**
 * Draw an image at a smaller size without the blur and jagged edges of one big drawImage step:
 * halve it repeatedly with high-quality smoothing, then do the last bit in one go.
 */
function resample(img,w,h){
  let src=img, sw=img.naturalWidth||img.width, sh=img.naturalHeight||img.height;
  while(sw/2>=w&&sh/2>=h){ const c=document.createElement('canvas'); c.width=Math.round(sw/2); c.height=Math.round(sh/2);
    const x=c.getContext('2d'); x.imageSmoothingEnabled=true; x.imageSmoothingQuality='high'; x.drawImage(src,0,0,c.width,c.height); src=c; sw=c.width; sh=c.height; }
  const c=document.createElement('canvas'); c.width=Math.max(1,w); c.height=Math.max(1,h);
  const x=c.getContext('2d'); x.imageSmoothingEnabled=true; x.imageSmoothingQuality='high'; x.drawImage(src,0,0,c.width,c.height); return c;
}
/** Thumbnails are 480 px on the long side: sharp in galleries on high-resolution screens. */
function makeThumb(dataUrl,max=480,q=.82){return loadImg(dataUrl).then(img=>{const k=Math.min(1,max/Math.max(img.naturalWidth,img.naturalHeight));
  return resample(img,Math.round(img.naturalWidth*k),Math.round(img.naturalHeight*k)).toDataURL('image/jpeg',q);});}
/** The full photo if it's here; otherwise ask for it and use the thumbnail meanwhile. */
function bestUrl(m){const id=blobId(m); if(id&&BLOB[id]) return BLOB[id]; if(id) needBlob(id); return thumbUrl(m);}
function murl(m){const id=blobId(m); if(!id) return m?m.url:''; if(BLOB[id]) return BLOB[id]; needBlob(id); return PIXEL;}
let _blobTimer=null;
function needBlob(id){ if(BLOB_WAIT.has(id)) return; BLOB_WAIT.add(id); clearTimeout(_blobTimer); _blobTimer=setTimeout(loadBlobs,30); }
async function loadBlobs(){
  const ids=[...BLOB_WAIT]; let got=0; const missing=[];
  for(const id of ids){ try{const v=await IDB.get(id); if(v){BLOB[id]=v; got++; BLOB_WAIT.delete(id);} else missing.push(id);}catch(e){missing.push(id);} }
  if(missing.length&&Share.cur()){ try{ got+=await Share.fetchBlobs(missing); }catch(e){console.warn('Kunde inte hämta bilder',e);} }
  missing.forEach(id=>{ if(!BLOB[id]) setTimeout(()=>BLOB_WAIT.delete(id),30000); else BLOB_WAIT.delete(id); });
  if(got){ bumpRev(); renderAll(); if(ui.sel) select(ui.sel.type,ui.sel.id); }
}
/**
 * Make sure a media item's image is loaded, and return a usable URL. none: what to return if it is not to be had, or is the empty picture, which earlier
 * versions have put in backups. ask: may the server be asked for it?
 */
async function blobUrl(m,none=PIXEL,ask=true){const id=blobId(m); let v=id?BLOB[id]:m.url;
  if(id&&!v){ v=await IDB.get(id).catch(()=>null); if(!v&&ask&&Share.cur()){await Share.fetchBlobs([id]); v=BLOB[id];} if(v) BLOB[id]=v; } return v&&v!==PIXEL?v:none;}
async function storeBlob(dataUrl){const id=KinCore.b64u(crypto.getRandomValues(new Uint8Array(16))); await IDB.put(id,dataUrl); BLOB[id]=dataUrl; return id;}
/** Move photos embedded in the data (older versions, imports) into the image store. */
async function migrateInline(){
  if(Store.mode==='db'||typeof indexedDB==='undefined') return false; let n=0;
  for(const col of ['persons','places','sources']) for(const was of Object.values(ALL[col])){
    if(!(was.media||[]).some(m=>typeof m.url==='string'&&m.url.startsWith('data:'))) continue;
    const o=clone(was), map={}; // never the document itself: what is saved is compared with what it was (Store.takeIn)
    for(const m of o.media) if(typeof m.url==='string'&&m.url.startsWith('data:')){ try{const full=m.url; m.url='kl:'+await storeBlob(full); map[full]=m.url; if(isImg(m)){ m.thumb='kl:'+await storeBlob(await makeThumb(full)); m.tv=2; } delete m.local; n++;}catch(e){return false;} }
    for(const m of o.media) if(m.forImg&&map[m.forImg]) m.forImg=map[m.forImg];
    if(ALL[col][o.id]===was) ALL[col][o.id]=o; }
  if(n){ applyView(); Store.saveNow(); }
  return n>0;
}
/** Give older photos a thumbnail, using full images already on this device. */
async function backfillThumbs(){
  if(Store.mode==='db'||Store.demo||typeof indexedDB==='undefined') return 0; let n=0;
  for(const col of ['persons','places','sources']) for(const id of Object.keys(ALL[col])){ const o=ALL[col][id];
    const todo=(o.media||[]).filter(m=>isImg(m)&&blobId(m)&&!m.thumb); if(!todo.length) continue;
    const q=clone(o); let ch=false;
    for(const m of q.media){ if(!(isImg(m)&&blobId(m)&&!m.thumb)) continue;
      const full=BLOB[blobId(m)]||await IDB.get(blobId(m)).catch(()=>null); if(!full) continue;
      try{ m.thumb='kl:'+await storeBlob(await makeThumb(full)); m.tv=2; ch=true; n++; }catch(e){} }
    if(ch) ALL[col][id]=q; }
  if(n){ applyView(); Store.saveNow(); Share.updateStatus(); renderAll(); }
  n+=await sharpenOldThumbs();
  return n;
}
async function sharpenOldThumbs(){
  let n=0;
  for(const col of ['persons','places','sources']) for(const o of Object.values(ALL[col])) for(const m of o.media||[]){
    if(!isImg(m)||m.tv||!m.thumb||!blobId(m)||BLOB[T2(m)]) continue;
    let t=await IDB.get(T2(m)).catch(()=>null);
    if(!t){ const full=BLOB[blobId(m)]||await IDB.get(blobId(m)).catch(()=>null); if(!full) continue;
      try{ t=await makeThumb(full); await IDB.put(T2(m),t); }catch(e){ continue; } }
    BLOB[T2(m)]=t; n++; }
  if(n){ ui.treeKey=null; renderAll(); }
  return n;
}
/** All image ids referenced by the archive. */
function blobRefs(data){const out=new Set(); for(const col of ['persons','places','sources']) for(const o of Object.values(data[col]||{})) for(const m of o.media||[]){const id=blobId(m); if(id) out.add(id); const t=blobId({url:m.thumb}); if(t) out.add(t);} return out;}
function avatarUrl(p){const imgs=(p.media||[]).filter(isImg); const m=imgs.find(m=>m.profile)||imgs[0]; return m?thumbUrl(m):null;}
/** "Jag": in a shared tree this browser's own choice first, then the tree's flag. */
/* "Jag". In a shared tree it is this browser's own choice. The tree's home flag travels with
   the tree, so it only counts in the browser that created the share (it is the sharer's);
   someone who joined through a link has no "jag" until they pick one. */
const homeIn=ps=>{
  if(Store.mode!=='db'&&Share.cur()){const me=Share.meId(); if(me&&ps[me]) return ps[me]; if(!Share.ownTree()) return undefined;}
  return Object.values(ps).find(p=>p.home);
};
const homePerson=()=>homeIn(S.persons);
function goHome(){const h=homePerson(); if(h) setFocus(h.id); else {const first=Object.values(S.persons).sort((a,b)=>(a.createdAt||'').localeCompare(b.createdAt||''))[0]; if(first) setFocus(first.id);} ui.sel=null; ui.treeKey=null; ui.plQuery=''; if(location.hash!=='#trad') location.hash='trad'; else renderAll(true); window.scrollTo(0,0);}
async function setHome(id){
  if(Store.mode!=='db'&&Share.setMe(id)){ ui.treeKey=null; renderAll(true); toast('★ '+fullName(P(id))+' är markerad som ”jag” i den här webbläsaren. Startsidan och släktskap utgår nu härifrån.',4500); return; }
  for(const p of Object.values(ALL.persons)) if(p.home&&p.id!==id){const q=clone(p); delete q.home; await Store.put(q,{silent:true});} const q=clone(P(id)); q.home=true; await Store.put(q); toast('★ '+fullName(q)+' är markerad som ”jag”. Startsidan och släktskap utgår nu härifrån.',4500);}
function ancestorsOf(id,max=50){const out=new Set();const walk=(i,d)=>{const p=P(i);if(!p||d>max)return;for(const k of ['fatherId','motherId']){if(p[k]&&!out.has(p[k])){out.add(p[k]);walk(p[k],d+1);}}};walk(id,0);return out;}
function descendantsOf(id){const out=new Set();const walk=i=>{for(const c of children(i)){if(!out.has(c.id)){out.add(c.id);walk(c.id);}}};walk(id);return out;}
function scopeSet(scope){
  const f=ui.focus&&P(ui.focus)?ui.focus:null;
  if(scope==='alla'||!f) return null;
  const s=scope==='anor'?ancestorsOf(f):descendantsOf(f); s.add(f); return s;
}
/** All dated facts for a person (birth, death, events) */
/* Events that name a second person ("Vigsel med Anette") are stored once, with the person they
   were entered on, and shown for both. sharedIndex maps the second person to [owner, event]. */
let _shOf=null,_sh=new Map();
function sharedIndex(){
  if(_shOf===S.persons) return _sh;
  const m=new Map(); for(const o of Object.values(S.persons)) for(const e of o.events||[]) if(e.withId&&e.withId!==o.id){ const a=m.get(e.withId)||[]; a.push([o,e]); m.set(e.withId,a); }
  _shOf=S.persons; _sh=m; return m;
}
/** A person's life as events. opts.own: only their own events (for counts where a shared one would count twice). */
function lifeEvents(p,opts={}){
  const ev=[];
  if(p.birthDate||p.birthPlace) ev.push({type:'Född',date:p.birthDate,placeId:p.birthPlace,fixed:'birth'});
  for(const e of p.events||[]) ev.push(Object.assign({},e));
  if(!opts.own){ const mine=new Set((p.events||[]).map(e=>e.type+'|'+(e.date||'')+'|'+(e.withId||'')));
    for(const [o,e] of sharedIndex().get(p.id)||[]) if(!mine.has(e.type+'|'+(e.date||'')+'|'+o.id)) ev.push({...e,withId:o.id,ownerId:o.id}); }
  if(p.deathDate||p.deathPlace) ev.push({type:'Död',date:p.deathDate,placeId:p.deathPlace,fixed:'death'});
  return ev.sort((a,b)=>{const ka=dateKey(a.date),kb=dateKey(b.date); if(a.fixed==='birth') return -1; if(b.fixed==='birth') return 1; if(a.fixed==='death'&&kb!=null) return ka==null?1:ka-kb; return (ka??9e9)-(kb??9e9);});
}
function ensurePlace(name){
  name=String(name||'').trim(); if(!name) return {id:'',created:null};
  const n=norm(name);
  const ex=Object.values(S.places).find(pl=>norm(pl.name)===n);
  if(ex) return {id:ex.id,created:null};
  const pl={kind:'place',id:uid('pl'),name}; S.places[pl.id]=pl; return {id:pl.id,created:pl};
}
function ageAt(p){const b=yearOf(p.birthDate),d=yearOf(p.deathDate); if(b&&d) return d-b; return null;}
function personLabel(p){const ls=lifespan(p); return fullName(p)+(ls?' ('+ls.replace(/\s/g,'')+')':'');}

export { certOf, CERT_SV, CERT_HINT, certTag, sharpenOldThumbs, resample, bestUrl, NAME_TYPES, formerNamesText, allNames, sharedIndex, P, givenName, shortName, fullName, givenHtml, fullHtml, initials, lifespan, sexColor, placeName, children, partners, siblings, isImg, isAudio, avatarMedia, cropPct, avImg, BLOB, BLOB_WAIT, IDB, PIXEL, blobId, thumbUrl, makeThumb, murl, _blobTimer, needBlob, loadBlobs, blobUrl, storeBlob, migrateInline, backfillThumbs, blobRefs, avatarUrl, homeIn, homePerson, goHome, setHome, ancestorsOf, descendantsOf, scopeSet, lifeEvents, ensurePlace, ageAt, personLabel };
