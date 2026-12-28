// The Content-Security-Policy of vercel.json and the inline scripts of the built page.
// The policy allows inline scripts by their sha256 only, so any change to an inline <script> of index.html (or a new
// one) changes what it must list. tools/build.mjs checks every built page against vercel.json and fails with the
// command that fixes it:
//   npm run csp      (node tools/build.mjs --csp) builds, then writes into vercel.json the hashes of the built pages
// Hashes are taken as the browser does: on the script's text with CR LF / CR read as LF (a Windows checkout gives the
// same hashes as the Linux build of Vercel).
// API:
//   inlineScriptHashes(html)          -> ["'sha256-…'", …] of the <script> elements without src (data blocks,
//                                        type="application/ld+json", left out: never run, so the policy ignores them)
//   cspOf(vercelText)                 -> the Content-Security-Policy value of the "/(.*)" rule, or null
//   checkCsp(htmls, vercelText)       -> { csp, missing: [hash], stale: [hash] }
//   withHashes(vercelText, hashes)    -> vercel.json's text, script-src listing exactly these hashes (nothing else moved)
import { createHash } from 'node:crypto';

export function inlineScriptHashes(html) {
  const out = [];
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    if (/\ssrc\s*=/i.test(m[1]) || /\stype\s*=\s*["']?application\/(?:ld\+)?json/i.test(m[1])) continue;
    const text = m[2].replace(/\r\n?/g, '\n');
    out.push(`'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`);
  }
  return [...new Set(out)];
}

export function cspOf(vercelText) {
  const v = JSON.parse(vercelText);
  const rule = (v.headers || []).find(h => h.source === '/(.*)');
  return rule?.headers?.find(h => /^content-security-policy$/i.test(h.key))?.value ?? null;
}

const listed = csp => (/(?:^|;)\s*script-src\s([^;]*)/.exec(csp)?.[1].match(/'sha256-[A-Za-z0-9+/=]+'/g) || []);

export function checkCsp(htmls, vercelText) {
  const csp = cspOf(vercelText);
  const need = [...new Set([].concat(...htmls.map(inlineScriptHashes)))], have = csp ? listed(csp) : [];
  return { csp, missing: need.filter(h => !have.includes(h)), stale: have.filter(h => !need.includes(h)) };
}

export function withHashes(vercelText, hashes) {
  const csp = cspOf(vercelText);
  if (!csp) throw new Error('vercel.json has no Content-Security-Policy in its "/(.*)" headers');
  const m = /(^|;)(\s*)script-src\s([^;]*)/.exec(csp);
  if (!m) throw new Error('the Content-Security-Policy of vercel.json has no script-src directive');
  const keep = m[3].trim().split(/\s+/).filter(t => t && !/^'sha256-/.test(t));
  const next = csp.slice(0, m.index) + `${m[1]}${m[2]}script-src ${[...keep, ...hashes].join(' ')}` + csp.slice(m.index + m[0].length);
  // the value is written once in the file, as is (no character of a policy needs escaping in JSON): plain slicing
  const at = vercelText.indexOf(JSON.stringify(csp));
  if (at < 0) throw new Error('could not find the Content-Security-Policy value in vercel.json');
  return vercelText.slice(0, at) + JSON.stringify(next) + vercelText.slice(at + JSON.stringify(csp).length);
}
