// Test of the guide (tools/guide/): the pages beside the game written for players, search engines and AI assistants.
// The texts against the game's own tables (counts, difficulties, refits, ranks, length of a day, officers…), the head of
// every page (title, description, canonical, link preview), its structured data, links and pictures that exist, no script,
// robots.txt / sitemap.xml / llms.txt listing every page; index.html's own data and links; the files of the build.
// Usage: node tools/test-guide.mjs   (no browser; the build is checked when dist/ is there)
import fs from 'node:fs';
import { PAGES, PICTURES, SITE, COUNTS } from './guide/content.mjs';
import { guideFiles, guideImages, pageUrl, gameJsonLd } from './guide/render.mjs';
import { SHIP_TYPES } from '../src/data/shipTypes.js';

const results = [];
const check = (name, ok, info = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); };
const files = guideFiles(), get = p => files.find(f => f.path === p)?.body || '', pages = files.filter(f => f.path.endsWith('.html')), full = get('llms-full.txt');
const src = f => fs.readFileSync(f, 'utf8'), IDX = src('index.html');

// ---- the facts typed by hand, against the code they describe
{
  const menu = src('src/ui/menu.js'), diffs = [...menu.slice(menu.indexOf('const DIFFS'), menu.indexOf('const SKILLS')).matchAll(/\['\w+', '([^']+)'/g)].map(m => m[1]);
  check('facts: the difficulty levels', diffs.length === 4 && diffs.every(d => full.includes(d)), diffs.join(', '));
  const ports = src('src/game/ports/ports.js'), ups = [...ports.matchAll(/\{ id: '\w+', name: '([^']+)', desc: '([^']+)', base: \d+, max: (\d) \}/g)];
  check('facts: the refits, their effect and their levels', ups.length === 6 && ups.every(([, name, desc, max]) => { const r = new RegExp(`\\| ${name} \\| ([^|]+) \\| ${max} \\|`).exec(full), pc = /\+\d+%/.exec(desc)?.[0]; return r && (!pc || r[1].includes(pc)); }), ups.map(u => u[1]).join(', '));
  const car = src('src/game/career.js'), ranks = /export const RANKS = \[([^\]]+)\]/.exec(car)[1].match(/'([^']+)'/g).map(s => s.slice(1, -1)).slice(1);
  check('facts: the ranks', ranks.length === 9 && full.includes(`${ranks.slice(0, -1).join(', ')} and ${ranks.at(-1)}`));
  check('facts: a day lasts six minutes', /BASE_SECONDS_PER_DAY = 360;/.test(car) && /A day lasts six real minutes/.test(full));
  check('facts: seven ships in the squadron', /FLEET = \{ max: 7,/.test(src('src/game/fleet.js')) && /can hold seven ships/.test(full));
  check('facts: browsers, as the loading screen says', /Safari \(16\.4 or later\)/.test(IDX) && /Safari 16\.4/.test(full));
  check('facts: every ship in the table', Object.values(SHIP_TYPES).every(t => full.includes(`| ${t.name} |`)) && COUNTS.ships === 27, `${COUNTS.ships} ships`);
  check('facts: README and guide agree on the numbers', [`${COUNTS.ships} ship types`, `${COUNTS.islands} islands`, `${COUNTS.ports} ports`, `${COUNTS.villages} fishing villages`, `${COUNTS.goods} trade goods`, 'six real minutes'].every(t => src('README.md').includes(t)));
}
// ---- the pages
const known = new Set(['/', '/legal.html', ...files.map(f => '/' + f.path.replace(/index\.html$/, '')), ...guideImages().map(i => '/' + i.path), ...fs.readdirSync('public/fonts').map(f => '/fonts/' + f)]);
const local = u => (u.startsWith(SITE) ? u.slice(SITE.length) || '/' : u);
for (const [i, f] of pages.entries()) {
  const h = f.body, p = PAGES[i], one = rx => (h.match(rx) || []).length === 1, bad = [];
  if (!one(/<title>/g) || p.title.length > 70) bad.push('title ' + p.title.length);
  if (p.desc.length < 70 || p.desc.length > 165) bad.push('description ' + p.desc.length);
  if (!h.includes(`<link rel="canonical" href="${pageUrl(p.slug)}" />`)) bad.push('canonical');
  if (!['og:title', 'og:description', 'og:url', 'og:image', 'og:image:alt'].every(k => h.includes(`property="${k}"`)) || !h.includes('summary_large_image')) bad.push('preview');
  if (!one(/<h1>/g)) bad.push('h1');
  if (/<script(?! type="application\/ld\+json">)/i.test(h)) bad.push('script');
  if (/undefined|NaN|\[object|\*\*|\]\(/.test(h)) bad.push('text not rendered');
  const ids = [...h.matchAll(/ id="([^"]+)"/g)].map(m => m[1]); if (new Set(ids).size !== ids.length) bad.push('duplicate id');
  let ld = null; try { ld = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(h)[1]); } catch { bad.push('structured data'); }
  if (ld && !ld['@graph'].some(x => x['@type'] === 'VideoGame')) bad.push('no VideoGame');
  if (p.slug === 'faq' && ld?.['@graph'][0].mainEntity?.length !== p.blocks[0].faq.length) bad.push('FAQ data');
  const lost = [...h.matchAll(/(?:href|src|content)="((?:https:\/\/tides-of-fortune\.fr|\/)[^"]*)"/g)].map(m => local(m[1])).filter(u => !known.has(u)); if (lost.length) bad.push('dead links ' + lost);
  if ((h.match(/<img /g) || []).length !== (h.match(/<img [^>]*alt="[^"]{10,}"/g) || []).length) bad.push('alt');
  check(`page ${f.path}`, !bad.length, bad.join(', '));
}
// ---- pictures
{
  const size = f => { const b = fs.readFileSync(f); for (let i = 2; i < b.length;) { const m = b[i + 1], len = b.readUInt16BE(i + 2); if (m >= 0xc0 && m <= 0xc2) return `${b.readUInt16BE(i + 7)}x${b.readUInt16BE(i + 5)}`; i += 2 + len; } };
  const wrong = guideImages().filter(i => !fs.existsSync(i.from) || (i.from.endsWith('.jpg') && size(i.from) !== (/\/og-/.test(i.from) ? '1200x630' : '1600x900')));
  check('pictures: all there, at the sizes the pages announce', !wrong.length, wrong.map(w => w.from).join(' '));
  const heavy = guideImages().filter(i => fs.existsSync(i.from) && fs.statSync(i.from).size > 600 * 1024);
  check('pictures: under 600 KB each (some previews refuse more)', !heavy.length, heavy.map(w => w.from).join(' '));
}
// ---- robots.txt, sitemap.xml, llms.txt
check('robots.txt: open to all, names the sitemap', /User-agent: \*\nAllow: \/\n/.test(get('robots.txt')) && !/Disallow/.test(get('robots.txt')) && get('robots.txt').includes(`Sitemap: ${SITE}/sitemap.xml`));
check('sitemap.xml: the game and every page, once', [SITE + '/', ...PAGES.map(p => pageUrl(p.slug))].every(u => get('sitemap.xml').split(`<loc>${u}</loc>`).length === 2));
check('llms.txt: title, summary, a link to every page and to the full text', /^# Tides of Fortune\n\n> /.test(get('llms.txt')) && PAGES.every(p => get('llms.txt').includes(`(${pageUrl(p.slug)}): `)) && get('llms.txt').includes(SITE + '/llms-full.txt'));
check('llms-full.txt: every page, addresses in full', PAGES.every(p => full.includes(`## ${p.h1}\n`)) && !/\]\(\//.test(full) && !/undefined|NaN/.test(full));
// ---- the game's own page
{
  const m = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(IDX); let d = null; try { d = JSON.parse(m[1]); } catch { /* reported below */ }
  check('index.html: its structured data is the guide’s (gameJsonLd)', JSON.stringify(d) === JSON.stringify(gameJsonLd()));
  check('index.html: canonical address, links to the guide without JavaScript', IDX.includes(`<link rel="canonical" href="${SITE}/" />`) && /<noscript>[\s\S]*href="\/guide\/"[\s\S]*<\/noscript>/.test(IDX));
}
// ---- the build
if (fs.existsSync('dist/tides-of-fortune.html')) {
  const off = files.filter(f => !fs.existsSync('dist/' + f.path) || src('dist/' + f.path) !== f.body).map(f => f.path).concat(guideImages().filter(i => !fs.existsSync('dist/' + i.path)).map(i => i.path));
  check('build: writes every page and picture of the guide', !off.length, off.join(' '));
}
const ok = results.every(Boolean);
console.log(`\n${results.filter(Boolean).length}/${results.length} ${ok ? 'OK' : 'FAILED'}`);
process.exit(ok ? 0 : 1);
