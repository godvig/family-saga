/* Public configuration. The Supabase publishable key is meant to be public:
   the database only exposes the kl_* functions, and every tree is encrypted
   in the browser with a key that never reaches the server.
   Fork? Point these at your own Supabase project, or set supabaseUrl to '' to turn sharing off. */
window.KLANSAGAN_CONFIG = {
  supabaseUrl: 'https://nmobvfenonbypakclkac.supabase.co',
  supabaseKey: 'sb_publishable_UHb9MmvdiVP2_9a7cd9EEw_fWxoFoPy',
  // Anonymous visit count of the presentation page only (src/app/stats.js). Fork? Set statsEndpoint
  // to '' to count nothing, or to your own GoatCounter site, and list the hosts it may count on.
  statsEndpoint: 'https://slaktsagan.goatcounter.com/count',
  statsHosts: ['xn--slktsagan-w2a.se'],
};
