/* Släktsagan · modal.js — Modals and the add/edit person dialog. */
import { CERT_HINT, CERT_SV, NAME_TYPES, P, certOf, ensurePlace, fullName, partners, personLabel, placeName } from './domain.js?v=80';
import { personByLabel, personOptions, placeOptions } from './panel.js?v=80';
import { renderAll, setFocus } from './router.js?v=80';
import { S, ui } from './state.js?v=80';
import { Store } from './store.js?v=80';
import { clone, esc, toast, uid } from './util.js?v=80';

/* ============ Modal ============ */
/** onClose runs when the dialog has closed, in whatever way. */
function modal(html,onMount,onClose){
  const ov=document.createElement('div'); ov.className='ov'; ov.innerHTML=`<div class="modal">${html}</div>`;
  // heading with a close button on top, the content in between (it scrolls on a phone), the buttons below
  const m=ov.firstElementChild, h3=m.querySelector(':scope>h3:first-child'), foot=m.querySelector(':scope>.foot:last-child');
  const head=document.createElement('div'), body=document.createElement('div'); head.className='m-head'; body.className='m-body';
  while(m.firstChild) body.appendChild(m.firstChild);
  if(h3) head.appendChild(h3);
  head.insertAdjacentHTML('beforeend','<button type="button" class="iconbtn m-x" title="Stäng" aria-label="Stäng"><svg width="18" height="18" viewBox="0 0 16 16" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg></button>');
  m.append(head,body); if(foot) m.appendChild(foot);
  document.body.appendChild(ov);
  // the keyboard and the browser's address bar take height from the visible area: keep the dialog inside it
  const vv=window.visualViewport, fit=()=>{ if(vv&&matchMedia('(max-width:700px),(max-height:500px)').matches){ov.style.top=vv.offsetTop+'px'; ov.style.height=vv.height+'px';} };
  if(vv){ vv.addEventListener('resize',fit); vv.addEventListener('scroll',fit); fit(); }
  const close=()=>{ov.remove();document.removeEventListener('keydown',kd); if(vv){vv.removeEventListener('resize',fit); vv.removeEventListener('scroll',fit);} if(onClose) onClose();};
  const kd=e=>{if(e.key==='Escape') close();};
  document.addEventListener('keydown',kd);
  head.querySelector('.m-x').onclick=()=>{ const x=ov.querySelector('.foot [data-x]'); if(x) x.click(); else close(); };
  ov.addEventListener('mousedown',e=>{if(e.target===ov) close();});
  onMount&&onMount(ov,close); return close;
}
/** Ask first. Resolves to whether the answer was yes. */
function confirmBox(title,text,okLabel,onOk){
  let yes=false; return new Promise(res=>{ modal(`<h3>${esc(title)}</h3><p style="color:var(--ink2);line-height:1.5">${esc(text)}</p><div class="foot"><button class="btn" data-x>Avbryt</button><button class="btn primary" style="background:var(--err);border-color:var(--err)" data-ok>${esc(okLabel)}</button></div>`,(ov,close)=>{ov.querySelector('[data-x]').onclick=close; ov.querySelector('[data-ok]').onclick=()=>{yes=true; close(); if(onOk) onOk();};},()=>res(yes)); });
}
function openPersonModal(p,ctx){
  const isNew=!p; ctx=ctx||{};
  const base=ctx.of?P(ctx.of):null;
  p=p?clone(p):{kind:'person',id:uid('p'),given:'',surname:'',sex:ctx.rel==='father'?'M':ctx.rel==='mother'?'K':'',citations:[],events:[],media:[],spouseIds:[]};
  // prefill for relations
  if(isNew&&base){
    if(ctx.rel==='child'){ if(base.sex==='K') p.motherId=base.id; else p.fatherId=base.id; const ps=partners(base); if(ps.length===1){const o=ps[0]; if(o.sex==='K'&&!p.motherId) p.motherId=o.id; else if(!p.fatherId) p.fatherId=o.id; else p.motherId=o.id;} p.surname=base.sex!=='K'?patronym(base):''; }
    if(ctx.rel==='partner'){p.sex=base.sex==='M'?'K':base.sex==='K'?'M':'';}
    if(ctx.rel==='sibling'){p.fatherId=base.fatherId||''; p.motherId=base.motherId||''; p.surname=base.surname||'';}
  }
  const cert0=certOf(p);
  const relTitle={father:'far till',mother:'mor till',child:'barn till',partner:'partner till',sibling:'syskon till'}[ctx.rel];
  const pl=id=>esc(id&&P(id)?personLabel(P(id)):'');
  modal(`<h3>${isNew?(base?'Lägg till '+relTitle+' '+esc(fullName(base)):'Ny person'):'Redigera '+esc(fullName(p))}</h3>
    ${isNew&&base?`<label class="f"><span>Välj en befintlig person istället (valfritt)</span><input class="t" id="mExisting" list="dlPersons" placeholder="Skriv för att söka…">${personOptions(base.id)}<div class="hint">Lämna tomt för att skapa en ny person.</div></label><hr style="border:none;border-top:1px solid var(--paper2);margin:14px 0">`:''}
    <div class="row2"><label class="f"><span>Förnamn</span><input class="t" id="mG" value="${esc(p.given)}" placeholder="t.ex. Anna Maria"></label>
    <label class="f"><span>Efternamn</span><input class="t" id="mS" value="${esc(p.surname)}" placeholder="t.ex. Larsdotter"></label></div>
    <div class="f fnames"><span class="lab">Tidigare namn <span class="muted">– t.ex. född Sjöberg, eller Lisbeth innan hon blev Elisabeth</span></span><div id="mFN"></div><button type="button" class="btn sm" id="mFNadd">+ Tidigare namn</button></div>
    <div class="f callpick"><span class="lab">Tilltalsnamn <span class="muted">– klicka på namnet personen kallades</span></span><div id="mCallChips"></div><input type="hidden" id="mCall" value="${esc(p.callName||'')}"></div>
    <div class="row2"><label class="f"><span>Kön</span><select class="t" id="mSex"><option value="">Okänt</option><option value="M" ${p.sex==='M'?'selected':''}>Man</option><option value="K" ${p.sex==='K'?'selected':''}>Kvinna</option></select></label>
    <label class="f"><span>Yrke / titel</span><input class="t" id="mO" value="${esc(p.occupation||'')}" placeholder="t.ex. Bonde, Piga, Soldat"></label></div>
    <div class="row2"><label class="f"><span>Född (datum)</span><input class="t" id="mBD" value="${esc(p.birthDate||'')}" placeholder="1823-04-12, 1823 eller ca 1820"></label>
    <label class="f"><span>Födelseort</span><input class="t" id="mBP" list="dlPlaces" value="${esc(placeName(p.birthPlace))}" placeholder="Församling eller ort"></label></div>
    <div class="row2"><label class="f"><span>Död (datum)</span><input class="t" id="mDD" value="${esc(p.deathDate||'')}"></label>
    <label class="f"><span>Dödsort</span><input class="t" id="mDP" list="dlPlaces" value="${esc(placeName(p.deathPlace))}"></label></div>
    <label class="chk small" style="margin:-4px 0 8px"><input type="checkbox" id="mDec" ${p.deceased?'checked':''}> Avliden, datum okänt <span class="muted">– annars kan personen räknas som levande och döljas för den som har läslänken</span></label>
    ${certField(p)}
    ${placeOptions()}
    ${ctx.rel==='father'||ctx.rel==='mother'?'':`<div class="row2"><label class="f"><span>Far</span><input class="t" id="mF" list="dlPersons2" value="${pl(p.fatherId)}" placeholder="${p.fatherId&&!P(p.fatherId)?'Dold i den här vyn – lämna tomt':'Sök befintlig person'}"></label>
    <label class="f"><span>Mor</span><input class="t" id="mM" list="dlPersons2" value="${pl(p.motherId)}" placeholder="${p.motherId&&!P(p.motherId)?'Dold i den här vyn – lämna tomt':'Sök befintlig person'}"></label></div>
    <datalist id="dlPersons2">${Object.values(S.persons).filter(x=>x.id!==p.id).map(x=>`<option value="${esc(personLabel(x))}">`).join('')}</datalist>`}
    <div class="foot"><button class="btn" data-x>Avbryt</button><button class="btn primary" data-ok>${isNew?'Lägg till':'Spara'}</button></div>`,
  (ov,close)=>{
    const q=s=>ov.querySelector(s);
    q('#mG').focus();
    const chips=()=>{const ws=q('#mG').value.trim().split(/\s+/).map(w=>w.replace(/[()*]/g,'')).filter(Boolean), cur=q('#mCall').value;
      q('#mCallChips').innerHTML=ws.length>1||cur?ws.map(w=>`<button type="button" class="cchip${w===cur?' on':''}" data-w="${esc(w)}">${esc(w)}</button>`).join('')+(cur&&!ws.includes(cur)?`<button type="button" class="cchip on" data-w="${esc(cur)}">${esc(cur)}</button>`:''):'<span class="muted small">Skriv flera förnamn så kan du välja ett.</span>';
      q('#mCallChips').querySelectorAll('.cchip').forEach(b=>b.onclick=()=>{q('#mCall').value=q('#mCall').value===b.dataset.w?'':b.dataset.w; chips();});};
    q('#mG').addEventListener('input',chips); chips();
    // Former names: one row each, given and/or surname and what kind of name it was.
    const fnRow=(n={})=>`<div class="fn-row"><input class="t" data-fn="given" placeholder="Förnamn" value="${esc(n.given||'')}"><input class="t" data-fn="surname" placeholder="Efternamn" value="${esc(n.surname||'')}">
      <select class="t" data-fn="type">${Object.entries(NAME_TYPES).map(([k,l])=>`<option value="${k}" ${(n.type||'birth')===k?'selected':''}>${l}</option>`).join('')}</select><button type="button" class="iconbtn" data-fndel title="Ta bort" aria-label="Ta bort">×</button></div>`;
    const fnBind=()=>q('#mFN').querySelectorAll('[data-fndel]').forEach(b=>b.onclick=()=>{b.closest('.fn-row').remove();});
    q('#mFN').innerHTML=(p.formerNames||[]).map(fnRow).join(''); fnBind();
    q('#mFNadd').onclick=()=>{ q('#mFN').insertAdjacentHTML('beforeend',fnRow({type:q('#mSex').value==='K'&&!(p.formerNames||[]).length?'birth':'other'})); fnBind(); q('#mFN').lastElementChild.querySelector(q('#mSex').value==='K'?'[data-fn=surname]':'[data-fn=given]').focus(); };
    q('[data-x]').onclick=close;
    q('[data-ok]').onclick=async()=>{
      let target=null;
      if(q('#mExisting')&&q('#mExisting').value.trim()){target=personByLabel(q('#mExisting').value); if(!target){toast('Hittade ingen sådan person – välj i listan.');return;} target=clone(target);}
      if(!target){
        const g=q('#mG').value.trim(),s=q('#mS').value.trim(); if(!g&&!s){q('#mG').focus();toast('Skriv minst ett namn.');return;}
        // Start from the person as saved now: notes, photos or events may have changed since this form opened.
        if(!isNew&&P(p.id)) p=clone(P(p.id));
        const fns=[...q('#mFN').querySelectorAll('.fn-row')].map(rw=>({given:rw.querySelector('[data-fn=given]').value.trim(),surname:rw.querySelector('[data-fn=surname]').value.trim(),type:rw.querySelector('[data-fn=type]').value})).filter(n=>n.given||n.surname);
        if(fns.length) p.formerNames=fns; else delete p.formerNames;
        Object.assign(p,{given:g,callName:q('#mCall').value,surname:s,sex:q('#mSex').value,occupation:q('#mO').value.trim(),birthDate:q('#mBD').value.trim(),deathDate:q('#mDD').value.trim()}); if(q('#mDec').checked&&!p.deathDate) p.deceased=true; else delete p.deceased;
        const bp=ensurePlace(q('#mBP').value),dp=ensurePlace(q('#mDP').value);
        if(bp.created) Store.put(bp.created,{silent:true}); if(dp.created&&dp.created!==bp.created) Store.put(dp.created,{silent:true});
        p.birthPlace=bp.id; p.deathPlace=dp.id;
        if(q('#mF')){const fv=q('#mF').value.trim(),mv=q('#mM').value.trim(); const f=personByLabel(fv),m=personByLabel(mv);
          if(fv&&!f){toast('Hittade inte fadern i listan.');return;} if(mv&&!m){toast('Hittade inte modern i listan.');return;}
          p.fatherId=f?f.id:(!fv&&p.fatherId&&!P(p.fatherId)?p.fatherId:''); p.motherId=m?m.id:(!mv&&p.motherId&&!P(p.motherId)?p.motherId:'');}
        setCert(p,ov,cert0);
        if(isNew) p.createdAt=new Date().toISOString();
        target=p;
      }
      close();
      // relation wiring
      if(base&&ctx.rel){
        const b=clone(P(base.id));
        if(ctx.rel==='father'){b.fatherId=target.id; if(!target.sex) target.sex='M';}
        if(ctx.rel==='mother'){b.motherId=target.id; if(!target.sex) target.sex='K';}
        if(ctx.rel==='partner'){b.spouseIds=[...new Set([...(b.spouseIds||[]),target.id])]; target.spouseIds=[...new Set([...(target.spouseIds||[]),b.id])];
          // link parents of the other parent with existing children of base where missing
        }
        if(ctx.rel==='child'&&target!==p){ if(b.sex==='K') target.motherId=b.id; else target.fatherId=b.id; }
        if(ctx.rel==='sibling'&&target!==p){ if(!target.fatherId) target.fatherId=b.fatherId||''; if(!target.motherId) target.motherId=b.motherId||''; }
        // if adding a parent and the other parent exists, make them partners
        if((ctx.rel==='father'||ctx.rel==='mother')){const other=P(ctx.rel==='father'?b.motherId:b.fatherId); if(other){target.spouseIds=[...new Set([...(target.spouseIds||[]),other.id])]; const o=clone(other); o.spouseIds=[...new Set([...(o.spouseIds||[]),target.id])]; Store.put(o,{silent:true});}}
        await Store.put(target,{silent:true}); Store.put(b,{silent:true});
      } else { Store.put(target,{silent:true}); }
      if(!ui.focus) setFocus(target.id);
      if(ui.view==='trad') ui.treeKey=null;
      ui.sel={type:'person',id:(ctx.rel==='father'||ctx.rel==='mother')&&base?base.id:target.id};
      if(isNew&&!base) {setFocus(target.id); ui.sel={type:'person',id:target.id};}
      renderAll();
    };
    ov.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.tagName==='INPUT') q('[data-ok]').click();});
  });
}
/* "Hur säker är personen?" as three choices with one line of explanation. Shown with what the
   person reads as; an unknown value shows as Belagd and stays until another choice is made. */
function certField(p){const c=certOf(p);
  return `<div class="f certpick" role="radiogroup" aria-labelledby="mCertLab"><span class="lab" id="mCertLab">Hur säker är personen?</span>
    <div class="seg cert-seg">${['','probable','unverified'].map(k=>`<label><input type="radio" name="mCert" value="${k}" ${k===c?'checked':''}><span>${CERT_SV[k]}</span></label>`).join('')}</div>
    <div class="hint">${esc(CERT_HINT)}</div></div>`;}
/** Write the choice onto p, but only if it differs from what the dialog opened with. */
function setCert(p,ov,was){const r=ov.querySelector('input[name=mCert]:checked'); const v=r?r.value:was; if(v===was) return; if(v) p.certainty=v; else delete p.certainty;}
/** The choice on its own, from the label by the name in the panel or on the person card. */
function certaintyModal(id){
  const p0=P(id); if(!p0||!Store.canEdit) return; const was=certOf(p0);
  modal(`<h3>${esc(fullName(p0))}</h3>${certField(p0)}<div class="foot"><button class="btn" data-x>Avbryt</button><button class="btn primary" data-ok>Spara</button></div>`,(ov,close)=>{
    ov.querySelector('[data-x]').onclick=close;
    const first=ov.querySelector('input[name=mCert]:checked')||ov.querySelector('input[name=mCert]'); if(first) first.focus();
    ov.querySelector('[data-ok]').onclick=()=>{ const cur=P(id); if(!cur){close(); return;} const q=clone(cur); setCert(q,ov,was); close();
      if(certOf(q)!==certOf(cur)||q.certainty!==cur.certainty){ Store.put(q); toast(fullName(q)+': '+CERT_SV[certOf(q)]); } };
    ov.addEventListener('keydown',e=>{if(e.key==='Enter') ov.querySelector('[data-ok]').click();});
  });
}
function patronym(f){
  // Suggest a family surname: keep father's surname unless it's a patronymic
  const s=f.surname||''; if(/(son|dotter)$/i.test(s)) return ''; return s;
}

export { modal, confirmBox, openPersonModal, certaintyModal, patronym };
