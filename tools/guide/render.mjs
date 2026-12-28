// The guide (/guide/): plain pages beside the game that explain it to players, search engines and AI assistants, which
// cannot read the game itself (a canvas drawn by script). Texts: tools/guide/content.mjs. Written into dist/ by
// tools/build.mjs, made on the fly by the dev server (vite.config.js). Pure, importable in node; no script in the pages.
// API:
//   guideFiles()    [{ path, type, body }] every text file, path relative to the site's root:
//                   guide/index.html, guide/<slug>.html, robots.txt, sitemap.xml, llms.txt, llms-full.txt
//   guideImages()   [{ path, from }] pictures: published path, file in the repository (docs/share/guide/)
//   pageUrl(slug)   address of a page on the published site
//   gameJsonLd()    the game as schema.org data (the same as the block of index.html, checked by tools/test-guide.mjs)
// Previews and browsers: every page has its own title, description, canonical address and 1200 × 630 link-preview picture.
import { PAGES, PICTURES, SITE, REPO, UPDATED } from './content.mjs';
import { FEED } from '../../src/data/feed.js';

const pathOf = slug => (slug ? `/guide/${slug}.html` : '/guide/');
export const pageUrl = slug => SITE + pathOf(slug);
const ogOf = p => `/guide/img/og-${p.slug || 'game'}.jpg`;
const DATE = new Date(UPDATED + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---- texts → HTML: escaped, then **bold**, [label](address) and bare addresses
function inline(t) {
  const keep = [], hold = h => `\u0000${keep.push(h) - 1}\u0000`;
  return esc(t)
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, l, u) => hold(`<a href="${u}">${l}</a>`))
    .replace(/https:\/\/[^\s<)]+?(?=[.,;:]?(?:[\s)]|$))/g, u => hold(`<a href="${u}">${u.replace(/^https:\/\//, '')}</a>`))
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, m => hold(`<a href="mailto:${m}">${m}</a>`))
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\u0000(\d+)\u0000/g, (_, i) => keep[i]);
}
const anchor = t => t.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const figure = (key, big) => { const p = PICTURES[key]; return `<figure${big ? ' class="top"' : ''}><img src="/guide/img/${key}.jpg" width="1600" height="900" alt="${esc(p.alt)}"${big ? ' fetchpriority="high"' : ' loading="lazy"'} /><figcaption>${esc(p.cap)}</figcaption></figure>`; };
const numeric = v => typeof v === 'number' || /^[\d,.]+$/.test(v);

function blockHtml(b) {
  if (typeof b === 'string') return `<p>${inline(b)}</p>`;
  if (b.h2) return `<h2 id="${anchor(b.h2)}">${esc(b.h2)}</h2>`;
  if (b.h3) return `<h3>${esc(b.h3)}</h3>`;
  if (b.ul) return `<ul>${b.ul.map(x => `<li>${inline(x)}</li>`).join('')}</ul>`;
  if (b.ol) return `<ol>${b.ol.map(x => `<li>${inline(x)}</li>`).join('')}</ol>`;
  if (b.fig) return figure(b.fig);
  if (b.copy) return `<blockquote><p>${esc(b.copy)}</p></blockquote>`;
  if (b.pics) return `<div class="pics">${Object.entries(PICTURES).map(([k, p]) => `<figure><a href="/guide/img/${k}.jpg"><img src="/guide/img/${k}.jpg" width="1600" height="900" alt="${esc(p.alt)}" loading="lazy" /></a><figcaption>${esc(p.cap)}</figcaption></figure>`).join('')}</div>`;
  if (b.faq) return b.faq.map(([q, a]) => `<h2 id="${anchor(q)}">${esc(q)}</h2>\n<p>${inline(a)}</p>`).join('\n');
  if (b.table) {
    const { head, rows, caption } = b.table, num = head.map((_, i) => rows.every(r => numeric(r[i])));
    const th = head.some(Boolean) && head[0] !== '' ? `<thead><tr>${head.map((h, i) => `<th scope="col"${num[i] ? ' class="n"' : ''}>${esc(h)}</th>`).join('')}</tr></thead>` : '';
    return `<div class="scroll" tabindex="0" role="region" aria-label="${esc(caption || head.filter(Boolean).join(', '))}"><table${head.length > 6 ? ' class="wide"' : ''}>${caption ? `<caption>${esc(caption)}</caption>` : ''}${th}<tbody>${rows.map(r => `<tr>${r.map((v, i) => (i ? `<td${num[i] ? ' class="n"' : ''}>${inline(v)}</td>` : `<th scope="row">${inline(v)}</th>`)).join('')}</tr>`).join('')}</tbody></table></div>`;
  }
  throw new Error('guide: unknown block ' + JSON.stringify(b).slice(0, 80));
}

// ---- schema.org data
export function gameJsonLd() {
  return {
    '@context': 'https://schema.org', '@type': 'VideoGame', '@id': SITE + '/#game', name: 'Tides of Fortune', url: SITE + '/',
    description: PAGES[0].desc, image: SITE + '/og-image.jpg', genre: ['Open world', 'Naval combat', 'Sailing', 'Action-adventure'],
    gamePlatform: 'Web browser', applicationCategory: 'GameApplication', operatingSystem: 'Windows, macOS, Linux',
    browserRequirements: 'Requires WebGL 2 and a keyboard and mouse', playMode: 'SinglePlayer', inLanguage: 'en', isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR', availability: 'https://schema.org/InStock' },
    author: { '@type': 'Person', name: 'Adrien Pétillot' }, license: 'https://polyformproject.org/licenses/noncommercial/1.0.0', sameAs: [REPO],
  };
}
function pageJsonLd(p) {
  const url = pageUrl(p.slug), faq = p.blocks.find(b => b.faq)?.faq;
  const page = {
    '@type': faq ? 'FAQPage' : 'WebPage', '@id': url + '#page', url, name: p.title, headline: p.h1, description: p.desc, inLanguage: 'en', dateModified: UPDATED,
    primaryImageOfPage: SITE + ogOf(p), about: { '@id': SITE + '/#game' },
    ...(faq ? { mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) } : {}),
  };
  const trail = [['Tides of Fortune', SITE + '/'], ['Guide', pageUrl('')], ...(p.slug ? [[p.nav, url]] : [])];
  const { '@context': _, ...game } = gameJsonLd();
  return { '@context': 'https://schema.org', '@graph': [page, game, { '@type': 'BreadcrumbList', itemListElement: trail.map(([name, item], i) => ({ '@type': 'ListItem', position: i + 1, name, item })) }] };
}
const ld = o => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`;

// ---- the page: the loading screen's night sea, the parchment of the game's sheets, the game's own fonts
const face = (fam, style, weight, file) => `@font-face{font-family:'${fam}';font-style:${style};font-weight:${weight};font-display:swap;src:url(/fonts/${file}.woff2) format('woff2')}`;
const CSS = `${face('IM Fell English SC', 'normal', 400, 'im-fell-english-sc-latin-400-normal')}
${face('Spectral', 'normal', 400, 'spectral-latin-400-normal')}
${face('Spectral', 'italic', 400, 'spectral-latin-400-italic')}
${face('Spectral', 'normal', 600, 'spectral-latin-600-normal')}
*{box-sizing:border-box}
html{background:#0b1620;scroll-behavior:smooth}
body{margin:0;color:#2a1c10;font:400 18px/1.6 Spectral,Georgia,'Times New Roman',serif;background:radial-gradient(120% 50em at 50% 0,#1d3a4d 0%,#10222f 55%,#0b1620 100%) no-repeat #0b1620}
header,main,footer{max-width:62rem;margin:0 auto;padding-inline:1.25rem}
header{padding-block:1.4rem 1.2rem;color:#f3e6c4}
.brand{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.6rem 1.5rem}
.brand>a:first-child{font:400 1.9rem/1.1 'IM Fell English SC',Georgia,serif;color:#f1d68a;text-decoration:none}
.play{display:inline-block;padding:.5rem 1.3rem;border:1px solid #6e4a14;border-radius:.3rem;background:linear-gradient(180deg,#f1d488,#c9a24a 55%,#a67c2e);color:#2a1908;font-weight:600;text-decoration:none;box-shadow:0 .2rem .6rem rgba(0,0,0,.45)}
.play:hover{background:linear-gradient(180deg,#fbe7a6,#d9b55a 55%,#b88a33)}
nav ul{display:flex;flex-wrap:wrap;gap:.1rem 1.3rem;list-style:none;margin:.9rem 0 0;padding:0}
nav a{display:inline-block;padding:.35rem 0;color:#efe0b8;text-decoration:none;border-bottom:2px solid transparent}
nav a:hover{border-color:#c9a24a}nav a[aria-current]{color:#fff5cf;border-color:#f1d488}
main{padding:0;border-radius:.3rem;overflow:hidden;background:linear-gradient(180deg,#f5e9c9,#eddcb3);box-shadow:0 1rem 3rem rgba(0,0,0,.55)}
.in{padding:2rem clamp(1.25rem,5vw,4rem) 2.4rem}
figure{margin:1.8rem 0}figure img{display:block;width:100%;height:auto;border-radius:.2rem;background:#10222f}
figure.top{margin:0;position:relative}figure.top img{border-radius:0;aspect-ratio:2/1;object-fit:cover}
figcaption{margin-top:.45rem;font-style:italic;font-size:.94rem;color:#5a4128}
figure.top figcaption{padding:0 clamp(1.25rem,5vw,4rem)}
h1,h2,h3{font-family:'IM Fell English SC',Georgia,serif;font-weight:400;line-height:1.15;text-wrap:balance}
h1{font-size:clamp(2rem,5vw,3rem);margin:0 0 .8rem}
h2{font-size:1.65rem;margin:2.3rem 0 .5rem;color:#6b1a12}h3{font-size:1.25rem;margin:1.4rem 0 .3rem}
p,li,blockquote{max-width:42rem}p{margin:.7rem 0}li{margin:.45rem 0}ul,ol{padding-left:1.4rem}
.lead{font-size:1.2rem;line-height:1.55}
a{color:#8e1b1b;text-underline-offset:.15em}a:focus-visible,.scroll:focus-visible{outline:3px solid #2f6b86;outline-offset:3px}
blockquote{margin:.4rem 0 1.2rem;padding:.7rem 1.1rem;background:rgba(255,250,232,.65);border:1px solid rgba(70,42,14,.28);border-radius:.2rem}blockquote p{margin:0}
.scroll{overflow-x:auto;margin:1.1rem 0}
table{border-collapse:collapse;width:100%;font-size:1rem;line-height:1.4}
caption{caption-side:bottom;text-align:left;padding-top:.6rem;font-style:italic;font-size:.94rem;color:#5a4128}
th,td{padding:.5rem .9rem .5rem 0;text-align:left;vertical-align:top;border-bottom:1px solid rgba(70,42,14,.24)}
thead th{font-weight:600;color:#5a4128;border-bottom-width:2px;vertical-align:bottom}tbody th{font-weight:600}
.n{text-align:right;font-variant-numeric:tabular-nums lining-nums}table.wide{min-width:50rem}table.wide th,table.wide td{white-space:nowrap}
.pics{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,19rem),1fr));gap:1.4rem}.pics figure{margin:0}
.next{margin-top:2.6rem;padding-top:1.4rem;border-top:1px solid rgba(70,42,14,.35)}.next p{margin:0 0 1rem}
footer{padding-block:1.4rem 2.4rem;color:#d9c9a0;font-size:.98rem}footer a{color:#efe0b8}footer p{margin:.3rem 0;max-width:none}
@media(max-width:600px){body{font-size:17px}.brand>a:first-child{font-size:1.6rem}nav a{padding:.2rem 0}h2{font-size:1.45rem}.in{padding-top:1.5rem}figure.top img{aspect-ratio:16/9}}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}}`;

function pageHtml(p) {
  const url = pageUrl(p.slug), og = SITE + ogOf(p), at = PAGES.indexOf(p), next = PAGES[(at + 1) % PAGES.length];
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(p.title)}</title>
<meta name="description" content="${esc(p.desc)}" />
<link rel="canonical" href="${url}" />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="Tides of Fortune" />
<meta property="og:title" content="${esc(p.title)}" />
<meta property="og:description" content="${esc(p.desc)}" />
<meta property="og:url" content="${url}" />
<meta property="og:image" content="${og}" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta property="og:image:alt" content="${esc(`${p.og}. ${PICTURES[p.shot].alt}`)}" />
<meta name="twitter:card" content="summary_large_image" />
<link rel="icon" href="/guide/img/icon.svg" type="image/svg+xml" />
<style>
${CSS}
</style>
${ld(pageJsonLd(p))}
</head>
<body>
<header>
<div class="brand"><a href="/guide/">Tides of Fortune</a><a class="play" href="/">Play now</a></div>
<nav aria-label="Guide"><ul>${PAGES.map(q => `<li><a href="${pathOf(q.slug)}"${q === p ? ' aria-current="page"' : ''}>${esc(q.nav)}</a></li>`).join('')}</ul></nav>
</header>
<main>
${figure(p.shot, true)}
<div class="in">
<h1>${esc(p.h1)}</h1>
<p class="lead">${inline(p.lead)}</p>
${p.blocks.map(blockHtml).join('\n')}
<div class="next"><p>Next: <a href="${pathOf(next.slug)}">${esc(next.h1)}</a></p><a class="play" href="/">Play now</a></div>
</div>
</main>
<footer>
<p>Updated <time datetime="${UPDATED}">${DATE}</time>. Free to play at <a href="/">tides-of-fortune.fr</a>.</p>
<p><a href="/legal.html">Legal notice and privacy</a> · <a href="${REPO}">Source code</a> · <a href="mailto:${FEED.address}">${FEED.address}</a></p>
</footer>
</body>
</html>
`;
}

// ---- texts → Markdown (llms-full.txt)
const abs = t => String(t).replace(/\]\(\//g, `](${SITE}/`);
const cell = v => abs(v).replace(/\|/g, '\\|');
function blockMd(b) {
  if (typeof b === 'string') return abs(b);
  if (b.h2) return `### ${b.h2}`;
  if (b.h3) return `#### ${b.h3}`;
  if (b.ul) return b.ul.map(x => `- ${abs(x)}`).join('\n');
  if (b.ol) return b.ol.map((x, i) => `${i + 1}. ${abs(x)}`).join('\n');
  if (b.fig) return `![${PICTURES[b.fig].alt}](${SITE}/guide/img/${b.fig}.jpg)`;
  if (b.copy) return `> ${b.copy}`;
  if (b.pics) return Object.entries(PICTURES).map(([k, p]) => `- [${p.cap}](${SITE}/guide/img/${k}.jpg)`).join('\n');
  if (b.faq) return b.faq.map(([q, a]) => `### ${q}\n\n${abs(a)}`).join('\n\n');
  const { head, rows, caption } = b.table, line = r => `| ${r.map(cell).join(' | ')} |`;
  return [line(head), line(head.map(() => '---')), ...rows.map(line)].join('\n') + (caption ? `\n\n${caption}` : '');
}
const pageMd = p => `## ${p.h1}\n\nSource: ${pageUrl(p.slug)}\n\n${abs(p.lead)}\n\n${p.blocks.map(blockMd).join('\n\n')}`;

// llms.txt (https://llmstxt.org): title, summary, notes, then the lists of links
function llmsTxt() {
  const link = p => `- [${p.h1}](${pageUrl(p.slug)}): ${p.desc}`, main = PAGES.filter(p => p.slug !== 'press');
  return `# Tides of Fortune

> ${PAGES[0].lead}

- Play: ${SITE}/
- Price: free, no purchase, no advertising, no account
- Platform: web browser on a computer, keyboard and mouse; not on phones or tablets
- Players: one; there is no multiplayer mode
- Language: English
- Author: Adrien Pétillot (independent project). Contact: ${FEED.address}
- Figures on these pages come from the game's own data, updated ${DATE}

## Guide

${main.map(link).join('\n')}

## Pictures and texts

${link(PAGES.find(p => p.slug === 'press'))}

## Optional

- [The whole guide in one file](${SITE}/llms-full.txt): every page above, in Markdown
- [Source code and technical notes](${REPO}): three.js, WebGL 2, PolyForm Noncommercial 1.0.0 licence
- [Legal notice and privacy](${SITE}/legal.html)
`;
}
const llmsFull = () => `# Tides of Fortune: the complete guide\n\n> ${PAGES[0].lead}\n\nUpdated ${DATE}. Play: ${SITE}/\n\n${PAGES.map(pageMd).join('\n\n')}\n`;

// the pages and the game are open to every crawler; the feed's data and the game's code files are of no use to them
const robotsTxt = () => `# Everyone is welcome aboard: search engines, link previews and AI assistants.
User-agent: *
Allow: /

Sitemap: ${SITE}/sitemap.xml
`;
const sitemapXml = () => `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
<url><loc>${SITE}/</loc><image:image><image:loc>${SITE}/og-image.jpg</image:loc></image:image></url>
${PAGES.map(p => { const pics = p.blocks.some(b => b.pics) ? Object.keys(PICTURES) : [...new Set([p.shot, ...p.blocks.filter(b => b.fig).map(b => b.fig)])];
    return `<url><loc>${pageUrl(p.slug)}</loc><lastmod>${UPDATED}</lastmod>${pics.map(k => `<image:image><image:loc>${SITE}/guide/img/${k}.jpg</image:loc></image:image>`).join('')}</url>`; }).join('\n')}
</urlset>
`;

export function guideFiles() {
  return [
    ...PAGES.map(p => ({ path: p.slug ? `guide/${p.slug}.html` : 'guide/index.html', type: 'text/html; charset=utf-8', body: pageHtml(p) })),
    { path: 'robots.txt', type: 'text/plain; charset=utf-8', body: robotsTxt() },
    { path: 'sitemap.xml', type: 'application/xml; charset=utf-8', body: sitemapXml() },
    { path: 'llms.txt', type: 'text/plain; charset=utf-8', body: llmsTxt() },
    { path: 'llms-full.txt', type: 'text/plain; charset=utf-8', body: llmsFull() },
  ];
}
export function guideImages() {
  return [...Object.keys(PICTURES).map(k => `${k}.jpg`), ...PAGES.map(p => ogOf(p).split('/').pop()), 'icon.svg'].map(f => ({ path: `guide/img/${f}`, from: `docs/share/guide/${f}` }));
}
