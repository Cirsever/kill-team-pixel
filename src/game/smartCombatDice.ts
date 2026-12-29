import type {
  GameState,
  MeleeDuelState,
  OperativeInstance,
  ShootingResolutionState,
  TeamRuntimeState,
  TeamSide,
} from '../types/game';
import { isNobzGrot, isNonGrotNob } from '../engine/combat';
import { getCombinedPloysForRoster } from '../data/tactics';

export type ShootingDecisionAction =
  | 'auto_confirm_lock'
  | 'auto_roll_attack'
  | 'pause_for_attacker'
  | 'auto_roll_defense'
  | 'pause_for_defender'
  | 'auto_apply_damage'
  | 'idle';

export interface ShootingDecisionStep {
  action: ShootingDecisionAction;
  delayMs: number;
  pauseReason?: string;
}

export type MeleeDecisionAction =
  | 'auto_confirm_lock'
  | 'auto_roll_attacker'
  | 'auto_roll_defender'
  | 'pause_for_resolution'
  | 'auto_close_finished'
  | 'idle';

export interface MeleeDecisionStep {
  action: MeleeDecisionAction;
  delayMs: number;
  pauseReason?: string;
}

export interface CombatDecisionOptions {
  holdForManualConfirm?: boolean;
}

/**
 * Pure helper determining whether a given team side is controlled by a local human player.
 * - 'pvp' (same-screen hotseat): both 'player' and 'enemy' are human-controlled.
 * - 'online_pvp': only the side matching state.onlineRole (defaulting to 'player') is local human.
 * - 'pve': only 'player' is human-controlled ('enemy' is AI).
 */
export function isSideHumanControlled(state: GameState, side: TeamSide): boolean {
  if (state.mode === 'pvp') return true;
  if (state.mode === 'online_pvp') {
    return side === (state.onlineRole ?? 'player');
  }
  return side === 'player';
}

function getTeamForSide(state: GameState, side: TeamSide): TeamRuntimeState {
  return side === 'enemy' ? state.enemy : state.player;
}

function hasAffordableUncastFirefightPloy(
  team: TeamRuntimeState,
  ployId: string
): boolean {
  if (team.activePloys.includes(ployId)) return false;
  const ploys = getCombinedPloysForRoster(team.roster.ploys);
  const ploy = ploys.find((p) => p.type === 'firefight' && p.id === ployId);
  if (!ploy) return false;
  return team.cp >= ploy.cpCost;
}

function canOfferNobzFlipOrRile(
  op: OperativeInstance,
  isHuman: boolean
): boolean {
  return (
    isHuman &&
    isNonGrotNob(op) &&
    (op.order === 'conceal' || (op.riledTokens ?? 0) < 1)
  );
}

/**
 * Evaluates the current shooting sequence and determines whether the duel dock should
 * auto-advance immediately or pause because the human player has a real tactical decision
 * or an active dice modification result awaiting explicit confirmation.
 */
export function evaluateShootingDecisionStep(
  state: GameState,
  seq: ShootingResolutionState,
  opts?: CombatDecisionOptions
): ShootingDecisionStep {
  const attacker = state.operatives.find((o) => o.uid === seq.attackerId);
  const defender = state.operatives.find((o) => o.uid === seq.defenderId);
  if (!attacker || !defender) {
    return { action: 'idle', delayMs: 0 };
  }

  const attackerIsHuman = isSideHumanControlled(state, attacker.side);
  const defenderIsHuman = isSideHumanControlled(state, defender.side);
  const atkTeam = getTeamForSide(state, attacker.side);
  const defTeam = getTeamForSide(state, defender.side);

  // Step 1: Preview -> auto-lock target & spend AP immediately
  if (seq.stage === 'confirm_target') {
    if (state.mode === 'online_pvp' && !attackerIsHuman) {
      return { action: 'idle', delayMs: 0 };
    }
    if ((attackerIsHuman || defenderIsHuman) && opts?.holdForManualConfirm) {
      return {
        action: attackerIsHuman ? 'pause_for_attacker' : 'pause_for_defender',
        delayMs: 0,
        pauseReason: '计谋指令待确认',
      };
    }
    return { action: 'auto_confirm_lock', delayMs: 80 };
  }

  // Step 2: Pre-attack roll -> pause ONLY if human Nobz has a pre-roll flip/Riled choice
  if (seq.stage === 'roll_attack') {
    if (state.mode === 'online_pvp' && !attackerIsHuman) {
      return { action: 'idle', delayMs: 0 };
    }
    if (canOfferNobzFlipOrRile(attacker, attackerIsHuman)) {
      return {
        action: 'pause_for_attacker',
        delayMs: 0,
        pauseReason: '可切换交战或获取激怒标记',
      };
    }
    return { action: 'auto_roll_attack', delayMs: 120 };
  }

  // Step 3: Post-attack roll / Pre-defense roll
  if (seq.stage === 'roll_defense') {
    // NEVER auto-skip after human reroll / Lucky Grot / active dice modification
    if (
      attackerIsHuman &&
      (seq.attackerRerolled || seq.luckyGrotUsedAtk || opts?.holdForManualConfirm)
    ) {
      return {
        action: 'pause_for_attacker',
        delayMs: 0,
        pauseReason: '重投结果待确认',
      };
    }

    const hasFailedAttackDie = seq.attackDice.some((d) => d.status === 'fail');
    const atkCrits = seq.attackDice.filter((d) => d.status === 'crit').length;
    const atkNormals = seq.attackDice.filter((d) => d.status === 'normal').length;

    if (attackerIsHuman) {
      const canRerollAttack =
        !seq.attackerRerolled &&
        hasFailedAttackDie &&
        (atkTeam.cp >= 1 || atkTeam.freeRerollAvailable);

      const canTriggerLuckyGrotAtk =
        isNobzGrot(attacker) &&
        !seq.luckyGrotUsedAtk &&
        !seq.attackerRerolled &&
        hasFailedAttackDie &&
        hasAffordableUncastFirefightPloy(atkTeam, 'ploy_nobz_lucky_grot');

      const canCastFocusedFire =
        defender.markerlights > 0 &&
        atkCrits > 0 &&
        hasAffordableUncastFirefightPloy(atkTeam, 'ploy_focused_fire');

      if (canRerollAttack || canTriggerLuckyGrotAtk || canCastFocusedFire) {
        return {
          action: 'pause_for_attacker',
          delayMs: 0,
          pauseReason: '可重投或发动计谋',
        };
      }
    }

    if (defenderIsHuman) {
      if (opts?.holdForManualConfirm) {
        return {
          action: 'pause_for_defender',
          delayMs: 0,
          pauseReason: '防御反应待确认',
        };
      }

      const canOfferDefenderNobzFlip = canOfferNobzFlipOrRile(defender, true);
      const canCastTranshuman =
        atkCrits > 0 &&
        hasAffordableUncastFirefightPloy(defTeam, 'ploy_transhuman');
      const canCastJustAScratch =
        atkNormals > 0 &&
        hasAffordableUncastFirefightPloy(defTeam, 'ploy_just_a_scratch');

      if (
        canOfferDefenderNobzFlip ||
        canCastTranshuman ||
        canCastJustAScratch
      ) {
        return {
          action: 'pause_for_defender',
          delayMs: 0,
          pauseReason: '可发动防御反应或减伤计谋',
        };
      }
    }

    if (state.mode === 'online_pvp' && !attackerIsHuman) {
      return { action: 'idle', delayMs: 0 };
    }

    return { action: 'auto_roll_defense', delayMs: 360 };
  }

  // Step 4: Defense rolled & damage previewed -> pause on any human reroll/mitigation confirmation OR remaining reaction
  if (seq.stage === 'settled') {
    if (
      defenderIsHuman &&
      (seq.defenderRerolled ||
        seq.luckyGrotUsedDef ||
        seq.riledSpentInAction ||
        opts?.holdForManualConfirm)
    ) {
      return {
        action: 'pause_for_defender',
        delayMs: 0,
        pauseReason: '重投/减伤结果待确认',
      };
    }

    if (attackerIsHuman && opts?.holdForManualConfirm) {
      return {
        action: 'pause_for_attacker',
        delayMs: 0,
        pauseReason: '重投结果待确认',
      };
    }

    const netDamageAfterDr = Math.max(
      0,
      seq.totalDamage - seq.drSavedDamage - (seq.riledIgnoredDamage ?? 0)
    );
    const hasFailedDefenseDie = seq.defenseDice.some(
      (d) => d.status === 'fail'
    );
    const eligibleRiledNormal = Math.max(
      0,
      Math.min(
        seq.totalDamage - seq.drSavedDamage,
        seq.riledEligibleNormalDamage ?? 0
      )
    );

    if (defenderIsHuman && netDamageAfterDr > 0) {
      const canRerollDefense =
        !seq.defenderRerolled &&
        hasFailedDefenseDie &&
        (defTeam.cp >= 1 || defTeam.freeRerollAvailable);

      const canTriggerLuckyGrotDef =
        isNobzGrot(defender) &&
        !seq.luckyGrotUsedDef &&
        !seq.defenderRerolled &&
        hasFailedDefenseDie &&
        hasAffordableUncastFirefightPloy(defTeam, 'ploy_nobz_lucky_grot');

      const canUseRiledIgnore =
        isNonGrotNob(defender) &&
        defender.order === 'engage' &&
        ((defender.riledTokens ?? 0) > 0 || Boolean(seq.riledAvailableAtStart)) &&
        !seq.riledSpentInAction &&
        !seq.riledGainedInAction &&
        eligibleRiledNormal > 0;

      const canUseUpForAScrap =
        !seq.upForAScrapUsed &&
        isNonGrotNob(defender) &&
        defender.order === 'engage' &&
        defender.hp - netDamageAfterDr > 0 &&
        seq.targeting.distanceInches <= 2.05 &&
        hasAffordableUncastFirefightPloy(defTeam, 'ploy_nobz_up_for_a_scrap');

      const canCastPostMitigationPloy =
        (seq.finalNormalHits > 0 &&
          hasAffordableUncastFirefightPloy(defTeam, 'ploy_just_a_scratch')) ||
        (seq.finalCritHits > 0 &&
          hasAffordableUncastFirefightPloy(defTeam, 'ploy_transhuman'));

      if (
        canRerollDefense ||
        canTriggerLuckyGrotDef ||
        canUseRiledIgnore ||
        canUseUpForAScrap ||
        canCastPostMitigationPloy
      ) {
        return {
          action: 'pause_for_defender',
          delayMs: 0,
          pauseReason: '可重投防骰或减伤',
        };
      }
    }

    if (state.mode === 'online_pvp' && !defenderIsHuman && !attackerIsHuman) {
      return { action: 'idle', delayMs: 0 };
    }

    return { action: 'auto_apply_damage', delayMs: 520 };
  }

  return { action: 'idle', delayMs: 0 };
}

/**
 * Evaluates the current melee duel and determines whether to auto-advance through
 * lock/rolls or pause at the core alternating strike/parry resolution stage or
 * after an active dice modification awaiting confirmation.
 */
export function evaluateMeleeDecisionStep(
  state: GameState,
  duel: MeleeDuelState,
  opts?: CombatDecisionOptions
): MeleeDecisionStep {
  const attacker = state.operatives.find((o) => o.uid === duel.attackerId);
  const defender = state.operatives.find((o) => o.uid === duel.defenderId);
  if (!attacker || !defender) {
    return { action: 'idle', delayMs: 0 };
  }

  const attackerIsHuman = isSideHumanControlled(state, attacker.side);
  const defenderIsHuman = isSideHumanControlled(state, defender.side);
  const atkTeam = getTeamForSide(state, attacker.side);

  if (duel.finished) {
    if (state.mode === 'online_pvp' && !attackerIsHuman && !defenderIsHuman) {
      return { action: 'idle', delayMs: 0 };
    }
    return { action: 'auto_close_finished', delayMs: 620 };
  }

  if (duel.stage === 'confirm_target') {
    if (state.mode === 'online_pvp' && !attackerIsHuman) {
      return { action: 'idle', delayMs: 0 };
    }
    if ((attackerIsHuman || defenderIsHuman) && opts?.holdForManualConfirm) {
      return {
        action: 'pause_for_resolution',
        delayMs: 0,
        pauseReason: '战术指令待确认',
      };
    }
    return { action: 'auto_confirm_lock', delayMs: 80 };
  }

  if (duel.stage === 'roll_attacker') {
    if (state.mode === 'online_pvp' && !attackerIsHuman) {
      return { action: 'idle', delayMs: 0 };
    }
    if (canOfferNobzFlipOrRile(attacker, attackerIsHuman)) {
      return {
        action: 'pause_for_resolution',
        delayMs: 0,
        pauseReason: '可切换交战或获取激怒标记',
      };
    }
    if (attackerIsHuman && opts?.holdForManualConfirm) {
      return {
        action: 'pause_for_resolution',
        delayMs: 0,
        pauseReason: '战术指令待确认',
      };
    }
    return { action: 'auto_roll_attacker', delayMs: 120 };
  }

  if (duel.stage === 'roll_defender') {
    if (
      (attackerIsHuman && duel.luckyGrotUsedAtk) ||
      opts?.holdForManualConfirm
    ) {
      return {
        action: 'pause_for_resolution',
        delayMs: 0,
        pauseReason: '改骰结果待确认',
      };
    }

    const canTriggerLuckyGrotAtk =
      attackerIsHuman &&
      isNobzGrot(attacker) &&
      !duel.luckyGrotUsedAtk &&
      duel.attackerRawRolls.some((d) => d.status === 'fail') &&
      hasAffordableUncastFirefightPloy(atkTeam, 'ploy_nobz_lucky_grot');

    const canOfferDefenderNobzFlip = canOfferNobzFlipOrRile(
      defender,
      defenderIsHuman
    );

    if (canTriggerLuckyGrotAtk || canOfferDefenderNobzFlip) {
      return {
        action: 'pause_for_resolution',
        delayMs: 0,
        pauseReason: '可触发屁精改骰或激怒反应',
      };
    }

    if (state.mode === 'online_pvp' && !attackerIsHuman && !defenderIsHuman) {
      return { action: 'idle', delayMs: 0 };
    }

    return { action: 'auto_roll_defender', delayMs: 180 };
  }

  if (duel.stage === 'duel') {
    return { action: 'pause_for_resolution', delayMs: 0 };
  }

  return { action: 'idle', delayMs: 0 };
}
