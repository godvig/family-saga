/* Släktsagan · tree.js — The family tree: layout, drawing, animation and the kinship highlight. */
import { CERT_SV, P, avatarMedia, certOf, avatarUrl, children, cropPct, fullName, homePerson, initials, lifespan, partners, placeName, sexColor, shortName } from './domain.js?v=76';
import { pickImageFor } from './media.js?v=76';
import { openPersonModal } from './modal.js?v=76';
import { openCount } from './panel.js?v=76';
import { printChart } from './print.js?v=76';
import { relChainSheet, relation } from './relationship.js?v=76';
import { emptyState, renderAll, select, setFocus } from './router.js?v=76';
import { treeOf, trees } from './start.js?v=76';
import { DATA_REV, HIDDEN, S, activeView, ui } from './state.js?v=76';
import { Store } from './store.js?v=76';
import { themeName } from './theme.js?v=76';
import { $, esc, toast } from './util.js?v=76';
import { hideModal } from './views.js?v=76';
import { Share } from './share.js?v=76';

/* ============ TREE ============ */
const KIN_LEVELS=['Inga','Syskon','Kusiner','Sysslingar','Tremänningar','Fyrmänningar','Femmänningar','Sexmänningar','Sjumänningar','Åttamänningar','Niomänningar'];
/* Card formats. Big cards lie down, with a 3:4 portrait (PW×PH) on the left; compact cards
   stand up, narrow, with the portrait on top, so wide trees take less room sideways. CG is the gap
   between partners, SEP between brothers and sisters. */
const CARD_FORMATS={
  big:{CW:224,CH:100,PX:12,PY:10,PW:60,PH:80,MAXC:17,CG:14,SEP:20},
  compact:{CW:104,CH:124,PX:30,PY:12,PW:44,PH:54,MAXC:14,CG:12,SEP:14},
};
let CW=224,CH=100,PX=12,PY=10,PW=60,PH=80,MAXC=17,CG=14,SEP=20,FORMAT='big';
/** Pick the card format: 'big' or 'compact'. */
function setCardSize(f){FORMAT=CARD_FORMATS[f]?f:'big'; ({CW,CH,PX,PY,PW,PH,MAXC,CG,SEP}=CARD_FORMATS[FORMAT]);}
const cardFormat=()=>FORMAT;
/** The measures of the current format (live; the module's exported numbers are copied into `app` once). */
const cardDims=()=>({format:FORMAT,CW,CH,CG,SEP});

/* Tree layout: ancestors above, the focus person's row, descendants below, and side
   branches (siblings, cousins …) packed outside the direct line. Couples sit side by side. */
function treeLayout(F,showSp){
  const ROW=CH+56, STEP=CW+CG, JOG=Math.round(CW/3), NEAR=14, nodes=[], links=[];
  const W=d=>CW+((d&&d.sps)?d.sps.length:0)*STEP+((d&&d.sibs)?d.sibs.length:0)*(CW+SEP);
  // a family is its two parents (or one): every line of it carries the same key
  const famKey=(a,b)=>[a||'',b||''].sort().join('|');
  /* Partners stand in the order of the oldest child they have with the person: the partner with the
     oldest shared child first. Partners without shared children follow, by their own birth year, and
     ties keep the order the partners were added in. Children without a year count after those with one. */
  const yearOr=(q,d)=>KinCore.yearOf(q.birthDate)||d;
  const spOrder=(p,sps)=>sps.map((q,i)=>{const ys=children(p.id).filter(c=>c.fatherId===q.id||c.motherId===q.id).map(c=>yearOr(c,Infinity));
      return {q,i,none:ys.length?0:1,y:ys.length?Math.min(...ys):yearOr(q,Infinity)};})
    .sort((a,b)=>a.none-b.none||(a.y-b.y||0)||a.i-b.i).map(o=>o.q);
  /* Where the person stands among their sorted partners (index into the row). With one partner the
     couple reads man – woman as before; with more, the person goes in the middle so the sides come out
     even (a man leans left, a woman right, when the count is odd). */
  const meAt=(p,sps,focus)=>sps.length===1?((focus?p.sex==='K':p.sex==='K'&&sps[0].sex!=='K')?1:0):(p.sex==='K'?Math.ceil:Math.floor)(sps.length/2);
  /* A partner who does not stand next to the person (the third of three, say) is joined to the person's
     own card by a low dashed bracket over the cards in between, never to the card next to them. The
     m-th bracket on one side runs m steps higher and starts nearer the middle of the person's card, so
     brackets on the same side nest without crossing, and all of them stay clear of the line up to the
     person's parents. A family with that partner hangs from a dot on the bracket, above the gap
     between the partner and the card inside them; its line goes down through that gap. */
  const arcLink=(x0,x,side,m,fk,a,b)=>({type:'arc',x1:x0+side*(CW/2-10*m),x2:x-side*(CW/2-12),r:0,m,fk,a,b});
  // ancestors
  const anc=(p,depth,rel)=>{const n={p,rel,children:[]}; if(depth<ui.ancGen){for(const rel of ['father','mother']){const q=P(p[rel+'Id']); if(q) n.children.push(anc(q,depth+1,rel)); else if(Store.canEdit&&!p[rel+'Id']&&depth<2) n.children.push({ghost:rel,of:p.id,rel,children:[]});}} return n;};
  const aRoot=d3.hierarchy(anc(F,0,null));
  /* Where an ancestor's own family goes: a man's brothers and sisters (and other partners) stand to his
     left, a woman's to her right, so every couple reads [his family] man – woman [her family].
     Only the outermost lines (father's father's … on the left, mother's mother's … on the right) have
     open space below them; there a sibling brings their descendants ("outer"). Everywhere else the
     space below belongs to the couple's own children, so siblings stand alone with a count of the
     descendants that are not drawn. */
  aRoot.each(n=>{ n.side=n.data.rel==='mother'?1:-1;
    n.spL=n.depth===0||(n.parent.spL&&n.data.rel==='father'); n.spR=n.depth===0||(n.parent.spR&&n.data.rel==='mother');
    n.outer=n.depth>0&&(n.side<0?n.spL:n.spR); });
  const lim=Math.min(ui.kinDeg,ui.ancGen);
  const born=q=>KinCore.yearOf(q.birthDate)||9999;
  const descCount=q=>{const seen=new Set(), st=[q.id]; while(st.length) for(const c of children(st.pop())) if(!seen.has(c.id)){seen.add(c.id); st.push(c.id);} return seen.size;};
  /* An ancestor's other partners (e.g. a father's later wife) sit on the outer side of the couple, in
     partner order outwards from it: the nearest has the oldest shared child, those without children
     stand furthest out. So each one's dot for their children stays between them and the ancestor. */
  const ancIds=new Set(); aRoot.each(n=>{if(n.data.p) ancIds.add(n.data.p.id);});
  const taken=new Set([...ancIds,...(showSp?partners(F).map(q=>q.id):[])]);
  aRoot.each(n=>{n.data.sps=[]; if(!showSp||n.depth===0||!n.data.p) return;
    n.data.sps=spOrder(n.data.p,partners(n.data.p).filter(q=>!taken.has(q.id))); n.data.sps.forEach(q=>taken.add(q.id));});
  // brothers and sisters of the ancestors on the inner lines: part of the ancestor's own place in the row
  aRoot.each(n=>{n.data.sibs=[]; if(n.depth<1||n.depth>=lim||!n.data.p||n.outer) return;
    const kids=[]; for(const c of n.children||[]) if(c.data.p) for(const k of children(c.data.p.id)) if(!taken.has(k.id)&&!kids.includes(k)) kids.push(k);
    kids.forEach(k=>taken.add(k.id));
    // oldest to the left, youngest to the right, on whichever side they stand
    n.data.sibs=kids.map((k,i)=>[k,i]).sort((a,b)=>(born(a[0])-born(b[0])||a[1]-b[1])*n.side).map(a=>a[0]);});
  /* A node's x is its own card; its partners and brothers and sisters reach out to one side only. d3
     centres every node under its two parents, so each ancestor stands right below their parents' dot.
     A couple stands one step apart unless their own ancestors need more room (the placeholders for
     missing parents keep their old spacing).
     d3 asks for the separation in either order, so the row order (pre-order) tells left from right. */
  const ord=new Map(); {let i=0; aRoot.eachBefore(n=>ord.set(n,i++));}
  const reach=(n,dir)=>CW/2+(n.data.rel&&(n.data.rel==='mother'?1:-1)===dir?W(n.data)-CW:0);
  d3.tree().nodeSize([1,ROW]).separation((a,b)=>{const [l,r]=ord.get(a)<ord.get(b)?[a,b]:[b,a]; return reach(l,1)+reach(r,-1)+(a.parent===b.parent?(a.data.ghost||b.data.ghost?18:CG):40);})(aRoot);
  const extraPos={};
  aRoot.each(n=>{n.y=-n.depth*ROW; if(n.depth===0) return; nodes.push(n);
    const sps=n.data.sps||[], sibs=n.data.sibs||[]; if(!sps.length&&!sibs.length) return;
    const side=n.side;
    // each partner one step out from the one before: a line to the nearest, a bracket to the others
    n.spN=sps.map((q,i)=>{const x=n.x+side*(i+1)*STEP; const pn={data:{p:q,partner:true},x,y:n.y,of:n,i}; nodes.push(pn); extraPos[q.id]=pn;
      const inner=n.x+side*i*STEP, fk=famKey(n.data.p.id,q.id);
      pn.cp=i===0?{type:'cp',x1:inner+side*CW/2,x2:x-side*CW/2,y:n.y,fk}:{...arcLink(n.x,x,side,i,fk,n.data.p.id,q.id),y:n.y-CH/2};
      links.push(pn.cp); pn.dot={x:(x+inner)/2,arc:i?pn.cp:null}; return pn;});
    const x0=n.x+side*sps.length*STEP;
    n.sibN=sibs.map((q,i)=>{const sn={data:{p:q,sib:true,more:descCount(q)},x:x0+side*(i+1)*(CW+SEP),y:n.y}; nodes.push(sn); return sn;});});
  // the dot two parents' children hang from: between an ancestor couple, or on a partner's line or bracket
  const dotOf=(fa,mo)=>{if(!fa||!mo) {const q=fa||mo; return {x:q.x,y:q.y};}
    const pn=fa.of===mo?fa:mo.of===fa?mo:null; if(pn) return {x:pn.dot.x,y:pn.y,mid:true,arc:pn.dot.arc};
    return {x:(fa.x+mo.x)/2,y:fa.y,mid:true};};
  const idOf=n=>n&&n.data&&n.data.p?n.data.p.id:'';
  // parents are drawn as a couple: a line between them, a dot in the middle, one line down to the child
  aRoot.each(n=>{ const ps=n.children||[]; if(!ps.length) return; const tgt=n.depth===0?{x:0,y:0}:n;
    if(ps.length===2){const [a,b]=ps[0].x<ps[1].x?ps:[ps[1],ps[0]]; const ghost=!a.data.p||!b.data.p, fk=ghost?null:famKey(idOf(a),idOf(b));
      links.push({type:'cp',x1:a.x+CW/2,x2:b.x-CW/2,y:a.y,dash:ghost,anc:true,fk});
      links.push({type:'desc',s:{x:(a.x+b.x)/2,y:a.y,mid:true},t:tgt,fk});}
    else links.push({type:'desc',s:{x:ps[0].x,y:ps[0].y},t:tgt,fk:ps[0].data.p?famKey(idOf(ps[0]),''):null});
    // the ancestor's brothers and sisters hang from the same parents (half-siblings from the parent they share)
    if(n.sibN&&n.sibN.length){ const pos={}; for(const c of ps) if(c.data.p) pos[c.data.p.id]=c;
      for(const sn of n.sibN){ const k=sn.data.p, full=ps.length===2&&k.fatherId===n.data.p.fatherId&&k.motherId===n.data.p.motherId;
        const fa=pos[k.fatherId]||extraPos[k.fatherId], mo=pos[k.motherId]||extraPos[k.motherId];
        links.push({type:'desc',s:full?{x:(ps[0].x+ps[1].x)/2,y:ps[0].y,mid:true}:dotOf(fa,mo),t:sn,fk:famKey(fa?k.fatherId:'',mo?k.motherId:'')}); }} });
  // the focus person's partners, in partner order, with the focus person among them
  const parts=showSp?spOrder(F,partners(F)):[];
  const shown=new Set([F.id]); aRoot.each(n=>{if(n.data.p) shown.add(n.data.p.id); (n.data.sibs||[]).forEach(q=>shown.add(q.id));}); parts.forEach(q=>shown.add(q.id)); Object.keys(extraPos).forEach(id=>shown.add(id));
  /* A person with partners and their own children, down to depth maxD. A partner's children with
     someone else are not the person's descendants and are not drawn here. */
  const mkF=(p,dd,maxD,given)=>{shown.add(p.id);
    const sps=given||(showSp?partners(p).filter(q=>!shown.has(q.id)):[]); sps.forEach(q=>shown.add(q.id));
    const kids=dd<maxD?children(p.id).filter(c=>!shown.has(c.id)):[]; kids.forEach(c=>shown.add(c.id));
    return {p,sps:spOrder(p,sps),kids:kids.map(c=>mkF(c,dd+1,maxD))};};
  /* Laying out a family. A result holds cards and lines relative to the person's card (x 0, row 0) and
     how far it reaches on each row (ext). Moving a result moves all of it. */
  const grow=(ext,r,l,rr)=>{const e=ext[r]; if(!e) ext[r]=[l,rr]; else {if(l<e[0]) e[0]=l; if(rr>e[1]) e[1]=rr;}};
  const move=(res,dx,dr)=>{for(const n of res.nodes){n.x+=dx; n.r+=dr;}
    for(const l of res.links){ if(l.type==='cp'||l.type==='arc'){l.x1+=dx; l.x2+=dx; l.r+=dr;} else {l.s.x+=dx; l.s.r+=dr;} }
    const e={}; for(const [r,v] of Object.entries(res.ext)) e[+r+dr]=[v[0]+dx,v[1]+dx]; res.ext=e; return res;};
  // brothers and sisters side by side (shoulder to shoulder, their own descendants further apart), centred on x 0, one row down
  const block=subs=>{const out={nodes:[],links:[],ext:{},tops:[]}; const offs=[];
    for(const s of subs){let o=0; if(offs.length){o=-Infinity; for(const [r,e] of Object.entries(s.ext)){const a=out.ext[r]; if(a) o=Math.max(o,a[1]+(+r===0?SEP:SEP*2)-e[0]);}}
      offs.push(o); for(const [r,e] of Object.entries(s.ext)) grow(out.ext,r,e[0]+o,e[1]+o); s.o=o;}
    const c=(offs[0]+offs[offs.length-1])/2; out.ext={};
    for(const s of subs){move(s,s.o-c,1); out.nodes.push(...s.nodes); out.links.push(...s.links); out.tops.push(s.nodes[0]); for(const [r,e] of Object.entries(s.ext)) grow(out.ext,r,e[0],e[1]);}
    return out;};
  /* A child's line is straight below its dot, or steps at least JOG to the side: never a short jog, which
     reads as two lines side by side. It also keeps NEAR px away from another family's line down. */
  const lineOk=(x,dot,trunks)=>{const off=Math.abs(x-dot); return !(off>0.5&&off<JOG-0.5)&&trunks.every(t=>Math.abs(t-dot)<0.5||Math.abs(x-t)>=NEAR-0.5);};
  /* Where the children's blocks go under a person and their partners. The partners stay one step apart;
     the blocks stand side by side in partner order, as near as they can to their own family's dot
     (a big family pulls harder than a small one), with every line as lineOk says and the tree as narrow
     as that allows. A small search over the few places that matter: under the dot, a child straight
     below it, a child JOG to the side, a child just clear of another family's line. */
  const placeBlocks=(fams,row0)=>{
    const trunks=fams.map(f=>f.dot.x);
    const cost=(f,o)=>{let v=0; for(const n of f.b.tops) if(!lineOk(n.x+o,f.dot.x,trunks)) v++; return v*1e6+f.b.tops.length*Math.abs(o-f.dot.x);};
    let beam=[{c:0,os:[],ext:{}}];
    for(const f of fams){ const cands=new Set([f.dot.x]);
      for(const n of f.b.tops){ cands.add(f.dot.x-n.x); cands.add(f.dot.x-n.x-JOG); cands.add(f.dot.x-n.x+JOG); for(const t of trunks) if(t!==f.dot.x){cands.add(t-NEAR-n.x); cands.add(t+NEAR-n.x);} }
      const next=[];
      for(const st of beam){ let lo=-Infinity; for(const [r,e] of Object.entries(f.b.ext)){const a=st.ext[r]; if(a) lo=Math.max(lo,a[1]+SEP*2-e[0]);}
        const os=new Set([...cands].map(o=>Math.max(o,lo))); if(lo>-Infinity) os.add(lo);
        for(const o of os){ const ext={...st.ext}; for(const [r,e] of Object.entries(f.b.ext)){const a=ext[r]; ext[r]=a?[Math.min(a[0],e[0]+o),Math.max(a[1],e[1]+o)]:[e[0]+o,e[1]+o];}
          next.push({c:st.c+cost(f,o),os:[...st.os,o],ext});} }
      next.sort((a,b)=>a.c-b.c); beam=next.slice(0,24);}
    // narrower wins among equals; half as much as moving off the dots
    const wide=st=>{let l=row0[0], r=row0[1]; for(const e of Object.values(st.ext)){l=Math.min(l,e[0]); r=Math.max(r,e[1]);} return r-l;};
    let best=beam[0], bc=Infinity; for(const st of beam){const c=st.c+wide(st)/2; if(c<bc-1e-9){bc=c; best=st;}}
    return best.os;};
  /* A person, their partners in a row, one step apart, and each couple's children in blocks below,
     placed by placeBlocks. Each family's line runs from its dot down to its own lane and across to its
     children, so the dot need not stand right above its block. */
  const layF=(t,focus)=>{
    const seq=[...t.sps]; const k=meAt(t.p,t.sps,focus); seq.splice(k,0,null);
    const xs=seq.map((q,j)=>(j-k)*STEP), inner=j=>j<k?j+1:j-1;
    const res={p:t.p,nodes:[{data:{p:t.p},x:0,r:0}],links:[],ext:{}};
    const cps=seq.map((q,j)=>{ if(!q) return null; const i=inner(j), fk=famKey(t.p.id,q.id);
      const l=Math.abs(j-k)===1?{type:'cp',x1:Math.min(xs[j],xs[i])+CW/2,x2:Math.max(xs[j],xs[i])-CW/2,r:0,fk}:arcLink(0,xs[j],j<k?-1:1,Math.abs(j-k)-1,fk,t.p.id,q.id);
      res.nodes.push({data:{p:q,partner:true},x:xs[j],r:0}); res.links.push(l); return l;});
    const fam=new Map(); for(const c of t.kids){const o=c.p.fatherId===t.p.id?c.p.motherId:c.p.fatherId; let j=seq.findIndex(q=>q&&q.id===o); if(j<0) j=k; if(!fam.has(j)) fam.set(j,[]); fam.get(j).push(c);}
    const fams=[...fam.keys()].sort((a,b)=>a-b).map(j=>({j,b:block(fam.get(j).map(c=>layF(c))),fk:famKey(t.p.id,j===k?'':seq[j].id),
      dot:j===k?{x:0,mid:false}:{x:(xs[j]+xs[inner(j)])/2,mid:true,arc:cps[j].type==='arc'?cps[j]:null}}));
    const os=placeBlocks(fams,[xs[0]-CW/2,xs[xs.length-1]+CW/2]);
    fams.forEach((f,i)=>{ move(f.b,os[i],0);
      res.nodes.push(...f.b.nodes); res.links.push(...f.b.links); for(const [r,e] of Object.entries(f.b.ext)) grow(res.ext,r,e[0],e[1]);
      for(const n of f.b.tops) res.links.push({type:'desc',s:{x:f.dot.x,r:0,mid:f.dot.mid,arc:f.dot.arc},t:n,fk:f.fk});});
    grow(res.ext,0,xs[0]-CW/2,xs[xs.length-1]+CW/2);
    return res;};
  // put a laid-out family in the tree with its row 0 at y0
  const put=(res,x0,y0,skip)=>{move(res,x0,0);
    for(const n of res.nodes){ if(n===skip) continue; n.y=y0+n.r*ROW; nodes.push(n);}
    for(const l of res.links){ if(l.type==='cp') l.y=y0+l.r*ROW; else if(l.type==='arc') l.y=y0+l.r*ROW-CH/2; else l.s={x:l.s.x,y:y0+l.s.r*ROW,mid:l.s.mid,arc:l.s.arc}; links.push(l);}};
  // the focus person's row and descendants
  const fRes=layF(mkF(F,0,ui.descGen,parts),true); put(fRes,0,0,fRes.nodes[0]);
  // side branches. Siblings may bring their descendants; further out, branches stop at the focus's generation.
  {const occ={}, GAPX=SEP*2;
   const occAdd=(r,l,rr)=>{const o=occ[r]||(occ[r]=[l,rr]); if(l<o[0]) o[0]=l; if(rr>o[1]) o[1]=rr;};
   for(const n of nodes) occAdd(Math.round(n.y/ROW),n.x-CW/2,n.x+CW/2); occAdd(0,-CW/2,CW/2);
   // a lone block of brothers and sisters goes to the side where the focus person has fewer partners
   const pSide=d=>fRes.nodes.filter(n=>n.data.partner&&n.r===0&&Math.sign(n.x)===d).length, sideDefault=pSide(1)>=pSide(-1)&&pSide(1)>0?-1:1;
   // only the focus person and the ancestors on the two outermost lines have room for whole branches
   const tops=[], groups=[]; aRoot.each(n=>{ if(n.depth>=1&&n.depth<=lim&&n.data.p&&(n.parent.depth===0||n.parent.outer)){ let g0=groups.find(g=>g.child===n.parent); if(!g0){g0={child:n.parent,d:n.depth,par:[]}; groups.push(g0);} g0.par.push(n);} });
   groups.sort((a,b)=>a.d-b.d);
   for(const g0 of groups){
     const pos={}; for(const n of g0.par) pos[n.data.p.id]=n;
     const kids=[]; for(const n of g0.par) for(const c of children(n.data.p.id)) if(!shown.has(c.id)&&!kids.includes(c)) kids.push(c);
     if(!kids.length) continue; kids.forEach(c=>shown.add(c.id));
     const xs=g0.par.map(n=>n.x), mxAll=xs.reduce((a,b)=>a+b,0)/xs.length, py=g0.par[0].y;
     const maxD=g0.d===1?1+ui.descGen:g0.d;
     // one block per parent couple (full siblings, half-siblings via each partner …), each next to its own junction
     const par=c=>[pos[c.fatherId]||extraPos[c.fatherId], pos[c.motherId]||extraPos[c.motherId]];
     const jOf=c=>dotOf(...par(c)).x;
     const parts2=new Map(); for(const c of kids){const k=(c.fatherId||'')+'|'+(c.motherId||''); if(!parts2.has(k)) parts2.set(k,[]); parts2.get(k).push(c);}
     const blocks=[...parts2.values()].sort((a,b)=>Math.abs(jOf(a[0]))-Math.abs(jOf(b[0])));
     // every family of this generation comes down from its own dot in the same gap: their lines must stay apart
     const trunks=blocks.map(bk=>jOf(bk[0]));
     if(g0.child.data.p) trunks.push(dotOf(...par(g0.child.data.p)).x);
     // The focus's own brothers and sisters are split over both sides, so the tree stays centred:
     // oldest to the left, youngest to the right, cut where the two sides come out most even.
     const place=[], solo=[];
     const width=res=>Math.max(...Object.values(res.ext).map(r=>r[1]-r[0]));
     for(const bk of blocks){
       const mx=jOf(bk[0]), subs=bk.map(k=>layF(mkF(k,1,maxD)));
       if(g0.d===1&&Math.abs(mx)<=CW/2&&subs.length>1){
         const ws=subs.map(s=>width(s)+GAPX), o0=occ[0]||[-CW/2,CW/2], fy=KinCore.yearOf(F.birthDate);
         const chrono=fy?subs.filter(t=>(KinCore.yearOf(t.p.birthDate)||9999)<fy).length:Math.ceil(subs.length/2);
         let best=0, bestScore=Infinity;
         for(let k=0;k<=subs.length;k++){ const l=-o0[0]+ws.slice(0,k).reduce((a,b)=>a+b,0), r=o0[1]+ws.slice(k).reduce((a,b)=>a+b,0);
           const score=Math.abs(l-r)+Math.abs(k-chrono)*CW*0.25; if(score<bestScore){bestScore=score; best=k;} }
         if(best>0) place.push({subs:subs.slice(0,best),mx,dir:-1}); if(best<subs.length) place.push({subs:subs.slice(best),mx,dir:1});
       } else if(g0.d===1) place.push({subs,mx,dir:mx<-CW/2?-1:mx>CW/2?1:(mxAll<-1?-1:mxAll>1?1:sideDefault)});
       else subs.forEach(sub=>solo.push({subs:[sub],mx,dir:g0.child.side,one:true,half:+(sub.p.fatherId!==g0.child.data.p.fatherId||sub.p.motherId!==g0.child.data.p.motherId),m:{rows:Object.keys(sub.ext).length,width:width(sub)},i:solo.length}));
     }
     /* An ancestor's brothers and sisters are placed one by one, outwards from the ancestor: first those
        who stand alone, then the branches – shallow and narrow ones nearest, deep and wide ones furthest
        out, where they have room to spread without pushing the others away. Equal ones keep birth order.
        Half-brothers and -sisters come after all of them, so their lines never have to cross the others'. */
     solo.sort((a,b)=>a.half-b.half||a.m.rows-b.m.rows||a.m.width-b.m.width||(born(b.subs[0].p)-born(a.subs[0].p))*a.dir||a.i-b.i);
     place.push(...solo);
     const pr=Math.round(py/ROW);
     for(const {subs,mx,dir,one} of place){
       const b=block(subs); let sh=mx;
       for(const [r,e] of Object.entries(b.ext)){const o=occ[pr+(+r)]; if(!o) continue; const gap=one&&+r===1?SEP:GAPX; // the siblings' own row: shoulder to shoulder with the ancestor
         if(dir<0) sh=Math.min(sh,o[0]-gap-e[1]); else sh=Math.max(sh,o[1]+gap-e[0]);}
       /* Pushed out past the others, the block moves on outwards until no child's line has a short jog
          or runs close beside another family's line (see lineOk). */
       const ok=s=>b.tops.every(n=>lineOk(n.x+s,mx,trunks));
       if(!ok(sh)){ const cs=[]; for(const n of b.tops){ cs.push(mx-n.x,mx-n.x+JOG,mx-n.x-JOG); for(const t of trunks) cs.push(t-NEAR-n.x,t+NEAR-n.x); }
         const s2=cs.filter(s=>(s-sh)*dir>=-0.01).sort((a,c)=>Math.abs(a-sh)-Math.abs(c-sh)).find(ok); if(s2!=null) sh=s2; }
       put(b,sh,py); for(const n of b.nodes) occAdd(Math.round(n.y/ROW),n.x-CW/2,n.x+CW/2);
       for(const n of b.tops){const [fa,mo]=par(n.data.p); tops.push({n,fa,mo});}
     }
   }
   // the lines up to the parents
   for(const {n,fa,mo} of tops){const k=n.data.p; links.push({type:'desc',s:dotOf(fa,mo),t:n,fk:famKey(fa?k.fatherId:'',mo?k.motherId:'')});}
  }
  nodes.push({data:{p:F},x:0,y:0,focus:true});
  // brackets to partners further out: just above the cards, nested ones higher
  const arcs=links.filter(l=>l.type==='arc'); for(const a of arcs) a.h=a.y-7-5*(a.m-1);
  for(const l of links) if(l.type==='desc'&&l.s.arc) l.s.top=l.s.arc.h;
  // give each family its own lane in the gap between two rows, so lines never merge
  const byGap={};
  {const G=new Map();
   for(const l of links){ if(l.type==='cp'||l.type==='arc'||l.type==='dot') continue;
    const top=l.type==='anc'?l.t.y:l.s.y, key=l.type==='anc'?l.s:(l.s.x+'|'+l.s.y);
     let g=G.get(key); if(!g){g={top,lo:Infinity,hi:-Infinity,ls:[],trunk:l.s.x,fk:l.fk}; G.set(key,g);}
     g.lo=Math.min(g.lo,l.s.x,l.t.x); g.hi=Math.max(g.hi,l.s.x,l.t.x); g.ls.push(l);}
   for(const g of G.values()) (byGap[g.top]=byGap[g.top]||[]).push(g);
   /* Two families whose lines overlap get different lanes. Where only one of them can run above the
      other without crossing (none of its children under the other's line, the other's trunk not under
      its own), that one gets the higher lane. */
   const near=(a,b)=>a.lo<b.hi+14&&b.lo<a.hi+14, under=(x,g)=>x>g.lo+0.5&&x<g.hi-0.5;
   const clear=(a,b)=>!a.ls.some(l=>under(l.t.x,b))&&!under(b.trunk,a), above=(a,b)=>near(a,b)&&clear(a,b)&&!clear(b,a);
   for(const [top,gs] of Object.entries(byGap)){ gs.sort((a,b)=>a.lo-b.lo); const left=[...gs], done=[];
     while(left.length){ let i=left.findIndex(g=>!left.some(h=>h!==g&&above(h,g))); if(i<0) i=0; const g=left.splice(i,1)[0];
       let L=Math.max(0,...done.filter(h=>above(h,g)).map(h=>h.lane+1)); while(done.some(h=>h.lane===L&&near(h,g))) L++; g.lane=L; done.push(g);}
     // the lanes keep clear of the cards, and of the brackets on top of the row below
     const t0=+top, M=Math.max(0,...arcs.filter(a=>Math.abs(a.y-(t0+ROW-CH/2))<1).map(a=>a.m));
     const lo=t0+CH/2+6, hi=t0+ROW-CH/2-(M?13+5*(M-1):6), mid=(lo+hi)/2;
     const nL=Math.max(0,...gs.map(g=>g.lane+1)), step=nL>1?Math.min(13,(hi-lo)/(nL-1)):0;
     for(const g of gs){const my=mid+(g.lane-(nL-1)/2)*step; for(const l of g.ls) l.my=my;}}}
  // junction dots where a couple's line to their children starts
  const dots=new Map(); for(const l of links) if(l.type==='desc'&&l.s.mid) dots.set(l.s.x+'|'+l.s.y,{x:l.s.x,y:l.s.top!=null?l.s.top:l.s.y,fk:l.fk});
  links.push(...[...dots.values()].map(d=>({type:'dot',...d})));
  /* Family colours. A person with more than one family in view gets one colour per family (couple line,
     dot and children's lines alike), and so do families whose lines run alongside each other. Families
     of the same person, or in neighbouring lanes, never share a colour; everyone else stays neutral. */
  {const nb=new Map(), add=(a,b)=>{if(!a||!b||a===b) return; for(const [x,y] of [[a,b],[b,a]]){if(!nb.has(x)) nb.set(x,new Set()); nb.get(x).add(y);}};
   const of=new Map(); for(const l of links) if(l.fk) for(const id of l.fk.split('|')) if(id){if(!of.has(id)) of.set(id,new Set()); of.get(id).add(l.fk);}
   for(const fs of of.values()) if(fs.size>1) for(const a of fs) for(const b of fs) add(a,b);
   for(const gs of Object.values(byGap)) for(const g of gs) for(const o of gs) if(o!==g&&o.lo<g.hi+30&&o.hi>g.lo-30) add(g.fk,o.fk);
   const order=[]; for(const l of links) if(l.fk&&nb.has(l.fk)&&!order.includes(l.fk)) order.push(l.fk);
   const col=new Map(); for(const f of order){const used=new Set([...nb.get(f)].map(o=>col.get(o)).filter(Boolean)); let c=1; while(used.has(c)&&c<5) c++; col.set(f,c);}
   for(const l of links) l.fam=l.fk&&col.get(l.fk)||0;}
  return {nodes,links,aRoot};
}
/* An upright card: the sex as a coloured edge on top, the portrait (or initials) in the middle, the
   given names and the surname on a line each, then the years. Names are measured, set at 12 px or
   11.5 px, and cut with an ellipsis only if they still don't fit; the whole name is in the title.
   Kept apart from the tree so a view of upright cards can use it too. */
let _measure=null;
function textWidth(t,size){ if(!_measure) _measure=document.createElement('canvas').getContext('2d');
  _measure.font=`600 ${size}px "IBM Plex Sans", system-ui, sans-serif`; return _measure.measureText(t).width; }
function nameLines(p,avail){
  const nm=fullName(p), sn=(p.surname||'').trim();
  let lines;
  if(sn&&nm.endsWith(sn)&&nm.length>sn.length) lines=[nm.slice(0,nm.length-sn.length).trim(),sn];
  else { const ws=nm.split(' '); lines=[ws[0]]; for(const w of ws.slice(1)){const i=lines.length-1; if(i===0&&textWidth(lines[0]+' '+w,11.5)>avail) lines.push(w); else lines[i]+=' '+w;} }
  const size=lines.every(l=>textWidth(l,12)<=avail)?12:11.5;
  const cut=l=>{ if(textWidth(l,size)<=avail) return l; let s=l; while(s.length>1&&textWidth(s+'…',size)>avail) s=s.slice(0,-1); return s.trimEnd()+'…'; };
  return {nm,size,lines:lines.map(cut)};
}
/** Does the empty picture on a card ask for a photo? Not in the example: there it is part of the card, and a click selects the person. */
const slotAsks=()=>Store.canEdit&&!Store.demo;
/** A picture that can't be fetched (no such file, no connection) gives way to the empty picture, drawn by `slot` in its place. */
const orSlot=(im,slot)=>im.on('error',function(){const g=d3.select(this.parentNode).insert('g',()=>this); this.remove(); slot(g);});
function drawUprightCard(el,p,{w,h,px,py,pw,ph,addPhoto}){
  el.append('rect').attr('x',8).attr('y',0).attr('width',w-16).attr('height',5).attr('rx',2).style('fill',sexColor(p));
  const av=avatarUrl(p);
  const slot=sl=>{ sl.attr('class','ph-slot'+(addPhoto?' can':''));
    sl.append('rect').attr('x',px).attr('y',py).attr('width',pw).attr('height',ph).attr('rx',6);
    sl.append('text').attr('class','ini').attr('x',px+pw/2).attr('y',py+ph/2+5).attr('text-anchor','middle').text(initials(p));
    if(addPhoto){ sl.append('title').text('Lägg till en bild'); sl.on('click',ev=>{ev.stopPropagation(); pickImageFor(p.id);}); }};
  if(av){const c=cropPct(avatarMedia(p),pw/ph), im=el.append('image').attr('href',av).attr('clip-path','url(#avclip)');
    if(c) im.attr('x',px+c.l/100*pw).attr('y',py+c.t/100*ph).attr('width',c.w/100*pw).attr('height',c.h/100*ph).attr('preserveAspectRatio','none');
    else im.attr('x',px).attr('y',py).attr('width',pw).attr('height',ph).attr('preserveAspectRatio','xMidYMin slice');
    orSlot(im,slot);}
  else slot(el.append('g'));
  const {nm,size,lines}=nameLines(p,w-10), y0=py+ph+16, LH=14;
  const t=el.append('text').attr('class','nm').attr('x',w/2).attr('y',y0).attr('text-anchor','middle').style('font-size',size+'px');
  lines.forEach((l,i)=>t.append('tspan').attr('x',w/2).attr('dy',i?LH:0).text(l)); t.append('title').text(nm);
  el.append('text').attr('class','yr').attr('x',w/2).attr('y',y0+(lines.length-1)*LH+16).attr('text-anchor','middle').text(lifespan(p)||'år okänt');
}
/* Who has reigned (p.reign, only in the example): a crown on the top edge of the picture and the years on a plate over its
   bottom edge, placed from the picture's own measures. The text has the size of the card's line of years, and the plate
   is as wide as it needs: every figure is .6 em and the dash under .7. Counted, not measured, since the font may arrive after
   the tree is drawn. The card keeps its size and its lines of text. */
const REIGN={big:{crown:24,up:12,h:16,lap:10,size:11.5},compact:{crown:20,up:8,h:14,lap:12,size:10}};
function drawReign(el,p){
  const r=p.reign; if(!r||!r.from) return;
  const m=REIGN[FORMAT], mid=PX+PW/2, years=`${r.from}–${r.to||''}`, w=Math.ceil(((years.length-1)*.6+.7)*m.size)+8;
  const c=el.append('g').attr('class','crown').attr('transform',`translate(${mid-m.crown/2},${PY-m.up}) scale(${m.crown/24})`);
  c.append('path').attr('d','M3.2 12.6 L2 4.8 L7.6 8.6 L12 2.6 L16.4 8.6 L22 4.8 L20.8 12.6 Z').attr('stroke-linejoin','round');
  c.append('rect').attr('x',3).attr('y',11.6).attr('width',18).attr('height',3).attr('rx',1);
  for(const [x,y] of [[2,4.6],[12,2.4],[22,4.6]]) c.append('circle').attr('cx',x).attr('cy',y).attr('r',1.4);
  const t=el.append('g').attr('class','reign').attr('transform',`translate(${mid-w/2},${PY+PH-m.lap})`);
  t.append('rect').attr('width',w).attr('height',m.h).attr('rx',4);
  t.append('text').attr('x',w/2).attr('y',m.h/2+m.size*.36).attr('text-anchor','middle').style('font-size',m.size+'px').text(years);
  if(p.occupation) for(const g of [c,t]) g.append('title').text(p.occupation);
}
let treeZoom=null;
/** Zoom the tree onto a person. If they aren't in the current tree, rebuild it around them (unless locked). */
/* Locked tree, step 2: someone outside the locked tree was picked (from search, the panel or a link).
   Instead of rebuilding the tree around them, grow it – more generations, wider side branches or
   partners, same focus – until they are in it. The new branch glides in; the old view is one click away. */
function growLockedTree(id){
  const F=P(ui.focus); if(!F||!P(id)) return null;
  const was={ancGen:ui.ancGen,descGen:ui.descGen,kinDeg:ui.kinDeg,showPartners:ui.showPartners};
  const rel=relation(F.id,id), r=rel&&rel.r;
  let a=ui.ancGen, d=ui.descGen, k=ui.kinDeg, sp=ui.showPartners!==false;
  if(r){ a=Math.max(a,Math.min(10,r.a)); d=Math.max(d,Math.min(10,r.b-r.a)); k=Math.max(k,Math.min(KIN_LEVELS.length-1,r.a,r.b)); }
  if(rel&&(rel.kind==='inlaw'||rel.kind==='partner')) sp=true;
  const fits=()=>{ Object.assign(ui,{ancGen:a,descGen:d,kinDeg:k,showPartners:sp}); return treeLayout(F,sp).nodes.some(n=>n.data.p&&n.data.p.id===id); };
  let ok=false;
  for(let i=0;i<16;i++){ if(fits()){ok=true; break;}
    if(!sp) sp=true; else if(k<Math.min(a,KIN_LEVELS.length-1)) k++; else if(a<10) a++; else if(d<10) d++; else break; }
  if(!ok){ Object.assign(ui,was); return null; }
  const ch=[]; if(a!==was.ancGen) ch.push(`anor ${was.ancGen} → ${a}`); if(d!==was.descGen) ch.push(`ättlingar ${was.descGen} → ${d}`);
  if(k!==was.kinDeg) ch.push(`sidogrenar ${KIN_LEVELS[was.kinDeg].toLowerCase()} → ${KIN_LEVELS[k].toLowerCase()}`); if(sp&&was.showPartners===false) ch.push('partner visas');
  return {was,changes:ch};
}
function reachInLockedTree(id){
  const name=fullName(P(id)), g=growLockedTree(id);
  if(!g){ toast(`${name} är inte släkt med ${shortName(P(ui.focus))} på ett sätt som ryms i trädet.`,7000,{label:'Bygg om runt '+shortName(P(id)),fn:()=>{ui.treeLock=false; setFocus(id); ui.treeKey=null; select('person',id); renderAll();}}); select('person',id); return; }
  // keep the focus card where it is while the tree grows, then glide over to the new person
  const pos=ui.treePos&&ui.treePos.get(ui.focus), el0=$('#treeSvg');
  if(pos&&el0){ const t=d3.zoomTransform(el0); ui.treeAnchor={x:t.applyX(pos.x),y:t.applyY(pos.y),k:t.k}; }
  ui.treeKey=null; select('person',id);
  setTimeout(()=>{ const p2=ui.treePos&&ui.treePos.get(id); if(p2) treeGoTo(id); },750);
  toast(`Trädet växte så att ${name} syns${g.changes.length?' ('+g.changes.join(', ')+')':''}.`,7000,{label:'Ångra',fn:()=>{Object.assign(ui,g.was); ui.treeKey=null; renderAll();}});
}
function treeGoTo(id){
  if(!id||!P(id)) return;
  const pos=ui.treePos&&ui.treePos.get(id);
  if(!pos){ if(ui.treeLock){ reachInLockedTree(id); return; }
    setFocus(id); ui.treeKey=null; ui.treeZoomTo=id; select('person',id); return; }
  const el0=$('#treeSvg'), t=d3.zoomTransform(el0), k=Math.max(t.k,.95), W=el0.clientWidth, H=el0.clientHeight;
  d3.select(el0).transition().duration(450).call(treeZoom.transform,d3.zoomIdentity.translate(W/2-pos.x*k,(H+50)/2-pos.y*k).scale(k));
  if(!(ui.sel&&ui.sel.id===id)) select('person',id);
}
/* Lighting up one family: a click on its couple line, bracket, dot or children's lines lights the
   parents' cards, the lines and the children's cards and dims the rest, as the kinship path does.
   Not saved; it goes out with ×, a second click, a click on the background, Esc or a new focus. */
let FAMS=new Map();
const famNames=f=>f.ids.map(P).filter(Boolean).sort((a,b)=>(a.sex==='M'?0:1)-(b.sex==='M'?0:1)).map(fullName).join(' och '); // man first, as on the cards
function famLabel(f){
  const n=f.ids.length===2?children(f.ids[0]).filter(c=>c.fatherId===f.ids[1]||c.motherId===f.ids[1]).length:f.kids.size;
  return famNames(f)+' · '+(n?n+' barn':f.ids.length===2?'inga gemensamma barn':'inga barn');
}
function famShow(){
  const svg=d3.select('#treeSvg'); if(svg.empty()) return;
  const f=ui.famHL&&FAMS.get(ui.famHL.fk); if(!f) ui.famHL=null;
  if(ui.relHL) return; // the kinship path has the tree while it is lit
  svg.classed('relhl',!!f).classed('famhl',!!f);
  const lit=new Set(f?[...f.ids,...f.kids]:[]);
  svg.selectAll('g.card').classed('hl',function(){return lit.has(this.getAttribute('data-k'));});
  svg.selectAll('path.link').classed('hl',function(){return !!f&&this.getAttribute('data-f')===f.fk;});
  let bn=$('#relBanner');
  if(f){ if(!bn){bn=document.createElement('div'); bn.id='relBanner'; $('#treeWrap').appendChild(bn);} bn.dataset.kind='fam';
    bn.innerHTML=`<span>${esc(famLabel(f))}</span><button class="iconbtn" id="famOff" title="Sluta markera" aria-label="Sluta markera">×</button>`;
    $('#famOff').onclick=()=>{ui.famHL=null; famShow();}; }
  else if(bn&&bn.dataset.kind==='fam') bn.remove();
}
function famToggle(fk){ if(ui.relHL) return; ui.famHL=ui.famHL&&ui.famHL.fk===fk?null:{fk,focus:ui.focus}; famShow(); }
document.addEventListener('keydown',e=>{ if(e.key==='Escape'&&ui.famHL&&!document.querySelector('.ov')){ui.famHL=null; famShow();} });
/* The tree's own buttons. The settings sit behind "Visa": a sheet from below on a narrow screen,
   one sideways-scrolling row on a low one (a phone lying down), an ordinary row on a wide one. */
const svgI=d=>`<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON={
  opts:svgI('<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>').replace(/22/g,'18'),
  fit:svgI('<path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4"/>'),
  sel:svgI('<circle cx="12" cy="12" r="6.5"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3"/>'),
  lock:svgI('<rect x="5" y="11" width="14" height="9.5" rx="2"/><path d="M8.5 11V7.5a3.5 3.5 0 0 1 6.8-1.2"/>'),
  locked:svgI('<rect x="5" y="11" width="14" height="9.5" rx="2"/><path d="M8.5 11V7.5a3.5 3.5 0 0 1 7 0V11"/>'),
  add:svgI('<path d="M12 5v14M5 12h14"/>').replace('stroke-width="1.9"','stroke-width="2.4"'),
};
function treeOpts(open,refocus){
  const tt=document.querySelector('.tt-tree'), b=$('#tOpts'); if(!tt||!b) return;
  const had=tt.contains(document.activeElement);
  tt.classList.toggle('open',open); b.setAttribute('aria-expanded',open); $('#tScrim').classList.toggle('on',open);
  const box=$('#tOptsBox'); box.style.transform='';
  if(open){ if(matchMedia(SHEET_MQ).matches) $('#tOptsClose').focus(); }
  else if(refocus||had) b.focus();
}
const SHEET_MQ='(max-width:700px) and (min-height:501px)';
/* The sheet goes down with a swipe on its top edge, as the person sheet does. */
function bindOptsSwipe(){
  const hd=document.querySelector('.tt-head'), box=$('#tOptsBox'); let y0=null;
  hd.onpointerdown=e=>{ if(e.target.closest('button')||!matchMedia(SHEET_MQ).matches) return; y0=e.clientY; hd.setPointerCapture(e.pointerId); box.style.transition='none'; };
  hd.onpointermove=e=>{ if(y0!=null) box.style.transform=`translateY(${Math.max(0,e.clientY-y0)}px)`; };
  hd.onpointerup=hd.onpointercancel=e=>{ if(y0==null) return; const dy=e.clientY-y0; y0=null; box.style.transition=''; box.style.transform=''; if(dy>50) treeOpts(false); };
}
window.addEventListener('keydown',e=>{ const tt=document.querySelector('.tt-tree.open');
  if(e.key==='Escape'&&tt&&!document.querySelector('.ov')){ e.stopImmediatePropagation(); treeOpts(false,true); } },true);
function renderTree(fresh){
  const v=$('#view');
  if(!Object.keys(S.persons).length){v.innerHTML=emptyState();ui.treeKey=null;return;}
  const F=P(ui.focus);
  if(!$('#treeSvg')||fresh){
    v.innerHTML=`<div id="treeWrap"><svg id="treeSvg"><defs><clipPath id="avclip"><rect x="12" y="10" width="60" height="80" rx="6"/></clipPath></defs><g class="vp"></g></svg>
      <div class="tree-tools tt-tree">
        <span class="fname" id="tfName"></span>
        <span id="tTrees" class="ctl"></span>
        <button class="btn sm" id="tMe" title="Gå till dig i trädet" style="display:none">★ Jag</button>
        <button class="btn sm tt-toggle" id="tOpts" aria-expanded="false" aria-controls="tOptsBox">${ICON.opts}<span>Visa</span></button>
        <div class="tt-opts" id="tOptsBox" role="group" aria-labelledby="tOptsTitle">
          <div class="tt-head"><span class="tt-grip" aria-hidden="true"></span><b id="tOptsTitle">Visa i trädet</b><button class="btn sm" id="tOptsClose">Stäng</button></div>
          <div class="tt-body">
            <span class="ctl">Anor <select id="tAnc">${[1,2,3,4,5,6,7,8,9,10].map(n=>`<option ${n===ui.ancGen?'selected':''}>${n}</option>`).join('')}</select></span>
            <span class="ctl">Ättlingar <select id="tDesc">${[0,1,2,3,4,5,6,7,8,9,10].map(n=>`<option ${n===ui.descGen?'selected':''}>${n}</option>`).join('')}</select></span>
            <span class="ctl" title="Hur långt ut åt sidan trädet ska visa släktingar">Sidogrenar <select id="tKin">${KIN_LEVELS.map((t,n)=>`<option value="${n}" ${n===ui.kinDeg?'selected':''}>${t}</option>`).join('')}</select></span>
            <label class="ctl chk" title="Visa makar och sambor, och deras barn"><input type="checkbox" id="tSp" ${ui.showPartners!==false?'checked':''}> Partner</label>
            <span class="ctl" title="Stora kort visar mest. Kompakta kort är smala och stående och får plats med fler personer. Auto väljer stora kort, och kompakta när trädet har fler än 40 personer.">Kort <select id="tSize">${[['auto','Auto'],['big','Stora'],['compact','Kompakta']].map(([v,t])=>`<option value="${v}" ${v===(ui.cardSize||'auto')?'selected':''}>${t}</option>`).join('')}</select></span>
            <span id="tView"></span>
          </div>
        </div>
      </div>
      <div class="tt-scrim" id="tScrim"></div>
      <div class="tree-acts" role="group" aria-label="Flytta i trädet">
        <button class="tact" id="tFit" title="Visa hela trädet" aria-label="Visa hela trädet">${ICON.fit}</button>
        <button class="tact" id="tSel" title="Gå till den markerade personen" aria-label="Gå till den markerade personen">${ICON.sel}</button>
        <button class="tact" id="tLock"></button>
        ${Store.canEdit?`<button class="tact add" id="tAdd" title="Lägg till en person" aria-label="Lägg till en person">${ICON.add}</button>`:''}
      </div></div>`;
    $('#tAnc').onchange=e=>{ui.ancGen=+e.target.value;ui.treeKey=null;renderTree();};
    $('#tDesc').onchange=e=>{ui.descGen=+e.target.value;ui.treeKey=null;renderTree();};
    $('#tKin').onchange=e=>{ui.kinDeg=+e.target.value;ui.treeKey=null;renderTree();};
    $('#tFit').onclick=()=>{ui.treeKey=null; ui.treeFitAll=true; renderTree();};
    $('#tSp').onchange=e=>{ui.showPartners=e.target.checked; if(!Store.demo) try{localStorage.setItem('sa-partners',e.target.checked?'1':'0');}catch(err){} ui.treeKey=null;renderTree();};
    $('#tSize').onchange=e=>{ui.cardSize=e.target.value; try{localStorage.setItem('sa-cards',e.target.value);}catch(err){} ui.treeKey=null;renderTree();};
    // "★ Jag" builds the tree around you, gliding as a click on your card does; a locked tree only moves the camera
    $('#tMe').onclick=()=>{const h=homePerson(); if(!h) return; if(ui.treeLock){treeGoTo(h.id); return;}
      const pos=ui.treePos&&ui.treePos.get(h.id); if(pos){const t=d3.zoomTransform($('#treeSvg')); ui.treeAnchor={x:t.applyX(pos.x),y:t.applyY(pos.y),k:t.k};}
      setFocus(h.id); ui.treeKey=null; select('person',h.id);};
    $('#tSel').onclick=()=>{const id=ui.sel&&ui.sel.type==='person'?ui.sel.id:ui.focus; treeGoTo(id);};
    $('#tfName').onclick=()=>treeGoTo(ui.focus);
    $('#tOpts').onclick=()=>treeOpts(!$('.tt-tree').classList.contains('open'));
    $('#tOptsClose').onclick=()=>treeOpts(false,true);
    $('#tScrim').onclick=()=>treeOpts(false);
    bindOptsSwipe();
    $('#tLock').onclick=()=>{ui.treeLock=!ui.treeLock; toast(ui.treeLock?'Trädet är låst. Klicka på vem du vill och läs – trädet står kvar.':'Trädet är upplåst. Ett klick på en person bygger om trädet kring den personen.',4500); renderTree();};
    {const ad=$('#tAdd'); if(ad) ad.onclick=()=>openPersonModal();}
    const svg=d3.select('#treeSvg');
    treeZoom=d3.zoom().scaleExtent([.04,2.5]).on('zoom',e=>svg.select('g.vp').attr('transform',e.transform));
    svg.call(treeZoom).on('dblclick.zoom',null);
    svg.on('click.fam',e=>{ if(ui.famHL&&!e.target.closest('.hit,g.card,g.ghost')){ui.famHL=null; famShow();} });
    ui.treeKey=null;
  }
  $('#tfName').textContent=fullName(F);
  // the settings can change from elsewhere (a locked tree growing, the kinship path), so the controls follow ui
  {const set=(sel,v)=>{const el=$(sel); if(el&&el.value!==String(v)) el.value=String(v);}; set('#tAnc',ui.ancGen); set('#tDesc',ui.descGen); set('#tKin',ui.kinDeg); const sp=$('#tSp'); if(sp) sp.checked=ui.showPartners!==false;}
  {const lb=$('#tLock'), on=!!ui.treeLock; lb.innerHTML=on?ICON.locked:ICON.lock; lb.classList.toggle('on',on); lb.setAttribute('aria-pressed',on);
   lb.title=on?'Trädet är låst och står kvar när du klickar på en person. Klicka för att låsa upp.':'Lås trädet så att det står kvar när du klickar på andra personer';
   lb.setAttribute('aria-label',on?'Lås upp trädet':'Lås trädet');
   $('#treeWrap').classList.toggle('locked',on);}
  {const h=homePerson(); $('#tMe').style.display=h&&h.id!==F.id?'':'none';}
  {const ts=trees(), cur=treeOf(F.id); const opts=ts.filter(t=>t.size>1||t===cur);
   $('#tTrees').innerHTML=ts.length>1?`<select id="tTreeSel" title="Byt släktträd" aria-label="Släktträd">${opts.map(t=>`<option value="${t.root.id}" ${t===cur?'selected':''}>${esc(t.name)} (${t.size})</option>`).join('')}</select>`:'';
   const sel=$('#tTreeSel'); if(sel) sel.onchange=()=>{setFocus(sel.value); ui.treeKey=null; renderAll(true);};}
  const av0=activeView(); $('#tView').innerHTML=av0?`<span class="vchip">Vy: <b>${esc(av0.name)}</b> · ${HIDDEN.size} dolda <button class="btn sm ghost" onclick="setActiveView(null)">Visa alla</button></span>`:'';
  const svg=d3.select('#treeSvg'), g=svg.select('g.vp');
  const showSp=ui.showPartners!==false;
  // Nothing in the tree changed (only the selection, or the panel): mark the selected card and move the camera, no redraw.
  if(ui.relHL&&!ui.relHL.n) ui.relHL.n=ui.relHLn=(ui.relHLn||0)+1;
  const sig=[F&&F.id,ui.ancGen,ui.descGen,ui.kinDeg,showSp,ui.cardSize,ui.nameMode,ui.relHL?ui.relHL.n:0,DATA_REV,Store.canEdit,themeName(),$('#treeSvg').clientWidth>700].join('|');
  if(!fresh&&ui.treeSig===sig&&ui.treeKey!=null&&!ui.treeAnchor&&ui.treePos&&!g.select('g[data-k]').empty()){
    const sel0=ui.sel&&ui.sel.type==='person'?ui.sel.id:null;
    g.selectAll('g.card').classed('sel',function(){return this.getAttribute('data-k')===sel0;});
    if(ui.treePan){const n=ui.treePos.get(ui.treePan); ui.treePan=null;
      if(n){const el0=svg.node(), t=d3.zoomTransform(el0); svg.transition().duration(400).call(treeZoom.transform,d3.zoomIdentity.translate(el0.clientWidth/2-n.x*t.k,el0.clientHeight/2-n.y*t.k).scale(t.k));}}
    if(ui.treeZoomTo){const id=ui.treeZoomTo; ui.treeZoomTo=null; setTimeout(()=>treeGoTo(id),0);}
    return;
  }
  ui.treeSig=sig;
  setCardSize(CARD_FORMATS[ui.cardSize]?ui.cardSize:'big'); let LY=treeLayout(F,showSp);
  if((ui.cardSize||'auto')==='auto'&&LY.nodes.length>40){setCardSize('compact'); LY=treeLayout(F,showSp);}
  const {nodes,links,aRoot}=LY;
  svg.select('#avclip rect').attr('x',PX).attr('y',PY).attr('width',PW).attr('height',PH);
  svg.classed('compact',FORMAT==='compact');

  // links
  const lp=l=>{
    if(l.type==='cp') return `M${l.x1},${l.y}H${l.x2}`;
    if(l.type==='dot') return `M${l.x-4},${l.y}a4,4 0 1,0 8,0a4,4 0 1,0 -8,0`;
    if(l.type==='arc'){const d=Math.sign(l.x2-l.x1), r=Math.min(4,l.y-l.h), sw=d>0?1:0; // a low bracket with rounded corners
      return `M${l.x1},${l.y}V${l.h+r}a${r},${r} 0 0 ${sw} ${d*r},${-r}H${l.x2-d*r}a${r},${r} 0 0 ${sw} ${d*r},${r}V${l.y}`;}
    if(l.type==='anc') return `M${l.s.x},${l.s.y-CH/2}V${l.my}H${l.t.x}V${l.t.y+CH/2}`;
    const y0=l.s.top!=null?l.s.top:l.s.mid?l.s.y:l.s.y+CH/2; // from the dot (on the couple's line or bracket), or from the card
    if(Math.abs(l.s.x-l.t.x)<0.5) return `M${l.t.x},${y0}V${l.t.y-CH/2}`; // straight down
    return `M${l.s.x},${y0}V${l.my}H${l.t.x}V${l.t.y-CH/2}`;
  };
  // Animation (FLIP): remember where every card is drawn right now, mid-glide included,
  // so the new layout can start each card there and let it slide to its new place.
  const nodeKey=n=>n.data.ghost?'g:'+n.data.ghost+':'+n.data.of:n.data.p.id;
  const ANIM=!fresh&&!(window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches), DUR=650;
  const was=new Map(), keys=new Set(nodes.map(nodeKey));
  g.selectAll('g[data-k]').each(function(){const k=this.getAttribute('data-k'); const m=/translate\(([-\d.e]+),\s*([-\d.e]+)\)/.exec(this.getAttribute('transform')||''); if(k&&m&&!was.has(k)) was.set(k,{x:+m[1]+CW/2,y:+m[2]+CH/2});});
  const exitEls=ANIM?g.selectAll('g[data-k]').interrupt('glide').filter(function(){return !keys.has(this.getAttribute('data-k'));}).nodes():[];
  const t0=d3.zoomTransform(svg.node());
  // Focus moved to someone already on screen (search, side panel): keep them where they are and let the tree rearrange around them.
  if(ANIM&&!ui.treeAnchor&&ui.treeFocusWas&&ui.treeFocusWas!==F.id&&was.has(F.id)){const o=was.get(F.id), sx=t0.applyX(o.x), sy=t0.applyY(o.y), el0=svg.node();
    if(sx>40&&sy>60&&sx<el0.clientWidth-40&&sy<el0.clientHeight-40){ui.treeAnchor={x:sx,y:sy,k:t0.k}; ui.treeKey=null;}}
  ui.treeFocusWas=F.id;
  // Shift between old and new coordinates: the focus person stays put on screen.
  const fNew=nodes.find(n=>n.focus), fOld=fNew&&was.get(nodeKey(fNew));
  const anchored=ANIM&&!!ui.treeAnchor&&!!fOld;
  const dx=fOld&&anchored?fNew.x-fOld.x:0, dy=fOld&&anchored?fNew.y-fOld.y:0;
  const moving=ANIM&&was.size>0&&(anchored||!ui.treeAnchor);
  g.selectAll('*').remove();
  // generation labels
  for(let d=1; d<=ui.ancGen; d++){ if(aRoot.descendants().some(n=>n.depth===d&&n.data.p)){ const xs=aRoot.descendants().filter(n=>n.depth===d).map(n=>n.x); g.append('text').attr('class','gen-label').attr('x',Math.min(...xs)-CW/2).attr('y',-d*(CH+56)-CH/2-8).text(['','Föräldrar','Farföräldrar & morföräldrar','Farfars- och morfarsföräldrar','Generation 4','Generation 5','Generation 6'][d]||('Generation '+d)); } }
  const linkSel=g.selectAll('path.link').data(links).join('path').attr('class',l=>'link'+(l.type==='cp'?' sp'+(l.dash?' far':''):'')+(l.type==='arc'?' sp far arc':'')+(l.type==='dot'?' dot':'')+(l.fam?' fam'+l.fam:'')).attr('d',lp).attr('data-f',l=>l.fk||null);
  const sel=ui.sel&&ui.sel.type==='person'?ui.sel.id:null;
  const HL=ui.relHL&&nodes.some(n=>n.data.p&&n.data.p.id===ui.relHL.a)&&nodes.some(n=>n.data.p&&n.data.p.id===ui.relHL.b)?ui.relHL:null;
  svg.classed('relhl',!!HL);
  if(HL){ // links on the chain: a child on the path hangs from its parents on the path; couple lines between two lit cards
    const lit=nodes.filter(n=>n.data.p&&HL.ids.has(n.data.p.id)), litAt=(x,y)=>lit.some(n=>Math.abs(n.y-y)<2&&(Math.abs(n.x+CW/2-x)<2||Math.abs(n.x-CW/2-x)<2));
    const srcs=[];
    linkSel.classed('hl',l=>{
      if(l.type==='desc'||l.type==='anc'){const c=l.type==='desc'?l.t:l.s, q=l.type==='desc'?l.s:l.t, cid=c.data&&c.data.p&&c.data.p.id;
        if(!cid||!HL.ids.has(cid)||HL.commons.has(cid)&&l.type==='desc') return false;
        if(l.type==='anc'){const pid=q.data&&q.data.p&&q.data.p.id; return !!pid&&HL.ids.has(pid);}
        srcs.push(q); return true;}
      if(l.type==='cp') return litAt(l.x1,l.y)&&litAt(l.x2,l.y);
      return false;});
    linkSel.filter(l=>l.type==='dot').classed('hl',l=>srcs.some(q=>Math.abs(q.x-l.x)<2&&Math.abs(q.y-l.y)<2));
  }
  {let bn=$('#relBanner'); if(HL){ if(!bn){bn=document.createElement('div'); bn.id='relBanner'; $('#treeWrap').appendChild(bn);} bn.dataset.kind='rel';
      bn.innerHTML=`<span>🔗 ${esc(HL.label)}</span>${HL.res?'<button class="btn sm" id="relChain">Som kedja</button>':''}<button class="btn sm" id="relBack">Tillbaka</button><button class="iconbtn" id="relOff" title="Sluta markera" aria-label="Sluta markera">×</button>`;
      $('#relOff').onclick=()=>{ui.relHL=null; renderTree();}; $('#relBack').onclick=()=>{ui.relHL=null; location.hash='slaktskap';};
      {const c=$('#relChain'); if(c) c.onclick=relChainSheet;}
      // On a phone the lit-up path rarely fits: show it as a chain first, with the tree behind it.
      if(HL.res&&!HL.sheetShown&&window.matchMedia('(max-width: 700px)').matches){ HL.sheetShown=true; setTimeout(relChainSheet,250); }}
    else if(bn&&bn.dataset.kind!=='fam') bn.remove(); if(!HL) ui.relHL=null;}
  // the families in view, with a wide invisible line over each family's lines to click on
  FAMS=new Map();
  for(const l of links){ if(!l.fk) continue; let f=FAMS.get(l.fk); if(!f){f={fk:l.fk,ids:l.fk.split('|').filter(Boolean),kids:new Set()}; FAMS.set(l.fk,f);}
    if(l.type==='desc'&&l.t.data&&l.t.data.p) f.kids.add(l.t.data.p.id);}
  if(HL||ui.famHL&&ui.famHL.focus!==F.id) ui.famHL=null;
  {const hits=g.append('g').attr('class','hits');
   for(const l of links){ if(!l.fk) continue; const f=FAMS.get(l.fk);
     const el=l.type==='dot'?hits.append('circle').attr('class','hit').attr('cx',l.x).attr('cy',l.y).attr('r',9):hits.append('path').attr('class','hit').attr('d',lp(l));
     el.append('title').text(f.kids.size?'Barn till '+famNames(f):famNames(f));
     el.on('click',ev=>{ev.stopPropagation(); famToggle(l.fk);});}}
  const cards=g.selectAll('g.node').data(nodes).join('g').attr('data-k',nodeKey).attr('transform',n=>`translate(${n.x-CW/2},${n.y-CH/2})`);
  const NEWS=Share.news();
  cards.each(function(n){
    const el=d3.select(this), d=n.data;
    if(d.ghost){
      el.attr('class','ghost');
      el.append('rect').attr('width',CW).attr('height',CH).attr('rx',9);
      el.append('text').attr('x',CW/2).attr('y',CH/2+4).attr('text-anchor','middle').text((FORMAT==='compact'?'+ ':'+ Lägg till ')+(d.ghost==='father'?'far':'mor'));
      el.on('click',()=>openPersonModal(null,{rel:d.ghost,of:d.of}));
      return;
    }
    const p=d.p;
    el.attr('class','card'+(n.focus?' focus':'')+(sel===p.id?' sel':'')+(HL&&HL.ids.has(p.id)?' hl'+(p.id===HL.a||p.id===HL.b?' hl-end':''):''));
    el.append('rect').attr('class','bg').attr('width',CW).attr('height',CH).attr('rx',9);
    // probable: dotted frame, unverified: dashed frame and a "?" on the corner; attested cards are unchanged
    const cert=certOf(p); if(cert){ el.classed('cert-'+cert,true); el.insert('title',':first-child').text(CERT_SV[cert]); }
    if(FORMAT==='compact') drawUprightCard(el,p,{w:CW,h:CH,px:PX,py:PY,pw:PW,ph:PH,addPhoto:slotAsks()});
    else {    el.append('rect').attr('width',5).attr('height',CH-16).attr('x',0).attr('y',8).attr('rx',2).style('fill',sexColor(p));
    const av=avatarUrl(p), tx=PX+PW+12, maxc=MAXC, LH=16, Y0=28;
    const slot=ph=>{ ph.attr('class','ph-slot'+(slotAsks()?' can':''));
      ph.append('rect').attr('x',PX).attr('y',PY).attr('width',PW).attr('height',PH).attr('rx',6);
      ph.append('text').attr('class','ini').attr('x',PX+PW/2).attr('y',PY+PH/2+2).attr('text-anchor','middle').text(initials(p));
      if(slotAsks()){ph.append('text').attr('class','add').attr('x',PX+PW/2).attr('y',PY+PH-9).attr('text-anchor','middle').text('+ bild');
        ph.append('title').text('Lägg till en bild');
        ph.on('click',ev=>{ev.stopPropagation(); pickImageFor(p.id);});}};
    if(av){const c=cropPct(avatarMedia(p),PW/PH), im=el.append('image').attr('href',av).attr('clip-path','url(#avclip)');
      if(c) im.attr('x',PX+c.l/100*PW).attr('y',PY+c.t/100*PH).attr('width',c.w/100*PW).attr('height',c.h/100*PH).attr('preserveAspectRatio','none');
      else im.attr('x',PX).attr('y',PY).attr('width',PW).attr('height',PH).attr('preserveAspectRatio','xMidYMin slice');
      orSlot(im,slot);}
    else slot(el.append('g'));
    const nm=fullName(p), words=nm.split(' '), lines=['']; for(const w of words){const cur=lines[lines.length-1]; if(cur&&(cur+' '+w).length>maxc){if(lines.length===2){lines[1]+=' '+w; continue;} lines.push(w);} else lines[lines.length-1]=cur?cur+' '+w:w;}
    const L=lines.map(l=>l.length>maxc+1?l.slice(0,maxc)+'…':l);
    const t0=el.append('text').attr('class','nm').attr('x',tx).attr('y',Y0); L.forEach((l,i)=>t0.append('tspan').attr('x',tx).attr('dy',i?LH:0).text(l)); t0.append('title').text(nm);
    const yy=Y0+(L.length-1)*LH;
    el.append('text').attr('class','yr').attr('x',tx).attr('y',yy+20).text(lifespan(p)||'år okänt');
    const pl=placeName(p.birthPlace)||p.occupation||''; el.append('text').attr('class','pl').attr('x',tx).attr('y',yy+37).text(pl.length>maxc+3?pl.slice(0,maxc+2)+'…':pl);
    }
    drawReign(el,p);
    const nc=(p.citations||[]).length; if(!nc){el.append('circle').attr('cx',CW-11).attr('cy',FORMAT==='compact'?14:11).attr('r',3.5).style('fill','var(--warn)').append('title').text('Ingen källa ännu');}
    if(cert){ el.selectAll('text.nm title').each(function(){ this.textContent+=' · '+CERT_SV[cert]; });
      if(cert==='unverified'){ const g=el.append('g').attr('class','certq').attr('transform',`translate(${CW-1},-1)`);
        g.append('circle').attr('r',7.5); g.append('text').attr('y',4).attr('text-anchor','middle').text('?'); g.append('title').text(CERT_SV[cert]); } }
    {const nw=NEWS&&(NEWS.added[p.id]?'Ny':NEWS.changed[p.id]?'Ändrad':''); if(nw){const w=nw==='Ny'?26:46, x=!p.reign?6:FORMAT==='compact'?Math.min(6,PX+8-w):PX+PW/2+16; // beside the crown, not on it
      const g=el.append('g').attr('class','newbadge').attr('transform',`translate(${x},-8)`);
      g.append('rect').attr('width',w).attr('height',15).attr('rx',7.5); g.append('text').attr('x',nw==='Ny'?13:23).attr('y',11).attr('text-anchor','middle').text(nw);
      g.append('title').text(nw==='Ny'?'Ny sedan du var här senast':'Ändrad sedan du var här senast: '+(NEWS.changed[p.id]||[]).join(', '));}}
    {const oq=openCount(p.id); if(oq){const g=el.append('g').attr('class','qbadge').attr('transform',FORMAT==='compact'?'translate(16,18)':`translate(${CW-(nc?13:26)},${CH-15})`);
      g.append('path').attr('d','M-8 -6h16a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3h-9l-4 3v-3h-3a3 3 0 0 1-3-3v-6a3 3 0 0 1 3-3z');
      g.append('text').attr('x',0).attr('y',3).attr('text-anchor','middle').text(oq>9?'9+':oq); g.append('title').text(oq===1?'1 öppen fråga':oq+' öppna frågor');}}
    if(d.more){const t='+'+d.more, w=t.length*6.5+12, mg=el.append('g').attr('class','morebadge').attr('transform',`translate(${(CW-w)/2},${CH-8})`);
      mg.append('rect').attr('width',w).attr('height',15).attr('rx',7.5); mg.append('text').attr('x',w/2).attr('y',11).attr('text-anchor','middle').text(t);
      mg.append('title').text((d.more===1?'1 ättling':d.more+' ättlingar')+' visas inte här. Klicka för att bygga trädet kring '+shortName(p)+'.');
      mg.on('click',ev=>{ev.stopPropagation(); const t0=d3.zoomTransform($('#treeSvg')); ui.treeAnchor={x:t0.applyX(n.x),y:t0.applyY(n.y),k:t0.k}; ui.treeLock=false; setFocus(p.id); ui.treeKey=null; select('person',p.id);});}
    if(Store.canEdit){const eg=el.append('g').attr('class','eye').attr('transform',FORMAT==='compact'?`translate(${CW-26},22)`:`translate(${CW-30},${CH-26})`); eg.append('rect').attr('width',22).attr('height',20).attr('rx',5);
      eg.append('path').attr('d','M4 10s2.5-5 7-5 7 5 7 5-2.5 5-7 5-7-5-7-5zM4 4l14 12').attr('transform','translate(0,0)');
      eg.append('title').text('Dölj i vyn…'); eg.on('click',ev=>{ev.stopPropagation(); hideModal(p);});}
    el.on('click',()=>{ if(n.focus){select('person',p.id);} else if(ui.treeLock){ui.treePan=p.id; select('person',p.id);} else { const t=d3.zoomTransform($('#treeSvg')); ui.treeAnchor={x:t.applyX(n.x),y:t.applyY(n.y),k:t.k}; setFocus(p.id); ui.treeKey=null; select('person',p.id);} });
  });
  if(moving){
    const ease=d3.easeCubicInOut, labels=g.selectAll('text.gen-label'); let changed=exitEls.length>0;
    cards.each(function(n){const o=was.get(nodeKey(n)), el=d3.select(this);
      if(o){const sx=o.x+dx, sy=o.y+dy; if(Math.abs(sx-n.x)+Math.abs(sy-n.y)<1) return; changed=true;
        el.attr('transform',`translate(${sx-CW/2},${sy-CH/2})`).transition('glide').duration(DUR).ease(ease).attr('transform',`translate(${n.x-CW/2},${n.y-CH/2})`);}
      else {changed=true; el.style('opacity',0).transition('glide').delay(DUR*.55).duration(DUR*.6).style('opacity',1).on('end interrupt',function(){this.style.opacity='';});}});
    if(changed){
    // Lines glide with the cards: every point of a line is moved back by how much the
    // nearest card moved, then slides to its place. Lines touching a new card fade in instead.
    const moved=nodes.map(n=>{const o=was.get(nodeKey(n)); return o?{x:n.x,y:n.y,dx:n.x-(o.x+dx),dy:n.y-(o.y+dy)}:{x:n.x,y:n.y,none:true};});
    const near=(x,y)=>{let b=moved[0],bd=Infinity; for(const m of moved){const e=(m.x-x)**2+(m.y-y)**2; if(e<bd){bd=e;b=m;}} return b;};
    const pt=q=>({x:q.x,y:q.y,mid:q.mid,top:q.top});
    const oldLink=l=>{
      if(l.type==='cp'){const a=near(l.x1,l.y),b=near(l.x2,l.y); return a.none||b.none?null:{...l,x1:l.x1-a.dx,x2:l.x2-b.dx,y:l.y-a.dy};}
      if(l.type==='arc'){const a=near(l.x1,l.y+CH/2),b=near(l.x2,l.y+CH/2); return a.none||b.none?null:{...l,x1:l.x1-a.dx,x2:l.x2-b.dx,y:l.y-a.dy,h:l.h-a.dy};}
      if(l.type==='dot'){const a=near(l.x,l.y); return a.none?null:{...l,x:l.x-a.dx,y:l.y-a.dy};}
      const a=near(l.s.x,l.s.y),b=near(l.t.x,l.t.y); if(a.none||b.none) return null;
      return {...l,s:{...pt(l.s),x:l.s.x-a.dx,y:l.s.y-a.dy,top:l.s.top!=null?l.s.top-a.dy:null},t:{x:l.t.x-b.dx,y:l.t.y-b.dy},my:l.my-(a.dy+b.dy)/2};};
    const lerp=(o,l,k)=>{const f=(u,v)=>u+(v-u)*k;
      if(l.type==='cp') return {...l,x1:f(o.x1,l.x1),x2:f(o.x2,l.x2),y:f(o.y,l.y)};
      if(l.type==='arc') return {...l,x1:f(o.x1,l.x1),x2:f(o.x2,l.x2),y:f(o.y,l.y),h:f(o.h,l.h)};
      if(l.type==='dot') return {...l,x:f(o.x,l.x),y:f(o.y,l.y)};
      return {...l,s:{...pt(l.s),x:f(o.s.x,l.s.x),y:f(o.s.y,l.s.y),top:l.s.top!=null?f(o.s.top,l.s.top):null},t:{x:f(o.t.x,l.t.x),y:f(o.t.y,l.t.y)},my:f(o.my,l.my)};};
    linkSel.each(function(l){ const o=oldLink(l), el=d3.select(this);
      if(!o){ el.style('opacity',0).transition('glide').delay(DUR*.7).duration(DUR*.5).style('opacity',null); return; }
      el.attr('d',lp(o)).transition('glide').duration(DUR).ease(ease).attrTween('d',()=>k=>lp(lerp(o,l,k))); });
    labels.style('opacity',0).transition('glide').delay(DUR*.7).duration(DUR*.5).style('opacity',null);
    // cards that leave the view fade out where they were
    const ex=g.insert('g',':first-child').attr('class','exiting').attr('pointer-events','none');
    for(const el of exitEls){const m=/translate\(([-\d.e]+),\s*([-\d.e]+)\)/.exec(el.getAttribute('transform')||''); if(!m) continue;
      el.setAttribute('transform',`translate(${+m[1]+dx},${+m[2]+dy})`); ex.node().appendChild(el);}
    ex.transition('glide').duration(DUR*.45).style('opacity',0).remove();
    }
  }
  // locked tree: only the camera moves, to the person that was clicked
  ui.treeShown=new Set(nodes.filter(n=>n.data&&n.data.p).map(n=>n.data.p.id));
  ui.treePos=new Map(nodes.filter(n=>n.data&&n.data.p).map(n=>[n.data.p.id,{x:n.x,y:n.y}]));
  if(ui.treePan){const n=nodes.find(x=>x.data&&x.data.p&&x.data.p.id===ui.treePan); ui.treePan=null;
    if(n){const el0=$('#treeSvg'), t=d3.zoomTransform(el0), W=el0.clientWidth, H=el0.clientHeight;
      svg.transition().duration(400).call(treeZoom.transform,d3.zoomIdentity.translate(W/2-n.x*t.k,H/2-n.y*t.k).scale(t.k));}}
  // fit
  const key=[F.id,ui.ancGen,ui.descGen,ui.kinDeg,showSp,FORMAT].join('|');
  if(ui.treeKey!==key&&ui.treeAnchor){
    ui.treeKey=key; const a=ui.treeAnchor; ui.treeAnchor=null;
    const at=d3.zoomIdentity.translate(a.x-(fNew?fNew.x*a.k:0),a.y-(fNew?fNew.y*a.k:0)).scale(a.k);
    if(anchored){ svg.interrupt().call(treeZoom.transform,at);
      // after the glide: if the person ended up near an edge, ease them towards the middle
      const el0=svg.node(), W=el0.clientWidth, H=el0.clientHeight, fx=at.applyX(fNew.x), fy=at.applyY(fNew.y);
      if(fx<W*.28||fx>W*.72||fy<H*.25||fy>H*.75){const tx=Math.max(W*.3,Math.min(W*.7,fx)), ty=Math.max(H*.3,Math.min(H*.7,fy));
        svg.transition().delay(DUR*.85).duration(550).ease(d3.easeCubicInOut).call(treeZoom.transform,d3.zoomIdentity.translate(at.x+(tx-fx),at.y+(ty-fy)).scale(at.k));}}
    else svg.transition().duration(350).call(treeZoom.transform,at);
  }
  if(ui.treeKey!==key){
    ui.treeKey=key;
    // the buttons in the lower right corner take a strip on the right, so a fitted tree keeps clear of them
    const acts=document.querySelector('.tree-acts'), RM=acts?acts.offsetWidth+14:0;
    const W=$('#treeSvg').clientWidth-RM,H=$('#treeSvg').clientHeight;
    const fitN=HL?nodes.filter(n=>n.data.p&&HL.ids.has(n.data.p.id)):nodes;
    const xs=fitN.map(n=>n.x),ys=fitN.map(n=>n.y);
    const x0=Math.min(...xs)-CW/2-30,x1=Math.max(...xs)+CW/2+30,y0=Math.min(...ys)-CH/2-40,y1=Math.max(...ys)+CH/2+30;
    let k=Math.min(1.05,Math.min(W/(x1-x0),(H-60)/(y1-y0)));
    let cx=(x0+x1)/2, cy=(y0+y1)/2;
    // "Visa hela" means all of it, however small the cards get; a first view stays readable
    const all=ui.treeFitAll; ui.treeFitAll=false;
    if(all) k=Math.max(k,.04);
    else if(HL) k=Math.max(k,W<700?.16:.3);
    else if(k<(ui.simple?.85:.6)){k=ui.simple?.85:.6; cx=Math.max(x0+W/(2*k),Math.min(x1-W/(2*k),CW)); cy=Math.max(y0+(H-60)/(2*k),Math.min(y1-(H-60)/(2*k),0));}
    // opened from a link to a person: same zoom as always, with that person in the middle
    const mid=ui.treeCenter&&ui.treePos.get(ui.treeCenter);
    if(mid){cx=mid.x; cy=mid.y;}
    // a first view has the focus person's whole card in sight, clear of the toolbar and the buttons: only the middle moves
    else if(!all&&!HL&&fNew){
      const GAP=16, tools=document.querySelector('#treeWrap .tree-tools'), top=(tools?tools.getBoundingClientRect().bottom-svg.node().getBoundingClientRect().top:0)+GAP;
      cx=Math.min(fNew.x-CW/2+(W/2-GAP)/k,Math.max(fNew.x+CW/2-(W/2-GAP)/k,cx));
      cy=Math.min(fNew.y-CH/2+((H+50)/2-top)/k,Math.max(fNew.y+CH/2-((H-50)/2-GAP)/k,cy));
    }
    const t=d3.zoomIdentity.translate(W/2-k*cx,(H+50)/2-k*cy).scale(k);
    svg.transition().duration(fresh?0:450).call(treeZoom.transform,t);
  }
  ui.treeCenter=null;
  if(!HL) famShow();
  if(ui.treeZoomTo){const id=ui.treeZoomTo; ui.treeZoomTo=null; setTimeout(()=>treeGoTo(id),fresh?0:470);}
  // "Skriv ut / spara trädet" under Läs in & spara: the tree just drawn, with its settings, is the one printed
  if(ui.printTree){ui.printTree=false; printChart($('#treeSvg'),'Släktträd för '+fullName(F),'slaktsagan-tree',{book:true});}
}

export { growLockedTree, reachInLockedTree, KIN_LEVELS, CW, CH, PX, PY, PW, PH, MAXC, CG, SEP, CARD_FORMATS, cardFormat, cardDims, drawUprightCard, setCardSize, treeLayout, treeZoom, treeGoTo, renderTree };
