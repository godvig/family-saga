/* Släktsagan · leads-data.js — Everything "Leta" says and every source it knows: data, no logic.
   Change a text or add a source here; leadsFor in core.js chooses and orders, leads.js draws.

   One entry per source:
     id        never changes: the research log refers to it
     name      what the source is called, and keeper: who keeps it
     what      one line on what it gives
     from, to  years it covers (null: open end). years: said instead of them on the row, when they are not that exact
     area      left out for the whole country, else {type: 'stad' | 'landskap' | 'län', name: 'Stockholm'}
     paid      needs a subscription
     last      only when nothing better is left: after the other free sources
     url       https address. fill: form field → what goes in it (LEAD_FILL in core.js). Without fill it is a plain link.
     checked   when the address was last checked, and how: 'form' (somebody saw the form and its fields)
               or 'index' (found in a search engine's index under this address, the page itself not opened)
     answers   question → [the part of life that the source must cover to answer it, how good it is: 1 is best]
               parts of life: birth, childhood, adult, parent, death, life (all of it) */

/** What the app says. n: "Anna", ns: "Annas". */
const LEAD_TEXT = {
  section: 'Leta vidare',
  questions: {
    parents: (n, ns) => `Vilka var ${ns} föräldrar?`,
    birth: (n) => `När och var föddes ${n}?`,
    death: (n) => `När dog ${n}?`,
    marriage: (n) => `Vem gifte sig ${n} med?`,
    children: (n) => `Fick ${n} barn som saknas här?`,
  },
  mother: (ns) => `Vem var ${ns} mor?`, // instead of parents, when only one of them is missing
  father: (ns) => `Vem var ${ns} far?`,
  noName: 'personen',
  start: 'Leta',
  stop: 'Stäng',
  pick: 'Välj fråga',
  living: (n) => `${n} räknas som levande. Arkiven visar inte levande personer, så här hjälper det bäst att fråga släkten.`,
  noYear: (n) => `Skriv in ungefär när ${n} föddes, så kan Släktsagan föreslå var du ska leta.`,
  noFit: (n) => `Ingen av källorna här täcker den tid då ${n} levde.`,
  noFitAsk: 'Fråga gärna andra forskare i stället:',
  more: (count) => `Fler källor (${count})`,
  fewer: 'Färre källor',
  open: 'Öppna',
  newTab: 'öppnas i en ny flik',
  free: 'Gratis',
  paid: 'Kräver abonnemang',
  filled: 'Namnet fylls i åt dig',
  since: (y) => `från ${y}`,
  privacy: 'När du öppnar en källa ser den namnet du söker på.',
  ask: 'Hur gick det?',
  found: 'Jag hittade något',
  notFound: 'Hittade inget',
  searched: (date, found) => `Letat här ${date}: ${found ? 'hittade något' : 'inget'}`,
  savedFound: 'Sparat i forskningsloggen. Skriv in det du hittade på personen också.',
  savedNotFound: 'Sparat i forskningsloggen. Nu vet du att du har letat där.',
};

/** What the app says about Riksarkivet's birth register, in the list, in the settings and under "Om Släktsagan". */
const REGISTER_TEXT = {
  heading: 'Ur Riksarkivets födelseregister',
  source: 'Födelseregistret, Riksarkivet',
  searching: 'Söker i Riksarkivets register…',
  search: (kB) => (kB ? `Sök i Riksarkivets register (hämtar cirka ${kB} kB)` : 'Sök i Riksarkivets register'),
  searchOn: (kB) => (kB ? `Sök vidare i Riksarkivets register (hämtar cirka ${kB} kB)` : 'Sök vidare i Riksarkivets register'),
  searchNear: (size) => `Sök också på liknande stavningar (hämtar högst ${size})`,
  searchNearOn: (size) => `Sök på fler liknande stavningar (hämtar cirka ${size})`,
  searchingNear: 'Söker på liknande stavningar… Det kan ta en stund.',
  nothingNear: 'Inte heller bland namn med liknande stavning finns något som passar.',
  unreachableNear: 'De liknande stavningarna gick inte att hämta just nu, så de är inte genomsökta.',
  notYet: 'Inget som passar än.',
  outside: (place, when) => `Registren har inte ${place} för ${when}.`,
  has: (years) => `Därifrån finns ${years}.`,
  outsideHint: 'De täcker bara vissa församlingar, så det är vanligt. Prova källorna här under.',
  outsideMany: (place, when) => `Registren har varken ${place} eller familjens andra platser för ${when}.`,
  nothingChild: (n) => `Inget barn i registren passar ${n}. Namnet kan vara fel avskrivet, så prova gärna kyrkboken också.`,
  littleChild: 'Skriv in förnamn, efternamnet som ogift och ett ungefärligt födelseår, så kan Släktsagan söka efter barn i Riksarkivets födelseregister.',
  tooYoung: (n) => `${n} dog för ung för att ha fått barn, så Släktsagan söker inte.`,
  nothing: (n) => `Ingen födelse i registren passar ${n}. Namnet eller datumet kan vara fel avskrivet, så prova gärna kyrkboken också.`,
  little: 'Skriv in födelseorten eller en förälder, så kan Släktsagan söka i Riksarkivets födelseregister.',
  livingParent: 'Föräldern räknas som levande, så Släktsagan söker inte på det namnet.',
  unreachable: (n) => `Registren gick inte att hämta just nu, så ingen har letat efter ${n} där.`,
  unreadable: 'Registren går inte att läsa just nu. Ladda om sidan om en stund, så kanske det finns en ny version av Släktsagan.',
  retry: 'Försök igen',
  hint: (ns) => `Släktsagan hittade en födelsenotis som kan vara ${ns}`,
  hintChildren: (count, ns) => (count === 1 ? `Släktsagan hittade en födelsenotis som kan vara ${ns} barn` : `Släktsagan hittade ${count} födelsenotiser som kan vara ${ns} barn`),
  strong: 'Stämmer bra',
  maybe: 'Kan stämma',
  baptised: 'döpt',
  noName: 'Barn utan namn',
  father: 'Far', mother: 'Mor',
  why: 'Varför:',
  image: 'Visa i kyrkboken',
  add: 'Lägg till…',
  wrong: 'Inte rätt person',
  wrongChild: (ns) => `Inte ${ns} barn`,
  added: 'Finns i trädet',
  sameChild: (who) => `Kan vara ${who}, som redan finns i trädet.`,
  more: (count) => `Fler träffar (${count})`,
  fewer: 'Färre träffar',
  mistakes: 'Registret är en avskrift och kan ha fel. Jämför med bilden av kyrkboken.',
  // the step before anything is added
  addTitle: (n) => `Lägg till hos ${n}`,
  adds: 'Det här läggs till',
  addOk: 'Lägg till',
  addChildTitle: (n) => `Lägg till barn till ${n}`,
  surname: 'Barnets efternamn',
  surnameHint: 'Registret har bara förnamnet. Skriv efternamnet om du vet det, till exempel Nilsson eller Nilsdotter.',
  known: 'finns redan i trädet, kopplas ihop',
  what: { child: 'Nytt barn', father: 'Far', mother: 'Mor', birth: 'Född', maybeBirth: 'Född (registret säger inte om det är födelsen eller dopet)', baptism: 'Döpt', birthPlace: 'Födelseort', source: 'Ny källa', oldSource: 'Källa som redan finns' },
  certainty: { strong: 'märks Trolig', maybe: 'märks Overifierad' },
  alike: (names) => `Finns redan i trädet: ${names}. Är det samma person? Avbryt och koppla ihop dem under Familj i stället.`,
  differs: 'Skiljer sig, men ändras inte',
  versus: (have, got) => `${have} i trädet, ${got} i registret`,
  undo: (n) => `Födelsenotis för ${n}`,
  saved: 'Tillagt från födelseregistret.',
  undoIt: 'Ångra',
  wrongGoal: (n) => `Inte rätt person: födelsenotis för ${n}`,
  wrongChildGoal: (ns) => `Inte ${ns} barn: födelsenotis`,
  undoChild: (n) => `Barn till ${n}`,
  wrongSaved: 'Gömd, och sparad i forskningsloggen. Ta bort den ur loggen om du ångrar dig.',
  setting: 'Riksarkivets register',
  settingAuto: 'Sök själv när jag öppnar en person',
  settingHint: 'Släktsagan hämtar då en liten del av registret, högst 200 kB per person och fråga. Namnet skickas aldrig. Avstängt finns en knapp i stället.',
  aboutTitle: 'Register från Riksarkivet',
  about: 'När du öppnar en person kan Släktsagan leta efter födelsen, och efter barnen, i Riksarkivets register. Det täcker delar av Blekinge, Halland, Jämtland, Skåne och Västernorrland, mest 1700- och 1800-talen, så de flesta finns inte där. Uppgifterna är avskrifter och kan vara fel.',
  aboutPrivacyTitle: 'Namnen stannar hos dig',
  aboutPrivacy: 'Ingen server får veta vilket namn du söker. Appen hämtar en hel fil med många personer från register.släktsagan.se och letar i den på din egen enhet. GitHub, som levererar filerna, ser din IP-adress och vilka filer som hämtas. Ett namn syns inte där, men flera filer tillsammans kan ibland visa vilken familj det gäller. Därför hämtar appen en i taget och slutar när den har hittat rätt. Barnen söker den bara på personens eget namn. Liknande stavningar söker den bara när du trycker på knappen, för det är fler och större filer. Den som räknas som levande söker appen aldrig på. Du stänger av det automatiska under Inställningar.',
  aboutSource: 'Källa: Riksarkivet, register över födda (CC0), i versionen från juni 2024.',
};

const LIBRARY = 'Finns ibland att använda gratis på bibliotek och arkiv. Fråga där du bor.';

const LEAD_SOURCES = [
  {
    id: 'ra-folkrakning', name: 'Folkräkningarna', keeper: 'Riksarkivet',
    what: 'Hela hushållet, med födelseår och födelseförsamling. Barn står ofta utan efternamn: ta bort det om du inte får träff.',
    from: 1860, to: 1930, url: 'https://sok.riksarkivet.se/folkrakningar/',
    fill: { Fornamn: 'given', Efternamn: 'surname', DatumFran: 'bornFrom', DatumTill: 'bornTo', Kon: 'sex' },
    checked: '2026-12-25', how: 'form',
    answers: { parents: ['childhood', 1], birth: ['life', 1], marriage: ['adult', 1], children: ['parent', 1] },
  },
  {
    id: 'ra-kyrkbocker', name: 'Kyrkböcker', keeper: 'Riksarkivet',
    what: 'Skannade böcker över födda, vigda, döda och hushåll. Du väljer församling och bläddrar.',
    from: 1680, to: 1920, years: 'sent 1600-tal till tidigt 1900-tal', url: 'https://sok.riksarkivet.se/kyrkoarkiv',
    checked: '2026-12-30', how: 'index',
    answers: { parents: ['childhood', 1], birth: ['birth', 2], death: ['death', 2], marriage: ['adult', 1], children: ['parent', 1] },
  },
  {
    id: 'ra-scb', name: 'Födda, vigda och döda (SCB)', keeper: 'Riksarkivet',
    what: 'Utdrag ur kyrkböckerna, även efter 1915. Du väljer församling och år och bläddrar.',
    from: 1860, to: 1949, url: 'https://sok.riksarkivet.se/scb-fodda-vigda-doda',
    checked: '2026-12-30', how: 'index',
    answers: { parents: ['birth', 2], birth: ['birth', 2], death: ['death', 2], marriage: ['adult', 2], children: ['parent', 3] },
  },
  {
    id: 'ra-bouppteckning', name: 'Bouppteckningar', keeper: 'Riksarkivet',
    what: 'Register över döda med år och hemort. Själva bouppteckningen räknar upp arvingarna. Alla län finns inte med.',
    from: 1622, to: 2001, url: 'https://sok.riksarkivet.se/bouppteckningar',
    checked: '2026-12-30', how: 'index',
    answers: { death: ['death', 2], marriage: ['death', 3], children: ['death', 2] },
  },
  {
    id: 'svenskagravar', name: 'SvenskaGravar', keeper: 'gravregister',
    what: 'Födelse- och dödsdatum och var graven finns. Även för nyligen avlidna.',
    from: 1850, to: null, years: 'olika för varje kyrkogård', url: 'https://www.svenskagravar.se/',
    checked: '2026-12-30', how: 'index',
    answers: { birth: ['death', 3], death: ['death', 1] },
  },
  {
    id: 'gravar', name: 'Gravar.se', keeper: 'gravregister',
    what: 'Födelse- och dödsdatum och var graven finns, på andra kyrkogårdar än SvenskaGravar.',
    from: 1850, to: null, years: 'olika för varje kyrkogård', url: 'https://gravar.se/',
    checked: '2026-12-30', how: 'index',
    answers: { birth: ['death', 3], death: ['death', 1] },
  },
  {
    id: 'hittagraven', name: 'Hittagraven', keeper: 'Stockholms stad',
    what: 'Gravsatta på stadens egna begravningsplatser, med födelse- och dödsdatum.',
    from: 1850, to: null, years: 'olika för varje begravningsplats', area: { type: 'stad', name: 'Stockholm' }, url: 'https://etjanster.stockholm.se/Hittagraven/',
    checked: '2026-12-30', how: 'index',
    answers: { birth: ['death', 3], death: ['death', 1] },
  },
  {
    id: 'gravstenar', name: 'Gravstensinventeringen', keeper: 'Rötter',
    what: 'Foton och avskrifter av gravstenar, också sådana som är borttagna i dag.',
    from: 1800, to: null, years: 'olika för varje kyrkogård', url: 'https://www.rotter.se/gsi',
    checked: '2026-12-30', how: 'index',
    answers: { birth: ['death', 3], death: ['death', 2] },
  },
  {
    id: 'rotemansarkivet', name: 'Rotemansarkivet och mantalsregister', keeper: 'Stockholms stadsarkiv',
    what: 'Vem som bodde var i Stockholm, familjen med namn, flyttar och födelseår. Tjänsten kan vara stängd för underhåll.',
    from: 1878, to: 1935, area: { type: 'stad', name: 'Stockholm' }, url: 'https://stadsarkivet.stockholm/sok-och-bestall/sok-i-stadsarkivets-databaser/',
    checked: '2026-12-30', how: 'index',
    answers: { parents: ['childhood', 2], birth: ['life', 2], death: ['death', 3], marriage: ['adult', 2], children: ['parent', 2] },
  },
  {
    id: 'malmo-stadsarkiv', name: 'Namnregister till husförhörslängder', keeper: 'Malmö stadsarkiv',
    what: 'Visar vilken bok och sida familjen står på.',
    from: 1745, to: 1889, area: { type: 'stad', name: 'Malmö' }, url: 'https://malmo.se/Uppleva-och-gora/Arkitektur-och-kulturarv/Malmo-Stadsarkiv/Arkiv-och-samlingar/Sokregister.html',
    checked: '2026-12-30', how: 'index',
    answers: { parents: ['childhood', 2], birth: ['life', 2], marriage: ['adult', 2], children: ['parent', 2] },
  },
  {
    id: 'regionarkivet-goteborg', name: 'Adresskalendrar', keeper: 'Regionarkivet i Göteborg',
    what: 'Var en familj bodde i Göteborg, så att du hittar rätt församling att leta i.',
    from: 1850, to: 1899, area: { type: 'stad', name: 'Göteborg' }, url: 'https://goteborg.se/wps/portal/enheter/regionarkivet/sok-i-digitala-samlingar',
    checked: '2026-12-30', how: 'index',
    answers: { parents: ['childhood', 4], marriage: ['adult', 4], children: ['parent', 4] },
  },
  {
    id: 'soldatregistret', name: 'Centrala soldatregistret', keeper: 'soldatreg.se',
    what: 'Indelta soldater, ofta med födelseår och dödsår. Soldater bytte ofta efternamn.',
    from: 1682, to: 1901, sex: 'M', url: 'https://www.soldatreg.se/sok-soldat/',
    checked: '2026-12-30', how: 'index',
    answers: { birth: ['adult', 4], death: ['adult', 4] },
  },
  {
    id: 'portrattfynd', name: 'Porträttfynd', keeper: 'Rötter',
    what: 'Gamla porträtt som går att söka på namn och ort.',
    from: 1860, to: 1939, years: '1860-talet till 1930-talet', url: 'https://www.rotter.se/faktabanken/portrattfynd/',
    checked: '2026-12-30', how: 'index',
    answers: { marriage: ['adult', 4], children: ['parent', 4] },
  },
  {
    id: 'anbytarforum', name: 'Fråga andra forskare', keeper: 'Anbytarforum, Rötter',
    what: 'Ett forum där släktforskare hjälper varandra, socken för socken.',
    from: null, to: null, years: 'alla tider', last: true, url: 'https://forum.rotter.se/',
    checked: '2026-12-30', how: 'index',
    answers: { parents: ['life', 5], birth: ['life', 5], death: ['life', 5], marriage: ['life', 5], children: ['life', 5] },
  },
  {
    id: 'arkivdigital', name: 'ArkivDigital', keeper: 'arkivdigital.se', paid: true,
    what: 'Kyrkböcker i färg och register att söka på namn. ' + LIBRARY,
    from: 1600, to: 1952, years: 'de äldsta kyrkböckerna till 1952', url: 'https://app.arkivdigital.se/login',
    checked: '2026-12-30', how: 'index',
    answers: { parents: ['childhood', 1], birth: ['birth', 1], death: ['death', 2], marriage: ['adult', 1], children: ['parent', 1] },
  },
  {
    id: 'dodboken', name: 'Sveriges dödbok', keeper: 'Rötter', paid: true,
    what: 'Döda i Sverige, med födelsedatum och födelseort. Finns i Rötters faktabank.',
    from: 1800, to: 2024, url: 'https://www.rotter.se/faktabanken',
    checked: '2026-12-30', how: 'index',
    answers: { birth: ['death', 2], death: ['death', 1] },
  },
  {
    id: 'myheritage', name: 'MyHeritage', keeper: 'myheritage.se', paid: true,
    what: 'Husförhörslängder att söka på namn, och passagerarlistor för utvandrare. ' + LIBRARY,
    from: 1800, to: 1951, url: 'https://www.myheritage.se/research/category-Sweden/sverige',
    checked: '2026-12-30', how: 'index',
    answers: { parents: ['childhood', 2], birth: ['life', 2], death: ['life', 3], marriage: ['adult', 2], children: ['parent', 2] },
  },
  {
    id: 'ancestry', name: 'Ancestry', keeper: 'ancestry.se', paid: true,
    what: 'Svenska kyrkböcker, och passagerarlistor och folkräkningar för den som utvandrade. ' + LIBRARY,
    from: 1600, to: 1951, years: 'kyrkböcker till 1941', url: 'https://www.ancestry.se/slaktforskning/',
    checked: '2026-12-30', how: 'index',
    answers: { parents: ['childhood', 3], birth: ['life', 3], death: ['life', 4], marriage: ['adult', 3], children: ['parent', 3] },
  },
  {
    id: 'emiweb', name: 'EmiWeb', keeper: 'emiweb.se', paid: true,
    what: 'Ut- och invandrare i Norden. För den som försvinner ur böckerna. ' + LIBRARY,
    from: 1820, to: 1950, url: 'https://www.emiweb.se/',
    checked: '2026-12-30', how: 'index',
    answers: { death: ['life', 3] },
  },
];

export { LEAD_TEXT, REGISTER_TEXT, LEAD_SOURCES };
