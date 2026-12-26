/* Does sharing answer? Makes one small read from the database that holds the shared trees, with the address and the public
   key that the app itself uses: the newest version of a tree that does not exist. Anything but 200 and JSON is a fault,
   because nobody has written down what a paused project answers. Prints the text of an issue, or nothing. The logs are
   public, so they get status and time and never anything from the answer.
   .github/workflows/sharing.yml runs it on a schedule, and nobody else should: it calls the live project.
   Usage: node scripts/check-sharing.mjs */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

const NOBODY = '00000000-0000-0000-0000-000000000000';

/** The address and the key in src/config.js, which is a script for the browser. @returns {{supabaseUrl:string, supabaseKey:string}} */
export function settings(file = new URL('../src/config.js', import.meta.url)) {
  const window = {}; runInNewContext(readFileSync(file, 'utf8'), { window });
  return window.KLANSAGAN_CONFIG;
}

/** One read. @returns {Promise<{ok:boolean, said:string}>} said: what came back, in words that can be public */
async function ask({ supabaseUrl, supabaseKey }, limit) {
  const began = Date.now(), time = () => `after ${Date.now() - began} ms`, signal = AbortSignal.timeout(limit);
  try {
    const answer = await fetch(`${supabaseUrl}/rest/v1/rpc/kl_head`, {
      method: 'POST', redirect: 'manual', signal, body: JSON.stringify({ tree: NOBODY }),
      headers: { 'Content-Type': 'application/json', apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` },
    });
    const text = await answer.text(), said = `${answer.status} ${time()}`;
    if (answer.status !== 200) return { ok: false, said };
    try { JSON.parse(text); } catch { return { ok: false, said: `${said}, but not JSON` }; }
    return { ok: true, said };
  } catch {
    return { ok: false, said: signal.aborted ? `no answer within ${limit / 1000} seconds` : `no connection, ${time()}` };
  }
}

/** Asks, and once more after a pause if the answer is no good. @returns {Promise<string>} the text of an issue, or '' */
export async function check(config, { limit = 20_000, pause = 60_000, log = console.error } = {}) {
  if (!config.supabaseUrl) return '';
  const said = [];
  for (let i = 0; i < 2; i++) {
    if (i) await new Promise((ok) => { setTimeout(ok, pause); });
    const answer = await ask(config, limit); log(answer.said); said.push(answer.said);
    if (answer.ok) return '';
  }
  return report(said);
}

/** The text of the issue. @param {string[]} said */
export const report = (said) => `Sharing was asked twice for a tree that does not exist. The answer should be 200 and \`null\`. This came back:

${said.map((s) => `- ${s}\n`).join('')}
Until it answers again nobody can open a shared link for the first time, publish, or fetch a new version. Everybody keeps the trees that are already in their browser.

The project may be paused, which Supabase does on the free plan after a week with too little activity in the database. [The dashboard](https://supabase.com/dashboard/projects) says so, and starts it again. That works [for a year](https://supabase.com/docs/guides/platform/free-project-pausing). Then run the workflow *Sharing* once more and close this issue.
`;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const issue = await check(settings());
  if (issue) console.log(issue);
}
