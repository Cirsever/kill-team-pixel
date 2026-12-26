#!/usr/bin/env node
/**
 * Kill Team: Chibi Ops — Reusable Standalone Timed / Multi-Batch Headless Soak Runner.
 *
 * Uses Vite's built-in SSR module loader (zero extra dependencies) to execute N randomized
 * multi-seed 4-Turning-Point battles via `src/engine/headlessSim.ts`, validating every
 * battle state invariant and reward settlement, then appending summary stats to
 * `design/6h-marathon-state.json`.
 *
 * Supports:
 *   --batches <N>           Minimum batch count (default 200)
 *   --min-seconds <sec>     Keep running randomized matches until wall-clock duration >= sec
 *   --seed <N>              Deterministic RNG base seed (default 20261226)
 *   --interactive-rate <f>  Fraction of matches exercising interactive combat modals (default 0.15)
 *   --label <name>          Run label persisted in design/6h-marathon-state.json
 *   --no-save               Skip writing summary to design/6h-marathon-state.json
 *
 * Usage:
 *   node scripts/run-timed-soak.mjs --batches 250 --min-seconds 20 --seed 20260600 --label wave6-rules-soak
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const MARATHON_STATE_PATH = path.join(REPO_ROOT, 'design', '6h-marathon-state.json');

function parseCliArgs(argv) {
  let batches = 200;
  let minSeconds = 0;
  let seed = 20261226;
  let interactiveRate = 0.15;
  let saveState = true;
  let label = 'cli-timed-soak';

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--batches' && i + 1 < argv.length) {
      batches = Math.max(1, Math.floor(Number(argv[++i]) || 200));
    } else if (arg.startsWith('--batches=')) {
      batches = Math.max(1, Math.floor(Number(arg.slice('--batches='.length)) || 200));
    } else if (arg === '--min-seconds' && i + 1 < argv.length) {
      minSeconds = Math.max(0, Number(argv[++i]) || 0);
    } else if (arg.startsWith('--min-seconds=')) {
      minSeconds = Math.max(0, Number(arg.slice('--min-seconds='.length)) || 0);
    } else if (arg === '--seed' && i + 1 < argv.length) {
      seed = Math.floor(Number(argv[++i]) || 20261226);
    } else if (arg.startsWith('--seed=')) {
      seed = Math.floor(Number(arg.slice('--seed='.length)) || 20261226);
    } else if (arg === '--interactive-rate' && i + 1 < argv.length) {
      interactiveRate = Math.max(0, Math.min(1, Number(argv[++i]) || 0.15));
    } else if (arg.startsWith('--interactive-rate=')) {
      interactiveRate = Math.max(
        0,
        Math.min(1, Number(arg.slice('--interactive-rate='.length)) || 0.15)
      );
    } else if (arg === '--label' && i + 1 < argv.length) {
      label = String(argv[++i]);
    } else if (arg.startsWith('--label=')) {
      label = arg.slice('--label='.length);
    } else if (arg === '--no-save') {
      saveState = false;
    }
  }

  return { batches, minSeconds, seed, interactiveRate, saveState, label };
}

function buildRandomizedAdvancedLoadout(roster, rng, equipmentCards, loadoutsMod) {
  const { getAvailablePersonalWargearForOperative, getOperativeWeaponOptions } = loadoutsMod;
  const maxEp = 4;
  let epSpent = 0;

  // Pick 1..3 shared equipment items within 4 EP budget
  const shuffledEq = [...equipmentCards].sort(() => rng() - 0.5);
  const sharedTarget = 1 + Math.floor(rng() * 3);
  const selectedEquipmentIds = [];
  for (const card of shuffledEq) {
    if (selectedEquipmentIds.length >= sharedTarget || epSpent >= maxEp) break;
    selectedEquipmentIds.push(card.id);
    epSpent += 1;
  }

  // Build per-operative weapon options, remaining EP faction wargear, and mixed Conceal/Engage orders
  const squadCustom = {};
  for (const opTpl of roster.operatives) {
    const custom = {
      initialOrder: rng() < 0.45 ? 'engage' : 'conceal',
    };
    const wepOpts = getOperativeWeaponOptions(opTpl);
    if (wepOpts.length > 0 && rng() < 0.5) {
      const chosenWep = wepOpts[Math.floor(rng() * wepOpts.length) % wepOpts.length];
      if (chosenWep) custom.weaponOptionId = chosenWep.id;
    }
    if (epSpent < maxEp) {
      const gearOpts = getAvailablePersonalWargearForOperative(roster.factionId, opTpl);
      if (gearOpts.length > 0 && rng() < 0.6) {
        const chosenGear = gearOpts[Math.floor(rng() * gearOpts.length) % gearOpts.length];
        if (chosenGear) {
          custom.personalGearIds = [chosenGear.id];
          epSpent += 1;
        }
      }
    }
    squadCustom[opTpl.templateId] = custom;
  }

  // Fill any unused EP with additional shared equipment cards
  for (const card of shuffledEq) {
    if (epSpent >= maxEp) break;
    if (!selectedEquipmentIds.includes(card.id)) {
      selectedEquipmentIds.push(card.id);
      epSpent += 1;
    }
  }

  const subOptionId =
    roster.subOptions && roster.subOptions.length > 0
      ? roster.subOptions[Math.floor(rng() * roster.subOptions.length) % roster.subOptions.length].id
      : '';

  return { selectedEquipmentIds, squadCustom, subOptionId };
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  const startedMs = Date.now();

  const vite = await createServer({
    root: REPO_ROOT,
    logLevel: 'error',
    server: { middlewareMode: true, hmr: false },
    appType: 'custom',
  });

  try {
    const [
      headlessMod,
      progMod,
      factionsMod,
      missionsMod,
      cosmeticsMod,
      equipmentMod,
      loadoutsMod,
      gameLogicMod,
    ] = await Promise.all([
      vite.ssrLoadModule('/src/engine/headlessSim.ts'),
      vite.ssrLoadModule('/src/data/commanderProgression.ts'),
      vite.ssrLoadModule('/src/data/factions.ts'),
      vite.ssrLoadModule('/src/data/missions.ts'),
      vite.ssrLoadModule('/src/data/cosmetics.ts'),
      vite.ssrLoadModule('/src/data/equipment.ts'),
      vite.ssrLoadModule('/src/data/loadouts.ts'),
      vite.ssrLoadModule('/src/engine/gameLogic.ts'),
    ]);

    const { simulateFullBattle, assertBattleStateInvariants, createMulberry32 } = headlessMod;
    const {
      ALL_ROSTER_VARIANT_IDS,
      buildMatchCosmeticsFromProfile,
      buildQuickPlayBattleState,
      createDefaultCommanderAccount,
      settleActivityRewards,
    } = progMod;
    const { ALL_ROSTERS } = factionsMod;
    const { KILLZONES, CRIT_OPS, TAC_OPS } = missionsMod;
    const { TEAM_SKINS, PEDESTAL_STYLES, COMBAT_VFX_STYLES, MAP_THEMES } = cosmeticsMod;
    const { EQUIPMENT_CARDS } = equipmentMod;
    const { createInitialGameState } = gameLogicMod;

    const rng = createMulberry32(opts.seed);
    const pick = (arr) => arr[Math.floor(rng() * arr.length) % arr.length];

    const outcomes = { win: 0, loss: 0, draw: 0 };
    const reasons = {};
    const seenRosters = new Set();
    const seenKillzones = new Set();
    const seenCritOps = new Set();
    const seenEquipment = new Set();
    const failures = [];

    let totalActivations = 0;
    let totalSteps = 0;
    let totalTurns = 0;
    let totalCounteracts = 0;
    let totalReserveManifests = 0;
    let totalPloys = 0;
    let totalShots = 0;
    let totalMelees = 0;
    let totalObjActions = 0;
    let interactiveModalMatches = 0;
    let fuzzedLoadoutMatches = 0;
    let mixedStanceMatches = 0;

    let rollingProfile = {
      ...createDefaultCommanderAccount({
        uid: `soak_runner_${opts.seed}`,
        nickname: '马拉松压测统帅',
        nowMs: startedMs,
      }),
      unlockedRosterIds: [...ALL_ROSTER_VARIANT_IDS],
    };

    const minDurationMs = opts.minSeconds * 1000;
    let idx = 0;

    while (
      (idx < opts.batches || (minDurationMs > 0 && Date.now() - startedMs < minDurationMs)) &&
      failures.length <= 10
    ) {
      const playerRoster = pick(ALL_ROSTERS);
      const enemyRoster = pick(ALL_ROSTERS);
      const killzone = pick(KILLZONES);
      const critOp = pick(CRIT_OPS);
      const aiDifficulty = rng() < 0.7 ? 'veteran' : 'recruit';
      const interactiveEnemyCombat = rng() < opts.interactiveRate;
      const useFuzzedStep2Loadout = idx % 2 === 1;
      const matchSeed = opts.seed + idx * 131 + 17;

      const factionSkins = TEAM_SKINS.filter(
        (s) => s.factionId === playerRoster.factionId || s.factionId === 'all'
      );
      const skin = pick(factionSkins);
      const pedestal = pick(PEDESTAL_STYLES);
      const vfx = pick(COMBAT_VFX_STYLES);
      const mapTheme = pick(MAP_THEMES);

      const matchProfile = {
        ...rollingProfile,
        ownedCosmeticIds: [
          ...new Set([
            ...rollingProfile.ownedCosmeticIds,
            skin.id,
            pedestal.id,
            vfx.id,
            mapTheme.id,
          ]),
        ],
        equippedCosmetics: {
          teamSkinsByFaction: { [playerRoster.factionId]: skin.id },
          pedestalId: pedestal.id,
          vfxId: vfx.id,
          mapThemeId: mapTheme.id,
        },
      };

      const ctxLabel = `batch#${idx + 1}(${playerRoster.id}_vs_${enemyRoster.id}@${killzone.id}/${critOp.id}${
        useFuzzedStep2Loadout ? ',step2-fuzz' : ''
      },seed=${matchSeed})`;

      try {
        let initialState;
        if (useFuzzedStep2Loadout) {
          const pLoadout = buildRandomizedAdvancedLoadout(
            playerRoster,
            rng,
            EQUIPMENT_CARDS,
            loadoutsMod
          );
          const eLoadout = buildRandomizedAdvancedLoadout(
            enemyRoster,
            rng,
            EQUIPMENT_CARDS,
            loadoutsMod
          );
          for (const eqId of pLoadout.selectedEquipmentIds) seenEquipment.add(eqId);
          for (const eqId of eLoadout.selectedEquipmentIds) seenEquipment.add(eqId);

          const pTac = pick(TAC_OPS);
          const eTac = pick(TAC_OPS);
          const primaries = ['crit', 'tac', 'kill'];
          initialState = {
            ...createInitialGameState({
              mode: 'pve',
              aiDifficulty,
              coachMode: idx % 2 === 0,
              playerRoster,
              enemyRoster,
              killzone,
              critOp,
              playerTacOp: pTac,
              enemyTacOp: eTac,
              playerPrimaryOp: pick(primaries),
              enemyPrimaryOp: pick(primaries),
              playerEquipment: pLoadout.selectedEquipmentIds,
              enemyEquipment: eLoadout.selectedEquipmentIds,
              playerSquadCustom: pLoadout.squadCustom,
              enemySquadCustom: eLoadout.squadCustom,
              playerSubOptionId: pLoadout.subOptionId,
              enemySubOptionId: eLoadout.subOptionId,
            }),
            isRankedMatch: true,
            cosmetics: buildMatchCosmeticsFromProfile(matchProfile, playerRoster.factionId),
          };
          fuzzedLoadoutMatches += 1;
          const pOrders = new Set(
            initialState.operatives.filter((o) => o.side === 'player').map((o) => o.order)
          );
          if (pOrders.size > 1) mixedStanceMatches += 1;
        } else {
          initialState = buildQuickPlayBattleState(matchProfile, {
            rosterId: playerRoster.id,
            enemyRosterId: enemyRoster.id,
            killzoneId: killzone.id,
            critOpId: critOp.id,
            aiDifficulty,
            isRankedMatch: true,
            coachMode: idx % 2 === 0,
            seed: matchSeed,
          });
          for (const eqId of initialState.player.equipment) seenEquipment.add(eqId);
        }

        const sim = simulateFullBattle(initialState, {
          seed: matchSeed,
          maxSteps: 260,
          cycleDeploymentPreset: idx % 3 === 1,
          interactiveEnemyCombat,
        });

        if (sim.finalState.screen !== 'gameover' || sim.finalState.phase !== 'battle_end') {
          throw new Error(
            `${ctxLabel}: did not terminate cleanly (screen=${sim.finalState.screen}, phase=${sim.finalState.phase})`
          );
        }
        if (!sim.finalState.winner) {
          throw new Error(`${ctxLabel}: finalized state missing winner field`);
        }

        assertBattleStateInvariants(sim.finalState, ctxLabel);

        const settled = settleActivityRewards(rollingProfile, {
          kind: 'match',
          outcome: sim.outcome,
          mode: 'pve',
          aiDifficulty,
          isRankedMatch: true,
          turningPoint: sim.finalState.turningPoint,
          playerVp: sim.playerVp,
          enemyKills: sim.enemyKills,
          gameOverReason: sim.finalState.gameOverReason,
          nowMs: startedMs + (idx + 1) * 30_000,
        });
        if (!Number.isFinite(settled.profile.gold) || !Number.isFinite(settled.profile.xp)) {
          throw new Error(`${ctxLabel}: non-finite gold/xp after settleActivityRewards`);
        }
        rollingProfile = settled.profile;

        seenRosters.add(playerRoster.id);
        seenRosters.add(enemyRoster.id);
        seenKillzones.add(killzone.id);
        seenCritOps.add(critOp.id);
        outcomes[sim.outcome] = (outcomes[sim.outcome] ?? 0) + 1;
        const rsn = sim.finalState.gameOverReason ?? 'unknown';
        reasons[rsn] = (reasons[rsn] ?? 0) + 1;

        totalActivations += sim.metrics.activations;
        totalSteps += sim.metrics.steps;
        totalTurns += sim.metrics.turningPointsPlayed;
        totalCounteracts += sim.metrics.counteracts;
        totalReserveManifests += sim.metrics.reserveMaterialisations;
        totalPloys += sim.metrics.ploysCast;
        totalShots += sim.metrics.shotsFired;
        totalMelees += sim.metrics.meleesFought;
        totalObjActions += sim.metrics.objectiveActions;
        if (interactiveEnemyCombat) interactiveModalMatches += 1;
      } catch (err) {
        failures.push({
          matchIndex: idx + 1,
          context: ctxLabel,
          error: err instanceof Error ? err.message : String(err),
        });
      }

      idx += 1;
    }

    const runtimeMs = Date.now() - startedMs;
    const totalAttempted = idx;
    const summary = {
      timestampUTC: new Date().toISOString(),
      label: opts.label,
      seedBase: opts.seed,
      batchesRequested: opts.batches,
      minSecondsRequested: opts.minSeconds,
      matchesAttempted: totalAttempted,
      batchesCompleted: totalAttempted - failures.length,
      failureCount: failures.length,
      failures: failures.slice(0, 10),
      runtimeMs,
      matchesPerSec: Number(((totalAttempted / Math.max(1, runtimeMs)) * 1000).toFixed(2)),
      interactiveModalMatches,
      fuzzedLoadoutMatches,
      mixedStanceMatches,
      outcomes,
      reasons,
      coverage: {
        rosters: seenRosters.size,
        killzones: seenKillzones.size,
        critOps: seenCritOps.size,
        equipment: seenEquipment.size,
      },
      totals: {
        steps: totalSteps,
        activations: totalActivations,
        turns: totalTurns,
        counteracts: totalCounteracts,
        reserveMaterialisations: totalReserveManifests,
        ploysCast: totalPloys,
        shotsFired: totalShots,
        meleesFought: totalMelees,
        objectiveActions: totalObjActions,
      },
    };

    if (opts.saveState && fs.existsSync(MARATHON_STATE_PATH)) {
      const doc = JSON.parse(fs.readFileSync(MARATHON_STATE_PATH, 'utf8'));
      if (!Array.isArray(doc.soakRuns)) {
        doc.soakRuns = [];
      }
      doc.soakRuns.push(summary);
      doc.cumulativeSoakMatches =
        (doc.waves?.wave1?.metrics?.totalSimulatedMatches ?? 0) +
        doc.soakRuns.reduce((sum, r) => sum + (r.batchesCompleted ?? 0), 0);
      fs.writeFileSync(MARATHON_STATE_PATH, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
    }

    console.log('\n=== Kill Team: Chibi Ops — Timed Randomized Soak Summary ===');
    console.log(
      `  Matches     : ${summary.batchesCompleted}/${summary.matchesAttempted} passed (minBatches=${summary.batchesRequested}, minSeconds=${summary.minSecondsRequested}s, ${summary.failureCount} failures)`
    );
    console.log(`  Runtime     : ${summary.runtimeMs} ms (${summary.matchesPerSec} matches/s)`);
    console.log(
      `  LoadoutFuzz : ${fuzzedLoadoutMatches} Step-2 fuzzed matches (${mixedStanceMatches} mixed Conceal/Engage), ${seenEquipment.size}/${EQUIPMENT_CARDS.length} equipment cards`
    );
    console.log(`  Outcomes    : win=${outcomes.win} loss=${outcomes.loss} draw=${outcomes.draw}`);
    console.log(
      `  Coverage    : ${seenRosters.size}/9 rosters, ${seenKillzones.size}/9 killzones, ${seenCritOps.size}/6 crit ops`
    );
    console.log(
      `  Simulation  : ${totalSteps} steps, ${totalActivations} activations, ${totalTurns} turns, ${totalShots} shots, ${totalMelees} melees, ${totalPloys} ploys`
    );
    console.log(`  Saved to    : ${opts.saveState ? MARATHON_STATE_PATH : '(skipped via --no-save)'}\n`);

    if (failures.length > 0) {
      for (const f of failures) {
        console.error(`  [FAIL] ${f.context}: ${f.error}`);
      }
      process.exitCode = 1;
    }
  } finally {
    await vite.close();
  }
}

await main();
