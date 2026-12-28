import fs from 'node:fs';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// `npm run build` (published, Vercel) → dist/: tides-of-fortune.html + assets/ (the game's code, split: the port screen,
// the land battle, the sneaking and the showcases are separate files fetched when needed) + data/ (ship plans)
// + fonts/ (public/fonts) + legal.html + guide/ (tools/guide/).
// `npm run build:single` (`--mode single`) → dist-single/tides-of-fortune.html: everything in one self-contained file
// that runs offline, fonts included: nothing is fetched from outside. See tools/build.mjs.

// dev server: legal.html (legal notice and privacy), which tools/build.mjs writes beside the built game, made on the
// fly from its source, src/data/legal.js
const legalPage = () => ({
  name: 'tof-legal-page',
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      if ((req.url || '').split('?')[0] !== '/legal.html') return next();
      try { const m = await server.ssrLoadModule('/src/data/legal.js'); res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(m.legalPage()); }
      catch (e) { next(e); }
    });
  },
});

// dev server: the guide (tools/guide/), written by tools/build.mjs in the published build. Read once: restart after a change
const guide = () => ({
  name: 'tof-guide',
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      const url = (req.url || '').split('?')[0].slice(1).replace(/^guide\/?$/, 'guide/index.html');
      if (!/^(guide\/|robots\.txt$|sitemap\.xml$|llms(-full)?\.txt$)/.test(url)) return next();
      try {
        const m = await import('./tools/guide/render.mjs'), f = m.guideFiles().find(x => x.path === url), i = m.guideImages().find(x => x.path === url);
        if (!f && !i) return next();
        res.setHeader('Content-Type', f ? f.type : url.endsWith('.svg') ? 'image/svg+xml' : 'image/jpeg'); res.end(f ? f.body : fs.readFileSync(i.from));
      } catch (e) { next(e); }
    });
  },
});

export default defineConfig(({ command, mode }) => {
  const single = mode === 'single';
  return {
    base: './',
    // the build excludes the optional GLB duel captain (?captain=glb stays a dev-only toggle)
    define: { __NO_GLB_CAPTAIN__: command === 'build' ? 'true' : 'false' },
    server: { host: '127.0.0.1', port: 5173, strictPort: true, hmr: false },
    build: {
      target: 'es2022', assetsInlineLimit: 100000000, chunkSizeWarningLimit: 50000, cssCodeSplit: false,
      // split build: <link rel="modulepreload"> for the code the main file imports (three.js...), fetched in parallel
      // with it rather than after it; and the parts of a part fetched on demand together with it
      modulePreload: single ? false : { polyfill: false },
      outDir: single ? 'dist-single' : 'dist',
      // three.js in a chunk of its own: same name from one release to the next while three is not updated, so a
      // returning player's browser keeps it (assets/ is cached for good, vercel.json)
      ...(single ? {} : { rollupOptions: { output: { manualChunks: (id) => (id.includes('/node_modules/three/') ? 'three' : undefined) } } }),
    },
    plugins: [legalPage(), guide(), ...(single ? [viteSingleFile({ removeViteModuleLoader: true })] : [])],
  };
});
