#!/usr/bin/env node
/**
 * Kill Team: Chibi Ops — Shift-Left Engineering & Dual-Platform Invariant Linter.
 *
 * Pure Node.js (zero external npm deps). Enforces 29 hard gates:
 *   - INV-01..15: Gameplay rules, visual budget, UI polish, anti-regression & cross-file parity
 *   - WX-01..14 : Web + WeChat Mini-Program + WeChat Mini-Game + Static-Host portability & safety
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
  let out = '';
  let i = 0;
  const len = source.length;
  let state = 'code'; // 'code' | 'single' | 'double' | 'template' | 'line_comment' | 'block_comment'

  while (i < len) {
    const ch = source[i];
    const next = i + 1 < len ? source[i + 1] : '';

    if (state === 'code') {
      if (ch === '/' && next === '/') {
        state = 'line_comment';
        out += '  ';
        i += 2;
        continue;
      }
      if (ch === '/' && next === '*') {
        state = 'block_comment';
        out += '  ';
        i += 2;
        continue;
      }
      if (ch === "'") {
        state = 'single';
        out += ch;
        i += 1;
        continue;
      }
      if (ch === '"') {
        state = 'double';
        out += ch;
        i += 1;
        continue;
      }
      if (ch === '`') {
        state = 'template';
        out += ch;
        i += 1;
        continue;
      }
      out += ch;
      i += 1;
    } else if (state === 'line_comment') {
      if (ch === '\n') {
        state = 'code';
        out += '\n';
      } else {
        out += ' ';
      }
      i += 1;
    } else if (state === 'block_comment') {
      if (ch === '*' && next === '/') {
        state = 'code';
        out += '  ';
        i += 2;
      } else if (ch === '\n') {
        out += '\n';
        i += 1;
      } else {
        out += ' ';
        i += 1;
      }
    } else if (state === 'single' || state === 'double') {
      const quote = state === 'single' ? "'" : '"';
      if (ch === '\\' && i + 1 < len) {
        out += ch + next;
        i += 2;
        continue;
      }
      if (ch === quote) {
        state = 'code';
      }
      out += ch;
      i += 1;
    } else if (state === 'template') {
      if (ch === '\\' && i + 1 < len) {
        out += ch + next;
        i += 2;
        continue;
      }
      if (ch === '`') {
        state = 'code';
      }
      out += ch;
      i += 1;
    }
  }
  return out;
}

/**
 * Strips JS/TS comments AND replaces single/double/template string interiors with spaces
 * while preserving exact line numbers and template `${...}` expressions.
 */
export function stripJsCommentsAndStringsPreservingLines(source) {
  let out = '';
  let i = 0;
  const len = source.length;
  let state = 'code';
  let templateExprDepth = 0;

  while (i < len) {
    const ch = source[i];
    const next = i + 1 < len ? source[i + 1] : '';

    if (state === 'code') {
      if (ch === '/' && next === '/') {
        state = 'line_comment';
        out += '  ';
        i += 2;
        continue;
      }
      if (ch === '/' && next === '*') {
        state = 'block_comment';
        out += '  ';
        i += 2;
        continue;
      }
      if (ch === "'") {
        state = 'single';
        out += "'";
        i += 1;
        continue;
      }
      if (ch === '"') {
        state = 'double';
        out += '"';
        i += 1;
        continue;
      }
      if (ch === '`') {
        state = 'template';
        out += '`';
        i += 1;
        continue;
      }
      if (templateExprDepth > 0 && ch === '}') {
        templateExprDepth -= 1;
        state = 'template';
        out += '}';
        i += 1;
        continue;
      }
      out += ch;
      i += 1;
    } else if (state === 'line_comment') {
      if (ch === '\n') {
        state = 'code';
        out += '\n';
      } else {
        out += ' ';
      }
      i += 1;
    } else if (state === 'block_comment') {
      if (ch === '*' && next === '/') {
        state = 'code';
        out += '  ';
        i += 2;
      } else if (ch === '\n') {
        out += '\n';
        i += 1;
      } else {
        out += ' ';
        i += 1;
      }
    } else if (state === 'single' || state === 'double') {
      const quote = state === 'single' ? "'" : '"';
      if (ch === '\\' && i + 1 < len) {
        out += next === '\n' ? ' \n' : '  ';
        i += 2;
        continue;
      }
      if (ch === quote) {
        state = 'code';
        out += quote;
      } else if (ch === '\n') {
        state = 'code';
        out += '\n';
      } else {
        out += ' ';
      }
      i += 1;
    } else if (state === 'template') {
      if (ch === '\\' && i + 1 < len) {
        out += next === '\n' ? ' \n' : '  ';
        i += 2;
        continue;
      }
      if (ch === '$' && next === '{') {
        templateExprDepth += 1;
        state = 'code';
        out += '${';
        i += 2;
        continue;
      }
      if (ch === '`') {
        state = 'code';
        out += '`';
      } else if (ch === '\n') {
        out += '\n';
      } else {
        out += ' ';
      }
      i += 1;
    }
  }
  return out;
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

function findPatternViolations(filesMap, regex, { stripMode = 'comments', message }) {
  const violations = [];
  const flags = regex.flags.includes('g') ? regex.flags : `${regex.flags}g`;

  for (const [relPath, raw] of Object.entries(filesMap)) {
    const cleaned =
      stripMode === 'comments_and_strings'
        ? stripJsCommentsAndStringsPreservingLines(raw)
        : stripMode === 'css'
        ? stripCssCommentsPreservingLines(raw)
        : stripJsCommentsPreservingLines(raw);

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

function loadFilesMap(repoRoot, absPaths) {
  const map = {};
  for (const abs of absPaths) {
    const rel = path.relative(repoRoot, abs).split(path.sep).join('/');
    map[rel] = fs.readFileSync(abs, 'utf8');
  }
  return map;
}

function readRelFile(repoRoot, relPath) {
  const abs = path.join(repoRoot, relPath);
  if (!fs.existsSync(abs)) return null;
  return fs.readFileSync(abs, 'utf8');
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
  const keyMatch = /const\s+staticCacheKey\s*=\s*([^\n;]+)/.exec(clean);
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
export function checkWx07WechatShells(repoRoot) {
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

// ==================== MASTER RUNNER (ALL 29 RULES) ====================

export function runAllInvariantChecks(repoRoot = DEFAULT_REPO_ROOT) {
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

  const allSrcMap = loadFilesMap(repoRoot, allSrcTs);
  const nonPlatformMap = loadFilesMap(repoRoot, nonPlatformTs);
  const componentsMap = loadFilesMap(repoRoot, componentTs);
  const componentsTsxMap = loadFilesMap(repoRoot, componentTsx);
  const componentsAndAppMap = loadFilesMap(repoRoot, componentAndAppTs);
  const cssMap = loadFilesMap(repoRoot, allCss);

  const equipmentSrc = readRelFile(repoRoot, 'src/data/equipment.ts') ?? '';
  const canvasSrc = readRelFile(repoRoot, 'src/components/BattlefieldCanvas.tsx') ?? '';
  const typesSrc = readRelFile(repoRoot, 'src/types/game.ts') ?? '';
  const spritesSrc = readRelFile(repoRoot, 'src/assets/hdPixelSprites.ts') ?? '';
  const indexCssSrc = readRelFile(repoRoot, 'src/index.css') ?? '';
  const combatModalsSrc = readRelFile(repoRoot, 'src/components/CombatModals.tsx') ?? '';
  const loadoutsSrc = readRelFile(repoRoot, 'src/data/loadouts.ts') ?? '';
  const cosmeticsSrc = readRelFile(repoRoot, 'src/data/cosmetics.ts') ?? '';
  const progressionSrc = readRelFile(repoRoot, 'src/data/commanderProgression.ts') ?? '';
  const particleVfxSrc = readRelFile(repoRoot, 'src/renderer/particleVfx.ts') ?? '';
  const canvasFactorySrc = readRelFile(repoRoot, 'src/renderer/canvasFactory.ts') ?? '';
  const authSrc = readRelFile(repoRoot, 'src/platform/auth.ts') ?? '';
  const tutorialOverlaySrc =
    readRelFile(repoRoot, 'src/components/GuidedTutorialOverlay.tsx') ?? '';
  const indexHtmlSrc = readRelFile(repoRoot, 'index.html') ?? '';

  const coreEngineFilesMap = loadFilesMap(
    repoRoot,
    ['src/engine/combat.ts', 'src/engine/geometry.ts', 'src/engine/gameLogic.ts']
      .map((r) => path.join(repoRoot, r))
      .filter((p) => fs.existsSync(p))
  );

  const rendererAndCanvasMap = loadFilesMap(
    repoRoot,
    [
      ...walkFiles(
        path.join(srcDir, 'renderer'),
        (f) => (f.endsWith('.ts') || f.endsWith('.tsx')) && path.basename(f) !== 'canvasFactory.ts'
      ),
      path.join(srcDir, 'components', 'BattlefieldCanvas.tsx'),
    ].filter((p) => fs.existsSync(p))
  );

  const pureEngineAndDataFiles = [
    ...[
      'src/engine/combat.ts',
      'src/engine/geometry.ts',
      'src/engine/gameLogic.ts',
      'src/engine/llmAi.ts',
      'src/engine/sfx.ts',
    ].map((r) => path.join(repoRoot, r)),
    ...walkFiles(path.join(srcDir, 'data'), (f) => f.endsWith('.ts')),
  ].filter((p) => fs.existsSync(p));
  const pureEngineAndDataMap = loadFilesMap(repoRoot, pureEngineAndDataFiles);

  const clientPlatformAndDataMap = loadFilesMap(
    repoRoot,
    [
      ...walkFiles(path.join(srcDir, 'platform'), (f) => f.endsWith('.ts') || f.endsWith('.tsx')),
      ...walkFiles(path.join(srcDir, 'data'), (f) => f.endsWith('.ts') || f.endsWith('.tsx')),
    ]
  );

  const nonAuthSrcMap = loadFilesMap(
    repoRoot,
    allSrcTs.filter((f) => !f.endsWith(`${path.sep}platform${path.sep}auth.ts`))
  );

  const wx07Res = checkWx07WechatShells(repoRoot);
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
      violations: checkInv04NoStaleCounts(componentsMap),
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

// ==================== CLI ENTRYPOINT ====================

const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === __filename;

if (isMainModule) {
  const report = runAllInvariantChecks(DEFAULT_REPO_ROOT);

  console.log('\n=== Kill Team: Chibi Ops — Shift-Left Invariant Linter (29 Rules) ===');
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
