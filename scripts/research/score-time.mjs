#!/usr/bin/env node
/* How long it takes to score one record as the family tree grows. The matching that was studied works out who is whose
   child in the whole tree again for every record, the one in the app once for a search. The people and the records are
   made up; nothing is read from the registers. The tree is read from JSON, as when it is opened from a file: the engine
   keeps such an object in a slower form than one that is built up here.
   Usage: node scripts/research/score-time.mjs
   with CORE_REF=main:src/core.js before it for the matching in the app, else for that of the study (see registers.mjs). */
import { loadCore, saveResult } from './registers.mjs';

const { candidateScore } = loadCore(), RECORDS = 5000, RUNS = 5, result = {};
const family = {
  p: { id: 'p', given: 'Anna', surname: '', birthDate: 'ca 1855', birthPlace: 'home', fatherId: 'f', motherId: 'm' },
  f: { id: 'f', given: 'Nils', surname: 'Example', sex: 'M', spouseIds: ['m'] },
  m: { id: 'm', given: 'Kerstin', surname: 'Example', sex: 'K', spouseIds: ['f'] },
};
const records = Array.from({ length: RECORDS }, (_, i) => ({ kind: 'birth', date: `${1850 + (i % 9)}-03-01`, parish: 'Exempelby', child: ['Anna', 'Per Olof', 'Fictional'][i % 3], father: `Example, ${['Nils', 'Ola'][i % 2]}`, mother: 'Example, Kerstin' }));

for (const size of [0, 100, 500, 1000, 2000]) {
  const others = Array.from({ length: size }, (_, i) => [`x${i}`, { id: `x${i}`, given: 'Fictional', surname: 'Example', fatherId: i > 1 ? `x${i >> 1}` : '' }]);
  const persons = JSON.parse(JSON.stringify({ ...Object.fromEntries(others), ...family })), times = [];
  // Each run is a search of its own. One more than is counted, to warm up.
  for (let run = 0; run <= RUNS; run++) {
    const ctx = { persons, role: 'birth', placeName: () => 'Exempelby', places: { home: { name: 'Exempelby' } } }, t = performance.now();
    for (const r of records) candidateScore(persons.p, r, ctx);
    if (run) times.push(1000 * (performance.now() - t) / RECORDS);
  }
  result[size] = times.sort((a, b) => a - b)[RUNS >> 1];
  console.log(`${size} others in the tree: ${result[size].toFixed(0)} microseconds for a record`);
}
saveResult('score-time', result);
