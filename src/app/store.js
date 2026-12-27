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
   the database first, and the next start puts the two together. What could not be read is never written over.

   The app can be open in several tabs, and each has the archive in memory. So a tab never writes over a copy that it does not
   know: what another one has saved is taken in first (keep), and also when somebody goes back to the tab (look). The two are put
   together as when a new version of a shared tree is fetched (merge3). An older version of the app writes without looking. What
   it writes over is still here: this tab then stops, keeps it in the reserve, and says so (stop). */
const UNSAVED='klansagan-unsaved', IN_DB='klansagan-in-db', reserve=k=>k+'-reserve';
/** Where older versions of the app kept an archive outside the database: before it was moved there, or when it did not take it. */
const outside=k=>k==='klansagan-v1'?[k,'kinsaga-v1','slaktarkivet-v1']:[k];
const lsText=x=>{try{return localStorage.getItem(x);}catch(e){return null;}};
const lsGet=x=>{try{return JSON.parse(lsText(x)||'null');}catch(e){return null;}};
const lsPut=(x,text)=>{try{localStorage.setItem(x,text); return true;}catch(e){return false;}};
const lsDel=x=>{try{localStorage.removeItem(x);}catch(e){}};
/** The collections of an archive in objects of their own, so that what is changed in one of the two is not changed in the other. */
const apart=a=>Object.fromEntries(COLS.map(x=>[x,{...a[x]}]));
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
 * What this page knows about the copies of an archive. k, id, t: its place, and its id and its entry in the list if it is a shared tree. ro: what is
 * here is what readers see. on: the copy that the database had when it was last read or written, by copyId, and had: that copy, with its hashes.
 * read: could the database be read? missed: it has an archive that could not be. older: another tab has an older version of the app, so this one has stopped.
 * took: the copy in the reserve that is taken in here and can be removed, by copyId. aside: what is in the reserve must stay as it is. old: what older versions
 * left outside the database, now taken in. place: where the latest copy is: 'db', 'reserve' or '' (nowhere). joined: as in the mark.
 */
const copiesOf=(k,id=null,t=null,ro=false)=>({k,id,t,ro,on:'',had:null,read:true,missed:false,older:false,took:'',aside:false,old:[],place:'db',joined:false});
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
      addEventListener('pagehide',flush); document.addEventListener('visibilitychange',()=>{ if(document.hidden) flush(); else this.look(); }); addEventListener('focus',()=>{ this.look(); });
      document.addEventListener('focusout',()=>setTimeout(()=>{ if(this._stale) this.show(); },300)); // a button that was pressed has had its click by then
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
  /**
   * page, n: what the marks call this page load, and the number of its latest copy. _want, _kept: the changes, counted, and how many of them are saved
   * somewhere. _saving: what the database is asked for, one thing at a time, so that a save that has to try again never lands after a later one.
   */
  page:KinCore.newKey().slice(0,8), n:0, _want:0, _kept:0, _saving:Promise.resolve(''), _look:null, _stale:false,
  /** here: the copies of the open archive. unread: it is not here yet, the browser does not give it out, or this tab has stopped (renderUnread). */
  here:copiesOf('klansagan-v1'), unread:false,
  open(k,id){ const t=id&&Share.st.trees[id]||null; this._kept=this._want; return this.here=copiesOf(k,id,t,Share.readOnly(t)); },
  /** What version of a shared tree a copy goes with. One without a mark goes with the version in the list. */
  goes(c,id){ return c.mark&&c.mark.version!==undefined?c.mark:Share.listed(id); },
  async loadLocal(){
    const h=this.open(Share.lsKey(),Share.st.active), {id,t}=h;
    this.unread=true; Object.assign(ALL,cols(null)); Hist.clear(); // until it has been read there is nothing here to count, publish or save
    let c=null, at=null, save=false;
    try{ c=await IDB.aget(h.k)||null; noteInDb(h.k,c); }catch(e){ console.warn('The archive could not be read',e); h.read=false; }
    if(h!==this.here) return; // another one was opened in the meantime
    this.loaded=true; if(c){ at=this.goes(c,id); this.knows(h,c); }
    /** Take in a copy from outside the database. False if it has nothing that is not there already. */
    const take=o=>{
      const which=KinCore.pickCopy(c,o);
      if(which==='other'){ c=o; at=this.goes(o,id); save=true; return true; }
      const j=which==='both'&&!h.ro&&KinCore.joinCopies(c,o); if(!j||!j.changed) return false; // a reader has made no changes
      if(t&&this.goes(o,id).version<at.version) at=this.goes(o,id); // counted from the older version, the next one that is fetched is merged as it should
      c={...j.data,mark:{page:'',n:0,on:'',joined:true}}; save=true; return true;
    };
    h.aside=!!t&&!!t.lostEdit&&Share.ownTree(t);
    if(!h.aside){
      const u=lsGet(UNSAVED), r=lsGet(reserve(h.k));
      if(u&&u.k===h.k&&u.data){ if(take(u.data)) h.old.push(UNSAVED); else lsDel(UNSAVED); }
      if(r){ if(r.mark){ this.n=Math.max(this.n,r.mark.n); if(!h.read) h.on=r.mark.on; } if(take(r)) h.took=KinCore.copyId(r); else lsDel(reserve(h.k)); }
    }
    const known=inDb().includes(h.k);
    if(!c&&(h.read||!known)){ const old=outside(h.k).filter(x=>lsGet(x)); if(old.length){ c=lsGet(old[0]); at=this.goes(c,id); h.old.push(...old); save=true; } }
    h.missed=!h.read&&(known||!!t&&!c);
    if(h.missed&&!c){ this.canEdit=false; return; }
    if(t){ t.version=c?at.version:0; t.base=c?at.base:null; } // a tree that the database has lost is fetched again: it is not one where everybody has been removed
    Object.assign(ALL,apart(c||{})); h.joined=!!(c&&c.mark&&c.mark.joined); this.unread=false; Share.applyRole();
    if(save) this.saveNow();
  },
  /** Go on without an archive that cannot be read: with an empty one, or with the published version of a shared tree. What is done now waits in the reserve. */
  async goOn(){
    const h=this.here, {t}=h; this.unread=false; Share.applyRole();
    if(t){ // it is on its way, and not empty: "loading" until it is here
      this.loaded=false; renderAll(); t.version=0; t.base=null; await Share.pull().catch(e=>console.error(e)); this.loaded=true;
      if(!t.version&&h===this.here){ this.unread=true; this.canEdit=false; }
    }
    applyView(); Share.updateStatus(); renderAll(true);
  },
  /** The open archive as it is now, also while the example is shown instead of it. */
  archive(){ return apart(this.demo?this.demo.saved:ALL); },
  mark(h,at=h.t){ return {at:new Date().toISOString(),page:this.page,n:++this.n,on:h.on,...(h.t?{version:at.version,base:at.base}:{}),...(h.joined?{joined:true}:{})}; },
  copy(h){ return {...this.archive(),mark:this.mark(h)}; },
  /** Has this page saved it? */
  mine(c){ return !!c.mark&&c.mark.page===this.page; },
  /** The database has the copy c, and what is here builds on it. */
  knows(h,c){
    const {version,base}=this.goes(c,h.id); if(h.id) Share.stored[h.id]={version,base}; if(c.mark) this.n=Math.max(this.n,c.mark.n);
    h.on=KinCore.copyId(c); h.had=h.ro?null:{data:c,hashes:KinCore.hashArchive(c,h.had)};
  },
  /** Can this browser no longer do the same with the tree as when it was opened here? Then a new link has been opened in another tab, or that tab has found the old one replaced. */
  turned(h){ Share.look(); return h.ro!==Share.readOnly(h.t); },
  /** … and what this browser has now is read from the start. */
  async again(){
    const {t}=this.here; if(Share.readOnly(t)&&t.lostEdit) Share.locked(t);
    await this.loadLocal(); applyView(); ui.sel=null; ui.treeKey=null; Share.updateStatus(); renderAll(true);
  },
  queue(fn){ return this._saving=this._saving.then(fn).catch(e=>{console.error(e); return '';}); },
  /**
   * Put the copy c in the database, or beside it if it does not take it. What another tab has saved there is taken in first, and the open archive
   * is copied again, as it is then. Resolves to where it is.
   */
  async keep(h,c){
    let place='', d=null;
    for(let tries=9;tries--;){
      if(this.turned(h)){ if(h===this.here&&!this.demo) await this.again(); return h.place; }
      if(d&&!this.other(h,c,d)){ this.tidy(h,d); place='db'; break; } // it has everything that is here
      if(h.older||!h.read) break;
      if(h===this.here){ this.fromReserve(h); c=this.copy(h); } else c={...c,mark:this.mark(h,c.mark)};
      try{ d=await IDB.aswap(h.k,c,x=>this.mine(x)||KinCore.copyId(x)===h.on); }catch(e){ console.warn('The database did not take the archive',e); break; }
      if(!d){ noteInDb(h.k,c); Share.confirmed(h.id,c.mark); this.knows(h,c); this.tidy(h,c); place='db'; break; }
    }
    if(!place&&this.toReserve(h,c)) place='reserve';
    if(place){ h.old.forEach(lsDel); h.old=[]; }
    h.place=place; updateSaveBar(); return place;
  },
  /** Another tab has saved the copy d. Take it in. True if there is something here that it lacks. */
  other(h,c,d){
    const behind=h.ro?this.goes(d,h.id).version<h.t.version:Share.readOnly(Share.st.trees[h.id]||null); // a reader has nothing but a version, and an editor has more than was saved for a reader
    if(behind){ this.knows(h,d); return true; }
    if(!h.ro&&!KinCore.follows(d.mark,h.on)){ this.stop(h); return true; }
    const left=this.takeIn(h,c,d,h.had?h.had.hashes:{}); this.knows(h,d); return left;
  },
  /**
   * Put a copy that another tab has saved (o) together with what is here: the open archive, or the copy c of one that is not open. base: the hashes
   * of the copy that both were made from. Changed in both, the latest change counts. True if there is something here that o lacks.
   */
  takeIn(h,c,o,base){
    const open=h===this.here, mine=!open?c:this.demo?this.demo.saved:ALL, at=open?h.t:c.mark, v=this.goes(o,h.id), said=x=>!!(x&&x.mark&&x.mark.joined);
    const {data,took,left}=KinCore.merge3(h.ro?KinCore.hashArchive(mine):base,mine,o); Object.assign(mine,data);
    if(h.t&&v.version>at.version){ at.version=v.version; at.base=v.base; if(open) Share.newer=false; }
    if(h.joined===said(h.had&&h.had.data)) h.joined=said(o);
    if(open&&!this.demo){ applyView(); if(took){ Hist.clear(); this.show(); } Share.updateStatus(); updateSaveBar(); }
    return left;
  },
  /** Show what has been taken in. A redraw would take away what somebody is writing on the page, so then it waits until they are done. */
  show(){
    const gone=ui.sel&&ui.sel.type==='person'&&!P(ui.sel.id), fields=/** @type {any[]} */([...document.querySelectorAll('#view input.t,#view textarea,#panel input.t,#panel textarea')]);
    this._stale=!gone&&fields.some(x=>x===document.activeElement||x.value!==x.defaultValue); if(!this._stale) renderAll();
  },
  /**
   * An older version of the app, open in another tab, has saved over what is here, and would do it again. So this tab stops. What is done here goes into
   * the reserve until somebody chooses to go on here (renderUnread). That is shown when the reserve has it.
   */
  stop(h){
    h.older=true; if(h!==this.here) return;
    this.unread=true; this.canEdit=false; Hist.clear(); Share.updateStatus(); setTimeout(()=>renderAll(true));
  },
  /** Somebody comes back to this tab, or it is about to ask the server: take in what other tabs have saved. */
  look(){
    if(this.mode!=='local') return Promise.resolve('');
    return this._look=this._look||this.queue(async()=>{
      const h=this.here; let d=null;
      if(h.read&&!this.unread) try{ d=await IDB.aget(h.k)||null; }catch(e){ console.warn('The archive could not be read',e); }
      if(h!==this.here) return '';
      if(this.turned(h)){ if(!this.unread&&!this.demo) await this.again(); return ''; }
      if(this.unread) return '';
      if(d&&!this.mine(d)&&KinCore.copyId(d)!==h.on){
        const own=this._want>this._kept||/^[^#]/.test(h.on), left=this.other(h,null,d); // a copy that the older version has made itself has nothing that it lacks
        if(h.older?own:left) this.saveNow(); else if(!h.older){ this._kept=this._want; this.tidy(h,d); h.place='db'; updateSaveBar(); }
      }
      if(!h.older) this.fromReserve(h); return '';
    }).finally(()=>{ this._look=null; });
  },
  /** The database has the copy c now. One in the reserve that is older than that, or that has been taken in here, is no longer needed. */
  tidy(h,c){ const r=h.aside?null:lsGet(reserve(h.k)); if(r&&(KinCore.pickCopy(c,r)==='db'||KinCore.copyId(r)===h.took)) lsDel(reserve(h.k)); },
  /** Take in what another tab keeps in the reserve, if it was made from what this page knows. must: also if it was not, as it has to give way. */
  fromReserve(h,c,must){
    const r=h.aside||h.ro?null:lsGet(reserve(h.k)), id=KinCore.copyId(r); if(!r||this.mine(r)||id===h.took) return false;
    const safe=KinCore.follows(r.mark,h.on); if(!safe&&!must) return false;
    this.takeIn(h,c,r,safe&&h.had?h.had.hashes:{}); if(!safe) h.joined=true;
    h.took=id; if(r.mark) this.n=Math.max(this.n,r.mark.n); return true;
  },
  /** Put a copy in the reserve. If there is no room, what older versions have left of the same archive gives way. */
  toReserve(h,c){
    if(h.aside) return false;
    const r=lsGet(reserve(h.k)); if(r&&this.mine(r)&&r.mark.n>=c.mark.n) return true; // what is there is this copy, or a later one
    if(this.fromReserve(h,c,true)) c=h===this.here?this.copy(h):{...c,mark:this.mark(h,c.mark)};
    const text=JSON.stringify(c), put=()=>lsPut(reserve(h.k),text); let ok=put();
    if(!ok){ const old=outside(h.k).map(x=>[x,lsText(x)]).filter(o=>o[1]!==null); old.forEach(([x])=>lsDel(x)); ok=old.length>0&&put(); if(!ok) old.forEach(([x,v])=>lsPut(x,v)); }
    return ok;
  },
  /**
   * Save a shared tree that is not open: one just fetched by its link. mine: this browser could change it until now, or has shared it. Then what waits
   * to be published comes along, and a reserve is left as it is until the tree is opened.
   */
  async saveTree(id,t,data,mine){
    const h=copiesOf('klansagan-tree-'+id,id,t,Share.readOnly(t)), r=lsGet(reserve(h.k)); let d=null;
    try{ d=await IDB.aget(h.k)||null; }catch(e){ h.read=false; }
    if(d){ const at=this.goes(d,id); this.knows(h,d); if(mine&&!h.ro) data=KinCore.merge3(at.base,d,data).data; }
    if(mine) h.aside=!!r; else h.took=KinCore.copyId(r);
    return this.keep(h,{...data,mark:this.mark(h)});
  },
  /**
   * The edit link has been replaced: this browser can only read the tree from now on. What was kept beside the database has living people's
   * details, so it goes. In the browser that shared the tree (own) it stays, until the new link is opened there.
   */
  lockedOut(own){
    const h=this.here, u=lsGet(UNSAVED); Object.assign(h,{ro:true,had:null,took:'',aside:own}); if(own) return;
    [reserve(h.k),...outside(h.k)].forEach(lsDel); if(u&&u.k===h.k) lsDel(UNSAVED);
  },
  saveLocal(){
    if(this.demo) return;
    this._want++; clearTimeout(this._lt); this._lt=setTimeout(()=>this.saveNow(),250);
  },
  /** Save the open archive. Resolves to where it is: 'db', 'reserve' or '' (nowhere). closing: the page may be gone before the database is done. */
  saveNow(closing){
    clearTimeout(this._lt); const h=this.here; if(this.unread&&!h.older) return Promise.resolve('');
    const c=this.copy(h), want=++this._want, kept=place=>{ if(place&&h===this.here) this._kept=Math.max(this._kept,want); return place; };
    if(closing&&!this.turned(h)&&this.toReserve(h,c)) kept('reserve');
    this.queue(async()=>kept(await this.keep(h,c)));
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
  const say=Store.mode!=='local'||Store.demo||!Store.canEdit&&!h.older?'':!h.place?'lost':h.older?'':h.missed?'unread':h.place==='reserve'?'reserve':h.joined?'joined':'';
  if((b.dataset.say||'')===say) return; b.dataset.say=say; b.classList.toggle('on',!!say); if(!say){ b.innerHTML=''; return; }
  const [act,fn]={unread:['Försök igen',()=>Share.reload()],joined:['',()=>{Store.here.joined=false; updateSaveBar(); Store.saveNow();}]}[say]||['Spara säkerhetskopia',()=>Backup.save()];
  b.innerHTML=`<span>${SAVE_SAYS[say]}</span>`+(act?`<button class="btn">${act}</button>`:`<button class="iconbtn" title="Stäng" aria-label="Stäng"><svg width="16" height="16" viewBox="0 0 16 16" stroke="currentColor" stroke-width="1.6"><path d="M4 4l8 8M12 4l-8 8"/></svg></button>`);
  b.querySelector('button').onclick=fn;
}
/** Instead of every page when the browser does not give out an archive that it has: it must not look empty. Or when this tab has stopped (Store.stop). */
function renderUnread(v){
  const {t,older,place}=Store.here;
  if(older){
    v.innerHTML=`<div class="empty" role="alert"><h2>Släktsagan är öppen i en annan flik</h2>
      <p>Den fliken har en äldre version av Släktsagan, som skriver över det du gör här. Stäng den och tryck sedan på ”Fortsätt här”.${place==='reserve'?' Det du har gjort här ligger kvar och läggs ihop med det som finns där.':''}</p>
      <div class="acts"><button class="btn primary">Fortsätt här</button></div></div>`;
    v.querySelector('button').onclick=()=>place?Share.reload():location.reload(); return; // the browser asks first if it is not saved anywhere
  }
  v.innerHTML=`<div class="empty" role="alert"><h2>${t?'Trädet':'Arkivet'} går inte att läsa just nu</h2>
    <p>Webbläsaren lämnar inte ut det. Släktsagan har inte ändrat något i det. Försök igen, eller starta om webbläsaren.</p>
    <div class="acts"><button class="btn primary" data-retry>Försök igen</button><button class="btn" data-on>${t?'Hämta det publicerade trädet':'Börja med ett tomt arkiv så länge'}</button></div></div>`;
  v.querySelector('[data-retry]').onclick=()=>Share.reload();
  v.querySelector('[data-on]').onclick=()=>Store.goOn();
}

export { Hist, updateUndoBtns, Store, setStatus, updateSaveBar, renderUnread };
