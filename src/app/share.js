/* Släktsagan · share.js — Sharing: end-to-end encrypted trees on Supabase, publish, merge, history. */
import { Unpub } from './backup.js?v=83';
import { BLOB, IDB, P, blobRefs, fullName, homePerson, migrateInline } from './domain.js?v=83';
import { confirmBox, modal } from './modal.js?v=83';
import { renderAll, route, setFocus } from './router.js?v=83';
import { trees } from './start.js?v=83';
import { ALL, applyView, cols, ui } from './state.js?v=83';
import { Hist, Store, setStatus } from './store.js?v=83';
import { $, esc, toast } from './util.js?v=83';

/* ============ When something goes wrong ============ */
/** An error whose text is written for the user. All others (a browser's "Failed to fetch", the database's own words) are never shown. */
class Said extends Error{ constructor(text,code='',raw=''){super(text); this.code=code; this.raw=raw;} }
/** Sharing does not answer: the project is paused or out of order, or this browser has no connection. */
const down=()=>new Said(navigator.onLine===false?'Du är inte ansluten till internet.':'Delningen svarar inte just nu.','down');
const WRONG='något gick fel.', BAD_LINK='länken verkar vara fel, ofullständig eller utbytt. Kopiera hela länken igen, eller be om en ny.', NO_TREE='Trädet finns inte (länken kan vara fel eller trädet borttaget).';
/** What the database itself says (raise exception in supabase/migrations), in Swedish. */
const DB_SV={conflict:'någon publicerade samtidigt – försök igen.',forbidden:'länken saknar skrivrätt.','not found':'det delade trädet finns inte längre.','payload too large':'en bild eller ett röstminne är för stort att dela.'};
/** What to tell the user when something could not be done. kept: what is still as it was, said when nobody knows more than that it went wrong. */
const failed=(what,e,kept)=>{ const say=e instanceof Said?e.message:WRONG, no=e.code==='down'; return (no?'':what+': ')+say+(no||say===WRONG?' '+kept:''); };
/** Does the database lack a function, because a file in supabase/migrations has not been run? */
const lacks=(e,fn)=>e.code==='server'&&RegExp(fn+'|PGRST202|function|404','i').test(e.raw);

/* ============ The list of shared trees ============
   All tabs have the same list, and each has the tree of its own that it had when it is loaded again. */
const LIST='klansagan-shares', OPEN='klansagan-open';
const kept=(where,k)=>{try{return window[where].getItem(k);}catch(e){return null;}};
const keep=(where,k,text)=>{try{window[where].setItem(k,text); return true;}catch(e){return false;}};
const listOf=text=>{let l=null; try{l=JSON.parse(text||'null');}catch(e){} return l||{active:null,trees:{}};};
/** Make o what x is. It stays the same object, as others hold on to it. */
const become=(o,x)=>{for(const f of Object.keys(o)) if(!(f in x)) delete o[f]; return Object.assign(o,x);};

/* ============ SHARING (Supabase, end-to-end encrypted) ============
   A shared tree lives on the server only as ciphertext. The key is in the link's
   #fragment, so only people with the link can read it. Everyone edits a local working
   copy and publishes when they are ready; parallel edits are merged document by document.

   Two kinds of shared trees exist:
   - old ones (t.key): one key, in the link, that both reads and publishes.
   - new ones (t.v===2): a read key t.r and an editor key t.e. The edit link carries both,
     the read-only link only t.r. Publishing needs a secret derived from t.e. Living people's
     details, comments, and places, sources and photos only they use are encrypted with t.e,
     so a reader can't decrypt them even with the raw payload. Older keys are kept in t.keys
     (and inside the editors' part) so editors can still open older versions. */
const Share={
  cfg:window.KLANSAGAN_CONFIG||{}, pendingJoin:null, waiting:null, newer:false, busy:false, _dirty:0, _ct:null,
  /** The list, and its text as this tab last read or wrote it. */
  st:listOf(kept('localStorage',LIST)), _list:kept('localStorage',LIST),
  /**
   * What version of each tree the database has, and its hashes. The list is saved with these: it may be behind the open tree, as then the
   * version is only fetched again. Ahead of the database it would make what is published look undone here, ready to be undone for everybody.
   */
  stored:{},
  /** What the list says of a tree. One that the database has not taken has no version there. */
  listed(id){return this.stored[id]||{version:0,base:null};},
  /** The list as this tab would save it. */
  list(){return {...this.st,trees:Object.fromEntries(Object.entries(this.st.trees).map(([id,t])=>[id,{...t,...this.listed(id)}]))};},
  write(){const text=JSON.stringify(this.list()); if(text!==this._list&&keep('localStorage',LIST,text)) this._list=text; keep('sessionStorage',OPEN,this.st.active||'');},
  save(){this.look(); this.write();},
  /**
   * Take in what other tabs have done with the list: a tree that is shared, opened or published, or has new keys. The open tree keeps the version it
   * has here until its archive has been taken in too (Store.look). What an older version of the app has left out of the list is put back.
   */
  look(){
    const text=kept('localStorage',LIST), trees=this.st.trees; if(text===null||text===this._list) return;
    const now=listOf(text), all=KinCore.joinLists(listOf(this._list),this.list(),now); this._list=text;
    for(const [id,x] of Object.entries(all.trees)){
      const t=trees[id]||(trees[id]={...x}), stays=t===Store.here.t||x.version===this.listed(id).version;
      this.stored[id]={version:x.version,base:x.base}; become(t,stays?{...x,version:t.version,base:t.base}:x);
    }
    become(this.st,{...all,trees}); if(JSON.stringify({...all,active:now.active})!==text) this.write();
  },
  /** The database has taken a copy of a tree with this mark. */
  confirmed(id,{version,base}){const was=this.stored[id]; if(!id||was&&was.version===version&&was.base===base) return; this.stored[id]={version,base}; this.save();},
  enabled(){return !!this.cfg.supabaseUrl&&Store.mode!=='db';},
  /** The open tree, or null when the local archive is open, or when what is open has not been read. */
  cur(){return this.st.active&&!Store.unread?this.st.trees[this.st.active]:null;},
  lsKey(){return this.st.active?'klansagan-tree-'+this.st.active:'klansagan-v1';},
  base(){return location.origin+location.pathname;},
  /** The edit link (a reader gets the read link). person: open the tree from that person. */
  link(id=this.st.active,person=''){const t=this.st.trees[id]; if(!t) return ''; if(t.v!==2) return KinCore.buildShareLink(this.base(),{kind:'edit',id,r:t.key,person}); return t.e?KinCore.buildShareLink(this.base(),{kind:'edit',id,r:t.r,e:t.e,person}):this.readLink(id,person);},
  readLink(id=this.st.active,person=''){const t=this.st.trees[id]; return t&&t.v===2?KinCore.buildShareLink(this.base(),{kind:'read',id,r:t.r,person}):'';},
  /**
   * "Det här är jag" in a shared tree belongs to this browser, not to the tree: the person
   * documents travel to everyone, so a home flag there would be the sharer's. Unset, the
   * tree's own flag (the sharer's choice, from before) still counts.
   */
  meId(){if(Store.mode==='db') return null; const t=this.cur(); return t&&t.me||null;},
  /** Did this browser create the active share? create() stamps t.created, join() t.joined (both since sharing began; rekey keeps them). */
  ownTree(t=this.cur()){return !!t&&!!t.created&&!t.joined;},
  setMe(id){const t=this.cur(); if(!t) return false; t.me=id; this.save(); return true;},
  /**
   * After a link with a person opened: focus them and, if this browser hasn't picked who it
   * is in this tree, ask once. Never sets "jag" by itself – links get forwarded.
   */
  arrive(pid){
    const t=this.cur(); if(!t||!pid||!P(pid)){ hideMeBar(); return; }
    setFocus(pid); ui.sel=null; ui.treeKey=null; ui.treeCenter=pid;
    // the row first, so the tree is laid out in the space that is left
    const home=homePerson();
    if(t.me||(home&&home.id===pid)||(t.noMe||[]).includes(pid)) hideMeBar(); else showMeBar(pid);
    if(location.hash!=='#trad') location.replace('#trad'); else renderAll(true);
  },
  readOnly(t=this.cur()){return !!t&&t.v===2&&!t.e;},
  /** The key whose write secret publishes, or null for readers. */
  wkey(t=this.cur()){return !t?null:t.v===2?(t.e||null):t.key;},
  applyRole(){ if(Store.mode==='db') return; Store.canEdit=!this.readOnly(); },
  /** Encrypt an archive as one version payload for tree t. */
  async encode(data,meta,t){
    if(t.v!==2) return KinCore.encryptJSON({...data,meta},t.key);
    const {pub,priv}=KinCore.splitForReaders(data,new Date().getFullYear());
    priv.keys=t.keys||[];
    return KinCore.encryptJSON({v:2,...pub,meta,priv:await KinCore.encryptJSON(priv,t.e)},t.r);
  },
  /** Try keys in turn. */
  async tryKeys(payload,keys){let err; for(const k of keys.filter(Boolean)){ try{return await KinCore.decryptJSON(payload,k);}catch(e){err=e;} } throw err||new Error('Ingen nyckel');},
  /** Decrypt a version payload. Returns {data, meta, lost}: lost means an editor's key no longer opens the editors' part. */
  async decode(payload,t){
    if(t.v!==2){const d=await KinCore.decryptJSON(payload,t.key); return {data:cols(d),meta:d.meta};}
    const d=await this.tryKeys(payload,[t.r,...(t.keys||[])]);
    if(d.v!==2) return {data:cols(d),meta:d.meta}; // a version from before the tree got read-only links
    const pub=cols(d); pub.comments={}; pub.logs={};
    if(!t.e) return {data:pub,meta:d.meta};
    let priv; try{priv=await this.tryKeys(d.priv,[t.e,...(t.keys||[])]);}catch(e){return {data:pub,meta:d.meta,lost:true};}
    for(const k of priv.keys||[]) if(!(t.keys||[]).includes(k)){(t.keys=t.keys||[]).push(k);}
    return {data:cols(KinCore.joinPrivate(pub,priv)),meta:d.meta};
  },
  /** Which photos go where: [serverId, localId, key] for every photo this tree should have on the server. */
  async blobPlan(data,t=this.cur()){
    if(t.v!==2) return [...blobRefs(data)].map(id=>[id,id,t.key]);
    const {pub}=KinCore.splitForReaders(data,new Date().getFullYear()), pubRefs=blobRefs(pub), rt=await KinCore.keyTag(t.r);
    const out=[...pubRefs].map(id=>[rt+'_'+id,id,t.r]);
    if(t.e){const et=await KinCore.keyTag(t.e); for(const id of blobRefs(data)) if(!pubRefs.has(id)) out.push([et+'_'+id,id,t.e]);}
    return out;
  },
  /**
   * Call one of the kl_* functions. What it throws is a Said with a code: 'down' when sharing does not answer
   * (no connection, silence, 5xx, or something that isn't JSON), otherwise what the database itself said:
   * 'conflict', 'forbidden' or 'server'. patience: how long a silence may be, in milliseconds.
   */
  async rpc(fn,args,patience=20000){
    const sent=JSON.stringify(args), stop=new AbortController(); let r, txt='', body=null, timer;
    const wait=ms=>{clearTimeout(timer); timer=setTimeout(()=>stop.abort(),ms);};
    try{
      wait(patience+sent.length/20); // and time to send it: 20 kB a second, so that a slow phone can publish a large tree
      r=await fetch(`${this.cfg.supabaseUrl}/rest/v1/rpc/${fn}`,{method:'POST',signal:stop.signal,headers:{'Content-Type':'application/json',apikey:this.cfg.supabaseKey,Authorization:'Bearer '+this.cfg.supabaseKey},body:sent});
      if(r.body){ const from=r.body.getReader(), dec=new TextDecoder(); for(let end=false;!end;){ wait(patience); const {done,value}=await from.read(); end=done; txt+=dec.decode(value,{stream:!done}); } }
      if(txt||fn!=='kl_put_blob') body=JSON.parse(txt); // kl_put_blob gives nothing back
    }catch(e){ throw down(); }finally{ clearTimeout(timer); }
    if(r.status>=500) throw down();
    if(!r.ok){const m=String((body&&body.message)||r.status); throw new Said(DB_SV[m]||WRONG,/conflict/.test(m)?'conflict':/forbidden/.test(m)?'forbidden':'server',m);}
    return body;
  },
  dirty(){return this._dirty;},
  /** Download and decrypt images, 40 at a time. Returns how many arrived. */
  async fetchBlobs(ids){
    const t=this.cur(), tree=this.st.active; if(!t||!ids.length) return 0; let n=0; t.uploaded=t.uploaded||{};
    /** @type {[string,string,string][]} */ let want;
    if(t.v!==2) want=ids.map(id=>[id,id,t.key]);
    else { const rt=await KinCore.keyTag(t.r), et=t.e?await KinCore.keyTag(t.e):null;
      want=ids.flatMap(id=>[[rt+'_'+id,id,t.r],...(et?[[et+'_'+id,id,t.e]]:[])]); }
    const by=new Map(want.map(w=>[w[0],w]));
    for(let i=0;i<want.length;i+=40){
      const rows=await this.rpc('kl_get_blobs',{tree,ids:want.slice(i,i+40).map(w=>w[0])})||[];
      for(const r of rows){ const w=by.get(r.id); if(!w||BLOB[w[1]]) continue;
        try{const v=await KinCore.decryptJSON(r.payload,w[2]); await IDB.put(w[1],v); BLOB[w[1]]=v; t.uploaded[r.id]=1; n++;}catch(e){console.warn('Bild kunde inte dekrypteras',r.id);} }
    }
    if(n) this.save(); return n;
  },
  /** Upload images the server doesn't have yet. */
  async uploadBlobs(tree,t,data,onProg){
    if(!this.wkey(t)) return; t.uploaded=t.uploaded||{}; const todo=(await this.blobPlan(data,t)).filter(([sid])=>!t.uploaded[sid]); if(!todo.length) return;
    const ws=await KinCore.writeSecret(this.wkey(t)); let i=0;
    for(const [sid,id,key] of todo){ const v=BLOB[id]||await IDB.get(id).catch(()=>null);
      if(v){ await this.rpc('kl_put_blob',{tree,write_secret:ws,blob_id:sid,payload:await KinCore.encryptJSON(v,key)}); t.uploaded[sid]=1; this.save(); }
      onProg&&onProg(++i,todo.length); }
  },
  /** Mark every photo the server already has for this archive as uploaded. */
  async markUploaded(t,data){t.uploaded={}; for(const [sid] of await this.blobPlan(data,t)) t.uploaded[sid]=1;},
  recount(){const t=this.cur(); if(!t||this.readOnly()){this._dirty=0; return 0;} const now=KinCore.hashArchive(Store.archive()); let n=0;
    for(const c of Object.keys(now)){const a=now[c], b=(t.base&&t.base[c])||{}; for(const id in a) if(a[id]!==b[id]) n++; for(const id in b) if(!(id in a)) n++;}
    this._dirty=n; return n;},
  changedNames(){const t=this.cur(); if(!t) return []; const b=(t.base&&t.base.persons)||{}, out=[];
    for(const p of Object.values(ALL.persons)) if(KinCore.docHash(p)!==b[p.id]) out.push((b[p.id]?'':'Ny: ')+fullName(p));
    for(const id in b) if(!ALL.persons[id]) out.push('Borttagen person'); return out;},
  changed(){if(!this.cur()) return; clearTimeout(this._ct); this._ct=setTimeout(()=>{this.recount(); this.updateStatus();},500); Unpub.arm();},
  updateStatus(){
    const b=$('#shareBtn'); if(b) b.hidden=!this.enabled()||Store.demo;
    if(Store.mode==='db') return;
    if(Store.unread){setStatus('err',Store.here.older?'Öppen i en annan flik':'Går inte att läsa'); return;}
    const t=this.cur();
    if(!t){setStatus('warn','Sparas bara i den här webbläsaren'); return;}
    if(this.readOnly()){ setStatus(this.newer?'warn new':'ok',this.newer?'Ny version finns – klicka för att hämta':`Läsversion · version ${t.version}`); const s=$('#status'); if(s) s.querySelector('span').textContent='Läser'; return; }
    const n=this.recount();
    if(this.newer) setStatus('warn new','Ny version finns – klicka för att hämta');
    else if(n) setStatus('warn dirty',`Delat · ${n} ${n===1?'ändring':'ändringar'} ej publicerade`);
    else setStatus('ok',`Delat · version ${t.version}`);
    const s=$('#status'); if(s){s.querySelector('span').textContent=this.newer?'Ny version':n?`${n} att publicera`:'Delat';}
  },
  /** Resolves to the id of the shared tree. Or to null: if another archive has been opened meanwhile, and the tree is in the list, or if this tab has stopped. */
  async create(){
    await migrateInline(); await Store.look(); await Store.settled(); if(Store.unread) return null; // what is open now stays as it is, and the shared tree is another archive
    const own=Store.here, data=Store.archive(), t={v:2,r:KinCore.newKey(),e:KinCore.newKey(),keys:[],version:1,base:KinCore.hashArchive(data),created:new Date().toISOString(),name:treeTitle(),uploaded:{}};
    const payload=await this.encode(data,{by:this.st.name||'',at:new Date().toISOString()},t);
    const id=await this.rpc('kl_create_tree',{write_secret:await KinCore.writeSecret(t.e),payload});
    this.st.trees[id]=t; this.save(); await Store.settled(); // the list at once, as the keys are nowhere else
    if(own!==Store.here||Store.unread){ await Store.saveTree(id,t,data); toast(`”${t.name}” är delat. Du hittar det under Dela.`,7000); return null; }
    this.st.active=id; this.save(); Store.open(this.lsKey(),id); Store.saveNow(); this.updateStatus(); // what has been changed meanwhile is in both, and waits to be published
    try{await this.uploadBlobs(id,t,data,(i,n)=>{if(i===1||i===n||i%10===0) toast(`Laddar upp bilder… ${i} av ${n}`,4000);});}
    catch(e){toast('Länken är klar, men alla bilder kom inte upp. De laddas upp nästa gång du publicerar.',7000);}
    return id;
  },
  /** A version decrypted for tree t (defaults to the active tree). */
  async fetchVersion(id,t,ver){const rows=await this.rpc('kl_get',{tree:id,ver:ver??null}); const r=rows&&rows[0]; if(!r) throw new Said(NO_TREE);
    try{ const d=await this.decode(r.payload,t); return {version:r.version,at:r.created_at,...d}; }
    catch(e){ throw new Said('Länken öppnar inte längre trädet. Den kan ha bytts ut – be den som delade om en ny länk.','key'); }},
  /**
   * Open a link, as parseShareLink gives it and with the hash it came in. kind: 'edit' (#dela-) or 'read' (#visa-).
   * An old-style link has a single key. The link stays in the address until this is settled. When sharing does not
   * answer it stays there, and in Share.waiting: then the start page says so instead of showing itself (renderWaiting).
   */
  async join({id,r,e,kind,hash}){
    try{
      if(!this.enabled()) throw new Said('delning är inte påslagen på den här sidan.');
      if(!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) throw new Said(BAD_LINK);
      let known=this.st.trees[id];
      if(known&&(known.key===r||known.r===r&&(!e||known.e===e))){this.st.active=id; this.save(); this.applyRole(); setTimeout(()=>this.check(true),300); return;}
      // Work out which kind of tree this is from what the key opens.
      const rows=await this.rpc('kl_get',{tree:id,ver:null}); const row=rows&&rows[0]; if(!row) throw new Said(NO_TREE);
      let probe; try{probe=await KinCore.decryptJSON(row.payload,r);}catch(err){throw new Said(BAD_LINK);}
      /** @type {any} */ let t;
      if(probe.v===2) t={v:2,r,keys:[],...(e?{e}:{})};
      else { if(kind==='read') throw new Said('det här är en gammal länk utan läsläge.'); t={key:r}; }
      const v=await this.decode(row.payload,t);
      if(v.lost) throw new Said('redigeringsnyckeln i länken stämmer inte längre. Be om en ny länk.');
      const data=v.data;
      Object.assign(t,{version:row.version,base:KinCore.hashArchive(data),joined:new Date().toISOString(),name:(known&&known.name)||''});
      await this.markUploaded(t,data); this.look(); known=this.st.trees[id];
      // Saved before it is the open tree: one that could not be saved would look as if everybody had been removed, ready to publish.
      if(!await Store.saveTree(id,t,data,!!known&&(!this.readOnly(known)||!!known.lostEdit&&this.ownTree(known)))) throw new Said('webbläsaren kunde inte spara det. Lagringen kan vara full.');
      this.st.trees[id]=t; this.st.active=id; this.save(); this.applyRole();
      const ro=t.v===2&&!t.e;
      setTimeout(()=>{const n=Object.keys(data.persons).length; toast(ro?`Du tittar på ett delat släktträd – ${n} personer. Levande personer visas med namn och födelseår.`:`Du är med i ett delat släktträd – ${n} personer. Dina ändringar syns för de andra när du publicerar.`,7000);},600);
    }catch(err){
      if(err instanceof Said&&!['down','server'].includes(err.code)) setTimeout(()=>toast('Kunde inte öppna det delade trädet: '+err.message,8000),600);
      else { console.warn('Kunde inte öppna länken',err); this.waiting=hash; if(location.hash!==hash){ history.replaceState(null,'',hash); route(); } } // back here, if somebody went to another page meanwhile
    }finally{ if(!this.waiting) clearLink(); }
  },
  /** Stop waiting for a link and go on with what is here. That is a step of its own in the history, so that Back leads to the link again. */
  leave(){ if(location.hash===this.waiting){ history.pushState(null,'',location.href); clearLink(); } this.waiting=null; },
  /** Load the page again to open the link in the address. Edits are saved in this browser, so there is nothing to ask about first. */
  reload(){ this.reloading=true; location.reload(); },
  async check(quiet){
    if(!this.cur()||!this.enabled()||this.busy) return; await Store.look();
    const t=this.cur(); if(!t||this.busy) return;
    try{const head=await this.rpc('kl_head',{tree:this.st.active}); if(this.cur()!==t) return;
      if(head>t.version&&!t.stale){ if(!this.recount()) await this.pull(true); else {this.newer=true; this.updateStatus(); if(!quiet) toast('Någon har publicerat en ny version.',5000,{label:'Hämta',fn:()=>this.pull()});} }
    }catch(e){ if(!quiet) toast('Kunde inte nå servern just nu.'); }
  },
  /** The edit link to the open tree has been replaced: from now on this browser can only read it. */
  locked(t){ this.applyRole(); Store.lockedOut(this.ownTree(t)); toast('Redigeringslänken till det här trädet har bytts ut. Du kan fortfarande läsa det, men be om den nya länken för att kunna ändra.',9000); },
  /** Fetch the latest version and merge in any unpublished local changes. */
  async pull(quiet){
    const none={conflicts:[]}; if(!this.cur()) return none;
    if(Store.demo){ if(!quiet) toast('Stäng exemplet först.'); return none; }
    await Store.look(); const t=this.cur(), id=this.st.active; if(!t) return none;
    // Another tab can give the tree new keys while the version is on its way: then it is opened with those, before anything is said about the link.
    let v, e, photos, keys; const now=()=>JSON.stringify([t.r,t.e,t.key]);
    do{ keys=now(); v=e=null; try{ v=await this.fetchVersion(id,t); photos=await this.blobPlan(v.data,t); }catch(err){ e=err; } this.look(); }while(keys!==now());
    if(e){ if(e.code==='key'){ t.stale=true; this.save(); this.newer=false; this.updateStatus(); if(!quiet) toast(e.message,8000); return none; }
      if(quiet) throw e; toast(failed('Kunde inte hämta den nya versionen',e,'Den nya versionen går att hämta senare.'),6000); return none; }
    if(this.cur()!==t||Store.demo||v.version<t.version) return none; // another archive has been opened meanwhile, or the example: it does not belong there. Or another tab has fetched a later one
    if(Store.turned(Store.here)){ await Store.look(); return none; }
    if(v.lost){ delete t.e; t.lostEdit=true; this.save(); this.locked(t); }
    const theirs=v.data, mine=Store.archive(), hadLocal=this.recount()>0, oldBase=t.base, oldVer=t.version;
    const {data,conflicts}=hadLocal?KinCore.merge3(t.base,mine,theirs):{data:theirs,conflicts:[]};
    Object.assign(ALL,data); Hist.clear(); t.version=v.version; t.base=KinCore.hashArchive(theirs); this.newer=false; applyView(); Store.saveNow();
    t.uploaded=t.uploaded||{}; for(const [sid] of photos) t.uploaded[sid]=1; this.save();
    if(oldVer&&v.version!==oldVer&&!v.lost) await this.noteNews(t,oldBase,mine,theirs,oldVer,v,quiet); // what readers do not see is gone for somebody who is locked out, and that is no news
    ui.treeKey=null; if(quiet) Store.show(); else renderAll(true); this.updateStatus();
    if(!quiet||conflicts.length){const by=v.meta&&v.meta.by; toast(`Hämtade version ${v.version}${by?' från '+by:''}.`+(conflicts.length?` ${conflicts.length} uppgift(er) hade ändrats av er båda – den senaste ändringen behölls.`:'')+(hadLocal?' Dina egna ändringar ligger kvar opublicerade.':''),6500);}
    return {conflicts};
  },
  /** Remember what others changed, for "Nytt sedan sist" on the start page. */
  async noteNews(t,oldBase,mine,theirs,oldVer,v,quiet){
    try{
      const d=KinCore.diffNews(oldBase,mine,theirs,this.st.name||'');
      let by=[v.meta&&v.meta.by].filter(Boolean);
      if(v.version-oldVer>1&&this.wkey(t)){ try{ by=(await this.history()).filter(r=>r.version>oldVer&&r.info&&r.info.by).map(r=>r.info.by).reverse(); }catch(e){} }
      by=by.filter(b=>b!==this.st.name);
      const before=t.news; t.news=KinCore.addNews(t.news,d,by,new Date().toISOString()); this.save();
      if(quiet&&t.news!==before){ const n=d.added.length+Object.keys(d.changed).length; const who=by.length?by.join(' och '):'Någon';
        toast(`${who} har publicerat ändringar${n?` (${n} ${n===1?'person':'personer'})`:''}. Se "Nytt sedan sist" på startsidan.`,7000); }
    }catch(e){ console.warn('Kunde inte räkna fram nyheter',e); }
  },
  /** What's waiting to be seen in the active tree, without people who have since been removed. */
  news(){const t=this.cur(); return t&&t.news?KinCore.pruneNews(t.news,ALL):null;},
  seen(){const t=this.cur(); if(t){delete t.news; this.save();}},
  /** Is more than half of the published tree gone here? Then something else than a change may have happened, so ask before it is gone for everybody. */
  async sure(){
    const t=this.cur(), was=Object.keys(t.base&&t.base.persons||{}), gone=was.filter(id=>!ALL.persons[id]).length;
    return gone*2<=was.length||confirmBox(`Publicera utan ${gone} av ${was.length} personer?`,'De finns i den publicerade versionen men inte här, och försvinner för alla som har länken. Har du inte tagit bort dem själv? Avbryt då, och välj ”Släng mina ändringar” när du klickar på Dela.','Publicera');
  },
  /** The server has taken version v of the tree t. base: its hashes. If another archive is open by now, the version is fetched when the tree is opened again. */
  published(t,v,base){ if(v>t.version){ t.version=v; t.base=base; this.newer=false; Store.saveNow(); } this.save(); this.updateStatus(); },
  /** Resolves to true when the tree is published, and to false if the user changed their mind. */
  async publish(){
    if(!this.cur()||this.busy) return; if(Store.demo){toast('Stäng exemplet först.');return;}
    await Store.look(); const t=this.cur(), tree=this.st.active; if(!t||this.busy) return; if(!this.wkey(t)){toast('Du har en läslänk och kan inte publicera.');return;}
    if(!this.st.name){ const n=await askName(); if(!n) return; this.st.name=n; this.save(); }
    if(!await this.sure()) return false;
    this.busy=true;
    try{
      for(let attempt=0;attempt<3;attempt++){
        await migrateInline(); if(this.cur()!==t||!this.wkey(t)) return;
        // What is sent is the tree as it is now, with the version that it goes with. What is changed while it is on its way waits for the next time.
        const data=Store.archive(), base=KinCore.hashArchive(data), base_version=t.version, n=this.recount(), names=this.changedNames();
        await this.uploadBlobs(tree,t,data,(i,n)=>{if(i===1||i===n||i%10===0) toast(`Laddar upp bilder… ${i} av ${n}`,4000);});
        const at=new Date().toISOString();
        const payload=await this.encode(data,{by:this.st.name,at},t);
        if(payload.length>20000000) throw new Said('Trädet är för stort att publicera (för många eller för stora bilder).');
        const meta=await KinCore.encryptJSON({by:this.st.name,at,n,names:names.slice(0,12),persons:Object.keys(data.persons).length},this.wkey(t));
        try{
          const args={tree,base_version,write_secret:await KinCore.writeSecret(this.wkey(t)),payload};
          let v; try{ v=await this.rpc('kl_publish2',{...args,meta}); }catch(e2){ if(!lacks(e2,'kl_publish2')) throw e2; v=await this.rpc('kl_publish',args); }
          this.published(t,v,base);
          toast(`Publicerat! Version ${v} syns nu för alla med länken.`,4500); return true;
        }catch(e){ if(e.code!=='conflict') throw e; this.busy=false; await this.pull(true); this.busy=true; }
      }
      throw new Said('Andra publicerar just nu – försök igen om en stund.');
    }catch(e){ toast(failed('Kunde inte publicera',e,'Dina ändringar ligger kvar i webbläsaren och kan publiceras senare.'),7000); }
    finally{ this.busy=false; }
  },
  async discard(){
    await Store.look(); const t=this.cur(); if(!t) return; if(Store.demo){toast('Stäng exemplet först.');return;}
    let v; try{ v=await this.fetchVersion(this.st.active,t,t.version||null); }catch(e){ toast(failed('Kunde inte hämta den publicerade versionen',e,'Dina ändringar ligger kvar.'),6000); return; }
    if(this.cur()!==t||Store.demo) return; if(v.lost){ await this.pull(); return; }
    t.version=v.version; t.base=KinCore.hashArchive(v.data); this.replace(v.data); toast('Dina opublicerade ändringar är borttagna.');
  },
  /** What has been fetched takes the place of what is here. */
  replace(data){ Object.assign(ALL,data); Hist.clear(); applyView(); Store.saveNow(); ui.treeKey=null; renderAll(true); this.updateStatus(); },
  async history(){const t=this.cur(); const rows=await this.rpc('kl_history',{tree:this.st.active})||[];
    const keys=t.v===2?[t.e,...(t.keys||[])]:[t.key];
    for(const r of rows){ r.info=null; if(r.meta) try{r.info=await this.tryKeys(r.meta,keys);}catch(e){} } return rows;},
  /** Make an older version the working copy. It goes live for everyone when published. */
  async restore(ver){
    await Store.look(); const t=this.cur(); if(!t) return; if(Store.demo){toast('Stäng exemplet först.');return;}
    const v=await this.fetchVersion(this.st.active,t,ver); if(this.cur()!==t||Store.demo) return;
    if(v.lost) throw new Said('din redigeringslänk öppnar inte hela den versionen.'); // published without what is missing, it would be gone for everybody
    ui.sel=null; this.replace(v.data);
    toast(`Trädet ser nu ut som i version ${ver}. Tryck Publicera för att alla ska få det.`,7000,{label:'Publicera',fn:()=>this.publish()});},
  /** Open another archive. Resolves to false if the user stayed because this one could not be saved. */
  async switchTo(id){
    if(!await Store.settled()&&Store.canEdit&&!await confirmBox('Byta arkiv utan att spara?','Dina senaste ändringar i det här arkivet kunde inte sparas. De försvinner om du byter. Avbryt och spara en säkerhetskopia först.','Byt ändå')) return false;
    hideMeBar(); this.leave(); this.st.active=id||null; this.newer=false; this.save(); this.applyRole(); await Store.loadLocal(); applyView(); ui.focus=null; ui.sel=null; ui.treeKey=null; this.updateStatus(); renderAll(true); if(id) this.check(true); return true;
  },
  /**
   * New keys for the active tree, published as a new version in one step.
   * what: 'upgrade' (old single-key tree → read-only links), 'edit' (new edit link),
   * 'read' (new read-only link). Old keys stay with the editors so history still opens.
   */
  async rekey(what){
    if(!this.cur()||this.busy) return false; await Store.look(); const t=this.cur(), tree=this.st.active; if(!t||!this.wkey(t)||this.busy) return false;
    if(!this.st.name){ const n=await askName(); if(!n) return false; this.st.name=n; this.save(); }
    if(!await this.sure()) return false; // new keys come with a new version
    this.busy=true;
    try{
      await migrateInline();
      if(this.newer) { this.busy=false; await this.pull(true); this.busy=true; }
      if(this.cur()!==t||!this.wkey(t)) return false;
      const data=Store.archive(), base=KinCore.hashArchive(data), base_version=t.version, n=this.recount(); // as in publish
      // Photos must be here before they can be encrypted again under the new keys.
      const missing=[]; for(const id of blobRefs(data)) if(!BLOB[id]&&!await IDB.get(id).catch(()=>null)) missing.push(id);
      if(missing.length) await this.fetchBlobs(missing);
      const old=t.v===2?[t.r,t.e]:[t.key];
      const nt={...t,v:2,r:what==='edit'?t.r:KinCore.newKey(),e:what==='read'?t.e:KinCore.newKey(),keys:[...new Set([...(t.keys||[]),...old])],uploaded:{}};
      if(what==='upgrade'){ nt.r=KinCore.newKey(); nt.e=KinCore.newKey(); delete nt.key; }
      const at=new Date().toISOString();
      const payload=await this.encode(data,{by:this.st.name,at},nt);
      const meta=await KinCore.encryptJSON({by:this.st.name,at,n,names:[what==='read'?'Ny läslänk':what==='edit'?'Ny redigeringslänk':'Läslänk skapad'],persons:Object.keys(data.persons).length},nt.e);
      // Until the answer is here the new keys are nowhere else, so giving up on one that is on its way would lock everybody out: wait longer.
      const v=await this.rpc('kl_rekey',{tree,base_version,write_secret:await KinCore.writeSecret(this.wkey(t)),new_write_hash:await KinCore.sha256hex(await KinCore.writeSecret(nt.e)),payload,meta},120000);
      this.look(); const {r,e,keys}=nt; Object.assign(t,{v:2,r,e,keys,uploaded:{}}); delete t.key; this.published(t,v,base);
      try{ await this.uploadBlobs(tree,t,data,(i,n)=>{if(i===1||i===n||i%10===0) toast(`Krypterar om bilder… ${i} av ${n}`,4000);}); }catch(e){ toast('Alla bilder kom inte upp. De laddas upp nästa gång du publicerar.',7000); }
      return true;
    }catch(e){ toast(lacks(e,'kl_rekey')?'Kunde inte byta länk: kör filen 0004_rekey.sql i Supabase först.':failed('Kunde inte byta länk',e,'Länken går att byta senare.'),8000); return false; }
    finally{ this.busy=false; }
  },
  startPolling(){ if(this._poll) return; this._poll=setInterval(()=>this.check(true),60000); document.addEventListener('visibilitychange',()=>{if(!document.hidden) this.check(true);}); if(this.cur()) setTimeout(()=>this.check(true),1500); },
};
for(const [id,{version,base}] of Object.entries(Share.st.trees)) Share.stored[id]={version,base};
{const own=kept('sessionStorage',OPEN); if(own===''||Share.st.trees[own]) Share.st.active=own||null; keep('sessionStorage',OPEN,Share.st.active||'');}
/** Take a share link out of the address: its key should not stay there once the tree is open. */
function clearLink(){
  const qs=new URLSearchParams(location.search); qs.delete('p'); const s=qs.toString();
  history.replaceState(null,'',location.pathname+(s?'?'+s:'')+(KinCore.parseShareLink('',location.hash)?'#start':location.hash));
}
/** Instead of the start page while a link waits for sharing to answer. Loading the page again opens the link, so it has to be in the address. */
function renderWaiting(v){
  if(location.hash!==Share.waiting) history.replaceState(null,'',Share.waiting);
  v.innerHTML=`<div class="empty" role="alert"><h2>Trädet går inte att hämta just nu</h2>
    <p>${navigator.onLine===false?'Du är inte ansluten till internet. Försök igen när du är uppkopplad.':'Felet ligger hos Släktsagan, inte i länken. Du behöver ingen ny länk. Vänta en stund och försök igen.'}</p>
    <div class="acts"><button class="btn primary" data-retry>Försök igen</button><button class="btn" data-start>Till startsidan</button></div></div>`;
  v.querySelector('[data-retry]').onclick=()=>{ if(navigator.onLine===false) toast(down().message,4000); else Share.reload(); };
  v.querySelector('[data-start]').onclick=()=>{ Share.leave(); renderAll(true); };
}
/* "Är du …?" – the row at the top after a link to a person opened. */
function hideMeBar(){const b=$('#meBar'); if(b){b.classList.remove('on'); b.innerHTML='';}}
function showMeBar(pid){
  const b=$('#meBar'), p=P(pid); if(!b||!p) return;
  b.innerHTML=`<span>Är du <b>${esc(fullName(p))}</b>?</span><span style="flex:1"></span><button class="btn primary" data-me="yes">Ja, det är jag</button><button class="btn" data-me="no">Nej</button><button class="iconbtn" data-me="no" title="Stäng" aria-label="Stäng"><svg width="16" height="16" viewBox="0 0 16 16" stroke="currentColor" stroke-width="1.6"><path d="M4 4l8 8M12 4l-8 8"/></svg></button>`;
  b.classList.add('on');
  b.querySelectorAll('[data-me]').forEach(x=>x.onclick=()=>{
    const t=Share.cur(); hideMeBar(); if(!t) return;
    if(x.dataset.me==='yes'){ Share.setMe(pid); ui.treeKey=null; renderAll(true); toast('★ '+fullName(p)+' är markerad som ”jag” i den här webbläsaren. Startsidan och släktskap utgår nu härifrån.',5000); }
    else { t.noMe=[...new Set([...(t.noMe||[]),pid])]; Share.save(); }
  });
}
/** Tilltalsnamn: the call name, or the first given name. */
const callName=p=>p.callName||(p.given||'').trim().split(/\s+/)[0]||fullName(p);
/** Can this person's share button be shown at all? */
const canSharePerson=()=>Share.enabled()&&!Store.demo;
/**
 * "Dela med <namn>": a link that opens the tree from this person. A tree that isn't shared
 * yet goes through the usual sharing first. Read link by default; a reader only has that.
 */
function sharePersonModal(pid){
  const p=P(pid); if(!p) return;
  if(!Share.enabled()){toast('Delning är inte påslagen på den här sidan.');return;}
  if(Store.demo){toast('Stäng exemplet först – exemplet kan inte delas.');return;}
  const nm=callName(p);
  if(!Share.cur()){ shareTreeModal({intro:`För att dela med ${esc(nm)} behöver släktträdet först delas. Sedan får du en länk som öppnar trädet från ${esc(nm)}.`,then:()=>sharePersonModal(pid)}); return; }
  const t=Share.cur(), ro=Share.readOnly(), v2=t.v===2;
  const readUrl=v2?Share.readLink(Share.st.active,pid):'', editUrl=ro?'':Share.link(Share.st.active,pid);
  const living=p.living||KinCore.isLiving(p,ALL.persons,new Date().getFullYear());
  const unpublished=!ro&&!(t.base&&t.base.persons&&t.base.persons[pid]);
  const msg=url=>`Hej ${nm}! Här är vårt släktträd, sett från dig.\n${url}`;
  const canShare=typeof navigator.share==='function';
  modal(`<h3>Dela med ${esc(nm)}</h3>
    <p class="muted" style="margin-top:-4px;line-height:1.5">Länken öppnar släktträdet med ${esc(fullName(p))} i mitten. ${esc(nm)} får frågan om det är hen, och kan då välja sig själv som ”jag”. Alla med länken ser samma träd.</p>
    ${ro||!v2?'':`<div class="sp-kind"><label class="sopt"><input type="radio" name="spK" value="read" checked><span><b>👀 Läslänk – kan bara titta</b></span></label>
      <label class="sopt"><input type="radio" name="spK" value="edit"><span><b>✏️ Redigeringslänk – kan ändra</b><small class="sp-warn" hidden>${esc(nm)} kan då lägga till, ändra och ta bort i trädet, och publicera det för alla.</small></span></label></div>`}
    ${!v2&&!ro?`<p class="small sp-warn">Trädet har bara en länk, och den kan ändra. ${esc(nm)} kan lägga till, ändra och ta bort i trädet. <a href="#" id="spUpgrade">Skapa en läslänk</a></p>`:''}
    ${living?`<p class="small sh-living sp-living">🔒 ${esc(nm)} räknas som levande. Med en läslänk ser hen namn och födelseår för levande släktingar, men inte datum, bilder eller anteckningar.</p>`:''}
    ${unpublished?`<p class="small sp-warn">${esc(nm)} är inte publicerad än och syns inte för andra. <a href="#" id="spPub">Publicera nu</a></p>`:''}
    <label class="f"><span>Meddelande</span><textarea class="t" id="spMsg" rows="4">${esc(msg(v2?readUrl:editUrl))}</textarea></label>
    <div class="foot"><button class="btn" data-x>Stäng</button><button class="btn primary" id="spGo">${canShare?'Dela':'Kopiera'}</button></div>`,
  (ov,close)=>{const q=x=>ov.querySelector(x), ta=/** @type {HTMLTextAreaElement} */(q('#spMsg'));
    q('[data-x]').onclick=close;
    let cur=v2?readUrl:editUrl;
    ov.querySelectorAll('input[name=spK]').forEach(r=>r.onchange=()=>{
      const next=/** @type {HTMLInputElement} */(r).value==='edit'?editUrl:readUrl; if(next===cur) return;
      ta.value=ta.value.includes(cur)?ta.value.replace(cur,next):ta.value.replace(/\s*$/,'')+'\n'+next; cur=next;
      const w=/** @type {HTMLElement} */(q('.sp-kind .sp-warn')); if(w) w.hidden=cur!==editUrl;
    });
    {const u=q('#spUpgrade'); if(u) u.onclick=e=>{e.preventDefault(); close(); shareTreeModal();};}
    {const b=q('#spPub'); if(b) b.onclick=async e=>{e.preventDefault(); b.textContent='Publicerar…'; const ok=await Share.publish(); close(); if(ok) sharePersonModal(pid);};}
    const go=/** @type {HTMLButtonElement} */(q('#spGo'));
    const copy=async()=>{try{await navigator.clipboard.writeText(ta.value);}catch(e){ta.select(); document.execCommand('copy');} go.textContent='Kopierat ✓';};
    go.onclick=async()=>{
      if(!canShare) return copy();
      try{ await navigator.share({text:ta.value}); }catch(e){ if(e&&e.name!=='AbortError') await copy(); }
    };
  });
}
function treeTitle(){const h=homePerson(); const t=trees()[0]; return t?t.name:(h?'Släkten kring '+fullName(h):'Släktträd');}
async function historyModal(){
  const t=Share.cur(); if(!t) return;
  modal(`<h3>Versionshistorik</h3><p class="muted" style="margin-top:-4px">De 30 senaste publiceringarna. Du kan gå tillbaka till en tidigare version om något blivit fel.</p><div id="hList" class="hlist"><p class="muted">Hämtar…</p></div><div class="foot"><button class="btn" data-x>Stäng</button></div>`,
  async(ov,close)=>{ov.querySelector('[data-x]').onclick=close; const box=ov.querySelector('#hList');
    let rows; try{rows=await Share.history();}catch(e){box.innerHTML=`<p class="muted">${lacks(e,'kl_history')?'Kunde inte hämta historiken – kör filen 0003_history.sql i Supabase först.':failed('Kunde inte hämta historiken',e,'Historiken går att läsa senare.')}</p>`; return;}
    const dt=d=>new Date(d).toLocaleString('sv-SE',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});
    box.innerHTML=rows.map((r,i)=>{const m=r.info||{}; const nm=m.names||[];
      return `<div class="hrow${r.version===t.version?' cur':''}"><div class="hv">v${r.version}</div><div class="hb"><b>${esc(m.by||(r.version===1?'Skapad':'Okänd'))}</b> <span class="muted small">${esc(dt(r.created_at))}</span>
        <div class="small">${r.version===1&&!r.meta?'Trädet delades.':m.n?`${m.n} ${m.n===1?'ändring':'ändringar'}${nm.length?': '+nm.map(esc).join(', ')+(m.n>nm.length?' …':''):''}`:'—'}</div></div>
        <div class="ha">${i===0?'<span class="tag">Senaste</span>':`<button class="btn sm" data-rv="${r.version}">Återställ</button>`}</div></div>`;}).join('')||'<p class="muted">Inga versioner.</p>';
    box.querySelectorAll('[data-rv]').forEach(b=>b.onclick=()=>{const v=+b.dataset.rv; close();
      confirmBox(`Gå tillbaka till version ${v}?`,'Trädet blir som det var då. Det blir en ny version först när du publicerar, och inget försvinner ur historiken.','Återställ',async()=>{try{await Share.restore(v);}catch(e){toast(failed('Kunde inte hämta versionen',e,'Trädet är oförändrat.'),6000);}});});
  });
}
function askName(){return new Promise(res=>{modal(`<h3>Vad heter du?</h3><p class="muted" style="margin-top:-4px">Namnet syns för de andra när du publicerar, så att de vet vem som ändrat.</p>
  <label class="f"><span>Ditt namn</span><input class="t" id="anName" placeholder="t.ex. Adam"></label>
  <div class="foot"><button class="btn" data-x>Avbryt</button><button class="btn primary" data-ok>Fortsätt</button></div>`,(ov,close)=>{const i=ov.querySelector('#anName'); i.focus();
  const done=v=>{close(); res(v);}; ov.querySelector('[data-x]').onclick=()=>done(''); ov.querySelector('[data-ok]').onclick=()=>{const v=i.value.trim(); if(!v){i.focus();return;} done(v);}; i.onkeydown=e=>{if(e.key==='Enter') ov.querySelector('[data-ok]').click();};});});}
/** Who readers will see as living, and who of them almost certainly isn't. */
function livingStats(){
  const now=new Date().getFullYear(), ps=ALL.persons, kids=KinCore.kidsIndex(ps);
  const rows=[]; for(const p of Object.values(ps)){ const i=KinCore.livingInfo(p,ps,now,kids); if(i.living) rows.push({p,...i,suggest:KinCore.likelyDeceased(p,ps,now,kids)}); }
  return rows;
}
function livingLine(){
  const rows=livingStats(); if(!rows.length) return '';
  const sug=rows.filter(r=>r.suggest).length;
  return `<p class="small sh-living">🔒 <b>${rows.length}</b> ${rows.length===1?'person räknas':'personer räknas'} som levande och visas bara med namn och födelseår i läslänken.${sug?` <b>${sug}</b> av dem är troligen döda.`:''} <a href="#" id="shLiving">Granska</a></p>`;
}
/**
 * Review everyone counted as living. People without a year of their own whose descendants
 * were born more than 80 years ago are ticked from the start; one save, one undo step.
 */
function livingModal(after){
  const now=new Date().getFullYear();
  const rows=livingStats().sort((a,b)=>(b.suggest-a.suggest)||((a.year||9999)-(b.year||9999))||fullName(a.p).localeCompare(fullName(b.p),'sv'));
  if(!rows.length){ toast('Ingen räknas som levande.'); return; }
  // The birth as the app reads it: "född 1950 · 76 år", "född mellan 1910 och 1950 · minst 76 år", "född efter 1850".
  const why=r=>{
    const born=KinCore.onlyYears(r.p.birthDate), age=`${Math.max(now-r.year,0)} år`;
    if(r.baptised) return `döpt ${r.year} · ${age}`;
    if(r.estimated) return `${born?'född '+born:'ingen egen födelsedag'} – uppskattat ~${r.year}`;
    return born?`född ${born}${r.year?` · ${/^\d/.test(born)?'':'minst '}${age}`:''}`:'inga årtal att gå på';
  };
  modal(`<h3>Vilka räknas som levande?</h3>
    <p class="muted" style="margin-top:-4px;line-height:1.5">De här visas bara med namn och födelseår för den som har läslänken. Kryssa i dem som har dött – de räknas då som döda även utan datum. ${rows.some(r=>r.suggest)?'De ikryssade har barn eller barnbarn födda för mer än 80 år sedan.':''}</p>
    <div class="lv-bar"><button class="btn sm" id="lvAll">Kryssa i alla</button><button class="btn sm" id="lvNone">Inga</button><span class="small muted" id="lvCount"></span></div>
    <div class="lv-list">${rows.map(r=>`<label class="lv-row${r.suggest?' sug':''}"><input type="checkbox" value="${esc(r.p.id)}" ${r.suggest?'checked':''}><span class="lv-n">${esc(fullName(r.p))}</span><span class="small muted">${esc(why(r))}</span></label>`).join('')}</div>
    <div class="foot"><button class="btn" data-x>Avbryt</button><button class="btn primary" id="lvSave">Markera som avlidna</button></div>`,(ov,close)=>{
    const boxes=[...ov.querySelectorAll('.lv-list input')];
    const upd=()=>{const n=boxes.filter(b=>b.checked).length; ov.querySelector('#lvCount').textContent=n?`${n} ikryssade`:''; ov.querySelector('#lvSave').disabled=!n;};
    boxes.forEach(b=>b.onchange=upd); upd();
    ov.querySelector('#lvAll').onclick=()=>{boxes.forEach(b=>b.checked=true); upd();};
    ov.querySelector('#lvNone').onclick=()=>{boxes.forEach(b=>b.checked=false); upd();};
    ov.querySelector('[data-x]').onclick=()=>{close(); if(after) after();};
    ov.querySelector('#lvSave').onclick=async()=>{
      const ids=boxes.filter(b=>b.checked).map(b=>b.value);
      clearTimeout(Hist._t); Hist.h.close(); Hist.label(`Markerade ${ids.length} som avlidna`);
      await Store.putMany(ids.map(id=>({...ALL.persons[id],deceased:true})));
      close(); toast(`${ids.length} ${ids.length===1?'person är markerad':'personer är markerade'} som avlidna. Ångra med Ctrl+Z.`,6000); if(after) after();
    };
  });
}
/** opts.then: run instead of reopening this dialog once a new share is created; opts.intro: a line on top of the create step. */
function shareTreeModal(opts={}){
  if(!Share.enabled()){toast('Delning är inte påslagen på den här sidan.');return;}
  if(Store.demo){toast('Stäng exemplet först – exemplet kan inte delas.');return;}
  if(Store.unread){toast(Store.here.older?'Tryck på ”Fortsätt här” först.':'Det går inte att dela eller byta arkiv förrän arkivet går att läsa.');return;}
  const t=Share.cur(), others=Object.entries(Share.st.trees).filter(([id])=>id!==Share.st.active);
  const n=Share.recount(), names=Share.changedNames();
  const otherList=`${others.length||t?`<div class="sgroup"><div class="slab">Byt arkiv</div>
      ${t?'<button class="btn sm" data-sw="">← Mitt lokala arkiv (inte delat)</button> ':''}${others.map(([id,o])=>`<button class="btn sm" data-sw="${id}">${esc(o.name||'Delat träd')}</button>`).join(' ')}</div>`:''}`;
  const linkRow=(id,label,val,hint)=>`<label class="f"><span>${label}</span><div class="row-inline"><input class="t" id="${id}" readonly value="${esc(val)}"><button class="btn" data-copy="${id}">Kopiera</button></div>${hint?`<small class="muted">${hint}</small>`:''}</label>`;
  const ro=Share.readOnly(), v2=t&&t.v===2;
  const stateBox=`<div class="sh-state">${Share.newer?'<b>Det finns en ny version.</b> Hämta den innan du fortsätter.':n?`<b>${n} ${n===1?'ändring':'ändringar'} att publicera</b>${names.length?`<div class="small muted" style="margin-top:4px">${names.slice(0,8).map(esc).join(', ')}${names.length>8?' …':''}</div>`:''}`:`Allt är publicerat (version ${t&&t.version}).`}</div>
    <div class="sh-acts">${Share.newer?'<button class="btn primary" id="shPull">Hämta senaste</button>':''}<button class="btn ${Share.newer?'':'primary'}" id="shPub" ${n?'':'disabled'}>Publicera ändringar</button>${n?'<button class="btn ghost" id="shDiscard">Släng mina ändringar</button>':''}</div>
    <p><button class="btn sm" id="shHist">🕓 Versionshistorik</button></p>`;
  modal(t&&ro?`<h3>Delat släktträd – läsläge</h3>
    <p class="muted" style="margin-top:-4px;line-height:1.5">Du har en läslänk. Du ser trädet och hämtar nya versioner automatiskt, men kan inte ändra. Personer som lever visas bara med namn och födelseår.</p>
    ${t.lostEdit?'<p class="small" style="color:var(--warn)">Redigeringslänken du hade har bytts ut. Be den som delade trädet om den nya.</p>':''}
    ${Share.newer?'<p><button class="btn primary" id="shPull">Hämta senaste</button></p>':`<p class="small muted">Version ${t.version}.</p>`}
    <p class="small muted">Har du fått en redigeringslänk? Öppna den så byter du till redigeringsläge.</p>
    ${otherList}
    <div class="foot"><button class="btn" data-x>Stäng</button></div>`
  :t&&v2?`<h3>Delat släktträd</h3>
    <p class="muted" style="margin-top:-4px;line-height:1.5">Ändringar syns för de andra först när de publiceras. Trädet är krypterat – inte ens servern kan läsa det.</p>
    ${linkRow('shLink','✏️ Redigeringslänk – kan ändra',Share.link(),'Bara till dem som ska kunna lägga till och rätta.')}
    ${linkRow('shRead','👀 Läslänk – kan bara titta',Share.readLink(),'Levande personer visas med namn och födelseår. Frågor och kommentarer syns inte.')}
    ${livingLine()}
    ${stateBox}
    <details class="sgroup"><summary class="slab" style="cursor:pointer">Byt ut en länk</summary>
      <p class="small muted" style="line-height:1.5">Den gamla länken slutar fungera direkt. Skicka den nya till dem som ska ha den. Dina opublicerade ändringar följer med.</p>
      <button class="btn sm" id="shNewEdit">Ny redigeringslänk</button> <button class="btn sm" id="shNewRead">Ny läslänk</button></details>
    ${otherList}
    <div class="foot"><button class="btn" data-x>Stäng</button></div>`
  :t?`<h3>Delat släktträd</h3>
    <p class="muted" style="margin-top:-4px;line-height:1.5">Alla med länken kan se och ändra. Ändringar syns för de andra först när de publiceras. Trädet är krypterat – inte ens servern kan läsa det.</p>
    ${linkRow('shLink','Länk att skicka till släkten',Share.link(),'')}
    ${stateBox}
    <div class="sh-up"><b>Nytt: läslänk</b><p class="small" style="line-height:1.5;margin:4px 0 8px">Få en länk som bara kan titta, där personer som lever visas med namn och födelseår. Du får också en ny redigeringslänk, och den gamla länken slutar fungera – skicka den nya till dem som ska kunna ändra.</p><button class="btn sm primary" id="shUpgrade">Skapa läslänk</button>${livingLine()}</div>
    ${otherList}
    <div class="foot"><button class="btn" data-x>Stäng</button></div>`
  :`<h3>Dela släktträdet</h3>
    ${opts.intro?`<p class="sh-intro">${opts.intro}</p>`:''}<p style="line-height:1.55">Du får en länk som du skickar till släkten. Alla med länken kan titta och lägga till uppgifter. Deras ändringar syns för de andra när de trycker <b>Publicera</b>.</p>
    <ul class="sh-list"><li>👀 Du får också en läslänk för dem som bara ska titta. Där visas personer som lever bara med namn och födelseår.</li><li>🔒 Trädet krypteras i din webbläsare. Nyckeln finns bara i länken – varken servern eller någon annan kan läsa det.</li><li>👥 Ingen behöver konto eller lösenord.</li><li>💾 Ditt nuvarande arkiv blir startpunkten. Ditt lokala arkiv finns kvar orört.</li></ul>
    ${Object.keys(ALL.persons).length?'':'<p class="muted">Arkivet är tomt – lägg in några personer först.</p>'}
    ${otherList}
    <div class="foot"><button class="btn" data-x>Avbryt</button><button class="btn primary" id="shCreate" ${Object.keys(ALL.persons).length?'':'disabled'}>Skapa delningslänk</button></div>`,
  (ov,close)=>{const q=x=>ov.querySelector(x);
    q('[data-x]').onclick=close;
    ov.querySelectorAll('[data-sw]').forEach(b=>b.onclick=async()=>{close(); if(await Share.switchTo(b.dataset.sw||null)) toast(b.dataset.sw?'Bytte till det delade trädet.':'Du är i ditt lokala arkiv.');});
    ov.querySelectorAll('[data-copy]').forEach(cp=>cp.onclick=async()=>{const i=q('#'+cp.dataset.copy); i.select(); try{await navigator.clipboard.writeText(i.value);}catch(e){document.execCommand('copy');} cp.textContent='Kopierad ✓';});
    const rk=(sel,what,title,text)=>{const b=q(sel); if(b) b.onclick=()=>{close(); confirmBox(title,text,'Byt',async()=>{ if(await Share.rekey(what)){ shareTreeModal(); toast('Klart! Kopiera den nya länken och skicka den.',6000);} });};};
    {const lv=q('#shLiving'); if(lv) lv.onclick=e=>{e.preventDefault(); close(); livingModal(()=>shareTreeModal());};}
    rk('#shUpgrade','upgrade','Skapa läslänk?','Du får en läslänk och en ny redigeringslänk. Den gamla länken slutar fungera, så skicka den nya redigeringslänken till dem som ska kunna ändra.');
    rk('#shNewEdit','edit','Byta redigeringslänk?','Den nuvarande redigeringslänken slutar fungera för alla. De som har den kan fortfarande titta, som med läslänken. Skicka den nya till dem som ska fortsätta ändra.');
    rk('#shNewRead','read','Byta läslänk?','Både läslänken och redigeringslänken byts ut och de gamla slutar fungera. Skicka de nya länkarna till dem som ska ha dem.');
    const pb=q('#shPub'); if(pb) pb.onclick=async()=>{pb.disabled=true; pb.textContent='Publicerar…'; const ok=await Share.publish(); close(); if(ok!==undefined) shareTreeModal();};
    const pl=q('#shPull'); if(pl) pl.onclick=async()=>{pl.disabled=true; await Share.pull(); close(); shareTreeModal();};
    const hs=q('#shHist'); if(hs) hs.onclick=()=>{close(); historyModal();};
    const dc=q('#shDiscard'); if(dc) dc.onclick=()=>{close(); confirmBox('Släng dina ändringar?','Allt du ändrat sedan senaste publiceringen försvinner.','Släng',()=>Share.discard());};
    const cr=q('#shCreate'); if(cr) cr.onclick=async()=>{ if(!Share.st.name){const nm=await askName(); if(!nm) return; Share.st.name=nm; Share.save();}
      cr.disabled=true; cr.textContent='Krypterar och laddar upp…';
      try{const id=await Share.create(); close(); if(!id) return; if(opts.then) opts.then(); else { shareTreeModal(); toast('Klart! Kopiera länken och skicka den till släkten.',5000); }}
      catch(e){cr.disabled=false; cr.textContent='Skapa delningslänk'; toast(failed('Kunde inte skapa delningen',e,'Allt ligger kvar i webbläsaren och kan delas senare.'),7000);} };
  });
}

export { Share, treeTitle, historyModal, askName, shareTreeModal, livingModal, sharePersonModal, canSharePerson, callName, showMeBar, hideMeBar, renderWaiting };
