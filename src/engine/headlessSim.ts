import type {
  EquipmentId,
  GameState,
  OperativeInstance,
  OrderState,
  TargetingPreview,
  WeaponProfile,
} from '../types/game';
import {
  applyPostDefenseMitigation,
  autoCompleteMeleeDuel,
  createMeleeDuel,
  createShootingSequence,
  executeMeleeDefenderRoll,
  executeShootingDefenseRoll,
  getBestMeleeWeapon,
} from './combat';
import {
  activateOrTogglePloy,
  advanceTurnAfterActivation,
  applyDamageToOperative,
  canOperativeIgnoreHeavyMoveLimit,
  canPerformActionInCounteract,
  checkTriggersAfterMoveOrDoor,
  commitStrategyPhaseToFirefight,
  confirmDeploymentPhase,
  confirmInitiativeChoice,
  cycleDeploymentFormation,
  declareOperativeOrder,
  executeSingleAiActivation,
  getEffectiveMaxFights,
  getEffectiveMaxShoots,
  getTotalVp,
  isGrotOperative,
  materialiseReserveOperative,
  passCounteractWindow,
  performEquipmentAction,
  performObjectiveMissionAction,
  performUniqueActionImmediate,
  recordOperativeTurnAction,
  resolveBlastOrTorrentSecondariesImmediate,
  resolvePostActionLifecycle,
  rollInitiativeDice,
  switchOperativeBuildingFloor,
  toggleHatchwayDoor,
} from './gameLogic';
import {
  computeFreeMovePreview,
  distPoints,
  edgeDistance,
  evaluateShootingTarget,
  getBaseRadiusInches,
  getEffectiveMoveStat,
  getEnemiesInControlRange,
  getHeavyWeaponRuleType,
  getNearbyClosedOrOpenDoor,
  getObjectiveControlInfo,
  getOperativeFloor,
  getVantageBuildingAt,
  isValidStandingSpot,
} from './geometry';

export interface HeadlessSimOptions {
  seed: number;
  maxSteps?: number;
  cycleDeploymentPreset?: boolean;
  interactiveEnemyCombat?: boolean;
  onStep?: (state: GameState, step: number) => void;
}

export interface HeadlessSimMetrics {
  steps: number;
  activations: number;
  counteracts: number;
  reserveMaterialisations: number;
  turningPointsPlayed: number;
  ploysCast: number;
  shotsFired: number;
  meleesFought: number;
  objectiveActions: number;
  equipmentActions: number;
  uniqueActions: number;
  vantageFloorSwitches: number;
}

export interface HeadlessSimResult {
  finalState: GameState;
  metrics: HeadlessSimMetrics;
  playerVp: number;
  enemyVp: number;
  outcome: 'win' | 'loss' | 'draw';
  enemyKills: number;
  playerKills: number;
}

export function createMulberry32(seed: number): () => number {
  let state = (Math.floor(seed) >>> 0) || 0x9e3779b9;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function withSeededRandom<T>(seed: number, fn: () => T): T {
  const originalRandom = Math.random;
  Math.random = createMulberry32(seed);
  try {
    return fn();
  } finally {
    Math.random = originalRandom;
  }
}

function assertFinite(value: number, label: string, ctx: string): void {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`[SoakInvariant] ${ctx}: ${label} is non-finite (${String(value)})`);
  }
}

export function assertBattleStateInvariants(state: GameState, ctx: string): void {
  const width = state.killzone.boardWidth;
  const height = state.killzone.boardHeight;

  assertFinite(width, 'killzone.boardWidth', ctx);
  assertFinite(height, 'killzone.boardHeight', ctx);
  assertFinite(state.turningPoint, 'turningPoint', ctx);
  if (state.turningPoint < 1 || state.turningPoint > 4) {
    throw new Error(`[SoakInvariant] ${ctx}: turningPoint out of range (${state.turningPoint})`);
  }

  for (const [sideName, team] of [
    ['player', state.player],
    ['enemy', state.enemy],
  ] as const) {
    assertFinite(team.cp, `${sideName}.cp`, ctx);
    if (team.cp < 0) {
      throw new Error(`[SoakInvariant] ${ctx}: ${sideName}.cp negative (${team.cp})`);
    }
    const { critVp, tacVp, killVp, primaryBonusVp } = team.score;
    assertFinite(critVp, `${sideName}.score.critVp`, ctx);
    assertFinite(tacVp, `${sideName}.score.tacVp`, ctx);
    assertFinite(killVp, `${sideName}.score.killVp`, ctx);
    assertFinite(primaryBonusVp, `${sideName}.score.primaryBonusVp`, ctx);
    if (critVp < 0 || critVp > 6) {
      throw new Error(`[SoakInvariant] ${ctx}: ${sideName}.score.critVp out of [0,6] (${critVp})`);
    }
    if (tacVp < 0 || tacVp > 6) {
      throw new Error(`[SoakInvariant] ${ctx}: ${sideName}.score.tacVp out of [0,6] (${tacVp})`);
    }
    if (killVp < 0 || killVp > 6) {
      throw new Error(`[SoakInvariant] ${ctx}: ${sideName}.score.killVp out of [0,6] (${killVp})`);
    }
    if (primaryBonusVp < 0 || primaryBonusVp > 3) {
      throw new Error(
        `[SoakInvariant] ${ctx}: ${sideName}.score.primaryBonusVp out of [0,3] (${primaryBonusVp})`
      );
    }
  }

  for (const op of state.operatives) {
    assertFinite(op.x, `${op.uid}.x`, ctx);
    assertFinite(op.y, `${op.uid}.y`, ctx);
    assertFinite(op.hp, `${op.uid}.hp`, ctx);
    assertFinite(op.maxHp, `${op.uid}.maxHp`, ctx);
    assertFinite(op.ap, `${op.uid}.ap`, ctx);
    assertFinite(op.maxAp, `${op.uid}.maxAp`, ctx);

    if (op.x < 0 || op.x > width || op.y < 0 || op.y > height) {
      throw new Error(
        `[SoakInvariant] ${ctx}: ${op.uid} out of bounds (${op.x}, ${op.y}) for ${width}x${height}`
      );
    }
    if (op.hp < 0 || op.hp > op.maxHp) {
      throw new Error(
        `[SoakInvariant] ${ctx}: ${op.uid} hp out of [0,${op.maxHp}] (${op.hp})`
      );
    }
    if (op.ap < 0) {
      throw new Error(`[SoakInvariant] ${ctx}: ${op.uid} ap negative (${op.ap})`);
    }
    if (op.hp <= 0 && op.isCounteracting) {
      throw new Error(
        `[SoakInvariant] ${ctx}: dead operative ${op.uid} still marked isCounteracting`
      );
    }
    if (op.hp <= 0 && op.onGuard) {
      throw new Error(
        `[SoakInvariant] ${ctx}: dead operative ${op.uid} still marked onGuard`
      );
    }
    if (op.hp <= 0 && op.ap > 0) {
      throw new Error(
        `[SoakInvariant] ${ctx}: dead operative ${op.uid} still has ap=${op.ap}`
      );
    }
  }

  for (const z of state.zoneTokens) {
    assertFinite(z.x, `zoneToken(${z.id}).x`, ctx);
    assertFinite(z.y, `zoneToken(${z.id}).y`, ctx);
    assertFinite(z.radius, `zoneToken(${z.id}).radius`, ctx);
    if (z.radius <= 0) {
      throw new Error(`[SoakInvariant] ${ctx}: zoneToken ${z.id} radius <= 0 (${z.radius})`);
    }
  }

  // Dead or reserve operative must never remain selected as the active actionable unit during firefight
  if (
    state.screen === 'battle' &&
    state.phase === 'firefight' &&
    !state.shootingModal &&
    !state.meleeModal &&
    state.selectedOperativeId
  ) {
    const selected = state.operatives.find((o) => o.uid === state.selectedOperativeId);
    if (!selected || selected.hp <= 0 || selected.inReserve) {
      throw new Error(
        `[SoakInvariant] ${ctx}: dead, missing, or reserve operative "${state.selectedOperativeId}" left as active selectedOperativeId in firefight (activeTurnSide=${state.activeTurnSide})`
      );
    }
  }
}

export function resolvePendingInteractiveModals(
  state: GameState,
  metrics: HeadlessSimMetrics
): GameState {
  let cur = state;

  if (cur.shootingModal) {
    const modal = cur.shootingModal;
    const attacker = cur.operatives.find((o) => o.uid === modal.attackerId);
    const defender = cur.operatives.find((o) => o.uid === modal.defenderId);
    if (attacker && defender) {
      const atkTeam = attacker.side === 'player' ? cur.player : cur.enemy;
      const defTeam = defender.side === 'player' ? cur.player : cur.enemy;
      const resolved =
        modal.stage === 'roll_defense'
          ? executeShootingDefenseRoll(
              modal,
              defender,
              atkTeam,
              defTeam,
              cur.zoneTokens
            )
          : modal;
      const mit = applyPostDefenseMitigation(resolved.totalDamage, defender, defTeam);
      const stunHit = resolved.weapon.rules.includes('stun') && resolved.finalCritHits > 0;

      cur = {
        ...cur,
        shootingModal: null,
        operatives: cur.operatives.map((o) =>
          o.uid === defender.uid && resolved.ironHaloSaved > 0
            ? { ...o, ironHaloUsed: true }
            : o
        ),
      };
      cur = applyDamageToOperative(
        cur,
        defender.uid,
        mit.finalDmg,
        attacker.uid,
        stunHit,
        {
          isCritOrDevastatingOnly: (resolved.riledEligibleNormalDamage ?? 0) === 0,
          allowAutoRiledIgnore:
            (resolved.riledEligibleNormalDamage ?? 0) > 0 && mit.finalDmg >= 4,
        }
      ).nextState;
      if (
        !resolved.isBlastSecondary &&
        (resolved.weapon.rules.includes('blast_2') ||
          resolved.weapon.rules.includes('torrent_2'))
      ) {
        cur = resolveBlastOrTorrentSecondariesImmediate(
          cur,
          attacker.uid,
          defender.uid,
          resolved.weapon
        );
      }
      metrics.shotsFired += 1;
      cur = resolvePostActionLifecycle(cur, attacker.uid, modal.resumeAiActorId);
    } else {
      cur = { ...cur, shootingModal: null };
    }
  }

  if (cur.meleeModal) {
    const modal = cur.meleeModal;
    const attacker = cur.operatives.find((o) => o.uid === modal.attackerId);
    const defender = cur.operatives.find((o) => o.uid === modal.defenderId);
    if (attacker && defender) {
      const atkTeam = attacker.side === 'player' ? cur.player : cur.enemy;
      const defTeam = defender.side === 'player' ? cur.player : cur.enemy;
      let ready = modal;
      if (ready.stage === 'roll_defender') {
        ready = executeMeleeDefenderRoll(
          ready,
          attacker,
          defender,
          atkTeam,
          defTeam,
          cur.operatives,
          cur.zoneTokens
        );
      }
      const completed = autoCompleteMeleeDuel(ready, attacker, defender, atkTeam, defTeam);
      const atkDmg = Math.max(0, attacker.hp - completed.attackerHp);
      const defDmg = Math.max(0, defender.hp - completed.defenderHp);
      cur = { ...cur, meleeModal: null };
      if (defDmg > 0 || completed.stunAppliedToDef || completed.defenderSpentRiled) {
        cur = applyDamageToOperative(
          cur,
          defender.uid,
          defDmg,
          attacker.uid,
          Boolean(completed.stunAppliedToDef),
          { spentRiledInAction: completed.defenderSpentRiled }
        ).nextState;
      }
      if (atkDmg > 0 || completed.stunAppliedToAtk || completed.attackerSpentRiled) {
        cur = applyDamageToOperative(
          cur,
          attacker.uid,
          atkDmg,
          defender.uid,
          Boolean(completed.stunAppliedToAtk),
          { spentRiledInAction: completed.attackerSpentRiled }
        ).nextState;
      }
      metrics.meleesFought += 1;
      cur = resolvePostActionLifecycle(cur, attacker.uid, modal.resumeAiActorId);
    } else {
      cur = { ...cur, meleeModal: null };
    }
  }

  return cur;
}

function executeHeadlessPlayerCounteract(
  state: GameState,
  metrics: HeadlessSimMetrics
): GameState {
  const counterActor = state.operatives.find(
    (o) => o.side === 'player' && o.isCounteracting && o.hp > 0 && !o.inReserve
  );
  if (!counterActor) {
    return passCounteractWindow(state);
  }
  metrics.counteracts += 1;

  let cur = state;
  const enemyOps = cur.operatives.filter(
    (o) => o.side === 'enemy' && o.hp > 0 && !o.inReserve
  );
  const engaged = getEnemiesInControlRange(counterActor, cur.operatives);

  if (engaged.length > 0 && canPerformActionInCounteract(counterActor, 'fight')) {
    const target = engaged.sort((a, b) => a.hp - b.hp)[0];
    const weapon = getBestMeleeWeapon(counterActor);
    const duel = autoCompleteMeleeDuel(
      createMeleeDuel(
        counterActor,
        target,
        weapon,
        cur.player,
        cur.enemy,
        cur.operatives,
        cur.zoneTokens
      ),
      counterActor,
      target,
      cur.player,
      cur.enemy
    );
    const atkDmg = Math.max(0, counterActor.hp - duel.attackerHp);
    const defDmg = Math.max(0, target.hp - duel.defenderHp);
    cur = {
      ...cur,
      operatives: cur.operatives.map((o) =>
        o.uid === counterActor.uid
          ? {
              ...o,
              ap: 0,
              actionsPerformedThisTurn: recordOperativeTurnAction(o, 'fight'),
            }
          : o
      ),
    };
    if (defDmg > 0 || duel.stunAppliedToDef || duel.defenderSpentRiled) {
      cur = applyDamageToOperative(
        cur,
        target.uid,
        defDmg,
        counterActor.uid,
        Boolean(duel.stunAppliedToDef),
        { spentRiledInAction: duel.defenderSpentRiled }
      ).nextState;
    }
    if (atkDmg > 0 || duel.stunAppliedToAtk || duel.attackerSpentRiled) {
      cur = applyDamageToOperative(
        cur,
        counterActor.uid,
        atkDmg,
        target.uid,
        Boolean(duel.stunAppliedToAtk),
        { spentRiledInAction: duel.attackerSpentRiled }
      ).nextState;
    }
    metrics.meleesFought += 1;
    return resolvePostActionLifecycle(cur, counterActor.uid);
  }

  const ignoreHeavy = canOperativeIgnoreHeavyMoveLimit(counterActor, cur.player);
  const rangedWeps = counterActor.template.weapons.filter((w) => w.type === 'ranged');
  if (
    rangedWeps.length > 0 &&
    enemyOps.length > 0 &&
    canPerformActionInCounteract(counterActor, 'shoot')
  ) {
    let validShot: { t: OperativeInstance; w: WeaponProfile; p: TargetingPreview } | undefined;
    for (const w of rangedWeps) {
      const canFire = counterActor.order === 'engage' || w.rules.includes('silent');
      if (!canFire) continue;
      for (const t of enemyOps) {
        const p = evaluateShootingTarget(
          counterActor,
          t,
          w,
          cur.killzone,
          cur.operatives,
          cur.zoneTokens,
          { ignoreHeavyMoveLimit: ignoreHeavy }
        );
        if (p.valid) {
          validShot = { t, w, p };
          break;
        }
      }
      if (validShot) break;
    }

    if (validShot) {
      const wep = validShot.w;
      const heavyRule = getHeavyWeaponRuleType(wep);
      const seq = createShootingSequence(
        counterActor,
        validShot.t,
        wep,
        validShot.p,
        cur.player,
        cur.enemy,
        cur.operatives,
        cur.zoneTokens
      );
      const mit = applyPostDefenseMitigation(seq.totalDamage, validShot.t, cur.enemy);
      const stunHit = wep.rules.includes('stun') && seq.finalCritHits > 0;
      cur = {
        ...cur,
        operatives: cur.operatives.map((o) =>
          o.uid === counterActor.uid
            ? {
                ...o,
                ap: 0,
                hasShotHeavyThisActivation: o.hasShotHeavyThisActivation || Boolean(heavyRule),
                heavyShotRuleThisActivation: heavyRule ?? o.heavyShotRuleThisActivation ?? null,
                actionsPerformedThisTurn: recordOperativeTurnAction(o, 'shoot'),
              }
            : o.uid === validShot.t.uid && seq.ironHaloSaved > 0
            ? { ...o, ironHaloUsed: true }
            : o
        ),
      };
      cur = applyDamageToOperative(
        cur,
        validShot.t.uid,
        mit.finalDmg,
        counterActor.uid,
        stunHit
      ).nextState;
      if (wep.rules.includes('blast_2') || wep.rules.includes('torrent_2')) {
        cur = resolveBlastOrTorrentSecondariesImmediate(
          cur,
          counterActor.uid,
          validShot.t.uid,
          wep,
          { ignoreHeavyMoveLimit: ignoreHeavy }
        );
      }
      metrics.shotsFired += 1;
      return resolvePostActionLifecycle(cur, counterActor.uid);
    }
  }

  return advanceTurnAfterActivation(cur, counterActor.uid, true);
}

function executeHeadlessPlayerActivation(
  state: GameState,
  metrics: HeadlessSimMetrics
): GameState {
  if (state.isCounteractWindow) {
    return executeHeadlessPlayerCounteract(state, metrics);
  }

  let curState = state;
  let candidates = curState.operatives.filter(
    (o) => o.side === 'player' && o.hp > 0 && !o.inReserve && !o.activatedThisTurn
  );

  // Materialise LotD reserve if no unactivated on-board player operatives remain
  if (candidates.length === 0) {
    const reserve = curState.operatives.find(
      (o) => o.side === 'player' && o.hp > 0 && o.inReserve
    );
    if (reserve && (curState.player.materialisedThisTurn ?? 0) < 2) {
      curState = materialiseReserveOperative(curState, reserve.uid);
      metrics.reserveMaterialisations += 1;
      candidates = curState.operatives.filter(
        (o) => o.side === 'player' && o.hp > 0 && !o.inReserve && !o.activatedThisTurn
      );
    }
  }

  if (candidates.length === 0) {
    throw new Error(
      `[SoakInvariant] Player turn reached with 0 actionable operatives (TP=${curState.turningPoint}, materialised=${curState.player.materialisedThisTurn ?? 0})`
    );
  }

  const sorted = [...candidates].sort((a, b) => {
    const aEng = getEnemiesInControlRange(a, curState.operatives).length > 0 ? 10 : 0;
    const bEng = getEnemiesInControlRange(b, curState.operatives).length > 0 ? 10 : 0;
    if (aEng !== bEng) return bEng - aEng;
    const aGrot = isGrotOperative(a) ? 3 : 0;
    const bGrot = isGrotOperative(b) ? 3 : 0;
    if (aGrot !== bGrot) return bGrot - aGrot;
    return b.ap - a.ap;
  });

  const actor = sorted[0];
  metrics.activations += 1;
  curState = {
    ...curState,
    selectedOperativeId: actor.uid,
  };

  // 1. Declare activation Order symmetrically via real engine API
  if (!actor.orderDeclaredThisActivation && actor.ap === actor.maxAp) {
    const liveEnemies = curState.operatives.filter(
      (o) => o.side === 'enemy' && o.hp > 0 && !o.inReserve
    );
    const hasSilent = actor.template.weapons.some(
      (w) => w.type === 'ranged' && w.rules.includes('silent')
    );
    const firstNonSilent = actor.template.weapons.find(
      (w) => w.type === 'ranged' && !w.rules.includes('silent')
    );
    const immediateShot = Boolean(
      firstNonSilent &&
        liveEnemies.some(
          (e) =>
            evaluateShootingTarget(
              { ...actor, order: 'engage' },
              e,
              firstNonSilent,
              curState.killzone,
              curState.operatives,
              curState.zoneTokens
            ).valid
        )
    );
    const effMove = getEffectiveMoveStat(
      actor,
      curState.player.activePloys.includes('ploy_and_they_shall_know')
    );
    const canReachCharge =
      !actor.template.concealChargeAlways &&
      !isGrotOperative(actor) &&
      liveEnemies.some((e) => edgeDistance(actor, e) <= effMove + 2.1);
    const hasExposedEnemy =
      curState.turningPoint >= 2 &&
      Boolean(firstNonSilent) &&
      actor.ap >= 2 &&
      !isGrotOperative(actor) &&
      liveEnemies.some((e) => e.order === 'engage');

    const chosenOrder: OrderState =
      getEnemiesInControlRange(actor, curState.operatives).length > 0
        ? 'engage'
        : isGrotOperative(actor)
        ? 'conceal'
        : hasSilent && !canReachCharge
        ? 'conceal'
        : immediateShot || canReachCharge || hasExposedEnemy
        ? 'engage'
        : 'conceal';

    curState = declareOperativeOrder(curState, actor.uid, chosenOrder);
  }

  // 2. Optionally cast a Firefight Ploy if CP >= 2 to exercise firefight ploy stacking
  if (curState.player.cp >= 2) {
    const ffPloy = curState.player.roster.ploys.find(
      (p) =>
        p.type === 'firefight' &&
        p.cpCost <= curState.player.cp &&
        !curState.player.activePloys.includes(p.id) &&
        p.id !== 'ploy_nobz_duff_up' &&
        p.id !== 'ploy_nobz_up_for_a_scrap'
    );
    if (ffPloy) {
      const beforeCount = curState.player.activePloys.length;
      curState = activateOrTogglePloy(curState, ffPloy, 'player');
      if (curState.player.activePloys.length > beforeCount) {
        metrics.ploysCast += 1;
      }
    }
  }

  let safety = 0;
  let lifecycleAlreadyAdvanced = false;
  while (safety < 5) {
    safety += 1;
    if (curState.screen === 'gameover' || curState.phase !== 'firefight') {
      lifecycleAlreadyAdvanced = true;
      break;
    }
    const liveActor = curState.operatives.find((o) => o.uid === actor.uid);
    if (!liveActor || liveActor.hp <= 0 || liveActor.ap <= 0 || liveActor.activatedThisTurn) {
      if (!liveActor || liveActor.hp <= 0 || liveActor.activatedThisTurn) {
        lifecycleAlreadyAdvanced = liveActor?.activatedThisTurn ?? true;
      }
      break;
    }

    const enemyOps = curState.operatives.filter(
      (o) => o.side === 'enemy' && o.hp > 0 && !o.inReserve
    );
    if (enemyOps.length === 0) break;

    const ignoreHeavy = canOperativeIgnoreHeavyMoveLimit(liveActor, curState.player);
    const ignoreInjured = curState.player.activePloys.includes(
      'ploy_and_they_shall_know'
    );

    // 2a. Engaged in control range -> Squig boom or Melee
    const engagedTargets = getEnemiesInControlRange(liveActor, curState.operatives);
    if (engagedTargets.length > 0) {
      if (liveActor.template.uniqueActions.some((u) => u.effectType === 'squig_boom')) {
        curState = performUniqueActionImmediate(
          curState,
          liveActor.uid,
          'squig_detonate',
          liveActor.x,
          liveActor.y
        );
        metrics.uniqueActions += 1;
        curState = resolvePostActionLifecycle(curState, liveActor.uid);
        lifecycleAlreadyAdvanced = true;
        break;
      }

      const maxFights = getEffectiveMaxFights(liveActor);
      if (liveActor.fightCountThisActivation < maxFights) {
        const target = engagedTargets.sort((a, b) => a.hp - b.hp)[0];
        const weapon = getBestMeleeWeapon(liveActor);
        const duel = autoCompleteMeleeDuel(
          createMeleeDuel(
            liveActor,
            target,
            weapon,
            curState.player,
            curState.enemy,
            curState.operatives,
            curState.zoneTokens
          ),
          liveActor,
          target,
          curState.player,
          curState.enemy
        );
        const atkDmg = Math.max(0, liveActor.hp - duel.attackerHp);
        const defDmg = Math.max(0, target.hp - duel.defenderHp);

        curState = {
          ...curState,
          operatives: curState.operatives.map((o) =>
            o.uid === liveActor.uid
              ? {
                  ...o,
                  ap: o.ap - 1,
                  fightCountThisActivation: o.fightCountThisActivation + 1,
                  actionsPerformedThisTurn: recordOperativeTurnAction(o, 'fight'),
                }
              : o
          ),
        };
        if (defDmg > 0 || duel.stunAppliedToDef || duel.defenderSpentRiled) {
          curState = applyDamageToOperative(
            curState,
            target.uid,
            defDmg,
            liveActor.uid,
            Boolean(duel.stunAppliedToDef),
            { spentRiledInAction: duel.defenderSpentRiled }
          ).nextState;
        }
        if (atkDmg > 0 || duel.stunAppliedToAtk || duel.attackerSpentRiled) {
          curState = applyDamageToOperative(
            curState,
            liveActor.uid,
            atkDmg,
            target.uid,
            Boolean(duel.stunAppliedToAtk),
            { spentRiledInAction: duel.attackerSpentRiled }
          ).nextState;
        }
        metrics.meleesFought += 1;
        const post = resolvePostActionLifecycle(curState, liveActor.uid);
        curState = post;
        const afterActor = curState.operatives.find((o) => o.uid === liveActor.uid);
        if (
          curState.screen === 'gameover' ||
          !afterActor ||
          afterActor.hp <= 0 ||
          afterActor.activatedThisTurn
        ) {
          lifecycleAlreadyAdvanced = true;
          break;
        }
        continue;
      }
      break;
    }

    // 2b. Objective Mission Action (covers all 6 Crit Ops!)
    const nearObj = curState.killzone.objectives.find((obj) => {
      const d =
        distPoints(liveActor.x, liveActor.y, obj.x, obj.y) -
        getBaseRadiusInches(liveActor.template.baseSize);
      if (d > 1.5) return false;
      const ctrl = getObjectiveControlInfo(obj, curState.operatives, curState.critOp.id);
      if (ctrl.controlledBy !== 'player') return false;
      if (curState.critOp.id === 'loot' && !obj.lootedThisTurnPlayer) {
        const used = curState.killzone.objectives.filter((o) => o.lootedThisTurnPlayer).length;
        return used < 2;
      }
      if (
        curState.turningPoint >= 2 &&
        curState.critOp.id === 'secure' &&
        obj.securedBy !== 'player'
      ) {
        return true;
      }
      if (
        curState.turningPoint >= 2 &&
        curState.critOp.id === 'transmission' &&
        !obj.transmittedThisTurnPlayer
      ) {
        const used = curState.killzone.objectives.filter(
          (o) => o.transmittedThisTurnPlayer
        ).length;
        return used < 1;
      }
      if (
        curState.turningPoint >= 2 &&
        curState.critOp.id === 'extraction' &&
        obj.id === 'B' &&
        !obj.transmittedThisTurnPlayer
      ) {
        return true;
      }
      if (
        curState.turningPoint >= 2 &&
        curState.critOp.id === 'signal_pulse' &&
        !curState.player.signalPulsedThisTurn &&
        curState.player.score.critVp < 6
      ) {
        return true;
      }
      if (
        curState.critOp.id === 'sequence_code' &&
        !(curState.player.sequenceCodedObjectives ?? []).includes(obj.id) &&
        curState.player.score.critVp < 6
      ) {
        return true;
      }
      return false;
    });

    if (nearObj && !liveActor.template.isBeastOrDrone) {
      const beforeVer = curState.stateVersion;
      curState = performObjectiveMissionAction(curState, liveActor.uid, nearObj.id);
      if (curState.stateVersion !== beforeVer) {
        metrics.objectiveActions += 1;
        curState = resolvePostActionLifecycle(curState, liveActor.uid);
        continue;
      }
    }

    // 2c. Equipment Actions (med stimms, smoke, frag)
    const availEq = (id: EquipmentId) =>
      curState.player.equipment.includes(id) &&
      !curState.player.usedEquipmentIds.includes(id);

    if (availEq('eq_med_stimms') && liveActor.hp <= liveActor.maxHp - 4) {
      const beforeVer = curState.stateVersion;
      curState = performEquipmentAction(
        curState,
        liveActor.uid,
        'eq_med_stimms',
        liveActor.x,
        liveActor.y
      );
      if (curState.stateVersion !== beforeVer) {
        metrics.equipmentActions += 1;
        continue;
      }
    }
    if (availEq('eq_frag_pack')) {
      const fragTarget = enemyOps.find(
        (e) => distPoints(liveActor.x, liveActor.y, e.x, e.y) <= 6.0
      );
      if (fragTarget) {
        const beforeVer = curState.stateVersion;
        curState = performEquipmentAction(
          curState,
          liveActor.uid,
          'eq_frag_pack',
          fragTarget.x,
          fragTarget.y
        );
        if (curState.stateVersion !== beforeVer) {
          metrics.equipmentActions += 1;
          curState = resolvePostActionLifecycle(curState, liveActor.uid);
          if (curState.screen === 'gameover') {
            lifecycleAlreadyAdvanced = true;
            break;
          }
          continue;
        }
      }
    }

    // 2d. Unique Actions
    const unusedUnique = liveActor.template.uniqueActions.find(
      (ua) =>
        ua.apCost <= liveActor.ap &&
        !liveActor.usedOnceTurnActions.includes(ua.id) &&
        !liveActor.usedOnceBattleActions.includes(ua.id)
    );
    if (unusedUnique) {
      let didUnique = false;
      const beforeVer = curState.stateVersion;
      if (unusedUnique.effectType === 'move_storm') {
        const targetSpot = enemyOps[0];
        curState = performUniqueActionImmediate(
          curState,
          liveActor.uid,
          unusedUnique.id,
          Math.max(2, Math.min(curState.killzone.boardWidth - 2, (liveActor.x + targetSpot.x) / 2)),
          Math.max(8, Math.min(curState.killzone.boardHeight - 2, (liveActor.y + targetSpot.y) / 2))
        );
        didUnique = curState.stateVersion !== beforeVer;
      } else if (
        unusedUnique.effectType === 'place_contagion' &&
        curState.zoneTokens.filter((z) => z.owner === 'player' && z.type === 'contagion').length === 0
      ) {
        curState = performUniqueActionImmediate(
          curState,
          liveActor.uid,
          unusedUnique.id,
          11.0,
          15.5
        );
        didUnique = curState.stateVersion !== beforeVer;
      } else if (
        unusedUnique.effectType === 'place_mine' &&
        curState.zoneTokens.filter((z) => z.owner === 'player' && z.type === 'haywire_mine').length === 0
      ) {
        const mx = Math.max(1.5, Math.min(curState.killzone.boardWidth - 1.5, liveActor.x));
        const my = Math.max(1.5, Math.min(curState.killzone.boardHeight - 1.5, liveActor.y - 1.5));
        curState = performUniqueActionImmediate(
          curState,
          liveActor.uid,
          unusedUnique.id,
          mx,
          my
        );
        didUnique = curState.stateVersion !== beforeVer;
      } else if (
        unusedUnique.effectType === 'markerlight' ||
        unusedUnique.effectType === 'scan_enemy'
      ) {
        const targetEnemy = enemyOps.find(
          (e) => distPoints(liveActor.x, liveActor.y, e.x, e.y) <= (unusedUnique.range ?? 18)
        );
        if (targetEnemy) {
          curState = performUniqueActionImmediate(
            curState,
            liveActor.uid,
            unusedUnique.id,
            targetEnemy.x,
            targetEnemy.y,
            targetEnemy.uid
          );
          didUnique = curState.stateVersion !== beforeVer;
        }
      } else if (unusedUnique.effectType === 'heal_ally') {
        const woundedAlly = curState.operatives.find(
          (a) =>
            a.side === 'player' &&
            a.hp > 0 &&
            !a.inReserve &&
            a.hp <= a.maxHp - 3 &&
            edgeDistance(liveActor, a) <= 3.0
        );
        if (woundedAlly) {
          curState = performUniqueActionImmediate(
            curState,
            liveActor.uid,
            unusedUnique.id,
            woundedAlly.x,
            woundedAlly.y,
            woundedAlly.uid
          );
          didUnique = curState.stateVersion !== beforeVer;
        }
      } else if (unusedUnique.effectType === 'buff_ally') {
        curState = performUniqueActionImmediate(
          curState,
          liveActor.uid,
          unusedUnique.id,
          liveActor.x,
          liveActor.y,
          liveActor.uid
        );
        didUnique = curState.stateVersion !== beforeVer;
      }
      if (didUnique) {
        metrics.uniqueActions += 1;
        curState = resolvePostActionLifecycle(curState, liveActor.uid);
        if (curState.screen === 'gameover') {
          lifecycleAlreadyAdvanced = true;
          break;
        }
        continue;
      }
    }

    // 2e. Nearby closed door
    const nearClosedDoor = getNearbyClosedOrOpenDoor(liveActor, curState.killzone);
    if (nearClosedDoor && !nearClosedDoor.isOpen) {
      curState = toggleHatchwayDoor(curState, liveActor.uid, nearClosedDoor.id);
      curState = resolvePostActionLifecycle(curState, liveActor.uid);
      const afterActor = curState.operatives.find((o) => o.uid === liveActor.uid);
      if (curState.screen === 'gameover' || !afterActor || afterActor.hp <= 0) {
        lifecycleAlreadyAdvanced = true;
        break;
      }
      continue;
    }

    // 2f. Climb to 2F Vantage if standing inside a 2-story building on 1F with >= 2 AP and ranged weapon
    const bld = getVantageBuildingAt(liveActor.x, liveActor.y, curState.killzone);
    if (
      bld &&
      getOperativeFloor(liveActor, curState.killzone) === 1 &&
      liveActor.ap >= 2 &&
      liveActor.template.weapons.some((w) => w.type === 'ranged')
    ) {
      const beforeVer = curState.stateVersion;
      curState = switchOperativeBuildingFloor(curState, liveActor.uid, 2);
      if (curState.stateVersion !== beforeVer) {
        metrics.vantageFloorSwitches += 1;
        continue;
      }
    }

    // 2g. Ranged Shooting (+ Blast 2")
    const maxShoots = getEffectiveMaxShoots(liveActor, curState.operatives);
    const rangedWeapons = liveActor.template.weapons.filter((w) => w.type === 'ranged');
    if (rangedWeapons.length > 0 && liveActor.shootCountThisActivation < maxShoots) {
      const candidateShots: {
        weapon: WeaponProfile;
        target: OperativeInstance;
        preview: TargetingPreview;
      }[] = [];

      for (const w of rangedWeapons) {
        for (const t of enemyOps) {
          const preview = evaluateShootingTarget(
            liveActor,
            t,
            w,
            curState.killzone,
            curState.operatives,
            curState.zoneTokens,
            { ignoreHeavyMoveLimit: ignoreHeavy }
          );
          if (preview.valid) {
            candidateShots.push({ weapon: w, target: t, preview });
          }
        }
      }
      candidateShots.sort((a, b) => a.target.hp - b.target.hp);

      if (candidateShots.length > 0) {
        const chosen = candidateShots[0];
        const bestWeapon = chosen.weapon;
        const heavyRule = getHeavyWeaponRuleType(bestWeapon);
        const shotHeavy = Boolean(heavyRule);

        const seq = createShootingSequence(
          liveActor,
          chosen.target,
          bestWeapon,
          chosen.preview,
          curState.player,
          curState.enemy,
          curState.operatives,
          curState.zoneTokens
        );
        const mit = applyPostDefenseMitigation(seq.totalDamage, chosen.target, curState.enemy);
        const stunHit = bestWeapon.rules.includes('stun') && seq.finalCritHits > 0;

        curState = {
          ...curState,
          operatives: curState.operatives.map((o) =>
            o.uid === liveActor.uid
              ? {
                  ...o,
                  ap: o.ap - 1,
                  shootCountThisActivation: o.shootCountThisActivation + 1,
                  hasShotHeavyThisActivation: o.hasShotHeavyThisActivation || shotHeavy,
                  heavyShotRuleThisActivation: heavyRule ?? o.heavyShotRuleThisActivation ?? null,
                  actionsPerformedThisTurn: recordOperativeTurnAction(o, 'shoot'),
                }
              : o.uid === chosen.target.uid && seq.ironHaloSaved > 0
              ? { ...o, ironHaloUsed: true }
              : o
          ),
        };
        curState = applyDamageToOperative(
          curState,
          chosen.target.uid,
          mit.finalDmg,
          liveActor.uid,
          stunHit,
          {
            isCritOrDevastatingOnly: (seq.riledEligibleNormalDamage ?? 0) === 0,
            allowAutoRiledIgnore:
              (seq.riledEligibleNormalDamage ?? 0) > 0 && mit.finalDmg >= 4,
          }
        ).nextState;

        if (bestWeapon.rules.includes('blast_2') || bestWeapon.rules.includes('torrent_2')) {
          curState = resolveBlastOrTorrentSecondariesImmediate(
            curState,
            liveActor.uid,
            chosen.target.uid,
            bestWeapon,
            { ignoreHeavyMoveLimit: ignoreHeavy }
          );
        }

        metrics.shotsFired += 1;
        curState = resolvePostActionLifecycle(curState, liveActor.uid);
        if (curState.screen === 'gameover') {
          lifecycleAlreadyAdvanced = true;
          break;
        }
        continue;
      }
    }

    if (liveActor.hasShotHeavyThisActivation && !ignoreHeavy) {
      break;
    }

    let extraBase = 0;
    if (
      curState.player.activePloys.includes('ploy_accelerant') &&
      (liveActor.template.sprite === 'adm_ruststalker' ||
        liveActor.template.sprite === 'adm_infiltrator')
    ) {
      extraBase += 1;
    }
    if (
      liveActor.template.passives.some((p) => p.id === 'gear_nobz_warboss_pole') &&
      liveActor.template.sprite.startsWith('nob_') &&
      !isGrotOperative(liveActor)
    ) {
      extraBase += 0.5;
    }

    // 2h. Charge
    if (
      !liveActor.hasMovedThisActivation &&
      !liveActor.hasDashedThisActivation &&
      !liveActor.hasChargedThisTurn
    ) {
      const chargeExtra =
        extraBase +
        (curState.player.selectedSubOptionId === 'nobz_waaagh_bash' ? 0.5 : 0) +
        (curState.player.activePloys.includes('ploy_savage_fury') ? 1 : 0);
      let charged = false;
      for (const eTarget of [...enemyOps].sort(
        (a, b) =>
          distPoints(liveActor.x, liveActor.y, a.x, a.y) -
          distPoints(liveActor.x, liveActor.y, b.x, b.y)
      )) {
        const angle = Math.atan2(liveActor.y - eTarget.y, liveActor.x - eTarget.x);
        const stopDist =
          getBaseRadiusInches(liveActor.template.baseSize) +
          getBaseRadiusInches(eTarget.template.baseSize) +
          0.55;
        const cx = eTarget.x + Math.cos(angle) * stopDist;
        const cy = eTarget.y + Math.sin(angle) * stopDist;
        const prev = computeFreeMovePreview(
          liveActor,
          cx,
          cy,
          'charge',
          curState.killzone,
          curState.operatives,
          curState.zoneTokens,
          chargeExtra,
          curState.player.equipment,
          getOperativeFloor(eTarget, curState.killzone),
          ignoreInjured
        );
        if (prev.valid) {
          const chargeBudget = getEffectiveMoveStat(liveActor, ignoreInjured) + 2 + chargeExtra;
          curState = {
            ...curState,
            operatives: curState.operatives.map((o) =>
              o.uid === liveActor.uid
                ? {
                    ...o,
                    x: prev.destX,
                    y: prev.destY,
                    elevation: prev.destElevation,
                    ap: o.ap - 1,
                    onGuard: false,
                    hasChargedThisTurn: true,
                    actionsPerformedThisTurn: recordOperativeTurnAction(o, 'charge'),
                    chargeRemainingInches: Math.max(
                      0,
                      Math.round((chargeBudget - prev.totalInches) * 10) / 10
                    ),
                  }
                : o
            ),
          };
          curState = checkTriggersAfterMoveOrDoor(curState, liveActor.uid);
          curState = resolvePostActionLifecycle(curState, liveActor.uid);
          charged = true;
          break;
        }
      }
      if (charged) {
        const afterActor = curState.operatives.find((o) => o.uid === liveActor.uid);
        if (
          curState.screen === 'gameover' ||
          !afterActor ||
          afterActor.hp <= 0 ||
          afterActor.activatedThisTurn
        ) {
          lifecycleAlreadyAdvanced = true;
          break;
        }
        continue;
      }
    }

    // 2i. Reposition Move toward objective / closed door
    if (!liveActor.hasMovedThisActivation && !liveActor.hasChargedThisTurn) {
      let goalX = 11.0;
      let goalY = 15.0;
      const closedDoor = curState.killzone.terrains.find(
        (t) => t.trait === 'door' && !t.isOpen && t.y > 16
      );
      if (closedDoor && liveActor.y > 20.5 && !liveActor.template.canBreachWalls) {
        goalX = closedDoor.x + closedDoor.width / 2;
        goalY = closedDoor.y + closedDoor.height + 0.9;
      } else {
        const sortedObjs = [...curState.killzone.objectives].sort((a, b) => {
          const ctrlA =
            getObjectiveControlInfo(a, curState.operatives, curState.critOp.id)
              .controlledBy === 'player'
              ? 4
              : 0;
          const ctrlB =
            getObjectiveControlInfo(b, curState.operatives, curState.critOp.id)
              .controlledBy === 'player'
              ? 4
              : 0;
          return (
            distPoints(liveActor.x, liveActor.y, a.x, a.y) +
            ctrlA -
            (distPoints(liveActor.x, liveActor.y, b.x, b.y) + ctrlB)
          );
        });
        if (sortedObjs[0]) {
          goalX = sortedObjs[0].x;
          goalY = sortedObjs[0].y + 0.8;
        }
      }

      const dx = goalX - liveActor.x;
      const dy = goalY - liveActor.y;
      const totalD = Math.hypot(dx, dy);
      if (totalD > 0.6) {
        let moved = false;
        const ratios = [1.0, 0.82, 0.65, 0.45];
        const angleOffsets = [0, 0.35, -0.35, 0.7, -0.7];
        const effMove = getEffectiveMoveStat(liveActor, ignoreInjured) + extraBase;
        for (const rat of ratios) {
          if (moved) break;
          const stepLen = Math.min(Math.max(0.8, effMove - 0.2), totalD) * rat;
          const baseAng = Math.atan2(dy, dx);
          for (const ao of angleOffsets) {
            const tx = liveActor.x + Math.cos(baseAng + ao) * stepLen;
            const ty = liveActor.y + Math.sin(baseAng + ao) * stepLen;
            const prev = computeFreeMovePreview(
              liveActor,
              tx,
              ty,
              'move',
              curState.killzone,
              curState.operatives,
              curState.zoneTokens,
              extraBase,
              curState.player.equipment,
              1,
              ignoreInjured
            );
            if (prev.valid) {
              curState = {
                ...curState,
                operatives: curState.operatives.map((o) =>
                  o.uid === liveActor.uid
                    ? {
                        ...o,
                        x: prev.destX,
                        y: prev.destY,
                        elevation: prev.destElevation,
                        ap: o.ap - 1,
                        onGuard: false,
                        hasMovedThisActivation: true,
                        actionsPerformedThisTurn: recordOperativeTurnAction(o, 'move'),
                      }
                    : o
                ),
              };
              curState = checkTriggersAfterMoveOrDoor(curState, liveActor.uid);
              curState = resolvePostActionLifecycle(curState, liveActor.uid);
              moved = true;
              break;
            }
          }
        }
        if (moved) {
          const afterActor = curState.operatives.find((o) => o.uid === liveActor.uid);
          if (
            curState.screen === 'gameover' ||
            !afterActor ||
            afterActor.hp <= 0 ||
            afterActor.activatedThisTurn
          ) {
            lifecycleAlreadyAdvanced = true;
            break;
          }
          continue;
        }
      }
    }

    // 2j. Dash
    if (!liveActor.hasDashedThisActivation && !liveActor.hasChargedThisTurn) {
      const targetObj = curState.killzone.objectives[1] || curState.killzone.objectives[0];
      const ang = Math.atan2(targetObj.y - liveActor.y, targetObj.x - liveActor.x);
      const tx = liveActor.x + Math.cos(ang) * 2.5;
      const ty = liveActor.y + Math.sin(ang) * 2.5;
      if (
        isValidStandingSpot(tx, ty, liveActor, curState.killzone, curState.operatives, false).ok
      ) {
        const prev = computeFreeMovePreview(
          liveActor,
          tx,
          ty,
          'dash',
          curState.killzone,
          curState.operatives,
          curState.zoneTokens,
          extraBase,
          curState.player.equipment,
          1,
          ignoreInjured,
          ignoreHeavy
        );
        if (prev.valid) {
          curState = {
            ...curState,
            operatives: curState.operatives.map((o) =>
              o.uid === liveActor.uid
                ? {
                    ...o,
                    x: prev.destX,
                    y: prev.destY,
                    elevation: prev.destElevation,
                    ap: o.ap - 1,
                    onGuard: false,
                    hasDashedThisActivation: true,
                    actionsPerformedThisTurn: recordOperativeTurnAction(o, 'dash'),
                  }
                : o
            ),
          };
          curState = checkTriggersAfterMoveOrDoor(curState, liveActor.uid);
          curState = resolvePostActionLifecycle(curState, liveActor.uid);
          const afterActor = curState.operatives.find((o) => o.uid === liveActor.uid);
          if (
            curState.screen === 'gameover' ||
            !afterActor ||
            afterActor.hp <= 0 ||
            afterActor.activatedThisTurn
          ) {
            lifecycleAlreadyAdvanced = true;
            break;
          }
          continue;
        }
      }
    }

    break;
  }

  if (lifecycleAlreadyAdvanced || curState.screen === 'gameover' || curState.phase !== 'firefight') {
    return curState;
  }

  return advanceTurnAfterActivation(curState, actor.uid);
}

export function simulateFullBattle(
  initialState: GameState,
  options: HeadlessSimOptions
): HeadlessSimResult {
  const maxSteps = options.maxSteps ?? 240;
  const metrics: HeadlessSimMetrics = {
    steps: 0,
    activations: 0,
    counteracts: 0,
    reserveMaterialisations: 0,
    turningPointsPlayed: 1,
    ploysCast: 0,
    shotsFired: 0,
    meleesFought: 0,
    objectiveActions: 0,
    equipmentActions: 0,
    uniqueActions: 0,
    vantageFloorSwitches: 0,
  };

  return withSeededRandom(options.seed, () => {
    let state = initialState;
    const tag = `${state.player.roster.id}_vs_${state.enemy.roster.id}@${state.killzone.id}/${state.critOp.id}`;

    assertBattleStateInvariants(state, `${tag}#init`);

    while (state.screen !== 'gameover' && metrics.steps < maxSteps) {
      metrics.steps += 1;
      const stepLabel = `${tag}#step${metrics.steps}(TP${state.turningPoint}/${state.phase}/${state.activeTurnSide})`;
      const prevVersion = state.stateVersion;
      const prevPhase = state.phase;
      const prevTp = state.turningPoint;

      if (state.phase === 'deployment') {
        if (options.cycleDeploymentPreset && (state.deploymentPresetIndex ?? 0) === 0) {
          state = cycleDeploymentFormation(state, 'player');
          assertBattleStateInvariants(state, `${stepLabel}:cycleDeploy`);
        }
        state = confirmDeploymentPhase(state);
        if (state.phase === 'deployment' && state.deployingSide === 'enemy') {
          state = confirmDeploymentPhase(state);
        }
      } else if (state.phase === 'strategy') {
        if (!state.strategyInfo.rolled) {
          state = rollInitiativeDice(state, false);
        }
        if (!state.strategyInfo.decided) {
          state = confirmInitiativeChoice(
            state,
            state.strategyInfo.winnerSide || 'player'
          );
        }
        // Cast up to 2 distinct player strategy ploys when CP permits
        const stratPloys = state.player.roster.ploys.filter((p) => p.type === 'strategy');
        let castHere = 0;
        for (const strat of stratPloys) {
          if (castHere >= 2) break;
          if (
            state.player.cp >= strat.cpCost &&
            !state.player.activePloys.includes(strat.id) &&
            strat.id !== 'ploy_nobz_get_stuck_in'
          ) {
            const beforeCount = state.player.activePloys.length;
            state = activateOrTogglePloy(state, strat, 'player');
            if (state.player.activePloys.length > beforeCount) {
              castHere += 1;
              metrics.ploysCast += 1;
            }
          }
        }
        state = commitStrategyPhaseToFirefight(state);
      } else if (state.phase === 'firefight') {
        if (state.shootingModal || state.meleeModal) {
          state = resolvePendingInteractiveModals(state, metrics);
        } else if (state.activeTurnSide === 'enemy') {
          const prevMat = state.enemy.materialisedThisTurn ?? 0;
          const wasCounteract = state.isCounteractWindow;
          state = executeSingleAiActivation(state, Boolean(options.interactiveEnemyCombat));
          if ((state.enemy.materialisedThisTurn ?? 0) > prevMat) {
            metrics.reserveMaterialisations +=
              (state.enemy.materialisedThisTurn ?? 0) - prevMat;
          }
          if (wasCounteract) {
            metrics.counteracts += 1;
          } else {
            metrics.activations += 1;
          }
          if (state.shootingModal || state.meleeModal) {
            state = resolvePendingInteractiveModals(state, metrics);
          }
        } else {
          state = executeHeadlessPlayerActivation(state, metrics);
        }
      } else {
        throw new Error(`[SoakInvariant] ${stepLabel}: unexpected phase "${state.phase}" while screen="${state.screen}"`);
      }

      if (state.turningPoint > metrics.turningPointsPlayed) {
        metrics.turningPointsPlayed = state.turningPoint;
      }

      assertBattleStateInvariants(state, stepLabel);
      options.onStep?.(state, metrics.steps);

      if (
        state.screen !== 'gameover' &&
        state.stateVersion === prevVersion &&
        state.phase === prevPhase &&
        state.turningPoint === prevTp
      ) {
        throw new Error(
          `[SoakInvariant] ${stepLabel}: stall detected (stateVersion=${state.stateVersion} unchanged, no phase/TP/gameover transition)`
        );
      }
    }

    if (state.screen !== 'gameover') {
      throw new Error(
        `[SoakInvariant] ${tag}: match failed to terminate within ${maxSteps} steps (stuck at TP=${state.turningPoint}, phase=${state.phase}, activeTurnSide=${state.activeTurnSide})`
      );
    }

    const playerVp = getTotalVp(state.player);
    const enemyVp = getTotalVp(state.enemy);
    const outcome: 'win' | 'loss' | 'draw' =
      playerVp > enemyVp ? 'win' : playerVp < enemyVp ? 'loss' : 'draw';
    const enemyKills = state.operatives.filter((o) => o.side === 'enemy' && o.hp <= 0).length;
    const playerKills = state.operatives.filter((o) => o.side === 'player' && o.hp <= 0).length;

    return {
      finalState: state,
      metrics,
      playerVp,
      enemyVp,
      outcome,
      enemyKills,
      playerKills,
    };
  });
}
