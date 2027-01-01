/* Släktsagan · leads.js — "Leta": one question at a time about the person in the panel, and the places where the answer
   may be. A source opens in a new tab when somebody clicks it. For all but the death the app also searches Riksarkivet's
   registers of births and marriages itself (registers.js), and what it finds stands first.

   The texts and the sources are in leads-data.js, and which sources come first is decided in core.js (leadsFor). The list is
   made of rows with a kind, and ROW draws each kind, so a new kind of row needs a line there and a place in rowsOf. */
import { partners, personLabel } from './domain.js?v=84';
import { LEAD_SOURCES, LEAD_TEXT as T, REGISTER_TEXT as R } from './leads-data.js?v=84';
import { modal, patronym } from './modal.js?v=84';
import { myName } from './panel.js?v=84';
import { NEAR_KB, makeClient, makeSearch } from './registers.js?v=84';
import { logsFor } from './research.js?v=84';
import { Share, callName } from './share.js?v=84';
import { ALL, DATA_REV, ui } from './state.js?v=84';
import { Hist, Store } from './store.js?v=84';
import { NOW_Y, esc, fmtDate, genitive, localDay, toast, uid } from './util.js?v=84';

/** The open list: whose, which question, if all sources show, and which have been opened. It outlives a redraw of the panel. */
let open = null;

const nameOf = (p) => ((p.callName || p.given || p.surname || '').trim() ? callName(p) : '');
function questionText(p, q) {
  const n = nameOf(p) || T.noName; const ns = genitive(n);
  // One parent known: ask for the other.
  const father = ALL.persons[p.fatherId], mother = ALL.persons[p.motherId];
  if (q === 'parents' && !father !== !mother) return father ? T.mother(ns) : T.father(ns);
  return T.questions[q](n, ns);
}
const leads = (p, q) => KinCore.leadsFor(p, q, LEAD_SOURCES, { persons: ALL.persons, places: ALL.places, nowYear: NOW_Y, logs: logsFor(p.id) });

const yearsText = (s) => s.years || (s.to ? `${s.from}–${s.to}` : T.since(s.from));
const dayText = (d) => (fmtDate(d) || '').replace(` ${localDay().slice(0, 4)}`, '');

function sourceRow({ source: s, href, searched }) {
  const asks = Store.canEdit && open.opened.has(`${open.q}|${s.id}`);
  return `<li class="ld" data-ld="${esc(s.id)}">
    <div class="ld-b"><b>${esc(s.name)}</b> <span class="ld-k">${esc(s.keeper)}</span>
      <div class="ld-w">${esc(s.what)}</div>
      <div class="ld-m"><span>${esc(yearsText(s))}</span><span class="ld-c${s.paid ? ' paid' : ''}">${s.paid ? T.paid : T.free}</span>${s.fill && href !== s.url ? `<span>${T.filled}</span>` : ''}</div>
      ${searched ? `<div class="ld-s">${esc(T.searched(dayText(searched.date), searched.result !== 'notfound'))}</div>` : ''}</div>
    <a class="btn sm" data-ldopen href="${esc(href)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(`${T.open} ${s.name}, ${T.newTab}`)}">${T.open} <span aria-hidden="true">↗</span></a>
    <div class="ld-ask" role="group" aria-label="${esc(`${s.name}: ${T.ask}`)}" ${asks ? '' : 'hidden'}><button class="btn sm" data-ldgot="found">${T.found}</button><button class="btn sm" data-ldgot="notfound">${T.notFound}</button></div>
  </li>`;
}

/* ------------------------------------------------------------------ the registers */

const client = makeClient(), register = { birth: makeSearch(client), child: makeSearch(client, Date.now, 'child'), marriage: makeSearch(client, Date.now, 'marriage') };
/** What to search the register for when this is the question: the person's own birth, their children's or their weddings. '' for nothing. */
const roleOf = (q) => (q === 'parents' || q === 'birth' ? 'birth' : q === 'children' ? 'child' : q === 'marriage' ? 'marriage' : '');
/** The texts for a search. */
const wordsFor = (role) => (role === 'marriage' ? { ...R, ...R.marriage } : R);
const AUTO = 'sa-register';
/** Does the app search by itself when a person is opened? On until somebody turns it off in the settings, in this browser. */
const autoSearch = () => { try { return localStorage.getItem(AUTO) !== '0'; } catch (e) { return true; } };
function setAutoSearch(on) { try { localStorage.setItem(AUTO, on ? '1' : '0'); } catch (e) {} if (ui.sel && ui.sel.type === 'person') refresh(ui.sel.id); }
/** Never in the example, and not for somebody who can only read: nothing that is found could be added. */
const maySearch = () => Store.canEdit && !Store.demo && !Share.readOnly();

const treeNow = () => ({ persons: ALL.persons, places: ALL.places, nowYear: NOW_Y });
/** Records that somebody has said are not this person. They are kept in the log, so taking the entry away brings the record back. */
const notThis = (pid) => { const ids = new Set(logsFor(pid).filter((l) => l.record && l.result === 'notfound').map((l) => l.record)); return (id) => ids.has(id); };
const about = (pid) => ({ p: (maySearch() && ALL.persons[pid]) || {}, ctx: treeNow(), hidden: notThis(pid) });

let tick = 0, seen = null, timer = 0;
/** How the search in the register stands, or null when the question is one that it does not answer. */
function registerSearch(p, q) {
  const role = roleOf(q); if (!maySearch() || !role) return null;
  const at = `${p.id} ${role} ${DATA_REV} ${tick}`;
  if (!seen || seen.at !== at) { const a = about(p.id); seen = { at, v: { ...register[role].look(a.p, a.ctx, a.hidden), role } }; }
  return seen.v.status === 'living' ? null : seen.v;
}
/** Has the record been added already: to the person, to the child that it is about, or to either of the two who married? */
const isAdded = (p, h, role) => (role === 'child' ? [h.inTree] : role === 'marriage' ? [p, ...partners(p)] : [p]).some((x) => x && (x.citations || []).some((c) => c.record === h.id));
/** The line under the question while the list is closed: what was found that fits well and is not in the tree. */
function hintText(p, v) {
  const n = v ? v.hits.filter((h) => h.level === 'strong' && !h.inTree && !isAdded(p, h, v.role)).length : 0, ns = genitive(nameOf(p) || T.noName);
  return !n ? '' : v.role === 'child' ? R.hintChildren(n, ns) : wordsFor(v.role).hint(ns);
}

async function searchRegister(pid, role, opts) {
  const going = register[role].run(() => about(pid), opts); refresh(pid);
  await going; refresh(pid);
}
/** Draw the section again if this person is still the one shown, with the focus where it was. */
function refresh(pid) {
  tick++;
  const pn = document.querySelector('#panel'), sec = pn && pn.querySelector('.leads'), p = ALL.persons[pid]; if (!sec || !p || sec.dataset.pid !== pid) return;
  const el = sec.contains(document.activeElement) ? /** @type {HTMLElement} */ (document.activeElement) : null, row = el && el.closest('[data-rg], [data-ld]');
  const act = el && ['data-rgact', 'data-ldgot', 'data-ldopen'].find((a) => el.hasAttribute(a));
  const same = !el ? '' : el.id ? '#' + el.id : row && act ? `[${row.dataset.rg ? 'data-rg' : 'data-ld'}="${CSS.escape(row.dataset.rg || row.dataset.ld)}"] [${act}="${el.getAttribute(act)}"]` : '';
  sec.outerHTML = leadSection(p); bindLeads(pn, p);
  const next = same && (pn.querySelector('.leads ' + same) || pn.querySelector('.leads #ldGo')); if (next) next.focus({ preventScroll: true });
}

const person = (x) => [x.given, x.surname].filter(Boolean).join(' ');
/** Who a record is about, and what it says of the others on it. */
function aboutHit(h) {
  if (h.kind === 'marriage') {
    const { groom, bride } = h.people, said = [['groom', R.groom], ['bride', R.bride]].map(([side, label]) => [label, [h.ages[side] && R.age(h.ages[side]), h.people[side].job.toLowerCase(), h.people[side].home && R.home(h.people[side].home)].filter(Boolean).join(', ')]);
    return { title: R.couple(person(groom) || R.unnamed, person(bride) || R.unnamed), more: said.filter(([, t]) => t).map(([label, t]) => `${label}: ${t}`) };
  }
  return { title: h.child || R.noName, more: [['father', R.father], ['mother', R.mother]].filter(([side]) => person(h.parents[side])).map(([side, label]) => `${label}: ${person(h.parents[side])}`) };
}
function hitRow({ p, hit: h, role }) {
  const date = fmtDate(h.date.replace(/-(\?\?|00).*$/, '')) || h.date, { title, more } = aboutHit(h), what = h.kind === 'marriage' || h.dateOf === 'd' ? R.dateOf[h.dateOf] : '';
  return `<li class="rg rg-${h.level}" data-rg="${esc(h.id)}">
    <div class="rg-h"><b>${esc(title)}</b><span class="rg-l">${h.level === 'strong' ? R.strong : R.maybe}</span></div>
    <div>${esc([(what ? `${what} ` : '') + date, h.parish].filter(Boolean).join(' · '))}</div>
    ${more.length ? `<div>${esc(more.join(' · '))}</div>` : ''}
    ${h.inTree && !isAdded(p, h, role) ? `<div>${esc(R.sameChild(personLabel(h.inTree)))}</div>` : ''}
    <div class="ld-k">${R.why} ${esc(h.reasons.map((r) => r.text).join('; '))}.</div>
    <div class="rg-a">${isAdded(p, h, role) ? `<span class="ld-c">✓ ${R.added}</span>` : `<button class="btn sm primary" data-rgact="add">${R.add}</button><button class="btn sm" data-rgact="wrong">${esc(role === 'child' ? R.wrongChild(genitive(nameOf(p) || T.noName)) : R.wrong)}</button>`}
      ${h.url ? `<a class="btn sm" data-rgact="image" href="${esc(h.url)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(`${R.image}, ${T.newTab}`)}">${R.image} <span aria-hidden="true">↗</span></a>` : ''}</div>
  </li>`;
}
/** A line about the register itself, with a button when there is something to press. */
const noteRow = ({ text, button }) => `<li class="rg rg-note">${text ? `<p role="status">${esc(text)}</p>` : ''}${button ? `<button class="btn sm" id="rgGo">${esc(button)}</button>` : ''}</li>`;

/** "Röke sn" → "Röke församling". A place in several parts, or a large town, is said as it is written. */
function placeText(place) {
  const s = place.replace(/\s*\([^)]*\)/g, '').trim();
  return s.includes(',') || [...KinCore.placeAreas(s)].some((a) => a.startsWith('stad:')) ? s : `${s.replace(/\s+(sn|socken|fs|fg|församling)\.?$/i, '')} församling`;
}
const whenText = (v) => (v.to - v.from <= 10 ? `${Math.floor((v.from + v.to) / 20) * 10}-talet` : `${v.from}–${v.to}`);

/** 340 is "340 kB" and 1950 "2 MB". */
const sizeText = (kB) => (kB < 950 ? `${Math.max(10, Math.round(kB / 10) * 10)} kB` : `${(Math.round(kB / 100) / 10).toLocaleString('sv-SE')} MB`);
/** What the list says about the register beside the hits. @returns {{text?:string, button?:string}|null} */
function registerNote(p, v) {
  const R = wordsFor(v.role), n = nameOf(p) || T.noName, kB = v.left && Math.max(10, Math.round(v.left / 10) * 10);
  if (v.busy || (v.auto && autoSearch())) return { text: v.busy === 'near' ? R.searchingNear : R.searching };
  if (v.failed) return v.failed === 'unreadable' ? { text: R.unreadable } : { text: v.failedNear ? R.unreachableNear : R.unreachable(n), button: R.retry };
  if (v.status === 'little') return { text: /dog före/.test(v.reason) ? R.tooYoung(n) : v.role === 'child' ? R.littleChild : /levande/.test(v.reason) ? R.livingParent : R.little };
  if (v.status === 'outside') { const years = [...new Set(v.known.flatMap((x) => x.years[v.role === 'marriage' ? 'marriages' : 'births'].map(([a, b]) => (a === b ? `${a}` : `${a}–${b}`))))].sort(); return { text: `${(v.places.length > 1 ? R.outsideMany : R.outside)(placeText(v.place), whenText(v))} ${years.length && years.length < 5 ? R.has(years.join(', ')) + ' ' : ''}${R.outsideHint}` }; }
  if (v.status === 'unread') return { button: R.search(0) };
  if (v.rest.length) return v.searched ? { text: v.hits.length ? '' : R.notYet, button: R.searchOn(kB) } : { button: R.search(kB) };
  // Nothing more by the names as they are. The same names with another letter somewhere are many files, so that is for the user to ask for.
  const none = v.hits.length ? '' : v.role === 'child' ? R.nothingChild(n) : R.nothing(n), near = v.near;
  if (near && near.first) return { text: none, button: R.searchNear(sizeText(NEAR_KB)) };
  if (near && near.rest.length) return { text: v.hits.length ? '' : R.notYet, button: R.searchNearOn(sizeText(near.left)) };
  return none ? { text: near ? `${none} ${R.nothingNear}` : none } : null;
}
function registerHTML(p, v) {
  if (!v) return '';
  const rows = v.hits.map((hit) => ({ kind: 'hit', p, hit, role: v.role })), note = registerNote(p, v), rest = rows.length - 3;
  return `<div id="rgList"><p class="rg-t">${wordsFor(v.role).heading}</p>
    ${rows.length ? rowsHTML(open.moreHits ? rows : rows.slice(0, 3)) : ''}
    ${rest > 0 ? `<button class="btn sm" id="rgMore" aria-expanded="${!!open.moreHits}">${open.moreHits ? R.fewer : R.more(rest)}</button>` : ''}
    ${note ? rowsHTML([{ kind: 'note', ...note }]) : ''}${rows.length ? `<p class="hint">${R.mistakes}</p>` : ''}</div>`;
}

/** Shows what would be added, and adds it as one step that can be undone. */
function addRecord(pid, h, role) {
  const R = wordsFor(role), make = (surname) => KinCore[{ birth: 'birthAddition', child: 'childAddition', marriage: 'marriageAddition' }[role]](ALL.persons[pid], h, { surname, persons: ALL.persons, places: ALL.places, sources: ALL.sources, newId: uid, now: new Date().toISOString() });
  const { adds, differs, child, isNew } = make(), n = nameOf(ALL.persons[pid]) || T.noName, isMade = (a) => ['father', 'mother', 'child', 'partner'].includes(a.what);
  // A child gets the father's family name as a suggestion, as when it is added by hand.
  const father = isNew && (ALL.persons[child.fatherId] || h.parents.father), title = !child ? R.addTitle(n) : isNew ? R.addChildTitle(n) : R.addTitle(nameOf(child) || T.noName);
  const said = (x, what) => (['birth', 'maybeBirth', 'baptism', 'wedding', 'maybeWedding', 'banns', 'betrothal'].includes(what) && fmtDate(x)) || x;
  const line = (a) => `<li><b>${esc(R.what[a.what])}:</b> ${esc(said(a.text, a.what))}${isMade(a) ? ` <span class="muted">(${a.known ? R.known : R.certainty[h.level]})</span>` : ''}
    ${a.alike && a.alike.length ? `<div class="rg-warn">${esc(R.alike(a.alike.slice(0, 3).map(personLabel).join(', ')))}</div>` : ''}</li>`;
  modal(`<h3>${esc(title)}</h3><p><b>${R.adds}</b></p><ul class="rg-adds">${adds.map(line).join('')}</ul>
    ${differs.length ? `<p><b>${R.differs}</b></p><ul class="rg-adds rg-differs">${differs.map((d) => `<li><b>${esc(R.what[d.what])}:</b> ${esc(R.versus(said(d.have, d.what), said(d.got, d.what)))}</li>`).join('')}</ul>` : ''}
    ${isNew ? `<label class="f"><span>${R.surname}</span><input class="t" id="rgSur" value="${esc(patronym(father))}" autocomplete="off"></label><p class="hint">${R.surnameHint}</p>` : ''}
    <p class="hint">${R.mistakes}</p><div class="foot"><button class="btn" data-x>Avbryt</button><button class="btn primary" data-ok>${R.addOk}</button></div>`, (ov, close) => {
    ov.querySelector('[data-x]').onclick = close; ov.querySelector('[data-ok]').focus();
    if (isNew) ov.querySelector('#rgSur').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); ov.querySelector('[data-ok]').click(); } }; // or the same press goes on to the button that gets the focus
    ov.querySelector('[data-ok]').onclick = async () => {
      const surname = isNew ? ov.querySelector('#rgSur').value.trim() : '';
      close(); if (!ALL.persons[pid] || !maySearch()) return;
      const { docs } = make(surname); if (!docs.length) return;
      if (!child) open = null; // a person can have more children: the list stays for the next one
      ui.treeKey = null; clearTimeout(Hist._t); Hist.h.close(); Hist.label(child ? R.undoChild(n) : R.undo(n));
      await Store.putMany(docs);
      toast(R.saved, 8000, { label: R.undoIt, fn: () => Hist.run(-1) });
      const next = /** @type {HTMLElement} */ (child && document.querySelector('#panel .leads [data-rgact=add]') || document.querySelector('#panel .leads #ldGo')); if (next) next.focus({ preventScroll: true });
    };
  });
}
async function notThisPerson(p, h, q) {
  const R = wordsFor(roleOf(q)), names = h.kind === 'marriage' ? [h.date, h.parish, person(h.people.groom), person(h.people.bride)] : [h.child, h.date, h.parish, person(h.parents.father), person(h.parents.mother)];
  const doc = { kind: 'log', id: uid('lg'), personId: p.id, result: 'notfound', goal: roleOf(q) === 'child' ? R.wrongChildGoal(genitive(nameOf(p) || T.noName)) : R.wrongGoal(nameOf(p) || T.noName), where: R.source, record: h.id, question: q, text: names.filter(Boolean).join(', '), date: localDay(), at: new Date().toISOString(), ...(h.url ? { url: h.url } : {}), ...(myName() ? { by: myName() } : {}) };
  clearTimeout(Hist._t); Hist.h.close(); Hist.label(doc.goal);
  await Store.put(doc); toast(R.wrongSaved, 5000);
  const next = /** @type {HTMLElement} */ (document.querySelector('#panel .leads [data-rgact], #panel .leads #rgGo') || document.querySelector('#panel .leads #ldQ')); if (next) next.focus();
}

/* ------------------------------------------------------------------ the list */

const ROW = { hit: hitRow, note: noteRow, source: sourceRow };
const rowsHTML = (rows) => `<ul class="ld-list">${rows.map((r) => ROW[r.kind](r)).join('')}</ul>`;

const questionPicker = (p, now) => `<select class="t" id="ldQ" aria-label="${T.pick}">${KinCore.LEAD_QUESTIONS.map((q) => `<option value="${q}" ${q === now ? 'selected' : ''}>${esc(questionText(p, q))}</option>`).join('')}</select>`;

function listHTML(p, l) {
  return `<div id="ldList">
    ${registerHTML(p, registerSearch(p, l.question))}
    ${l.none ? `<p class="ld-none">${esc(T.noFit(nameOf(p) || T.noName))}${l.top.length ? ` ${T.noFitAsk}` : ''}</p>` : ''}
    ${rowsHTML(l.top)}
    ${l.more.length ? `<button class="btn sm" id="ldMore" aria-expanded="${open.more}">${open.more ? T.fewer : T.more(l.more.length)}</button>${open.more ? rowsHTML(l.more) : ''}` : ''}
    <p class="hint">${T.privacy}</p></div>`;
}

/** The question in the person panel, with the list when it is open. Like the log, it is for those who can edit a shared tree. */
function leadSection(p) {
  if (Share.readOnly()) return '';
  if (open && open.pid !== p.id) open = null;
  const l = leads(p, open ? open.q : ''), n = nameOf(p) || T.noName, cap = n[0].toUpperCase() + n.slice(1);
  if (l.status !== 'ok') { open = null; return `<div class="sec leads"><h4>${T.section}</h4><p class="ld-q">${esc(l.status === 'living' ? T.living(cap) : T.noYear(n))}</p></div>`; }
  const hint = open ? '' : hintText(p, registerSearch(p, l.question));
  return `<div class="sec leads" data-pid="${esc(p.id)}"><h4>${T.section}</h4>
    <div class="ld-top">${open ? questionPicker(p, l.question) : `<p class="ld-q">${esc(questionText(p, l.question))}</p>`}<button class="btn ${open ? '' : 'primary'}" id="ldGo" aria-expanded="${!!open}">${open ? T.stop : T.start}</button></div>
    ${open ? listHTML(p, l) : hint ? `<button class="linkbtn rg-hint" id="rgHint">${esc(hint)}</button>` : ''}</div>`;
}

function bindLeads(pn, p) {
  const sec = pn.querySelector('.leads'); if (!sec) return;
  const on = (s, ev, fn) => sec.querySelectorAll(s).forEach((el) => (el[ev] = fn));
  /** Draw this section alone: a half-written log entry further down stays. Focus goes to the control that takes over. */
  const redraw = (focus) => { sec.outerHTML = leadSection(p); bindLeads(pn, p); const el = pn.querySelector('.leads ' + focus); if (el) el.focus(); };
  const toggle = () => {
    open = open ? null : { pid: p.id, q: leads(p, '').question, more: false, opened: new Set() };
    redraw('#ldGo');
    if (open) roomFor(pn);
  };
  on('#ldGo', 'onclick', toggle); on('#rgHint', 'onclick', toggle);
  const v = registerSearch(p, open ? open.q : leads(p, '').question), hitOf = (e) => v.hits.find((h) => h.id === e.currentTarget.closest('[data-rg]').dataset.rg);
  on('#rgGo', 'onclick', () => searchRegister(p.id, v.role, v.failed ? { asked: true, near: v.failedNear } : v.near ? { asked: true, near: true, limit: v.near.first ? undefined : Infinity } : { asked: true, limit: v.left ? Infinity : undefined }));
  on('#rgMore', 'onclick', () => { open.moreHits = !open.moreHits; redraw('#rgMore'); });
  on('[data-rgact=add]', 'onclick', (e) => addRecord(p.id, hitOf(e), v.role));
  on('[data-rgact=wrong]', 'onclick', (e) => notThisPerson(p, hitOf(e), open.q));
  // By itself, once the person has been on show for a moment: not for everybody that somebody clicks past.
  clearTimeout(timer);
  if (v && v.auto && autoSearch()) timer = setTimeout(() => { const now = document.querySelector('#panel .leads'); if (now && now.dataset.pid === p.id) searchRegister(p.id, v.role); }, 250);
  on('#ldQ', 'onchange', (e) => { open.q = e.target.value; open.more = open.moreHits = false; redraw('#ldQ'); });
  on('#ldMore', 'onclick', () => { open.more = !open.more; redraw('#ldMore'); });
  // The link is left alone and the two answers are shown beside it, so that the click still opens the source.
  const opened = (e) => { const row = e.currentTarget.closest('.ld'); open.opened.add(`${open.q}|${row.dataset.ld}`); row.querySelector('.ld-ask').hidden = !Store.canEdit; };
  on('[data-ldopen]', 'onclick', opened);
  on('[data-ldopen]', 'onauxclick', (e) => { if (e.button === 1) opened(e); });
  on('[data-ldgot]', 'onclick', async (e) => {
    const s = LEAD_SOURCES.find((x) => x.id === e.currentTarget.closest('.ld').dataset.ld), result = e.currentTarget.dataset.ldgot, goal = questionText(p, open.q);
    const doc = { kind: 'log', id: uid('lg'), personId: p.id, result, goal, where: `${s.name}, ${s.keeper}`, lead: s.id, question: open.q, date: localDay(), by: myName() || undefined, at: new Date().toISOString() };
    if (!doc.by) delete doc.by;
    open.opened.delete(`${open.q}|${s.id}`);
    clearTimeout(Hist._t); Hist.h.close(); Hist.label('Forskningslogg: ' + goal);
    await Store.put(doc);
    toast(result === 'found' ? T.savedFound : T.savedNotFound, 4000);
    const next = document.querySelector(`#panel .leads [data-ld="${s.id}"] [data-ldopen]`) || document.querySelector('#panel .leads #ldMore'); if (next) next.focus();
  });
}

/** Scrolls the list into view, as far as it goes with the question still showing. On a phone, where the panel is a low sheet, the sheet grows first. */
function roomFor(pn) {
  if (matchMedia('(max-width:700px)').matches) {
    pn.classList.remove('mini'); pn.classList.add('expanded');
    const h = pn.querySelector('.sheet-handle'); if (h) { h.querySelector('span').textContent = 'Visa mindre'; h.setAttribute('aria-label', 'Visa mindre'); }
  }
  const head = pn.querySelector('.ph'), box = pn.getBoundingClientRect(), sec = pn.querySelector('.leads').getBoundingClientRect();
  const covered = head && getComputedStyle(head).position === 'sticky' ? head.offsetHeight : 0;
  pn.scrollTop += Math.max(0, Math.min(sec.bottom - box.bottom, sec.top - box.top - covered));
}

export { leadSection, bindLeads, autoSearch, setAutoSearch };
