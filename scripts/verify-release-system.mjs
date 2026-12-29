#!/usr/bin/env node
/**
 * Kill Team: Chibi Ops — Post-Build System Integrity Verifier.
 *
 * Pure Node.js (zero external npm deps). Validates built artifacts after `vite build`
 * and `scripts/bundle-single.mjs`:
 *   1. `dist/index.html` + hashed JS/CSS asset existence, markers, zero external CDN leaks & size budgets
 *   2. `wechat-miniprogram/` (< 1.9 MB cap / < 120 KB target), JSON manifests & JS syntax
 *   3. `wechat-minigame/` JSON manifests & JS syntax
 *   4. `release/kill-team-pixel-standalone.html` (when `--standalone` is passed or file exists):
 *      self-contained HTML closure, zero external asset leaks, v2 CSS/JS markers & < 2.2 MB budget
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const DEFAULT_REPO_ROOT = path.resolve(__dirname, '..');

function walkFiles(dirPath, acc = []) {
  if (!fs.existsSync(dirPath)) return acc;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, acc);
    } else if (entry.isFile()) {
      acc.push(full);
    }
  }
  return acc;
}

function formatKb(bytes) {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function checkWebDist(repoRoot) {
  const errors = [];
  const metrics = {
    distTotalBytes: 0,
    jsBytes: 0,
    cssBytes: 0,
    jsFiles: [],
    cssFiles: [],
  };

  const distDir = path.join(repoRoot, 'dist');
  const indexPath = path.join(distDir, 'index.html');
  if (!fs.existsSync(indexPath)) {
    errors.push('Missing dist/index.html (run `vite build` first)');
    return { ok: false, errors, metrics };
  }

  const allDistFiles = walkFiles(distDir);
  metrics.distTotalBytes = allDistFiles.reduce(
    (sum, f) => sum + fs.statSync(f).size,
    0
  );
  if (metrics.distTotalBytes < 100_000 || metrics.distTotalBytes > 15_000_000) {
    errors.push(
      `dist/ total size ${formatKb(metrics.distTotalBytes)} outside sanity range (100 KB .. 15 MB)`
    );
  }

  const html = fs.readFileSync(indexPath, 'utf8');
  if (!/^<!doctype html>/i.test(html.trimStart())) {
    errors.push('dist/index.html missing <!doctype html> preamble');
  }
  if (!/<div\s+id=["']root["']\s*><\/div>/i.test(html)) {
    errors.push('dist/index.html missing <div id="root"></div> mount point');
  }

  // Check for external CDN leaks in script/link tags
  const extTagRe = /<(?:script|link)\b[^>]*(?:src|href)=["']https?:\/\/[^"']+["'][^>]*>/gi;
  const extMatches = html.match(extTagRe);
  if (extMatches && extMatches.length > 0) {
    errors.push(`dist/index.html leaks external CDN asset tag: ${extMatches[0]}`);
  }

  // Verify every local script src and link href resolves on disk
  const localRefRe = /<(?:script|link)\b[^>]*(?:src|href)=["']([^"']+)["'][^>]*>/gi;
  let m;
  while ((m = localRefRe.exec(html)) !== null) {
    const rawRef = m[1];
    if (/^(?:https?:|data:|mailto:|#)/i.test(rawRef)) continue;
    const normalized = rawRef.replace(/^\.?\//, '');
    const resolved = path.join(distDir, normalized);
    if (!fs.existsSync(resolved)) {
      errors.push(`dist/index.html references missing asset "${rawRef}"`);
      continue;
    }
    const stat = fs.statSync(resolved);
    if (stat.size === 0) {
      errors.push(`dist/ asset "${rawRef}" is empty (0 bytes)`);
    }
    if (normalized.endsWith('.js')) {
      metrics.jsFiles.push(normalized);
      metrics.jsBytes += stat.size;
    } else if (normalized.endsWith('.css')) {
      metrics.cssFiles.push(normalized);
      metrics.cssBytes += stat.size;
    }
  }

  if (metrics.jsFiles.length === 0) {
    errors.push('dist/index.html does not reference any built JS bundle');
  } else {
    const hasHashedJs = metrics.jsFiles.some((f) => /assets\/.+-[a-zA-Z0-9_-]+\.js$/.test(f));
    if (!hasHashedJs) {
      errors.push(`Expected hashed JS bundle under dist/assets/, found: ${metrics.jsFiles.join(', ')}`);
    }
    if (metrics.jsBytes < 200_000 || metrics.jsBytes > 6_000_000) {
      errors.push(`Built JS size ${formatKb(metrics.jsBytes)} outside budget (200 KB .. 6 MB)`);
    }
    const combinedJs = metrics.jsFiles
      .map((f) => fs.readFileSync(path.join(distDir, f), 'utf8'))
      .join('\n');
    for (const marker of ['kt_commander_account_v2', 'KT2-', 'pedestal_aquila_gold']) {
      if (!combinedJs.includes(marker)) {
        errors.push(`Built JS bundle missing expected v2 runtime marker "${marker}"`);
      }
    }
  }

  if (metrics.cssFiles.length === 0) {
    errors.push('dist/index.html does not reference any built CSS bundle');
  } else {
    const hasHashedCss = metrics.cssFiles.some((f) => /assets\/.+-[a-zA-Z0-9_-]+\.css$/.test(f));
    if (!hasHashedCss) {
      errors.push(`Expected hashed CSS bundle under dist/assets/, found: ${metrics.cssFiles.join(', ')}`);
    }
    if (metrics.cssBytes < 20_000 || metrics.cssBytes > 600_000) {
      errors.push(`Built CSS size ${formatKb(metrics.cssBytes)} outside budget (20 KB .. 600 KB)`);
    }
    const combinedCss = metrics.cssFiles
      .map((f) => fs.readFileSync(path.join(distDir, f), 'utf8'))
      .join('\n');
    for (const marker of ['--kt-capsule-pad-right', 'hub-top-account-bar', 'dice-skin-']) {
      if (!combinedCss.includes(marker)) {
        errors.push(`Built CSS bundle missing expected v2 style marker "${marker}"`);
      }
    }
  }

  return { ok: errors.length === 0, errors, metrics };
}

function checkWechatDirectory(repoRoot, dirName, requiredJsonChecks, maxBytes = null) {
  const errors = [];
  const root = path.join(repoRoot, dirName);
  const metrics = { totalBytes: 0, fileCount: 0, jsCount: 0 };

  if (!fs.existsSync(root)) {
    errors.push(`Missing ${dirName}/ directory`);
    return { ok: false, errors, metrics };
  }

  const files = walkFiles(root);
  metrics.fileCount = files.length;
  metrics.totalBytes = files.reduce((sum, f) => sum + fs.statSync(f).size, 0);

  if (metrics.totalBytes === 0) {
    errors.push(`${dirName}/ is empty`);
  }
  if (maxBytes !== null && metrics.totalBytes > maxBytes) {
    errors.push(
      `${dirName}/ size ${formatKb(metrics.totalBytes)} exceeds ${formatKb(maxBytes)} hard limit`
    );
  }

  for (const check of requiredJsonChecks) {
    const abs = path.join(root, check.rel);
    if (!fs.existsSync(abs)) {
      errors.push(`Missing ${dirName}/${check.rel}`);
      continue;
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(abs, 'utf8'));
      if (check.assertFn) {
        const msg = check.assertFn(parsed);
        if (msg) errors.push(`${dirName}/${check.rel}: ${msg}`);
      }
    } catch (err) {
      errors.push(
        `Invalid JSON in ${dirName}/${check.rel}: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  const jsFiles = files.filter((f) => f.endsWith('.js'));
  metrics.jsCount = jsFiles.length;
  if (jsFiles.length === 0) {
    errors.push(`No .js files found in ${dirName}/`);
  }
  for (const abs of jsFiles) {
    try {
      execFileSync(process.execPath, ['--check', abs], { stdio: 'pipe' });
    } catch (err) {
      const rel = path.relative(repoRoot, abs).split(path.sep).join('/');
      errors.push(
        `JS syntax error in ${rel}: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  return { ok: errors.length === 0, errors, metrics };
}

function checkStandaloneHtml(repoRoot, requireStandalone) {
  const standalonePath = path.join(repoRoot, 'release', 'kill-team-pixel-standalone.html');
  const exists = fs.existsSync(standalonePath);

  if (!exists) {
    if (requireStandalone) {
      return {
        ok: false,
        checked: true,
        errors: ['Missing release/kill-team-pixel-standalone.html (pass after scripts/bundle-single.mjs)'],
        metrics: { bytes: 0 },
      };
    }
    return { ok: true, checked: false, errors: [], metrics: { bytes: 0 } };
  }

  const errors = [];
  const bytes = fs.statSync(standalonePath).size;
  const MAX_STANDALONE_BYTES = 2200 * 1024; // < 2200 KB (2,252,800 bytes) release budget
  const MIN_STANDALONE_BYTES = 400_000;

  if (bytes < MIN_STANDALONE_BYTES || bytes > MAX_STANDALONE_BYTES) {
    errors.push(
      `Standalone HTML size ${formatKb(bytes)} outside budget (${formatKb(MIN_STANDALONE_BYTES)} .. ${formatKb(MAX_STANDALONE_BYTES)})`
    );
  }

  const html = fs.readFileSync(standalonePath, 'utf8');
  if (!/^<!doctype html>/i.test(html.trimStart())) {
    errors.push('Standalone HTML missing <!DOCTYPE html> preamble');
  }
  if (!/<div\s+id=["']root["']\s*><\/div>/i.test(html)) {
    errors.push('Standalone HTML missing <div id="root"></div>');
  }
  if (!/<style>[\s\S]{20000,}<\/style>/i.test(html)) {
    errors.push('Standalone HTML missing substantial inline <style> block');
  }
  const flagMatch =
    /<script>\s*window\.__KT_STANDALONE_SINGLEFILE__\s*=\s*true\s*;?\s*<\/script>/i.exec(html);
  if (!flagMatch) {
    errors.push(
      'Standalone HTML missing <script>window.__KT_STANDALONE_SINGLEFILE__=true;</script> boot flag'
    );
  }

  const lastScriptOpen = html.lastIndexOf('<script>');
  const lastScriptClose = html.lastIndexOf('</script>');
  const bodyClose = html.lastIndexOf('</body>');
  const hasValidMainScript =
    lastScriptOpen !== -1 &&
    lastScriptClose > lastScriptOpen + 200_000 &&
    bodyClose > lastScriptClose &&
    html.slice(lastScriptClose + '</script>'.length, bodyClose).trim() === '';
  if (!hasValidMainScript) {
    errors.push('Standalone HTML missing properly closed inline <script> block before </body>');
  } else if (flagMatch && flagMatch.index >= lastScriptOpen) {
    errors.push(
      'Standalone HTML must inject window.__KT_STANDALONE_SINGLEFILE__=true BEFORE the main bundle <script>'
    );
  }

  // Zero external script/stylesheet asset leaks (inline data: URI favicon is required & allowed)
  const headAndBodyOuter = html
    .replace(/<style>[\s\S]*?<\/style>/gi, '<style></style>')
    .replace(/<script>[\s\S]*?<\/script>/gi, '<script></script>');

  if (/<script\b[^>]*\bsrc=/i.test(headAndBodyOuter)) {
    errors.push('Standalone HTML must not include external <script src="..."> tags');
  }
  const linkHrefRe = /<link\b[^>]*\bhref=["']([^"']+)["'][^>]*>/gi;
  let linkMatch;
  while ((linkMatch = linkHrefRe.exec(headAndBodyOuter)) !== null) {
    if (!/^data:/i.test(linkMatch[1].trim())) {
      errors.push(
        `Standalone HTML must not include external <link href="${linkMatch[1]}"> tags`
      );
    }
  }
  if (
    !/<link\b[^>]*rel=["']icon["'][^>]*href=["']data:image\/svg\+xml;base64,[A-Za-z0-9+/=]{20,}["'][^>]*>/i.test(
      headAndBodyOuter
    )
  ) {
    errors.push(
      'Standalone HTML must inline public/favicon.svg as <link rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,..." />'
    );
  }

  for (const marker of [
    '杀戮小队：战棋对弈',
    '--kt-capsule-pad-right',
    'hub-top-account-bar',
    'kt_commander_account_v2',
    'KT2-',
    'pedestal_aquila_gold',
  ]) {
    if (!html.includes(marker)) {
      errors.push(`Standalone HTML missing expected v2 marker "${marker}"`);
    }
  }

  return { ok: errors.length === 0, checked: true, errors, metrics: { bytes } };
}

export function verifyReleaseSystem({
  repoRoot = DEFAULT_REPO_ROOT,
  requireStandalone = false,
} = {}) {
  const webDist = checkWebDist(repoRoot);
  const wechatMiniProgram = checkWechatDirectory(
    repoRoot,
    'wechat-miniprogram',
    [
      {
        rel: 'app.json',
        assertFn: (j) =>
          j?.window?.navigationStyle !== 'custom'
            ? 'window.navigationStyle must be "custom"'
            : !Array.isArray(j?.pages) || j.pages.length === 0
            ? 'pages must be a non-empty array'
            : null,
      },
      { rel: 'project.config.json' },
      {
        rel: 'pages/game/index.json',
        assertFn: (j) =>
          j?.navigationStyle !== 'custom' ? 'navigationStyle must be "custom"' : null,
      },
    ],
    1_900_000
  );
  const wechatMiniGame = checkWechatDirectory(
    repoRoot,
    'wechat-minigame',
    [
      {
        rel: 'game.json',
        assertFn: (j) =>
          j?.deviceOrientation !== 'portrait' && j?.deviceOrientation !== 'landscape'
            ? 'deviceOrientation must be "portrait" or "landscape"'
            : null,
      },
      { rel: 'project.config.json' },
    ],
    null
  );
  const standalone = checkStandaloneHtml(repoRoot, requireStandalone);

  const ok = webDist.ok && wechatMiniProgram.ok && wechatMiniGame.ok && standalone.ok;
  return {
    ok,
    webDist,
    wechatMiniProgram,
    wechatMiniGame,
    standalone,
  };
}

export function runReleaseVerification({
  rootDir = DEFAULT_REPO_ROOT,
  checkStandalone = false,
} = {}) {
  return verifyReleaseSystem({
    repoRoot: rootDir,
    requireStandalone: checkStandalone,
  });
}

// ==================== CLI ENTRYPOINT ====================

const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === __filename;

if (isMainModule) {
  const requireStandalone = process.argv.includes('--standalone');
  const rootArgIdx = process.argv.indexOf('--root');
  const cliRoot =
    rootArgIdx !== -1 && process.argv[rootArgIdx + 1]
      ? path.resolve(process.argv[rootArgIdx + 1])
      : process.env.KT_REPO_ROOT
      ? path.resolve(process.env.KT_REPO_ROOT)
      : DEFAULT_REPO_ROOT;
  const report = verifyReleaseSystem({
    repoRoot: cliRoot,
    requireStandalone,
  });

  console.log('\n=== Kill Team: Chibi Ops — Post-Build Release System Verifier ===');
  const sections = [
    {
      label: `Web Dist (dist/ total ${formatKb(report.webDist.metrics.distTotalBytes)}, JS ${formatKb(report.webDist.metrics.jsBytes)}, CSS ${formatKb(report.webDist.metrics.cssBytes)})`,
      res: report.webDist,
    },
    {
      label: `WeChat Mini-Program Shell (${formatKb(report.wechatMiniProgram.metrics.totalBytes)} < 1900 KB, ${report.wechatMiniProgram.metrics.jsCount} JS files)`,
      res: report.wechatMiniProgram,
    },
    {
      label: `WeChat Mini-Game Shell (${formatKb(report.wechatMiniGame.metrics.totalBytes)}, ${report.wechatMiniGame.metrics.jsCount} JS files)`,
      res: report.wechatMiniGame,
    },
    {
      label: report.standalone.checked
        ? `Standalone Preact HTML (${formatKb(report.standalone.metrics.bytes)} < 2200 KB)`
        : 'Standalone Preact HTML (skipped — not built yet, pass --standalone to require)',
      res: report.standalone,
    },
  ];

  for (const s of sections) {
    const tag = s.res.ok ? 'PASS' : 'FAIL';
    console.log(`  [${tag}] ${s.label}`);
    for (const err of s.res.errors) {
      console.log(`         -> ${err}`);
    }
  }
  console.log('-----------------------------------------------------------------\n');

  if (!report.ok) {
    process.exit(1);
  }
}
