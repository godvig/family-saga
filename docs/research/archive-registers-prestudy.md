# Riksarkivet's registers in Släktsagan: a prestudy

Written 2026-12-25. Nothing described here is built. The question is how the app should reach Riksarkivet's registers of births, marriages and deaths, so that it can find people in them and add them to the tree:

- **A, the middleman:** the app asks Riksarkivet's search API through our Edge Function on the branch `feat/archive-search`.
- **B, files:** the registers are split into small static files. The browser fetches the right one and searches it.
- **C, a database:** the registers are loaded into a table of our own, which the app asks through a server.

Every section says what its statements rest on:

- **Measured:** counted or timed by the scripts in `scripts/research/`, in the register files or in answers from the API.
- **Documented:** read in the linked source on 2026-12-25.
- **Assumed:** neither of these. Section 15 lists all assumptions.

The registers are about real people. This report has counts, sizes and shares only, and any name in it is made up.

## 1. The answer in short

**Recommendation.** Take B: 11,120 small files, 272 MB in all, which the browser fetches one at a time and searches itself, so that no name leaves it. Publish them with GitHub Pages from a repository of their own, built from Riksarkivet's files by an Action, so that the data never enters git and no new company sees the visitors. Leave A and C aside: the API has no deaths and adds only 14,897 later births, and a database finds nothing that the files do not.

| | A, as the branch asks | B, one file at a time | C |
|---|---|---|---|
| Records | 1,692,316 births and marriages | 2,560,614 births, marriages and deaths | as B |
| The right birth comes first when the tree has it as the book does | 71 % | 100 % | 100 % |
| … with one name misspelt | 39 % | 97 % | 97 % |
| … when only name, date of birth and parish are known | 24 % | 100 % | 100 % |
| Fetched for one search by name | about 30 kB | one file, typically 20 to 76 kB, at most 621 kB | a few kB |
| What leaves the browser, besides the IP address | names and years, to us and to Riksarkivet | which file is fetched, to GitHub, which already serves the app | names and years, to us |
| To keep running | a function open to anyone, against a beta API | nothing, until Riksarkivet publishes again | a server with 645 MB of database |

(C's shares are those of a search through whole years, which stands in for a database that tolerates misspelling. See section 8.)

One limit weighs more than the choice between the three. The registers hold parts of six counties, seven for the deaths, and about 8 % of all births in Sweden 1750–1899. Most people in most trees are not there. The app has to say where it has looked, and should not search at all where the registers do not reach.

## 2. Method

| Script in `scripts/research/` | What it does | Run with |
|---|---|---|
| `fetch.mjs` | Downloads the files to `private/registers/`, notes size, ETag, Last-Modified and sha256, unpacks them. Run again, it tells whether Riksarkivet has changed them. | `node scripts/research/fetch.mjs` |
| `measure-files.mjs` | Sections 3 and 13: size, shape, coverage, empty fields, spellings, doubles, bytes per row | `node --max-old-space-size=3500 scripts/research/measure-files.mjs` |
| `coverage.mjs` | Section 3: the share of all births, marriages and deaths in Sweden | `node scripts/research/coverage.mjs` |
| `probe-api.mjs` | Section 4: the search API beside the files | `node --max-old-space-size=3000 scripts/research/probe-api.mjs` |
| `split-files.mjs` | Section 5: five ways to split the data, and five searches in each | `node --max-old-space-size=4500 scripts/research/split-files.mjs --keep` |
| `browser-time.mjs` | Section 5: times in Chromium | `node scripts/research/browser-time.mjs` |
| `score-time.mjs` | Section 5: the time it takes to score a record, by the size of the family tree | `node scripts/research/score-time.mjs` |
| `database-size.mjs` | Section 6: size in PostgreSQL and SQLite | `node --max-old-space-size=3000 scripts/research/database-size.mjs` |
| `accuracy.mjs` | Section 8: how often the right record comes first | `node --max-old-space-size=4500 scripts/research/accuracy.mjs --live` |
| `accuracy-children.mjs` | The end of section 8: how well somebody's children are told from other people's | `node --max-old-space-size=3500 scripts/research/accuracy-children.mjs`, and again with `mother` |
| `measure-seamen.mjs` | Section 14: the register of seamen's houses | `node scripts/research/fetch.mjs seamen && node scripts/research/measure-seamen.mjs` |

`registers.mjs`, `names.mjs` and `api.mjs` are shared by the others. Every script prints counts, sizes and shares, and saves the same as JSON in `private/registers/results/`.

**Tools.** There is no new dependency in `package.json`. Three things are needed beside it. `unzip`, because Node cannot open zip archives by itself. `podman` or `docker`, because only PostgreSQL can tell how large a PostgreSQL database becomes; without either, only SQLite is measured, with the module built into Node. And the Chromium that comes with Playwright, which the repository already uses for its browser tests. Everything was run with Node 26.

**The matching** (`candidateScore`, `archiveQueriesFor`) is read out of `feat/archive-search`, commit 895509e, with `git show`. In a fresh clone, run `git fetch origin feat/archive-search:feat/archive-search` first. With `CORE_REF=main:src/core.js` before a command, the matching that is in the app now is measured instead.

**Rules kept.** The files are in `private/`, which git ignores, and `fetch.mjs` refuses to run if it does not. The API got 35 calls of the 40 allowed, at least 1.5 seconds apart. 15 of them asked for parents' names, taken from Riksarkivet's own file of births. Nothing on sok.riksarkivet.se was opened, not even the page that describes the files, so the lists of fields come from the files themselves, and the licence (CC0) and the date of publication (2024-05-29) from the request for this study. The deployed Supabase project was not touched.

## 3. The files

*Measured.*

| | [Births](https://filer.riksarkivet.se/registerdata/DDS/Fodda/Fodelse_csv.zip) | [Marriages](https://filer.riksarkivet.se/registerdata/DDS/Vigslar/Vigsel_csv.zip) | [Deaths](https://filer.riksarkivet.se/registerdata/DDS/Doda/Doda_csv.zip) |
|---|--:|--:|--:|
| Zip, bytes | 99,624,338 | 20,555,455 | 46,487,203 |
| Unpacked, bytes | 784,356,204 | 161,604,065 | 446,272,807 |
| Files in the zip | 6 | 6 | 7 |
| Records | 1,364,485 | 313,224 | 882,905 |
| Columns | 55 | 50 | 60 |
| Names of parishes (parish codes) | 431 (294) | 400 (364) | 297 (284) |
| Last-Modified, 19 June 2024 GMT | 11:24:53 | 11:27:32 | 11:18:50 |
| ETag | `"5f4e984e3bc2da1:0"` | `"a8f7fdac3bc2da1:0"` | `"cc5c2d763ac2da1:0"` |

```
sha256
births     6f502a97a5549d2277ab4eb7ae9a5712d3c93a2b787b5c9f186600b6abfebf61
marriages  42b526f1905fd3fef24bb0459f0da5f85e7ca74bf2513d7f1d6b3c027c2ca484
deaths     5066a3705032ecda4df0df207fc54baf9f618ef2bbc297de235af1eb55e11c6f
```

The files were changed three weeks after the date of publication. They are text in Windows-1252 with semicolons between the fields, a row of headers and CRLF at the end of lines. Quotation marks are doubled, no field has a line break in it, and an empty field is the word `NULL`. Every record has an id of its own. Three things have to be repaired when they are read: about 1 % of the records have broken characters in a name (UTF-8 read as Windows-1252, or the code of a control character), 71 births and 501 marriages have their columns shifted, and some rows have no usable year (40 births, 8 marriages and 2,949 deaths).

### Where and when

| County | Births | Marriages | Deaths |
|---|---|---|---|
| Blekinge | 232,211 in 32 parishes, 1688–1898 | 34,561 in 25, 1689–1925 | 159,386 in 29, 1591–1920 |
| Gotland | – | 36,307 in 117, 1658–1860 | 17,384 in 1, 1600–1860 |
| Halland | 3,424 in 1, 1688–1766 | – | 2,979 in 1, 1688–1766 |
| Jämtland | 162,290 in 189, 1632–1894 | 40,223 in 65, 1636–1905 | 79,481 in 65, 1642–1886 |
| Kristianstad | 407,822 in 97, 1646–1914 | 91,896 in 97, 1647–1929 | 292,024 in 96, 1647–1951 |
| Malmöhus | 412,050 in 88, 1646–1914 | 69,098 in 69, 1646–1929 | 221,848 in 77, 1646–1937 |
| Västernorrland | 146,688 in 24, 1687–1914 | 41,139 in 27, 1680–1929 | 109,803 in 28, 1679–1925 |

Three deaths have a year after 1951, presumably mistyped. They are counted, but not in the spans of years.

The shares below are of everyone born, married or dead in Sweden in the decade, from [Statistics Sweden's table of the population since 1749](https://www.statistikdatabasen.scb.se/goto/sv/ssd/BefUtvKon1749). They are a little high, since the files also have stillborn children and events recorded twice.

| Decade | Births | share | Marriages | share | Deaths | share |
|---|--:|--:|--:|--:|--:|--:|
| 1590s–1640s | 993 | | 280 | | 645 | |
| 1650s | 2,316 | | 466 | | 1,741 | |
| 1660s | 2,423 | | 625 | | 1,574 | |
| 1670s | 2,105 | | 532 | | 2,412 | |
| 1680s | 3,293 | | 1,235 | | 1,861 | |
| 1690s | 15,544 | | 4,794 | | 13,344 | |
| 1700s | 18,305 | | 5,185 | | 13,724 | |
| 1710s | 18,443 | | 5,880 | | 19,461 | |
| 1720s | 22,305 | | 5,548 | | 14,735 | |
| 1730s | 24,830 | | 7,266 | | 17,998 | |
| 1740s | 25,944 | | 8,706 | | 22,583 | |
| 1750s | 32,392 | 4.9 % | 9,051 | 5.5 % | 25,152 | 5.0 % |
| 1760s | 33,392 | 4.9 % | 9,678 | 5.7 % | 25,905 | 4.8 % |
| 1770s | 32,687 | 4.9 % | 9,862 | 5.7 % | 27,003 | 4.5 % |
| 1780s | 38,649 | 5.5 % | 10,763 | 6.3 % | 32,709 | 5.6 % |
| 1790s | 44,369 | 5.8 % | 13,655 | 7.0 % | 35,748 | 6.3 % |
| 1800s | 46,093 | 6.3 % | 14,107 | 7.4 % | 44,946 | 6.6 % |
| 1810s | 60,008 | 7.3 % | 16,937 | 7.7 % | 44,043 | 6.8 % |
| 1820s | 77,367 | 8.2 % | 18,605 | 8.1 % | 50,447 | 7.8 % |
| 1830s | 83,253 | 8.8 % | 19,495 | 9.1 % | 55,157 | 8.0 % |
| 1840s | 95,195 | 9.4 % | 23,377 | 9.9 % | 54,151 | 8.0 % |
| 1850s | 113,978 | 9.7 % | 28,164 | 10.3 % | 67,112 | 8.5 % |
| 1860s | 141,527 | 10.9 % | 23,915 | 8.8 % | 73,227 | 9.1 % |
| 1870s | 149,913 | 11.3 % | 24,658 | 8.4 % | 73,826 | 9.2 % |
| 1880s | 143,585 | 10.6 % | 24,072 | 8.2 % | 75,482 | 9.5 % |
| 1890s | 86,566 | 6.5 % | 13,876 | 4.8 % | 48,174 | 6.0 % |
| 1900s | 34,309 | 2.5 % | 4,891 | 1.5 % | 17,143 | 2.1 % |
| 1910s | 14,661 | 1.2 % | 5,493 | 1.6 % | 14,903 | 1.8 % |
| 1920s | – | | 2,100 | 0.5 % | 3,117 | 0.4 % |
| 1930s | – | | – | | 903 | 0.1 % |
| 1940s | – | | – | | 650 | 0.1 % |
| 1950s and later | – | | – | | 80 | |
| **1750–1899** | **1,178,974** | **8.2 %** | **260,215** | **7.7 %** | **733,082** | **7.2 %** |

### Empty fields

Share of the records where the field is empty, in per cent.

| | Births | Marriages | Deaths |
|---|---|---|---|
| Date | 0.0 | 0.0 | 0.3 |
| What the date is of (birth or baptism, wedding or banns, death or burial) | 22.3 | 22.3 | 19.2 |
| Parish | 0.0 | 0.5 | 0.0 |
| Given name | child 2.2 | groom 0.1, bride 0.8 | 6.2 |
| Surname | no such field for the child | groom 3.1, bride 1.6 | **42.8** |
| Sex | 3.2 | – | 8.7 |
| Father: given name, surname | 7.5, 9.8 | – | – |
| Mother: given name, surname | 6.4, 9.0 | – | – |
| Relative named: given name, surname, relation | – | – | 50.3, 50.2, 54.7 |
| Age | mother's 35.9 | groom's 57.5, bride's 57.4 | years 37.0, other age 90.8 |
| Home | father's 23.9 | groom's 17.6, bride's 17.0 | 14.2 |
| Occupation | father's 31.8 | groom's 8.7 | 57.4 |
| Civil status | – | – | 37.6 |
| Cause of death | – | – | 42.5 |
| Archive reference | 0.0 | 0.0 | 0.0 |
| Volume | 14.4 | 22.3 | 11.5 |
| Page | 21.0 | 39.3 | 20.1 |
| Image id | 22.7 | 38.0 | 25.1 |

Two of these decide how the search has to work. The births have no surname for the child, so a birth is found through a parent, or through the parish and the date. And two deaths in five have no surname. Of the 882,905 deaths, 309,440 have a given name and a relative but no surname (typically someone's wife or child), and 43,004 have nothing but the relative's name. So deaths have to be looked up by the relative too.

The image id points at the very page for 50.7 % of the births, 38.9 % of the marriages and 48.8 % of the deaths. For another 21 to 25 % it only names the volume.

### As written and normalised

Riksarkivet gives most names twice: as written in the book, and normalised in a field that ends in `_mod`. The table compares the two where both are filled in. "Alike" means that the app's own comparison of names (`foldName`) already sees them as the same, as with Pehr and Per.

| | Both filled | Identical | Only upper and lower case | Alike | The same patronymic, spelt otherwise | Different | Different names, as written → normalised |
|---|--:|--:|--:|--:|--:|--:|--:|
| Birth: child, given name | 97.6 % | 46.0 % | 6.0 % | 14.6 % | – | 33.5 % | 123,363 → 94,042 |
| Birth: father, given name | 90.8 % | 55.2 % | 7.5 % | 14.6 % | – | 22.7 % | 25,104 → 13,284 |
| Birth: father, surname | 88.8 % | 49.2 % | 5.5 % | 10.5 % | 15.9 % | 19.0 % | 51,108 → 28,429 |
| Birth: mother, given name | 93.4 % | 52.4 % | 5.0 % | 8.3 % | – | 34.4 % | 33,539 → 17,135 |
| Birth: mother, surname | 90.6 % | 53.5 % | 7.1 % | 7.1 % | 16.9 % | 15.4 % | 28,857 → 14,309 |
| Marriage: groom, given name | 87.9 % | 53.9 % | 8.4 % | 16.0 % | – | 21.7 % | 15,571 → 8,977 |
| Marriage: groom, surname | 83.4 % | 48.4 % | 6.1 % | 10.7 % | 16.5 % | 18.2 % | 29,062 → 18,009 |
| Marriage: bride, given name | 87.5 % | 51.0 % | 5.3 % | 9.0 % | – | 34.6 % | 19,182 → 10,316 |
| Marriage: bride, surname | 86.3 % | 51.8 % | 7.7 % | 8.0 % | 16.0 % | 16.5 % | 17,093 → 8,640 |
| Death: given name | 91.3 % | 53.4 % | 4.7 % | 12.3 % | – | 29.5 % | 48,426 → 30,738 |
| Death: surname | 54.6 % | 48.8 % | 7.7 % | 8.6 % | 15.8 % | 19.0 % | 41,883 → 27,063 |
| Death: relative, given name | 47.5 % | 61.8 % | 0.7 % | 13.4 % | – | 24.0 % | 14,710 → 5,950 |
| Death: relative, surname | 49.0 % | 53.5 % | 0.2 % | 10.9 % | 14.9 % | 20.5 % | 29,101 → 14,409 |

The normalised names are worth having. They cut the number of different names by 35 to 60 % (24 % for the child's given names), and they lead to another place in the alphabet than the written ones for 30.9 % of the fathers and 40.4 % of the mothers in the births. Nobody knows which of the two spellings a family tree has, so a record has to be findable by both. Section 8 shows what is lost otherwise.

### Records that are there twice

Riksarkivet warns that a parish may be in more than one register. Two records count as the same event here when they have the same full date and the same people, by first given name and surname. For deaths only the dead person's own name can be compared, so that figure is an upper bound.

| | Births | Marriages | Deaths |
|---|--:|--:|--:|
| Records with a full date and names to compare | 1,150,111 | 307,854 | 496,982 |
| Records that repeat another one | 6,817 (0.6 %) | 6,775 (2.2 %) | 10,167 (2.0 %) |
| – in another of the registers | 73 | 2,354 | 1,818 |
| – in another parish of the same register | 4,066 | 1,926 | 4,155 |
| – in another book of the same parish | 1,953 | 1,142 | 743 |
| – in the same book | 725 | 1,353 | 3,451 |
| Parishes that two registers both cover, for some years | 8 | 10 | 3 |
| Records from those parishes and years | 621 | 6,621 | 5,952 |
| – with a twin in the other register | 7 | 2,819 | 2,555 |

So the warning holds for marriages and deaths in a few parishes, and hardly at all for births. The app should show such records as one hit with two sources.

### The fields the app needs

| | To search and match | To show and cite |
|---|---|---|
| Births | date and what it is of, parish, child's given name, sex, father's and mother's given names and surnames | id, home, father's occupation, mother's age, stillborn, volume, page, image |
| Marriages | date and what it is of, parish, given name, surname and age of groom and bride | id, both homes, groom's occupation, volume, page, image |
| Deaths | date and what it is of, parish, given name, surname, sex, age, the relative's given name, surname and relation | id, civil status, home, occupation, volume, page, image |

To these come the normalised names, but only where `foldName` does not already see them as the same. The volume is a number that points into a list of volumes (1,517, 1,205 and 1,153 of them), since archive reference and volume are repeated on every row. Left out are godparents, notes, legitimacy, and the cause of death, which section 13 takes up.

| Bytes per row (with gzip) | Births | Marriages | Deaths |
|---|--:|--:|--:|
| All fields, as in the files | 575 | 516 | 505 |
| To match | 62 (11.9) | 61 (14.1) | 49 (10.8) |
| … and normalised names | 80 (15.4) | 75 (17.1) | 60 (13.0) |
| … and to show and cite | 116 (23.8) | 119 (27.9) | 93 (20.2) |
| In all, with every field above | 158 MB (32.4) | 37 MB (8.7) | 82 MB (17.8) |

## 4. The search API beside the files

*Measured, with 35 calls to `https://data.riksarkivet.se/api/records`.*

| | In the files | In the API |
|---|--:|--:|
| Births to 1914, and without a year | 1,364,485 | 1,364,483 |
| Births from 1915 (the latest from 1926) | 0 | **14,897** |
| Marriages | 313,224 | 312,936 |
| Marriages from 1930 | 0 | 0 |
| Deaths | **882,905** | **0** |

- **Only in the API:** 14,897 births 1915–1926, of which 9,409 in Västernorrland, 5,335 in Skåne and 153 without a place. Whether they were added after the files were made, or left out of them on purpose, cannot be seen. Up to 1914 nothing points to records added since: 220 of the 246 parishes with the same name in both have exactly the same number of births, and 271 of 315 the same number of marriages.
- **Only in the files:** all deaths, and 288 marriages. The API still had no deaths on 2026-12-25.
- **Counties:** the same ones in both.
- **The ids can be linked.** The API's id is the text `Fodelse_` or `Vigsel_` and the file's Postid, written in base 62. All 682 records before 1915 in the saved answers were found in the files that way, each with the same date. The five from 1915 on were not in the files. So a record from the files can be given its address at Riksarkivet, `https://data.riksarkivet.se/register/<id>`, without any call (`recordId` in `registers.mjs`).
- **What a record has.** That address answers with data (JSON), also to a browser, so it is not a page to send people to. It has the note, the godparents, the archive and the register, which the files have too, and for some records an image manifest for the whole volume. The files instead have the image of the very page for about half the records, and the app already makes a link from such an id. The list of hits from a search has only date, names and parish.
- **How names are matched.** Every word asked for has to be among the names on the record, as written or normalised. Upper and lower case do not matter, å and a are different letters, and a misspelt word finds nothing. In 16 of 20 searches the API gave exactly as many hits as the same rule gives in the files. In the other four it found more, at the widest 365 hits where the files have 24, so it knows some variants of names that the normalised fields do not have.
- **Within a parish.** With `place` and the name of a parish the API searches in that parish only: 29 hits, and 29 in the file.
- **The answers.** 40 to 465 ms, median 249. There is no `Access-Control-Allow-Origin`, so a browser may not read them, and no header that tells of a limit.

*Documented.* The API is ["a beta version. Major development will be made during 2027 and breaking changes may occur"](https://github.com/Riksarkivet/dataplattform/wiki/Search-API). That Riksarkivet advises against using it in production comes from the request for this study. It is not said on the pages read. Riksarkivet's service for harvesting whole collections, [OAI-PMH](https://github.com/Riksarkivet/dataplattform/wiki/OAI-PMH), is described as being for descriptions of archives, not for these registers.

## 5. Alternative B: files

*Measured, unless something else is said. The rows have every field in section 3, normalised names included.*

### Five ways to split

- **Parish:** one file for each register and parish.
- **Parish and period:** the same, in periods of 25 years.
- **Name:** one file for each group of names, for each person a record can be looked up by: father and mother, groom and bride, the dead person and the relative. A name is its first given name and its surname. For a patronymic only the father's name counts, so Olsson, Olofsson and Olofsdotter end up together. A hash of the name decides which of 1,024 files (512 for marriages) it is in. A record is filed under the name as written, and once more under the normalised name when that leads elsewhere.
- **Index and parish:** the parish files, and small files that say in which parish and year a name occurs.
- **Year:** one file for each year; for deaths, for each estimated year of birth.

On top there are seven small files: the parishes with the years they cover and the volumes (26 kB with gzip), and six lists of all names, for finding near spellings (174 to 365 kB each).

| | Files | In all: plain / gzip / brotli | Median file | Largest file |
|---|--:|---|---|---|
| Parish | 942 | 260 / 58.5 / 48.0 MB | 143 / 33 / 29 kB | 5.5 / 1.5 / 1.1 MB |
| Parish and period | 5,993 | 260 / 62.1 / 52.5 MB | 20 / 5.4 / 4.7 kB | 2.3 MB / 643 / 453 kB |
| Name | 5,120 | 688 / 208.6 / 174.3 MB | 84 / 28 / 24 kB | 2.4 MB / 621 / 462 kB |
| Index and parish | 1,582 | 304 / 75.9 / 60.8 MB | 81 / 27 / 21 kB | 5.5 / 1.5 / 1.1 MB |
| Year | 970 | 278 / 88.3 / 69.4 MB | 168 / 54 / 45 kB | 9.8 / 2.8 / 2.0 MB |
| **Name, parish and period, and the top files** | **11,120** | **953 / 272.3 / 227.9 MB** | 47 / 14 / 12 kB | 2.4 MB / 643 / 462 kB |

### Five searches

For each search 300 records were drawn at random. The table has the number of files and the bytes with gzip: median / 95th percentile / largest. With brotli the bytes are 12 to 31 % fewer.

| | Records that fit | Parish | Parish and period | Name | Index and parish | Year |
|---|---|---|---|---|---|---|
| 1. A birth, parish and year known | 168 / 1,177 / 3,050 | 1 file<br>177 / 730 kB / 1.5 MB | **1 / 2 / 2 files<br>29 / 337 kB / 1.1 MB** | not possible | as parish | 3 files<br>0.96 / 1.8 / 1.9 MB |
| 2. A birth, the child's given name, about the year and the father's name known | 19 / 841 / 1,208 | 216 / 270 / 271<br>28 / 31 / 31 MB | 277 / 554 / 554<br>5.4 / 17 / 17 MB | **1 file<br>76 / 513 / 621 kB** | 9 / 161 / 187<br>2.2 / 23 / 26 MB | 7 files<br>2.1 / 4.1 / 4.1 MB |
| 3. The children of a person, name and about the years known | 121 / 3,155 / 7,538 | 265 / 288 / 289<br>31 / 32 / 32 MB | 554 / 782 / 782<br>13 / 22 / 22 MB | **1 file<br>73 / 477 / 621 kB** | 27 / 221 / 260<br>5.4 / 29 / 31 MB | 31 / 45 / 45<br>13 / 22 / 24 MB |
| 4. A marriage, both names known but no place | 1 / 3 / 16 | 293 / 353 / 354<br>7.7 / 8.7 / 8.7 MB | 576 / 949 / 949<br>3.6 / 5.5 / 5.5 MB | **1 file<br>43 / 160 / 198 kB** | 3 / 22 / 92<br>0.12 / 1.3 / 3.9 MB | 40 files<br>2.8 / 4.1 / 4.2 MB |
| 5. A death, name and about the year of birth known | 3 / 78 / 192 | 278 / 282 / 282<br>17 / 18 / 18 MB | 961 / 1,287 / 1,287<br>12 / 15 / 15 MB | **1 file<br>33 / 107 / 239 kB** | 24 / 197 / 270<br>2.2 / 15 / 17 MB | 8 files<br>3.6 / 3.9 / 3.9 MB |
| 5b. The same for a dead person without a surname, by the relative | 5 / 171 / 298 | 273 / 282 / 282<br>17 / 18 / 18 MB | 754 / 1,227 / 1,287<br>8.4 / 15 / 15 MB | **1 file<br>20 / 156 / 163 kB** | 12 / 197 / 222<br>1.4 / 15 / 16 MB | 8 files<br>3.6 / 3.9 / 3.9 MB |

Files by name answer every search but the first with a single file, and files by parish and period answer the first. No other way comes near. The price is that each record is there several times, which is why the two together take 272 MB instead of 62.

On average the four searches by name fetch 149, 138, 60 and 43 kB, so looking up one person in every way costs about 0.4 MB. A file is of use more than once: a father's file holds the births of all his children. Calculated from that, a tree of 200 people costs about 42 MB: 100 files for the fathers and 100 for the mothers (138 kB each), 100 for the marriages and 200 for the deaths.

### Times in a browser

Chromium 159, the median of five runs, with 500 made-up people in the tree. "Slow 4G" is the setting in Chrome's developer tools: 1.6 Mbit/s, of which it lets nine tenths through, and 562 ms before every answer. The processor was slowed down four times as well. The files were served from the same computer, so the first contact with a real server comes on top: about three round trips, 1.7 seconds on slow 4G (calculated).

| | Files, with gzip | Rows read, scored | Full speed | Slow 4G (of which fetching) |
|---|---|---|--:|--:|
| **Heaviest: the children of a father with the most common name** | 1, 621 kB | 20,318, 6,713 | 1.1 s | **6.9 s** (4.1) |
| The same, with nobody else in the tree | 1, 621 kB | 20,318, 6,713 | 0.3 s | 4.6 s (4.1) |
| **Heaviest: a birth, with the father's, the mother's and the parish's files at once** | 4, 2.2 MB | 65,952, 8,930 | 1.7 s | **17.8 s** (12.7) |
| The children of a father, typical | 1, 164 kB | 5,312, 1,273 | 0.1 s | 2.1 s (1.5) |
| A birth, the same three kinds of file, typical | 3, 264 kB | 8,531, 359 | 0.05 s | 2.3 s (2.1) |
| A birth, near spellings of both parents, typical | 5, 921 kB | 9,877, 3 | 0.04 s | 6.4 s (6.3) |
| A birth, seven whole years, the fullest | 7, 4.1 MB | 106,576, 3,091 | 0.8 s | 26.5 s (23.6) |

Unpacking takes about 0.2 seconds at most, so gzip costs next to nothing. The difference between the first two rows is one fault in the matching: `candidateScore` works out who is whose child in the whole tree again for every record it scores. One record takes 12 µs to score with nobody else in the tree, about 60 with 500 people and 230 with 2,000. The work has to be done once per search instead. (It is, in the matching that is in the app now: a record takes about 9 µs there, whatever the size of the tree.)

*Documented.* Browsers unpack gzip themselves with [`DecompressionStream`](https://developer.mozilla.org/en-US/docs/Web/API/DecompressionStream/DecompressionStream) since Chrome 80, Firefox 113 and Safari 16.4. Chrome cannot do it with brotli, so the files should be gzip.

### Where the files can live

*Documented, except the rows marked "measured".*

| | The app's own repository | A repository of its own, with GitHub Pages | Cloudflare Workers static assets, or Pages | Cloudflare R2 |
|---|---|---|---|---|
| Room | [1 GB for the published site](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) | the same | [20,000 files of 25 MiB each](https://developers.cloudflare.com/workers/platform/limits/#static-assets) for free, 100,000 when paying | [10 GB for free](https://developers.cloudflare.com/r2/pricing/), then $0.0185 per GB and month from 2027 |
| 11,120 files, 272 MB | fits | fits | fits | fits |
| Traffic | a soft limit of 100 GB a month, shared with the app | a soft limit of 100 GB a month | [free and unlimited](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) | free; 10 million reads a month included |
| Building | a soft limit of 10 builds an hour | that limit does not apply to an Action of our own; publishing may take at most 10 minutes | 500 builds a month with [Pages](https://developers.cloudflare.com/pages/platform/limits/) | – |
| In git | everything, since the site is published straight from `main`: each new version adds up to 272 MB for good | nothing, if an Action builds and publishes | nothing | nothing |
| May the app read them? | same address | yes, Pages sends `Access-Control-Allow-Origin: *` (measured) | Pages [sends it too](https://developers.cloudflare.com/pages/configuration/serving-pages/), Workers needs a rule | needs a rule and [a domain of its own](https://developers.cloudflare.com/r2/buckets/public-buckets/) |
| Who sees the visitor | GitHub, as today | GitHub, as today | Cloudflare too | Cloudflare too |

GitHub [recommends](https://docs.github.com/en/repositories/working-with-files/managing-large-files/about-large-files-on-github) repositories under 1 GB, blocks files over 100 MiB, and wants [generated files kept outside git and at most 3,000 entries in a folder](https://docs.github.com/en/repositories/creating-and-managing-repositories/repository-limits). 272 MB of compressed files in the app's own repository would go against that, and every clone would have to carry them. A repository of its own, where an Action fetches, builds and publishes, has none of it in git. (An Action could add the files to the app's own site as well, but then every small release of the app would publish all of them again, and the service worker would store them, as described below.)

A soft limit of 100 GB a month is enough for some 250,000 people looked up one by one, or some 2,300 whole trees of 200 (calculated). A site over the limit may be stopped, or GitHub may write and suggest another solution. Cloudflare has no such limit and is the way out if the app grows that far. If the files have an address of their own under släktsagan.se, such as `register.släktsagan.se`, moving them later needs no change in the app.

*Measured, on a public site with GitHub Pages:* a file ending in `.gz` is sent as it is, with the type `application/gzip` and no `Content-Encoding`, so the app unpacks it itself, as in the times above. It may be reused for ten minutes (`max-age=600`), after which the browser asks whether it has changed.

### The service worker and offline use

*Read in `sw.js`, not changed.* Every file from the app's own address is stored in the app's cache and fetched again in the background each time it is used, and every new release throws away all caches but its own. Registers on the app's address would therefore fill that cache, cost double traffic, and disappear with each release. Files from another address are left to the browser, so with a repository of its own nothing in `sw.js` has to change.

Searching then needs a connection, as sharing does. What has been added to the tree is in the tree and works offline as before. If somebody asks to search offline, for one parish on a trip to its archive for instance, the app could keep chosen files in a cache of its own. That takes one line in `sw.js`, so that releases leave it alone.

### What fetching a file gives away

The names stay in the browser, but whoever serves the files sees the IP address and which file is fetched. GitHub [logs the IP address](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages) of everyone who visits a Pages site, the app's own included (documented). A few things follow, measured in the birth register:

- One file by name holds a median of 132 different fathers' names, or 114 mothers', and never fewer than 83. So one file says little about who is looked for.
- The father's and the mother's files together fit a median of only 2 couples in the register, 5 at the 95th percentile and 10 at most. Someone who saw both, and wanted to, could work out the family.
- A file for a parish and period says which parish and which 25 years.
- When nothing likely turns up, the app goes on from the father's file to the mother's and the parish's. So most is given away about families that are not in the registers.

These are reasons to fetch one file at a time, to stop when the record is found, and not to search at all where the registers do not reach. When the tree has the parents' names right, the father's file is enough. They are also a reason not to write "nobody can see who you are looking for" in the app.

## 6. Alternative C: a database of our own

*Measured, with the same rows and an index for each way in: names with year, parish with year, id.*

| | Births | Marriages | Deaths | In all |
|---|--:|--:|--:|--:|
| PostgreSQL 17: table + indexes | 246 + 113 MB | 58 + 32 MB | 131 + 65 MB | **645 MB** |
| … with trigram indexes, for misspelt names | + 74 MB | + 23 MB | + 19 MB | **761 MB** |
| SQLite: table + indexes | 213 + 119 MB | 51 + 28 MB | 110 + 61 MB | **581 MB** |

*Documented.*

| | Holds | Costs |
|---|---|---|
| [Supabase Free](https://supabase.com/pricing) | 500 MB of database, 5 GB of traffic, 500,000 function calls a month | $0. **Too small.** The [500 MB are counted over all projects in the organisation](https://supabase.com/docs/guides/platform/database-size), and above them every request can be refused with status 402, which would stop the sharing of trees too. |
| Supabase Pro | 8 GB of disk, then $0.125 per GB; 250 GB of traffic; 2 million function calls | from $25 a month |
| [Cloudflare D1, free](https://developers.cloudflare.com/d1/platform/limits/) | 500 MB per database, 5 GB in all | $0. The registers have to be split over two databases, such as births and marriages (411 MB) and deaths (171 MB). [100,000 written rows a day](https://developers.cloudflare.com/d1/platform/pricing/) are included, and loading writes 13.8 million, indexes counted: 138 days. |
| Cloudflare D1, paid | 10 GB per database, 5 GB and 50 million written rows a month included | from $5 a month |

**What it means to run.** Loading needs an import with the owner's key, and a table that is swapped for the old one when Riksarkivet publishes again, with room for both meanwhile. The server is open to anyone, so it needs limits on how much one caller may ask, and someone who watches it. The names asked for arrive at our server. The function can leave them out of its own log, but the database and the platform have logs of their own, which then have to be checked and set as well. And the rule that living people are not searched for has to be kept in two places.

**What it would give.** A small answer even for the most common names, and a search that tolerates misspelling across the whole register. Section 8 shows that the second gives no more right answers than the files do, and more wrong ones.

## 7. Alternative A: the middleman

What it would take to use it today, from the branch and its README:

| | State |
|---|---|
| CORS for släktsagan.se | Done: `https://xn--slktsagan-w2a.se` is allowed. |
| The branch | Two commits from November, not pushed. It conflicts with main in `src/core.js`. |
| A limit on use | Missing, for each caller and in all. The function is open to anyone who knows its address, and every call goes on to Riksarkivet from our address, so a script could get that address blocked. |
| An alert when use is unusual | Missing |
| Contact with Riksarkivet about the volume | Missing. They log every call, according to the README. |
| A test of the function under Deno | Missing |
| Information to the user | Missing: that names and years are sent to our function in Supabase and on to Riksarkivet, which logs them |
| Something to see in the app | Missing: the branch has the function and the matching, but no view |
| The address in the User-Agent | Names the repository's old address |

**It asks for too little.** For a birth the branch asks for the father's name and a span of years. In 37 % of the cases that gives more than the 50 hits of one page, and in 25 % more than the 200 that the function allows. For a person without parents in the tree it asks for the person's own full name, but the births have no surname for the child. Better questions would raise the share of right answers from 71 % to 99 %, at up to six calls for each person (section 8).

**Beta.** The API is announced to change during 2027, so what is built on it now has to be built again. A is therefore the least work today and the most uncertain work over time. It also leaves out the deaths, which often tell more than the other two registers.

## 8. How often the right record is found

*Measured.* 300 births were drawn at random and each was made into a person in a small tree: given name, "ca" and the year, the parents' names, the parish. (96.4 % of the births have enough for that.) The person was then searched for with `candidateScore` from the branch, first with everything right and then with worse information. The score goes to 100, and from 70 the app calls a hit likely.

- **A, as the branch asks:** the father's name and three years either way, one page of 50 hits.
- **A, better questions:** up to six calls, the next one only when nothing likely has turned up: the child and the father, the child and the mother, the father alone, the mother alone, all three given names, and the child within the parish.
- **B, parish** and **B, father:** only that file, with names as written. When the book has no father, the mother's file takes the place of the father's.
- **B, one file at a time:** the father's file, the mother's, the parish and period, and last the files with names at most one letter away. The next one only when nothing likely has turned up. Both spellings are used, to find the file and to score.
- **Whole years:** every record in the seven years. It stands in for C with a search that tolerates misspelling, and for a B without files by name.

The API's answers are worked out from the files with the rule in section 4. When there are more hits than fit on the page, their order is taken to be random. As a check, 15 of the searches were made for real: 11 gave the same number of hits and 4 gave more, and the right record was on the first page in 8 of them, where 8.7 were expected.

**The right record comes first (among the first five), per cent**

| What the tree has | A, as the branch asks | A, better questions | B, parish | B, father | **B, one file at a time** | Whole years |
|---|--:|--:|--:|--:|--:|--:|
| Everything as in the book | 71 (71) | 99 (99) | 100 (100) | 100 (100) | **100 (100)** | 100 (100) |
| Riksarkivet's normalised spelling | 55 (61) | 82 (90) | 85 (92) | 55 (59) | **100 (100)** | 100 (100) |
| One name misspelt | 39 (40) | 96 (97) | 98 (99) | 72 (73) | **97 (99)** | 97 (99) |
| The child and both surnames misspelt | 2 (2) | 23 (23) | 89 (97) | 50 (52) | **87 (96)** | 83 (92) |
| The year two off | 70 (72) | 96 (100) | 95 (100) | 98 (100) | **96 (100)** | 95 (100) |
| Parish unknown | 71 (72) | 99 (100) | – | 99 (100) | **98 (100)** | 97 (100) |
| Three names misspelt, the year two off, parish unknown | 3 (3) | 19 (21) | – | 43 (50) | **69 (82)** | 57 (76) |
| No parents in the tree; name, date and parish right | 24 (24) | 97 (97) | 100 (100) | – | **100 (100)** | 100 (100) |
| No parents in the tree; name, year and parish right | 19 (19) | 76 (87) | 80 (97) | – | **79 (96)** | 79 (96) |

**How often a hit is called likely, and wrongly, per cent.** The first figure is how often the right record gets 70 or more. The second is how often some *other* record does when the person's own parish is taken out of the register, that is, how often the app would point at the wrong person for someone who is not there.

| What the tree has | A, as the branch asks | A, better questions | **B, one file at a time** | Whole years |
|---|--:|--:|--:|--:|
| Everything as in the book | 71 / 0 | 99 / 12 | **100 / 4** | 100 / 15 |
| Riksarkivet's normalised spelling | 41 / 1 | 67 / 10 | **100 / 7** | 100 / 22 |
| One name misspelt | 38 / 0 | 91 / 7 | **93 / 2** | 93 / 12 |
| The child and both surnames misspelt | 1 / 0 | 22 / 3 | **71 / 2** | 71 / 7 |
| The year two off | 59 / 1 | 85 / 14 | **86 / 4** | 86 / 18 |
| Parish unknown | 59 / 1 | 85 / 12 | **86 / 5** | 86 / 19 |
| Three names misspelt, the year two off, parish unknown | 1 / 0 | 13 / 2 | **14 / 2** | 15 / 12 |
| No parents in the tree; name, date and parish right | 24 / 0 | 97 / 0 | **100 / 0** | 100 / 0 |
| No parents in the tree; name, year and parish right | 2 / 0 | 62 / 0 | **69 / 0** | 69 / 0 |

With 300 people a share is good to about ±2 points near 97 %, ±4 near 86 % and ±6 near 50 %.

What the tables say:

- **Both spellings are needed.** With only the names as written, the father's file finds the right record for 55 % of those whose tree has the normalised spelling, and 100 % with both.
- **More to choose from is not better.** Whole years find no more than one file at a time does, and call the wrong person likely three to six times as often. The same would hold for a database with a tolerant search.
- **The first file is usually enough.** With everything right the search stops after the father's file. With one name misspelt it stops there for 70 %, after the mother's for 23 %, after the parish for 4 %, and needs near spellings for 3 %. Near spellings fetch a median of 6 to 11 files and at most 60.
- **A likely hit is not a sure one.** About 8 of 100 people from all over Sweden are in the registers. Of the other 92, a search points at someone else for about 4 %. So of the likely hits in such a tree some three in ten would be wrong, if the app did not first check that the registers cover the parish. (Calculated, and rather high: names from the registers' own parts of the country are more alike than names from all of Sweden.)
- **At the edge of the tree the date decides.** To find somebody's parents the app needs the parish and the full date. With only the year, the right record is among the first five for 96 %, but the user has to choose.

These are best cases, since each person was made from the record that is searched for. A real tree has other faults. Marriages and deaths were not tested, and `candidateScore` cannot score deaths yet.

### Since the study: the matching in the app

*Measured on 2026-12-25, with the same files and the same 300 people.* The tables above are about the matching as it was on the branch. The one in `src/core.js` has the six changes of section 11, and corrections for the faults that tests, a review and the measurements below brought to light.

**A person's own birth, before → now, per cent.** The first figure of each pair is the one above, for "B, one file at a time".

| What the tree has | The right record comes first | It is called likely | Somebody else is, when it is missing |
|---|--:|--:|--:|
| Everything as in the book | 100 → 100 | 100 → 100 | 4 → 0 |
| Riksarkivet's normalised spelling | 100 → 100 | 100 → 100 | 7 → 0 |
| One name misspelt | 97 → 98 | 93 → 93 | 2 → 0 |
| The child and both surnames misspelt | 87 → 88 | 71 → 68 | 2 → 0 |
| The year two off | 96 → 97 | 86 → 86 | 4 → 0 |
| Parish unknown | 98 → 98 | 86 → 86 | 5 → 5 |
| Three names misspelt, the year two off, parish unknown | 69 → 69 | 14 → 13 | 2 → 1 |
| No parents in the tree; name, date and parish right | 100 → 100 | 100 → 100 | 0 → 0 |
| No parents in the tree; name, year and parish right | 79 → 87 | 69 → 69 | 0 → 0 |

The 71 → 68 is the price of telling brothers and sisters apart. A short given name that is misspelt, beside another one, looks like a name that the other side lacks, and such a record is possible at most. Without that rule it is 73, but another birth is then called likely too in 7 % of the searches instead of 5.

**The children of a parent** were not measured in the study. 400 births were drawn, and the parents of each made into a couple in a small tree, born about 30 years earlier and with that one child and its parish. Every other birth by a father of the same name, in the years when he can have had children, was then scored for him, and the same was done for the mother.

| | Father, before | Father, now | Mother, before | Mother, now |
|---|--:|--:|--:|--:|
| Searches that call the child of another couple likely | 55 % | 4 % | 54 % | 1 % |
| The couple's own children in the parish that are called likely | 86 % | 96 % | 90 % | 98 % |
| Their share of everything called likely | 9 % | 98 % | 12 % | 99 % |
| Possible ones in a search, the median | 78 | 4 | 70 | 4 |
| … and in one search of ten at least | 2,203 | 40 | 1,346 | 33 |

- **Before**, somebody with a common name got other people's children as likely in more than half of the searches. The surname of the other parent was not looked at, and nothing spoke against a record from another parish.
- **Now** most of the few that are left are probably no mistakes. The count takes Stina and Kristina for two women, and Maria for another than Anna Maria, also when the surname is the same.
- **When the tree has no place for the family, or no other parent**, nothing is called likely. The median search for a father's children then has 11 and 7 possible ones.

## 9. Side by side

| | A, the middleman | B, files | C, a database |
|---|---|---|---|
| Births | 1,379,380, to 1926 | 1,364,485, to 1914 | as B |
| Marriages, deaths | 312,936, none | 313,224, 882,905 | as B |
| Right record first: as in the book / one name misspelt / everything worse | 71 / 39 / 3 % as it is, 99 / 96 / 19 % with better questions | 100 / 97 / 69 % | 100 / 97 / 57 % |
| Names leave the browser | yes, to Supabase and Riksarkivet, which logs them | no; the file's number and the IP address do, to GitHub | yes, to our server |
| Fetched for one search | about 30 kB (median of 15 answers), up to six times | 20 to 76 kB typically, 621 kB at most | a few kB (assumed) |
| On slow 4G | a second or two (assumed) | 2 s typically, 7 s for the heaviest file | a second or two (assumed) |
| Offline | no | files already fetched, if we choose to keep them | no |
| Can be misused | yes, and Riksarkivet may block us | only by fetching a lot | yes |
| Cost | $0 up to 500,000 calls a month | $0 up to 100 GB a month | from $25 a month (Supabase) or $5 (D1) |
| Riksarkivet changes something | the API changes in 2027 and searching stops | nothing happens until we rebuild | nothing happens until we load again |
| Work to build | least: limits, alert, view | most in the app: files, search in steps, view | most in all: B's matching, a server, an import, limits |
| Work to run | someone has to watch it | none between rebuilds | someone has to watch it |

## 10. Combinations

**1. Files, and a way on where they end. Recommended.** The app searches the files. When nothing likely turns up, it says which parishes and years it has looked in, taken from the small file at the top, and offers to write that in the research log, which the app already has. For a parish that is not covered it says so without searching.
*What it gives beyond B alone:* an honest "not there" instead of silence, fewer wrong hits and less traffic. *What it costs:* nothing but the texts, since the list of parishes is needed anyway.

**2. Files first, and the API only for what is only there.** For somebody born 1915–1926 whom the app does not count as living, a button asks Riksarkivet through the middleman. A line beside it says that the names are sent.
*What it gives:* 14,897 births more, 1.1 %, in parts of Skåne and Västernorrland. Nothing else has them. *What it costs:* everything in the table in section 7, and a second way through the app for one small group, against an API that is to change. One call for each press keeps the volume low. Not now. It is worth a new look when the new API is out.

**3. Files, and a database for misspelt names.** *What it gives:* nothing that can be measured. Files with near spellings put the right record first for 97 % with one name misspelt and 69 % in the worst case, where whole years reach 97 and 57 %. *What it costs:* all of C.

**4. Files for the app, and the API as an alarm for us. Recommended.** Once a month an Action asks for the headers of the three files, and asks the API how many births, marriages and deaths it has. That is three calls a month, without a name. If anything has changed, it opens an issue.
*What it gives:* we learn when deaths turn up in the API or new files are published, without any user being involved. *What it costs:* a few lines beside the script that is already here.

Asking the API first and using files as a reserve is the worst of both: every name is sent, and fewer are found.

## 11. Recommendation

B, with combinations 1 and 4. The reasons:

1. **It finds the most.** It has all three registers, both spellings, and names that are one letter off.
2. **The names stay in the browser**, which is what the app promises today.
3. **There is nothing to watch.** The files have been the same since June 2024. No function can be misused and no database can fill up, so the sharing of trees is never at risk.
4. **It costs nothing** up to some 2,300 trees a month, and can be moved to Cloudflare if that is not enough.
5. **What is built lasts.** The API is to change in 2027. The files are ours to keep.

The price is the most work inside the app, 272 MB to publish, and that common names take some seconds on a poor connection.

**How much can be automatic.** As much as possible until something is written in the tree:

- When a person's card is opened, the app searches by itself, unless the person counts as living or the registers do not cover the parish and years. It fetches one file at a time.
- Likely hits are shown on the card with the reasons for and against. The user adds one with a press, and both the record and its source are written: volume, page and link to the image.
- A button searches the whole tree, about 42 MB for 200 people.
- Nothing is added by itself. Section 8 tells why: a likely hit can be somebody else.
- What is added is marked *Trolig* until someone has looked at the image.

**What has to be built**, in this order:

1. The repository for the files: the Action, the rules in section 12, and the split as `split-files.mjs` makes it.
2. The matching from the branch, with six changes: both spellings are scored; Olsson and Olofsson count as the same; the tree's parents and children are worked out once per search; a fixed surname such as Andersson no longer counts against a father called Nils; a record from another parish than the tree's is at most "possible"; and near spellings are looked for only when the user asks, or when the parish is covered.
3. The search in the browser, for births: a person's own birth and a person's children. `names.mjs` already runs both in Node and in the browser.
4. Marriages.
5. Deaths, with a scoring of their own that also uses the relative.
6. The search through the whole tree.

The middleman can stay on its branch. Once the matching is on main (step 2), nothing else on it is needed.

## 12. New files from Riksarkivet

**How we notice.** `fetch.mjs` asks for the headers and compares size and ETag with the last time. An Action can do that every month, together with the three counts from the API, and open an issue when something differs. It should be in the app's own repository: GitHub [turns off scheduled jobs in a public repository after 60 days without activity](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule) (documented), and a repository with only data would go quiet.

**How ours are rebuilt.** An Action that the owner starts by hand: fetch, check, split, publish. It stops if a column is missing, if there are fewer records than last time, or if the share of empty fields has jumped. The files go in a folder named after the date, and one small file says which folder is in use, so that nobody gets half of the old and half of the new. Two versions fit within the 1 GB. All five ways of splitting took 12 minutes here with 4.5 GB of memory (measured), and [GitHub's machines](https://docs.github.com/en/actions/reference/runners/github-hosted-runners) for public repositories have 16 GB (documented).

**What it does to a tree.** Nothing. What has been added stays as it was, with the record's id at Riksarkivet in the source, so that it can be found again.

## 13. What the user is told, and what is shown

### Text for "Om Släktsagan"

A proposal in Swedish, for the part "Din släkt, dina uppgifter":

> **Register från Riksarkivet**
> När du öppnar en person kan Släktsagan leta i Riksarkivets register över födda, vigda och döda. Registren täcker delar av Blekinge, Gotland, Halland, Jämtland, Skåne och Västernorrland, mest från 1700- och 1800-talen, så de flesta finns inte där. Uppgifterna är avskrifter och kan vara fel. Jämför alltid med bilden av kyrkboken.
>
> **Namnen stannar hos dig**
> Namnen du söker på skickas inte någonstans. Appen hämtar en liten del av registret och letar i den på din egen enhet. GitHub, som levererar både appen och registret, ser din IP-adress och vilka delar som hämtas. I varje del finns det oftast över hundra olika namn, men den som ser flera delar kan ibland räkna ut vilken familj det gäller. Personer som räknas som levande söker appen aldrig på.
>
> Källa: Riksarkivet, register över födda, vigda och döda (CC0), i versionen från juni 2024.

The text there today says that the app works without a connection. That has to become "utom sökningen i Riksarkivets register". If the middleman is ever used, the text beside that button has to say: "Namnen och årtalen skickas till vår server och vidare till Riksarkivet, som loggar sökningen."

### Should the cause of death be shown?

It is filled in for 57.5 % of the deaths (measured).

**For:** It is often what makes a dead ancestor a person and not a date: an epidemic, an accident, childbirth. It is in the same church book that the source points to, and Riksarkivet has published it. The EU's data protection regulation [does not apply to the dead](https://eur-lex.europa.eu/eli/reg/2016/679/oj) (recital 27, documented). Sweden may have rules of its own for them, which has not been looked into. It can also help to tell two people with the same name apart.

**Against:** It can be suicide, mental illness, an execution or neglect of a child, and the reader may not be prepared. (How often such causes occur was not counted.) It may hint at hereditary disease in people who live. A tree that is shared spreads it to the whole family. The words are old and transcribed by hand, so "slag" or "bröstsjuka" is easily read as something it is not. And the registers reach to 1951, where grandchildren remember.

**A middle way, which is the proposal here:** keep it out of the files for now. Later, show it only on request in a hit ("Visa dödsorsak"), as written and with the year, never for deaths in the last hundred years, and never add it to the tree by itself. It can be put in the files at the next rebuild without changing anything else.

### Living people

By the app's own rule somebody born less than 105 years ago counts as living. The latest births in the files are from 1914, 112 years ago, and those who had married by 1929 are at least as old, so hardly anyone in those two is alive. What remains is the relatives named in the deaths: 880 deaths from 1922 to 1951 name one, and a few of them, children then, may be alive. Those names can be left out when the files are built. The births that only the API has reach 1926, and some of those people may be alive.

## 14. The register of seamen's houses

*Measured.* [The file](https://filer.riksarkivet.se/registerdata/Sj%C3%B6manshus/csv/csv.zip) is a zip of 29,446,537 bytes, 170,691,570 unpacked, last changed 12 September 2022 at 11:41:59 GMT, ETag `"b58d4bab9cc6d81:0"`, sha256 `db79969e5172a45946de334d8ba8dbed02c89440e192d768ab8676645a9be643`. It has the same encoding and separator, but empty fields are empty, there are no normalised names and no county.

| | Voyages (`Liggare.csv`) | Enrolled seamen (`Matrikel.csv`) |
|---|--:|--:|
| Rows, columns | 636,969, 44 | 51,022, 32 |
| People, by name, year and parish of birth | about 249,962 | about 37,125 |
| Entries that repeat another | 50,123 | 8,683 |
| Names of seamen's houses | 805, of which 63 hold 99 % of the rows | 33 |
| Parishes of birth | 4,106 | 1,608 |
| Decades | 1750s–1940s, most 1870s–1930s | 1750s–1930s, most 1870s–1920s |
| Empty: date of birth, parish of birth, home parish | 31.2, 43.6, 29.7 % | 10.0, 3.0, 8.4 % |
| Empty: house, page | 25.4, 30.7 % | 0.0, 22.0 % |
| Empty: father, mother | no such field | 39.6, 46.5 % |
| Latest year of birth | 1911 | 1911 |
| Bytes per row: all fields / those needed (gzip) | 251 / 101 (20.8) | 213 / 132 (30.7) |
| In all, those needed (gzip) | 64 MB (13.2) | 7 MB (1.6) |

It covers the whole coast, not six counties. By the code of the parish of birth, which 43 % of the voyages lack, most were made by people from Västernorrland (58,031), Kalmar (43,061), Gotland (37,911) and Gävleborg (30,971), and 38,347 by people from parishes with code 30, which are mostly in Finland. That makes it a good fourth register, small enough for the same kind of files. It needs a matching of its own, since a seaman is known by name, date and parish of birth, and seldom by his parents.

## 15. What was not measured, and what is assumed

**Not measured**

- How often marriages and deaths are matched right. (Children looked for by a parent have been measured since: see the end of section 8.)
- Real family trees, with the faults that real trees have.
- Real phones, real mobile networks, Safari and Firefox.
- Publishing 11,120 files with GitHub Pages, which has to be done within 10 minutes.
- What the API does under load, and where its limits are.
- Whether the births from 1915 on were added after the files were made.
- What Riksarkivet writes about the files on sok.riksarkivet.se, which was not to be opened.
- SQLite in the browser that reads parts of one large file. It would need a WebAssembly library as a new dependency, and one file for each name already does the same.

**Assumed**

- The API gives hits in an order that says nothing about whether they are right, when there are more than fit on a page.
- A person without parents in the tree has a patronymic for a surname when born before 1870, and the father's surname after that.
- A tree of 200 people has as many men as women, and each person's name is looked up once in each register.
- A and C answer within a second or two on a slow connection, and C with a few kB.
- The time for the first contact with a new address is three round trips.
- Names outside the registers' counties are about as common as those inside them, when the wrong hits are counted.
- The files are CC0 and were published 2024-05-29, as the request says.

## 16. Decisions for the owner

1. **B, with combinations 1 and 4?** Everything below assumes yes.
2. **Where should the files live?** Proposal: a repository of its own with GitHub Pages, at an address under släktsagan.se. It is a new address that the app calls, which `CLAUDE.md` leaves to the owner, but no new company.
3. **How automatic?** Proposal: the app searches by itself when a card is opened, and through the whole tree at the press of a button. The other way is to search only when asked.
4. **What should be left out of the files?** Proposal: the relatives' names in deaths from 1922 on, and the three deaths with an impossible year.
5. **The cause of death:** never, on request, or always? Proposal: not in the first version, then on request and never for the last hundred years.
6. **The text for "Om Släktsagan"**, in section 13.
7. **What is added from a register is marked *Trolig*** until someone has seen the image. Right?
8. **The branch `feat/archive-search`:** keep it as it is, or move the matching to main and close the rest? Proposal: the second, as step 2 in section 11. Until then it should be pushed, since it exists in one clone only.
9. **Riksarkivet:** should we write to them, tell them what is planned, and ask whether the deaths and the births from 1915 on are coming to the files or to the new API?
10. **The seamen:** a fourth register later, or not at all?
