#!/usr/bin/env node
/**
 * Kill Team: Chibi Ops — Shift-Left Engineering & Dual-Platform Invariant Linter.
 *
 * Pure Node.js (zero external npm deps). Enforces 42 hard gates:
 *   - INV-01..26: Gameplay rules, KT3E multi-rule guards, progression/economy safety, engine lifecycle safety, visual budget, UI polish, single floating AI toast, 6 pure TS engine layers, standalone client architecture, mobile viewport/tactical snap/anti-clipping, compact killteam.cn datacards/zero-icon glossary, v4 dark tactical terminal lobby + 1:1 token renderer + threat telemetry + smart dice + 3-form-factor split-screen, v4.1 tactical audio & adaptive soundscape & cross-file parity
 *   - WX-01..16 : Web + WeChat Mini-Program + WeChat Mini-Game + Static-Host & Standalone Zero-404 portability & safety
 *
 * Exports every rule checker so Vitest can prove negative ("watch-it-fail") detection.
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const DEFAULT_REPO_ROOT = path.resolve(__dirname, '..');

// ==================== COMMENT & STRING STRIPPING HELPERS ====================

/**
 * Strips JS/TS `//` and `/* ... *\/` comments while preserving exact newline counts
 * and preserving string / template literal contents intact.
 */
export function stripJsCommentsPreservingLines(source) {
  const len = source.length;
  const parts = [];
  let i = 0;
  let segStart = 0;

  while (i < len) {
    const ch = source[i];
    if (ch === '/' && i + 1 < len) {
      const next = source[i + 1];
      if (next === '/') {
        if (i > segStart) parts.push(source.slice(segStart, i));
        const nl = source.indexOf('\n', i + 2);
        const end = nl === -1 ? len : nl;
        parts.push(' '.repeat(end - i));
        i = end;
        segStart = i;
        continue;
      }
      if (next === '*') {
        if (i > segStart) parts.push(source.slice(segStart, i));
        const close = source.indexOf('*/', i + 2);
        const end = close === -1 ? len : close + 2;
        parts.push(source.slice(i, end).replace(/[^\n]/g, ' '));
        i = end;
        segStart = i;
        continue;
      }
    } else if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch;
      i += 1;
      while (i < len) {
        const c = source[i];
        if (c === '\\') {
          i += 2;
          continue;
        }
        i += 1;
        if (c === quote) break;
      }
      continue;
    }
    i += 1;
  }

  if (segStart === 0) return source;
  if (segStart < len) parts.push(source.slice(segStart));
  return parts.join('');
}

/**
 * Strips JS/TS comments AND replaces single/double/template string interiors with spaces
 * while preserving exact line numbers and template `${...}` expressions.
 */
export function stripJsCommentsAndStringsPreservingLines(source) {
  const len = source.length;
  const parts = [];
  let i = 0;
  let segStart = 0;
  let templateExprDepth = 0;

  while (i < len) {
    const ch = source[i];
    if (ch === '/' && i + 1 < len) {
      const next = source[i + 1];
      if (next === '/') {
        if (i > segStart) parts.push(source.slice(segStart, i));
        const nl = source.indexOf('\n', i + 2);
        const end = nl === -1 ? len : nl;
        parts.push(' '.repeat(end - i));
        i = end;
        segStart = i;
        continue;
      }
      if (next === '*') {
        if (i > segStart) parts.push(source.slice(segStart, i));
        const close = source.indexOf('*/', i + 2);
        const end = close === -1 ? len : close + 2;
        parts.push(source.slice(i, end).replace(/[^\n]/g, ' '));
        i = end;
        segStart = i;
        continue;
      }
    } else if (ch === "'" || ch === '"') {
      const quote = ch;
      // Keep opening quote verbatim
      parts.push(source.slice(segStart, i + 1));
      const innerStart = i + 1;
      i = innerStart;
      while (i < len) {
        const c = source[i];
        if (c === '\\' && i + 1 < len) {
          i += 2;
          continue;
        }
        if (c === quote || c === '\n') {
          break;
        }
        i += 1;
      }
      const inner = source.slice(innerStart, i);
      if (inner.length > 0) {
        parts.push(inner.includes('\n') ? inner.replace(/[^\n]/g, ' ') : ' '.repeat(inner.length));
      }
      if (i < len) {
        // Keep closing quote or newline verbatim
        parts.push(source[i]);
        i += 1;
      }
      segStart = i;
      continue;
    } else if (ch === '`' || (templateExprDepth > 0 && ch === '}')) {
      if (ch === '}') {
        templateExprDepth -= 1;
      }
      parts.push(source.slice(segStart, i + 1));
      let innerStart = i + 1;
      i = innerStart;
      while (i < len) {
        const c = source[i];
        if (c === '\\' && i + 1 < len) {
          i += 2;
          continue;
        }
        if (c === '$' && i + 1 < len && source[i + 1] === '{') {
          const inner = source.slice(innerStart, i);
          if (inner.length > 0) {
            parts.push(
              inner.includes('\n') ? inner.replace(/[^\n]/g, ' ') : ' '.repeat(inner.length)
            );
          }
          parts.push('${');
          templateExprDepth += 1;
          i += 2;
          segStart = i;
          break;
        }
        if (c === '`') {
          const inner = source.slice(innerStart, i);
          if (inner.length > 0) {
            parts.push(
              inner.includes('\n') ? inner.replace(/[^\n]/g, ' ') : ' '.repeat(inner.length)
            );
          }
          parts.push('`');
          i += 1;
          segStart = i;
          break;
        }
        i += 1;
      }
      if (i >= len && innerStart <= len) {
        const inner = source.slice(innerStart, len);
        if (inner.length > 0) {
          parts.push(
            inner.includes('\n') ? inner.replace(/[^\n]/g, ' ') : ' '.repeat(inner.length)
          );
        }
        segStart = len;
      }
      continue;
    }
    i += 1;
  }

  if (segStart === 0) return source;
  if (segStart < len) parts.push(source.slice(segStart));
  return parts.join('');
}

/**
 * Strips CSS `/* ... *\/` comments while preserving exact line numbers.
 */
export function stripCssCommentsPreservingLines(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, (match) =>
    match.replace(/[^\n]/g, ' ')
  );
}

function getLineNumberFromIndex(text, index) {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i += 1) {
    if (text[i] === '\n') line += 1;
  }
  return line;
}

const LARGE_STRIP_CACHE_COMMENTS = new Map();
const LARGE_STRIP_CACHE_ALL = new Map();
const LARGE_STRIP_CACHE_CSS = new Map();
const MAX_LARGE_STRIP_CACHE = 64;

function getCachedStripped(raw, stripMode) {
  const cache =
    stripMode === 'css'
      ? LARGE_STRIP_CACHE_CSS
      : stripMode === 'comments_and_strings'
      ? LARGE_STRIP_CACHE_ALL
      : LARGE_STRIP_CACHE_COMMENTS;
  if (raw.length >= 16_384) {
    const hit = cache.get(raw);
    if (hit !== undefined) return hit;
  }
  const cleaned =
    stripMode === 'css'
      ? stripCssCommentsPreservingLines(raw)
      : stripMode === 'comments_and_strings'
      ? stripJsCommentsAndStringsPreservingLines(raw)
      : stripJsCommentsPreservingLines(raw);
  if (raw.length >= 16_384) {
    if (cache.size >= MAX_LARGE_STRIP_CACHE) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey !== undefined) cache.delete(oldestKey);
    }
    cache.set(raw, cleaned);
  }
  return cleaned;
}

function findPatternViolations(filesMap, regex, { stripMode = 'comments', message }) {
  const violations = [];
  const flags = regex.flags.includes('g') ? regex.flags : `${regex.flags}g`;

  for (const [relPath, raw] of Object.entries(filesMap)) {
    const cleaned = getCachedStripped(raw, stripMode);

    const re = new RegExp(regex.source, flags);
    let m;
    while ((m = re.exec(cleaned)) !== null) {
      const line = getLineNumberFromIndex(cleaned, m.index);
      const snippet = raw.split('\n')[line - 1]?.trim().slice(0, 120) ?? m[0];
      violations.push({
        file: relPath,
        line,
        detail: `${message}: found "${m[0]}" (${snippet})`,
      });
    }
  }
  return violations;
}

function walkFiles(dirPath, filterFn, acc = []) {
  if (!fs.existsSync(dirPath)) return acc;
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'dist') {
        continue;
      }
      walkFiles(full, filterFn, acc);
    } else if (entry.isFile() && filterFn(full)) {
      acc.push(full);
    }
  }
  return acc;
}

function readAbsCached(abs, readCache) {
  if (readCache) {
    if (readCache.has(abs)) return readCache.get(abs);
    const val = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : null;
    readCache.set(abs, val);
    return val;
  }
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : null;
}

function loadFilesMap(repoRoot, absPaths, readCache = null) {
  const map = {};
  for (const abs of absPaths) {
    const rel = path.relative(repoRoot, abs).split(path.sep).join('/');
    const content = readAbsCached(abs, readCache);
    if (content !== null) map[rel] = content;
  }
  return map;
}

function readRelFile(repoRoot, relPath, readCache = null) {
  const abs = path.join(repoRoot, relPath);
  return readAbsCached(abs, readCache);
}

function extractBraceBlock(source, startIndex) {
  const openIdx = source.indexOf('{', startIndex);
  if (openIdx === -1) return null;
  let depth = 0;
  for (let i = openIdx; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(openIdx, i + 1);
    }
  }
  return null;
}

function extractBracketBlock(source, startIndex) {
  const openIdx = source.indexOf('[', startIndex);
  if (openIdx === -1) return null;
  let depth = 0;
  for (let i = openIdx; i < source.length; i += 1) {
    if (source[i] === '[') depth += 1;
    else if (source[i] === ']') {
      depth -= 1;
      if (depth === 0) return source.slice(openIdx, i + 1);
    }
  }
  return null;
}

function extractAfterEqualsBracketBlock(source, startIndex) {
  const eqIdx = source.indexOf('=', startIndex);
  if (eqIdx === -1) return null;
  return extractBracketBlock(source, eqIdx + 1);
}

function extractAfterEqualsBraceBlock(source, startIndex) {
  const eqIdx = source.indexOf('=', startIndex);
  if (eqIdx === -1) return null;
  return extractBraceBlock(source, eqIdx + 1);
}

function extractFunctionBody(source, startIndex) {
  // Find parameter list '(' ... ')'
  const parenOpen = source.indexOf('(', startIndex);
  if (parenOpen === -1) return extractBraceBlock(source, startIndex);
  let pDepth = 0;
  let i = parenOpen;
  for (; i < source.length; i += 1) {
    if (source[i] === '(') pDepth += 1;
    else if (source[i] === ')') {
      pDepth -= 1;
      if (pDepth === 0) {
        i += 1;
        break;
      }
    }
  }
  // Skip whitespace and optional arrow `=>` or TypeScript return type `: ...`
  while (i < source.length && /\s/.test(source[i])) i += 1;
  if (source.slice(i, i + 2) === '=>') {
    return extractBraceBlock(source, i + 2);
  }
  if (source[i] === ':') {
    i += 1;
    // Skip return type including inline object types `{ ... }` until we hit the body `{`
    let braceDepth = 0;
    let angleDepth = 0;
    let parenDepth = 0;
    for (; i < source.length; i += 1) {
      const ch = source[i];
      if (ch === '<') angleDepth += 1;
      else if (ch === '>' && angleDepth > 0) angleDepth -= 1;
      else if (ch === '(') parenDepth += 1;
      else if (ch === ')' && parenDepth > 0) parenDepth -= 1;
      else if (ch === '{') {
        if (braceDepth === 0 && angleDepth === 0 && parenDepth === 0) {
          // Check if this `{` is an inline return type object followed by another `{`
          const candidateEnd = extractBraceBlock(source, i);
          if (candidateEnd) {
            const afterCandidate = source.slice(i + candidateEnd.length).trimStart();
            if (afterCandidate.startsWith('{') || afterCandidate.startsWith('|') || afterCandidate.startsWith('&')) {
              i += candidateEnd.length - 1;
              continue;
            }
          }
          return extractBraceBlock(source, i);
        }
        braceDepth += 1;
      } else if (ch === '}' && braceDepth > 0) {
        braceDepth -= 1;
      }
    }
  }
  return extractBraceBlock(source, i);
}

// ==================== INDIVIDUAL RULE CHECKERS (EXPORTED FOR UNIT TESTS) ====================

export const EXPECTED_ROSTER_VARIANT_IDS = [
  'aod_intercession',
  'sw_wolf_scouts',
  'ork_kommandos',
  'sw_strike_pack',
  'pm_bubonic',
  'admech_clade',
  'tau_pathfinders',
  'lotd_spectral',
  'ork_nobz_mob',
];

export const EXPECTED_FREE_STARTERS = [
  'aod_intercession',
  'sw_wolf_scouts',
  'ork_kommandos',
];

/** INV-01: Unified stance terminology — forbid `▲ 进攻` / `进攻态` (must be `▲ 交战`) */
export function checkInv01StanceTerminology(filesMap) {
  return findPatternViolations(filesMap, /▲\s*进攻|进攻态/g, {
    stripMode: 'comments',
    message: 'Stance terminology must use "▲ 交战" / "交战态", not "▲ 进攻" / "进攻态"',
  });
}

/** INV-02: No ghost zone-token fallback to haywire_mine; explicit manifestation handling */
export function checkInv02ZoneTokenFallback(equipmentSrc, canvasSrc) {
  const violations = [];
  const eqClean = stripJsCommentsPreservingLines(equipmentSrc);
  const fnIdx = eqClean.indexOf('export function getZoneTokenRuleInfo');
  if (fnIdx === -1) {
    violations.push({
      file: 'src/data/equipment.ts',
      line: 1,
      detail: 'Missing getZoneTokenRuleInfo() export',
    });
  } else {
    const fnBody = extractFunctionBody(eqClean, fnIdx) ?? eqClean.slice(fnIdx);
    if (!/case\s+['"]manifestation['"]\s*:/.test(fnBody)) {
      violations.push({
        file: 'src/data/equipment.ts',
        line: getLineNumberFromIndex(eqClean, fnIdx),
        detail: "getZoneTokenRuleInfo missing explicit case 'manifestation': branch",
      });
    }
    if (!/case\s+['"]haywire_mine['"]\s*:/.test(fnBody)) {
      violations.push({
        file: 'src/data/equipment.ts',
        line: getLineNumberFromIndex(eqClean, fnIdx),
        detail: "getZoneTokenRuleInfo missing explicit case 'haywire_mine': branch",
      });
    }
    const defaultMatch = /default\s*:[\s\S]*?电磁诡雷/.exec(fnBody);
    if (defaultMatch) {
      violations.push({
        file: 'src/data/equipment.ts',
        line: getLineNumberFromIndex(eqClean, fnIdx + defaultMatch.index),
        detail: 'getZoneTokenRuleInfo must not fall back default: branch to 电磁诡雷',
      });
    }
  }

  const cvClean = stripJsCommentsPreservingLines(canvasSrc);
  if (!/z\.type\s*===\s*['"]haywire_mine['"]/.test(cvClean)) {
    violations.push({
      file: 'src/components/BattlefieldCanvas.tsx',
      line: 1,
      detail: "BattlefieldCanvas must explicitly guard z.type === 'haywire_mine' (no catch-all else for haywire mine)",
    });
  }
  if (!/z\.type\s*===\s*['"]manifestation['"]/.test(cvClean)) {
    violations.push({
      file: 'src/components/BattlefieldCanvas.tsx',
      line: 1,
      detail: "BattlefieldCanvas must explicitly handle z.type === 'manifestation'",
    });
  }
  const bareElseMine = /\}\s*else\s*\{[^}]{0,1200}电磁诡雷/.exec(cvClean);
  if (bareElseMine) {
    violations.push({
      file: 'src/components/BattlefieldCanvas.tsx',
      line: getLineNumberFromIndex(cvClean, bareElseMine.index),
      detail: 'BattlefieldCanvas has a bare else branch rendering 电磁诡雷 instead of explicit z.type === "haywire_mine"',
    });
  }
  return violations;
}

/** INV-03: 100% SpriteArchetype coverage in HD_OPERATIVE_SPRITE_URLS */
export function checkInv03SpriteCoverage(typesSrc, spritesSrc) {
  const violations = [];
  const typesClean = stripJsCommentsPreservingLines(typesSrc);
  const typeMatch = /export\s+type\s+SpriteArchetype\s*=([\s\S]*?);/.exec(typesClean);
  if (!typeMatch) {
    return [
      {
        file: 'src/types/game.ts',
        line: 1,
        detail: 'Could not locate export type SpriteArchetype union',
      },
    ];
  }
  const archetypes = [];
  const litRe = /['"]([a-zA-Z0-9_]+)['"]/g;
  let m;
  while ((m = litRe.exec(typeMatch[1])) !== null) {
    archetypes.push(m[1]);
  }
  if (archetypes.length === 0) {
    return [
      {
        file: 'src/types/game.ts',
        line: getLineNumberFromIndex(typesClean, typeMatch.index),
        detail: 'SpriteArchetype union parsed 0 entries',
      },
    ];
  }

  const mapStart = spritesSrc.indexOf('HD_OPERATIVE_SPRITE_URLS');
  if (mapStart === -1) {
    return [
      {
        file: 'src/assets/hdPixelSprites.ts',
        line: 1,
        detail: 'Could not locate HD_OPERATIVE_SPRITE_URLS',
      },
    ];
  }
  const mapSlice = spritesSrc.slice(mapStart);
  const covered = new Set();
  const entryRe = /^\s*['"]?([a-zA-Z0-9_]+)['"]?\s*:\s*['"]data:image\/[^'"]+['"]/gm;
  while ((m = entryRe.exec(mapSlice)) !== null) {
    covered.add(m[1]);
  }

  for (const arch of archetypes) {
    if (!covered.has(arch)) {
      violations.push({
        file: 'src/assets/hdPixelSprites.ts',
        line: getLineNumberFromIndex(spritesSrc, mapStart),
        detail: `SpriteArchetype "${arch}" missing non-empty data:image/* entry in HD_OPERATIVE_SPRITE_URLS`,
      });
    }
  }
  return violations;
}

/** INV-04: Forbid stale hardcoded faction/roster/map counts in components */
export function checkInv04NoStaleCounts(filesMap) {
  return findPatternViolations(
    filesMap,
    /3\s*张杀戮区|3\s*张战区地图|6\s*阵营|7\s*编制|7\s*支小队/g,
    {
      stripMode: 'comments',
      message: 'Stale hardcoded v1 map/faction/roster count detected (v2 has 9 Killzones, 8 Factions, 9 Rosters)',
    }
  );
}

/** INV-05: Battlefield main grid overflow protection & floating interactive panels */
export function checkInv05BattlefieldGridLayout(indexCssSrc) {
  const violations = [];
  const clean = stripCssCommentsPreservingLines(indexCssSrc);

  const gridRe = /\.battle-main-grid\s*\{([^}]*)\}/g;
  let hasMinmax = false;
  let hasMinWidthZero = false;
  let foundGrid = false;
  let m;
  while ((m = gridRe.exec(clean)) !== null) {
    foundGrid = true;
    const body = m[1];
    if (/minmax\s*\(\s*0\s*,\s*1fr\s*\)/.test(body)) hasMinmax = true;
    if (/min-width\s*:\s*0\b/.test(body)) hasMinWidthZero = true;
  }
  if (!foundGrid || !hasMinmax || !hasMinWidthZero) {
    violations.push({
      file: 'src/index.css',
      line: 1,
      detail: '.battle-main-grid must declare minmax(0, 1fr) and min-width: 0 to prevent canvas blowout',
    });
  }

  for (const selector of ['.interact-tray', '.left-roster-panel']) {
    const escaped = selector.replace('.', '\\.');
    const selRe = new RegExp(`${escaped}\\s*\\{([^}]*)\\}`, 'g');
    let hasFloating = false;
    while ((m = selRe.exec(clean)) !== null) {
      if (/position\s*:\s*(absolute|fixed)\b/.test(m[1])) {
        hasFloating = true;
      }
    }
    if (!hasFloating) {
      violations.push({
        file: 'src/index.css',
        line: 1,
        detail: `${selector} must use position: absolute or fixed so drawers float without shifting the canvas`,
      });
    }
  }
  return violations;
}

/** INV-06: MeleeModal must explicitly exclude ranged-only suppression ploys */
export function checkInv06MeleeModalPloyFilter(combatModalsSrc) {
  const violations = [];
  const clean = stripJsCommentsPreservingLines(combatModalsSrc);
  const meleeIdx = clean.search(/(?:export\s+)?(?:function|const)\s+MeleeModal\b/);
  if (meleeIdx === -1) {
    return [
      {
        file: 'src/components/CombatModals.tsx',
        line: 1,
        detail: 'Could not locate MeleeModal component',
      },
    ];
  }
  const meleeBlock = extractFunctionBody(clean, meleeIdx) ?? clean.slice(meleeIdx);
  if (!/ploy_univ_suppress_fire/.test(meleeBlock)) {
    violations.push({
      file: 'src/components/CombatModals.tsx',
      line: getLineNumberFromIndex(clean, meleeIdx),
      detail: 'MeleeModal must explicitly filter out ranged-only ploy "ploy_univ_suppress_fire"',
    });
  }
  return violations;
}

/** INV-07: Hide 2F climb floor selector during Dash action mode */
export function checkInv07DashHidesClimbSelector(canvasSrc) {
  const violations = [];
  const clean = stripJsCommentsPreservingLines(canvasSrc);
  const climbVarRe = /const\s+canClimbFloorAction\s*=([\s\S]*?);/;
  const m = climbVarRe.exec(clean);
  if (!m) {
    if (!/actionMode\s*!==\s*['"]dash['"]/.test(clean)) {
      violations.push({
        file: 'src/components/BattlefieldCanvas.tsx',
        line: 1,
        detail: 'Missing canClimbFloorAction (or actionMode !== "dash") guard hiding ▲ 2F selector during Dash',
      });
    }
    return violations;
  }
  const expr = m[1];
  if (/['"]dash['"]/.test(expr)) {
    violations.push({
      file: 'src/components/BattlefieldCanvas.tsx',
      line: getLineNumberFromIndex(clean, m.index),
      detail: 'canClimbFloorAction must NOT allow actionMode === "dash" (Dash cannot climb 2F Vantage)',
    });
  }
  if (!/canClimbFloorAction[\s\S]{0,300}move-floor-selector/.test(clean)) {
    violations.push({
      file: 'src/components/BattlefieldCanvas.tsx',
      line: getLineNumberFromIndex(clean, m.index),
      detail: 'move-floor-selector must be gated by canClimbFloorAction',
    });
  }
  return violations;
}

/** INV-08: Ork Nobz Mob faction equipment excludes Grots */
export function checkInv08NobzGrotFilter(loadoutsSrc) {
  const violations = [];
  const clean = stripJsCommentsPreservingLines(loadoutsSrc);
  const hasSingleGuard =
    /nobz_mob[\s\S]{0,160}includes\(\s*['"]grot['"]\s*\)/.test(clean) ||
    /includes\(\s*['"]grot['"]\s*\)[\s\S]{0,160}nobz_mob/.test(clean);
  const hasTeamWideGuard = /teamWideNonGrot/.test(clean) && /isGrot/.test(clean);

  if (!hasSingleGuard) {
    violations.push({
      file: 'src/data/loadouts.ts',
      line: 1,
      detail: 'Ork Nobz Mob faction wargear must exclude Grot operatives via templateId.includes("grot") guard',
    });
  }
  if (!hasTeamWideGuard) {
    violations.push({
      file: 'src/data/loadouts.ts',
      line: 1,
      detail: 'Ork Nobz Mob team-wide equipment must guard non-Grot inheritance (teamWideNonGrot + isGrot)',
    });
  }
  return violations;
}

function parseRosterUnlockCatalog(cosmeticsSrc) {
  const clean = stripJsCommentsPreservingLines(cosmeticsSrc);
  const idx = clean.indexOf('export const ROSTER_UNLOCK_CATALOG');
  if (idx === -1) return null;
  const block = extractAfterEqualsBracketBlock(clean, idx);
  if (!block) return null;
  const map = new Map();
  const objRe = /\{[^{}]*\}/g;
  let m;
  while ((m = objRe.exec(block)) !== null) {
    const idMatch = /rosterId\s*:\s*['"]([a-z0-9_]+)['"]/.exec(m[0]);
    const priceMatch = /priceGold\s*:\s*(\d+)/.exec(m[0]);
    if (idMatch && priceMatch) {
      map.set(idMatch[1], Number(priceMatch[1]));
    }
  }
  return { map, line: getLineNumberFromIndex(clean, idx) };
}

/** INV-09: All 9 official RosterVariantIds present & 3 starters strictly priceGold === 0 */
export function checkInv09RosterCatalog(cosmeticsSrc) {
  const violations = [];
  const parsed = parseRosterUnlockCatalog(cosmeticsSrc);
  if (!parsed) {
    return [
      {
        file: 'src/data/cosmetics.ts',
        line: 1,
        detail: 'Could not locate ROSTER_UNLOCK_CATALOG array',
      },
    ];
  }
  const { map, line } = parsed;
  if (map.size !== EXPECTED_ROSTER_VARIANT_IDS.length) {
    violations.push({
      file: 'src/data/cosmetics.ts',
      line,
      detail: `ROSTER_UNLOCK_CATALOG must have exactly ${EXPECTED_ROSTER_VARIANT_IDS.length} entries, found ${map.size}`,
    });
  }
  for (const id of EXPECTED_ROSTER_VARIANT_IDS) {
    if (!map.has(id)) {
      violations.push({
        file: 'src/data/cosmetics.ts',
        line,
        detail: `ROSTER_UNLOCK_CATALOG missing official RosterVariantId "${id}"`,
      });
      continue;
    }
    const price = map.get(id);
    if (EXPECTED_FREE_STARTERS.includes(id)) {
      if (price !== 0) {
        violations.push({
          file: 'src/data/cosmetics.ts',
          line,
          detail: `Starter roster "${id}" must have priceGold === 0, found ${price}`,
        });
      }
    } else if (price <= 0) {
      violations.push({
        file: 'src/data/cosmetics.ts',
        line,
        detail: `Unlockable roster "${id}" must have priceGold > 0, found ${price}`,
      });
    }
  }
  return violations;
}

/** INV-10: Zero Pay-to-Win — core combat/geometry/gameLogic never import or read cosmetics */
export function checkInv10ZeroP2wEngineIsolation(engineFilesMap) {
  const violations = [];
  for (const [relPath, raw] of Object.entries(engineFilesMap)) {
    const cleanComments = stripJsCommentsPreservingLines(raw);
    const importMatch = /from\s+['"][^'"]*cosmetics['"]/.exec(cleanComments);
    if (importMatch) {
      violations.push({
        file: relPath,
        line: getLineNumberFromIndex(cleanComments, importMatch.index),
        detail: 'Core engine module must NEVER import cosmetics (Zero-P2W INV-10)',
      });
    }
    const cleanCode = stripJsCommentsAndStringsPreservingLines(raw);
    const statLeakRe =
      /\b(skinId|pedestalId|mapThemeId|playerSkinId|enemySkinId|playerPedestalId|enemyPedestalId|playerVfxId|enemyVfxId)\b|\.cosmetics\b/g;
    let m;
    while ((m = statLeakRe.exec(cleanCode)) !== null) {
      violations.push({
        file: relPath,
        line: getLineNumberFromIndex(cleanCode, m.index),
        detail: `Core engine module must NOT branch on cosmetic field "${m[0]}" (Zero-P2W INV-10)`,
      });
    }
  }
  return violations;
}

/** INV-11: Translucent glass pedestals centerAlpha <= 0.22 (static & selected clamp) + exact getBaseEllipsePx */
export function checkInv11PedestalTransparency(cosmeticsSrc, canvasSrc, particleVfxSrc) {
  const violations = [];
  const cosClean = stripJsCommentsPreservingLines(cosmeticsSrc);
  const pedIdx = cosClean.indexOf('export const PEDESTAL_STYLES');
  if (pedIdx === -1) {
    violations.push({
      file: 'src/data/cosmetics.ts',
      line: 1,
      detail: 'Could not locate PEDESTAL_STYLES array',
    });
  } else {
    const pedBlock = extractAfterEqualsBracketBlock(cosClean, pedIdx) ?? '';
    const alphaRe = /centerAlpha\s*:\s*([0-9]*\.?[0-9]+)/g;
    let count = 0;
    let m;
    while ((m = alphaRe.exec(pedBlock)) !== null) {
      count += 1;
      const val = Number(m[1]);
      if (!Number.isFinite(val) || val > 0.22 || val <= 0) {
        violations.push({
          file: 'src/data/cosmetics.ts',
          line: getLineNumberFromIndex(cosClean, pedIdx + m.index),
          detail: `PEDESTAL_STYLES centerAlpha=${m[1]} violates INV-11 (must satisfy 0 < centerAlpha <= 0.22)`,
        });
      }
    }
    if (count < 6) {
      violations.push({
        file: 'src/data/cosmetics.ts',
        line: getLineNumberFromIndex(cosClean, pedIdx),
        detail: `Expected >= 6 PEDESTAL_STYLES entries, found ${count}`,
      });
    }
  }

  const cvClean = stripJsCommentsPreservingLines(canvasSrc);
  if (!/getBaseEllipsePx\s*\(\s*op\.template\.baseSize\s*\)/.test(cvClean)) {
    violations.push({
      file: 'src/components/BattlefieldCanvas.tsx',
      line: 1,
      detail: 'BattlefieldCanvas must preserve getBaseEllipsePx(op.template.baseSize) footprint',
    });
  }

  const vfxClean = stripJsCommentsPreservingLines(particleVfxSrc);
  const drawIdx = vfxClean.indexOf('export function drawStylizedPedestalRim');
  if (drawIdx === -1) {
    violations.push({
      file: 'src/renderer/particleVfx.ts',
      line: 1,
      detail: 'Missing drawStylizedPedestalRim export',
    });
  } else {
    const fnBody = extractFunctionBody(vfxClean, drawIdx) ?? '';
    const clampMatch = /Math\.min\s*\(\s*([0-9]*\.?[0-9]+)\s*,/.exec(fnBody);
    if (!clampMatch || Number(clampMatch[1]) > 0.22) {
      violations.push({
        file: 'src/renderer/particleVfx.ts',
        line: getLineNumberFromIndex(vfxClean, drawIdx),
        detail: 'drawStylizedPedestalRim must clamp selected-state centerAlpha via Math.min(<= 0.22, ...)',
      });
    }
  }
  return violations;
}

/** INV-12: BattlefieldCanvas staticCacheKey must include mapThemeId */
export function checkInv12MapThemeCacheKey(canvasSrc) {
  const violations = [];
  const clean = stripJsCommentsPreservingLines(canvasSrc);
  const keyMatch = /const\s+staticCacheKey\s*=\s*([^;]+)/.exec(clean);
  if (!keyMatch) {
    return [
      {
        file: 'src/components/BattlefieldCanvas.tsx',
        line: 1,
        detail: 'Could not locate staticCacheKey declaration',
      },
    ];
  }
  if (!/mapThemeId/.test(keyMatch[1])) {
    violations.push({
      file: 'src/components/BattlefieldCanvas.tsx',
      line: getLineNumberFromIndex(clean, keyMatch.index),
      detail: 'staticCacheKey must include mapThemeId so switching map themes invalidates static terrain cache',
    });
  }
  return violations;
}

function parseStringArrayConst(cleanSrc, constName) {
  const re = new RegExp(`export\\s+const\\s+${constName}[^=]*=`);
  const m = re.exec(cleanSrc);
  if (!m) return null;
  const block = extractBracketBlock(cleanSrc, m.index + m[0].length);
  if (!block) return null;
  const items = [];
  const litRe = /['"]([a-zA-Z0-9_]+)['"]/g;
  let lm;
  while ((lm = litRe.exec(block)) !== null) {
    items.push(lm[1]);
  }
  return { items, rawBlock: block, line: getLineNumberFromIndex(cleanSrc, m.index) };
}

/** INV-13: Cross-file catalog price & ID parity between cosmetics.ts and commanderProgression.ts */
export function checkInv13CatalogParity(cosmeticsSrc, progressionSrc) {
  const violations = [];
  const cosClean = stripJsCommentsPreservingLines(cosmeticsSrc);
  const progClean = stripJsCommentsPreservingLines(progressionSrc);

  // 1. ROSTER_UNLOCK_CATALOG vs ROSTER_UNLOCK_PRICES
  const catParsed = parseRosterUnlockCatalog(cosmeticsSrc);
  const progPriceIdx = progClean.indexOf('export const ROSTER_UNLOCK_PRICES');
  if (!catParsed || progPriceIdx === -1) {
    violations.push({
      file: 'src/data/commanderProgression.ts',
      line: 1,
      detail: 'Missing ROSTER_UNLOCK_CATALOG or ROSTER_UNLOCK_PRICES for cross-file parity check',
    });
    return violations;
  }
  const progPriceBlock = extractAfterEqualsBraceBlock(progClean, progPriceIdx) ?? '';
  const progPriceMap = new Map();
  const kvRe = /['"]?([a-z0-9_]+)['"]?\s*:\s*(\d+)/g;
  let m;
  while ((m = kvRe.exec(progPriceBlock)) !== null) {
    progPriceMap.set(m[1], Number(m[2]));
  }

  for (const [rosterId, catPrice] of catParsed.map.entries()) {
    if (!progPriceMap.has(rosterId)) {
      violations.push({
        file: 'src/data/commanderProgression.ts',
        line: getLineNumberFromIndex(progClean, progPriceIdx),
        detail: `ROSTER_UNLOCK_PRICES missing roster "${rosterId}" declared in cosmetics.ts`,
      });
    } else if (progPriceMap.get(rosterId) !== catPrice) {
      violations.push({
        file: 'src/data/commanderProgression.ts',
        line: getLineNumberFromIndex(progClean, progPriceIdx),
        detail: `Price drift for "${rosterId}": cosmetics.ts=${catPrice} vs commanderProgression.ts=${progPriceMap.get(rosterId)}`,
      });
    }
  }
  for (const rosterId of progPriceMap.keys()) {
    if (!catParsed.map.has(rosterId)) {
      violations.push({
        file: 'src/data/cosmetics.ts',
        line: catParsed.line,
        detail: `ROSTER_UNLOCK_CATALOG missing roster "${rosterId}" declared in commanderProgression.ts`,
      });
    }
  }

  // 2. STARTER_FREE_ROSTER_IDS parity
  const cosStarters = parseStringArrayConst(cosClean, 'STARTER_FREE_ROSTER_IDS');
  const progStarters = parseStringArrayConst(progClean, 'STARTER_FREE_ROSTER_IDS');
  if (!cosStarters || !progStarters) {
    violations.push({
      file: 'src/data/commanderProgression.ts',
      line: 1,
      detail: 'Missing STARTER_FREE_ROSTER_IDS in cosmetics.ts or commanderProgression.ts',
    });
  } else {
    const a = [...cosStarters.items].sort().join(',');
    const b = [...progStarters.items].sort().join(',');
    if (a !== b) {
      violations.push({
        file: 'src/data/commanderProgression.ts',
        line: progStarters.line,
        detail: `STARTER_FREE_ROSTER_IDS mismatch: cosmetics.ts=[${a}] vs commanderProgression.ts=[${b}]`,
      });
    }
  }

  // 3. DEFAULT_OWNED_COSMETIC_IDS parity (resolve const aliases in cosmetics.ts)
  const cosDefaultConsts = new Map();
  const constRe = /export\s+const\s+(DEFAULT_[A-Z_]+)\s*=\s*['"]([a-z0-9_]+)['"]/g;
  while ((m = constRe.exec(cosClean)) !== null) {
    cosDefaultConsts.set(m[1], m[2]);
  }
  const cosOwnedRaw = parseStringArrayConst(cosClean, 'DEFAULT_OWNED_COSMETIC_IDS');
  const progOwned = parseStringArrayConst(progClean, 'DEFAULT_OWNED_COSMETIC_IDS');
  if (!cosOwnedRaw || !progOwned) {
    violations.push({
      file: 'src/data/commanderProgression.ts',
      line: 1,
      detail: 'Missing DEFAULT_OWNED_COSMETIC_IDS in cosmetics.ts or commanderProgression.ts',
    });
  } else {
    const resolvedCosOwned = [];
    const tokenRe = /['"]([a-z0-9_]+)['"]|\b(DEFAULT_[A-Z_]+)\b/g;
    while ((m = tokenRe.exec(cosOwnedRaw.rawBlock)) !== null) {
      if (m[1]) resolvedCosOwned.push(m[1]);
      else if (m[2] && cosDefaultConsts.has(m[2])) {
        resolvedCosOwned.push(cosDefaultConsts.get(m[2]));
      }
    }
    const a = [...resolvedCosOwned].sort().join(',');
    const b = [...progOwned.items].sort().join(',');
    if (a !== b) {
      violations.push({
        file: 'src/data/commanderProgression.ts',
        line: progOwned.line,
        detail: `DEFAULT_OWNED_COSMETIC_IDS mismatch: cosmetics.ts=[${a}] vs commanderProgression.ts=[${b}]`,
      });
    }
  }

  // 4. Bootcamp bonus cosmetic 'pedestal_aquila_gold' exists in both files
  if (!/['"]pedestal_aquila_gold['"]/.test(cosClean)) {
    violations.push({
      file: 'src/data/cosmetics.ts',
      line: 1,
      detail: "PEDESTAL_STYLES missing Bootcamp Stage 3 reward 'pedestal_aquila_gold'",
    });
  }
  if (!/bonusCosmeticId\s*:\s*['"]pedestal_aquila_gold['"]/.test(progClean)) {
    violations.push({
      file: 'src/data/commanderProgression.ts',
      line: 1,
      detail: "BOOTCAMP_STAGE_REWARDS missing bonusCosmeticId: 'pedestal_aquila_gold'",
    });
  }

  return violations;
}

// ==================== WX-01..11 DUAL-PLATFORM SAFETY CHECKERS ====================

/** WX-01: Forbid raw localStorage / sessionStorage outside src/platform/** */
export function checkWx01NoRawStorage(filesMap) {
  return findPatternViolations(
    filesMap,
    /\b(?:window\.)?(?:localStorage|sessionStorage)\b/g,
    {
      stripMode: 'comments_and_strings',
      message: 'Raw localStorage/sessionStorage forbidden outside src/platform/** (use platformStorage)',
    }
  );
}

/** WX-02: Forbid raw AudioContext / webkitAudioContext outside src/platform/** */
export function checkWx02NoRawAudioContext(filesMap) {
  return findPatternViolations(
    filesMap,
    /\b(?:window\.)?(?:AudioContext|webkitAudioContext)\b/g,
    {
      stripMode: 'comments_and_strings',
      message: 'Raw AudioContext/webkitAudioContext forbidden outside src/platform/** (use platformAudio)',
    }
  );
}

/** WX-03: Forbid hardcoded fetch('/api/...') outside src/platform/** */
export function checkWx03NoRawApiFetch(filesMap) {
  return findPatternViolations(filesMap, /\bfetch\s*\(\s*['"`]\/api\//g, {
    stripMode: 'comments',
    message: 'Direct fetch("/api/...") forbidden outside src/platform/** (use platformApi)',
  });
}

/** WX-04: Forbid unguarded new ResizeObserver / .setPointerCapture in UI components */
export function checkWx04NoUnguardedDomApis(filesMap) {
  return findPatternViolations(
    filesMap,
    /\bnew\s+ResizeObserver\s*\(|\.setPointerCapture\s*\(/g,
    {
      stripMode: 'comments_and_strings',
      message: 'Direct ResizeObserver/setPointerCapture forbidden in components (delegate to platformViewport)',
    }
  );
}

/** WX-05: Every CSS `dvh` rule must have an immediate preceding `vh` fallback + capsule safe-area padding */
export function checkWx05CssDvhAndSafeArea(cssFilesMap) {
  const violations = [];
  let hasTopbarCapsulePad = false;
  let hasHubBarCapsulePad = false;

  for (const [relPath, raw] of Object.entries(cssFilesMap)) {
    const clean = stripCssCommentsPreservingLines(raw);
    const lines = clean.split('\n');

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (!/\b\d+(?:\.\d+)?dvh\b/.test(line)) continue;

      // Find immediately preceding non-empty line
      let prevIdx = i - 1;
      while (prevIdx >= 0 && lines[prevIdx].trim() === '') {
        prevIdx -= 1;
      }
      const expectedFallback = line.trim().replace(/(\d+(?:\.\d+)?)dvh\b/g, '$1vh');
      const prevTrimmed = prevIdx >= 0 ? lines[prevIdx].trim() : '';

      if (prevTrimmed !== expectedFallback) {
        violations.push({
          file: relPath,
          line: i + 1,
          detail: `CSS dvh rule "${line.trim()}" must be immediately preceded by fallback "${expectedFallback}"`,
        });
      }
    }

    const topbarRe = /\.topbar-right-btns\s*\{([^}]*)\}/g;
    let m;
    while ((m = topbarRe.exec(clean)) !== null) {
      if (/var\(\s*--kt-capsule-pad-right/.test(m[1])) {
        hasTopbarCapsulePad = true;
      }
    }
    const hubBarRe = /\.(?:hub-top-account-bar|top-account-bar)\s*\{([^}]*)\}/g;
    while ((m = hubBarRe.exec(clean)) !== null) {
      if (/var\(\s*--kt-capsule-pad-right/.test(m[1])) {
        hasHubBarCapsulePad = true;
      }
    }
  }

  if (!hasTopbarCapsulePad) {
    violations.push({
      file: 'src/index.css',
      line: 1,
      detail: '.topbar-right-btns must reference var(--kt-capsule-pad-right) for WeChat capsule clearance',
    });
  }
  if (!hasHubBarCapsulePad) {
    violations.push({
      file: 'src/components/hub-v2.css',
      line: 1,
      detail: '.hub-top-account-bar must reference var(--kt-capsule-pad-right) for WeChat capsule clearance',
    });
  }
  return violations;
}

/** WX-06: Renderer & BattlefieldCanvas must use canvasFactory (zero raw document.createElement('canvas')) */
export function checkWx06CanvasFactory(filesMap, canvasFactorySrc) {
  const violations = findPatternViolations(
    filesMap,
    /document\.createElement\s*\(\s*['"`]canvas['"`]\s*\)/g,
    {
      stripMode: 'comments',
      message: "Direct document.createElement('canvas') forbidden (use createRendererCanvas from src/renderer/canvasFactory.ts)",
    }
  );
  if (!canvasFactorySrc || !/export\s+function\s+createRendererCanvas\b/.test(canvasFactorySrc)) {
    violations.push({
      file: 'src/renderer/canvasFactory.ts',
      line: 1,
      detail: 'src/renderer/canvasFactory.ts must exist and export createRendererCanvas()',
    });
  }
  return violations;
}

/** Pure manifest validator helper for WX-07 (usable in unit tests without filesystem) */
export function validateWechatManifests(manifestsMap) {
  const violations = [];
  const required = [
    'wechat-miniprogram/app.json',
    'wechat-miniprogram/project.config.json',
    'wechat-miniprogram/pages/game/index.json',
    'wechat-minigame/game.json',
    'wechat-minigame/project.config.json',
  ];
  for (const rel of required) {
    const raw = manifestsMap[rel];
    if (typeof raw !== 'string') {
      violations.push({ file: rel, line: 1, detail: `Missing required WeChat manifest ${rel}` });
      continue;
    }
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      violations.push({
        file: rel,
        line: 1,
        detail: `Invalid JSON in ${rel}: ${err instanceof Error ? err.message : String(err)}`,
      });
      continue;
    }
    if (rel === 'wechat-miniprogram/app.json') {
      if (parsed?.window?.navigationStyle !== 'custom') {
        violations.push({
          file: rel,
          line: 1,
          detail: 'wechat-miniprogram/app.json must set window.navigationStyle = "custom"',
        });
      }
    }
    if (rel === 'wechat-miniprogram/pages/game/index.json') {
      if (parsed?.navigationStyle !== 'custom') {
        violations.push({
          file: rel,
          line: 1,
          detail: 'wechat-miniprogram/pages/game/index.json must set navigationStyle = "custom"',
        });
      }
    }
  }
  return violations;
}

/** WX-07: WeChat Mini-Program (< 1.9 MB) & Mini-Game shell JSON + JS syntax checks */
export function checkWx07WechatShells(repoRoot, options = {}) {
  const { skipJsSyntaxCheck = false } = options;
  const violations = [];
  const mpDir = path.join(repoRoot, 'wechat-miniprogram');
  const mgDir = path.join(repoRoot, 'wechat-minigame');

  if (!fs.existsSync(mpDir)) {
    return [{ file: 'wechat-miniprogram', line: 1, detail: 'Missing wechat-miniprogram/ directory' }];
  }

  // 1. Recursive byte count for wechat-miniprogram/
  const mpFiles = walkFiles(mpDir, () => true);
  let totalBytes = 0;
  for (const abs of mpFiles) {
    totalBytes += fs.statSync(abs).size;
  }
  const MAX_BYTES = 1_900_000;
  if (totalBytes === 0 || totalBytes > MAX_BYTES) {
    violations.push({
      file: 'wechat-miniprogram',
      line: 1,
      detail: `wechat-miniprogram/ size ${totalBytes} bytes exceeds 1.9 MB cap (${MAX_BYTES} bytes) or is empty`,
    });
  }

  // 2. Validate all 5 WeChat JSON manifests
  const manifestRels = [
    'wechat-miniprogram/app.json',
    'wechat-miniprogram/project.config.json',
    'wechat-miniprogram/pages/game/index.json',
    'wechat-minigame/game.json',
    'wechat-minigame/project.config.json',
  ];
  const manifestsMap = {};
  for (const rel of manifestRels) {
    const content = readRelFile(repoRoot, rel);
    if (content !== null) manifestsMap[rel] = content;
  }
  violations.push(...validateWechatManifests(manifestsMap));

  // 3. `node --check` on every .js file in both WeChat shells
  const jsFiles = [
    ...walkFiles(mpDir, (f) => f.endsWith('.js')),
    ...walkFiles(mgDir, (f) => f.endsWith('.js')),
  ];
  if (jsFiles.length === 0) {
    violations.push({
      file: 'wechat-miniprogram',
      line: 1,
      detail: 'No .js files found under wechat-miniprogram/ or wechat-minigame/',
    });
  }
  if (!skipJsSyntaxCheck) {
    for (const abs of jsFiles) {
      const rel = path.relative(repoRoot, abs).split(path.sep).join('/');
      try {
        execFileSync(process.execPath, ['--check', abs], { stdio: 'pipe' });
      } catch (err) {
        violations.push({
          file: rel,
          line: 1,
          detail: `Syntax check failed (node --check): ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }
  }

  return { violations, totalBytes, jsFileCount: jsFiles.length };
}

/** WX-08: Pure core engine & data modules — zero window/document/navigator/wx or raw fetch() */
export function checkWx08PureEngineAndData(filesMap) {
  return findPatternViolations(
    filesMap,
    /\b(?:window|document|navigator|wx)\.|(?<![a-zA-Z0-9_$.])fetch\s*\(/g,
    {
      stripMode: 'comments_and_strings',
      message: 'Pure engine/data module must have zero window/document/navigator/wx or raw fetch() references',
    }
  );
}

/** WX-09: Zero Node.js runtime leaks (`node:`, `process.`, `Buffer`) in src/platform/** and src/data/** */
export function checkWx09NoNodeLeakInClient(filesMap) {
  const v1 = findPatternViolations(filesMap, /['"]node:[^'"]+['"]/g, {
    stripMode: 'comments',
    message: 'Node built-in "node:*" import forbidden in client src/platform/** & src/data/**',
  });
  const v2 = findPatternViolations(filesMap, /\bprocess\.|\bBuffer\b/g, {
    stripMode: 'comments_and_strings',
    message: 'Node global process.*/Buffer forbidden in client src/platform/** & src/data/**',
  });
  return [...v1, ...v2];
}

/** WX-10: wxTicket must only be read/handled inside src/platform/auth.ts (with scrub-on-read) */
export function checkWx10WxTicketIsolation(filesMap, authSrc) {
  const violations = findPatternViolations(filesMap, /wxTicket/g, {
    stripMode: 'comments',
    message: 'wxTicket must only be handled inside src/platform/auth.ts so scrub-on-read cannot be bypassed',
  });
  if (!authSrc || !/replaceState/.test(stripJsCommentsPreservingLines(authSrc))) {
    violations.push({
      file: 'src/platform/auth.ts',
      line: 1,
      detail: 'src/platform/auth.ts must scrub wxTicket from URL via history.replaceState',
    });
  }
  return violations;
}

/** WX-11: Forbid window.setTimeout / clearTimeout / setInterval / clearInterval (use globalThis.*) */
export function checkWx11NoWindowTimers(filesMap) {
  return findPatternViolations(
    filesMap,
    /\bwindow\.(?:setTimeout|clearTimeout|setInterval|clearInterval)\b/g,
    {
      stripMode: 'comments_and_strings',
      message: 'Use globalThis.setTimeout/clearTimeout/setInterval instead of window.* for MiniGame/Node portability',
    }
  );
}

/** INV-14: No leaked internal React/TS PascalCase identifiers inside Chinese UI copy */
export function checkInv14NoLeakedCodeIdsInUi(componentTsxFilesMap) {
  const violations = [];
  const cjkRe = /[\u4e00-\u9fff]/;
  const leakedIdRe =
    /\b(?:OperativeDetailModal|SetupScreen|ShootingModal|MeleeModal|CombatModals|AccountAuthModal|ArmoryAndShopPanel|BootcampAndPuzzlesPanel|CommanderCareerPanel|TopAccountBar|GuidedTutorialOverlay|BattlefieldCanvas|InitiativeModal|TacticalLibraryModal|WargearGuideModal|LlmAiConfigModal|CardsAndCodexModal|[A-Z][a-zA-Z0-9]*(?:Modal|Props|State|Component))\b/g;

  for (const [relPath, raw] of Object.entries(componentTsxFilesMap)) {
    const clean = stripJsCommentsPreservingLines(raw);
    const lines = clean.split('\n');

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (!cjkRe.test(line)) continue;

      // 1. Check quoted string / template segments on CJK lines
      const strRe = /'([^'\\]*(?:\\.[^'\\]*)*)'|"([^"\\]*(?:\\.[^"\\]*)*)"|`([^`\\]*(?:\\.[^`\\]*)*)`/g;
      let sm;
      const seenOnLine = new Set();
      while ((sm = strRe.exec(line)) !== null) {
        const inner = sm[1] ?? sm[2] ?? sm[3] ?? '';
        if (!cjkRe.test(inner)) continue;
        const idRe = new RegExp(leakedIdRe.source, 'g');
        let im;
        while ((im = idRe.exec(inner)) !== null) {
          const key = `str:${im[0]}`;
          if (seenOnLine.has(key)) continue;
          seenOnLine.add(key);
          violations.push({
            file: relPath,
            line: i + 1,
            detail: `Internal code identifier "${im[0]}" leaked inside Chinese UI string`,
          });
        }
      }

      // 2. Check JSX text segments (`>...<`) on CJK lines (catches e.g. `... <strong>OperativeDetailModal</strong> ...`)
      const jsxTextRe = />([^<>{}]+)</g;
      let jm;
      while ((jm = jsxTextRe.exec(line)) !== null) {
        const text = jm[1];
        const idRe = new RegExp(leakedIdRe.source, 'g');
        let im;
        while ((im = idRe.exec(text)) !== null) {
          const key = `jsx:${im[0]}`;
          if (seenOnLine.has(key)) continue;
          seenOnLine.add(key);
          violations.push({
            file: relPath,
            line: i + 1,
            detail: `Internal code identifier "${im[0]}" leaked inside Chinese JSX UI copy`,
          });
        }
      }
    }
  }
  return violations;
}

/** INV-15: Tutorial overlay anti-occlusion guard against bottom deck & order declare bar */
export function checkInv15TutorialAntiOcclusion(overlaySrc) {
  const violations = [];
  const clean = stripJsCommentsPreservingLines(overlaySrc);
  const hasOrderBarGuard = /#activation-order-declare-bar|\.order-declare-bar/.test(clean);
  const hasBottomDeckGuard = /\.battle-bottom-deck/.test(clean);
  const hasVerticalClamp = /Math\.min\s*\(|Math\.max\s*\(/.test(clean);

  if (!hasOrderBarGuard) {
    violations.push({
      file: 'src/components/GuidedTutorialOverlay.tsx',
      line: 1,
      detail: 'GuidedTutorialOverlay must measure/avoid #activation-order-declare-bar / .order-declare-bar so spotlight cards never occlude stance buttons',
    });
  }
  if (!hasBottomDeckGuard) {
    violations.push({
      file: 'src/components/GuidedTutorialOverlay.tsx',
      line: 1,
      detail: 'GuidedTutorialOverlay must measure/avoid .battle-bottom-deck when computing vertical tooltip placement',
    });
  }
  if (!hasVerticalClamp) {
    violations.push({
      file: 'src/components/GuidedTutorialOverlay.tsx',
      line: 1,
      detail: 'GuidedTutorialOverlay must clamp tooltip vertical placement (Math.min/Math.max) within safe clearance bounds',
    });
  }
  return violations;
}

/** WX-12: Mobile breakpoint capsule-padding preservation on .topbar-row-1 */
export function checkWx12TopbarCapsulePadding(cssFilesMap) {
  const violations = [];
  let foundSafeTopAndCapsule = false;

  for (const [relPath, raw] of Object.entries(cssFilesMap)) {
    const clean = stripCssCommentsPreservingLines(raw);
    const ruleRe = /([^{}@;]+)\{([^{}]*)\}/g;
    const blocks = [];
    let m;
    while ((m = ruleRe.exec(clean)) !== null) {
      blocks.push({
        selector: m[1].trim(),
        body: m[2],
        index: m.index,
        endIndex: m.index + m[0].length,
      });
    }

    for (let bi = 0; bi < blocks.length; bi += 1) {
      const blk = blocks[bi];
      if (!/\.topbar-row-1\b/.test(blk.selector)) continue;

      const decls = blk.body
        .split(';')
        .map((d) => d.trim())
        .filter(Boolean)
        .map((d) => {
          const colon = d.indexOf(':');
          if (colon === -1) return null;
          return {
            prop: d.slice(0, colon).trim().toLowerCase(),
            val: d.slice(colon + 1).trim(),
          };
        })
        .filter(Boolean);

      let hasShorthandPadding = false;
      let safeTopAfterShorthand = false;
      let capsuleRightAfterShorthand = false;
      let blockSetsSafeTop = false;
      let blockSetsCapsuleRight = false;

      for (const decl of decls) {
        if (decl.prop === 'padding') {
          hasShorthandPadding = true;
          safeTopAfterShorthand = /--kt-safe-top\b/.test(decl.val);
          capsuleRightAfterShorthand = /--kt-capsule-pad-right\b/.test(decl.val);
          if (safeTopAfterShorthand) blockSetsSafeTop = true;
          if (capsuleRightAfterShorthand) blockSetsCapsuleRight = true;
        } else if (decl.prop === 'padding-top') {
          if (/--kt-safe-top\b/.test(decl.val)) {
            safeTopAfterShorthand = true;
            blockSetsSafeTop = true;
          } else if (hasShorthandPadding) {
            safeTopAfterShorthand = false;
          }
        } else if (decl.prop === 'padding-right') {
          if (/--kt-capsule-pad-right\b/.test(decl.val)) {
            capsuleRightAfterShorthand = true;
            blockSetsCapsuleRight = true;
          } else if (hasShorthandPadding) {
            capsuleRightAfterShorthand = false;
          }
        }
      }

      if (blockSetsSafeTop && blockSetsCapsuleRight) {
        foundSafeTopAndCapsule = true;
      }

      if (hasShorthandPadding && (!safeTopAfterShorthand || !capsuleRightAfterShorthand)) {
        // Allow shared multi-selector reset if an immediately following .topbar-row-1 block in the same scope re-asserts both vars
        let restoredByFollowup = false;
        const nextBlk = blocks[bi + 1];
        if (
          nextBlk &&
          /\.topbar-row-1\b/.test(nextBlk.selector) &&
          nextBlk.index - blk.endIndex < 160 &&
          !clean.slice(blk.endIndex, nextBlk.index).includes('}')
        ) {
          const nextHasTop = /padding-top\s*:[^;]*--kt-safe-top\b/.test(nextBlk.body) ||
            /padding\s*:[^;]*--kt-safe-top\b/.test(nextBlk.body);
          const nextHasRight = /padding-right\s*:[^;]*--kt-capsule-pad-right\b/.test(nextBlk.body) ||
            /padding\s*:[^;]*--kt-capsule-pad-right\b/.test(nextBlk.body);
          if ((safeTopAfterShorthand || nextHasTop) && (capsuleRightAfterShorthand || nextHasRight)) {
            restoredByFollowup = true;
            foundSafeTopAndCapsule = true;
          }
        }

        if (!restoredByFollowup) {
          const missing = [];
          if (!safeTopAfterShorthand) missing.push('--kt-safe-top');
          if (!capsuleRightAfterShorthand) missing.push('--kt-capsule-pad-right');
          violations.push({
            file: relPath,
            line: getLineNumberFromIndex(clean, blk.index),
            detail: `.topbar-row-1 shorthand padding clobbers/omits ${missing.join(' & ')} without re-asserting padding-top/padding-right`,
          });
        }
      }
    }
  }

  if (!foundSafeTopAndCapsule) {
    violations.push({
      file: 'src/index.css',
      line: 1,
      detail: '.topbar-row-1 must preserve both --kt-safe-top and --kt-capsule-pad-right for WeChat capsule clearance',
    });
  }
  return violations;
}

/** WX-13: Static-host portability — relative index.html favicon & local-vault auth fallback */
export function checkWx13StaticHostPortability(indexHtmlSrc, authSrc) {
  const violations = [];
  if (!indexHtmlSrc) {
    violations.push({ file: 'index.html', line: 1, detail: 'Missing index.html' });
  } else {
    const absFaviconMatch = /<link\b[^>]*rel=["']icon["'][^>]*href=["']\/[^"']+["'][^>]*>|<link\b[^>]*href=["']\/favicon[^"']*["'][^>]*>/i.exec(
      indexHtmlSrc
    );
    if (absFaviconMatch) {
      violations.push({
        file: 'index.html',
        line: getLineNumberFromIndex(indexHtmlSrc, absFaviconMatch.index),
        detail: 'index.html must use relative "./favicon.svg" or data: URI instead of root-absolute "/favicon.svg"',
      });
    }
  }

  const authClean = stripJsCommentsPreservingLines(authSrc ?? '');
  if (!/kt_local_accounts_vault_v2/.test(authClean)) {
    violations.push({
      file: 'src/platform/auth.ts',
      line: 1,
      detail: 'src/platform/auth.ts must include local-vault fallback (kt_local_accounts_vault_v2) for offline/static-host auth degradation',
    });
  }
  return violations;
}

/** WX-14: Mobile battle panels max-height must include --kt-safe-top / --kt-safe-bottom */
export function checkWx14MobilePanelSafeArea(cssFilesMap) {
  const violations = [];
  let foundMobileBlock = false;
  let hasStatusSafeTop = false;
  let hasActionSafeBottom = false;

  for (const [relPath, raw] of Object.entries(cssFilesMap)) {
    const clean = stripCssCommentsPreservingLines(raw);
    const mediaRe = /@media\s*([^{]+)\{/g;
    let mm;
    while ((mm = mediaRe.exec(clean)) !== null) {
      const condition = mm[1];
      if (!/max-width\s*:\s*539px/i.test(condition)) continue;

      const mediaBlock = extractBraceBlock(clean, mm.index);
      if (!mediaBlock) continue;
      foundMobileBlock = true;
      const mediaInner = mediaBlock.slice(1, -1);

      const ruleRe = /([^{}@;]+)\{([^{}]*)\}/g;
      let rm;
      while ((rm = ruleRe.exec(mediaInner)) !== null) {
        const selector = rm[1].trim();
        const body = rm[2];
        const line = getLineNumberFromIndex(clean, mm.index + 1 + rm.index);

        const maxHeightMatches = [...body.matchAll(/max-height\s*:\s*([^;]+)/gi)];
        if (maxHeightMatches.length === 0) continue;

        if (/\.battle-status-panels\b/.test(selector)) {
          const allIncludeSafeTop = maxHeightMatches.every((d) =>
            /var\(\s*--kt-safe-top\b/.test(d[1])
          );
          if (allIncludeSafeTop) {
            hasStatusSafeTop = true;
          } else {
            violations.push({
              file: relPath,
              line,
              detail:
                'Mobile .battle-status-panels max-height must incorporate var(--kt-safe-top, 0px) so WeChat safe-area never clips .deployment-phase-bar',
            });
          }
        }

        if (/\.battle-action-panels\b/.test(selector)) {
          const allIncludeSafeBottom = maxHeightMatches.every((d) =>
            /var\(\s*--kt-safe-bottom\b/.test(d[1])
          );
          if (allIncludeSafeBottom) {
            hasActionSafeBottom = true;
          } else {
            violations.push({
              file: relPath,
              line,
              detail:
                'Mobile .battle-action-panels max-height must incorporate var(--kt-safe-bottom, 0px) so WeChat safe-area never clips .strategy-phase-bar',
            });
          }
        }
      }
    }
  }

  if (!foundMobileBlock || !hasStatusSafeTop) {
    if (!violations.some((v) => v.detail.includes('.battle-status-panels'))) {
      violations.push({
        file: 'src/index.css',
        line: 1,
        detail:
          'Mobile @media (max-width: 539px) must define .battle-status-panels max-height with var(--kt-safe-top, 0px)',
      });
    }
  }
  if (!foundMobileBlock || !hasActionSafeBottom) {
    if (!violations.some((v) => v.detail.includes('.battle-action-panels'))) {
      violations.push({
        file: 'src/index.css',
        line: 1,
        detail:
          'Mobile @media (max-width: 539px) must define .battle-action-panels max-height with var(--kt-safe-bottom, 0px)',
      });
    }
  }

  return violations;
}

/** INV-16: Dead-operative cleanup, reserve-safe firefight entry & non-stalling AI handover */
export function checkInv16DeadOperativeAndHandoverSafety(gameLogicSrc) {
  const violations = [];
  const clean = stripJsCommentsPreservingLines(gameLogicSrc);

  // 1. applyDamageToOperative must clear isCounteracting, onGuard, and ap when killed
  const dmgIdx = clean.indexOf('export function applyDamageToOperative');
  if (dmgIdx === -1) {
    violations.push({
      file: 'src/engine/gameLogic.ts',
      line: 1,
      detail: 'Missing applyDamageToOperative export',
    });
  } else {
    const dmgBody = extractFunctionBody(clean, dmgIdx) ?? '';
    if (
      !/isCounteracting\s*:\s*killed\s*\?\s*false\b/.test(dmgBody) ||
      !/onGuard\s*:\s*killed\s*\?\s*false\b/.test(dmgBody) ||
      !/ap\s*:\s*killed\s*\?\s*0\b/.test(dmgBody)
    ) {
      violations.push({
        file: 'src/engine/gameLogic.ts',
        line: getLineNumberFromIndex(clean, dmgIdx),
        detail:
          'applyDamageToOperative must clear isCounteracting, onGuard, and ap when killed is true (prevents dead active/counteracting corpses)',
      });
    }
  }

  // 2. finalizeBattle must clear stale isCounteracting flags on operatives
  const finIdx = clean.indexOf('export function finalizeBattle');
  if (finIdx === -1) {
    violations.push({
      file: 'src/engine/gameLogic.ts',
      line: 1,
      detail: 'Missing finalizeBattle export',
    });
  } else {
    const finBody = extractFunctionBody(clean, finIdx) ?? '';
    if (!/isCounteracting\s*:\s*false/.test(finBody)) {
      violations.push({
        file: 'src/engine/gameLogic.ts',
        line: getLineNumberFromIndex(clean, finIdx),
        detail: 'finalizeBattle must clear isCounteracting: false on operatives when ending the match',
      });
    }
  }

  // 3. commitStrategyPhaseToFirefight must filter !o.inReserve when selecting firstCandidate
  const commitIdx = clean.indexOf('export function commitStrategyPhaseToFirefight');
  if (commitIdx === -1) {
    violations.push({
      file: 'src/engine/gameLogic.ts',
      line: 1,
      detail: 'Missing commitStrategyPhaseToFirefight export',
    });
  } else {
    const commitBody = extractFunctionBody(clean, commitIdx) ?? '';
    const candMatch = /const\s+firstCandidate\s*=([\s\S]*?);/.exec(commitBody);
    if (!candMatch || !/!\s*[a-zA-Z0-9_]+\.inReserve\b/.test(candMatch[1])) {
      violations.push({
        file: 'src/engine/gameLogic.ts',
        line: getLineNumberFromIndex(clean, commitIdx),
        detail:
          'commitStrategyPhaseToFirefight firstCandidate must filter !o.inReserve so reserve operatives are never selected on-board in Firefight',
      });
    }
  }

  // 4. executeSingleAiActivation must not blindly passCounteractWindow when candidates.length === 0 outside Counteract
  const aiIdx = clean.indexOf('export function executeSingleAiActivation');
  if (aiIdx === -1) {
    violations.push({
      file: 'src/engine/gameLogic.ts',
      line: 1,
      detail: 'Missing executeSingleAiActivation export',
    });
  } else {
    const aiBody = extractFunctionBody(clean, aiIdx) ?? '';
    const barePass = /if\s*\(\s*candidates\.length\s*===\s*0\s*\)\s*\{\s*return\s+passCounteractWindow\s*\([^)]*\)\s*;\s*\}/.exec(
      aiBody
    );
    if (barePass) {
      violations.push({
        file: 'src/engine/gameLogic.ts',
        line: getLineNumberFromIndex(clean, aiIdx + barePass.index),
        detail:
          'executeSingleAiActivation must guard candidates.length === 0 with isCounteractWindow and hand off/advance TP otherwise (prevents silent soft-lock)',
      });
    }
  }

  // 5. scoreEndOfTurningPointAndAdvance must guard dead operatives (o.hp <= 0) so corpses never regain AP
  const tpIdx = clean.indexOf('export function scoreEndOfTurningPointAndAdvance');
  if (tpIdx === -1) {
    violations.push({
      file: 'src/engine/gameLogic.ts',
      line: 1,
      detail: 'Missing scoreEndOfTurningPointAndAdvance export',
    });
  } else {
    const tpBody = extractFunctionBody(clean, tpIdx) ?? '';
    if (!/if\s*\(\s*[a-zA-Z0-9_]+\.hp\s*<=\s*0\s*\)/.test(tpBody)) {
      violations.push({
        file: 'src/engine/gameLogic.ts',
        line: getLineNumberFromIndex(clean, tpIdx),
        detail:
          'scoreEndOfTurningPointAndAdvance must guard dead operatives (o.hp <= 0) with ap: 0 so slain units never refill AP on new Turning Points',
      });
    }
  }

  return violations;
}

/** INV-17: Combat modal tutorial external docking (.kt-parchment-modal) & Bootcamp winner next-stage CTA */
export function checkInv17CombatTutorialDockAndBootcampVictory(tutorialOverlaySrc, appSrc) {
  const violations = [];
  const tutClean = stripJsCommentsPreservingLines(tutorialOverlaySrc ?? '');
  const appClean = stripJsCommentsPreservingLines(appSrc ?? '');

  const hasCombatModalMeasure =
    /\.kt-parchment-modal\b|\.combat-modal\b/.test(tutClean) &&
    /shootingModal/.test(tutClean) &&
    /meleeModal/.test(tutClean);
  const hasUnderfootProtection = /\.underfoot-inspector-bar\b/.test(tutClean);

  if (!hasCombatModalMeasure) {
    violations.push({
      file: 'src/components/GuidedTutorialOverlay.tsx',
      line: 1,
      detail:
        'GuidedTutorialOverlay must measure .kt-parchment-modal / .combat-modal when shootingModal or meleeModal is open and dock clear of dice pools (INV-17)',
    });
  }
  if (!hasUnderfootProtection) {
    violations.push({
      file: 'src/components/GuidedTutorialOverlay.tsx',
      line: 1,
      detail:
        'GuidedTutorialOverlay must include .underfoot-inspector-bar in bottomProtectedTop clamping (INV-17)',
    });
  }

  const hasBootcampWinnerCheck =
    /gameState\.bootcampStageId\s*&&\s*gameState\.winner\s*===\s*['"]player['"]/.test(
      appClean
    );
  const hasNextBootcampBtn = /gameover-next-bootcamp-btn/.test(appClean);

  if (!hasBootcampWinnerCheck || !hasNextBootcampBtn) {
    violations.push({
      file: 'src/App.tsx',
      line: 1,
      detail:
        "App.tsx must check gameState.bootcampStageId && gameState.winner === 'player' for Bootcamp victory & gameover-next-bootcamp-btn progression (INV-17)",
    });
  }

  return violations;
}

/** WX-15: Modal backdrop WeChat capsule clearance (--kt-capsule-bar-h >= 36 when capRight > 0, and .kt-modal-backdrop / .hub-modal-backdrop padding-top) */
export function checkWx15ModalCapsuleClearance(viewportSrc, cssFilesMap) {
  const violations = [];
  const vpClean = stripJsCommentsPreservingLines(viewportSrc ?? '');
  const fnIdx = vpClean.indexOf('installSafeAreaCssVars');
  const vpBody = fnIdx !== -1 ? (extractFunctionBody(vpClean, fnIdx) ?? vpClean.slice(fnIdx)) : vpClean;

  const setsCapsuleBarVar = /--kt-capsule-bar-h\b/.test(vpBody);
  const capRightGuardMatch = /capsulePadRightPx\s*>\s*0([^;]{0,120})/.exec(vpBody);
  let hasMinFloor36 = false;
  if (capRightGuardMatch) {
    const nums = [...capRightGuardMatch[1].matchAll(/\b(\d+)\b/g)].map((m) => Number(m[1]));
    hasMinFloor36 = nums.some((n) => n >= 36);
  }
  if (!setsCapsuleBarVar || !capRightGuardMatch || !hasMinFloor36) {
    violations.push({
      file: 'src/platform/viewport.ts',
      line: fnIdx !== -1 ? getLineNumberFromIndex(vpClean, fnIdx) : 1,
      detail:
        'installSafeAreaCssVars must set --kt-capsule-bar-h with a >= 36px floor whenever capsulePadRightPx > 0 (WX-15)',
    });
  }

  const requiredBackdrops = [
    { selector: '.kt-modal-backdrop', re: /\.kt-modal-backdrop\b/, fallbackFile: 'src/index.css', ok: false },
    { selector: '.hub-modal-backdrop', re: /\.hub-modal-backdrop\b/, fallbackFile: 'src/components/hub-v2.css', ok: false },
  ];

  for (const [relPath, raw] of Object.entries(cssFilesMap ?? {})) {
    const clean = stripCssCommentsPreservingLines(raw);
    const ruleRe = /([^{}@;]+)\{([^{}]*)\}/g;
    let m;
    while ((m = ruleRe.exec(clean)) !== null) {
      const sel = m[1].trim();
      const body = m[2];
      for (const req of requiredBackdrops) {
        if (!req.re.test(sel)) continue;
        const decls = body
          .split(';')
          .map((d) => d.trim())
          .filter(Boolean)
          .map((d) => {
            const colon = d.indexOf(':');
            if (colon === -1) return null;
            return {
              prop: d.slice(0, colon).trim().toLowerCase(),
              val: d.slice(colon + 1).trim(),
            };
          })
          .filter(Boolean);

        let topHasSafeTop = false;
        let topHasCapsuleBarH = false;
        for (const decl of decls) {
          if (decl.prop === 'padding') {
            topHasSafeTop = /--kt-safe-top\b/.test(decl.val);
            topHasCapsuleBarH = /--kt-capsule-bar-h\b/.test(decl.val);
          } else if (decl.prop === 'padding-top') {
            topHasSafeTop = /--kt-safe-top\b/.test(decl.val);
            topHasCapsuleBarH = /--kt-capsule-bar-h\b/.test(decl.val);
          }
        }
        if (topHasSafeTop && topHasCapsuleBarH) {
          req.ok = true;
        } else {
          violations.push({
            file: relPath,
            line: getLineNumberFromIndex(clean, m.index),
            detail: `${req.selector} padding-top must reference both --kt-safe-top and --kt-capsule-bar-h so modals clear the WeChat capsule (WX-15)`,
          });
        }
      }
    }
  }

  for (const req of requiredBackdrops) {
    if (!req.ok && !violations.some((v) => v.detail.includes(req.selector))) {
      violations.push({
        file: req.fallbackFile,
        line: 1,
        detail: `Missing ${req.selector} rule with padding-top referencing both --kt-safe-top and --kt-capsule-bar-h (WX-15)`,
      });
    }
  }

  return violations;
}

/** INV-18: Deep KT3E multi-rule combination guards across src/engine/ (Heavy, Obscured, Brutal, Blast+Torrent, Guard Stun, Hatchway 1", Counteract repeat lock & Storm exception) */
export function checkInv18Kt3eCombinationGuards(gameLogicSrc, geometrySrc, combatSrc) {
  const violations = [];
  const glClean = stripJsCommentsPreservingLines(gameLogicSrc ?? '');
  const geoClean = stripJsCommentsPreservingLines(geometrySrc ?? '');
  const cmbClean = stripJsCommentsPreservingLines(combatSrc ?? '');

  // 1. geometry.ts: computeFreeMovePreview must enforce Counteract action-repeat lock & post-Heavy-shoot movement lock
  const moveIdx = geoClean.indexOf('export function computeFreeMovePreview');
  const moveBody = moveIdx !== -1 ? (extractFunctionBody(geoClean, moveIdx) ?? '') : '';
  if (!moveBody || !/actionsPerformedThisTurn/.test(moveBody) || !/isMoveBlockedByHeavyShot/.test(moveBody)) {
    violations.push({
      file: 'src/engine/geometry.ts',
      line: moveIdx !== -1 ? getLineNumberFromIndex(geoClean, moveIdx) : 1,
      detail:
        'computeFreeMovePreview must guard Counteract actionsPerformedThisTurn repeat lock and isMoveBlockedByHeavyShot post-Heavy-shoot lock (INV-18)',
    });
  }

  // 2. geometry.ts: evaluateShootingTarget must enforce Counteract shoot-repeat lock & isHeavyWeaponBlockedByMove
  const evalIdx = geoClean.indexOf('export function evaluateShootingTarget');
  const evalBody = evalIdx !== -1 ? (extractFunctionBody(geoClean, evalIdx) ?? '') : '';
  if (!evalBody || !/actionsPerformedThisTurn/.test(evalBody) || !/isHeavyWeaponBlockedByMove/.test(evalBody)) {
    violations.push({
      file: 'src/engine/geometry.ts',
      line: evalIdx !== -1 ? getLineNumberFromIndex(geoClean, evalIdx) : 1,
      detail:
        'evaluateShootingTarget must guard Counteract actionsPerformedThisTurn repeat lock and isHeavyWeaponBlockedByMove (INV-18)',
    });
  }

  // 3. combat.ts: rollWeaponAttackPool must enforce Obscured crit suppression BEFORE Punishing/Rending
  const rollIdx = cmbClean.indexOf('export function rollWeaponAttackPool');
  const rollBody = rollIdx !== -1 ? (extractFunctionBody(cmbClean, rollIdx) ?? '') : '';
  const obsPos = rollBody.search(/targeting\?\.obscured/);
  const punishPos = rollBody.search(/\bhasPunishing\b/);
  if (!rollBody || obsPos === -1 || (punishPos !== -1 && obsPos > punishPos)) {
    violations.push({
      file: 'src/engine/combat.ts',
      line: rollIdx !== -1 ? getLineNumberFromIndex(cmbClean, rollIdx) : 1,
      detail:
        'rollWeaponAttackPool must evaluate targeting?.obscured crit suppression BEFORE hasPunishing/hasRending so obscured shots never retain Crits or Punishing hits (INV-18)',
    });
  }

  // 4. combat.ts: resolveMeleeStep must reject Brutal Normal parries BEFORE myPool.splice destroys the die
  const meleeIdx = cmbClean.indexOf('export function resolveMeleeStep');
  const meleeBody = meleeIdx !== -1 ? (extractFunctionBody(cmbClean, meleeIdx) ?? '') : '';
  const brutalPos = meleeBody.search(/rules\.includes\(\s*['"]brutal['"]\s*\)/);
  const splicePos = meleeBody.search(/myPool\.splice\s*\(/);
  if (!meleeBody || brutalPos === -1 || splicePos === -1 || brutalPos > splicePos) {
    violations.push({
      file: 'src/engine/combat.ts',
      line: meleeIdx !== -1 ? getLineNumberFromIndex(cmbClean, meleeIdx) : 1,
      detail:
        'resolveMeleeStep must reject Brutal Normal parries BEFORE myPool.splice() so illegal parries never destroy the player die (INV-18)',
    });
  }

  // 5. gameLogic.ts: Blast + Torrent secondary resolver handles both rules and triggers finalizeBattle on wipeout
  const blastIdx = glClean.indexOf('export function resolveBlastOrTorrentSecondariesImmediate');
  const collectIdx = glClean.indexOf('export function collectBlastOrTorrentSecondaryTargets');
  const blastBody = blastIdx !== -1 ? (extractFunctionBody(glClean, blastIdx) ?? '') : '';
  const collectBody = collectIdx !== -1 ? (extractFunctionBody(glClean, collectIdx) ?? '') : '';
  if (
    !collectBody ||
    !/blast_2/.test(collectBody) ||
    !/torrent_2/.test(collectBody) ||
    !blastBody ||
    !/finalizeBattle\s*\(/.test(blastBody)
  ) {
    violations.push({
      file: 'src/engine/gameLogic.ts',
      line: blastIdx !== -1 ? getLineNumberFromIndex(glClean, blastIdx) : 1,
      detail:
        'Blast/Torrent secondary target collector & resolver must cover both blast_2 and torrent_2 and invoke finalizeBattle on secondary wipeout (INV-18)',
    });
  }

  // 6. gameLogic.ts: applyDamageToOperative must clear onGuard on stun (applyStun), Counteract must gate Wolf Scouts Conceal by isPointInStorm, and toggleHatchwayDoor must check pointToRectDist
  const dmgIdx = glClean.indexOf('export function applyDamageToOperative');
  const dmgBody = dmgIdx !== -1 ? (extractFunctionBody(glClean, dmgIdx) ?? '') : '';
  if (!dmgBody || !/onGuard\s*:[^\n]*applyStun\s*\?\s*false\b/.test(dmgBody)) {
    violations.push({
      file: 'src/engine/gameLogic.ts',
      line: dmgIdx !== -1 ? getLineNumberFromIndex(glClean, dmgIdx) : 1,
      detail:
        'applyDamageToOperative must clear onGuard = false when applyStun is true (INV-18)',
    });
  }

  const counterIdx = glClean.indexOf('export function getEligibleCounteractOperatives');
  const counterBody = counterIdx !== -1 ? (extractFunctionBody(glClean, counterIdx) ?? '') : '';
  if (!counterBody || !/isPointInStorm\s*\(/.test(counterBody)) {
    violations.push({
      file: 'src/engine/gameLogic.ts',
      line: counterIdx !== -1 ? getLineNumberFromIndex(glClean, counterIdx) : 1,
      detail:
        'getEligibleCounteractOperatives must gate Wolf Scouts Conceal Counteract with isPointInStorm() (INV-18)',
    });
  }

  const doorIdx = glClean.indexOf('export function toggleHatchwayDoor');
  const doorBody = doorIdx !== -1 ? (extractFunctionBody(glClean, doorIdx) ?? '') : '';
  if (!doorBody || !/pointToRectDist\s*\(/.test(doorBody)) {
    violations.push({
      file: 'src/engine/gameLogic.ts',
      line: doorIdx !== -1 ? getLineNumberFromIndex(glClean, doorIdx) : 1,
      detail:
        'toggleHatchwayDoor must validate 1" proximity via pointToRectDist() before toggling door state (INV-18)',
    });
  }

  return violations;
}

/** WX-16: Standalone single-file zero-404 polish (inline data:image/svg+xml favicon, __KT_STANDALONE_SINGLEFILE__ boot flag & /api/* short-circuit) */
export function checkWx16StandaloneZeroNetworkPolish(bundleSingleSrc, envSrc, apiClientSrc) {
  const violations = [];
  const bundleClean = stripJsCommentsPreservingLines(bundleSingleSrc ?? '');
  const envClean = stripJsCommentsPreservingLines(envSrc ?? '');
  const apiClean = stripJsCommentsPreservingLines(apiClientSrc ?? '');

  // 1. scripts/bundle-single.mjs must embed public/favicon.svg as inline data:image/svg+xml;base64
  const hasInlineFavicon =
    /favicon\.svg/.test(bundleClean) &&
    /<link\b[^>]*rel=["']icon["'][^>]*href=["']data:image\/svg\+xml;base64,/i.test(bundleClean);
  if (!hasInlineFavicon) {
    violations.push({
      file: 'scripts/bundle-single.mjs',
      line: 1,
      detail:
        'scripts/bundle-single.mjs must inline public/favicon.svg as <link rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,..." /> (WX-16)',
    });
  }

  // 2. scripts/bundle-single.mjs must inject window.__KT_STANDALONE_SINGLEFILE__=true before the bundle <script>
  const flagMatch = /window\.__KT_STANDALONE_SINGLEFILE__\s*=\s*true/.exec(bundleClean);
  const bundleScriptMatch = /<script>\$\{js\}<\/script>/.exec(bundleClean);
  if (!flagMatch || (bundleScriptMatch && flagMatch.index > bundleScriptMatch.index)) {
    violations.push({
      file: 'scripts/bundle-single.mjs',
      line: flagMatch ? getLineNumberFromIndex(bundleClean, flagMatch.index) : 1,
      detail:
        'scripts/bundle-single.mjs must inject <script>window.__KT_STANDALONE_SINGLEFILE__=true;</script> before the main bundle <script> (WX-16)',
    });
  }

  // 3. src/platform/env.ts isStaticPagesHostWithoutApi() must check __KT_STANDALONE_SINGLEFILE__ & respect getApiBaseUrl()
  const staticFnIdx = envClean.indexOf('export function isStaticPagesHostWithoutApi');
  const staticFnBody =
    staticFnIdx !== -1 ? (extractFunctionBody(envClean, staticFnIdx) ?? '') : '';
  if (
    !staticFnBody ||
    !/getApiBaseUrl\s*\(\s*\)/.test(staticFnBody) ||
    !/__KT_STANDALONE_SINGLEFILE__/.test(staticFnBody)
  ) {
    violations.push({
      file: 'src/platform/env.ts',
      line: staticFnIdx !== -1 ? getLineNumberFromIndex(envClean, staticFnIdx) : 1,
      detail:
        'isStaticPagesHostWithoutApi() must honor getApiBaseUrl() override and return true when __KT_STANDALONE_SINGLEFILE__ === true (WX-16)',
    });
  }

  // 4. src/platform/apiClient.ts must short-circuit /api/* requests via isStaticPagesHostWithoutApi()
  if (!/isStaticPagesHostWithoutApi\s*\(\s*\)/.test(apiClean)) {
    violations.push({
      file: 'src/platform/apiClient.ts',
      line: 1,
      detail:
        'src/platform/apiClient.ts must short-circuit /api/* fetches via isStaticPagesHostWithoutApi() so standalone HTML emits 0 spurious 403/404s (WX-16)',
    });
  }

  return violations;
}

/** INV-19: Commander progression, O(1) Lv.30 prestige overflow, NaN-safe settlement/anti-farm/ELO & strict KT2 checksum */
export function checkInv19ProgressionEconomySafety(progressionSrc, matchmakingSrc) {
  const violations = [];
  const progClean = stripJsCommentsPreservingLines(progressionSrc ?? '');
  const matchClean = stripJsCommentsPreservingLines(matchmakingSrc ?? '');

  // 1. applyXpAndLevelProgress: O(1) prestige overflow (no unbounded while loop) + finite clamping
  const xpIdx = progClean.indexOf('export function applyXpAndLevelProgress');
  const xpBody = xpIdx !== -1 ? (extractFunctionBody(progClean, xpIdx) ?? '') : '';
  if (
    !xpBody ||
    /while\s*\(\s*xp\s*>=\s*PRESTIGE_OVERFLOW_XP\s*\)/.test(xpBody) ||
    !/Math\.floor\s*\(\s*xp\s*\/\s*PRESTIGE_OVERFLOW_XP\s*\)/.test(xpBody) ||
    !/clampNonNegativeInt\s*\(/.test(xpBody)
  ) {
    violations.push({
      file: 'src/data/commanderProgression.ts',
      line: xpIdx !== -1 ? getLineNumberFromIndex(progClean, xpIdx) : 1,
      detail:
        'applyXpAndLevelProgress must clamp finite XP via clampNonNegativeInt and compute Lv.30 prestige overflow in O(1) via Math.floor(xp / PRESTIGE_OVERFLOW_XP) (INV-19)',
    });
  }

  // 2. formatLocalCalendarDate: must sanitize nowMs via finite guard (no NaN-NaN-NaN dates)
  const dateIdx = progClean.indexOf('export function formatLocalCalendarDate');
  const dateBody = dateIdx !== -1 ? (extractFunctionBody(progClean, dateIdx) ?? '') : '';
  if (!dateBody || !/(?:sanitizeTimestampMs|Number\.isFinite)\s*\(/.test(dateBody)) {
    violations.push({
      file: 'src/data/commanderProgression.ts',
      line: dateIdx !== -1 ? getLineNumberFromIndex(progClean, dateIdx) : 1,
      detail:
        'formatLocalCalendarDate must sanitize nowMs via sanitizeTimestampMs/Number.isFinite so NaN timestamps never yield NaN-NaN-NaN (INV-19)',
    });
  }

  // 3. isAntiFarmInstantResign & settleActivityRewards: finite VP/TP/kills sanitization + monotonic peakElo
  const antiIdx = progClean.indexOf('export function isAntiFarmInstantResign');
  const antiBody = antiIdx !== -1 ? (extractFunctionBody(progClean, antiIdx) ?? '') : '';
  const settleIdx = progClean.indexOf('export function settleActivityRewards');
  const settleBody = settleIdx !== -1 ? (extractFunctionBody(progClean, settleIdx) ?? '') : '';
  if (
    !antiBody ||
    !/Number\.isFinite\s*\(/.test(antiBody) ||
    !/clampNonNegativeInt\s*\(/.test(antiBody)
  ) {
    violations.push({
      file: 'src/data/commanderProgression.ts',
      line: antiIdx !== -1 ? getLineNumberFromIndex(progClean, antiIdx) : 1,
      detail:
        'isAntiFarmInstantResign must sanitize turningPoint/playerVp/enemyKills with Number.isFinite & clampNonNegativeInt so malformed/NaN inputs cannot bypass anti-farm (INV-19)',
    });
  }
  if (
    !settleBody ||
    !/clampNonNegativeInt\s*\(\s*input\.playerVp\b/.test(settleBody) ||
    !/peakElo/.test(settleBody)
  ) {
    violations.push({
      file: 'src/data/commanderProgression.ts',
      line: settleIdx !== -1 ? getLineNumberFromIndex(progClean, settleIdx) : 1,
      detail:
        'settleActivityRewards must sanitize input.playerVp via clampNonNegativeInt and maintain monotonic stats.peakElo (INV-19)',
    });
  }

  // 4. importOfflineSyncCode: strict lowercase hex checksum (no .toLowerCase() bypassing bit-5 flips) & Unicode code-point nickname slice
  const impIdx = progClean.indexOf('export function importOfflineSyncCode');
  const impBody = impIdx !== -1 ? (extractFunctionBody(progClean, impIdx) ?? '') : '';
  if (!impBody || /\.toLowerCase\s*\(\s*\)/.test(impBody) || !/Array\.from\s*\(/.test(progClean)) {
    violations.push({
      file: 'src/data/commanderProgression.ts',
      line: impIdx !== -1 ? getLineNumberFromIndex(progClean, impIdx) : 1,
      detail:
        'importOfflineSyncCode must validate strict lowercase hex checksum (no .toLowerCase()) and nickname slicing must use Array.from() to preserve emoji surrogate pairs (INV-19)',
    });
  }

  // 5. getRankInfoFromElo in matchmaking.ts: must guard Number.isFinite(elo) so NaN never falls through to 九段
  const rankIdx = matchClean.indexOf('export function getRankInfoFromElo');
  const rankBody = rankIdx !== -1 ? (extractFunctionBody(matchClean, rankIdx) ?? '') : '';
  if (!rankBody || !/Number\.isFinite\s*\(\s*elo\s*\)/.test(rankBody)) {
    violations.push({
      file: 'src/data/matchmaking.ts',
      line: rankIdx !== -1 ? getLineNumberFromIndex(matchClean, rankIdx) : 1,
      detail:
        'getRankInfoFromElo must guard Number.isFinite(elo) so NaN/Infinity never fall through to 九段 (INV-19)',
    });
  }

  return violations;
}

/** INV-20: Single floating AI toast (no duplicate chatBubble in llmNote) & floating position: absolute|fixed on transient battle messages */
export function checkInv20SingleFloatingAiAndCompactCanvasBars(appSrc, indexCssSrc) {
  const violations = [];
  const appClean = stripJsCommentsPreservingLines(appSrc ?? '');
  const cssClean = stripCssCommentsPreservingLines(indexCssSrc ?? '');

  // 1. In src/App.tsx, if (llmNote) must NEVER set chatBubble alongside aiBanner (prevents duplicate AI toast + chat bubble)
  const llmMatch = /if\s*\(\s*llmNote\s*\)/.exec(appClean);
  if (!llmMatch) {
    violations.push({
      file: 'src/App.tsx',
      line: 1,
      detail: 'Could not locate if (llmNote) branch in src/App.tsx (INV-20)',
    });
  } else {
    const llmBlock = extractBraceBlock(appClean, llmMatch.index) ?? '';
    if (/\bchatBubble\s*:/.test(llmBlock)) {
      violations.push({
        file: 'src/App.tsx',
        line: getLineNumberFromIndex(appClean, llmMatch.index),
        detail:
          'Duplicate AI display forbidden (INV-20): if (llmNote) must set ONLY aiBanner, never chatBubble alongside aiBanner',
      });
    }
  }

  // 2. Auto-clear aiBanner timeout & guard .ai-action-toast against overlapping chatBubble
  const hasAutoClearAiBanner =
    /gameState\?\.aiBanner/.test(appClean) && /aiBanner\s*:\s*null/.test(appClean);
  if (!hasAutoClearAiBanner) {
    violations.push({
      file: 'src/App.tsx',
      line: 1,
      detail:
        'src/App.tsx must auto-clear gameState?.aiBanner (aiBanner: null) so stale AI banners do not linger over the battlefield (INV-20)',
    });
  }

  const hasNonOverlapToastGuard =
    /gameState\.aiBanner[\s\S]{0,80}!\s*gameState\.chatBubble[\s\S]{0,120}ai-action-toast/.test(
      appClean
    );
  if (!hasNonOverlapToastGuard) {
    violations.push({
      file: 'src/App.tsx',
      line: 1,
      detail:
        'src/App.tsx must guard .ai-action-toast with !gameState.chatBubble so AI toast and quick-chat bubble never overlap (INV-20)',
    });
  }

  // 3. In src/index.css, both .ai-action-toast and .floating-chat-bubble must use position: absolute or fixed (never static/relative)
  for (const selector of ['.ai-action-toast', '.floating-chat-bubble']) {
    const ruleRe = /([^{}@;]+)\{([^{}]*)\}/g;
    let hasFloating = false;
    let hasNonFloating = false;
    let badLine = 1;
    let m;
    while ((m = ruleRe.exec(cssClean)) !== null) {
      const sel = m[1].trim();
      const body = m[2];
      const escaped = selector.replace('.', '\\.');
      if (!new RegExp(`${escaped}(?![a-zA-Z0-9_-])`).test(sel)) continue;
      if (/position\s*:\s*(absolute|fixed)\b/.test(body)) {
        hasFloating = true;
      }
      if (/position\s*:\s*(static|relative|sticky)\b/.test(body)) {
        hasNonFloating = true;
        badLine = getLineNumberFromIndex(cssClean, m.index);
      }
    }
    if (!hasFloating || hasNonFloating) {
      violations.push({
        file: 'src/index.css',
        line: badLine,
        detail: `${selector} must declare position: absolute or fixed (never static/relative) so transient messages float without shifting the battlefield canvas (INV-20)`,
      });
    }
  }

  return violations;
}

/** INV-21: Pure TypeScript Game Engine layers (camera2d, director, spatialInput, tacticalSnap, threatTelemetry, smartCombatDice) — required exports & zero DOM/React/Storage/Platform/Cosmetics */
export function checkInv21PureGameEngineLayers(gameEngineFilesMap) {
  const violations = [];
  const requiredSpecs = [
    {
      relPath: 'src/game/camera2d.ts',
      exports: ['focusCameraOnDuel', 'stepCamera2D'],
    },
    {
      relPath: 'src/game/director.ts',
      exports: ['ingestStateTransition', 'stepDirector', 'skipActiveDirectorClips'],
    },
    {
      relPath: 'src/game/spatialInput.ts',
      exports: ['computeSpatialAffordances', 'resolveSpatialBoardIntent'],
    },
    {
      relPath: 'src/game/tacticalSnap.ts',
      exports: ['computeTacticalSnapAnchors', 'quantizeAndSnapMovePoint'],
    },
    {
      relPath: 'src/game/threatTelemetry.ts',
      exports: ['computeSpotThreatTelemetry'],
    },
    {
      relPath: 'src/game/smartCombatDice.ts',
      exports: ['evaluateShootingDecisionStep', 'evaluateMeleeDecisionStep'],
    },
  ];

  const forbiddenRe =
    /\b(?:window|document|navigator)\.|(?:\b(?:localStorage|sessionStorage|cosmetics)\b)|from\s+['"]react['"]|from\s+['"][^'"]*\/platform(?:\/[^'"]*)?['"]/g;

  for (const spec of requiredSpecs) {
    const raw = gameEngineFilesMap?.[spec.relPath];
    if (typeof raw !== 'string' || raw.trim().length === 0) {
      violations.push({
        file: spec.relPath,
        line: 1,
        detail: `Missing required pure game engine module ${spec.relPath} (INV-21)`,
      });
      continue;
    }

    const clean = stripJsCommentsPreservingLines(raw);
    for (const fnName of spec.exports) {
      const exportRe = new RegExp(`export\\s+(?:function|const)\\s+${fnName}\\b`);
      if (!exportRe.test(clean)) {
        violations.push({
          file: spec.relPath,
          line: 1,
          detail: `${spec.relPath} must export ${fnName}() (INV-21)`,
        });
      }
    }

    const re = new RegExp(forbiddenRe.source, 'g');
    let m;
    while ((m = re.exec(clean)) !== null) {
      violations.push({
        file: spec.relPath,
        line: getLineNumberFromIndex(clean, m.index),
        detail: `Pure game engine module ${spec.relPath} must not reference "${m[0]}" (zero DOM/React/Storage/Platform/Cosmetics, INV-21)`,
      });
    }
  }

  return violations;
}

/** INV-22: Standalone Game Client Architecture — locked root viewport, OnBoardDuelDock + duel-dock-active bleed guard, SceneTransitionCurtain, CampDioramaCanvas palette parity, and inline zero-403 favicon */
export function checkInv22StandaloneGameClientArchitecture(
  indexCssSrc,
  appSrc,
  setupScreenSrc,
  campDioramaSrc,
  indexHtmlSrc
) {
  const violations = [];
  const cssClean = stripCssCommentsPreservingLines(indexCssSrc ?? '');
  const appClean = stripJsCommentsPreservingLines(appSrc ?? '');
  const setupClean = stripJsCommentsPreservingLines(setupScreenSrc ?? '');

  // 1. src/index.css must lock root game client viewport (`overflow: hidden` on `#root` / `body`)
  //    AND hide `.battle-action-panels` when `.duel-dock-active` is present (zero HUD bleed-through)
  let hasRootOverflowHidden = false;
  let hasDuelDockBleedGuardCss = false;
  const ruleRe = /([^{}@;]+)\{([^{}]*)\}/g;
  let m;
  while ((m = ruleRe.exec(cssClean)) !== null) {
    const sel = m[1].trim();
    const body = m[2];
    if (/(?:#root\b|\bbody\b)/.test(sel) && /overflow\s*:\s*hidden\b/.test(body)) {
      hasRootOverflowHidden = true;
    }
    if (
      /\.duel-dock-active\b[\s\S]*\.battle-action-panels\b/.test(sel) &&
      /(?:opacity\s*:\s*0(?:\D|$)|display\s*:\s*none\b|visibility\s*:\s*hidden\b)/.test(body)
    ) {
      hasDuelDockBleedGuardCss = true;
    }
  }
  if (!hasRootOverflowHidden) {
    violations.push({
      file: 'src/index.css',
      line: 1,
      detail:
        'src/index.css must lock the root game client viewport with overflow: hidden on #root / body (INV-22)',
    });
  }
  if (!hasDuelDockBleedGuardCss) {
    violations.push({
      file: 'src/index.css',
      line: 1,
      detail:
        'src/index.css must hide .battle-action-panels when .duel-dock-active is active so battle HUD text never bleeds behind OnBoardDuelDock (INV-22)',
    });
  }

  // 2. src/App.tsx must mount OnBoardShootingDock, OnBoardMeleeDock, SceneTransitionCurtain,
  //    toggle `duel-dock-active` while combat docks are open, and NOT mount full-screen <ShootingModal / <MeleeModal
  if (!/<OnBoardShootingDock\b/.test(appClean)) {
    violations.push({
      file: 'src/App.tsx',
      line: 1,
      detail: 'src/App.tsx must mount <OnBoardShootingDock /> for live on-board shooting duels (INV-22)',
    });
  }
  if (!/<OnBoardMeleeDock\b/.test(appClean)) {
    violations.push({
      file: 'src/App.tsx',
      line: 1,
      detail: 'src/App.tsx must mount <OnBoardMeleeDock /> for live on-board melee duels (INV-22)',
    });
  }
  if (!/<SceneTransitionCurtain\b/.test(appClean)) {
    violations.push({
      file: 'src/App.tsx',
      line: 1,
      detail: 'src/App.tsx must mount <SceneTransitionCurtain /> for armored scene transitions (INV-22)',
    });
  }
  if (!/\bduel-dock-active\b/.test(appClean)) {
    violations.push({
      file: 'src/App.tsx',
      line: 1,
      detail:
        'src/App.tsx must apply the duel-dock-active modifier class when shooting/melee OnBoardDuelDock is open (INV-22)',
    });
  }
  const legacyShootingMatch = /<ShootingModal\b/.exec(appClean);
  if (legacyShootingMatch) {
    violations.push({
      file: 'src/App.tsx',
      line: getLineNumberFromIndex(appClean, legacyShootingMatch.index),
      detail: 'src/App.tsx must NOT mount legacy full-screen <ShootingModal /> (use <OnBoardShootingDock />, INV-22)',
    });
  }
  const legacyMeleeMatch = /<MeleeModal\b/.exec(appClean);
  if (legacyMeleeMatch) {
    violations.push({
      file: 'src/App.tsx',
      line: getLineNumberFromIndex(appClean, legacyMeleeMatch.index),
      detail: 'src/App.tsx must NOT mount legacy full-screen <MeleeModal /> (use <OnBoardMeleeDock />, INV-22)',
    });
  }

  // 3. src/components/SetupScreen.tsx must mount <CampDioramaCanvas />
  if (!/<CampDioramaCanvas\b/.test(setupClean)) {
    violations.push({
      file: 'src/components/SetupScreen.tsx',
      line: 1,
      detail: 'src/components/SetupScreen.tsx must mount <CampDioramaCanvas /> as the live camp centerpiece (INV-22)',
    });
  }

  // 4. src/game/scenes/CampDioramaCanvas.tsx must preserve arcade (daylight) vs glass (dark obsidian) palette parity
  if (typeof campDioramaSrc === 'string') {
    const dioramaClean = stripJsCommentsPreservingLines(campDioramaSrc);
    const invertedPaletteMatch =
      /\bisGlass\s*\?\s*\{[^}]*#dde7f2/i.exec(dioramaClean) ||
      /\bif\s*\(\s*isGlass\s*\)\s*\{[^}]*#f4f8fc/i.exec(dioramaClean);
    if (invertedPaletteMatch) {
      violations.push({
        file: 'src/game/scenes/CampDioramaCanvas.tsx',
        line: getLineNumberFromIndex(dioramaClean, invertedPaletteMatch.index),
        detail:
          'CampDioramaCanvas.tsx must NOT assign bright daylight colors (#dde7f2/#f4f8fc) under isGlass (glass = dark obsidian, arcade = daylight, INV-22)',
      });
    }
    if (!/#(?:0d1422|101722)\b/i.test(dioramaClean)) {
      violations.push({
        file: 'src/game/scenes/CampDioramaCanvas.tsx',
        line: 1,
        detail:
          'CampDioramaCanvas.tsx must define the dark obsidian glass palette (#0d1422 or #101722) for glass UI theme (INV-22)',
      });
    }
  }

  // 5. index.html must inline a data:image/svg+xml favicon so static servers / vite preview never emit 403/404 favicon errors
  if (typeof indexHtmlSrc === 'string') {
    const hasInlineSvgFavicon =
      /<link\b[^>]*rel=["']icon["'][^>]*href=["']data:image\/svg\+xml/i.test(indexHtmlSrc) ||
      /<link\b[^>]*href=["']data:image\/svg\+xml[^>]*rel=["']icon["']/i.test(indexHtmlSrc);
    if (!hasInlineSvgFavicon) {
      violations.push({
        file: 'index.html',
        line: 1,
        detail:
          'index.html must inline <link rel="icon" type="image/svg+xml" href="data:image/svg+xml..." /> to prevent /favicon.svg 403/404 console errors (INV-22)',
      });
    }
  }

  return violations;
}

/** INV-23: Mobile viewport cover zoom, tactical snap wiring, top/bottom anti-clutter, fixed .interact-tray & OnBoardDuelDock anti-squeeze */
export function checkInv23MobileViewportAndAntiClipping(
  boardViewportSrc,
  canvasSrc,
  indexCssSrc,
  appSrc,
  duelDockSrc
) {
  const violations = [];
  const bvClean = stripJsCommentsPreservingLines(boardViewportSrc ?? '');
  const cvClean = stripJsCommentsPreservingLines(canvasSrc ?? '');
  const cssClean = stripCssCommentsPreservingLines(indexCssSrc ?? '');
  const appClean = stripJsCommentsPreservingLines(appSrc ?? '');
  const dockClean = stripJsCommentsPreservingLines(duelDockSrc ?? '');

  // Sub-check A: Smart Mobile Camera & Tactical Snap Wiring
  if (!/export\s+(?:function|const)\s+computeMobileCoverZoom\b/.test(bvClean)) {
    violations.push({
      file: 'src/components/boardViewport.ts',
      line: 1,
      detail:
        'src/components/boardViewport.ts must export computeMobileCoverZoom() for zero-letterbox mobile cover zoom (INV-23)',
    });
  }
  if (!/export\s+(?:function|const)\s+boardViewFocusedAtInches\b/.test(bvClean)) {
    violations.push({
      file: 'src/components/boardViewport.ts',
      line: 1,
      detail:
        'src/components/boardViewport.ts must export boardViewFocusedAtInches() for smooth active-unit camera framing (INV-23)',
    });
  }
  if (!/\bcomputeTacticalSnapAnchors\s*\(/.test(cvClean)) {
    violations.push({
      file: 'src/components/BattlefieldCanvas.tsx',
      line: 1,
      detail:
        'src/components/BattlefieldCanvas.tsx must invoke computeTacticalSnapAnchors() to render tactical snap anchors (INV-23)',
    });
  }
  if (!/\bquantizeAndSnapMovePoint\s*\(/.test(cvClean)) {
    violations.push({
      file: 'src/components/BattlefieldCanvas.tsx',
      line: 1,
      detail:
        'src/components/BattlefieldCanvas.tsx must invoke quantizeAndSnapMovePoint() for magnetic snap & cover auto-docking (INV-23)',
    });
  }

  // Sub-check B: Mobile Top/Bottom Anti-Clutter (@media (max-width: 639px))
  const requiredMobileHidden = [
    '.topbar-obj-dots',
    '#battle-theme-toggle-btn',
    '#cmd-move-btn',
    '#cmd-dash-btn',
    '#cmd-shoot-btn',
    '#cmd-charge-btn',
    '#cmd-fight-btn',
  ];
  const hiddenIn639 = new Set();
  let found639Media = false;
  const mediaRe = /@media\s*([^{]+)\{/g;
  let mm;
  while ((mm = mediaRe.exec(cssClean)) !== null) {
    if (!/max-width\s*:\s*639px\b/i.test(mm[1])) continue;
    const mediaBlock = extractBraceBlock(cssClean, mm.index);
    if (!mediaBlock) continue;
    found639Media = true;
    const inner = mediaBlock.slice(1, -1);
    const innerRuleRe = /([^{}@;]+)\{([^{}]*)\}/g;
    let rm;
    while ((rm = innerRuleRe.exec(inner)) !== null) {
      if (!/display\s*:\s*none\b/i.test(rm[2])) continue;
      const selParts = rm[1].split(',').map((s) => s.trim());
      for (const reqSel of requiredMobileHidden) {
        const escaped = reqSel.replace(/[.#]/g, '\\$&');
        const re = new RegExp(`${escaped}(?![a-zA-Z0-9_-])`);
        if (selParts.some((part) => re.test(part))) {
          hiddenIn639.add(reqSel);
        }
      }
    }
  }
  const missingMobileHidden = requiredMobileHidden.filter((s) => !hiddenIn639.has(s));
  if (!found639Media || missingMobileHidden.length > 0) {
    violations.push({
      file: 'src/index.css',
      line: 1,
      detail: !found639Media
        ? 'src/index.css must define @media (max-width: 639px) mobile anti-clutter rules hiding top/bottom redundant controls (INV-23)'
        : `@media (max-width: 639px) must hide ${missingMobileHidden.join(', ')} with display: none to prevent mobile HUD clutter (INV-23)`,
    });
  }

  // Sub-check C: .interact-tray Escape from .battle-action-panels Clipping (Screenshot d960013e)
  let interactTrayHasFixed = false;
  let interactTrayBadPosLine = 0;
  const cssRuleRe = /([^{}@;]+)\{([^{}]*)\}/g;
  let cm;
  while ((cm = cssRuleRe.exec(cssClean)) !== null) {
    const selParts = cm[1].split(',').map((s) => s.trim());
    const targetsInteractTray = selParts.some((part) =>
      /(?:^|[\s>~+])\.interact-tray(?::[a-z-]+)?$/i.test(part)
    );
    if (!targetsInteractTray) continue;
    const body = cm[2];
    if (/position\s*:\s*fixed\b/i.test(body)) {
      interactTrayHasFixed = true;
    }
    if (/position\s*:\s*(?:absolute|relative|static|sticky)\b/i.test(body)) {
      interactTrayBadPosLine = getLineNumberFromIndex(cssClean, cm.index);
    }
  }
  if (!interactTrayHasFixed || interactTrayBadPosLine > 0) {
    violations.push({
      file: 'src/index.css',
      line: interactTrayBadPosLine || 1,
      detail:
        '.interact-tray must use position: fixed (never absolute/relative/static) so skills/wargear tray escapes .battle-action-panels clipping (INV-23)',
    });
  }

  const actionPanelsMatch =
    /<div\b[^>]*className=["'][^"']*\bbattle-action-panels\b[^"']*["'][^>]*>/.exec(appClean);
  const footerDeckMatch =
    /<footer\b[^>]*className=["'][^"']*\bbattle-bottom-deck\b[^"']*["'][^>]*>/.exec(appClean);
  const trayMatches = [
    ...appClean.matchAll(/className=["'][^"']*\binteract-tray(?![a-zA-Z0-9_-])[^"']*["']/g),
  ];

  if (trayMatches.length === 0) {
    violations.push({
      file: 'src/App.tsx',
      line: 1,
      detail: 'src/App.tsx must render .interact-tray outside .battle-action-panels (INV-23)',
    });
  } else {
    let actionPanelsCloseEnd = -1;
    if (actionPanelsMatch) {
      const divTagRe = /<\/?div\b[^>]*>/g;
      divTagRe.lastIndex = actionPanelsMatch.index;
      let depth = 0;
      let dm;
      while ((dm = divTagRe.exec(appClean)) !== null) {
        const tag = dm[0];
        if (tag.startsWith('</')) {
          depth -= 1;
          if (depth === 0) {
            actionPanelsCloseEnd = dm.index + tag.length;
            break;
          }
        } else if (!tag.endsWith('/>')) {
          depth += 1;
        }
      }
    }

    let footerCloseEnd = -1;
    if (footerDeckMatch) {
      const footerCloseIdx = appClean.indexOf('</footer>', footerDeckMatch.index);
      if (footerCloseIdx !== -1) {
        footerCloseEnd = footerCloseIdx + '</footer>'.length;
      }
    }

    for (const tm of trayMatches) {
      const trayIdx = tm.index ?? 0;
      const insideFooter =
        footerDeckMatch !== null &&
        trayIdx > footerDeckMatch.index &&
        (footerCloseEnd === -1 || trayIdx < footerCloseEnd);
      const insideActionPanels =
        actionPanelsMatch !== null &&
        trayIdx > actionPanelsMatch.index &&
        (actionPanelsCloseEnd === -1 || trayIdx < actionPanelsCloseEnd);
      if (insideFooter || insideActionPanels) {
        violations.push({
          file: 'src/App.tsx',
          line: getLineNumberFromIndex(appClean, trayIdx),
          detail:
            '.interact-tray in src/App.tsx must be rendered AFTER closing .battle-action-panels (never nested inside .battle-action-panels or <footer className="battle-bottom-deck">) (INV-23)',
        });
      }
    }
  }

  // Sub-check D: OnBoardDuelDock Anti-Squeeze & Ranged Melee-Ploy Exclusion (Screenshot 5b6912a8)
  const scopedCssMatch = /const\s+DOCK_SCOPED_CSS\s*=\s*`([\s\S]*?)`/.exec(dockClean);
  const dockCssRaw = scopedCssMatch ? scopedCssMatch[1] : dockClean;
  const dockCssClean = stripCssCommentsPreservingLines(dockCssRaw);

  let dockHasOverflowYAuto = false;
  let dockHasOverflowHidden = false;
  let tacticalStripHasWrap = false;
  let tacticalStripHasNowrap = false;
  let pixelDiceRowHasWrap = false;
  let pixelDiceRowHasNowrap = false;
  let diceArenaHasTightMaxHeight = false;

  const dockRuleRe = /([^{}@;]+)\{([^{}]*)\}/g;
  let dcm;
  while ((dcm = dockRuleRe.exec(dockCssClean)) !== null) {
    const selParts = dcm[1].split(',').map((s) => s.trim());
    const body = dcm[2];

    if (selParts.some((p) => /(?:^|[\s>~+])\.onboard-duel-dock(?::[a-z-]+)?$/i.test(p))) {
      if (/overflow-y\s*:\s*auto\b/i.test(body)) dockHasOverflowYAuto = true;
      if (/\boverflow(?:-y)?\s*:\s*hidden\b/i.test(body)) dockHasOverflowHidden = true;
    }
    if (selParts.some((p) => /(?:^|[\s>~+])\.duel-tactical-strip(?::[a-z-]+)?$/i.test(p))) {
      if (/flex-wrap\s*:\s*wrap\b/i.test(body)) tacticalStripHasWrap = true;
      if (/flex-wrap\s*:\s*nowrap\b/i.test(body)) tacticalStripHasNowrap = true;
    }
    if (selParts.some((p) => /(?:^|[\s>~+])\.pixel-dice-row(?::[a-z-]+)?$/i.test(p))) {
      if (/flex-wrap\s*:\s*wrap\b/i.test(body)) pixelDiceRowHasWrap = true;
      if (/flex-wrap\s*:\s*nowrap\b/i.test(body)) pixelDiceRowHasNowrap = true;
    }
    if (selParts.some((p) => /(?:^|[\s>~+])\.duel-dice-arena(?::[a-z-]+)?$/i.test(p))) {
      if (/max-height\s*:\s*7[06]px\b/i.test(body)) diceArenaHasTightMaxHeight = true;
    }
  }

  if (!dockHasOverflowYAuto || dockHasOverflowHidden) {
    violations.push({
      file: 'src/game/scenes/OnBoardDuelDock.tsx',
      line: 1,
      detail:
        '.onboard-duel-dock must use overflow-y: auto (NOT overflow: hidden) so tall combat docks never clip CTA/dice on mobile (INV-23)',
    });
  }
  if (!tacticalStripHasWrap || tacticalStripHasNowrap) {
    violations.push({
      file: 'src/game/scenes/OnBoardDuelDock.tsx',
      line: 1,
      detail:
        '.duel-tactical-strip must set flex-wrap: wrap (never nowrap) so combat ploy chips never squeeze or clip horizontally (INV-23)',
    });
  }
  if (!pixelDiceRowHasWrap || pixelDiceRowHasNowrap) {
    violations.push({
      file: 'src/game/scenes/OnBoardDuelDock.tsx',
      line: 1,
      detail:
        '.pixel-dice-row inside OnBoardDuelDock must set flex-wrap: wrap so dice rows never clip off-screen on narrow phones (INV-23)',
    });
  }
  if (diceArenaHasTightMaxHeight) {
    violations.push({
      file: 'src/game/scenes/OnBoardDuelDock.tsx',
      line: 1,
      detail:
        '.duel-dice-arena must NOT declare max-height: 70px/76px (clips wrapped dice captions on mobile, INV-23)',
    });
  }

  const shootDockIdx = dockClean.search(/(?:export\s+)?(?:function|const)\s+OnBoardShootingDock\b/);
  if (shootDockIdx === -1) {
    violations.push({
      file: 'src/game/scenes/OnBoardDuelDock.tsx',
      line: 1,
      detail: 'Could not locate OnBoardShootingDock component in OnBoardDuelDock.tsx (INV-23)',
    });
  } else {
    const shootBody = extractFunctionBody(dockClean, shootDockIdx) ?? dockClean.slice(shootDockIdx);
    if (!/['"]ploy_nobz_krump_em['"]/.test(shootBody)) {
      violations.push({
        file: 'src/game/scenes/OnBoardDuelDock.tsx',
        line: getLineNumberFromIndex(dockClean, shootDockIdx),
        detail:
          "OnBoardShootingDock must explicitly exclude melee-only ploy 'ploy_nobz_krump_em' from ranged shooting ploy chips (INV-23)",
      });
    }
  }

  return violations;
}

/** INV-24: Compact killteam.cn-inspired Datacard System, 100% WeaponRuleKey Glossary (Zero Emoji), & Cross-Modal Adoption */
export function checkInv24CompactDatacardAndZeroIconKeywords(
  typesSrc,
  ktGlossarySrc,
  ktDatacardSrc,
  operativeDetailSrc,
  tacticalLibrarySrc,
  wargearGuideSrc,
  duelDockSrc
) {
  const violations = [];
  const typesClean = stripJsCommentsPreservingLines(typesSrc ?? '');
  const glossaryClean = stripJsCommentsPreservingLines(ktGlossarySrc ?? '');
  const datacardClean = stripJsCommentsPreservingLines(ktDatacardSrc ?? '');
  const opDetailClean = stripJsCommentsPreservingLines(operativeDetailSrc ?? '');
  const libraryClean = stripJsCommentsPreservingLines(tacticalLibrarySrc ?? '');
  const wargearClean = stripJsCommentsPreservingLines(wargearGuideSrc ?? '');
  const duelClean = stripJsCommentsPreservingLines(duelDockSrc ?? '');

  // Sub-check A: src/data/ktGlossary.ts — 100% WeaponRuleKey coverage + zero decorative emoji inside KT_GLOSSARY_ENTRIES
  const weaponTypeMatch = /export\s+type\s+WeaponRuleKey\s*=([\s\S]*?);/.exec(typesClean);
  if (!weaponTypeMatch) {
    violations.push({
      file: 'src/types/game.ts',
      line: 1,
      detail: 'Could not locate export type WeaponRuleKey union in src/types/game.ts (INV-24)',
    });
  } else {
    const ruleKeys = [];
    const litRe = /['"]([a-zA-Z0-9_]+)['"]/g;
    let lm;
    while ((lm = litRe.exec(weaponTypeMatch[1])) !== null) {
      ruleKeys.push(lm[1]);
    }
    if (ruleKeys.length === 0) {
      violations.push({
        file: 'src/types/game.ts',
        line: getLineNumberFromIndex(typesClean, weaponTypeMatch.index),
        detail: 'WeaponRuleKey union parsed 0 entries (INV-24)',
      });
    } else {
      const entriesDeclIdx = glossaryClean.search(
        /export\s+const\s+KT_GLOSSARY_ENTRIES\b/
      );
      const entriesBlock =
        entriesDeclIdx !== -1
          ? extractAfterEqualsBraceBlock(glossaryClean, entriesDeclIdx)
          : null;
      if (!entriesBlock) {
        violations.push({
          file: 'src/data/ktGlossary.ts',
          line: 1,
          detail:
            'Could not locate export const KT_GLOSSARY_ENTRIES = { ... } block in src/data/ktGlossary.ts (INV-24)',
        });
      } else {
        const entriesBlockStart = glossaryClean.indexOf(entriesBlock, entriesDeclIdx);
        const missingKeys = ruleKeys.filter(
          (k) => !new RegExp(`(?:^|[\\s{,])['"]?${k}['"]?\\s*:\\s*\\{`).test(entriesBlock)
        );
        if (missingKeys.length > 0) {
          violations.push({
            file: 'src/data/ktGlossary.ts',
            line: getLineNumberFromIndex(glossaryClean, entriesBlockStart),
            detail: `KT_GLOSSARY_ENTRIES is missing WeaponRuleKey entries: ${missingKeys.join(', ')} (INV-24)`,
          });
        }

        const emojiRe = /\p{Extended_Pictographic}/gu;
        const em = emojiRe.exec(entriesBlock);
        if (em) {
          violations.push({
            file: 'src/data/ktGlossary.ts',
            line: getLineNumberFromIndex(glossaryClean, entriesBlockStart + em.index),
            detail: `KT_GLOSSARY_ENTRIES must contain zero decorative emoji pictographs (found "${em[0]}", INV-24)`,
          });
        }
      }
    }
  }

  // Sub-check B: src/components/KtDatacardSystem.tsx — .ktcn-stat-strip (5 stats), 4-col weapon headers, .kt-term-link, KtRuleFocusCard
  if (!/\bktcn-stat-strip\b/.test(datacardClean)) {
    violations.push({
      file: 'src/components/KtDatacardSystem.tsx',
      line: 1,
      detail: 'KtDatacardSystem.tsx must render .ktcn-stat-strip compact stat bar (INV-24)',
    });
  }
  const requiredStatLabels = ['APL', '移动', '豁免', '耐伤', '底座'];
  const missingStatLabels = requiredStatLabels.filter(
    (label) => !new RegExp(`>\\s*${label}\\s*<`).test(datacardClean)
  );
  if (missingStatLabels.length > 0) {
    violations.push({
      file: 'src/components/KtDatacardSystem.tsx',
      line: 1,
      detail: `KtDatacardSystem.tsx .ktcn-stat-strip is missing required stat labels: ${missingStatLabels.join(', ')} (INV-24)`,
    });
  }

  const requiredWeaponHeaders = ['武器', '攻击', '命中', '伤害'];
  const missingWeaponHeaders = requiredWeaponHeaders.filter(
    (hdr) => !new RegExp(`<th\\b[^>]*>\\s*${hdr}\\s*</th>`).test(datacardClean)
  );
  if (missingWeaponHeaders.length > 0) {
    violations.push({
      file: 'src/components/KtDatacardSystem.tsx',
      line: 1,
      detail: `KtDatacardSystem.tsx 4-column weapon table is missing headers: ${missingWeaponHeaders.join(', ')} (INV-24)`,
    });
  }

  if (!/\bkt-term-link\b/.test(datacardClean)) {
    violations.push({
      file: 'src/components/KtDatacardSystem.tsx',
      line: 1,
      detail: 'KtDatacardSystem.tsx must render clickable .kt-term-link glossary term buttons (INV-24)',
    });
  }
  if (!/export\s+(?:const|function)\s+KtRuleFocusCard\b/.test(datacardClean)) {
    violations.push({
      file: 'src/components/KtDatacardSystem.tsx',
      line: 1,
      detail: 'KtDatacardSystem.tsx must export KtRuleFocusCard for in-place rule focus cards (INV-24)',
    });
  }

  // Sub-check C: Cross-Modal Adoption & Zero Crest/Emoji-Wall Regression
  // C1. OperativeDetailModal.tsx
  if (!/<KtOperativeCard\b/.test(opDetailClean)) {
    violations.push({
      file: 'src/components/OperativeDetailModal.tsx',
      line: 1,
      detail: 'OperativeDetailModal.tsx must mount <KtOperativeCard /> (INV-24)',
    });
  }
  const opCrestMatch = /\b(?:WingedSkullCrest|PurityWaxSeal)\b/.exec(opDetailClean);
  if (opCrestMatch) {
    violations.push({
      file: 'src/components/OperativeDetailModal.tsx',
      line: getLineNumberFromIndex(opDetailClean, opCrestMatch.index),
      detail: `OperativeDetailModal.tsx must NOT import or render decorative ${opCrestMatch[0]} (INV-24)`,
    });
  }
  const opRawRuleWallMatch =
    /\bWEAPON_RULE_META\b/.exec(opDetailClean) || /\{\s*meta\.desc\s*\}/.exec(opDetailClean);
  if (opRawRuleWallMatch) {
    violations.push({
      file: 'src/components/OperativeDetailModal.tsx',
      line: getLineNumberFromIndex(opDetailClean, opRawRuleWallMatch.index),
      detail: `OperativeDetailModal.tsx must NOT render raw WEAPON_RULE_META / inline {meta.desc} walls (found "${opRawRuleWallMatch[0]}", INV-24)`,
    });
  }

  // C2. TacticalLibraryModal.tsx
  if (!/<KtOperativeCard\b/.test(libraryClean)) {
    violations.push({
      file: 'src/components/TacticalLibraryModal.tsx',
      line: 1,
      detail: 'TacticalLibraryModal.tsx must mount <KtOperativeCard /> for faction operative datacards (INV-24)',
    });
  }
  if (!/全收/.test(libraryClean) || !/全展/.test(libraryClean)) {
    violations.push({
      file: 'src/components/TacticalLibraryModal.tsx',
      line: 1,
      detail: 'TacticalLibraryModal.tsx must include 全收 and 全展 accordion controls (INV-24)',
    });
  }

  // C3. WargearGuideModal.tsx
  if (!/<KtOperativeCard\b/.test(wargearClean)) {
    violations.push({
      file: 'src/components/WargearGuideModal.tsx',
      line: 1,
      detail: 'WargearGuideModal.tsx must mount <KtOperativeCard /> for live squad inspection (INV-24)',
    });
  }
  if (!/我方小队/.test(wargearClean) || !/对方小队/.test(wargearClean)) {
    violations.push({
      file: 'src/components/WargearGuideModal.tsx',
      line: 1,
      detail: 'WargearGuideModal.tsx must provide 我方小队 and 对方小队 tabs (INV-24)',
    });
  }
  const wgCrestMatch = /\bWingedSkullCrest\b/.exec(wargearClean);
  if (wgCrestMatch) {
    violations.push({
      file: 'src/components/WargearGuideModal.tsx',
      line: getLineNumberFromIndex(wargearClean, wgCrestMatch.index),
      detail: 'WargearGuideModal.tsx must NOT import or render WingedSkullCrest (INV-24)',
    });
  }

  // C4. OnBoardDuelDock.tsx
  if (!/\bkt-term-link\b/.test(duelClean)) {
    violations.push({
      file: 'src/game/scenes/OnBoardDuelDock.tsx',
      line: 1,
      detail: 'OnBoardDuelDock.tsx must render clickable .kt-term-link weapon rule links (INV-24)',
    });
  }
  if (!/<KtRuleFocusCard\b/.test(duelClean)) {
    violations.push({
      file: 'src/game/scenes/OnBoardDuelDock.tsx',
      line: 1,
      detail: 'OnBoardDuelDock.tsx must mount <KtRuleFocusCard /> for in-duel weapon rule lookups (INV-24)',
    });
  }

  return violations;
}

function hasJsxOpeningProp(source, tagName, propName) {
  const tagRe = new RegExp(`<${tagName}\\b`, 'g');
  let m;
  while ((m = tagRe.exec(source)) !== null) {
    let i = m.index + m[0].length;
    let braceDepth = 0;
    let inQuote = null;
    while (i < source.length) {
      const ch = source[i];
      if (inQuote) {
        if (ch === '\\') {
          i += 2;
          continue;
        }
        if (ch === inQuote) inQuote = null;
        i += 1;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === '`') {
        inQuote = ch;
        i += 1;
        continue;
      }
      if (ch === '{') braceDepth += 1;
      else if (ch === '}' && braceDepth > 0) braceDepth -= 1;
      else if (ch === '>' && braceDepth === 0) {
        const tagSlice = source.slice(m.index, i + 1);
        if (new RegExp(`\\b${propName}\\s*=`).test(tagSlice)) return true;
        break;
      }
      i += 1;
    }
  }
  return false;
}

/** INV-25: v4 Dark Tactical Terminal Lobby, Default 1:1 Token Renderer + Threat Telemetry + Smart Decision-Only Dice & 3-Form-Factor Tactical Split-Screen */
export function checkInv25TacticalTerminalAndThreeFormFactorSplit(
  setupScreenSrc,
  tokenRendererSrc,
  canvasSrc,
  duelDockSrc,
  splitPaneSrc,
  appSrc,
  indexCssSrc
) {
  const violations = [];
  const setupClean = stripJsCommentsPreservingLines(setupScreenSrc ?? '');
  const tokenClean = stripJsCommentsPreservingLines(tokenRendererSrc ?? '');
  const canvasClean = stripJsCommentsPreservingLines(canvasSrc ?? '');
  const duelClean = stripJsCommentsPreservingLines(duelDockSrc ?? '');
  const splitClean = stripJsCommentsPreservingLines(splitPaneSrc ?? '');
  const appClean = stripJsCommentsPreservingLines(appSrc ?? '');
  const cssClean = stripCssCommentsPreservingLines(indexCssSrc ?? '');

  // Sub-check A: Dark Tactical Terminal 4-Tab Zero-Chest Lobby (SetupScreen.tsx)
  const chestCopyMatch = /每日三胜战备箱/.exec(setupClean);
  if (chestCopyMatch) {
    violations.push({
      file: 'src/components/SetupScreen.tsx',
      line: getLineNumberFromIndex(setupClean, chestCopyMatch.index),
      detail:
        'SetupScreen.tsx must NOT contain legacy "每日三胜战备箱" chest banner in Dark Tactical Terminal lobby (INV-25)',
    });
  }
  const chestBtnMatch = /toggle-daily-chest-btn/.exec(setupClean);
  if (chestBtnMatch) {
    violations.push({
      file: 'src/components/SetupScreen.tsx',
      line: getLineNumberFromIndex(setupClean, chestBtnMatch.index),
      detail:
        'SetupScreen.tsx must NOT contain legacy "toggle-daily-chest-btn" button (INV-25)',
    });
  }
  if (!/开始对战/.test(setupClean)) {
    violations.push({
      file: 'src/components/SetupScreen.tsx',
      line: 1,
      detail: 'SetupScreen.tsx must render primary CTA "开始对战" (INV-25)',
    });
  }
  if (!/好友\s*\/\s*自定义对局/.test(setupClean)) {
    violations.push({
      file: 'src/components/SetupScreen.tsx',
      line: 1,
      detail: 'SetupScreen.tsx must render secondary CTA "好友 / 自定义对局" (INV-25)',
    });
  }

  // Sub-check B: Default 1:1 Token Renderer + Real-Time Threat Telemetry + Smart Decision-Only Dice
  if (!/export\s+(?:function|const)\s+drawLegendKillzoneTerrain\b/.test(tokenClean)) {
    violations.push({
      file: 'src/renderer/tacticalTokenRenderer.ts',
      line: 1,
      detail:
        'src/renderer/tacticalTokenRenderer.ts must export drawLegendKillzoneTerrain() (INV-25)',
    });
  }
  if (!/export\s+(?:function|const)\s+drawTacticalTokenOperative\b/.test(tokenClean)) {
    violations.push({
      file: 'src/renderer/tacticalTokenRenderer.ts',
      line: 1,
      detail:
        'src/renderer/tacticalTokenRenderer.ts must export drawTacticalTokenOperative() (INV-25)',
    });
  }

  const readStyleMatch = /export\s+(?:function|const)\s+readSavedPieceRenderStyle\b/.exec(
    tokenClean
  );
  if (!readStyleMatch) {
    violations.push({
      file: 'src/renderer/tacticalTokenRenderer.ts',
      line: 1,
      detail:
        'src/renderer/tacticalTokenRenderer.ts must export readSavedPieceRenderStyle() defaulting to "token" (INV-25)',
    });
  } else {
    const readStyleBody = extractFunctionBody(tokenClean, readStyleMatch.index) ?? '';
    const withoutChibiOptIn = readStyleBody
      .replace(
        /if\s*\([^)]*['"]chibi['"][^)]*\)\s*(?:\{[^}]*return\s+['"]chibi['"][^}]*\}|return\s+['"]chibi['"]\s*;?)/g,
        ''
      )
      .replace(
        /[a-zA-Z0-9_$.]+\s*===\s*['"]chibi['"]\s*\?\s*['"]chibi['"]\s*:\s*['"]token['"]/g,
        "'token'"
      );
    const defaultsToToken =
      /return\s+['"]token['"]/.test(withoutChibiOptIn) &&
      !/return\s+['"]chibi['"]/.test(withoutChibiOptIn) &&
      !/:\s*['"]chibi['"]/.test(withoutChibiOptIn);
    if (!defaultsToToken) {
      violations.push({
        file: 'src/renderer/tacticalTokenRenderer.ts',
        line: getLineNumberFromIndex(tokenClean, readStyleMatch.index),
        detail:
          'readSavedPieceRenderStyle() must default to "token" (1:1 tactical token renderer) unless explicitly saved as "chibi" (INV-25)',
      });
    }
  }

  if (!/\bcomputeSpotThreatTelemetry\b/.test(canvasClean)) {
    violations.push({
      file: 'src/components/BattlefieldCanvas.tsx',
      line: 1,
      detail:
        'src/components/BattlefieldCanvas.tsx must reference computeSpotThreatTelemetry for real-time sightline/threat telemetry (INV-25)',
    });
  }
  if (!/\bdrawTacticalTokenOperative\b/.test(canvasClean)) {
    violations.push({
      file: 'src/components/BattlefieldCanvas.tsx',
      line: 1,
      detail:
        'src/components/BattlefieldCanvas.tsx must reference drawTacticalTokenOperative for default 1:1 token piece rendering (INV-25)',
    });
  }

  if (!/\bevaluateShootingDecisionStep\b/.test(duelClean)) {
    violations.push({
      file: 'src/game/scenes/OnBoardDuelDock.tsx',
      line: 1,
      detail:
        'src/game/scenes/OnBoardDuelDock.tsx must reference evaluateShootingDecisionStep for smart decision-only shooting dice (INV-25)',
    });
  }
  if (!/\bevaluateMeleeDecisionStep\b/.test(duelClean)) {
    violations.push({
      file: 'src/game/scenes/OnBoardDuelDock.tsx',
      line: 1,
      detail:
        'src/game/scenes/OnBoardDuelDock.tsx must reference evaluateMeleeDecisionStep for smart decision-only melee dice (INV-25)',
    });
  }
  if (!/\bis-embedded\b/.test(duelClean)) {
    violations.push({
      file: 'src/game/scenes/OnBoardDuelDock.tsx',
      line: 1,
      detail:
        'src/game/scenes/OnBoardDuelDock.tsx must support is-embedded class for split-screen right-pane duel docking (INV-25)',
    });
  }

  // Sub-check C: 3-Form-Factor Tactical Split-Screen (WeChat Phone / Foldable 2-Pane / Desktop 3-Pane)
  if (!/export\s+(?:function|const)\s+TacticalSplitLeftPane\b/.test(splitClean)) {
    violations.push({
      file: 'src/components/TacticalSplitPane.tsx',
      line: 1,
      detail:
        'src/components/TacticalSplitPane.tsx must export TacticalSplitLeftPane (INV-25)',
    });
  }
  if (!/export\s+(?:function|const)\s+TacticalSplitRightPane\b/.test(splitClean)) {
    violations.push({
      file: 'src/components/TacticalSplitPane.tsx',
      line: 1,
      detail:
        'src/components/TacticalSplitPane.tsx must export TacticalSplitRightPane (INV-25)',
    });
  }
  if (!/<KtOperativeCard\b/.test(splitClean)) {
    violations.push({
      file: 'src/components/TacticalSplitPane.tsx',
      line: 1,
      detail:
        'src/components/TacticalSplitPane.tsx must mount <KtOperativeCard /> in the tactical command pane (INV-25)',
    });
  }

  if (!/<TacticalSplitLeftPane\b/.test(appClean)) {
    violations.push({
      file: 'src/App.tsx',
      line: 1,
      detail:
        'src/App.tsx must mount <TacticalSplitLeftPane /> for Desktop 3-pane workbench (INV-25)',
    });
  }
  if (!/<TacticalSplitRightPane\b/.test(appClean)) {
    violations.push({
      file: 'src/App.tsx',
      line: 1,
      detail:
        'src/App.tsx must mount <TacticalSplitRightPane /> for Foldable 2-pane & Desktop 3-pane split-screen (INV-25)',
    });
  }
  if (!hasJsxOpeningProp(appClean, 'OnBoardShootingDock', 'embedded')) {
    violations.push({
      file: 'src/App.tsx',
      line: 1,
      detail:
        'src/App.tsx must pass embedded= prop to <OnBoardShootingDock /> for split-screen embedding (INV-25)',
    });
  }
  if (!hasJsxOpeningProp(appClean, 'OnBoardMeleeDock', 'embedded')) {
    violations.push({
      file: 'src/App.tsx',
      line: 1,
      detail:
        'src/App.tsx must pass embedded= prop to <OnBoardMeleeDock /> for split-screen embedding (INV-25)',
    });
  }

  const foldableMediaMatch =
    /@media\s*\(\s*min-width\s*:\s*640px\s*\)\s*and\s*\(\s*max-width\s*:\s*1079px\s*\)\s*\{/i.exec(
      cssClean
    );
  const foldableMediaBlock = foldableMediaMatch
    ? extractBraceBlock(cssClean, foldableMediaMatch.index)
    : null;
  if (!foldableMediaBlock || foldableMediaBlock.slice(1, -1).trim().length === 0) {
    violations.push({
      file: 'src/index.css',
      line: 1,
      detail:
        'src/index.css must define @media (min-width: 640px) and (max-width: 1079px) Foldable 2-pane split-screen layout rules (INV-25)',
    });
  }

  const desktopMediaMatch = /@media\s*\(\s*min-width\s*:\s*1080px\s*\)\s*\{/i.exec(cssClean);
  const desktopMediaBlock = desktopMediaMatch
    ? extractBraceBlock(cssClean, desktopMediaMatch.index)
    : null;
  if (!desktopMediaBlock || desktopMediaBlock.slice(1, -1).trim().length === 0) {
    violations.push({
      file: 'src/index.css',
      line: 1,
      detail:
        'src/index.css must define @media (min-width: 1080px) Desktop 3-pane workbench layout rules (INV-25)',
    });
  }

  return violations;
}

/** INV-26: v4.2 Tactical Audio & Adaptive Soundscape (28 stereo MP3 manifest, zero-404 standalone guard, sfx engine & App cues) */
export function checkInv26TacticalAudioAndSoundscape(
  audioManifestJson,
  audioFilesByteSizes,
  platformAudioSrc,
  sfxSrc,
  appSrc
) {
  const violations = [];
  const MAX_TOTAL_AUDIO_BYTES = 3_000_000;
  const MIN_ASSET_BYTES = 1024;
  const EXPECTED_ASSET_COUNT = 28;

  // Sub-check 1: public/audio/manifest.json & 28 stereo MP3 files on disk
  if (typeof audioManifestJson !== 'string' || audioManifestJson.trim().length === 0) {
    violations.push({
      file: 'public/audio/manifest.json',
      line: 1,
      detail: 'Missing public/audio/manifest.json for v4.2 tactical audio pack (INV-26)',
    });
  } else {
    let parsed = null;
    try {
      parsed = JSON.parse(audioManifestJson);
    } catch (err) {
      violations.push({
        file: 'public/audio/manifest.json',
        line: 1,
        detail: `Invalid JSON in public/audio/manifest.json: ${err instanceof Error ? err.message : String(err)} (INV-26)`,
      });
    }

    if (parsed !== null) {
      if (parsed?.allQaPassed !== true) {
        violations.push({
          file: 'public/audio/manifest.json',
          line: 1,
          detail: 'public/audio/manifest.json must report allQaPassed === true (INV-26)',
        });
      }

      const assets = Array.isArray(parsed?.assets) ? parsed.assets : null;
      if (!assets || assets.length !== EXPECTED_ASSET_COUNT) {
        violations.push({
          file: 'public/audio/manifest.json',
          line: 1,
          detail: `public/audio/manifest.json must list exactly ${EXPECTED_ASSET_COUNT} assets (found ${assets ? assets.length : 'non-array'}) (INV-26)`,
        });
      }

      if (assets) {
        const sizeMap =
          audioFilesByteSizes && typeof audioFilesByteSizes === 'object'
            ? audioFilesByteSizes
            : {};
        const seenFiles = new Set();
        let totalBytes = 0;

        for (const asset of assets) {
          const file = typeof asset?.file === 'string' ? asset.file.trim() : '';
          if (!file || !file.endsWith('.mp3') || file.includes('/') || file.includes('..')) {
            violations.push({
              file: 'public/audio/manifest.json',
              line: 1,
              detail: `Invalid stereo MP3 filename "${String(asset?.file ?? '')}" in public/audio/manifest.json (INV-26)`,
            });
            continue;
          }
          if (seenFiles.has(file)) {
            violations.push({
              file: 'public/audio/manifest.json',
              line: 1,
              detail: `Duplicate audio asset filename "${file}" in public/audio/manifest.json (INV-26)`,
            });
            continue;
          }
          seenFiles.add(file);

          if (asset?.channels !== 2) {
            violations.push({
              file: 'public/audio/manifest.json',
              line: 1,
              detail: `Audio asset "${file}" must be stereo (channels === 2, got ${String(asset?.channels)}) (INV-26)`,
            });
          }

          if (
            !Object.prototype.hasOwnProperty.call(sizeMap, file) ||
            typeof sizeMap[file] !== 'number' ||
            !Number.isFinite(sizeMap[file])
          ) {
            violations.push({
              file: `public/audio/${file}`,
              line: 1,
              detail: `Missing stereo MP3 asset file public/audio/${file} listed in manifest.json (INV-26)`,
            });
          } else if (sizeMap[file] < MIN_ASSET_BYTES) {
            violations.push({
              file: `public/audio/${file}`,
              line: 1,
              detail: `Audio asset public/audio/${file} size ${sizeMap[file]} bytes is below minimum ${MIN_ASSET_BYTES} bytes (INV-26)`,
            });
          } else {
            totalBytes += sizeMap[file];
          }
        }

        if (totalBytes >= MAX_TOTAL_AUDIO_BYTES) {
          violations.push({
            file: 'public/audio/manifest.json',
            line: 1,
            detail: `Total public/audio/*.mp3 payload ${totalBytes} bytes exceeds < ${MAX_TOTAL_AUDIO_BYTES} byte budget (INV-26)`,
          });
        }
      }
    }
  }

  // Sub-check 2: src/platform/audio.ts defines/exports canLoadExternalAudio & loadAudioBuffer + checks __KT_STANDALONE_SINGLEFILE__
  const platClean = stripJsCommentsPreservingLines(platformAudioSrc ?? '');
  const platExportIdx = platClean.indexOf('export const platformAudio');
  const platExportBlock =
    platExportIdx !== -1 ? (extractAfterEqualsBraceBlock(platClean, platExportIdx) ?? '') : '';

  const hasCanLoadExternalAudio =
    /(?:async\s+)?(?:function|const)\s+canLoadExternalAudio\b/.test(platClean) &&
    (/export\s+(?:async\s+)?(?:function|const)\s+canLoadExternalAudio\b/.test(platClean) ||
      /\bcanLoadExternalAudio\b/.test(platExportBlock));
  if (!hasCanLoadExternalAudio) {
    violations.push({
      file: 'src/platform/audio.ts',
      line: 1,
      detail: 'src/platform/audio.ts must define and export canLoadExternalAudio (INV-26)',
    });
  }

  const hasLoadAudioBuffer =
    /(?:async\s+)?(?:function|const)\s+loadAudioBuffer\b/.test(platClean) &&
    (/export\s+(?:async\s+)?(?:function|const)\s+loadAudioBuffer\b/.test(platClean) ||
      /\bloadAudioBuffer\b/.test(platExportBlock));
  if (!hasLoadAudioBuffer) {
    violations.push({
      file: 'src/platform/audio.ts',
      line: 1,
      detail: 'src/platform/audio.ts must define and export loadAudioBuffer (INV-26)',
    });
  }

  const hasStandaloneAudioGuard =
    /\.__KT_STANDALONE_SINGLEFILE__\b|typeof\s+__KT_STANDALONE_SINGLEFILE__\b/.test(platClean);
  if (!hasStandaloneAudioGuard) {
    violations.push({
      file: 'src/platform/audio.ts',
      line: 1,
      detail:
        'src/platform/audio.ts must check __KT_STANDALONE_SINGLEFILE__ to guarantee zero-404 offline standalone HTML behavior (INV-26)',
    });
  }

  // Sub-check 3: src/engine/sfx.ts defines required soundscape/cue APIs and kt_audio_prefs_v41 key
  const sfxClean = stripJsCommentsPreservingLines(sfxSrc ?? '');
  const requiredSfxSymbols = [
    { name: 'setSoundscapeState', re: /(?:public\s+|async\s+)?(?:function\s+)?setSoundscapeState\s*\(/ },
    { name: 'setMapAudioTheme', re: /(?:public\s+|async\s+)?(?:function\s+)?setMapAudioTheme\s*\(/ },
    { name: 'bgmMuted', re: /(?:public\s+)?get\s+bgmMuted\s*\(|\bbgmMuted\s*(?::|=)/ },
    { name: 'setBgmMuted', re: /(?:public\s+|async\s+)?(?:function\s+)?setBgmMuted\s*\(/ },
    { name: 'playPhaseTransition', re: /(?:public\s+|async\s+)?(?:function\s+)?playPhaseTransition\s*\(/ },
    { name: 'playTurnReady', re: /(?:public\s+|async\s+)?(?:function\s+)?playTurnReady\s*\(/ },
    { name: 'playTargetLock', re: /(?:public\s+|async\s+)?(?:function\s+)?playTargetLock\s*\(/ },
    { name: 'playObjectiveCapture', re: /(?:public\s+|async\s+)?(?:function\s+)?playObjectiveCapture\s*\(/ },
    { name: 'playStanceChange', re: /(?:public\s+|async\s+)?(?:function\s+)?playStanceChange\s*\(/ },
    { name: 'playClockWarningTick', re: /(?:public\s+|async\s+)?(?:function\s+)?playClockWarningTick\s*\(/ },
  ];
  for (const sym of requiredSfxSymbols) {
    if (!sym.re.test(sfxClean)) {
      violations.push({
        file: 'src/engine/sfx.ts',
        line: 1,
        detail: `src/engine/sfx.ts must define ${sym.name} (INV-26)`,
      });
    }
  }
  if (!/['"`]kt_audio_prefs_v41['"`]/.test(sfxClean)) {
    violations.push({
      file: 'src/engine/sfx.ts',
      line: 1,
      detail: 'src/engine/sfx.ts must reference storage key "kt_audio_prefs_v41" (INV-26)',
    });
  }

  // Sub-check 4: src/App.tsx wires required soundscape & tactical cue calls
  const appClean = stripJsCommentsPreservingLines(appSrc ?? '');
  const requiredAppAudioCalls = [
    'setSoundscapeState',
    'setMapAudioTheme',
    'playTurnReady',
    'playPhaseTransition',
    'playObjectiveCapture',
    'playStanceChange',
  ];
  for (const fnName of requiredAppAudioCalls) {
    if (!new RegExp(`\\b${fnName}\\s*\\(`).test(appClean)) {
      violations.push({
        file: 'src/App.tsx',
        line: 1,
        detail: `src/App.tsx must wire ${fnName}() into the live battle/lobby lifecycle (INV-26)`,
      });
    }
  }

  return violations;
}

// ==================== MASTER RUNNER (ALL 42 RULES) ====================

export function runAllInvariantChecks(repoRoot = DEFAULT_REPO_ROOT, options = {}) {
  const { skipWechatJsSyntaxCheck = false } = options;
  const readCache = new Map();
  const srcDir = path.join(repoRoot, 'src');
  const allSrcTs = walkFiles(
    srcDir,
    (f) => (f.endsWith('.ts') || f.endsWith('.tsx')) && !f.includes(`${path.sep}__tests__${path.sep}`)
  );
  const nonPlatformTs = allSrcTs.filter(
    (f) => !f.includes(`${path.sep}platform${path.sep}`)
  );
  const componentTs = allSrcTs.filter((f) =>
    f.includes(`${path.sep}components${path.sep}`)
  );
  const componentTsx = componentTs.filter((f) => f.endsWith('.tsx'));
  const componentAndAppTs = [
    ...componentTs,
    ...allSrcTs.filter((f) => path.basename(f) === 'App.tsx'),
  ];
  const allCss = walkFiles(srcDir, (f) => f.endsWith('.css'));

  const allSrcMap = loadFilesMap(repoRoot, allSrcTs, readCache);
  const nonPlatformMap = loadFilesMap(repoRoot, nonPlatformTs, readCache);
  const componentsTsxMap = loadFilesMap(repoRoot, componentTsx, readCache);
  const componentsAndAppMap = loadFilesMap(repoRoot, componentAndAppTs, readCache);
  const cssMap = loadFilesMap(repoRoot, allCss, readCache);

  const equipmentSrc = readRelFile(repoRoot, 'src/data/equipment.ts', readCache) ?? '';
  const boardViewportSrc = readRelFile(repoRoot, 'src/components/boardViewport.ts', readCache) ?? '';
  const canvasSrc = readRelFile(repoRoot, 'src/components/BattlefieldCanvas.tsx', readCache) ?? '';
  const typesSrc = readRelFile(repoRoot, 'src/types/game.ts', readCache) ?? '';
  const spritesSrc = readRelFile(repoRoot, 'src/assets/hdPixelSprites.ts', readCache) ?? '';
  const indexCssSrc = readRelFile(repoRoot, 'src/index.css', readCache) ?? '';
  const combatModalsSrc = readRelFile(repoRoot, 'src/components/CombatModals.tsx', readCache) ?? '';
  const loadoutsSrc = readRelFile(repoRoot, 'src/data/loadouts.ts', readCache) ?? '';
  const cosmeticsSrc = readRelFile(repoRoot, 'src/data/cosmetics.ts', readCache) ?? '';
  const progressionSrc = readRelFile(repoRoot, 'src/data/commanderProgression.ts', readCache) ?? '';
  const matchmakingSrc = readRelFile(repoRoot, 'src/data/matchmaking.ts', readCache) ?? '';
  const particleVfxSrc = readRelFile(repoRoot, 'src/renderer/particleVfx.ts', readCache) ?? '';
  const tokenRendererSrc =
    readRelFile(repoRoot, 'src/renderer/tacticalTokenRenderer.ts', readCache) ?? '';
  const canvasFactorySrc = readRelFile(repoRoot, 'src/renderer/canvasFactory.ts', readCache) ?? '';
  const authSrc = readRelFile(repoRoot, 'src/platform/auth.ts', readCache) ?? '';
  const envSrc = readRelFile(repoRoot, 'src/platform/env.ts', readCache) ?? '';
  const apiClientSrc = readRelFile(repoRoot, 'src/platform/apiClient.ts', readCache) ?? '';
  const viewportSrc = readRelFile(repoRoot, 'src/platform/viewport.ts', readCache) ?? '';
  const platformAudioSrc = readRelFile(repoRoot, 'src/platform/audio.ts', readCache) ?? '';
  const sfxSrc = readRelFile(repoRoot, 'src/engine/sfx.ts', readCache) ?? '';
  const audioManifestJson = readRelFile(repoRoot, 'public/audio/manifest.json', readCache);
  const audioDir = path.join(repoRoot, 'public', 'audio');
  const audioFilesByteSizes = {};
  if (fs.existsSync(audioDir)) {
    for (const entry of fs.readdirSync(audioDir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith('.mp3')) {
        audioFilesByteSizes[entry.name] = fs.statSync(path.join(audioDir, entry.name)).size;
      }
    }
  }
  const tutorialOverlaySrc =
    readRelFile(repoRoot, 'src/components/GuidedTutorialOverlay.tsx', readCache) ?? '';
  const appSrc = readRelFile(repoRoot, 'src/App.tsx', readCache) ?? '';
  const setupScreenSrc = readRelFile(repoRoot, 'src/components/SetupScreen.tsx', readCache) ?? '';
  const splitPaneSrc =
    readRelFile(repoRoot, 'src/components/TacticalSplitPane.tsx', readCache) ?? '';
  const campDioramaSrc =
    readRelFile(repoRoot, 'src/game/scenes/CampDioramaCanvas.tsx', readCache) ?? '';
  const duelDockSrc =
    readRelFile(repoRoot, 'src/game/scenes/OnBoardDuelDock.tsx', readCache) ?? '';
  const ktGlossarySrc = readRelFile(repoRoot, 'src/data/ktGlossary.ts', readCache) ?? '';
  const ktDatacardSrc =
    readRelFile(repoRoot, 'src/components/KtDatacardSystem.tsx', readCache) ?? '';
  const operativeDetailSrc =
    readRelFile(repoRoot, 'src/components/OperativeDetailModal.tsx', readCache) ?? '';
  const tacticalLibrarySrc =
    readRelFile(repoRoot, 'src/components/TacticalLibraryModal.tsx', readCache) ?? '';
  const wargearGuideSrc =
    readRelFile(repoRoot, 'src/components/WargearGuideModal.tsx', readCache) ?? '';
  const gameLogicSrc = readRelFile(repoRoot, 'src/engine/gameLogic.ts', readCache) ?? '';
  const geometrySrc = readRelFile(repoRoot, 'src/engine/geometry.ts', readCache) ?? '';
  const combatSrc = readRelFile(repoRoot, 'src/engine/combat.ts', readCache) ?? '';
  const indexHtmlSrc = readRelFile(repoRoot, 'index.html', readCache) ?? '';
  const bundleSingleSrc = readRelFile(repoRoot, 'scripts/bundle-single.mjs', readCache) ?? '';

  const gameEngineFilesMap = loadFilesMap(
    repoRoot,
    [
      'src/game/camera2d.ts',
      'src/game/director.ts',
      'src/game/spatialInput.ts',
      'src/game/tacticalSnap.ts',
      'src/game/threatTelemetry.ts',
      'src/game/smartCombatDice.ts',
    ]
      .map((r) => path.join(repoRoot, r))
      .filter((p) => fs.existsSync(p)),
    readCache
  );

  const coreEngineFilesMap = loadFilesMap(
    repoRoot,
    [
      'src/engine/combat.ts',
      'src/engine/geometry.ts',
      'src/engine/gameLogic.ts',
      'src/engine/headlessSim.ts',
      'src/engine/chessClock.ts',
    ]
      .map((r) => path.join(repoRoot, r))
      .filter((p) => fs.existsSync(p)),
    readCache
  );

  const rendererAndCanvasMap = loadFilesMap(
    repoRoot,
    [
      ...walkFiles(
        path.join(srcDir, 'renderer'),
        (f) => (f.endsWith('.ts') || f.endsWith('.tsx')) && path.basename(f) !== 'canvasFactory.ts'
      ),
      path.join(srcDir, 'components', 'BattlefieldCanvas.tsx'),
    ].filter((p) => fs.existsSync(p)),
    readCache
  );

  const pureEngineAndDataFiles = [
    ...[
      'src/engine/combat.ts',
      'src/engine/geometry.ts',
      'src/engine/gameLogic.ts',
      'src/engine/headlessSim.ts',
      'src/engine/chessClock.ts',
      'src/engine/llmAi.ts',
      'src/engine/sfx.ts',
    ].map((r) => path.join(repoRoot, r)),
    ...walkFiles(path.join(srcDir, 'data'), (f) => f.endsWith('.ts')),
  ].filter((p) => fs.existsSync(p));
  const pureEngineAndDataMap = loadFilesMap(repoRoot, pureEngineAndDataFiles, readCache);

  const clientPlatformAndDataMap = loadFilesMap(
    repoRoot,
    [
      ...walkFiles(path.join(srcDir, 'platform'), (f) => f.endsWith('.ts') || f.endsWith('.tsx')),
      ...walkFiles(path.join(srcDir, 'data'), (f) => f.endsWith('.ts') || f.endsWith('.tsx')),
    ],
    readCache
  );

  const nonAuthSrcMap = loadFilesMap(
    repoRoot,
    allSrcTs.filter((f) => !f.endsWith(`${path.sep}platform${path.sep}auth.ts`)),
    readCache
  );

  const wx07Res = checkWx07WechatShells(repoRoot, {
    skipJsSyntaxCheck: skipWechatJsSyntaxCheck,
  });
  const wx07Violations = Array.isArray(wx07Res) ? wx07Res : wx07Res.violations;
  const wx07Meta = Array.isArray(wx07Res)
    ? ''
    : ` (${(wx07Res.totalBytes / 1024).toFixed(1)} KB, ${wx07Res.jsFileCount} JS files)`;

  const results = [
    {
      id: 'INV-01',
      name: 'Unified stance terminology (▲ 交战)',
      violations: checkInv01StanceTerminology(allSrcMap),
    },
    {
      id: 'INV-02',
      name: 'Explicit zone token handling (no ghost haywire_mine)',
      violations: checkInv02ZoneTokenFallback(equipmentSrc, canvasSrc),
    },
    {
      id: 'INV-03',
      name: '100% SpriteArchetype HD sprite coverage',
      violations: checkInv03SpriteCoverage(typesSrc, spritesSrc),
    },
    {
      id: 'INV-04',
      name: 'No stale v1 map/faction/roster count strings',
      violations: checkInv04NoStaleCounts(componentsAndAppMap),
    },
    {
      id: 'INV-05',
      name: 'Battlefield grid minmax(0,1fr) & floating drawers',
      violations: checkInv05BattlefieldGridLayout(indexCssSrc),
    },
    {
      id: 'INV-06',
      name: 'MeleeModal excludes ranged suppression ploy',
      violations: checkInv06MeleeModalPloyFilter(combatModalsSrc),
    },
    {
      id: 'INV-07',
      name: 'Dash mode hides ▲ 2F climb floor selector',
      violations: checkInv07DashHidesClimbSelector(canvasSrc),
    },
    {
      id: 'INV-08',
      name: 'Ork Nobz Mob wargear excludes Grots',
      violations: checkInv08NobzGrotFilter(loadoutsSrc),
    },
    {
      id: 'INV-09',
      name: 'All 9 rosters catalogued (3 free starters)',
      violations: checkInv09RosterCatalog(cosmeticsSrc),
    },
    {
      id: 'INV-10',
      name: 'Zero-P2W: core engine isolated from cosmetics',
      violations: checkInv10ZeroP2wEngineIsolation(coreEngineFilesMap),
    },
    {
      id: 'INV-11',
      name: 'Glass pedestals centerAlpha <= 0.22 & exact base ellipse',
      violations: checkInv11PedestalTransparency(cosmeticsSrc, canvasSrc, particleVfxSrc),
    },
    {
      id: 'INV-12',
      name: 'BattlefieldCanvas staticCacheKey includes mapThemeId',
      violations: checkInv12MapThemeCacheKey(canvasSrc),
    },
    {
      id: 'INV-13',
      name: 'Cross-file price & default unlock parity (cosmetics <-> progression)',
      violations: checkInv13CatalogParity(cosmeticsSrc, progressionSrc),
    },
    {
      id: 'INV-14',
      name: 'No leaked internal React/TS code identifiers in Chinese UI copy',
      violations: checkInv14NoLeakedCodeIdsInUi(componentsTsxMap),
    },
    {
      id: 'INV-15',
      name: 'Tutorial overlay anti-occlusion guard (order-declare-bar & bottom deck)',
      violations: checkInv15TutorialAntiOcclusion(tutorialOverlaySrc),
    },
    {
      id: 'INV-16',
      name: 'Slain-operative cleanup, reserve-safe firefight entry & non-stalling AI handover',
      violations: checkInv16DeadOperativeAndHandoverSafety(gameLogicSrc),
    },
    {
      id: 'INV-17',
      name: 'Combat modal tutorial external docking (.kt-parchment-modal) & Bootcamp winner CTA',
      violations: checkInv17CombatTutorialDockAndBootcampVictory(tutorialOverlaySrc, appSrc),
    },
    {
      id: 'INV-18',
      name: 'KT3E multi-rule combination guards (Heavy, Obscured, Brutal, Blast+Torrent, Guard Stun, Hatchway 1", Counteract)',
      violations: checkInv18Kt3eCombinationGuards(gameLogicSrc, geometrySrc, combatSrc),
    },
    {
      id: 'INV-19',
      name: 'Progression/economy O(1) Lv.30 prestige overflow, NaN-safe settlement/anti-farm/ELO & strict KT2 checksum',
      violations: checkInv19ProgressionEconomySafety(progressionSrc, matchmakingSrc),
    },
    {
      id: 'INV-20',
      name: 'Single floating AI toast (no duplicate chatBubble in llmNote) & floating transient message overlays',
      violations: checkInv20SingleFloatingAiAndCompactCanvasBars(appSrc, indexCssSrc),
    },
    {
      id: 'INV-21',
      name: 'Pure TypeScript Game Engine layers (camera2d, director, spatialInput, tacticalSnap, threatTelemetry, smartCombatDice — zero DOM/React/Storage/Platform/Cosmetics)',
      violations: checkInv21PureGameEngineLayers(gameEngineFilesMap),
    },
    {
      id: 'INV-22',
      name: 'Standalone Game Client architecture (locked viewport, OnBoardDuelDock + duel-dock-active bleed guard, SceneTransitionCurtain, CampDioramaCanvas palette parity, inline zero-403 favicon)',
      violations: checkInv22StandaloneGameClientArchitecture(
        indexCssSrc,
        appSrc,
        setupScreenSrc,
        campDioramaSrc,
        indexHtmlSrc
      ),
    },
    {
      id: 'INV-23',
      name: 'Mobile viewport cover zoom, tactical snap wiring, mobile anti-clutter, fixed .interact-tray & OnBoardDuelDock anti-squeeze',
      violations: checkInv23MobileViewportAndAntiClipping(
        boardViewportSrc,
        canvasSrc,
        indexCssSrc,
        appSrc,
        duelDockSrc
      ),
    },
    {
      id: 'INV-24',
      name: 'Compact killteam.cn datacards, 100% WeaponRuleKey zero-emoji glossary & cross-modal adoption',
      violations: checkInv24CompactDatacardAndZeroIconKeywords(
        typesSrc,
        ktGlossarySrc,
        ktDatacardSrc,
        operativeDetailSrc,
        tacticalLibrarySrc,
        wargearGuideSrc,
        duelDockSrc
      ),
    },
    {
      id: 'INV-25',
      name: 'v4 Dark Tactical Terminal zero-chest lobby, 1:1 token renderer + threat telemetry + smart dice & 3-form-factor split-screen',
      violations: checkInv25TacticalTerminalAndThreeFormFactorSplit(
        setupScreenSrc,
        tokenRendererSrc,
        canvasSrc,
        duelDockSrc,
        splitPaneSrc,
        appSrc,
        indexCssSrc
      ),
    },
    {
      id: 'INV-26',
      name: 'v4.2 Tactical Audio & Adaptive Soundscape (28 stereo MP3 manifest, zero-404 standalone guard, sfx engine & App cues)',
      violations: checkInv26TacticalAudioAndSoundscape(
        audioManifestJson,
        audioFilesByteSizes,
        platformAudioSrc,
        sfxSrc,
        appSrc
      ),
    },
    {
      id: 'WX-01',
      name: 'No raw localStorage/sessionStorage outside src/platform/**',
      violations: checkWx01NoRawStorage(nonPlatformMap),
    },
    {
      id: 'WX-02',
      name: 'No raw AudioContext/webkitAudioContext outside src/platform/**',
      violations: checkWx02NoRawAudioContext(nonPlatformMap),
    },
    {
      id: 'WX-03',
      name: 'No raw fetch("/api/...") outside src/platform/**',
      violations: checkWx03NoRawApiFetch(nonPlatformMap),
    },
    {
      id: 'WX-04',
      name: 'No unguarded ResizeObserver / setPointerCapture in components',
      violations: checkWx04NoUnguardedDomApis(componentsAndAppMap),
    },
    {
      id: 'WX-05',
      name: 'CSS dvh preceding vh fallback & --kt-capsule-pad-right',
      violations: checkWx05CssDvhAndSafeArea(cssMap),
    },
    {
      id: 'WX-06',
      name: 'Renderer & Canvas offscreen canvas via canvasFactory',
      violations: checkWx06CanvasFactory(rendererAndCanvasMap, canvasFactorySrc),
    },
    {
      id: 'WX-07',
      name: `WeChat shells < 1.9 MB, 5 JSON manifests & JS syntax${wx07Meta}`,
      violations: wx07Violations,
    },
    {
      id: 'WX-08',
      name: 'Pure engine & data layer zero DOM/WX/fetch coupling',
      violations: checkWx08PureEngineAndData(pureEngineAndDataMap),
    },
    {
      id: 'WX-09',
      name: 'Zero node:/process./Buffer leaks in src/platform/** & src/data/**',
      violations: checkWx09NoNodeLeakInClient(clientPlatformAndDataMap),
    },
    {
      id: 'WX-10',
      name: 'wxTicket isolated to src/platform/auth.ts with replaceState scrub',
      violations: checkWx10WxTicketIsolation(nonAuthSrcMap, authSrc),
    },
    {
      id: 'WX-11',
      name: 'No window.setTimeout/clearTimeout/setInterval/clearInterval in src/**',
      violations: checkWx11NoWindowTimers(allSrcMap),
    },
    {
      id: 'WX-12',
      name: 'Mobile breakpoint .topbar-row-1 preserves --kt-safe-top & --kt-capsule-pad-right',
      violations: checkWx12TopbarCapsulePadding(cssMap),
    },
    {
      id: 'WX-13',
      name: 'Static-host portability (relative index.html favicon & local-vault auth fallback)',
      violations: checkWx13StaticHostPortability(indexHtmlSrc, authSrc),
    },
    {
      id: 'WX-14',
      name: 'Mobile .battle-status-panels/.battle-action-panels max-height includes safe-area vars',
      violations: checkWx14MobilePanelSafeArea(cssMap),
    },
    {
      id: 'WX-15',
      name: 'Modal backdrops (.kt-modal-backdrop/.hub-modal-backdrop) & --kt-capsule-bar-h (>=36px) clear WeChat capsule',
      violations: checkWx15ModalCapsuleClearance(viewportSrc, cssMap),
    },
    {
      id: 'WX-16',
      name: 'Standalone single-file zero-404 polish (inline data:image/svg+xml favicon & __KT_STANDALONE_SINGLEFILE__ /api/* short-circuit)',
      violations: checkWx16StandaloneZeroNetworkPolish(bundleSingleSrc, envSrc, apiClientSrc),
    },
  ];

  const totalViolations = results.reduce((sum, r) => sum + r.violations.length, 0);
  const passedCount = results.filter((r) => r.violations.length === 0).length;

  return {
    ok: totalViolations === 0,
    totalRules: results.length,
    passedCount,
    failedCount: results.length - passedCount,
    totalViolations,
    results,
  };
}

export function runInvariantLinter({
  rootDir = DEFAULT_REPO_ROOT,
  skipWechatJsSyntaxCheck = false,
} = {}) {
  return runAllInvariantChecks(rootDir, { skipWechatJsSyntaxCheck });
}

// ==================== CLI ENTRYPOINT ====================

const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === __filename;

if (isMainModule) {
  const rootArgIdx = process.argv.indexOf('--root');
  const cliRoot =
    rootArgIdx !== -1 && process.argv[rootArgIdx + 1]
      ? path.resolve(process.argv[rootArgIdx + 1])
      : process.env.KT_REPO_ROOT
      ? path.resolve(process.env.KT_REPO_ROOT)
      : DEFAULT_REPO_ROOT;
  const report = runAllInvariantChecks(cliRoot);

  console.log('\n=== Kill Team: Chibi Ops — Shift-Left Invariant Linter (42 Rules) ===');
  for (const r of report.results) {
    const status = r.violations.length === 0 ? 'PASS' : 'FAIL';
    console.log(`  [${status}] ${r.id.padEnd(6)} | ${r.name}`);
    for (const v of r.violations) {
      console.log(`         -> ${v.file}:${v.line}: ${v.detail}`);
    }
  }
  console.log(
    `---------------------------------------------------------------------\n` +
      `Result: ${report.passedCount}/${report.totalRules} rules passed, ${report.totalViolations} violations.\n`
  );

  if (!report.ok) {
    process.exit(1);
  }
}
