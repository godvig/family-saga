/* Släktsagan · store.js — Saving and loading: undo/redo history, IndexedDB and the reserve beside it, the artifact database, photos and voice memories as blobs. */
import { Backup, Unpub } from './backup.js?v=77';
import { purgeLegacyDemo } from './demo.js?v=77';
import { IDB, P, backfillThumbs, fullName, migrateInline } from './domain.js?v=77';
import { renderAll } from './router.js?v=77';
import { Share } from './share.js?v=77';
import { ALL, COLS, KIND, applyView, cols, ui } from './state.js?v=77';
import { $, clone, toast } from './util.js?v=77';

/* ============ Store ============ */
/* ============ Undo / redo ============
   Every write through Store.put/del/putMany is recorded. Writes that happen close together
   (one click that touches several people, an upload and its face framing) become one action. */
const Hist={h:KinCore.createHistory({limit:60}), _t:null, _hold:450, applying:false,
  rec(kind,id,before,after){
    if(this.applying) return;
    if(!Store.canEdit) return;
    const strip=o=>o?JSON.stringify(Object.assign({},o,{updatedAt:0,updatedBy:0})):'';
    if(strip(before)===strip(after)) return;
    this.h.record({kind,id,before:before?clone(before):null,after:after?clone(after):null},this._next||undefined);
    clearTimeout(this._t); this._t=setTimeout(()=>{this.h.close(); this._hold=450; this._next=null; updateUndoBtns();},this._hold);
    updateUndoBtns();
  },
  /** Name the current action; hold keeps it open longer for slow multi-step work. */
  label(l,hold){ if(hold) this._hold=hold; if(this.h.isOpen()) this.h.label(l); this._next=l;
    clearTimeout(this._lt); this._lt=setTimeout(()=>{ if(!this.h.isOpen()) this._next=null; },hold||450); },
  clear(){ this.h.clear(); updateUndoBtns(); },
  describe(g){ if(!g) return '';
    if(g.label) return g.label;
    const ch=g.changes, nm=d=>d?(d.kind==='person'?fullName(d):d.kind==='source'?(d.title||'källa'):(d.name||'')):'';
    if(ch.length===1){const c=ch[0], d=c.after||c.before; return (c.before?c.after?'Ändring av ':'Borttagning av ':'Ny: ')+nm(d);}
    const ppl=ch.filter(c=>c.kind==='person');
    const verb=ppl.every(c=>!c.before)?'Ny: ':ppl.every(c=>!c.after)?'Borttagning av ':'Ändring av ';
    return ppl.length?`${verb}${nm(ppl[0].after||ppl[0].before)}${ppl.length>1?` och ${ppl.length-1} till`:''}`:`${ch.length} ändringar`;
  },
  async run(dir){
    if(!Store.canEdit) return;
    clearTimeout(this._t); this.h.close();
    const r=dir<0?this.h.undo():this.h.redo(); if(!r){toast(dir<0?'Inget att ångra.':'Inget att göra om.'); return;}
    this.applying=true;
    try{ for(const a of r.apply){ if(a.doc) await Store.put(a.doc,{silent:true,nohist:true}); else if(ALL[KIND[a.kind]][a.id]) await Store.del(a.kind,a.id,{silent:true,nohist:true}); } }
    finally{ this.applying=false; }
    if(ui.sel&&ui.sel.type==='person'&&!P(ui.sel.id)) ui.sel=null;
    renderAll(); updateUndoBtns();
    const what=this.describe(r.group);
    toast((dir<0?'Ångrade: ':'Gjorde om: ')+what,5000,{label:dir<0?'Gör om':'Ångra',fn:()=>this.run(-dir)});
  },
};
function updateUndoBtns(){
  const u=$('#undoBtn'), r=$('#redoBtn'); if(!u||!r) return;
  const on=Store.canEdit&&Store.loaded; u.hidden=r.hidden=!on;
  const pu=Hist.h.peekUndo(), pr=Hist.h.peekRedo();
  u.disabled=!pu; r.disabled=!pr;
  u.title=pu?'Ångra: '+Hist.describe(pu)+' (Ctrl+Z)':'Inget att ångra'; r.title=pr?'Gör om: '+Hist.describe(pr)+' (Ctrl+Shift+Z)':'Inget att göra om';
}
/* ============ Where the archive is kept ============
   IndexedDB has one record per archive, the local one and every shared tree: its collections, and a mark that says which
   copy it is and, in a shared tree, what version it goes with (Mark in core.js). They are one record so that they never part.
   A copy that the database does not take is kept beside it, in localStorage: the reserve, one per archive. Every save tries
   the database first, and the next start puts the two together. What could not be read is never written over. */
const UNSAVED='klansagan-unsaved', IN_DB='klansagan-in-db', reserve=k=>k+'-reserve';
/** Where older versions of the app kept an archive outside the database: before it was moved there, or when it did not take it. */
const outside=k=>k==='klansagan-v1'?[k,'kinsaga-v1','slaktarkivet-v1']:[k];
const lsText=x=>{try{return localStorage.getItem(x);}catch(e){return null;}};
const lsGet=x=>{try{return JSON.parse(lsText(x)||'null');}catch(e){return null;}};
const lsPut=(x,text)=>{try{localStorage.setItem(x,text); return true;}catch(e){return false;}};
const lsDel=x=>{try{localStorage.removeItem(x);}catch(e){}};
/**
 * Which archives the database has, as far as is known, so that one it cannot read is not taken for one that does not exist. The first time there
 * is no note of it, but a backup of the user's own archive, a reminder to save one or a tree shared from it tells, if there is no copy outside.
 */
function inDb(){
  let all=lsGet(IN_DB); if(all) return all; const own='klansagan-v1';
  all=!outside(own).some(lsText)&&(['klansagan-backup-'+own,'klansagan-backup-nudged'].some(lsText)||Object.values(Share.st.trees).some(t=>t.created))?[own]:[];
  lsPut(IN_DB,JSON.stringify(all)); return all;
}
function noteInDb(k,c){ const all=inDb(), has=Object.keys(c&&c.persons||{}).length>0; if(all.includes(k)!==has) lsPut(IN_DB,JSON.stringify(has?[...all,k]:all.filter(x=>x!==k))); }
/**
 * What this page knows about the copies of an archive. k, id: its place, and its id if it is a shared tree. on: the copy the database had.
 * read: could the database be read? missed: it has an archive that could not be. spare: the number of the copy in the reserve, if this
 * page may remove it. aside: what is in the reserve must stay as it is. old: what older versions left outside the database, now taken in.
 * place: where the latest copy is: 'db', 'reserve' or '' (nowhere). joined: as in the mark.
 */
const copiesOf=(k,id=null)=>({k,id,on:'',read:true,missed:false,spare:null,aside:false,old:[],place:'db',joined:false});
const Store={
  mode:'loading',col:null,demo:null,canEdit:true,isAdmin:true,myId:null,user:null,assets:null,downloads:null,chains:{},loaded:false,
  async init(){
    let db=null,user=null;
    if(window.claude && typeof window.claude.use==='function'){
      const get=n=>Promise.resolve(window.claude.use(n)).catch(()=>null);
      [db,user,this.assets,this.downloads]=await Promise.all([get('db'),get('user'),get('assets'),get('downloads')]);
    }
    if(db){
      this.mode='db'; this.col=db.collection('tree'); this.user=user;
      if(user){
        try{const w=await user.can('data.write'); if(w===false) this.canEdit=false;}catch(e){}
        try{this.isAdmin=!!(await user.canEdit());}catch(e){this.isAdmin=false;}
        try{this.myId=await user.id();}catch(e){}
      } else this.isAdmin=false;
      this.subscribe();
    }else{
      this.mode='local';
      const j=Share.pendingJoin; if(j){Share.pendingJoin=null; await Share.join(j);}
      await this.loadLocal(); purgeLegacyDemo(); applyView();
      if(j&&j.person&&!Share.waiting&&Share.st.active===j.id) Share.arrive(j.person);
      // IndexedDB is asynchronous and may not finish while a page closes, so what it has not confirmed is also put in the reserve.
      const flush=()=>{ if(this._want>this._kept) this.saveNow(true); };
      addEventListener('pagehide',flush); document.addEventListener('visibilitychange',()=>{ if(document.hidden) flush(); });
      Share.updateStatus(); Share.startPolling();
      setTimeout(()=>Backup.remind(),5000);
      setTimeout(()=>Unpub.nudge((n,pl)=>`Välkommen tillbaka! Du har ${n} från förra gången som inte är publicerad${pl} än.`),1500);
      renderAll();
      migrateInline().then(ch=>{ if(ch){ Share.updateStatus(); renderAll(); } return backfillThumbs(); });
    }
  },
  subscribe(){
    setStatus('', 'Hämtar…');
    let timer=setTimeout(()=>setStatus('warn','Databasen svarar inte ännu'),10000);
    this.col.onSnapshot(snap=>{
      if(!snap.metadata.fromCache){clearTimeout(timer); setStatus('ok',this.canEdit?'Delas & sparas i molnet':'Endast läsning');}
      const T=this.demo?this.demo.saved:ALL;
      for(const c of COLS) T[c]={};
      for(const d of snap.docs){const o=d.data(); if(o&&KIND[o.kind]) T[KIND[o.kind]][d.id]=o;}
      if(this.demo) return;
      this.loaded=true; if(!this._purged){this._purged=true; purgeLegacyDemo();} applyView(); renderAll();
    },err=>{clearTimeout(timer); setStatus('err','Kunde inte läsa data ('+err.code+')'); this.loaded=true; renderAll();});
  },
  /** page, n: what the marks call this page load, and the number of its latest copy. _want, _kept: the changes, counted, and how many of them are saved somewhere. */
  page:KinCore.newKey().slice(0,8), n:0, _want:0, _kept:0, _saving:Promise.resolve(''),
  /** here: the copies of the open archive. unread: it is not here yet, or the browser does not give it out (renderUnread). */
  here:copiesOf('klansagan-v1'), unread:false,
  open(k,id){ this._kept=this._want; return this.here=copiesOf(k,id); },
  async loadLocal(){
    const id=Share.st.active, t=id?Share.st.trees[id]:null, h=this.open(Share.lsKey(),id);
    this.unread=true; Object.assign(ALL,cols(null)); Hist.clear(); // until it has been read there is nothing here to count, publish or save
    const goes=c=>c.mark&&c.mark.version!==undefined?c.mark:Share.listed(id); // one without a mark goes with the version in the list
    let c=null, at=null, save=false;
    try{ c=await IDB.aget(h.k)||null; noteInDb(h.k,c); }catch(e){ console.warn('The archive could not be read',e); h.read=false; }
    if(h!==this.here) return; // another one was opened in the meantime
    this.loaded=true;
    if(c){ at=goes(c); h.on=KinCore.copyId(c); if(t) Share.stored[id]={version:at.version,base:at.base}; if(c.mark) this.n=Math.max(this.n,c.mark.n); }
    /** Take in a copy from outside the database. False if it has nothing that is not there already. */
    const take=o=>{
      const which=KinCore.pickCopy(c,o);
      if(which==='other'){ c=o; at=goes(o); save=true; return true; }
      const j=which==='both'&&!Share.readOnly(t)&&KinCore.joinCopies(c,o); if(!j||!j.changed) return false; // a reader has made no changes
      if(t&&goes(o).version<at.version) at=goes(o); // counted from the older version, the next one that is fetched is merged as it should
      c={...j.data,mark:{page:'',n:0,on:'',joined:true}}; save=true; return true;
    };
    h.aside=!!t&&!!t.lostEdit&&Share.ownTree(t);
    if(!h.aside){
      const u=lsGet(UNSAVED), r=lsGet(reserve(h.k));
      if(u&&u.k===h.k&&u.data){ if(take(u.data)) h.old.push(UNSAVED); else lsDel(UNSAVED); }
      if(r){ if(r.mark){ this.n=Math.max(this.n,r.mark.n); if(!h.read) h.on=r.mark.on; } if(take(r)) h.spare=0; else lsDel(reserve(h.k)); }
    }
    const known=inDb().includes(h.k);
    if(!c&&(h.read||!known)){ const old=outside(h.k).filter(x=>lsGet(x)); if(old.length){ c=lsGet(old[0]); at=goes(c); h.old.push(...old); save=true; } }
    h.missed=!h.read&&(known||!!t&&!c);
    if(h.missed&&!c){ this.canEdit=false; return; }
    if(t){ t.version=c?at.version:0; t.base=c?at.base:null; } // a tree that the database has lost is fetched again: it is not one where everybody has been removed
    Object.assign(ALL,cols(c)); h.joined=!!(c&&c.mark&&c.mark.joined); this.unread=false; Share.applyRole();
    if(save) this.saveNow();
  },
  /** Go on without an archive that cannot be read: with an empty one, or with the published version of a shared tree. What is done now waits in the reserve. */
  async goOn(){
    const h=this.here, t=Share.st.trees[Share.st.active]; this.unread=false; Share.applyRole();
    if(t){ // it is on its way, and not empty: "loading" until it is here
      this.loaded=false; renderAll(); t.version=0; t.base=null; await Share.pull().catch(e=>console.error(e)); this.loaded=true;
      if(!t.version&&h===this.here){ this.unread=true; this.canEdit=false; }
    }
    applyView(); Share.updateStatus(); renderAll(true);
  },
  mark(h,t){ return {at:new Date().toISOString(),page:this.page,n:++this.n,on:h.on,...(t?{version:t.version,base:t.base}:{}),...(h.joined?{joined:true}:{})}; },
  /** Put a copy in the database, or beside it if it does not take it. Resolves to where the copy is. */
  async keep(h,c){
    let place='';
    if(h.read) try{ await IDB.aput(h.k,c); place='db'; }catch(e){ console.warn('The database did not take the archive',e); }
    if(place){ if(h.spare!==null&&h.spare<=c.mark.n){ lsDel(reserve(h.k)); h.spare=null; } noteInDb(h.k,c); Share.confirmed(h.id,c.mark); }
    else if(h.spare>=c.mark.n||this.toReserve(h,c)) place='reserve'; // what is there is this copy, or a later one
    if(place){ h.old.forEach(lsDel); h.old=[]; }
    h.place=place; updateSaveBar(); return place;
  },
  /** Put a copy in the reserve. If there is no room, what older versions have left of the same archive gives way. */
  toReserve(h,c){
    if(h.aside) return false;
    const text=JSON.stringify(c), put=()=>lsPut(reserve(h.k),text); let ok=put();
    if(!ok){ const old=outside(h.k).map(x=>[x,lsText(x)]).filter(o=>o[1]!==null); old.forEach(([x])=>lsDel(x)); ok=old.length>0&&put(); if(!ok) old.forEach(([x,v])=>lsPut(x,v)); }
    if(ok) h.spare=c.mark.n; return ok;
  },
  /** Save a shared tree that is not open: one just fetched by its link. mine: a reserve it already has can hold changes made here. */
  async saveTree(id,t,data,mine){
    const h=copiesOf('klansagan-tree-'+id,id); try{ h.on=KinCore.copyId(await IDB.aget(h.k)); }catch(e){ h.read=false; }
    h.aside=mine&&!!lsGet(reserve(h.k)); return this.keep(h,{...data,mark:this.mark(h,t)});
  },
  /**
   * The edit link has been replaced: this browser can only read the tree from now on. What was kept beside the database has living people's
   * details, so it goes. In the browser that shared the tree (own) it stays, until the new link is opened there.
   */
  lockedOut(own){
    const h=this.here, u=lsGet(UNSAVED); h.spare=null; h.aside=own; if(own) return;
    [reserve(h.k),...outside(h.k)].forEach(lsDel); if(u&&u.k===h.k) lsDel(UNSAVED);
  },
  saveLocal(){
    if(this.demo) return;
    this._want++; clearTimeout(this._lt); this._lt=setTimeout(()=>this.saveNow(),250);
  },
  /** Save the open archive. Resolves to where it is: 'db', 'reserve' or '' (nowhere). closing: the page may be gone before the database is done. */
  saveNow(closing){
    clearTimeout(this._lt); if(this.unread) return Promise.resolve('');
    const h=this.here, a=this.demo?this.demo.saved:ALL, c={...Object.fromEntries(COLS.map(x=>[x,{...a[x]}])),mark:this.mark(h,Share.cur())};
    const want=++this._want, kept=place=>{ if(place&&h===this.here) this._kept=Math.max(this._kept,want); return place; };
    if(closing&&this.toReserve(h,c)) kept('reserve');
    // one at a time, so that a save that has to try again never lands after a later one
    this._saving=this._saving.then(()=>this.keep(h,c)).catch(e=>{console.error(e); return '';}).then(kept);
    Share.changed();
    if(!this._persistAsked&&Object.keys(ALL.persons).length&&navigator.storage&&navigator.storage.persist){this._persistAsked=true; navigator.storage.persisted().then(y=>y||navigator.storage.persist()).catch(()=>{});}
    return this._saving;
  },
  /** Is the open archive saved as it is now? What waits to be saved is saved first, and so is what is changed meanwhile. */
  async settled(){ await this._saving; while(this._want>this._kept&&await this.saveNow()); return this._want<=this._kept; },
  async write(id,fn){
    const prev=this.chains[id]||Promise.resolve();
    const next=prev.catch(()=>{}).then(fn);
    this.chains[id]=next; return next;
  },
  async retry(fn){
    for(let i=0;;i++){
      try{return await fn();}catch(e){
        if(i<4&&(e&&(e.code==='unavailable'||e.code==='resource_exhausted'))){await new Promise(r=>setTimeout(r,400*(i+1)+Math.random()*300));continue;}
        throw e;
      }
    }
  },
  stamp(o){o.updatedAt=new Date().toISOString(); if(this.myId) o.updatedBy=this.myId; return o;},
  put(obj,{silent,nohist}={}){
    obj=this.stamp(clone(obj));
    if(!nohist) Hist.rec(obj.kind,obj.id,ALL[KIND[obj.kind]][obj.id],obj);
    ALL[KIND[obj.kind]][obj.id]=obj; applyView();
    if(!silent) renderAll();
    if(this.demo) return Promise.resolve();
    if(this.mode==='db'){
      return this.write(obj.id,()=>this.retry(()=>this.col.doc(obj.id).set(obj))).catch(e=>{
        if(e&&e.code==='quota_exceeded') toast('Databasen är full – ta bort något först.');
        else if(e&&e.code==='invalid_argument'){toast('Du har inte behörighet att ändra i det här trädet.',5000); this.canEdit=false; renderAll();}
        else toast('Kunde inte spara: '+(e&&e.code||e));
      });
    } else {this.saveLocal(); return Promise.resolve();}
  },
  del(kind,id,{silent,nohist}={}){
    if(!nohist) Hist.rec(kind,id,ALL[KIND[kind]][id],null);
    delete ALL[KIND[kind]][id]; applyView();
    if(!silent) renderAll();
    if(this.demo) return Promise.resolve();
    if(this.mode==='db') return this.write(id,()=>this.retry(()=>this.col.doc(id).delete())).catch(e=>toast('Kunde inte ta bort: '+(e&&e.code||e)));
    this.saveLocal(); return Promise.resolve();
  },
  async putMany(objs,onProgress){
    let done=0; const queue=objs.slice();
    for(const o of queue){this.stamp(o); Hist.rec(o.kind,o.id,ALL[KIND[o.kind]][o.id],o); ALL[KIND[o.kind]][o.id]=clone(o);} applyView();
    if(this.demo){onProgress&&onProgress(1); renderAll(); return;}
    if(this.mode!=='db'){this.saveLocal(); onProgress&&onProgress(1); renderAll(); return;}
    renderAll();
    const worker=async()=>{while(queue.length){const o=queue.shift(); await this.write(o.id,()=>this.retry(()=>this.col.doc(o.id).set(clone(o)))).catch(e=>{console.warn(e)}); done++; onProgress&&onProgress(done/objs.length);}};
    await Promise.all([worker(),worker(),worker()]);
  }
};
function setStatus(cls,txt){const s=$('#status'); s.className='status '+cls; const short={'Sparas bara i den här webbläsaren':'Lokalt','Delas & sparas i molnet':'Delat','Endast läsning':'Läsläge','Hämtar…':'Hämtar…','Databasen svarar inte ännu':'Väntar…'}[txt]; s.querySelector('span').textContent=short||txt; s.title=txt;}


/* When the archive could not be saved or read as usual, a line under the header says so for as long as it is so. */
const SAVE_SAYS={
  lost:'Dina ändringar kunde inte sparas. Webbläsarens lagring kan vara full. De försvinner när du stänger sidan, så spara en säkerhetskopia.',
  unread:'Arkivet går inte att läsa just nu. Det du gör sparas för sig i webbläsaren och läggs ihop med arkivet när det går igen.',
  reserve:'Webbläsaren kan inte spara i arkivet just nu. Dina ändringar ligger för sig i webbläsaren och läggs in när det går igen.',
  joined:'Ändringar som inte hade kunnat sparas har lagts ihop med arkivet. Något du tagit bort kan ha kommit tillbaka.',
};
function updateSaveBar(){
  const b=$('#saveBar'), h=Store.here; if(!b) return;
  const say=Store.mode!=='local'||Store.demo||!Store.canEdit?'':!h.place?'lost':h.missed?'unread':h.place==='reserve'?'reserve':h.joined?'joined':'';
  if((b.dataset.say||'')===say) return; b.dataset.say=say; b.classList.toggle('on',!!say); if(!say){ b.innerHTML=''; return; }
  const [act,fn]={unread:['Försök igen',()=>Share.reload()],joined:['',()=>{Store.here.joined=false; updateSaveBar(); Store.saveNow();}]}[say]||['Spara säkerhetskopia',()=>Backup.save()];
  b.innerHTML=`<span>${SAVE_SAYS[say]}</span>`+(act?`<button class="btn">${act}</button>`:`<button class="iconbtn" title="Stäng" aria-label="Stäng"><svg width="16" height="16" viewBox="0 0 16 16" stroke="currentColor" stroke-width="1.6"><path d="M4 4l8 8M12 4l-8 8"/></svg></button>`);
  b.querySelector('button').onclick=fn;
}
/** Instead of every page when the browser does not give out an archive that it has: it must not look empty. */
function renderUnread(v){
  const t=Share.st.trees[Share.st.active];
  v.innerHTML=`<div class="empty" role="alert"><h2>${t?'Trädet':'Arkivet'} går inte att läsa just nu</h2>
    <p>Webbläsaren lämnar inte ut det. Släktsagan har inte ändrat något i det. Försök igen, eller starta om webbläsaren.</p>
    <div class="acts"><button class="btn primary" data-retry>Försök igen</button><button class="btn" data-on>${t?'Hämta det publicerade trädet':'Börja med ett tomt arkiv så länge'}</button></div></div>`;
  v.querySelector('[data-retry]').onclick=()=>Share.reload();
  v.querySelector('[data-on]').onclick=()=>Store.goOn();
}

export { Hist, updateUndoBtns, Store, setStatus, updateSaveBar, renderUnread };
