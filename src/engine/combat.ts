import type {
  BattlefieldZoneToken,
  MeleeDuelState,
  OperativeInstance,
  RolledDie,
  ShootingResolutionState,
  TargetingPreview,
  TeamRuntimeState,
  WeaponProfile,
} from '../types/game';
import { edgeDistance, isPointInContagion, isPointInStorm } from './geometry';

let dieSeq = 1;
function nextDieId(): string {
  return `d_${dieSeq++}`;
}

export function rollD6(): number {
  return Math.floor(Math.random() * 6) + 1;
}

export function inspectWeaponPoolExpectation(
  attacker: OperativeInstance,
  defender: OperativeInstance,
  weapon: WeaponProfile,
  attackerTeam: TeamRuntimeState,
  defenderTeam: TeamRuntimeState,
  allOperatives: OperativeInstance[],
  zoneTokens: BattlefieldZoneToken[],
  targeting?: TargetingPreview
): {
  numAttacks: number;
  hitTarget: number;
  critTarget: number;
  hasAccurate: boolean;
  accurateCount: number;
  modifiers: string[];
} {
  const modifiers: string[] = [];
  const inFriendlyStorm = isPointInStorm(attacker.x, attacker.y, attacker.side, zoneTokens);
  const inEnemyStorm = isPointInStorm(attacker.x, attacker.y, defender.side, zoneTokens);

  let numAttacks = weapon.attacks;
  if (
    weapon.type === 'melee' &&
    attackerTeam.roster.id === 'sw_strike_pack' &&
    attacker.hasChargedThisTurn
  ) {
    numAttacks += 1;
    modifiers.push('🪓 鲁斯之子冲锋狂怒：攻击骰 +1 颗');
  }

  if (
    weapon.type === 'melee' &&
    attacker.template.sprite.startsWith('lotd_') &&
    (attacker.pyromortisBoost ?? 0) >= 4
  ) {
    numAttacks = Math.min(5, numAttacks + 1);
    modifiers.push('🔥 亡火 4 级沸腾：近战攻击骰 +1 颗（上限5）');
  }

  if (
    weapon.type === 'melee' &&
    attacker.template.sprite.startsWith('nob_') &&
    !attacker.template.templateId.includes('grot') &&
    (attacker.riledTokens ?? 0) > 0 &&
    attacker.order === 'engage'
  ) {
    modifiers.push('😡 激怒标记 (Riled)：劈砍时可消耗追加 +1D3 伤害，受普通击打时可消耗投 1D6 免伤');
  }

  if (
    weapon.type === 'melee' &&
    inEnemyStorm &&
    defenderTeam.activePloys.includes('ploy_storms_bite')
  ) {
    numAttacks = Math.max(2, numAttacks - 1);
    modifiers.push('❄️ 敌方刺骨寒风：攻击骰 -1 颗');
  }

  let hitTarget = weapon.hit;
  const isLotdAttacker = attacker.template.sprite.startsWith('lotd_');
  if (
    attacker.hp < attacker.maxHp / 2 &&
    !isLotdAttacker &&
    !attackerTeam.activePloys.includes('ploy_and_they_shall_know')
  ) {
    hitTarget = Math.min(6, hitTarget + 1);
    modifiers.push(`🩸 重伤惩罚：命中需求恶化至 ${hitTarget}+`);
  }

  const nearPlagueContagion =
    defenderTeam.activePloys.includes('ploy_contagion') &&
    edgeDistance(attacker, defender) <= 3.05;
  const inEnemyContagionCloud = isPointInContagion(
    attacker.x,
    attacker.y,
    zoneTokens,
    defender.side
  );
  const nearRadVanguard =
    weapon.type === 'melee' &&
    defender.template.passives.some((p) => p.id === 'rad_saturation') &&
    edgeDistance(attacker, defender) <= 2.05;

  if (nearPlagueContagion || inEnemyContagionCloud || nearRadVanguard) {
    hitTarget = Math.min(6, hitTarget + 1);
    modifiers.push(`☣️ 毒雾/辐射光环侵蚀：命中需求恶化至 ${hitTarget}+`);
  }

  if (weapon.type === 'melee') {
    const defFloor = defender.elevation ?? 1;
    const supporters = allOperatives.filter((ally) => {
      if (
        ally.hp <= 0 ||
        ally.inReserve ||
        ally.side !== attacker.side ||
        ally.uid === attacker.uid ||
        (ally.elevation ?? 1) !== defFloor ||
        edgeDistance(ally, defender) > 1.05
      ) {
        return false;
      }
      // KT3E Combat Support: ally must NOT be within control range of another enemy operative
      const lockedByOtherEnemy = allOperatives.some(
        (otherEnemy) =>
          otherEnemy.hp > 0 &&
          !otherEnemy.inReserve &&
          otherEnemy.side !== attacker.side &&
          otherEnemy.uid !== defender.uid &&
          (otherEnemy.elevation ?? 1) === (ally.elevation ?? 1) &&
          edgeDistance(ally, otherEnemy) <= 1.05
      );
      return !lockedByOtherEnemy;
    });
    if (supporters.length > 0) {
      hitTarget = Math.max(2, hitTarget - supporters.length);
      modifiers.push(
        `🐺 近战夹击支援 (${supporters.length}名友军)：命中强化至 ${hitTarget}+`
      );
    }
  }

  if (weapon.type === 'ranged' && defender.markerlights >= 2) {
    hitTarget = Math.max(2, hitTarget - 1);
    modifiers.push(`🎯 2层标记光束制导：命中强化至 ${hitTarget}+`);
  }

  // Official Bosspoles: Nobz weapon Hit stat cannot be worse than 5+
  if (
    attacker.template.passives.some((p) => p.id === 'gear_nobz_bosspole') &&
    !attacker.template.templateId.includes('grot') &&
    hitTarget > 5
  ) {
    hitTarget = 5;
    modifiers.push('🚩 老大战旗 (Bosspoles)：命中下限锁定为 5+');
  }

  let critTarget = 6;
  const defenderArmouredUp = defender.template.passives.some(
    (p) => p.id === 'nob_armoured_up'
  );
  if (defenderArmouredUp) {
    modifiers.push('🛡️ 浑身铁板甲 (Armoured Up)：低于 6 点无法升格为暴击');
  } else if (weapon.rules.includes('lethal_5')) {
    critTarget = 5;
    modifiers.push('💥 致命 5+：投出 5 或 6 均为暴击');
  } else if (
    weapon.type === 'ranged' &&
    attacker.template.sprite.startsWith('lotd_') &&
    (attacker.pyromortisBoost ?? 1) >= defender.template.apl
  ) {
    critTarget = 5;
    modifiers.push(`🔥 咒缚亡火 ${attacker.pyromortisBoost ?? 1} 级：对 ${defender.template.apl} APL 敌军获【致命 5+】`);
  } else if (
    inFriendlyStorm &&
    weapon.type === 'melee' &&
    (attacker.template.sprite.startsWith('sw_') || weapon.id.includes('blade'))
  ) {
    critTarget = 5;
    modifiers.push('❄️ 元素风暴寒霜淬刃：近战暴击强化为 5+');
  }

  const accurateCount = Math.min(
    2,
    (weapon.rules.includes('accurate_1') ? 1 : 0) + (targeting?.vantageBonus ? 1 : 0)
  );
  const hasAccurate = accurateCount > 0;
  if (accurateCount > 0) {
    modifiers.push(
      `🎯 精准 ${accurateCount}（武器/高台俯射）：${accurateCount} 颗攻击骰直接保底普通成功（少投${accurateCount}颗）`
    );
  }

  if (weapon.type === 'ranged' && targeting?.obscured) {
    modifiers.push('🌫️ 目标受【遮蔽 Obscured】：暴击将降为普通命中，并丢弃 1 颗成功骰');
  }

  return { numAttacks, hitTarget, critTarget, hasAccurate, accurateCount, modifiers };
}

export function isNonGrotNob(op: OperativeInstance): boolean {
  return (
    op.template.sprite.startsWith('nob_') &&
    !op.template.templateId.includes('grot')
  );
}

export function isNobzGrot(op: OperativeInstance): boolean {
  return (
    op.template.sprite.startsWith('nob_') &&
    op.template.templateId.includes('grot')
  );
}

export function rollD3(): number {
  return Math.floor(Math.random() * 3) + 1;
}

export function rollWeaponAttackPool(
  attacker: OperativeInstance,
  defender: OperativeInstance,
  weapon: WeaponProfile,
  attackerTeam: TeamRuntimeState,
  defenderTeam: TeamRuntimeState,
  allOperatives: OperativeInstance[],
  zoneTokens: BattlefieldZoneToken[],
  targeting?: TargetingPreview
): {
  dice: RolledDie[];
  notes: string[];
  accurateRetainedCount: number;
  rerolledAttackCount: number;
  punishingRetainedCount: number;
} {
  const exp = inspectWeaponPoolExpectation(
    attacker,
    defender,
    weapon,
    attackerTeam,
    defenderTeam,
    allOperatives,
    zoneTokens,
    targeting
  );
  const notes = [...exp.modifiers];
  const inFriendlyStorm = isPointInStorm(attacker.x, attacker.y, attacker.side, zoneTokens);

  const dice: RolledDie[] = [];
  for (let i = 0; i < exp.numAttacks; i++) {
    if (i < exp.accurateCount) {
      dice.push({
        id: nextDieId(),
        value: exp.hitTarget,
        status: 'normal',
      });
      continue;
    }
    let val = rollD6();
    let rerolled = false;
    if (
      val === 1 &&
      (weapon.rules.includes('ceaseless') ||
        attackerTeam.activePloys.includes('ploy_combat_doctrine') ||
        attackerTeam.activePloys.includes('ploy_montka') ||
        (weapon.type === 'ranged' &&
          attackerTeam.selectedSubOptionId === 'nobz_dakka_storm') ||
        (weapon.type === 'ranged' &&
          attackerTeam.selectedSubOptionId === 'montka_strike' &&
          (targeting?.distanceInches ?? 99) <= 8))
    ) {
      val = rollD6();
      rerolled = true;
    }
    const status: RolledDie['status'] =
      val >= exp.critTarget ? 'crit' : val >= exp.hitTarget ? 'normal' : 'fail';
    dice.push({ id: nextDieId(), value: val, status, rerolled });
  }

  const hasBalanced =
    weapon.rules.includes('balanced') ||
    (weapon.type === 'ranged' &&
      (attackerTeam.selectedSubOptionId === 'sharpshooter' ||
        attackerTeam.selectedSubOptionId === 'protector' ||
        attackerTeam.selectedSubOptionId === 'kauyon_ambush' ||
        attackerTeam.activePloys.includes('ploy_univ_suppress') ||
        defender.markerlights >= 1)) ||
    (weapon.type === 'melee' &&
      (attackerTeam.selectedSubOptionId === 'saga_warrior' ||
        attackerTeam.selectedSubOptionId === 'conqueror' ||
        attackerTeam.selectedSubOptionId === 'dueller' ||
        attackerTeam.selectedSubOptionId === 'goffs_brawl' ||
        attackerTeam.activePloys.includes('ploy_nobz_waaagh') ||
        attackerTeam.activePloys.includes('ploy_lotd_supernatural') ||
        (attackerTeam.selectedSubOptionId === 'blackmanes' && inFriendlyStorm) ||
        attackerTeam.activePloys.includes('ploy_waaagh')));

  if (hasBalanced) {
    const failDie = dice.find((d) => d.status === 'fail' && !d.rerolled);
    if (failDie) {
      failDie.value = rollD6();
      failDie.rerolled = true;
      failDie.status =
        failDie.value >= exp.critTarget
          ? 'crit'
          : failDie.value >= exp.hitTarget
          ? 'normal'
          : 'fail';
      notes.push('⚖️ 平衡/战术校准触发：自动重投 1 颗未命中骰');
    }
  }

  const isRangedObscured = weapon.type === 'ranged' && Boolean(targeting?.obscured);

  if (isRangedObscured) {
    // KT3E Obscured: attacker cannot retain critical successes (all Crits become Normal) and discards 1 success.
    // Because no Critical successes can be retained, Severe / Rending / Punishing cannot trigger!
    for (const d of dice) {
      if (d.status === 'crit') d.status = 'normal';
    }
    const firstNormal = dice.find((d) => d.status === 'normal');
    if (firstNormal) {
      firstNormal.status = 'discarded';
    }
    return {
      dice,
      notes,
      accurateRetainedCount: exp.accurateCount,
      rerolledAttackCount: dice.filter((d) => d.rerolled).length,
      punishingRetainedCount: 0,
    };
  }

  const defenderArmouredUp = defender.template.passives.some(
    (p) => p.id === 'nob_armoured_up'
  );

  const hasSevere =
    weapon.rules.includes('severe') ||
    (weapon.type === 'ranged' && attackerTeam.activePloys.includes('ploy_martial_protocol')) ||
    (weapon.type === 'melee' &&
      (attackerTeam.activePloys.includes('ploy_pack_ambush') ||
        attackerTeam.activePloys.includes('ploy_death_howl') ||
        attackerTeam.activePloys.includes('ploy_lotd_supernatural')));

  if (
    hasSevere &&
    !defenderArmouredUp &&
    !dice.some((d) => d.status === 'crit')
  ) {
    const normalDie = dice.find((d) => d.status === 'normal');
    if (normalDie) {
      normalDie.status = 'crit';
      notes.push('💥「重创 Severe」触发：1 颗普通命中升格为暴击！');
    }
  }

  if (
    !defenderArmouredUp &&
    (attackerTeam.selectedSubOptionId === 'plague_decay' ||
      attackerTeam.selectedSubOptionId === 'lotd_vengeance') &&
    !dice.some((d) => d.status === 'crit') &&
    dice.filter((d) => d.status === 'normal').length >= 2
  ) {
    const normalDie = dice.find((d) => d.status === 'normal');
    if (normalDie) {
      normalDie.status = 'crit';
      notes.push('🔥 阵营爆发触发：1 颗普通命中升格为暴击！');
    }
  }

  if (
    !defenderArmouredUp &&
    weapon.type === 'melee' &&
    attackerTeam.activePloys.includes('ploy_waaagh') &&
    dice.filter((d) => d.status === 'normal').length >= 2
  ) {
    const nd = dice.find((d) => d.status === 'normal');
    if (nd) {
      nd.status = 'crit';
      notes.push('💚 WAAAGH! 气势如虹：普通命中升格为暴击！');
    }
  }

  const hasRending =
    weapon.rules.includes('rending') ||
    attackerTeam.activePloys.includes('ploy_virulent_blessing');

  if (!defenderArmouredUp && hasRending && dice.some((d) => d.status === 'crit')) {
    const normalDie = dice.find((d) => d.status === 'normal');
    if (normalDie) {
      normalDie.status = 'crit';
      notes.push('🩸「撕裂 Rending」触发：追加将 1 颗普通命中撕裂升格为暴击！');
    }
  }

  const hasPunishing =
    weapon.rules.includes('punishing') ||
    (weapon.type === 'ranged' && attackerTeam.activePloys.includes('ploy_nobz_dakka'));
  let punishingRetainedCount = 0;
  if (hasPunishing && dice.some((d) => d.status === 'crit')) {
    const failDie = dice.find((d) => d.status === 'fail');
    if (failDie) {
      failDie.status = 'normal';
      punishingRetainedCount = 1;
      notes.push('💢「惩罚 Punishing」触发：存在暴击，将 1 颗未命中骰保留为普通命中！');
    }
  }

  return {
    dice,
    notes,
    accurateRetainedCount: exp.accurateCount,
    rerolledAttackCount: dice.filter((d) => d.rerolled).length,
    punishingRetainedCount,
  };
}

export function computeDefenseParams(
  defender: OperativeInstance,
  weapon: WeaponProfile,
  targeting: TargetingPreview,
  defenderTeam: TeamRuntimeState,
  zoneTokens: BattlefieldZoneToken[],
  hasAttackCrit: boolean
): {
  numDefDice: number;
  effectiveSave: number;
  piercingApplied: number;
  autoCoverCount: number;
  autoCoverCrit: boolean;
  defNotes: string[];
} {
  const defNotes: string[] = [];
  let piercing = 0;
  if (weapon.rules.includes('piercing_2')) piercing = 2;
  else if (weapon.rules.includes('piercing_1')) piercing = 1;
  else if (weapon.rules.includes('piercing_crit_1') && hasAttackCrit) {
    piercing = 1;
  }

  const defInStorm = isPointInStorm(defender.x, defender.y, defender.side, zoneTokens);
  if (
    piercing > 0 &&
    ((defInStorm && defenderTeam.activePloys.includes('ploy_cloaked_storm')) ||
      defenderTeam.activePloys.includes('ploy_runic_wards') ||
      defenderTeam.activePloys.includes('ploy_lotd_witchfire_veil') ||
      Boolean(targeting?.bunkerProtected))
  ) {
    piercing = Math.max(0, piercing - 1);
    defNotes.push(
      targeting?.bunkerProtected
        ? '🏰 加固碉堡 1F 射孔：抵消敌方 1 点穿甲！'
        : '🛡️ 护盾/幽火帷幕：抵消敌方 1 点穿甲'
    );
  }

  const armorSave =
    defenderTeam.activePloys.includes('ploy_take_cover') && targeting.inCover
      ? Math.min(defender.template.save, 4)
      : defender.template.save;

  // Choose Invulnerable Save only when its expected successful saves exceed normal armor!
  let useInvuln = false;
  if (defender.template.invulnSave !== undefined) {
    const armorDice = Math.max(0, 3 - piercing);
    const armorExp = armorDice * ((7 - armorSave) / 6);
    const invulnExp = 3 * ((7 - defender.template.invulnSave) / 6);
    useInvuln = invulnExp > armorExp;
  }

  const effectiveSave = useInvuln ? defender.template.invulnSave! : armorSave;
  const numDefDice = useInvuln ? 3 : Math.max(0, 3 - piercing);
  const piercingApplied = useInvuln ? 0 : piercing;

  if (useInvuln && piercing > 0) {
    defNotes.push(`🛡️ 力场护盾 (${effectiveSave}+ 无敌)：无视穿甲保留全部 3 颗防骰`);
  } else if (piercingApplied > 0) {
    defNotes.push(`⚡ 穿甲 ${piercingApplied}：防御方少投 ${piercingApplied} 颗护甲骰`);
  }

  let autoCoverCount = 0;
  let autoCoverCrit = false;
  if (targeting.inCover && numDefDice > 0) {
    if (targeting.vantageRevealedConceal) {
      // KT3E Vantage vs Conceal+Light: retain 1 Critical cover save OR 2 Normal cover saves
      if (numDefDice >= 2 && !(hasAttackCrit && effectiveSave >= 5)) {
        autoCoverCount = Math.min(numDefDice, 2);
        defNotes.push('🏔️ 高台破隐补偿：防御方自动保留 2 颗普通掩体防骰！');
      } else {
        autoCoverCount = 1;
        autoCoverCrit = true;
        defNotes.push('🏔️ 高台破隐补偿：防御方自动保留 1 颗【暴击】掩体防骰！');
      }
    } else {
      autoCoverCount = defender.template.passives.some((p) => p.id === 'camo_cloak')
        ? Math.min(numDefDice, 2)
        : Math.min(numDefDice, 1);
      if (autoCoverCount > 0) {
        defNotes.push(`🛡️ 掩体保护：保底自动成功 ${autoCoverCount} 颗防御骰`);
      }
    }
  }

  if (defender.template.passives.some((p) => p.id === 'disgustingly_resilient')) {
    defNotes.push('☣️ 恶心顽强：穿透伤害结算时每点可再投 5+ 免伤骰');
  }

  return {
    numDefDice,
    effectiveSave,
    piercingApplied,
    autoCoverCount,
    autoCoverCrit,
    defNotes,
  };
}

// ==================== STEP 1: SHOOTING PREVIEW ====================
export function createShootingPreview(
  attacker: OperativeInstance,
  defender: OperativeInstance,
  weapon: WeaponProfile,
  targeting: TargetingPreview,
  apCost: number,
  attackerTeam: TeamRuntimeState,
  defenderTeam: TeamRuntimeState,
  allOperatives: OperativeInstance[],
  zoneTokens: BattlefieldZoneToken[],
  resumeAiActorId?: string
): ShootingResolutionState {
  const atkExp = inspectWeaponPoolExpectation(
    attacker,
    defender,
    weapon,
    attackerTeam,
    defenderTeam,
    allOperatives,
    zoneTokens,
    targeting
  );
  const defExp = computeDefenseParams(
    defender,
    weapon,
    targeting,
    defenderTeam,
    zoneTokens,
    false
  );

  return {
    stage: 'confirm_target',
    apCost,
    attackerId: attacker.uid,
    defenderId: defender.uid,
    weapon,
    targeting,
    expectedAttackDice: atkExp.numAttacks,
    expectedHit: atkExp.hitTarget,
    expectedCrit: atkExp.critTarget,
    expectedDefenseDice: defExp.numDefDice,
    expectedSave: defExp.effectiveSave,
    expectedAutoCover: defExp.autoCoverCount,
    expectedAutoCoverCrit: defExp.autoCoverCrit,
    previewModifiers: [...atkExp.modifiers, ...defExp.defNotes],
    attackDice: [],
    defenseDice: [],
    piercingApplied: defExp.piercingApplied,
    attackerRerolled: false,
    defenderRerolled: false,
    phase: 'rolling',
    finalNormalHits: 0,
    finalCritHits: 0,
    totalDamage: 0,
    drSavedDamage: 0,
    ironHaloSaved: 0,
    riledAvailableAtStart: isNonGrotNob(defender) && (defender.riledTokens ?? 0) > 0,
    riledSpentInAction: false,
    riledGainedInAction: false,
    riledIgnoredDamage: 0,
    riledEligibleNormalDamage: 0,
    resumeAiActorId,
    summaryLines: [],
  };
}

// ==================== STEP 2: ROLL ATTACK DICE ====================
export function executeShootingAttackRoll(
  seq: ShootingResolutionState,
  attacker: OperativeInstance,
  defender: OperativeInstance,
  attackerTeam: TeamRuntimeState,
  defenderTeam: TeamRuntimeState,
  allOperatives: OperativeInstance[],
  zoneTokens: BattlefieldZoneToken[]
): ShootingResolutionState {
  const {
    dice: attackDice,
    notes,
    accurateRetainedCount,
    rerolledAttackCount,
    punishingRetainedCount,
  } = rollWeaponAttackPool(
    attacker,
    defender,
    seq.weapon,
    attackerTeam,
    defenderTeam,
    allOperatives,
    zoneTokens,
    seq.targeting
  );

  const hasCrit = attackDice.some((d) => d.status === 'crit');
  const defParams = computeDefenseParams(
    defender,
    seq.weapon,
    seq.targeting,
    defenderTeam,
    zoneTokens,
    hasCrit
  );

  return {
    ...seq,
    stage: 'roll_defense',
    attackDice,
    accurateRetainedCount,
    rerolledAttackCount,
    punishingRetainedCount,
    expectedDefenseDice: defParams.numDefDice,
    expectedSave: defParams.effectiveSave,
    expectedAutoCover: defParams.autoCoverCount,
    expectedAutoCoverCrit: defParams.autoCoverCrit,
    piercingApplied: defParams.piercingApplied,
    summaryLines: [...notes, ...defParams.defNotes],
  };
}

// ==================== STEP 3 & 4: ROLL DEFENSE DICE & SETTLE ====================
export function executeShootingDefenseRoll(
  seq: ShootingResolutionState,
  defender: OperativeInstance,
  attackerTeam: TeamRuntimeState,
  defenderTeam: TeamRuntimeState,
  zoneTokens: BattlefieldZoneToken[]
): ShootingResolutionState {
  const hasCrit = seq.attackDice.some((d) => d.status === 'crit');
  const defParams = computeDefenseParams(
    defender,
    seq.weapon,
    seq.targeting,
    defenderTeam,
    zoneTokens,
    hasCrit
  );

  const neverBeatenActive =
    defenderTeam.activePloys.includes('ploy_nobz_never_beaten') && isNonGrotNob(defender);
  const neverBeatenAuto = neverBeatenActive
    ? Math.min(Math.max(0, defParams.numDefDice - defParams.autoCoverCount), seq.accurateRetainedCount ?? 0)
    : 0;

  const defenseDice: RolledDie[] = [];
  for (let i = 0; i < defParams.numDefDice; i++) {
    if (i < defParams.autoCoverCount) {
      defenseDice.push({
        id: nextDieId(),
        value: defParams.autoCoverCrit ? 6 : defParams.effectiveSave,
        status: defParams.autoCoverCrit && i === 0 ? 'auto_cover_crit' : 'auto_cover',
      });
    } else if (i < defParams.autoCoverCount + neverBeatenAuto) {
      defenseDice.push({
        id: nextDieId(),
        value: defParams.effectiveSave,
        status: 'auto_cover',
      });
    } else {
      const v = rollD6();
      const st: RolledDie['status'] =
        v === 6 ? 'crit' : v >= defParams.effectiveSave ? 'normal' : 'fail';
      defenseDice.push({ id: nextDieId(), value: v, status: st });
    }
  }

  const defInStorm = isPointInStorm(defender.x, defender.y, defender.side, zoneTokens);
  const defInContagion = isPointInContagion(defender.x, defender.y, zoneTokens, defender.side);
  const freeDefReroll =
    (defInStorm &&
      (defenderTeam.activePloys.includes('ploy_cloaked_storm') ||
        defenderTeam.selectedSubOptionId === 'morkai')) ||
    (defenderTeam.activePloys.includes('ploy_cloud_of_flies') &&
      (seq.targeting.inCover || defInContagion)) ||
    defenderTeam.activePloys.includes('ploy_and_they_shall_know') ||
    defenderTeam.selectedSubOptionId === 'bulwark' ||
    defenderTeam.selectedSubOptionId === 'rotten_resilience' ||
    defenderTeam.selectedSubOptionId === 'lotd_insubstantial' ||
    defenderTeam.activePloys.includes('ploy_lotd_witchfire_veil') ||
    (defenderTeam.selectedSubOptionId === 'blood_axes' &&
      (seq.targeting.inCover || defender.order === 'conceal'));

  const extraLines = [...seq.summaryLines];
  if (freeDefReroll) {
    const fd = defenseDice.find((d) => d.status === 'fail' && !d.rerolled);
    if (fd) {
      fd.value = rollD6();
      fd.rerolled = true;
      fd.status =
        fd.value === 6
          ? 'crit'
          : fd.value >= defParams.effectiveSave
          ? 'normal'
          : 'fail';
      extraLines.push('🛡️ 防御战术触发：自动重投 1 颗失败护甲骰');
    }
  }

  if (neverBeatenActive) {
    let nbRerolled = 0;
    const targetRerolls = seq.rerolledAttackCount ?? 0;
    while (nbRerolled < targetRerolls) {
      const fd = defenseDice.find((d) => d.status === 'fail' && !d.rerolled);
      if (!fd) break;
      fd.value = rollD6();
      fd.rerolled = true;
      fd.status =
        fd.value === 6
          ? 'crit'
          : fd.value >= defParams.effectiveSave
          ? 'normal'
          : 'fail';
      nbRerolled++;
    }

    let nbPromoted = 0;
    const targetPromotes = seq.punishingRetainedCount ?? 0;
    while (nbPromoted < targetPromotes) {
      const fd = defenseDice.find((d) => d.status === 'fail');
      if (!fd) break;
      fd.value = defParams.effectiveSave;
      fd.status = 'normal';
      nbPromoted++;
    }

    if (neverBeatenAuto + nbRerolled + nbPromoted > 0) {
      extraLines.push(
        `💚「兽人永不言败」镜像同步：免投保留 ${neverBeatenAuto} 颗、重投 ${nbRerolled} 颗、改判保留 ${nbPromoted} 颗防骰！`
      );
    }
  }

  const withOutcome = recomputeShootingOutcome(
    {
      ...seq,
      stage: 'settled',
      phase: 'resolved',
      defenseDice,
      piercingApplied: defParams.piercingApplied,
      summaryLines: extraLines,
    },
    defender,
    attackerTeam,
    defenderTeam
  );

  return rollDisgustinglyResilientForSequence(withOutcome, defender, defenderTeam);
}

export function rollDisgustinglyResilientForSequence(
  seq: ShootingResolutionState,
  defender: OperativeInstance,
  defenderTeam: TeamRuntimeState
): ShootingResolutionState {
  const hasDR = defender.template.passives.some(
    (p) => p.id === 'disgustingly_resilient'
  );
  const hasSagaBear = defenderTeam.selectedSubOptionId === 'saga_bear';
  if ((!hasDR && !hasSagaBear) || seq.totalDamage <= 0) {
    return { ...seq, drSavedDamage: 0, drRolls: [] };
  }

  const threshold = hasDR ? 5 : 6;
  const drRolls: Array<{ val: number; saved: boolean }> = [];
  let saved = 0;
  for (let i = 0; i < seq.totalDamage; i++) {
    const v = rollD6();
    const ok = v >= threshold;
    if (ok) saved++;
    drRolls.push({ val: v, saved: ok });
  }

  return {
    ...seq,
    drSavedDamage: saved,
    drRolls,
  };
}

// Instant full resolution helper (used by Guard Overwatch & unit tests)
export function createShootingSequence(
  attacker: OperativeInstance,
  defender: OperativeInstance,
  weapon: WeaponProfile,
  targeting: TargetingPreview,
  attackerTeam: TeamRuntimeState,
  defenderTeam: TeamRuntimeState,
  allOperatives: OperativeInstance[],
  zoneTokens: BattlefieldZoneToken[]
): ShootingResolutionState {
  const s1 = createShootingPreview(
    attacker,
    defender,
    weapon,
    targeting,
    1,
    attackerTeam,
    defenderTeam,
    allOperatives,
    zoneTokens
  );
  const s2 = executeShootingAttackRoll(
    s1,
    attacker,
    defender,
    attackerTeam,
    defenderTeam,
    allOperatives,
    zoneTokens
  );
  return executeShootingDefenseRoll(s2, defender, attackerTeam, defenderTeam, zoneTokens);
}

export function recomputeShootingOutcome(
  seq: ShootingResolutionState,
  defender: OperativeInstance,
  attackerTeam: TeamRuntimeState,
  defenderTeam: TeamRuntimeState
): ShootingResolutionState {
  let atkCrits = seq.attackDice.filter((d) => d.status === 'crit').length;
  let atkNormals = seq.attackDice.filter((d) => d.status === 'normal').length;

  if (defenderTeam.activePloys.includes('ploy_transhuman') && atkCrits > 0) {
    atkCrits -= 1;
    atkNormals += 1;
  }

  const devastatingPerCrit = seq.weapon.rules.includes('devastating_2') ? 2 : 0;
  const devastatingTotal = atkCrits * devastatingPerCrit;

  let defCrits = seq.defenseDice.filter(
    (d) => d.status === 'crit' || d.status === 'auto_cover_crit'
  ).length;
  let defNormals = seq.defenseDice.filter(
    (d) => d.status === 'normal' || d.status === 'auto_cover'
  ).length;

  const cancelCritByCrit = Math.min(atkCrits, defCrits);
  atkCrits -= cancelCritByCrit;
  defCrits -= cancelCritByCrit;

  const cancelNormByCrit = Math.min(atkNormals, defCrits);
  atkNormals -= cancelNormByCrit;
  defCrits -= cancelNormByCrit;

  if (atkCrits > 0 && defNormals >= 2 && seq.weapon.dmgCrit > seq.weapon.dmgNormal * 2) {
    const cancelCritBy2Norm = Math.min(atkCrits, Math.floor(defNormals / 2));
    atkCrits -= cancelCritBy2Norm;
    defNormals -= cancelCritBy2Norm * 2;
  }

  const cancelNormByNorm = Math.min(atkNormals, defNormals);
  atkNormals -= cancelNormByNorm;
  defNormals -= cancelNormByNorm;

  if (atkCrits > 0 && defNormals >= 2) {
    const cancelCritBy2Norm = Math.min(atkCrits, Math.floor(defNormals / 2));
    atkCrits -= cancelCritBy2Norm;
    defNormals -= cancelCritBy2Norm * 2;
  }

  let critDmg = seq.weapon.dmgCrit;
  if (
    defender.markerlights > 0 &&
    attackerTeam.activePloys.includes('ploy_focused_fire')
  ) {
    critDmg += 1;
  }

  let rawDmg = atkNormals * seq.weapon.dmgNormal + atkCrits * critDmg + devastatingTotal;

  let haloSaved = 0;
  if (rawDmg > 0) {
    if (
      defender.template.passives.some((p) => p.id === 'iron_halo') &&
      !defender.ironHaloUsed
    ) {
      const cut = Math.min(rawDmg, 2);
      rawDmg -= cut;
      haloSaved += cut;
    } else if (
      defender.template.passives.some((p) => p.id === 'psychic_hood') &&
      atkNormals > 0
    ) {
      rawDmg = Math.max(0, rawDmg - 1);
      haloSaved += 1;
    } else if (
      defenderTeam.activePloys.includes('ploy_just_a_scratch') &&
      atkNormals > 0
    ) {
      const cut = Math.min(rawDmg, 2);
      rawDmg -= cut;
      haloSaved += cut;
    }
  }

  const nonEligibleDmg = atkCrits * critDmg + devastatingTotal;
  const riledEligibleNormalDamage = Math.max(0, rawDmg - nonEligibleDmg);

  return {
    ...seq,
    finalNormalHits: atkNormals,
    finalCritHits: atkCrits,
    totalDamage: rawDmg,
    ironHaloSaved: haloSaved,
    riledEligibleNormalDamage,
    riledIgnoredDamage: Math.min(riledEligibleNormalDamage, seq.riledIgnoredDamage ?? 0),
  };
}

export function activateRiledIgnoreDamageForShooting(
  seq: ShootingResolutionState,
  defender: OperativeInstance,
  rollOverride?: number
): ShootingResolutionState {
  if (
    !isNonGrotNob(defender) ||
    defender.order !== 'engage' ||
    seq.riledGainedInAction ||
    seq.riledSpentInAction ||
    ((defender.riledTokens ?? 0) <= 0 && !seq.riledAvailableAtStart)
  ) {
    return seq;
  }

  const eligibleMax = Math.max(
    0,
    Math.min(seq.totalDamage - seq.drSavedDamage, seq.riledEligibleNormalDamage ?? 0)
  );
  if (eligibleMax <= 0) {
    return {
      ...seq,
      summaryLines: [
        ...seq.summaryLines,
        '⚠️ 本次仅含暴击或毁灭伤害（或无剩伤），无法消耗【激怒】免伤！',
      ],
    };
  }

  const roll = rollOverride ?? rollD6();
  const ignored = Math.min(eligibleMax, roll);
  return {
    ...seq,
    riledSpentInAction: true,
    riledIgnoreRoll: roll,
    riledIgnoredDamage: ignored,
    summaryLines: [
      ...seq.summaryLines,
      `😡 消耗【激怒】投出 ${roll} (1D6)，免疫 ${ignored} 点普通伤害！`,
    ],
  };
}

export function applyLuckyGrotToShooting(
  seq: ShootingResolutionState,
  forSide: 'attacker' | 'defender',
  actingOp: OperativeInstance,
  attackerTeam: TeamRuntimeState,
  defenderTeam: TeamRuntimeState,
  defender: OperativeInstance,
  donorDieId?: string,
  targetDieId?: string
): ShootingResolutionState {
  if (!isNobzGrot(actingOp) || actingOp.hp <= 0 || actingOp.inReserve) return seq;
  const expectedUid = forSide === 'attacker' ? seq.attackerId : seq.defenderId;
  if (actingOp.uid !== expectedUid) return seq;

  const allPool = [...seq.attackDice, ...seq.defenseDice].filter(
    (d) => d.status !== 'discarded'
  );
  if (allPool.length === 0) return seq;

  if (
    forSide === 'attacker' &&
    !seq.luckyGrotUsedAtk &&
    !seq.attackerRerolled &&
    seq.stage !== 'confirm_target'
  ) {
    const nextAtk = seq.attackDice.map((d) => ({ ...d }));
    const target =
      (targetDieId ? nextAtk.find((d) => d.id === targetDieId) : undefined) ??
      nextAtk.find((d) => d.status === 'fail');
    const donor =
      (donorDieId ? allPool.find((d) => d.id === donorDieId) : undefined) ??
      allPool
        .filter((d) => !target || d.id !== target.id)
        .sort((a, b) => b.value - a.value)[0];

    if (target && donor) {
      target.value = donor.value;
      const rawStatus: RolledDie['status'] =
        donor.value >= seq.expectedCrit
          ? 'crit'
          : donor.value >= seq.expectedHit
          ? 'normal'
          : 'fail';
      target.status =
        seq.targeting.obscured && rawStatus === 'crit' ? 'normal' : rawStatus;
    }
    for (const d of nextAtk) {
      if (d.status === 'fail') d.status = 'discarded';
    }

    const updated: ShootingResolutionState = {
      ...seq,
      attackDice: nextAtk,
      luckyGrotUsedAtk: true,
      summaryLines: [
        ...seq.summaryLines,
        `🍀「走运的屁精 Lucky Grot」偷换攻骰为 ${donor?.value ?? '-'}，并丢弃其余未命中骰！`,
      ],
    };
    return seq.stage === 'settled'
      ? rollDisgustinglyResilientForSequence(
          recomputeShootingOutcome(updated, defender, attackerTeam, defenderTeam),
          defender,
          defenderTeam
        )
      : updated;
  }

  if (
    forSide === 'defender' &&
    !seq.luckyGrotUsedDef &&
    !seq.defenderRerolled &&
    seq.stage === 'settled'
  ) {
    const nextDef = seq.defenseDice.map((d) => ({ ...d }));
    const target =
      (targetDieId
        ? nextDef.find((d) => d.id === targetDieId && d.status !== 'auto_cover' && d.status !== 'auto_cover_crit')
        : undefined) ?? nextDef.find((d) => d.status === 'fail');
    const donor =
      (donorDieId ? allPool.find((d) => d.id === donorDieId) : undefined) ??
      allPool
        .filter((d) => !target || d.id !== target.id)
        .sort((a, b) => b.value - a.value)[0];

    if (target && donor) {
      target.value = donor.value;
      target.status =
        donor.value === 6
          ? 'crit'
          : donor.value >= seq.expectedSave
          ? 'normal'
          : 'fail';
    }
    for (const d of nextDef) {
      if (d.status === 'fail') d.status = 'discarded';
    }

    const updated: ShootingResolutionState = {
      ...seq,
      defenseDice: nextDef,
      luckyGrotUsedDef: true,
      summaryLines: [
        ...seq.summaryLines,
        `🍀「走运的屁精 Lucky Grot」偷换防骰为 ${donor?.value ?? '-'}，并丢弃其余失败骰！`,
      ],
    };
    return rollDisgustinglyResilientForSequence(
      recomputeShootingOutcome(updated, defender, attackerTeam, defenderTeam),
      defender,
      defenderTeam
    );
  }

  return seq;
}

export function applyPostDefenseMitigation(
  rawDmg: number,
  defender: OperativeInstance,
  defenderTeam: TeamRuntimeState
): { finalDmg: number; mitigated: number } {
  let finalDmg = rawDmg;
  let mitigated = 0;

  const hasDR = defender.template.passives.some((p) => p.id === 'disgustingly_resilient');
  const hasSagaBear = defenderTeam.selectedSubOptionId === 'saga_bear';

  if (hasDR || hasSagaBear) {
    const threshold = hasDR ? 5 : 6;
    for (let i = 0; i < rawDmg; i++) {
      if (rollD6() >= threshold) {
        finalDmg -= 1;
        mitigated += 1;
      }
    }
  }

  return { finalDmg: Math.max(0, finalDmg), mitigated };
}

// ==================== MELEE DUEL MULTI-STAGE ENGINE ====================

export function getBestMeleeWeapon(op: OperativeInstance): WeaponProfile {
  const melees = op.template.weapons.filter((w) => w.type === 'melee');
  if (melees.length > 0) return melees[0];
  return {
    id: 'bare_fists',
    name: '近身搏击',
    nameEn: 'Gun Butt',
    type: 'melee',
    attacks: 3,
    hit: 4,
    dmgNormal: 2,
    dmgCrit: 3,
    rules: [],
  };
}

export function createMeleePreview(
  attacker: OperativeInstance,
  defender: OperativeInstance,
  attackerWeapon: WeaponProfile,
  attackerTeam: TeamRuntimeState,
  defenderTeam: TeamRuntimeState,
  allOperatives: OperativeInstance[],
  zoneTokens: BattlefieldZoneToken[],
  resumeAiActorId?: string
): MeleeDuelState {
  const defenderWeapon = getBestMeleeWeapon(defender);
  const atkExp = inspectWeaponPoolExpectation(
    attacker,
    defender,
    attackerWeapon,
    attackerTeam,
    defenderTeam,
    allOperatives,
    zoneTokens
  );
  const defExp = inspectWeaponPoolExpectation(
    defender,
    attacker,
    defenderWeapon,
    defenderTeam,
    attackerTeam,
    allOperatives,
    zoneTokens
  );

  return {
    stage: 'confirm_target',
    attackerId: attacker.uid,
    defenderId: defender.uid,
    attackerWeapon,
    defenderWeapon,
    atkExpectedDice: atkExp.numAttacks,
    atkExpectedHit: atkExp.hitTarget,
    atkExpectedCrit: atkExp.critTarget,
    defExpectedDice: defExp.numAttacks,
    defExpectedHit: defExp.hitTarget,
    defExpectedCrit: defExp.critTarget,
    previewModifiers: [
      ...atkExp.modifiers.map((m) => `[主攻] ${m}`),
      ...defExp.modifiers.map((m) => `[迎战] ${m}`),
    ],
    attackerPool: [],
    defenderPool: [],
    attackerRawRolls: [],
    defenderRawRolls: [],
    activeTurn: 'attacker',
    attackerHp: attacker.hp,
    defenderHp: defender.hp,
    attackerStartedWithRiled: isNonGrotNob(attacker) && (attacker.riledTokens ?? 0) > 0,
    defenderStartedWithRiled: isNonGrotNob(defender) && (defender.riledTokens ?? 0) > 0,
    attackerSpentRiled: false,
    defenderSpentRiled: false,
    attackerRiledIgnoreEnabled: false,
    defenderRiledIgnoreEnabled: false,
    attackerRiledStrikeArmed: false,
    defenderRiledStrikeArmed: false,
    duffUpActive:
      (attackerTeam.activePloys.includes('ploy_nobz_duff_up') && isNonGrotNob(attacker)) ||
      (defenderTeam.activePloys.includes('ploy_nobz_duff_up') && isNonGrotNob(defender)),
    log: [],
    finished: false,
    resumeAiActorId,
  };
}

export function executeMeleeAttackerRoll(
  duel: MeleeDuelState,
  attacker: OperativeInstance,
  defender: OperativeInstance,
  attackerTeam: TeamRuntimeState,
  defenderTeam: TeamRuntimeState,
  allOperatives: OperativeInstance[],
  zoneTokens: BattlefieldZoneToken[]
): MeleeDuelState {
  const atkRoll = rollWeaponAttackPool(
    attacker,
    defender,
    duel.attackerWeapon,
    attackerTeam,
    defenderTeam,
    allOperatives,
    zoneTokens
  );
  const atkPool = atkRoll.dice
    .filter((d) => d.status === 'crit' || d.status === 'normal')
    .sort((a, b) => (a.status === 'crit' && b.status !== 'crit' ? -1 : 1));

  return {
    ...duel,
    stage: 'roll_defender',
    attackerRawRolls: atkRoll.dice,
    attackerPool: atkPool,
    log: [
      `⚔️ 主攻方【${attacker.template.shortName}】投出 ${atkPool.length} 颗有效命中！`,
      ...atkRoll.notes,
    ],
  };
}

export function executeMeleeDefenderRoll(
  duel: MeleeDuelState,
  attacker: OperativeInstance,
  defender: OperativeInstance,
  attackerTeam: TeamRuntimeState,
  defenderTeam: TeamRuntimeState,
  allOperatives: OperativeInstance[],
  zoneTokens: BattlefieldZoneToken[]
): MeleeDuelState {
  const defRoll = rollWeaponAttackPool(
    defender,
    attacker,
    duel.defenderWeapon,
    defenderTeam,
    attackerTeam,
    allOperatives,
    zoneTokens
  );
  const defPool = defRoll.dice
    .filter((d) => d.status === 'crit' || d.status === 'normal')
    .sort((a, b) => (a.status === 'crit' && b.status !== 'crit' ? -1 : 1));

  const firstTurn: 'attacker' | 'defender' =
    duel.attackerPool.length > 0 ? 'attacker' : 'defender';
  const finished = duel.attackerPool.length === 0 && defPool.length === 0;

  const logs = [
    ...duel.log,
    `🛡️ 迎战方【${defender.template.shortName}】投出 ${defPool.length} 颗反击命中！`,
    ...defRoll.notes,
  ];
  if (finished) {
    logs.push('双方均未投出有效命中，缠斗僵持结束！');
  }

  const nextState: MeleeDuelState = {
    ...duel,
    stage: 'duel',
    defenderRawRolls: defRoll.dice,
    defenderPool: defPool,
    activeTurn: firstTurn,
    log: logs,
    finished,
  };

  return {
    ...nextState,
    coachRecommendation: finished
      ? undefined
      : computeMeleeCoachAdvice(nextState, attacker, defender, attackerTeam, defenderTeam),
  };
}

export function createMeleeDuel(
  attacker: OperativeInstance,
  defender: OperativeInstance,
  attackerWeapon: WeaponProfile,
  attackerTeam: TeamRuntimeState,
  defenderTeam: TeamRuntimeState,
  allOperatives: OperativeInstance[],
  zoneTokens: BattlefieldZoneToken[]
): MeleeDuelState {
  const m1 = createMeleePreview(
    attacker,
    defender,
    attackerWeapon,
    attackerTeam,
    defenderTeam,
    allOperatives,
    zoneTokens
  );
  const m2 = executeMeleeAttackerRoll(
    m1,
    attacker,
    defender,
    attackerTeam,
    defenderTeam,
    allOperatives,
    zoneTokens
  );
  return executeMeleeDefenderRoll(
    m2,
    attacker,
    defender,
    attackerTeam,
    defenderTeam,
    allOperatives,
    zoneTokens
  );
}

export function computeMeleeCoachAdvice(
  duel: MeleeDuelState,
  attacker: OperativeInstance,
  defender: OperativeInstance,
  attackerTeam: TeamRuntimeState,
  defenderTeam: TeamRuntimeState
): MeleeDuelState['coachRecommendation'] {
  const isAtk = duel.activeTurn === 'attacker';
  const myPool = isAtk ? duel.attackerPool : duel.defenderPool;
  const oppPool = isAtk ? duel.defenderPool : duel.attackerPool;
  const myWeapon = isAtk ? duel.attackerWeapon : duel.defenderWeapon;
  const oppWeapon = isAtk ? duel.defenderWeapon : duel.attackerWeapon;
  const myHp = isAtk ? duel.attackerHp : duel.defenderHp;
  const oppHp = isAtk ? duel.defenderHp : duel.attackerHp;
  const myOp = isAtk ? attacker : defender;
  const myTeam = isAtk ? attackerTeam : defenderTeam;

  if (myPool.length === 0) return undefined;

  const bestDie = myPool[0];
  const bonusChargeDmg =
    isAtk &&
    myOp.hasChargedThisTurn &&
    (myTeam.roster.id === 'sw_strike_pack' || myTeam.activePloys.includes('ploy_savage_fury'))
      ? 1
      : 0;

  const bestStrikeDmg =
    (bestDie.status === 'crit' ? myWeapon.dmgCrit : myWeapon.dmgNormal) + bonusChargeDmg;

  if (bestStrikeDmg >= oppHp) {
    const normalDie = myPool.find((d) => d.status === 'normal');
    if (normalDie && myWeapon.dmgNormal + bonusChargeDmg >= oppHp) {
      return {
        action: 'strike',
        dieId: normalDie.id,
        reason: '💡 斩杀线已到！直接用普通命中【劈砍】即可击倒对手，令其剩余攻击骰全部作废！',
      };
    }
    return {
      action: 'strike',
      dieId: bestDie.id,
      reason: `💡 一击必杀！选择【劈砍】造成 ${bestStrikeDmg} 伤直接终结对手，无伤化解其反击！`,
    };
  }

  const oppBestDie = oppPool[0];
  if (oppBestDie) {
    const oppNextDmg =
      oppBestDie.status === 'crit' ? oppWeapon.dmgCrit : oppWeapon.dmgNormal;
    const oppHasBrutal = oppWeapon.rules.includes('brutal');
    const canParryOppBest =
      bestDie.status === 'crit' ||
      (!oppHasBrutal && oppOppHasNormal(oppPool));

    if (oppNextDmg >= myHp && canParryOppBest && !duel.duffUpActive) {
      return {
        action: 'parry',
        dieId: bestDie.id,
        reason: `💡 保命关键！对手下一刀可造成 ${oppNextDmg} 伤致命，优先【格挡】挑飞其命中骰！`,
      };
    }

    if (myPool.length >= 2 && oppNextDmg < myHp) {
      const secondDmg =
        myPool[1].status === 'crit' ? myWeapon.dmgCrit : myWeapon.dmgNormal;
      if (bestStrikeDmg + secondDmg >= oppHp) {
        return {
          action: 'strike',
          dieId: bestDie.id,
          reason: '💡 抢血换刀必胜！你硬吃对手一刀不死，第二刀即可完成反杀，果断【劈砍】！',
        };
      }
    }

    if (
      !duel.duffUpActive &&
      !oppHasBrutal &&
      myOp.template.passives.some((p) => p.id === 'storm_shield') &&
      oppPool.filter((d) => d.status === 'normal').length >= 2
    ) {
      const parryNorm = myPool.find((d) => d.status === 'normal') ?? myPool[myPool.length - 1];
      return {
        action: 'parry',
        dieId: parryNorm.id,
        reason: '💡 风暴护盾专精：一次【格挡】可同时震飞对手 2 颗普通命中骰，血赚！',
      };
    }
  }

  return {
    action: 'strike',
    dieId: bestDie.id,
    reason: '💡 压低敌方血线：优先打出高伤【劈砍】（带「冲击 Shock」词条更可顺带震飞敌骰）！',
  };
}

function oppOppHasNormal(pool: RolledDie[]): boolean {
  return pool.some((d) => d.status === 'normal');
}

export function resolveMeleeStep(
  duel: MeleeDuelState,
  dieId: string,
  choice: 'strike' | 'parry',
  attacker: OperativeInstance,
  defender: OperativeInstance,
  attackerTeam: TeamRuntimeState,
  defenderTeam: TeamRuntimeState,
  riledRollOverride?: number
): MeleeDuelState {
  if (duel.finished) return duel;

  if (choice === 'parry' && duel.duffUpActive) {
    return {
      ...duel,
      log: [...duel.log, '💢「照脸猛揍 Duff Up」生效中：本次肉搏序列禁止格挡！'],
    };
  }

  const isAtk = duel.activeTurn === 'attacker';
  const myPool = [...(isAtk ? duel.attackerPool : duel.defenderPool)];
  const oppPool = [...(isAtk ? duel.defenderPool : duel.attackerPool)];
  const myOp = isAtk ? attacker : defender;
  const oppOp = isAtk ? defender : attacker;
  const myWeapon = isAtk ? duel.attackerWeapon : duel.defenderWeapon;
  const myTeam = isAtk ? attackerTeam : defenderTeam;
  const oppTeam = isAtk ? defenderTeam : attackerTeam;

  const idx = myPool.findIndex((d) => d.id === dieId);
  if (idx === -1) return duel;

  const oppWeapon = isAtk ? duel.defenderWeapon : duel.attackerWeapon;
  if (
    choice === 'parry' &&
    oppWeapon.rules.includes('brutal') &&
    myPool[idx].status !== 'crit'
  ) {
    return {
      ...duel,
      log: [
        ...duel.log,
        `💥【${oppOp.template.shortName}】武器含「残暴 Brutal」：仅允许使用暴击骰格挡，普通骰无法格挡！`,
      ],
    };
  }

  const chosenDie = myPool.splice(idx, 1)[0];
  let newAtkHp = duel.attackerHp;
  let newDefHp = duel.defenderHp;
  let nextShockByAtk = duel.shockUsedByAtk ?? false;
  let nextShockByDef = duel.shockUsedByDef ?? false;
  let nextStunToDef = duel.stunAppliedToDef ?? false;
  let nextStunToAtk = duel.stunAppliedToAtk ?? false;
  let nextAtkSpentRiled = duel.attackerSpentRiled ?? false;
  let nextDefSpentRiled = duel.defenderSpentRiled ?? false;
  let nextAtkIgnoreEnabled = duel.attackerRiledIgnoreEnabled ?? false;
  let nextDefIgnoreEnabled = duel.defenderRiledIgnoreEnabled ?? false;
  let nextAtkStrikeArmed = duel.attackerRiledStrikeArmed ?? false;
  let nextDefStrikeArmed = duel.defenderRiledStrikeArmed ?? false;
  const newLog = [...duel.log];

  if (choice === 'strike') {
    let dmg = chosenDie.status === 'crit' ? myWeapon.dmgCrit : myWeapon.dmgNormal;

    if (chosenDie.status === 'crit' && myWeapon.rules.includes('devastating_2')) {
      dmg += 2;
    }

    if (isAtk && myOp.hasChargedThisTurn) {
      if (
        myTeam.roster.id === 'sw_strike_pack' ||
        myTeam.activePloys.includes('ploy_savage_fury')
      ) {
        dmg += 1;
      }
      if (
        chosenDie.status === 'crit' &&
        (myOp.template.passives.some((p) => p.id === 'berserk_charge') ||
          myTeam.selectedSubOptionId === 'nobz_waaagh_bash')
      ) {
        dmg += 1;
      }
    }
    if (
      chosenDie.status === 'crit' &&
      myOp.template.passives.some((p) => p.id === 'headhunter_fury') &&
      oppOp.hp === oppOp.maxHp
    ) {
      dmg += 1;
    }

    // Official Might Makes Right: Engage non-Grot Nob removes Riled to inflict +D3 additional strike damage
    let riledStrikeBonus = 0;
    const myStrikeArmed = isAtk ? nextAtkStrikeArmed : nextDefStrikeArmed;
    const myStartedRiled = isAtk ? duel.attackerStartedWithRiled : duel.defenderStartedWithRiled;
    const mySpentRiled = isAtk ? nextAtkSpentRiled : nextDefSpentRiled;
    if (
      myStrikeArmed &&
      isNonGrotNob(myOp) &&
      myOp.order === 'engage' &&
      myStartedRiled &&
      !mySpentRiled
    ) {
      riledStrikeBonus = riledRollOverride !== undefined ? Math.min(3, Math.max(1, riledRollOverride)) : rollD3();
      dmg += riledStrikeBonus;
      if (isAtk) {
        nextAtkSpentRiled = true;
        nextAtkStrikeArmed = false;
        nextAtkIgnoreEnabled = false;
      } else {
        nextDefSpentRiled = true;
        nextDefStrikeArmed = false;
        nextDefIgnoreEnabled = false;
      }
    }

    // Official Klobber Boss 'Ard Git: reduce melee dmg >= 3 by 1
    const ardGitCut =
      dmg >= 3 && oppOp.template.passives.some((p) => p.id === 'nob_ard_git')
        ? 1
        : 0;
    dmg -= ardGitCut;

    const mit = applyPostDefenseMitigation(dmg, oppOp, oppTeam);
    dmg = mit.finalDmg;

    // Official Might Makes Right: Engage non-Grot Nob removes Riled to ignore 1D6 non-Crit / non-Devastating damage
    let riledIgnored = 0;
    let riledIgnoreRollVal = 0;
    const oppIgnoreEnabled = isAtk ? nextDefIgnoreEnabled : nextAtkIgnoreEnabled;
    const oppStartedRiled = isAtk ? duel.defenderStartedWithRiled : duel.attackerStartedWithRiled;
    const oppSpentRiled = isAtk ? nextDefSpentRiled : nextAtkSpentRiled;
    if (
      oppIgnoreEnabled &&
      chosenDie.status === 'normal' &&
      dmg > 0 &&
      isNonGrotNob(oppOp) &&
      oppOp.order === 'engage' &&
      oppStartedRiled &&
      !oppSpentRiled
    ) {
      riledIgnoreRollVal = riledRollOverride !== undefined ? Math.min(6, Math.max(1, riledRollOverride)) : rollD6();
      riledIgnored = Math.min(dmg, riledIgnoreRollVal);
      dmg -= riledIgnored;
      if (isAtk) {
        nextDefSpentRiled = true;
        nextDefIgnoreEnabled = false;
        nextDefStrikeArmed = false;
      } else {
        nextAtkSpentRiled = true;
        nextAtkIgnoreEnabled = false;
        nextAtkStrikeArmed = false;
      }
    }

    if (isAtk) newDefHp = Math.max(0, newDefHp - dmg);
    else newAtkHp = Math.max(0, newAtkHp - dmg);

    let strikeMsg = `⚔️【${myOp.template.shortName}】使用${
      chosenDie.status === 'crit' ? '暴击' : '普通'
    }骰【劈砍】，造成 ${dmg} 点伤害${
      riledStrikeBonus > 0 ? ` (激怒+1D3=${riledStrikeBonus})` : ''
    }${ardGitCut > 0 ? ' (硬汉减伤 -1)' : ''}${
      mit.mitigated > 0 ? ` (对手顽强免伤 ${mit.mitigated} 点)` : ''
    }${
      riledIgnored > 0
        ? ` (😡${oppOp.template.shortName}激怒1D6=${riledIgnoreRollVal}免伤-${riledIgnored})`
        : ''
    }！`;

    // KT3E Shock: first critical strike in a fight discards opponent's unresolved normal success (or crit if none)
    const shockAlreadyUsed = isAtk ? nextShockByAtk : nextShockByDef;
    if (chosenDie.status === 'crit' && myWeapon.rules.includes('shock') && !shockAlreadyUsed) {
      if (isAtk) nextShockByAtk = true;
      else nextShockByDef = true;
      const oppNormIdx = oppPool.findIndex((d) => d.status === 'normal');
      if (oppNormIdx !== -1) {
        oppPool.splice(oppNormIdx, 1);
        strikeMsg += ' ⚡首次暴击触发「冲击 Shock」震飞对手 1 颗普通命中骰！';
      } else {
        const oppCritIdx = oppPool.findIndex((d) => d.status === 'crit');
        if (oppCritIdx !== -1) {
          oppPool.splice(oppCritIdx, 1);
          strikeMsg += ' ⚡首次暴击触发「冲击 Shock」震飞对手 1 颗暴击骰！';
        }
      }
    }

    // KT3E Stun in melee: critical strike inflicts -1 APL until target's next activation ends
    if (chosenDie.status === 'crit' && myWeapon.rules.includes('stun')) {
      if (isAtk && !nextStunToDef) {
        nextStunToDef = true;
        strikeMsg += ' ⚡「震慑 Stun」生效：对手 -1 APL！';
      } else if (!isAtk && !nextStunToAtk) {
        nextStunToAtk = true;
        strikeMsg += ' ⚡「震慑 Stun」生效：主攻手 -1 APL！';
      }
    }

    newLog.push(strikeMsg);
  } else {
    const hasStormShield = myOp.template.passives.some((p) => p.id === 'storm_shield');
    if (chosenDie.status === 'crit') {
      const oppCritIdx = oppPool.findIndex((d) => d.status === 'crit');
      if (oppCritIdx !== -1) {
        oppPool.splice(oppCritIdx, 1);
        newLog.push(`🛡️【${myOp.template.shortName}】以暴击骰精准【格挡】，挑飞对手 1 颗暴击骰！`);
      } else {
        const removeCount = hasStormShield ? 2 : 1;
        let removed = 0;
        for (let k = 0; k < removeCount; k++) {
          const ni = oppPool.findIndex((d) => d.status === 'normal');
          if (ni !== -1) {
            oppPool.splice(ni, 1);
            removed++;
          }
        }
        newLog.push(
          `🛡️【${myOp.template.shortName}】【格挡】挑飞对手 ${removed} 颗普通命中骰！`
        );
      }
    } else {
      const removeCount = hasStormShield ? 2 : 1;
      let removed = 0;
      for (let k = 0; k < removeCount; k++) {
        const ni = oppPool.findIndex((d) => d.status === 'normal');
        if (ni !== -1) {
          oppPool.splice(ni, 1);
          removed++;
        }
      }
      if (removed > 0) {
        newLog.push(
          `🛡️【${myOp.template.shortName}】【格挡】挑飞对手 ${removed} 颗普通命中骰！`
        );
      } else {
        newLog.push(
          `⚠️ 对手仅剩暴击骰，普通成功无法格挡暴击！`
        );
      }
    }
  }

  const nextAtkPool = isAtk ? myPool : oppPool;
  const nextDefPool = isAtk ? oppPool : myPool;

  let finished = false;
  if (newDefHp <= 0) {
    finished = true;
    newLog.push(`💀【${defender.template.shortName}】被当场斩倒！剩余未结算骰作废！`);
  } else if (newAtkHp <= 0) {
    finished = true;
    newLog.push(`💀【${attacker.template.shortName}】在反击中倒下！`);
  } else if (nextAtkPool.length === 0 && nextDefPool.length === 0) {
    finished = true;
    newLog.push('⚔️ 双方命中骰全部结算完毕！');
  }

  let nextTurn: 'attacker' | 'defender' = isAtk ? 'defender' : 'attacker';
  if (!finished) {
    if (nextTurn === 'defender' && nextDefPool.length === 0) nextTurn = 'attacker';
    else if (nextTurn === 'attacker' && nextAtkPool.length === 0) nextTurn = 'defender';
  }

  const nextState: MeleeDuelState = {
    ...duel,
    attackerPool: nextAtkPool,
    defenderPool: nextDefPool,
    activeTurn: nextTurn,
    attackerHp: newAtkHp,
    defenderHp: newDefHp,
    shockUsedByAtk: nextShockByAtk,
    shockUsedByDef: nextShockByDef,
    stunAppliedToDef: nextStunToDef,
    stunAppliedToAtk: nextStunToAtk,
    attackerSpentRiled: nextAtkSpentRiled,
    defenderSpentRiled: nextDefSpentRiled,
    attackerRiledIgnoreEnabled: nextAtkIgnoreEnabled,
    defenderRiledIgnoreEnabled: nextDefIgnoreEnabled,
    attackerRiledStrikeArmed: nextAtkStrikeArmed,
    defenderRiledStrikeArmed: nextDefStrikeArmed,
    log: newLog,
    finished,
  };

  return {
    ...nextState,
    coachRecommendation: finished
      ? undefined
      : computeMeleeCoachAdvice(nextState, attacker, defender, attackerTeam, defenderTeam),
  };
}

export function applyLuckyGrotToMelee(
  duel: MeleeDuelState,
  forSide: 'attacker' | 'defender',
  actingOp: OperativeInstance,
  hitTarget: number,
  critTarget: number,
  donorDieId?: string,
  targetDieId?: string
): MeleeDuelState {
  if (!isNobzGrot(actingOp) || actingOp.hp <= 0 || actingOp.inReserve) return duel;
  if (duel.finished || duel.stage === 'confirm_target') return duel;
  const expectedUid = forSide === 'attacker' ? duel.attackerId : duel.defenderId;
  if (actingOp.uid !== expectedUid) return duel;
  const allPool = [...duel.attackerRawRolls, ...duel.defenderRawRolls].filter(
    (d) => d.status !== 'discarded'
  );
  if (allPool.length === 0) return duel;

  const isAtk = forSide === 'attacker';
  if ((isAtk && duel.luckyGrotUsedAtk) || (!isAtk && duel.luckyGrotUsedDef)) {
    return duel;
  }

  const raw = (isAtk ? duel.attackerRawRolls : duel.defenderRawRolls).map((d) => ({ ...d }));
  const target =
    (targetDieId ? raw.find((d) => d.id === targetDieId) : undefined) ??
    raw.find((d) => d.status === 'fail');
  const donor =
    (donorDieId ? allPool.find((d) => d.id === donorDieId) : undefined) ??
    allPool
      .filter((d) => !target || d.id !== target.id)
      .sort((a, b) => b.value - a.value)[0];

  if (target && donor) {
    target.value = donor.value;
    target.status =
      donor.value >= critTarget ? 'crit' : donor.value >= hitTarget ? 'normal' : 'fail';
  }
  for (const d of raw) {
    if (d.status === 'fail') d.status = 'discarded';
  }

  const nextPool = raw
    .filter((d) => d.status === 'crit' || d.status === 'normal')
    .sort((a, b) => (a.status === 'crit' && b.status !== 'crit' ? -1 : 1));

  const nextAtkPool = isAtk ? nextPool : duel.attackerPool;
  const nextDefPool = isAtk ? duel.defenderPool : nextPool;
  const finished =
    duel.stage === 'duel' && nextAtkPool.length === 0 && nextDefPool.length === 0;
  const nextTurn =
    nextAtkPool.length > 0 ? 'attacker' : nextDefPool.length > 0 ? 'defender' : duel.activeTurn;

  return {
    ...duel,
    attackerRawRolls: isAtk ? raw : duel.attackerRawRolls,
    defenderRawRolls: isAtk ? duel.defenderRawRolls : raw,
    attackerPool: nextAtkPool,
    defenderPool: nextDefPool,
    luckyGrotUsedAtk: isAtk ? true : duel.luckyGrotUsedAtk,
    luckyGrotUsedDef: isAtk ? duel.luckyGrotUsedDef : true,
    activeTurn: nextTurn,
    finished,
    log: [
      ...duel.log,
      `🍀「走运的屁精 Lucky Grot」偷换近战骰为 ${donor?.value ?? '-'}，并丢弃其余未命中骰！`,
    ],
  };
}

export function autoCompleteMeleeDuel(
  duel: MeleeDuelState,
  attacker: OperativeInstance,
  defender: OperativeInstance,
  attackerTeam: TeamRuntimeState,
  defenderTeam: TeamRuntimeState
): MeleeDuelState {
  let cur = duel;
  let guard = 0;
  while (!cur.finished && guard < 24) {
    guard++;
    const rec = computeMeleeCoachAdvice(cur, attacker, defender, attackerTeam, defenderTeam);
    const pool = cur.activeTurn === 'attacker' ? cur.attackerPool : cur.defenderPool;
    if (pool.length === 0) break;
    const dieId = rec ? rec.dieId : pool[0].id;
    let action = rec ? rec.action : 'strike';
    const oppPool = cur.activeTurn === 'attacker' ? cur.defenderPool : cur.attackerPool;
    const oppWeapon = cur.activeTurn === 'attacker' ? cur.defenderWeapon : cur.attackerWeapon;
    const die = pool.find((d) => d.id === dieId) || pool[0];
    if (
      action === 'parry' &&
      (cur.duffUpActive ||
        oppPool.length === 0 ||
        (die.status === 'normal' &&
          (oppWeapon.rules.includes('brutal') || !oppPool.some((od) => od.status === 'normal'))))
    ) {
      action = 'strike';
    }

    // Smart Riled auto-decisions during autoComplete
    const isAtk = cur.activeTurn === 'attacker';
    const myOp = isAtk ? attacker : defender;
    const oppOp = isAtk ? defender : attacker;
    const myWeapon = isAtk ? cur.attackerWeapon : cur.defenderWeapon;
    const oppHp = isAtk ? cur.defenderHp : cur.attackerHp;
    const baseStrike = die.status === 'crit' ? myWeapon.dmgCrit : myWeapon.dmgNormal;
    if (
      action === 'strike' &&
      isNonGrotNob(myOp) &&
      myOp.order === 'engage' &&
      (isAtk ? cur.attackerStartedWithRiled && !cur.attackerSpentRiled : cur.defenderStartedWithRiled && !cur.defenderSpentRiled) &&
      oppHp > baseStrike &&
      oppHp <= baseStrike + 3
    ) {
      cur = {
        ...cur,
        attackerRiledStrikeArmed: isAtk ? true : cur.attackerRiledStrikeArmed,
        defenderRiledStrikeArmed: isAtk ? cur.defenderRiledStrikeArmed : true,
      };
    }
    if (
      action === 'strike' &&
      die.status === 'normal' &&
      isNonGrotNob(oppOp) &&
      oppOp.order === 'engage' &&
      (isAtk ? cur.defenderStartedWithRiled && !cur.defenderSpentRiled : cur.attackerStartedWithRiled && !cur.attackerSpentRiled) &&
      baseStrike >= 4
    ) {
      cur = {
        ...cur,
        attackerRiledIgnoreEnabled: isAtk ? cur.attackerRiledIgnoreEnabled : true,
        defenderRiledIgnoreEnabled: isAtk ? true : cur.defenderRiledIgnoreEnabled,
      };
    }

    cur = resolveMeleeStep(cur, die.id, action, attacker, defender, attackerTeam, defenderTeam);
  }
  return cur;
}
