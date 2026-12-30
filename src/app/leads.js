/* Släktsagan · leads.js — "Leta": one question at a time about the person in the panel, and the places where the answer
   may be. The app asks nobody: it shows sources, and a source opens in a new tab when somebody clicks it.

   The texts and the sources are in leads-data.js, and which sources come first is decided in core.js (leadsFor). The list is
   made of rows with a kind, and ROW draws each kind, so a new kind of row needs a line there and a place in rowsOf. */
import { LEAD_SOURCES, LEAD_TEXT as T } from './leads-data.js?v=80';
import { myName } from './panel.js?v=80';
import { logsFor } from './research.js?v=80';
import { Share, callName } from './share.js?v=80';
import { ALL } from './state.js?v=80';
import { Hist, Store } from './store.js?v=80';
import { NOW_Y, esc, fmtDate, genitive, localDay, toast, uid } from './util.js?v=80';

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
const ROW = { source: sourceRow };
const rowsHTML = (rows) => `<ul class="ld-list">${rows.map((r) => ROW[r.kind](r)).join('')}</ul>`;

const questionPicker = (p, now) => `<select class="t" id="ldQ" aria-label="${T.pick}">${KinCore.LEAD_QUESTIONS.map((q) => `<option value="${q}" ${q === now ? 'selected' : ''}>${esc(questionText(p, q))}</option>`).join('')}</select>`;

function listHTML(p, l) {
  return `<div id="ldList">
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
  return `<div class="sec leads"><h4>${T.section}</h4>
    <div class="ld-top">${open ? questionPicker(p, l.question) : `<p class="ld-q">${esc(questionText(p, l.question))}</p>`}<button class="btn ${open ? '' : 'primary'}" id="ldGo" aria-expanded="${!!open}">${open ? T.stop : T.start}</button></div>
    ${open ? listHTML(p, l) : ''}</div>`;
}

function bindLeads(pn, p) {
  const sec = pn.querySelector('.leads'); if (!sec) return;
  const on = (s, ev, fn) => sec.querySelectorAll(s).forEach((el) => (el[ev] = fn));
  /** Draw this section alone: a half-written log entry further down stays. Focus goes to the control that takes over. */
  const redraw = (focus) => { sec.outerHTML = leadSection(p); bindLeads(pn, p); const el = pn.querySelector('.leads ' + focus); if (el) el.focus(); };
  on('#ldGo', 'onclick', () => {
    open = open ? null : { pid: p.id, q: leads(p, '').question, more: false, opened: new Set() };
    redraw('#ldGo');
    if (open) roomFor(pn);
  });
  on('#ldQ', 'onchange', (e) => { open.q = e.target.value; open.more = false; redraw('#ldQ'); });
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

export { leadSection, bindLeads };
