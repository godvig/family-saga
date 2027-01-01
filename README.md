# Släktsagan

[![CI](https://github.com/godvig/family-saga/actions/workflows/ci.yml/badge.svg)](https://github.com/godvig/family-saga/actions/workflows/ci.yml)
[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-2f5d50.svg)](LICENSE)
![No build step](https://img.shields.io/badge/build-none-8b8174.svg)

**Build your family history together.** Släktsagan is a browser-based genealogy workbench: family tree, fan chart, sources, timeline, map and auto-written life stories. It runs from a single static page, needs no account and keeps your data in your own hands.

*Släktsagan* is Swedish for "the family saga" (*släkt* = family, relatives). The repository is `family-saga`, the English name, because GitHub names can't contain å/ä/ö; the web address is [släktsagan.se](https://släktsagan.se/).

Most genealogy tools are either subscription platforms that own your tree, or desktop programs that look like 2005 and can't be shared. Släktsagan is for the person who does the research for the whole family. You document every fact with its source, then share **the part of the tree each relative cares about**. Cousins on dad's side don't have to scroll through mum's side.

The interface is in Swedish for now, and it understands Swedish sources (household examination rolls, parishes, patronymics). An English UI is next on the [roadmap](#roadmap).

![Släktsagan demo: clicking through the House of Vasa, the tree glides to each new person, then the relationship calculator lights up how Sigrid and Władysław IV are related](docs/screenshots/demo.gif)

*Click someone and the family rearranges around them; ask how two people are related and the chain lights up in the tree. Try it on the [Swedish royal houses example](https://släktsagan.se/#exempel).*

| Fan chart | Relationship calculator | Person card |
|---|---|---|
| ![Fan chart](docs/screenshots/fan.png) | ![Relationship calculator](docs/screenshots/relationship.png) | ![Person card](docs/screenshots/person-card.png) |
| **Timeline** | **Map with life route** | **Dark mode** |
| ![Timeline](docs/screenshots/timeline.png) | ![Map](docs/screenshots/map.png) | ![Dark mode](docs/screenshots/tree-dark.png) |

Built by [Adam Englund](https://adamenglund.eu/).

## Live demo

**[Open the example](https://släktsagan.se/#exempel)**: five centuries of Swedish royal houses (Vasa, Palatinate, Hesse, Holstein-Gottorp and Bernadotte), from Gustav Vasa's parents to King Carl XVI Gustaf, with coronations, marriages, adoptions, places and sources. It also shows the less obvious links, such as how Adolf Frederick's claim ran from Charles IX through the margraves of Baden-Durlach. Gustav IV Adolf's daughter Sophie married into the house of Baden, and her granddaughter Victoria of Baden married Gustaf V, so the Vasa and Bernadotte lines meet in one tree. The example lives in memory only and is never saved. [Open an empty archive](https://släktsagan.se/) to start with your own family.

## Quick start

There is no build step. Serve the folder with any static web server:

```bash
git clone https://github.com/godvig/family-saga.git
cd family-saga
python3 -m http.server 8000      # or: npx serve .
```

Open <http://localhost:8000>. Opening `index.html` directly from disk won't work, because the map data is loaded with `fetch`.

To import your own family, start from [`examples/slaktsagan-import-example.xlsx`](examples/slaktsagan-import-example.xlsx). It has one row per person, and parents are referenced by id or by name.

## Features

- **Family tree:** ancestors and descendants around any person, up to 10 generations each way. Couples follow genealogical convention (man left, woman right), and cards stay put when you move between partners. Partners stand next to each other; a partner further out is joined by a low dashed bracket to the person's own card. Where a person has several families, or families' lines run side by side, each family has its own colour, and a click or tap on a family's lines lights up the parents and their children. *Lock* the tree to read around in it without it rebuilding; pick someone who is outside it (from search or a name in the panel) and the locked tree grows – more generations, wider side branches – until they are in it.
- **Fan chart:** ancestors in a half circle, coloured by grandparent line, with completeness per generation.
- **Person cards:** an automatically written life story ("…was born on 12 May 1496 at Rydboholm… married… died aged 64"), plus family, a vertical timeline with age at each event, photos and sources.
- **Relationship calculator:** precise Swedish kinship terms (farbror, moster, brorsdotter, kusin, tremänning, halvkusin, svåger…) with the path drawn through the common ancestor.
- **Sources:** register each register volume once (archive, reference, image id) and cite it per fact.
- **Timeline:** lifespans against historical events (plague, famine years, emigration, wars).
- **Map:** places on a map, with a person's life route. Place a parish by clicking the map and merge spelling variants.
- **Views:** hide a branch ("dad's side only"), single people or descendants. Each view has its own link, and nothing is deleted. One click undoes a change.
- **Several trees in one archive:** families that aren't connected yet show up as separate trees. Link them with a plain-language sentence ("Anna *is the mother of* Ellen"), or accept a suggested match when the same person appears in both.
- **Duplicate finder:** catches spelling variants (Gustaf/Gustav, Wasa/Vasa, Larsdtr/Larsdotter) and merges the records safely.
- **Import:** GEDCOM 5.5 / 5.5.1 / 7 from any genealogy program (Disgen, MyHeritage, Ancestry, Geni, Holger, Legacy…), including the old ANSEL and IBM PC character sets Swedish programs used, the `*` call-name marker, dates like `ABT`/`BET … AND …`, coordinates, notes, sources with page references and marriages. How sure a person is travels as a custom `1 _CERT probable` or `1 _CERT unverified` tag on the individual (attested people get none); a note that starts with *OVERIFIERAD*/*OVERIFIERAT* or *TROLIG*/*TROLIGT* is read the same way, and the note is kept. A certainty word the app doesn't know, in `_CERT` or a *Säkerhet* column, is read as unverified and named in the import summary, never silently as attested. A preview shows what was found before anything is saved; places and sources the archive already has are reused, and the whole import is one undoable step. Excel, CSV or cells pasted from Excel work too, with columns mapped automatically from Swedish or English headers.
- **Export:** GEDCOM 5.5.1 (MyHeritage, Ancestry, Gramps, Disgen…, with `_CERT` for probable and unverified people), CSV (with a *Säkerhet* column) and a JSON backup. The tree, fan chart and person cards print as PDF (A3/A4) or PNG.
- **Family book:** the branch you see in the tree becomes a printable book (PDF): a cover with the focus person's photo, a table of contents, the tree as a picture, one chapter per generation, oldest first, with each person's life story, photo, family, events, voice-memory titles and sources, numbered so parents and children refer to each other, and an index of names.
- **Collaboration:** when hosted as a Claude artifact, invited relatives edit the same tree live, and every change records who made it.
- **Works on phones:** a bottom tab bar, a compact tree toolbar, person details as a sheet, touch zoom and pan.
- **Easy to use:** a start page with three clear choices and a *simple mode* (big text, only Start, Tree and People) that a link can switch on with `?enkelt`. Mark yourself as "me" and kinship is counted from you. Light by default, dark mode on request.
- **Call names (tilltalsnamn):** mark the name a person went by. It is underlined Swedish-style, and you can show short names everywhere (call name, or the first given name).
- **Show the path in the tree:** the relationship calculator ("Hur är vi släkt?") opens the tree around the shared ancestor and lights up the chain between the two people, couples included, and dims everyone else.
- **On this day:** the start page lists birthdays, death days and wedding days today and in the next two weeks – living relatives as *"turns 30"*, so it doubles as a birthday reminder, everyone else as *"born 1594, 432 years ago"*.
- **Questions per person:** every person has a thread – *"Does anyone know when Hilda was born?"* – with replies and a *solved* mark. Open questions show as a badge on the tree card and as a list on the start page. Each comment is its own document, so two relatives commenting at the same time never overwrite each other when they publish.
- **Swedish church records:** paste a citation copied from ArkivDigital (`Röke (L) AII:3 (1918-1933) Bild 70 / sid 3 (AID: v350192.b70.s3, NAD: SE/LLA/13324)`) or Riksarkivet (`Röke kyrkoarkiv, Församlingsböcker, SE/LLA/13324/A II/3 (1918-1933), bildid: 00127782_00010`) and the volume becomes the source, with its type (*husförhörslängd*, *födelse- och dopbok*…) read from the series letter, the county from the county letter, and image and page filled in. The same volume from both services is recognised as one source via its NAD reference. Riksarkivet images get a link; an ArkivDigital AID can be copied to open the image there. AIDs and image ids survive a GEDCOM round trip.
- **Backups:** a local archive lives only in the browser, so *Import & export* shows when you last saved a backup and how much has changed since, and the app reminds you (at most every few days) when you have never saved one or it is two weeks old with changes. The backup is one JSON file with everything, photos and voice memories included, and reads straight back in. A photo or voice memory that the browser lacks keeps its place in the file, and the app says whose it is, both when the file is saved and when it is read in.
- **Photos straight onto people:** drag an image onto a card in the tree (or the person panel), paste one with Ctrl+V while someone is selected, or tap the empty photo on a card (in the example that selects the person instead); on a phone that offers the camera. The first photo becomes the profile picture and is framed on the face.
- **Undo everything:** every change — an edit, a deleted person with all their links, a photo upload, a whole import — can be undone and redone with the ↶ ↷ buttons or Ctrl+Z / Ctrl+Shift+Z. Changes made in one go count as one step, and the toast says what was undone.
- **Animated tree:** when you click someone, they stay put under your cursor while the rest of the family glides into its new places (and the view eases them back towards the middle if they ended up near an edge); relatives who leave the view fade out and new ones fade in. Respects *reduce motion*.
- **Voice memories:** record grandma telling a story straight from the browser (or upload an audio file) and attach it to a person, or to one of their photos. Recordings are small (Opus, about 180 KB a minute), kept on the device and, in shared trees, uploaded end-to-end encrypted like photos.
- **Thumbnails:** photos get a small thumbnail when uploaded, so the tree and lists load only a few kilobytes per person; the full image is fetched when you open it.
- **Photos framed on the face:** profile photos are centred on the face automatically (MediaPipe face detection, loaded on demand) and can be dragged and zoomed by hand.
- **Side branches:** the tree can show siblings, cousins, second cousins and further out, packed beside the direct line. On import, use a *Tilltalsnamn* column or an asterisk (`Lars* Anders`).
- **Share with one person:** *Dela med Anna* on a person card sends a share link that opens the tree with Anna in the middle (`?p=<person id>` in front of the usual `#visa-…`/`#dela-…`, so the keys and older app versions are unaffected). Anna is asked *Är du Anna …?* and only a *yes* makes her "me" – in her own browser, never in the shared tree.
- **What's new since your last visit:** in a shared tree, the start page lists who others added, changed (and what: birth, photos, sources…) or removed, and their new questions, with who published them. Changed people carry a small *Ny*/*Ändrad* badge in the tree until you mark it as seen.
- **Photo gallery:** the person card shows photos with their captions, the first one large, and as a swipeable strip on phones. The viewer steps through them with arrows, arrow keys, swipes and a thumbnail strip.
- **Kinship as a chain on phones:** on a narrow screen "Hur är vi släkt?" shows the way between two people as one readable chain (*Gustav II Adolf · son till · Karl IX · son till · Gustav Vasa*), also over the tree.
- **Research log:** per person, note what you looked for, where (a source from the archive plus page or image), when and what came of it – *found*, *partly*, *not found*, or *to look for* later. Empty searches are kept so nobody searches the same book twice, planned ones gather under *Att leta efter* on the start page, and a find can become a citation in one tick. In a shared tree the log is for editors only.
- **Where to look next (*Leta*):** the person panel asks one question at a time – *"Who were Anna's parents?"*, the first that has no answer – and lists where the answer may be: the census (*folkräkning*), scanned church books, grave registers (*gravregister*), indexes to household examination rolls (*husförhörslängd*) and more. The three that best fit the question, the years and the place come first, free ones before those that need a subscription. A source opens in a new tab, and *found something* or *found nothing* goes into the research log, so a source already searched moves down the list. Somebody who counts as living gets no links at all. The sources and the texts are data in `src/app/leads-data.js`.
- **Hits from Riksarkivet's registers of births and marriages:** for the questions about parents, birth, marriage and children, *Leta* also searches the registers themselves and puts the person's own birth record, their wedding, or the births of their children, first in the list, with how well it fits and why, and a link to the page in the church book. *Lägg till* shows what would change before anything does, fills in only what is missing (parents, date, place, and the volume as a source) and can be undone in one step. A child is made with the parents linked, or matched with one that is in the tree already, and so is the partner in a marriage record. When nothing fits well, a button searches names that are spelt nearly the same, one letter apart at most. *Inte rätt person* hides a record for that person, by way of the research log. The registers are transcriptions of some parishes only, about 8% of all births, so most often the list says that they do not have the parish or the years. See [Privacy](#privacy) for what is fetched.
- **Former names:** record a birth surname, a name from an earlier marriage or any earlier name (Lisbeth before she became Elisabeth). It shows as *Lena Rosengren, f. Sjöberg*, is found by search, goes into the life story and round-trips through GEDCOM as an extra `NAME` with `TYPE`.
- **How sure is this person?** Mark someone as *Belagd* (attested: you have seen the source, the default), *Trolig* (probable) or *Overifierad* (unverified, for example taken from someone else's published tree); probable people get a dotted card frame and unverified ones a dashed frame with a small question mark, in the tree, the family book and printouts, and the person list filters on it.
- **Shared events:** an event that names a second person (*Vigsel med Anette*) is stored once and shown for both, so it can't drift apart or appear twice.

<details>
<summary><b>Swedish terms used in the interface</b></summary>

| Swedish | English |
|---|---|
| Träd / Solfjäder | Tree / Fan chart |
| Släktskap | Relationship |
| Källa, husförhörslängd | Source, household examination roll |
| Folkräkning, gravregister | Census, grave register |
| Leta | Look for, search |
| Församling / socken | Parish |
| Far, mor, farfar, mormor | Father, mother, paternal grandfather, maternal grandmother |
| Farbror, faster, morbror, moster | Paternal uncle/aunt, maternal uncle/aunt |
| Kusin, tremänning, halv- | First cousin, second cousin, half- |
| Vy, dölj | View, hide |
| Startperson | Home person |

</details>

## Architecture

```
vendor/             D3 7.9.0 and topojson-client 3.1.0 (ISC), served from the same origin
move/               moving saved archives from the old addresses (klansagan.godvig.com, saga.godvig.com) to släktsagan.se (see move/README.md)
flytt.html          receiving end of that move
index.html          markup shell, loads D3 + topojson from vendor/, start-up guard
404.html            what GitHub Pages shows for an unknown address; stands alone, without the app
slakttrad/          three pages in Swedish that show the example as finished trees (see The pages under /slakttrad/)
src/core.js         pure logic: dates, GEDCOM parsing and dates, kinship terms, views, duplicate scoring, undo history,
                    which saved copy of an archive is the latest, and matching records in Riksarkivet's registers
                    to people
src/app/            the UI as ES modules, one per area:
  main.js           everything that runs on load: header wiring, routing, start-up
  state.js          the archive in memory, the filtered view of it, UI state
  store.js          saving and loading, undo/redo, IndexedDB with a reserve beside it / artifact database
  tree.js fan.js    the family tree and the fan chart
  panel.js media.js the person panel, photos, voice memories, questions
  leads.js leads-data.js  "Leta": the question in the person panel, and its texts and sources as data
  registers.js      Riksarkivet's registers of births and marriages: which files a question needs, fetching, reading and searching them
  names.js          how a name becomes a file there; a copy from family-saga-register-files, not changed here
  share.js          end-to-end encrypted sharing, publish and merge
  importexport.js   GEDCOM and Excel/CSV import, GEDCOM/CSV/JSON export
  …                 timeline, map, start page, relationship, duplicates, print, views
src/styles.css      design tokens (light + dark), layout
fonts/              Fraunces + IBM Plex Sans (woff2, SIL OFL), served from the site itself
data/world-50m.json Natural Earth countries (via world-atlas) for the map
examples/           fictional import files, and the portraits in the built-in example (examples/portraits/)
tests/              Vitest suite for src/core.js, the built-in example and the pictures on the pages
e2e/                Playwright browser tests
scripts/bump.mjs    bumps the asset version everywhere for a release
scripts/pages.mjs   makes the pictures and lists on the pages under slakttrad/ from the example
```

- **No framework, no bundler.** The app is vanilla JavaScript, split into ES modules that the browser loads directly (every import carries the release's `?v=` so a browser never mixes two releases; `npm run bump` moves them all), with [D3](https://d3js.org) for the tree, fan chart, timeline and map. [SheetJS](https://sheetjs.com) and [jsPDF](https://github.com/parallax/jsPDF) load lazily, only when you import or print.
- **Data model:** six document kinds (`person`, `place`, `source`, `view`, `comment`, `log`) stored as flat JSON documents. Relationships live on the person (`fatherId`, `motherId`, `spouseIds`), and events and citations are embedded.
- **Storage adapters:**
  - IndexedDB when the app runs standalone, such as on GitHub Pages: the archive text and photos, with no 5 MB cap (archives from older versions are moved over from `localStorage` automatically).
    - *The reserve.* What the database does not take, because it is full or does not answer, is kept in `localStorage`, one reserve per archive. So are edits made just before a tab closes. Every save tries the database first, and when it has taken the archive the reserve is removed.
    - *The mark.* Each copy carries a mark that says which copy it was made from and, in a shared tree, which version it goes with. So the next start knows which copy is the latest. If neither was made from the other, the two are put together and a line says so: something that was removed may have come back. The mark never leaves the browser. It is not in what is shared, not in any export, and not in the checksums that unpublished changes are counted with.
    - *Nothing fails silently.* A line under the header says when changes are only in the reserve, or saved nowhere. An archive that cannot be read is neither shown as empty nor written over: what is done until it can be read goes into the reserve.
    - *Several tabs.* Each tab has the archive in memory, so it never writes over a copy that it does not know. What another tab has saved is taken in first: before a save, before the server is asked, and when somebody goes back to the tab. The two are merged document by document, as when a new version of a shared tree is fetched, and when both have changed the same person the later change counts. The list of shared trees is merged tree by tree, and a tab that is loaded again opens the tree that it had. Earlier releases save without looking. A tab that finds its archive written over by one of them stops: it keeps its changes in the reserve and asks the user to close the other tab.
  - A realtime document store with per-user attribution when it runs as a Claude artifact.
  
  The rest of the app only sees an in-memory store.
- **Cheap redraws:** every data change bumps a revision counter; the tree and person list compare it with what they last drew, so selecting someone only moves a highlight instead of rebuilding hundreds of cards (77 ms → 5 ms on a 1,500-person archive).
- **Views** filter the store before rendering. All writes, exports and merges always operate on the full, unfiltered data, so hiding something can never orphan or overwrite it.
- **Pure core:** everything that has a right answer (kinship terms, date handling, duplicate scoring, view filtering) lives in `src/core.js` and is unit tested.

## The pages under /slakttrad/

`/slakttrad/`, `/slakttrad/bernadotte/` and `/slakttrad/vasa/` show the built-in example, the Swedish royal houses, as finished family trees. They are plain HTML with one small stylesheet: they can be found in a search and read without loading the app, and they lead into the same tree in the app (`/#exempel-bernadotte`, `/#exempel-vasa`).

- **The pictures are the app's own drawing.** `npm run pages` opens the example's named views (`DEMO_VIEWS` in `src/app/demo.js`) in Playwright's Chromium, saves the trees as WebP pictures (at most 300 kB each, the previews 100 kB) and writes the lists of people, sources and portraits from the same view, and the list of regents on the overview. Commit what it changes.
- **The rest is written by hand.** The script only touches what stands between `<!-- pages:… -->` markers in the HTML files.
- **When to run it:** after a change to the example, its views or how the tree is drawn. A browser test fails if the example has changed since the pages were made. It cannot see a change in the drawing, so look at the pictures then. If the example changed, read the hand-written text too: it takes every name, year and kinship from the example.
- Each picture's address carries a hash of its content, so a remade picture reaches returning visitors at once.

## The built-in example

The Swedish royal houses are data in `src/app/demo.js`, kept in memory only. Two things exist only there:

- **Who has reigned.** `reign: {from: 1523, to: 1560}` on a person gives the card a crown and a plate with the years, and a row in the list of regents on `/slakttrad/`. Without `to` the reign goes on. No form in the app writes the field, and a card without it looks as it always has.
- **Portraits.** 22 people have a painted portrait as an ordinary profile picture. Nobody alive has one. The service worker does not store them, so offline the cards show initials instead.

To add a portrait: put a JPEG of 300 × 400 px and at most 30 kB in `examples/portraits/`, named after the person's id; add its file, caption and source to `portraits.json` there; add the same caption to `PORTRAITS` in `src/app/demo.js`; then run `npm run pages`. Use only pictures in the public domain, of people long dead. A test compares the files, the list and the example.

## Tests

```bash
npm ci
npx playwright install chromium   # once, for the browser tests
npm run check     # eslint + tsc (JSDoc types on core.js) + vitest + Playwright
```

CI runs all of it on every push and pull request, in two jobs:

- **Unit tests (Vitest)** for the pure logic in `src/core.js`: Swedish kinship terms (including half and removed relationships), date parsing, GEDCOM import (character sets, dates, families, sources) and export dates, Swedish source citations, the undo history, three-way merge and encryption, CSV/Excel paste parsing, duplicate scoring, branch hiding, the matching of records in Riksarkivet's registers, and which of its files are fetched, for whom, and what adding a record changes. The register files in the tests are made up (`tests/register-files.mjs`).
- **Browser tests (Playwright)** that drive the real app in Chromium, on a desktop and a phone viewport: the animated tree, the kinship path, undo/redo, GEDCOM and CSV import, backup and restore, pasted church-record citations, dropping a photo on a card, recording and playing a voice memory (with a fake microphone), a browser whose storage is full or cannot be read, an archive open in two tabs, and two relatives commenting on a shared tree at the same time against an in-memory stand-in for the Supabase functions, which also checks that nothing readable reaches the server.

All test data is synthetic. Offline, point `E2E_LIB_DIR` at local copies of the CDN libraries and `PW_CHROME` at an installed Chrome.

Once a month another workflow, *Registers at Riksarkivet*, looks whether Riksarkivet has changed its registers of births, marriages and deaths, and opens an issue if so. It compares size and ETag of the three files, and the number of records in the search API, with the ones that [family-saga-register-files](https://github.com/godvig/family-saga-register-files) is made from. It asks for no record and no name.

## Sharing (end-to-end encrypted)

**Dela** creates a link you send to relatives. The tree is encrypted in the browser with AES-256-GCM; the key sits in the link's `#fragment`, which browsers never send to a server. Supabase stores only ciphertext and checks a write secret derived from the key, so neither the host nor the site owner can read a shared tree.

Everyone with the link can edit a local working copy and **publish** when ready. If two people publish in parallel, the second publish merges document by document (three-way merge); when both changed the same person, the newer edit wins. Publishing asks first when more than half of the published people are gone from the working copy, since that may be a fault and not a wish. The server keeps the last 30 versions. Leaving the page with unpublished edits asks first, coming back to them shows a reminder with a Publish button, and so does sitting on them for ten minutes. When sharing does not answer, a link shows a message with a button to try again and stays in the address until the tree is open, and edits stay in the browser until they can be published.

**Two links: edit and read-only.** A shared tree has two keys. The edit link carries both; the read-only link carries only the read key. Publishing needs a secret derived from the editor key, so a read-only link can't publish. Living people (no death date, born less than 105 years ago, or with no dates to go on) are split out before encryption: readers get their name, birth year and family links, while their dates, places, photos, voice memories, notes and sources, along with all comments, are encrypted a second time with the editor key. A reader can't recover them even from the raw payload. Either link can be replaced: the old one stops working at once, and editors keep the old keys so history still opens. Somebody who opens the new edit link keeps the edits they had not published. Trees shared before this existed keep their single link until someone presses **Skapa läslänk**.

What counts is the latest year somebody can have been born in: 1925 for "mellan 1915 och 1925", 1915 for "före 1915". Nobody is born after their baptism, so its year counts too. "Efter 1915" gives no year; then it is estimated from parents, partners and children. With nothing to go on the person counts as living, until an editor marks them as deceased (**Dela → Granska**).

Photos are kept in IndexedDB on each device and, in a shared tree, uploaded once each as separate encrypted blobs, so publishing never re-sends them.

To run your own: create a Supabase project, run the files in `supabase/migrations/` in order in the SQL editor, and put the project URL and publishable key in `src/config.js`. The publishable key is public by design: the tables are closed and only the `kl_*` functions are exposed.

Four times a day a workflow, *Sharing*, makes one small read from the database, with the same address and public key as the app: it asks for a tree that does not exist. Supabase pauses a project on its free plan after a week with too little activity in the database, and until somebody starts it again nobody can open a shared link for the first time, or publish. [A few requests a day are typically enough](https://supabase.com/docs/guides/platform/free-project-pausing) to prevent that, and when sharing does not answer as it should, for whatever reason, the workflow opens an issue. The logs hold the status and the time, never anything from the answer. It runs only in `godvig/family-saga`, so a fork never asks this project: point `src/config.js` at a Supabase project of your own, and put the name of your repository in `.github/workflows/sharing.yml` if you want the same watch over it.

## Privacy

Everything you enter stays in your browser (IndexedDB) until you share it, and then it is encrypted first (see above). Fonts, D3 and the other libraries are served from this site.

*Leta* in the person panel shows links, and a source is contacted only when you open it. That site then sees the name you search for: in the census search the app has already filled in the person's name, sex and years of birth, and the link carries them; elsewhere you type them yourself. The link does not tell the site which page you came from. There are never links for somebody who counts as living.

For the questions about parents, birth, marriage and children the app also fetches files from `register.släktsagan.se`, made from Riksarkivet's registers by [family-saga-register-files](https://github.com/godvig/family-saga-register-files):

- No name is sent. The app fetches a whole file with many people, for a parish and 25 years or for a group of names, and searches in it in the browser. GitHub, which serves the files, sees the IP address and which files are fetched. Several files together can narrow down which family it is about, so the app takes one at a time and stops when a record fits well. Children and weddings are looked for in the file with the person's own name, never by the partner's.
- Never for somebody who counts as living, and never by the name of a parent who does. `planSearch` in `src/app/registers.js` decides what is fetched and refuses both. Never in the example, and never for somebody with a read link.
- By itself, when a person is opened, only if the registers cover the place and the years, and at most 200 kB for each person and search. Anything more waits for a button that says how much. The list of parishes and files is fetched the first time it is needed, not at start.
- Names spelt nearly the same are searched only when somebody presses the button. That reads a list of all the names and then the files that the near ones are in, at most 2 MB for a press; what is left takes another, with the size on the button.
- *Sök själv när jag öppnar en person* in the settings turns that off. Then nothing is fetched until the button is pressed.
- What has been fetched is kept in memory until the page is closed. The service worker leaves that host alone. The app never asks Riksarkivet's own servers; a link to a page in a church book opens there when you click it.

The only other request to a third party is an anonymous visit count on the presentation page, sent to [GoatCounter](https://www.goatcounter.com) (`src/app/stats.js`):

- It counts only that someone opened the presentation page (path `/`) or the example from a link (path `/exempel`), on släktsagan.se, without an archive in that browser.
- It never counts inside the app, share links (`#visa-…`, `#dela-…`, `?p=`) or anyone who already has an archive.
- It sends the fixed path, the referring site's origin and GoatCounter's bot flag. It never sends the address's query or fragment, names, ids or anything from a family tree.
- No cookie, no local storage, no script from GoatCounter. Set `statsEndpoint` to `''` in `src/config.js` to turn it off in a fork.

## Roadmap

Done recently: a family book as PDF, undo/redo for every change, a reminder before leaving with unpublished changes, photos dropped straight onto tree cards, backup reminders, GEDCOM import, Swedish source citations, a presentation page for first-time visitors, questions and comments per person, browser tests in CI, the app split into ES modules, a locked tree that grows to include whoever you pick, "On this day", encrypted sharing with publish and merge, version history, photo storage with thumbnails, voice memories, animated tree, kinship path in the tree, archive in IndexedDB, self-hosted fonts, phone layout, installable offline app (PWA).

**Next:** transcription of voice memories, English UI.

## License

[AGPL-3.0](LICENSE) © Adam Englund. You can use, study and modify Släktsagan freely. If you run a modified version as a network service, you must share your source code too.

Fonts: [Fraunces](https://github.com/undercasetype/Fraunces) and [IBM Plex Sans](https://github.com/IBM/plex), both under the SIL Open Font License 1.1 (see `fonts/`). Map data: [Natural Earth](https://www.naturalearthdata.com) (public domain) via [world-atlas](https://github.com/topojson/world-atlas). The portraits in `examples/portraits/` are not covered by the AGPL: each has its own terms and source, listed in [`portraits.json`](examples/portraits/portraits.json). The royal houses example is compiled from public historical sources (Svenskt biografiskt lexikon, Svenskt kvinnobiografiskt lexikon, the Royal Court and the Royal Palaces). Swedish dates before 1753 follow the Julian calendar that Sweden used until then; living people are marked as living, so they stay private in shared trees.
