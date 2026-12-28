import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const REPO_ROOT = process.cwd();

interface InvariantViolation {
  file: string;
  line: number;
  detail: string;
}

interface InvariantRuleResult {
  id: string;
  name: string;
  violations: InvariantViolation[];
}

interface InvariantReport {
  ok: boolean;
  totalRules: number;
  passedCount: number;
  failedCount: number;
  totalViolations: number;
  results: InvariantRuleResult[];
}

interface LinterModule {
  runAllInvariantChecks: (
    repoRoot?: string,
    options?: { skipWechatJsSyntaxCheck?: boolean }
  ) => InvariantReport;
  runInvariantLinter: (options?: {
    rootDir?: string;
    skipWechatJsSyntaxCheck?: boolean;
  }) => InvariantReport;
}

interface ReleaseSectionResult {
  ok: boolean;
  checked?: boolean;
  errors: string[];
  metrics: Record<string, unknown>;
}

interface ReleaseVerificationReport {
  ok: boolean;
  webDist: ReleaseSectionResult;
  wechatMiniProgram: ReleaseSectionResult;
  wechatMiniGame: ReleaseSectionResult;
  standalone: ReleaseSectionResult;
}

interface ReleaseVerifierModule {
  verifyReleaseSystem: (options?: {
    repoRoot?: string;
    requireStandalone?: boolean;
  }) => ReleaseVerificationReport;
  runReleaseVerification: (options?: {
    rootDir?: string;
    checkStandalone?: boolean;
  }) => ReleaseVerificationReport;
}

const ALL_42_RULE_IDS = [
  'INV-01',
  'INV-02',
  'INV-03',
  'INV-04',
  'INV-05',
  'INV-06',
  'INV-07',
  'INV-08',
  'INV-09',
  'INV-10',
  'INV-11',
  'INV-12',
  'INV-13',
  'INV-14',
  'INV-15',
  'INV-16',
  'INV-17',
  'INV-18',
  'INV-19',
  'INV-20',
  'INV-21',
  'INV-22',
  'INV-23',
  'INV-24',
  'INV-25',
  'INV-26',
  'WX-01',
  'WX-02',
  'WX-03',
  'WX-04',
  'WX-05',
  'WX-06',
  'WX-07',
  'WX-08',
  'WX-09',
  'WX-10',
  'WX-11',
  'WX-12',
  'WX-13',
  'WX-14',
  'WX-15',
  'WX-16',
] as const;

type RuleId = (typeof ALL_42_RULE_IDS)[number];

function copyTree(srcDir: string, destDir: string, excludeDirNames = new Set<string>()): void {
  if (!fs.existsSync(srcDir)) return;
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      if (excludeDirNames.has(entry.name)) continue;
      copyTree(srcPath, destPath, excludeDirNames);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function copySingleFile(relPath: string, targetRoot: string): void {
  const src = path.join(REPO_ROOT, relPath);
  const dest = path.join(targetRoot, relPath);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

async function loadLinter(): Promise<LinterModule> {
  const url = pathToFileURL(path.resolve(REPO_ROOT, 'scripts/lint-game-invariants.mjs')).href;
  return (await import(url)) as LinterModule;
}

async function loadReleaseVerifier(): Promise<ReleaseVerifierModule> {
  const url = pathToFileURL(path.resolve(REPO_ROOT, 'scripts/verify-release-system.mjs')).href;
  return (await import(url)) as ReleaseVerifierModule;
}

describe('Shift-Left 42-Rule Invariant Linter Mutation Suite (100% Kill Rate)', () => {
  let tmpRoot = '';
  let linter: LinterModule;

  beforeAll(async () => {
    linter = await loadLinter();
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-shift-left-mut-'));
    copySingleFile('index.html', tmpRoot);
    copySingleFile('scripts/bundle-single.mjs', tmpRoot);
    copyTree(
      path.join(REPO_ROOT, 'src'),
      path.join(tmpRoot, 'src'),
      new Set(['__tests__'])
    );
    copyTree(path.join(REPO_ROOT, 'public', 'audio'), path.join(tmpRoot, 'public', 'audio'));
    copyTree(path.join(REPO_ROOT, 'wechat-miniprogram'), path.join(tmpRoot, 'wechat-miniprogram'));
    copyTree(path.join(REPO_ROOT, 'wechat-minigame'), path.join(tmpRoot, 'wechat-minigame'));
  }, 15_000);

  afterAll(() => {
    if (tmpRoot && fs.existsSync(tmpRoot)) {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  function withMutatedFile<T>(
    relPath: string,
    mutate: (raw: string) => string,
    run: () => T
  ): T {
    const abs = path.join(tmpRoot, relPath);
    const original = fs.readFileSync(abs, 'utf8');
    const mutated = mutate(original);
    expect(mutated, `Mutation on ${relPath} must modify file content`).not.toBe(original);
    fs.writeFileSync(abs, mutated, 'utf8');
    try {
      return run();
    } finally {
      fs.writeFileSync(abs, original, 'utf8');
    }
  }

  it('passes 42/42 rules with 0 violations on unmodified temp workspace baseline', () => {
    const report = linter.runInvariantLinter({ rootDir: tmpRoot });
    expect(report.ok).toBe(true);
    expect(report.totalRules).toBe(42);
    expect(report.passedCount).toBe(42);
    expect(report.totalViolations).toBe(0);
    expect(report.results.map((r) => r.id)).toEqual([...ALL_42_RULE_IDS]);
  }, 15_000);

  interface MutationCase {
    ruleId: RuleId;
    relPath: string;
    description: string;
    fullWechatSyntax?: boolean;
    mutate: (raw: string) => string;
  }

  const mutationCases: MutationCase[] = [
    {
      ruleId: 'INV-01',
      relPath: 'src/App.tsx',
      description: 'reintroduce forbidden "▲ 进攻" stance label',
      mutate: (raw) => `${raw}\nexport const __mutInv01 = '▲ 进攻';\n`,
    },
    {
      ruleId: 'INV-02',
      relPath: 'src/data/equipment.ts',
      description: "remove explicit case 'manifestation': handling",
      mutate: (raw) => raw.replace("case 'manifestation':", "case 'removed_manifestation':"),
    },
    {
      ruleId: 'INV-03',
      relPath: 'src/types/game.ts',
      description: 'add uncovered SpriteArchetype missing from HD_OPERATIVE_SPRITE_URLS',
      mutate: (raw) =>
        raw.replace(
          /export type SpriteArchetype\s*=/,
          "export type SpriteArchetype = 'synthetic_missing_sprite' |"
        ),
    },
    {
      ruleId: 'INV-04',
      relPath: 'src/components/SetupScreen.tsx',
      description: 'reintroduce stale v1 count copy "6阵营 · 3张杀戮区"',
      mutate: (raw) => `${raw}\nexport const __mutInv04 = '6阵营 · 3张杀戮区';\n`,
    },
    {
      ruleId: 'INV-05',
      relPath: 'src/index.css',
      description: 'remove minmax(0, 1fr) overflow guard from .battle-main-grid',
      mutate: (raw) => raw.replace(/minmax\s*\(\s*0\s*,\s*1fr\s*\)/g, '1fr'),
    },
    {
      ruleId: 'INV-06',
      relPath: 'src/components/CombatModals.tsx',
      description: 'drop ranged-only ploy_univ_suppress_fire exclusion in MeleeModal',
      mutate: (raw) => raw.replaceAll('ploy_univ_suppress_fire', 'ploy_other_non_ranged'),
    },
    {
      ruleId: 'INV-07',
      relPath: 'src/components/BattlefieldCanvas.tsx',
      description: 'allow actionMode === "dash" inside canClimbFloorAction',
      mutate: (raw) =>
        raw.replace(
          /const\s+canClimbFloorAction\s*=/,
          "const canClimbFloorAction = state.actionMode === 'dash' ||"
        ),
    },
    {
      ruleId: 'INV-08',
      relPath: 'src/data/loadouts.ts',
      description: 'remove Nobz Mob teamWideNonGrot Grot exclusion guard',
      mutate: (raw) => raw.replaceAll('teamWideNonGrot', 'teamWideAllUnits'),
    },
    {
      ruleId: 'INV-09',
      relPath: 'src/data/cosmetics.ts',
      description: 'charge Gold (>0) for free starter roster aod_intercession',
      mutate: (raw) =>
        raw.replace(
          /(rosterId\s*:\s*['"]aod_intercession['"][\s\S]{0,160}?priceGold\s*:\s*)0\b/,
          '$1500'
        ),
    },
    {
      ruleId: 'INV-10',
      relPath: 'src/engine/combat.ts',
      description: 'branch on playerSkinId cosmetic field inside core combat engine',
      mutate: (raw) =>
        `${raw}\nexport const __mutInv10 = (c: { playerSkinId?: string }) => c.playerSkinId;\n`,
    },
    {
      ruleId: 'INV-11',
      relPath: 'src/data/cosmetics.ts',
      description: 'exceed translucent glass pedestal centerAlpha <= 0.22 budget',
      mutate: (raw) => raw.replace(/centerAlpha\s*:\s*0\.\d+/, 'centerAlpha: 0.48'),
    },
    {
      ruleId: 'INV-12',
      relPath: 'src/components/BattlefieldCanvas.tsx',
      description: 'drop mapThemeId from staticCacheKey invalidation expression',
      mutate: (raw) =>
        raw.replace(
          /(const\s+staticCacheKey\s*=\s*[^;]*?)mapThemeId\s*,?/,
          "$1/* omittedTheme */"
        ),
    },
    {
      ruleId: 'INV-13',
      relPath: 'src/data/commanderProgression.ts',
      description: 'drift pm_bubonic price in ROSTER_UNLOCK_PRICES vs cosmetics.ts',
      mutate: (raw) => raw.replace(/(pm_bubonic\s*:\s*)\d+/, '$19999'),
    },
    {
      ruleId: 'INV-14',
      relPath: 'src/components/SetupScreen.tsx',
      description: 'leak internal OperativeDetailModal identifier into Chinese UI copy',
      mutate: (raw) => `${raw}\nexport const __mutInv14 = '请点击 OperativeDetailModal 查看属性';\n`,
    },
    {
      ruleId: 'INV-15',
      relPath: 'src/components/GuidedTutorialOverlay.tsx',
      description: 'remove .battle-bottom-deck anti-occlusion measurement',
      mutate: (raw) => raw.replaceAll('.battle-bottom-deck', '.battle-bottom-omitted'),
    },
    {
      ruleId: 'INV-16',
      relPath: 'src/engine/gameLogic.ts',
      description: 'remove !o.inReserve filter from commitStrategyPhaseToFirefight firstCandidate',
      mutate: (raw) =>
        raw.replace(
          /(const\s+firstCandidate\s*=[\s\S]{0,200}?)!\s*[a-zA-Z0-9_]+\.inReserve/,
          '$1true'
        ),
    },
    {
      ruleId: 'INV-17',
      relPath: 'src/components/GuidedTutorialOverlay.tsx',
      description: 'remove .underfoot-inspector-bar bottom clearance guard',
      mutate: (raw) => raw.replaceAll('.underfoot-inspector-bar', '.underfoot-omitted'),
    },
    {
      ruleId: 'INV-18',
      relPath: 'src/engine/gameLogic.ts',
      description: 'bypass pointToRectDist 1" proximity check inside toggleHatchwayDoor',
      mutate: (raw) => {
        const idx = raw.indexOf('export function toggleHatchwayDoor');
        const head = raw.slice(0, idx);
        const tail = raw.slice(idx).replace('pointToRectDist(', 'naiveDist(');
        return head + tail;
      },
    },
    {
      ruleId: 'INV-19',
      relPath: 'src/data/matchmaking.ts',
      description: 'remove Number.isFinite(elo) NaN guard from getRankInfoFromElo',
      mutate: (raw) => raw.replace(/Number\.isFinite\s*\(\s*elo\s*\)/, 'true'),
    },
    {
      ruleId: 'INV-20',
      relPath: 'src/App.tsx',
      description: 'reintroduce duplicate chatBubble alongside aiBanner inside if (llmNote)',
      mutate: (raw) =>
        raw.replace(
          /if\s*\(\s*llmNote\s*\)\s*\{\s*return\s*\{\s*\.\.\.next,\s*aiBanner:\s*llmNote,/,
          "if (llmNote) { return { ...next, aiBanner: llmNote, chatBubble: { side: 'enemy', speakerName: 'AI', text: llmNote, createdAt: 0 },"
        ),
    },
    {
      ruleId: 'INV-21',
      relPath: 'src/game/camera2d.ts',
      description: 'leak window.* DOM reference into pure game engine module camera2d.ts',
      mutate: (raw) => `${raw}\nexport const __mutInv21 = () => window.innerWidth;\n`,
    },
    {
      ruleId: 'INV-22',
      relPath: 'src/App.tsx',
      description: 'reintroduce legacy full-screen <ShootingModal /> JSX inside App.tsx',
      mutate: (raw) =>
        raw.replace('<OnBoardShootingDock', '<ShootingModal'),
    },
    {
      ruleId: 'INV-23',
      relPath: 'src/game/scenes/OnBoardDuelDock.tsx',
      description: 'regress .onboard-duel-dock to overflow: hidden & drop ploy_nobz_krump_em exclusion',
      mutate: (raw) =>
        raw
          .replace('overflow-y: auto;', 'overflow: hidden;')
          .replaceAll("'ploy_nobz_krump_em'", "'ploy_removed_melee'"),
    },
    {
      ruleId: 'INV-24',
      relPath: 'src/data/ktGlossary.ts',
      description: 'inject decorative emoji into KT_GLOSSARY_ENTRIES and remove brutal entry key',
      mutate: (raw) =>
        raw
          .replace("titleZh: '穿甲 1'", "titleZh: '🔥 穿甲 1'")
          .replace(/\bbrutal:\s*\{/, 'brutal_removed: {'),
    },
    {
      ruleId: 'INV-25',
      relPath: 'src/renderer/tacticalTokenRenderer.ts',
      description: 'flip readSavedPieceRenderStyle default from token to chibi',
      mutate: (raw) =>
        raw.replace(
          /export function readSavedPieceRenderStyle\(\): PieceRenderStyle \{[\s\S]*?\n\}/,
          "export function readSavedPieceRenderStyle(): PieceRenderStyle {\n  return 'chibi';\n}"
        ),
    },
    {
      ruleId: 'INV-26',
      relPath: 'public/audio/manifest.json',
      description: 'flip allQaPassed to false in v4.1 tactical audio manifest',
      mutate: (raw) => raw.replace('"allQaPassed": true', '"allQaPassed": false'),
    },
    {
      ruleId: 'WX-01',
      relPath: 'src/App.tsx',
      description: 'access raw localStorage outside src/platform/**',
      mutate: (raw) => `${raw}\nexport const __mutWx01 = () => localStorage.getItem('x');\n`,
    },
    {
      ruleId: 'WX-02',
      relPath: 'src/App.tsx',
      description: 'construct raw AudioContext outside src/platform/**',
      mutate: (raw) => `${raw}\nexport const __mutWx02 = () => new AudioContext();\n`,
    },
    {
      ruleId: 'WX-03',
      relPath: 'src/App.tsx',
      description: 'hardcode direct fetch("/api/...") outside src/platform/**',
      mutate: (raw) => `${raw}\nexport const __mutWx03 = () => fetch('/api/rooms/1234');\n`,
    },
    {
      ruleId: 'WX-04',
      relPath: 'src/App.tsx',
      description: 'instantiate unguarded ResizeObserver in component layer',
      mutate: (raw) => `${raw}\nexport const __mutWx04 = () => new ResizeObserver(() => {});\n`,
    },
    {
      ruleId: 'WX-05',
      relPath: 'src/index.css',
      description: 'add CSS dvh rule without immediate preceding vh fallback',
      mutate: (raw) => `${raw}\n.mut-wx05-no-vh { height: 75dvh; }\n`,
    },
    {
      ruleId: 'WX-06',
      relPath: 'src/renderer/particleVfx.ts',
      description: "bypass canvasFactory with raw document.createElement('canvas')",
      mutate: (raw) =>
        `${raw}\nexport const __mutWx06 = () => document.createElement('canvas');\n`,
    },
    {
      ruleId: 'WX-07',
      relPath: 'wechat-miniprogram/app.js',
      description: 'inject invalid JS syntax into WeChat Mini-Program shell',
      fullWechatSyntax: true,
      mutate: (raw) => `${raw}\nconst brokenWechatSyntax = ((;\n`,
    },
    {
      ruleId: 'WX-08',
      relPath: 'src/engine/chessClock.ts',
      description: 'leak window.* DOM reference into pure engine module chessClock.ts',
      mutate: (raw) => `${raw}\nexport const __mutWx08 = () => window.location.href;\n`,
    },
    {
      ruleId: 'WX-09',
      relPath: 'src/platform/env.ts',
      description: 'leak Node.js process.env global into client src/platform/**',
      mutate: (raw) => `${raw}\nexport const __mutWx09 = () => process.env.NODE_ENV;\n`,
    },
    {
      ruleId: 'WX-10',
      relPath: 'src/App.tsx',
      description: 'reference wxTicket outside src/platform/auth.ts',
      mutate: (raw) => `${raw}\nexport const __mutWx10 = 'wxTicket';\n`,
    },
    {
      ruleId: 'WX-11',
      relPath: 'src/App.tsx',
      description: 'call window.setTimeout instead of globalThis.setTimeout',
      mutate: (raw) => `${raw}\nexport const __mutWx11 = () => window.setTimeout(() => {}, 10);\n`,
    },
    {
      ruleId: 'WX-12',
      relPath: 'src/index.css',
      description: 'clobber .topbar-row-1 capsule padding with shorthand padding',
      mutate: (raw) => `${raw}\n.topbar-row-1 { padding: 4px 8px; }\n`,
    },
    {
      ruleId: 'WX-13',
      relPath: 'index.html',
      description: 'replace inline/relative favicon with root-absolute /favicon.svg',
      mutate: (raw) =>
        raw.replace(
          /(<link\b[^>]*rel=["']icon["'][^>]*href=["'])[^"']+(["'][^>]*>)/i,
          '$1/favicon.svg$2'
        ),
    },
    {
      ruleId: 'WX-14',
      relPath: 'src/index.css',
      description: 'strip var(--kt-safe-top) from mobile @media (max-width: 539px) .battle-status-panels',
      mutate: (raw) =>
        `${raw}\n@media (max-width: 539px) {\n  .battle-status-panels { max-height: 40vh; }\n}\n`,
    },
    {
      ruleId: 'WX-15',
      relPath: 'src/index.css',
      description: 'drop --kt-capsule-bar-h clearance from .kt-modal-backdrop padding-top',
      mutate: (raw) => `${raw}\n.kt-modal-backdrop { padding-top: 12px; }\n`,
    },
    {
      ruleId: 'WX-16',
      relPath: 'src/platform/env.ts',
      description: 'remove __KT_STANDALONE_SINGLEFILE__ short-circuit from isStaticPagesHostWithoutApi',
      mutate: (raw) => raw.replaceAll('__KT_STANDALONE_SINGLEFILE__', '__REMOVED_FLAG__'),
    },
  ];

  it('covers every single one of the 42 rule IDs with 100% mutation kill rate', () => {
    expect(mutationCases.map((c) => c.ruleId)).toEqual([...ALL_42_RULE_IDS]);

    let killedCount = 0;
    for (const mc of mutationCases) {
      withMutatedFile(mc.relPath, mc.mutate, () => {
        const report = linter.runInvariantLinter({
          rootDir: tmpRoot,
          skipWechatJsSyntaxCheck: !mc.fullWechatSyntax,
        });
        expect(
          report.ok,
          `[${mc.ruleId}] (${mc.description}) MUST fail linter`
        ).toBe(false);
        const targetRule = report.results.find((r) => r.id === mc.ruleId);
        expect(targetRule, `Rule ${mc.ruleId} must exist in report`).toBeDefined();
        expect(
          targetRule!.violations.length,
          `[${mc.ruleId}] (${mc.description}) expected >=1 violation on exact rule ID`
        ).toBeGreaterThan(0);
        killedCount += 1;
      });
    }

    expect(killedCount).toBe(42);
  }, 30_000);
});

describe('Post-Build Release System Verifier Mutation Suite (5/5 Synthetic Corruptions)', () => {
  let releaseTmpRoot = '';
  let verifier: ReleaseVerifierModule;

  const HASHED_JS_REL = 'assets/index-Mut12345.js';
  const HASHED_CSS_REL = 'assets/index-Mut12345.css';
  const STANDALONE_REL = 'release/kill-team-pixel-standalone.html';

  function buildValidStandaloneHtml(): string {
    const cssPadding = '/* css */'.repeat(3000); // > 20 KB
    const jsPadding = '/* js */'.repeat(55000); // > 400 KB total HTML, < 2.2 MB
    return [
      '<!DOCTYPE html>',
      '<html lang="zh-CN">',
      '<head>',
      '<meta charset="UTF-8" />',
      '<title>杀戮小队：战棋对弈</title>',
      '<link rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciPjwvc3ZnPg==" />',
      `<style>:root{--kt-capsule-pad-right:0px}.hub-top-account-bar{display:flex}${cssPadding}</style>`,
      '</head>',
      '<body>',
      '<div id="root"></div>',
      '<script>window.__KT_STANDALONE_SINGLEFILE__=true;</script>',
      `<script>const m=["kt_commander_account_v2","KT2-","pedestal_aquila_gold"];${jsPadding}</script>`,
      '</body>',
      '</html>',
    ].join('\n');
  }

  function populateValidReleaseFixture(root: string): void {
    fs.mkdirSync(path.join(root, 'dist', 'assets'), { recursive: true });
    fs.mkdirSync(path.join(root, 'release'), { recursive: true });

    const distHtml = [
      '<!doctype html>',
      '<html lang="zh-CN">',
      '<head>',
      `<link rel="stylesheet" href="./${HASHED_CSS_REL}" />`,
      `<script type="module" src="./${HASHED_JS_REL}"></script>`,
      '</head>',
      '<body><div id="root"></div></body>',
      '</html>',
    ].join('\n');
    fs.writeFileSync(path.join(root, 'dist', 'index.html'), distHtml, 'utf8');

    const jsPayload =
      'const markers=["kt_commander_account_v2","KT2-","pedestal_aquila_gold"];\n' +
      '//'.padEnd(220_000, 'a');
    fs.writeFileSync(path.join(root, 'dist', HASHED_JS_REL), jsPayload, 'utf8');

    const cssPayload =
      ':root{--kt-capsule-pad-right:0px}.hub-top-account-bar{display:flex}.dice-skin-gold{}\n' +
      '/*'.padEnd(25_000, 'b') +
      '*/';
    fs.writeFileSync(path.join(root, 'dist', HASHED_CSS_REL), cssPayload, 'utf8');

    copyTree(path.join(REPO_ROOT, 'wechat-miniprogram'), path.join(root, 'wechat-miniprogram'));
    copyTree(path.join(REPO_ROOT, 'wechat-minigame'), path.join(root, 'wechat-minigame'));

    fs.writeFileSync(path.join(root, STANDALONE_REL), buildValidStandaloneHtml(), 'utf8');
  }

  beforeAll(async () => {
    verifier = await loadReleaseVerifier();
    releaseTmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-release-mut-'));
    populateValidReleaseFixture(releaseTmpRoot);
  }, 15_000);

  afterAll(() => {
    if (releaseTmpRoot && fs.existsSync(releaseTmpRoot)) {
      fs.rmSync(releaseTmpRoot, { recursive: true, force: true });
    }
  });

  it('passes baseline verification on valid synthetic release fixture', () => {
    const report = verifier.runReleaseVerification({
      rootDir: releaseTmpRoot,
      checkStandalone: true,
    });
    expect(report.webDist.errors).toEqual([]);
    expect(report.wechatMiniProgram.errors).toEqual([]);
    expect(report.wechatMiniGame.errors).toEqual([]);
    expect(report.standalone.errors).toEqual([]);
    expect(report.ok).toBe(true);
  }, 15_000);

  it('Corruption 1: catches missing hashed JS asset referenced by dist/index.html', () => {
    const jsAbs = path.join(releaseTmpRoot, 'dist', HASHED_JS_REL);
    const backup = fs.readFileSync(jsAbs);
    fs.unlinkSync(jsAbs);
    try {
      const report = verifier.runReleaseVerification({
        rootDir: releaseTmpRoot,
        checkStandalone: true,
      });
      expect(report.ok).toBe(false);
      expect(report.webDist.ok).toBe(false);
      expect(
        report.webDist.errors.some((e) => e.includes('references missing asset'))
      ).toBe(true);
    } finally {
      fs.writeFileSync(jsAbs, backup);
    }
  }, 15_000);

  it('Corruption 2: catches oversized wechat-miniprogram/ (> 1900 KB hard limit)', () => {
    const bloatPath = path.join(releaseTmpRoot, 'wechat-miniprogram', 'oversized-asset.bin');
    fs.writeFileSync(bloatPath, Buffer.alloc(1_950_000, 0x41));
    try {
      const report = verifier.runReleaseVerification({
        rootDir: releaseTmpRoot,
        checkStandalone: true,
      });
      expect(report.ok).toBe(false);
      expect(report.wechatMiniProgram.ok).toBe(false);
      expect(
        report.wechatMiniProgram.errors.some((e) => e.includes('exceeds'))
      ).toBe(true);
    } finally {
      fs.unlinkSync(bloatPath);
    }
  }, 15_000);

  it('Corruption 3: catches missing wechat-minigame/game.json AND invalid deviceOrientation', () => {
    const gameJsonPath = path.join(releaseTmpRoot, 'wechat-minigame', 'game.json');
    const backup = fs.readFileSync(gameJsonPath, 'utf8');

    // 3a. Missing game.json
    fs.unlinkSync(gameJsonPath);
    try {
      const reportMissing = verifier.runReleaseVerification({
        rootDir: releaseTmpRoot,
        checkStandalone: true,
      });
      expect(reportMissing.ok).toBe(false);
      expect(reportMissing.wechatMiniGame.ok).toBe(false);
      expect(
        reportMissing.wechatMiniGame.errors.some((e) => e.includes('Missing wechat-minigame/game.json'))
      ).toBe(true);

      // 3b. Invalid deviceOrientation
      fs.writeFileSync(
        gameJsonPath,
        JSON.stringify({ deviceOrientation: 'diagonal_invalid', showStatusBar: false }),
        'utf8'
      );
      const reportBadOrient = verifier.runReleaseVerification({
        rootDir: releaseTmpRoot,
        checkStandalone: true,
      });
      expect(reportBadOrient.ok).toBe(false);
      expect(reportBadOrient.wechatMiniGame.ok).toBe(false);
      expect(
        reportBadOrient.wechatMiniGame.errors.some((e) => e.includes('deviceOrientation'))
      ).toBe(true);
    } finally {
      fs.writeFileSync(gameJsonPath, backup, 'utf8');
    }
  }, 15_000);

  it('Corruption 4: catches standalone HTML missing inline data:image/svg+xml;base64 favicon', () => {
    const standalonePath = path.join(releaseTmpRoot, STANDALONE_REL);
    const backup = fs.readFileSync(standalonePath, 'utf8');
    const stripped = backup.replace(/<link\b[^>]*rel="icon"[^>]*>/i, '');
    expect(stripped).not.toBe(backup);
    fs.writeFileSync(standalonePath, stripped, 'utf8');
    try {
      const report = verifier.runReleaseVerification({
        rootDir: releaseTmpRoot,
        checkStandalone: true,
      });
      expect(report.ok).toBe(false);
      expect(report.standalone.ok).toBe(false);
      expect(
        report.standalone.errors.some((e) => e.includes('data:image/svg+xml;base64'))
      ).toBe(true);
    } finally {
      fs.writeFileSync(standalonePath, backup, 'utf8');
    }
  }, 15_000);

  it('Corruption 5: catches standalone HTML missing window.__KT_STANDALONE_SINGLEFILE__=true before bundle script', () => {
    const standalonePath = path.join(releaseTmpRoot, STANDALONE_REL);
    const backup = fs.readFileSync(standalonePath, 'utf8');
    const bootTag = '<script>window.__KT_STANDALONE_SINGLEFILE__=true;</script>';

    try {
      // 5a. Boot flag omitted completely
      const withoutFlag = backup.replace(bootTag, '');
      expect(withoutFlag).not.toBe(backup);
      fs.writeFileSync(standalonePath, withoutFlag, 'utf8');
      const reportMissing = verifier.runReleaseVerification({
        rootDir: releaseTmpRoot,
        checkStandalone: true,
      });
      expect(reportMissing.ok).toBe(false);
      expect(reportMissing.standalone.ok).toBe(false);
      expect(
        reportMissing.standalone.errors.some((e) =>
          e.includes('__KT_STANDALONE_SINGLEFILE__')
        )
      ).toBe(true);

      // 5b. Boot flag injected AFTER main bundle script (wrong order!)
      const flagAfterBundle = withoutFlag.replace('</body>', `${bootTag}\n</body>`);
      fs.writeFileSync(standalonePath, flagAfterBundle, 'utf8');
      const reportWrongOrder = verifier.runReleaseVerification({
        rootDir: releaseTmpRoot,
        checkStandalone: true,
      });
      expect(reportWrongOrder.ok).toBe(false);
      expect(reportWrongOrder.standalone.ok).toBe(false);
    } finally {
      fs.writeFileSync(standalonePath, backup, 'utf8');
    }
  }, 15_000);
});
