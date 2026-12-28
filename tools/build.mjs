// Builds the game.
//   node tools/build.mjs            dist/ (published, Vercel): tides-of-fortune.html + assets/ (code split: the port screen,
//                                   the land battle, the sneaking and the showcases are fetched when needed; hashed names,
//                                   cached for good, vercel.json) + data/ (ship plans, fetched at the first port)
//                                   + feed/ (captain's feed: feed.json and its pictures, fetched by the title screen,
//                                   src/ui/feed.js) + fonts/ (the game's fonts, src/ui/fonts.css, and their licences)
//                                   + legal.html (legal notice and privacy, from src/data/legal.js) + .well-known/
//                                   + guide/ (the pages that explain the game, tools/guide/), robots.txt, sitemap.xml,
//                                   llms.txt and llms-full.txt
//   node tools/build.mjs --single   dist-single/tides-of-fortune.html: one self-contained file that runs offline (the
//                                   fonts embedded in it)
//   node tools/build.mjs --csp      (npm run csp) the published build, then vercel.json's Content-Security-Policy
//                                   rewritten to allow exactly the inline scripts of the built pages (tools/csp.mjs)
// Then checks that the page references nothing outside the site, and (published build) that vercel.json's
// Content-Security-Policy allows every inline script of the built pages: fails otherwise, printing the fix.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { guideFiles, guideImages } from './guide/render.mjs';
import { checkCsp, withHashes, inlineScriptHashes } from './csp.mjs';
const single = process.argv.includes('--single'), dir = single ? 'dist-single' : 'dist', fixCsp = !single && process.argv.includes('--csp');
execSync(`npx vite build${single ? ' --mode single' : ''}`, { stdio: 'inherit' });
const src = `${dir}/index.html`, out = `${dir}/tides-of-fortune.html`;
fs.renameSync(src, out);
if (single) {
  // the inlined game bundle (≈ 2 MB) lands in <head>: move it to the end of <body> so the loading screen (#boot) is parsed
  // and painted while the file is still downloading (a module script is deferred anyway: execution order is unchanged)
  let h = fs.readFileSync(out, 'utf8');
  const i = h.indexOf('<script type="module"'), j = i < 0 ? -1 : h.indexOf('</script>', i), k = h.lastIndexOf('</body>');
  // plain slicing, never String.replace: the bundle is full of `$'` / `$&` sequences that replace() would expand
  if (i >= 0 && j > i && k > j) { const tag = h.slice(i, j + 9); h = h.slice(0, i) + h.slice(j + 9, k) + tag + '\n' + h.slice(k); }
  // the fonts (public/fonts/) embedded where the stylesheet names them, their preloads dropped: no request at all;
  // and the loading screen's links to legal.html and the guide, which are not beside this file
  h = h.replace(/<link rel="preload" href="[^"]*fonts\/[^"]*" as="font"[^>]*>\s*/g, '')
    .replace(/url\((?:\.{1,2}\/)?fonts\/([\w.-]+\.woff2)\)/g, (m, f) => `url(data:font/woff2;base64,${fs.readFileSync(`public/fonts/${f}`).toString('base64')})`)
    .replace(/<a class="legal"[^>]*>[\s\S]*?<\/a>/g, '').replace(/<p class="about"><a [\s\S]*?<\/p>/, '').replace(/<link rel="canonical"[^>]*>\s*/, '');
  fs.writeFileSync(out, h);
}
// kept beside the page: assets/ (split build), data/ and feed/ (files fetched on demand: of no use offline, so not in
// dist-single), fonts/ (embedded in dist-single) and .well-known/ (site verification)
const keep = new Set(['tides-of-fortune.html', ...(single ? [] : ['assets', 'data', 'feed', 'fonts', '.well-known'])]);
for (const f of fs.readdirSync(dir)) if (!keep.has(f)) fs.rmSync(`${dir}/${f}`, { recursive: true, force: true });
// link-preview picture (og:image in index.html): published beside the game, never loaded by it
if (!single) fs.copyFileSync('docs/share/og-image.jpg', 'dist/og-image.jpg');
// legal notice and privacy: a plain page beside the game, readable even when the game cannot start (same text as
// the title screen's sheet)
if (!single) { const { legalPage } = await import('../src/data/legal.js'); fs.writeFileSync('dist/legal.html', legalPage()); }
// the guide: pages, pictures, robots.txt, sitemap.xml, llms.txt (never loaded by the game)
if (!single) {
  fs.mkdirSync('dist/guide/img', { recursive: true });
  for (const f of guideFiles()) fs.writeFileSync(path.join('dist', f.path), f.body);
  for (const i of guideImages()) fs.copyFileSync(i.from, path.join('dist', i.path));
}
const html = fs.readFileSync(out, 'utf8').replace(/<link rel="canonical"[^>]*>/, '');   // the page's own address: nothing is fetched from it
const ext = [...html.matchAll(/(?:src|href)\s*=\s*["'](https?:)?\/\/[^"']+/g)].map(m => m[0]);
// local files: none in the single file; only assets/ and the fonts' preloads (fonts/) in the split build
const rel = [...html.matchAll(/<(?:script|link)[^>]+(?:src|href)=["'](?!https?:|data:)([^"']+)/g)].filter(m => single || !/^\.\/(assets|fonts)\//.test(m[1])).map(m => m[0]);
const kb = (f) => (fs.statSync(f).size / 1024).toFixed(0);
if (single) console.log(`${out}: ${(fs.statSync(out).size / 1048576).toFixed(2)} MB`);
else { const a = fs.readdirSync('dist/assets').map(f => `${f} ${kb('dist/assets/' + f)} kB`); console.log(`${out}: ${kb(out)} kB\n  ` + a.join('\n  ')); }
if (!single && fs.existsSync('dist/feed')) {
  const files = fs.readdirSync('dist/feed'), fkb = files.reduce((s, f) => s + fs.statSync('dist/feed/' + f).size, 0) / 1024;
  console.log(`dist/feed: ${files.length} files, ${fkb.toFixed(0)} KB (captain's feed)`);
}
if (ext.length || rel.length) { console.error('external refs left:', ext, rel); process.exit(1); }
// Content-Security-Policy (vercel.json): every inline script of the published pages allowed by its hash
if (!single) {
  const pages = ['dist', 'dist/guide'].flatMap(d => fs.readdirSync(d).filter(f => f.endsWith('.html')).map(f => fs.readFileSync(`${d}/${f}`, 'utf8')));
  let vj = fs.readFileSync('vercel.json', 'utf8'), r = checkCsp(pages, vj);
  if (fixCsp && (r.missing.length || r.stale.length)) {
    vj = withHashes(vj, [...new Set(pages.flatMap(inlineScriptHashes))]);
    fs.writeFileSync('vercel.json', vj);
    console.log(`vercel.json: script-src now allows ${r.missing.length ? 'the new' : 'only the current'} inline scripts (${r.missing.length} added, ${r.stale.length} removed). Commit it with the page.`);
    r = checkCsp(pages, vj);
  }
  if (!r.csp || r.missing.length) {
    console.error(!r.csp ? 'vercel.json has no Content-Security-Policy for "/(.*)".'
      : `vercel.json's Content-Security-Policy does not allow ${r.missing.length} inline script(s) of the built page (${r.missing.join(' ')}): the browser would refuse to run them.\nFix: npm run csp   (rebuilds, then writes the hashes into vercel.json; commit vercel.json)`);
    process.exit(1);
  }
  if (r.stale.length) console.warn(`vercel.json allows ${r.stale.length} inline script hash(es) no page uses any more: npm run csp removes them.`);
  else console.log('vercel.json: the Content-Security-Policy allows every inline script of the built pages.');
}
