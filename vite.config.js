import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// `npm run build` (published, Vercel) → dist/: tides-of-fortune.html + assets/ (the game's code, split: the port screen,
// the land battle, the sneaking and the showcases are separate files fetched when needed) + data/ (ship plans)
// + fonts/ (public/fonts).
// `npm run build:single` (`--mode single`) → dist-single/tides-of-fortune.html: everything in one self-contained file
// that runs offline, fonts included: nothing is fetched from outside. See tools/build.mjs.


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
    plugins: single ? [viteSingleFile({ removeViteModuleLoader: true })] : [],
  };
});
