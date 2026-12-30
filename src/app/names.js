/* Släktsagan · names.js — How a name becomes a file at register.släktsagan.se. A copy of src/names.mjs in
   https://github.com/godvig/family-saga-register-files, which makes the files: both have to agree on every letter, or the
   app looks for a person in the wrong file. Do not change it here. tests/names.json, copied from the same place, holds the
   answers that both are tested against. */

/** The number in the address of the files, and in current.json. */
export const FORMAT = 1;
/** The ways to look a record up by a name, and how many files the names are spread over. */
export const WAYS = { 'births-father': 1024, 'births-mother': 1024, 'marriages-groom': 512, 'marriages-bride': 512, 'deaths-own': 1024, 'deaths-relative': 1024 };

const SPELLINGS = { pehr: 'per', par: 'per', olov: 'olof', olaf: 'olof', gustaf: 'gustav', niels: 'nils' };
/** A name without what old and new spellings differ in: Pehr, Per and Pär are the same. The app's foldName does this too. @param {string} name */
export function fold(name) {
  const t = String(name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z\s-]/g, '')
    .replace(/w/g, 'v').replace(/ph/g, 'f').replace(/th/g, 't').replace(/ck/g, 'k').replace(/ch/g, 'k')
    .replace(/c(?=[aou]|$)/g, 'k').replace(/q/g, 'k').replace(/z/g, 's').replace(/(.)\1+/g, '$1').trim();
  return SPELLINGS[t] || t;
}

/** The words of a name, folded. A colon is inside a shortened word (d:r); other marks stand between words. @param {string} name */
const words = (name) => String(name || '').replace(/:/g, '').split(/[^\p{L}\p{M}]+/u).map(fold).filter(Boolean);

const GIVEN = { ola: 'olof', oluf: 'olof', olav: 'olof', pahr: 'per', peer: 'per' };
/** What a given name is looked up by: its first name. @param {string} name */
export const givenKey = (name) => { const w = words(name)[0] || ''; return GIVEN[w] || w; };

const FATHERS = { olof: 'ol', olov: 'ol', olaf: 'ol', oluf: 'ol', olav: 'ol', ola: 'ol', pehr: 'per', par: 'per', pahr: 'per', niel: 'nil', suen: 'sven' };
/** Son, dotter and the ways they are shortened, folded. */
const CHILD = /^(son|sen|sn|so|doter|dotr|dote|dot|dter|dtr|dr|dt|d)$/, PATRONYMIC = /^(.{2,}?)s?(?:son|sen|sn|so|doter|dotr|dote|dot|dter|dtr|dr|dt)$|^(.{2,}?)sd?$/;
/** Younger, elder and the like. A single letter after the name (d. y.) does not count either. */
const AFTER = new Set(['dy', 'da', 'yngre', 'aldre', 'jr', 'sr']);
/**
 * What a surname is looked up by: its last word, or for a patronymic the father's name and a plus sign, so that Olsson,
 * Olofsson, Olofsdotter and Olofsd:r are the same. @param {string} name
 */
export function surnameKey(name) {
  const w = words(name);
  while (w.length > 1) {
    const last = w[w.length - 1], before = w[w.length - 2];
    if (CHILD.test(last) && before.endsWith('s')) w.splice(-2, 2, before + last);
    else if (last.length === 1 || AFTER.has(last)) w.pop();
    else break;
  }
  const last = w[w.length - 1] || '', m = last.match(PATRONYMIC);
  if (!m) return last;
  const father = m[1] || m[2];
  return `${FATHERS[father] || father}+`;
}

/** What a person is looked up by, "given|surname", or nothing for someone without a name. @param {string} given @param {string} surname */
export const personKey = (given, surname) => { const g = givenKey(given), s = surnameKey(surname); return g || s ? `${g}|${s}` : ''; };

/** FNV-1a, 32 bits: spreads the names evenly, and the number of a file says nothing about them. @param {string} key */
export function hash(key) {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 0x01000193);
  return h >>> 0;
}
/** Which of `count` files a key is in. @param {string} key @param {number} count */
export const fileOf = (key, count) => hash(key) % count;

/** The year a date in the registers starts with (1850-03-?? is 1850), or 0. @param {string} date */
export const yearIn = (date) => { const y = Number((/^\d{4}/.exec(date) || [0])[0]); return y >= 1500 && y <= 2030 ? y : 0; };
/** A parish's records are in files of 25 years each, named after the first. @param {number} year */
export const periodOf = (year) => year - (year % 25);
