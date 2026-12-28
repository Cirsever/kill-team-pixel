import fs from 'node:fs';
import path from 'node:path';
import { browserslistToTargets, transform as transformCss } from 'lightningcss';
import { build } from 'vite';

const outDir = path.resolve('dist-standalone');

await build({
  configFile: false,
  base: './',
  resolve: {
    alias: {
      react: 'preact/compat',
      'react-dom': 'preact/compat',
      'react-dom/client': 'preact/compat/client',
      'react/jsx-runtime': 'preact/jsx-runtime',
    },
  },
  esbuild: {
    jsx: 'automatic',
    jsxImportSource: 'preact',
    legalComments: 'none',
  },
  build: {
    outDir,
    emptyOutDir: true,
    cssCodeSplit: false,
    cssMinify: 'lightningcss',
    assetsInlineLimit: 10000000,
    rolldownOptions: {
      input: path.resolve('src/main.tsx'),
      treeshake: {
        propertyReadSideEffects: false,
        unknownGlobalSideEffects: false,
      },
      output: {
        format: 'iife',
        name: 'KillTeamChibiOps',
        entryFileNames: 'bundle.js',
        assetFileNames: 'bundle.[ext]',
      },
    },
  },
});

const cssPath = path.join(outDir, 'bundle.css');
const jsPath = path.join(outDir, 'bundle.js');
const faviconPath = path.resolve('public', 'favicon.svg');
const faviconB64 = fs.readFileSync(faviconPath).toString('base64');
const rawCss = fs.existsSync(cssPath)
  ? fs.readFileSync(cssPath, 'utf8').replace(/\n?\/\*\$vite\$:\d+\*\/\s*$/, '')
  : '';
const css = rawCss
  ? transformCss({
      filename: 'bundle.css',
      code: Buffer.from(rawCss),
      minify: true,
      targets: browserslistToTargets(['chrome >= 109', 'safari >= 16']),
    }).code.toString('utf8')
  : '';
const js = fs
  .readFileSync(jsPath, 'utf8')
  .replace(/<\/script>/gi, '<\\/script>');

const html = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width, initial-scale=1.0"/><link rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,${faviconB64}" /><title>杀戮小队：战棋对弈 · Kill Team Chibi Ops</title><style>${css}</style></head><body><div id="root"></div><script>window.__KT_STANDALONE_SINGLEFILE__=true;</script><script>${js}</script></body></html>`;

const releaseDir = path.resolve('release');
fs.mkdirSync(releaseDir, { recursive: true });
const outPath = path.join(releaseDir, 'kill-team-pixel-standalone.html');
fs.writeFileSync(outPath, html, 'utf8');
fs.rmSync(outDir, { recursive: true, force: true });
console.log(
  `Bundled Preact IIFE standalone HTML -> ${outPath} (${(
    fs.statSync(outPath).size / 1024
  ).toFixed(1)} KB)`
);
