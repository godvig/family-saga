/* Släktsagan · stats.js — Counting visits to the presentation page, and nothing else.

   A family tree is about real people, and share links carry keys and person ids. So this counts
   only that someone opened the start page (or the example) without an archive, on the production
   host, and sends a fixed path: never the query, the fragment, a name, an id or anything else from
   the app. No cookie, no storage, no script from a third party: the hit is one request built here,
   in the format GoatCounter's own count.js uses (https://www.goatcounter.com/help/countjs-host). */

let counted=false;
/** The address as the page was opened: a share link is taken out of it before the presentation page can show. */
const opened={search:location.search,hash:location.hash};

/** Where to count: config.js sets the endpoint and the hosts; a fork without them counts nothing. */
function settings(){
  const c=window.KLANSAGAN_CONFIG||{};
  return {endpoint:c.statsEndpoint||'', hosts:Array.isArray(c.statsHosts)?c.statsHosts:[]};
}

/** Whether this page load may be counted: production host, no share link, no query but ?enkelt. */
function allowed(){
  const {endpoint,hosts}=settings();
  if(!endpoint||!hosts.includes(location.hostname)) return false;
  if(opened.search&&opened.search!=='?enkelt') return false;
  if(/^#(visa|dela)-/.test(opened.hash)) return false;
  if(document.visibilityState==='prerender'||window.top!==window) return false;
  return true;
}

/** Headless browsers, marked as GoatCounter's count.js (ISC licence) marks them, so they are filed as bots. */
function bot(){
  const w=/** @type {any} */(window), d=/** @type {any} */(document);
  if(w.callPhantom||w._phantom||w.phantom) return 150;
  if(w.__nightmare) return 151;
  if(d.__selenium_unwrapped||d.__webdriver_evaluate||d.__driver_evaluate) return 152;
  if(navigator.webdriver) return 153;
  return 0;
}

/** The referrer's origin only ("https://www.google.com"), never its path or query. */
function refOrigin(){
  try{ const r=new URL(document.referrer); return r.origin===location.origin?'':r.origin; }catch(e){ return ''; }
}

/**
 * Count one visit to the presentation page. Call it only where that page is shown to someone
 * without an archive; it counts at most once per page load and never throws.
 * @param {'/'|'/exempel'} path
 */
function countVisit(path){
  if(counted) return; counted=true;
  try{
    if(!allowed()) return;
    const q={p:path, t:'', r:refOrigin(), b:bot(), rnd:Math.random().toString(36).slice(2,7)};
    const url=settings().endpoint+'?'+Object.entries(q).filter(([,v])=>v!==''&&v!==0).map(([k,v])=>k+'='+encodeURIComponent(v)).join('&');
    if(navigator.sendBeacon&&navigator.sendBeacon(url)) return;
    const img=new Image(); img.referrerPolicy='no-referrer'; img.src=url;
  }catch(e){ /* counting must never get in the way */ }
}

export { countVisit };
