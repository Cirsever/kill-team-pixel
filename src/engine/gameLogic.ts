import type {
  AiDifficulty,
  BattlefieldZoneToken,
  CritOpCard,
  EquipmentId,
  FloatingEffect,
  FloorLevel,
  GameMode,
  GameOverReason,
  GameState,
  KillzoneMap,
  MatchClockConfig,
  OperativeInstance,
  OrderState,
  PloyCard,
  PrimaryOpChoice,
  RosterDefinition,
  SquadCustomConfig,
  TacOpCard,
  TargetingPreview,
  TeamRuntimeState,
  TeamSide,
  TurnActionKey,
  WeaponProfile,
} from '../types/game';
import { applySquadCustomizationsToRoster } from '../data/loadouts';
import {
  applyPostDefenseMitigation,
  autoCompleteMeleeDuel,
  createMeleeDuel,
  createMeleePreview,
  createShootingPreview,
  createShootingSequence,
  executeMeleeAttackerRoll,
  executeShootingAttackRoll,
  getBestMeleeWeapon,
  isNonGrotNob,
  rollD3,
  rollD6,
} from './combat';
import {
  areOperativesOnSameFloor,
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
  isHeavyWeaponBlockedByMove,
  isPointInStorm,
  isValidStandingSpot,
  pointToRectDist,
} from './geometry';

let effectSeq = 1;
export function makeEffect(
  partial: Omit<FloatingEffect, 'id' | 'createdAt'>
): FloatingEffect {
  return {
    ...partial,
    id: `fx_${effectSeq++}`,
    createdAt: Date.now(),
  };
}

export function createInitialGameState(params: {
  mode: GameMode;
  onlineRole?: TeamSide;
  roomCode?: string;
  aiDifficulty: AiDifficulty;
  coachMode: boolean;
  isTutorial?: boolean;
  playerRoster: RosterDefinition;
  enemyRoster: RosterDefinition;
  killzone: KillzoneMap;
  critOp: CritOpCard;
  playerTacOp: TacOpCard;
  enemyTacOp: TacOpCard;
  playerPrimaryOp: PrimaryOpChoice;
  enemyPrimaryOp: PrimaryOpChoice;
  playerEquipment?: EquipmentId[];
  enemyEquipment?: EquipmentId[];
  playerSquadCustom?: SquadCustomConfig;
  enemySquadCustom?: SquadCustomConfig;
  playerSubOptionId?: string;
  enemySubOptionId?: string;
  clockConfig?: MatchClockConfig;
}): GameState {
  const {
    mode,
    onlineRole,
    roomCode,
    aiDifficulty,
    coachMode,
    isTutorial = false,
    playerRoster: rawPlayerRoster,
    enemyRoster: rawEnemyRoster,
    killzone,
    critOp,
    playerTacOp,
    enemyTacOp,
    playerPrimaryOp,
    enemyPrimaryOp,
    playerEquipment = ['eq_smoke_grenade', 'eq_purity_talisman'],
    enemyEquipment = ['eq_frag_pack', 'eq_climbing_rope'],
    playerSquadCustom,
    enemySquadCustom,
    playerSubOptionId,
    enemySubOptionId,
    clockConfig,
  } = params;

  const playerRoster = applySquadCustomizationsToRoster(
    rawPlayerRoster,
    playerSquadCustom
  );
  const enemyRoster = applySquadCustomizationsToRoster(
    rawEnemyRoster,
    enemySquadCustom
  );

  const clonedKillzone: KillzoneMap = {
    ...killzone,
    terrains: killzone.terrains.map((t) => ({ ...t })),
    objectives: killzone.objectives.map((o) => ({ ...o })),
  };

  // Cover-aligned anchor X slots behind our symmetric Drop Zone barricades/walls (x=2.8..5.4, 9.6..12.4, 16.2..19.0)
  const coverLaneSlots6 = [3.6, 5.0, 10.2, 11.8, 16.8, 18.1];
  const coverLaneSlots8 = [3.4, 4.8, 8.2, 10.1, 11.9, 13.8, 16.7, 18.2];

  const deploySide = (
    roster: RosterDefinition,
    side: TeamSide,
    eq: EquipmentId[],
    squadCustom?: SquadCustomConfig
  ): OperativeInstance[] => {
    const count = roster.operatives.length;
    const baseY = side === 'player' ? 26.6 : 3.4;
    const minX = clonedKillzone.id === 'fenris_rig' ? 3.2 : 2.6;
    const maxX =
      clonedKillzone.boardWidth - (clonedKillzone.id === 'fenris_rig' ? 3.2 : 2.6);
    const step = count > 1 ? (maxX - minX) / (count - 1) : 0;
    const bonusHp = eq.includes('eq_med_stimms') ? 1 : 0;

    return roster.operatives.map((tmpl, idx) => {
      const slotArr =
        count === 6 ? coverLaneSlots6 : count === 8 ? coverLaneSlots8 : null;
      const rawX = slotArr ? slotArr[idx] : minX + step * idx;
      const x = Math.round(Math.max(minX, Math.min(maxX, rawX)) * 10) / 10;
      const y =
        Math.round(
          (baseY + (idx % 2 === 0 ? 0 : side === 'player' ? 0.35 : -0.35)) * 10
        ) / 10;

      // KT3E Core Rule: Operatives deploy in Conceal (▼隐蔽) behind Drop Zone cover by default unless overridden!
      const custom = squadCustom?.[tmpl.templateId];
      const initialOrder: OrderState = custom?.initialOrder ?? 'conceal';
      const isLotd = roster.id === 'lotd_spectral';
      const hasLotdGrasp = tmpl.passives.some((p) => p.id === 'lotd_grasp');
      // Authentic Arrive in Time of Need: Sergeant + Ancient (first 2) deploy on board; rest start in Reserve!
      const startInReserve = isLotd && idx >= 2;
      const startPyro = isLotd ? (hasLotdGrasp ? 2 : 1) : undefined;

      return {
        uid: `${side}_${idx}_${tmpl.templateId}`,
        side,
        template: tmpl,
        x,
        y,
        hp: tmpl.wounds + bonusHp,
        maxHp: tmpl.wounds + bonusHp,
        ap: tmpl.apl,
        maxAp: tmpl.apl,
        aplModifier: 0,
        order: initialOrder,
        orderDeclaredThisActivation: false,
        activatedThisTurn: false,
        counteractedThisTurn: false,
        isCounteracting: false,
        hasMovedThisActivation: false,
        hasDashedThisActivation: false,
        hasChargedThisTurn: false,
        hasShotHeavyThisActivation: false,
        heavyShotRuleThisActivation: null,
        actionsPerformedThisTurn: [],
        shootCountThisActivation: 0,
        fightCountThisActivation: 0,
        ironHaloUsed: false,
        fangSaveUsed: false,
        onGuard: false,
        obscuredBuff: false,
        omnispexScanned: false,
        markerlights: 0,
        implanted: false,
        isChampionTarget: idx === 0,
        inReserve: startInReserve,
        pyromortisBoost: startPyro,
        riledTokens: tmpl.sprite.startsWith('nob_') && !tmpl.templateId.includes('grot') ? 0 : undefined,
        usedOnceBattleActions: [],
        usedOnceTurnActions: [],
        personalGearIds: custom?.personalGearIds
          ? [...custom.personalGearIds]
          : [],
        facing: side === 'player' ? 'right' : 'left',
      };
    });
  };

  const playerOps = deploySide(
    playerRoster,
    'player',
    playerEquipment,
    playerSquadCustom
  );
  const enemyOps = deploySide(
    enemyRoster,
    'enemy',
    enemyEquipment,
    enemySquadCustom
  );

  const zoneTokens: BattlefieldZoneToken[] = [];
  if (playerRoster.id === 'sw_wolf_scouts') {
    zoneTokens.push({
      id: 'storm_player',
      type: 'storm',
      owner: 'player',
      x: 11.0,
      y: 18.5,
      radius: 6.0,
      label: '我方元素风暴 (6")',
    });
  }
  if (enemyRoster.id === 'sw_wolf_scouts') {
    zoneTokens.push({
      id: 'storm_enemy',
      type: 'storm',
      owner: 'enemy',
      x: 11.0,
      y: 11.5,
      radius: 6.0,
      label: '敌方元素风暴 (6")',
    });
  }
  if (playerRoster.id === 'lotd_spectral') {
    zoneTokens.push(
      {
        id: 'manifest_player_1',
        type: 'manifestation',
        owner: 'player',
        x: 6.5,
        y: 23.0,
        radius: 1.8,
        label: '蓝方显现信标 I',
      },
      {
        id: 'manifest_player_2',
        type: 'manifestation',
        owner: 'player',
        x: 15.5,
        y: 23.0,
        radius: 1.8,
        label: '蓝方显现信标 II',
      }
    );
  }
  if (enemyRoster.id === 'lotd_spectral') {
    zoneTokens.push(
      {
        id: 'manifest_enemy_1',
        type: 'manifestation',
        owner: 'enemy',
        x: 6.5,
        y: 7.0,
        radius: 1.8,
        label: '红方显现信标 I',
      },
      {
        id: 'manifest_enemy_2',
        type: 'manifestation',
        owner: 'enemy',
        x: 15.5,
        y: 7.0,
        radius: 1.8,
        label: '红方显现信标 II',
      }
    );
  }

  const pBonusCp =
    playerRoster.operatives.some((o) =>
      o.passives.some(
        (p) =>
          p.id === 'rune_prophecy' ||
          p.id === 'control_edict' ||
          p.id === 'art_of_kauyon'
      )
    )
      ? 1
      : 0;

  const eBonusCp =
    enemyRoster.operatives.some((o) =>
      o.passives.some(
        (p) =>
          p.id === 'rune_prophecy' ||
          p.id === 'control_edict' ||
          p.id === 'art_of_kauyon'
      )
    )
      ? 1
      : 0;

  const playerState: TeamRuntimeState = {
    side: 'player',
    roster: playerRoster,
    cp: 2 + pBonusCp,
    lastCpGain: 2 + pBonusCp,
    lastCpGainReason:
      pBonusCp > 0 ? '开局基础 2CP + 领袖专长 +1CP' : '开局基础补给 +2CP',
    activePloys: [],
    selectedSubOptionId:
      playerSubOptionId &&
      playerRoster.subOptions?.some((o) => o.id === playerSubOptionId)
        ? playerSubOptionId
        : (playerRoster.subOptions?.[0]?.id ?? ''),
    equipment: playerEquipment,
    usedEquipmentIds: [],
    tacOp: playerTacOp,
    tacOpRevealed: false,
    tacOpProgress: 0,
    primaryOp: playerPrimaryOp,
    startingOperatives: playerOps.length,
    score: { critVp: 0, tacVp: 0, killVp: 0, primaryBonusVp: 0 },
    freeRerollAvailable:
      playerRoster.id === 'sw_wolf_scouts' ||
      playerEquipment.includes('eq_purity_talisman'),
    usedWolfteethThisTurn: false,
  };

  const enemyState: TeamRuntimeState = {
    side: 'enemy',
    roster: enemyRoster,
    cp: 2 + eBonusCp,
    lastCpGain: 2 + eBonusCp,
    lastCpGainReason:
      eBonusCp > 0 ? '开局基础 2CP + 领袖专长 +1CP' : '开局基础补给 +2CP',
    activePloys: [],
    selectedSubOptionId:
      enemySubOptionId &&
      enemyRoster.subOptions?.some((o) => o.id === enemySubOptionId)
        ? enemySubOptionId
        : (enemyRoster.subOptions?.[0]?.id ?? ''),
    equipment: enemyEquipment,
    usedEquipmentIds: [],
    tacOp: enemyTacOp,
    tacOpRevealed: false,
    tacOpProgress: 0,
    primaryOp: enemyPrimaryOp,
    startingOperatives: enemyOps.length,
    score: { critVp: 0, tacVp: 0, killVp: 0, primaryBonusVp: 0 },
    freeRerollAvailable:
      enemyRoster.id === 'sw_wolf_scouts' ||
      enemyEquipment.includes('eq_purity_talisman'),
    usedWolfteethThisTurn: false,
  };

  const resolvedClock: MatchClockConfig = clockConfig ?? {
    enabled: true,
    stepSeconds: 60,
    reserveSeconds: 180,
    blitzSeconds: 10,
  };

  return {
    screen: 'battle',
    mode,
    onlineRole,
    roomCode,
    clockConfig: resolvedClock,
    playerReserveSeconds: resolvedClock.reserveSeconds,
    enemyReserveSeconds: resolvedClock.reserveSeconds,
    targetMoveFloor: 2,
    floorViewMode: 'all_25d',
    fastDiceMode: false,
    stateVersion: 1,
    aiDifficulty,
    coachMode,
    tutorial: isTutorial
      ? { active: true, step: 1, completedSteps: [] }
      : undefined,
    turningPoint: 1,
    phase: 'deployment',
    deployingSide: 'player',
    deploymentPresetIndex: 0,
    strategyInfo: {
      rolled: false,
      decided: false,
      playerRoll: 0,
      enemyRoll: 0,
      winnerSide: null,
      rerollUsed: false,
      prevInitiativeSide: null,
      stormRepositionedPlayer: false,
      stormRepositionedEnemy: false,
      cpAwardedForTp: false,
    },
    initiativeSide: 'player',
    activeTurnSide: 'player',
    isCounteractWindow: false,
    selectedOperativeId: playerOps[0]?.uid ?? null,
    actionMode: 'idle',
    selectedWeaponId: null,
    selectedUniqueActionId: null,
    killzone: clonedKillzone,
    critOp,
    player: playerState,
    enemy: enemyState,
    operatives: [...playerOps, ...enemyOps],
    zoneTokens,
    shootingModal: null,
    meleeModal: null,
    inspectOperativeId: null,
    battleLog: [
      `📜 战役载入完毕！杀戮区：${clonedKillzone.name}｜主任务：${critOp.name}`,
      `⚡ 开局指挥点：蓝方 ${playerState.cp} CP｜红方 ${enemyState.cp} CP（每个转折点先攻结算后还将持续补给 +1/+2 CP！）`,
      `📍【开局部署与姿态声明】：全队已默认以【▼隐蔽】部署在出发掩体后（免疫首轮平地黑枪）；可自由调整站位或逐人声明【▼隐蔽 / ▲交战】状态！`,
    ],
    aiBanner: null,
    effects: [],
  };
}

export function declareOperativeOrder(
  state: GameState,
  opUid: string,
  nextOrder: OrderState
): GameState {
  const op = state.operatives.find((o) => o.uid === opUid);
  if (!op || op.hp <= 0) return state;

  if (state.phase === 'deployment') {
    const deployer = state.deployingSide ?? 'player';
    if (op.side !== deployer) return state;
    return {
      ...state,
      stateVersion: state.stateVersion + 1,
      selectedOperativeId: op.uid,
      operatives: state.operatives.map((o) =>
        o.uid === op.uid ? { ...o, order: nextOrder } : o
      ),
      battleLog: [
        ...state.battleLog,
        `🛡️ 部署声明：【${op.template.shortName}】开局姿态设为【${
          nextOrder === 'engage' ? '▲ 交战 Engage' : '▼ 隐蔽 Conceal'
        }】。`,
      ].slice(-40),
    };
  }

  if (state.phase === 'firefight') {
    if (op.side !== state.activeTurnSide || op.activatedThisTurn || op.isCounteracting) {
      return state;
    }
    if (op.ap < op.maxAp) {
      return {
        ...state,
        battleLog: [
          ...state.battleLog,
          `⚠️ 桌面规则：【${op.template.shortName}】已消耗行动点，本轮激活内无法中途更改战术姿态！`,
        ].slice(-40),
      };
    }

    return {
      ...state,
      stateVersion: state.stateVersion + 1,
      actionMode: 'idle',
      operatives: state.operatives.map((o) =>
        o.uid === op.uid
          ? { ...o, order: nextOrder, orderDeclaredThisActivation: true }
          : o
      ),
      battleLog: [
        ...state.battleLog,
        `🛡️ 激活声明：【${op.template.shortName}】本轮采取【${
          nextOrder === 'engage' ? '▲ 交战状态 (可射击/常规冲锋)' : '▼ 隐蔽状态 (贴掩体防远程射击)'
        }】！`,
      ].slice(-40),
    };
  }

  return state;
}

export function setTeamDeploymentOrder(
  state: GameState,
  side: TeamSide,
  order: OrderState
): GameState {
  if (state.phase !== 'deployment') return state;
  return {
    ...state,
    stateVersion: state.stateVersion + 1,
    operatives: state.operatives.map((o) =>
      o.side === side && o.hp > 0 ? { ...o, order } : o
    ),
    battleLog: [
      ...state.battleLog,
      `🛡️ 全队姿态统一声明：${side === 'player' ? '蓝方' : '红方'}全体特工设为【${
        order === 'engage' ? '▲ 交战状态' : '▼ 隐蔽状态'
      }】！`,
    ].slice(-40),
  };
}

// ==================== INTERACTIVE OPENING DEPLOYMENT PHASE ====================

export function resolveDropZoneSpot(
  state: GameState,
  op: OperativeInstance,
  rawX: number,
  rawY: number
): { ok: boolean; x: number; y: number; reason?: string } {
  const isPlayer = op.side === 'player';
  const minY = isPlayer ? 26.05 : 0.75;
  const maxY = isPlayer ? 29.25 : 3.95;
  const minX = state.killzone.id === 'fenris_rig' ? 2.7 : 1.1;
  const maxX =
    state.killzone.boardWidth - (state.killzone.id === 'fenris_rig' ? 2.7 : 1.1);

  if (isPlayer && rawY < 25.3) {
    return {
      ok: false,
      x: rawX,
      y: rawY,
      reason: '超出蓝方底线 4" 部署区 (26"–30")',
    };
  }
  if (!isPlayer && rawY > 4.7) {
    return {
      ok: false,
      x: rawX,
      y: rawY,
      reason: '超出红方底线 4" 部署区 (0"–4")',
    };
  }

  const clampedX = Math.max(minX, Math.min(maxX, rawX));
  const clampedY = Math.max(minY, Math.min(maxY, rawY));

  const otherOps = state.operatives.filter((o) => o.uid !== op.uid && o.hp > 0);
  const radii = [0, 0.18, 0.36, 0.65, 1.05, 1.55];
  const angles = [0, Math.PI, Math.PI / 2, -Math.PI / 2, 0.6, -0.6, 2.5, -2.5];

  for (const r of radii) {
    const testAngles = r === 0 ? [0] : angles;
    for (const a of testAngles) {
      const tx = Math.round(Math.max(minX, Math.min(maxX, clampedX + Math.cos(a) * r)) * 20) / 20;
      const ty = Math.round(Math.max(minY, Math.min(maxY, clampedY + Math.sin(a) * r)) * 20) / 20;
      const check = isValidStandingSpot(tx, ty, op, state.killzone, otherOps, false);
      if (check.ok) {
        return { ok: true, x: tx, y: ty };
      }
    }
  }

  return {
    ok: false,
    x: clampedX,
    y: clampedY,
    reason: '该位置被地形阻挡或特工过于密集',
  };
}

export function repositionDeploymentOperative(
  state: GameState,
  opUid: string,
  rawX: number,
  rawY: number
): GameState {
  if (state.phase !== 'deployment') return state;
  const op = state.operatives.find((o) => o.uid === opUid);
  if (!op || op.hp <= 0) return state;

  const activeDeployer = state.deployingSide ?? 'player';
  if (op.side !== activeDeployer) return state;

  const spot = resolveDropZoneSpot(state, op, rawX, rawY);
  if (!spot.ok) {
    return {
      ...state,
      battleLog: [
        ...state.battleLog,
        `⚠️ 无法部署在该处：${spot.reason}。请点击本方 4" 部署区空地！`,
      ].slice(-40),
    };
  }

  return {
    ...state,
    stateVersion: state.stateVersion + 1,
    selectedOperativeId: op.uid,
    operatives: state.operatives.map((o) =>
      o.uid === op.uid
        ? {
            ...o,
            x: spot.x,
            y: spot.y,
            facing: spot.x >= 11 ? 'left' : 'right',
          }
        : o
    ),
    battleLog: [
      ...state.battleLog,
      `📍 调整【${op.template.shortName}】部署坐标至 (${spot.x.toFixed(1)}", ${spot.y.toFixed(1)}")。`,
    ].slice(-40),
  };
}

export function cycleDeploymentFormation(
  state: GameState,
  side: TeamSide
): GameState {
  if (state.phase !== 'deployment') return state;
  const nextPreset = ((state.deploymentPresetIndex ?? 0) + 1) % 4;
  const presetNames = [
    '均衡战线（全线铺开）',
    '左翼突击（主攻 A 点）',
    '右翼包抄（主攻 C 点）',
    '中路矛头（直指 B 点与制高点）',
  ];

  const myOps = state.operatives.filter((o) => o.side === side && o.hp > 0);
  const count = myOps.length;
  if (count === 0) return state;

  const minBound = state.killzone.id === 'fenris_rig' ? 2.8 : 2.0;
  const maxBound =
    state.killzone.boardWidth - (state.killzone.id === 'fenris_rig' ? 2.8 : 2.0);

  let rangeMin = minBound;
  let rangeMax = maxBound;
  if (nextPreset === 1) {
    rangeMin = minBound;
    rangeMax = 10.4;
  } else if (nextPreset === 2) {
    rangeMin = 11.6;
    rangeMax = maxBound;
  } else if (nextPreset === 3) {
    rangeMin = 6.8;
    rangeMax = 15.2;
  }

  let curState: GameState = {
    ...state,
    deploymentPresetIndex: nextPreset,
  };

  myOps.forEach((op, idx) => {
    const step = count > 1 ? (rangeMax - rangeMin) / (count - 1) : 0;
    const targetX = rangeMin + step * idx;
    const frontY = side === 'player' ? 26.5 : 3.5;
    const backY = side === 'player' ? 28.0 : 2.0;
    const targetY = idx % 2 === 0 ? frontY : backY;

    const spot = resolveDropZoneSpot(curState, op, targetX, targetY);
    if (spot.ok) {
      curState = {
        ...curState,
        operatives: curState.operatives.map((o) =>
          o.uid === op.uid
            ? { ...o, x: spot.x, y: spot.y, facing: spot.x >= 11 ? 'left' : 'right' }
            : o
        ),
      };
    }
  });

  return {
    ...curState,
    stateVersion: state.stateVersion + 1,
    battleLog: [
      ...state.battleLog,
      `🔄 已切换开局阵型为【${presetNames[nextPreset]}】（仍可单独点击微调任意特工站位）。`,
    ].slice(-40),
  };
}

export function confirmDeploymentPhase(state: GameState): GameState {
  if (state.phase !== 'deployment') return state;

  // In local Hotseat PVP, let Red deploy after Blue finishes!
  if (state.mode === 'pvp' && (state.deployingSide ?? 'player') === 'player') {
    const firstRed = state.operatives.find((o) => o.side === 'enemy' && o.hp > 0);
    return {
      ...state,
      stateVersion: state.stateVersion + 1,
      deployingSide: 'enemy',
      activeTurnSide: 'enemy',
      selectedOperativeId: firstRed?.uid ?? null,
      battleLog: [
        ...state.battleLog,
        `✅ 蓝方部署锁定！请红方在上方红色 4" 部署区 (0"–4") 内调整站位并确认。`,
      ].slice(-40),
    };
  }

  const firstPlayer = state.operatives.find((o) => o.side === 'player' && o.hp > 0);
  return {
    ...state,
    stateVersion: state.stateVersion + 1,
    phase: 'strategy',
    deployingSide: undefined,
    activeTurnSide: 'player',
    selectedOperativeId: firstPlayer?.uid ?? null,
    battleLog: [
      ...state.battleLog,
      `✅ 开局棋子部署完成！第 1 / 4 转折点开启 —— 请投掷先攻骰决定先后手！`,
    ].slice(-40),
  };
}

export function rollInitiativeDice(
  state: GameState,
  isPlayerReroll = false
): GameState {
  let pRoll = rollD6();
  let eRoll = isPlayerReroll ? state.strategyInfo.enemyRoll : rollD6();
  let tieBreakNote: string | undefined;

  let winnerSide: TeamSide;
  if (pRoll > eRoll) {
    winnerSide = 'player';
  } else if (eRoll > pRoll) {
    winnerSide = 'enemy';
  } else {
    // Tie!
    if (state.turningPoint === 1 || !state.strategyInfo.prevInitiativeSide) {
      const firstTie = pRoll;
      let guard = 0;
      while (pRoll === eRoll && guard < 12) {
        guard++;
        pRoll = rollD6();
        eRoll = rollD6();
      }
      if (pRoll === eRoll) pRoll = Math.min(6, pRoll + 1);
      winnerSide = pRoll > eRoll ? 'player' : 'enemy';
      tieBreakNote = `首轮投出同点 (${firstTie}:${firstTie})，已按规则自动加赛决出胜负！`;
    } else {
      // KT3E Turns 2..4 tie rule: player who did NOT have initiative last TP wins ties!
      winnerSide =
        state.strategyInfo.prevInitiativeSide === 'player' ? 'enemy' : 'player';
      tieBreakNote = `双方同点 (${pRoll}:${eRoll}) —— 按桌面规则由上轮后手方（${
        winnerSide === 'player' ? '蓝方' : '红方'
      }）赢得先攻权！`;
    }
  }

  return {
    ...state,
    stateVersion: state.stateVersion + 1,
    strategyInfo: {
      ...state.strategyInfo,
      rolled: true,
      decided: false,
      playerRoll: pRoll,
      enemyRoll: eRoll,
      winnerSide,
      rerollUsed: isPlayerReroll ? true : state.strategyInfo.rerollUsed,
      tieBreakNote,
    },
  };
}

export function confirmInitiativeChoice(
  state: GameState,
  chosenFirstSide: TeamSide
): GameState {
  const { playerRoll, enemyRoll, winnerSide, tieBreakNote } = state.strategyInfo;
  const logs = [...state.battleLog];
  logs.push(
    `🎲 第 ${state.turningPoint} 轮先攻投骰：蓝方(${playerRoll}) vs 红方(${enemyRoll})${
      tieBreakNote ? ` [${tieBreakNote}]` : ''
    } → ${winnerSide === 'player' ? '蓝方胜出' : '红方胜出'}，决定由【${
      chosenFirstSide === 'player' ? '蓝方先手激活' : '红方先手激活'
    }】！`
  );

  // Authentic KT3E Command Point Supply each Turning Point:
  // TP 1: Both sides gain +1 CP upon entering Strategy Phase (3 CP total standard, plenty for multi-ploy!).
  // TP 2..4: Initiative side gains +1 CP, Non-Initiative side gains +2 CP catch-up!
  let nextPlayer = state.player;
  let nextEnemy = state.enemy;
  const nextFx = [...state.effects];

  if (!state.strategyInfo.cpAwardedForTp) {
    const pGain =
      state.turningPoint === 1 ? 1 : chosenFirstSide === 'player' ? 1 : 2;
    const eGain =
      state.turningPoint === 1 ? 1 : chosenFirstSide === 'enemy' ? 1 : 2;

    nextPlayer = {
      ...state.player,
      cp: state.player.cp + pGain,
      lastCpGain: pGain,
      lastCpGainReason:
        state.turningPoint === 1
          ? '第 1 轮战略补给 +1 CP'
          : chosenFirstSide === 'player'
          ? `第 ${state.turningPoint} 轮先手补给 +1 CP`
          : `第 ${state.turningPoint} 轮后手追赶补给 +2 CP`,
    };

    nextEnemy = {
      ...state.enemy,
      cp: state.enemy.cp + eGain,
      lastCpGain: eGain,
      lastCpGainReason:
        state.turningPoint === 1
          ? '第 1 轮战略补给 +1 CP'
          : chosenFirstSide === 'enemy'
          ? `第 ${state.turningPoint} 轮先手补给 +1 CP`
          : `第 ${state.turningPoint} 轮后手追赶补给 +2 CP`,
    };

    logs.push(
      `⚡【第 ${state.turningPoint} 轮指挥点补给】：蓝方 +${pGain} CP（现 ${nextPlayer.cp} CP）｜红方 +${eGain} CP（现 ${nextEnemy.cp} CP）！同回合可自由叠加发动多个不同团策！`
    );

    nextFx.push(
      makeEffect({
        type: 'callout',
        x: 11.0,
        y: 23.5,
        text: `⚡ 指挥点补给 +${pGain} CP (共 ${nextPlayer.cp} CP)`,
        color: '#ffd54f',
      })
    );
  }

  return {
    ...state,
    phase: state.phase === 'deployment' ? 'strategy' : state.phase,
    deployingSide: undefined,
    stateVersion: state.stateVersion + 1,
    initiativeSide: chosenFirstSide,
    activeTurnSide: chosenFirstSide,
    player: nextPlayer,
    enemy: nextEnemy,
    effects: nextFx.slice(-18),
    strategyInfo: {
      ...state.strategyInfo,
      decided: true,
      cpAwardedForTp: true,
    },
    battleLog: logs.slice(-40),
  };
}

/**
 * Multi-Ploy Activation & Strategy-Phase Toggle:
 * - Players may activate ANY number of distinct Ploys in the same Turning Point as long as CP >= cpCost.
 * - Strategy Ploys are used in Strategy Phase (and can be toggled OFF to refund CP before Firefight starts!).
 * - Firefight Ploys are used in Firefight Phase (including mid-combat inside Shooting/Melee modals!).
 */
export function activateOrTogglePloy(
  state: GameState,
  ploy: PloyCard,
  explicitSide?: TeamSide
): GameState {
  const actingEnemySide =
    explicitSide === 'enemy' ||
    (explicitSide === undefined &&
      ((state.mode === 'pvp' && state.activeTurnSide === 'enemy') ||
        (state.mode === 'online_pvp' && state.onlineRole === 'enemy')));

  const team = actingEnemySide ? state.enemy : state.player;
  const alreadyActive = team.activePloys.includes(ploy.id);

  // In Strategy Phase, clicking an already-selected Strategy Ploy toggles it OFF and refunds CP!
  if (alreadyActive) {
    if (ploy.type === 'strategy' && state.phase === 'strategy') {
      let restoredOps = state.operatives;
      if (ploy.id === 'ploy_sssshhhh' && team.sssshhhhPreMoveCoords) {
        const snap = team.sssshhhhPreMoveCoords;
        restoredOps = state.operatives.map((o) =>
          snap[o.uid] ? { ...o, x: snap[o.uid].x, y: snap[o.uid].y } : o
        );
      }
      const refundedTeam: TeamRuntimeState = {
        ...team,
        cp: team.cp + ploy.cpCost,
        activePloys: team.activePloys.filter((id) => id !== ploy.id),
        sssshhhhPreMoveCoords:
          ploy.id === 'ploy_sssshhhh' ? undefined : team.sssshhhhPreMoveCoords,
      };
      return {
        ...state,
        stateVersion: state.stateVersion + 1,
        operatives: restoredOps,
        player: actingEnemySide ? state.player : refundedTeam,
        enemy: actingEnemySide ? refundedTeam : state.enemy,
        battleLog: [
          ...state.battleLog,
          `↩️ 撤回战略团策【${ploy.name}】，返还 +${ploy.cpCost} CP（当前剩余 ${refundedTeam.cp} CP）。`,
        ].slice(-40),
      };
    }
    return state;
  }

  // Phase timing validation
  if (ploy.type === 'strategy' && state.phase !== 'strategy') {
    return {
      ...state,
      battleLog: [
        ...state.battleLog,
        `⚠️【${ploy.name}】属于「战略团策」，仅可在每轮开头的【战略阶段】发动（交火中请选用「交火团策」）！`,
      ].slice(-40),
    };
  }
  if (ploy.type === 'firefight' && state.phase !== 'firefight') {
    return {
      ...state,
      battleLog: [
        ...state.battleLog,
        `⚠️【${ploy.name}】属于「交火团策」，请在进入【交火阶段】后再叠加发动！`,
      ].slice(-40),
    };
  }

  if (team.cp < ploy.cpCost) return state;

  let nextTeam: TeamRuntimeState = {
    ...team,
    cp: team.cp - ploy.cpCost,
    activePloys: [...team.activePloys, ploy.id],
  };

  let nextOps = state.operatives;
  let nextMeleeModal = state.meleeModal;
  let nextShootingModal = state.shootingModal;
  let extraPloyLog = '';
  const isPlusOneAp = [
    'ploy_bounding_lope',
    'ploy_counter_charge',
    'ploy_wrath_angel',
    'ploy_krump_em',
    'ploy_command_override',
    'ploy_recon_sweep',
    'ploy_lotd_unrelenting_wrath',
  ].includes(ploy.id);

  if (isPlusOneAp && state.selectedOperativeId) {
    nextOps = nextOps.map((o) =>
      o.uid === state.selectedOperativeId ? { ...o, ap: o.ap + 1 } : o
    );
  } else if (ploy.id === 'ploy_nobz_get_stuck_in') {
    const preferred = state.selectedOperativeId
      ? nextOps.find((o) => o.uid === state.selectedOperativeId)
      : undefined;
    const isEligible = (o: OperativeInstance) =>
      o.side === team.side &&
      o.hp > 0 &&
      !o.inReserve &&
      o.order === 'engage' &&
      isNonGrotNob(o) &&
      getEnemiesInControlRange(o, nextOps).length > 0;
    const fighter =
      preferred && isEligible(preferred)
        ? preferred
        : nextOps.find(isEligible);
    if (!fighter) {
      return {
        ...state,
        battleLog: [
          ...state.battleLog,
          '⚠️ 没有处于【⚔️交战】态且 1" 交战区内有敌军的非屁精老大，无法发动【冲进去干架 Get Stuck In】！',
        ].slice(-40),
      };
    }
    const targets = getEnemiesInControlRange(fighter, nextOps).sort(
      (a, b) => a.hp - b.hp
    );
    const enemyTarget = targets[0];
    const weapon = getBestMeleeWeapon(fighter);
    const oppTeamState = actingEnemySide ? state.player : state.enemy;
    const duel = autoCompleteMeleeDuel(
      createMeleeDuel(
        fighter,
        enemyTarget,
        weapon,
        nextTeam,
        oppTeamState,
        nextOps,
        state.zoneTokens
      ),
      fighter,
      enemyTarget,
      nextTeam,
      oppTeamState
    );
    const atkDmgTaken = Math.max(0, fighter.hp - duel.attackerHp);
    const defDmgTaken = Math.max(0, enemyTarget.hp - duel.defenderHp);
    const afterBase: GameState = {
      ...state,
      stateVersion: state.stateVersion + 1,
      player: actingEnemySide ? state.player : nextTeam,
      enemy: actingEnemySide ? nextTeam : state.enemy,
      operatives: nextOps,
      battleLog: [
        ...state.battleLog,
        `⚔️ 战略团策【${ploy.name}】(-${ploy.cpCost} CP)：【${fighter.template.shortName}】立即免费【Fight / Hack / Klobber】迎砍【${enemyTarget.template.shortName}】（造成 ${defDmgTaken} 伤，承受 ${atkDmgTaken} 伤）！`,
      ].slice(-40),
    };
    let finalState = afterBase;
    if (defDmgTaken > 0 || duel.stunAppliedToDef || duel.defenderSpentRiled) {
      finalState = applyDamageToOperative(
        finalState,
        enemyTarget.uid,
        defDmgTaken,
        fighter.uid,
        Boolean(duel.stunAppliedToDef),
        { spentRiledInAction: duel.defenderSpentRiled }
      ).nextState;
    }
    if (atkDmgTaken > 0 || duel.stunAppliedToAtk || duel.attackerSpentRiled) {
      finalState = applyDamageToOperative(
        finalState,
        fighter.uid,
        atkDmgTaken,
        enemyTarget.uid,
        Boolean(duel.stunAppliedToAtk),
        { spentRiledInAction: duel.attackerSpentRiled }
      ).nextState;
    }
    const alivePlayerAfterPloy = finalState.operatives.filter(
      (o) => o.side === 'player' && o.hp > 0
    ).length;
    const aliveEnemyAfterPloy = finalState.operatives.filter(
      (o) => o.side === 'enemy' && o.hp > 0
    ).length;
    if (alivePlayerAfterPloy === 0 || aliveEnemyAfterPloy === 0) {
      return finalizeBattle(finalState);
    }
    return finalState;
  } else if (ploy.id === 'ploy_nobz_duff_up' && nextMeleeModal && !nextMeleeModal.finished) {
    nextMeleeModal = {
      ...nextMeleeModal,
      duffUpActive: true,
      log: [
        ...nextMeleeModal.log,
        '💢「照脸猛揍 Duff Up」生效：本次肉搏序列双方禁止格挡！',
      ],
    };
    extraPloyLog = ' 本次肉搏双方均不可格挡！';
  } else if (
    ploy.id === 'ploy_nobz_up_for_a_scrap' &&
    nextShootingModal &&
    !nextShootingModal.upForAScrapUsed
  ) {
    const defNob = nextOps.find((o) => o.uid === nextShootingModal!.defenderId);
    const atkEnemy = nextOps.find((o) => o.uid === nextShootingModal!.attackerId);
    const netDmg = Math.max(
      0,
      nextShootingModal.totalDamage -
        nextShootingModal.drSavedDamage -
        (nextShootingModal.riledIgnoredDamage ?? 0)
    );
    if (
      defNob &&
      atkEnemy &&
      defNob.side === team.side &&
      isNonGrotNob(defNob) &&
      defNob.order === 'engage' &&
      defNob.hp - netDmg > 0 &&
      edgeDistance(defNob, atkEnemy) <= 2.05
    ) {
      const scrapDmg = rollD3() + 1;
      const baseWithScrap: GameState = {
        ...state,
        stateVersion: state.stateVersion + 1,
        player: actingEnemySide ? state.player : nextTeam,
        enemy: actingEnemySide ? nextTeam : state.enemy,
        shootingModal: {
          ...nextShootingModal,
          upForAScrapUsed: true,
          summaryLines: [
            ...nextShootingModal.summaryLines,
            `💢「干一架正好 Up For A Scrap」：对【${atkEnemy.template.shortName}】反击造成 ${scrapDmg} 点伤害 (1D3+1)！`,
          ],
        },
        battleLog: [
          ...state.battleLog,
          `💢【${defNob.template.shortName}】发动【干一架正好 Up For A Scrap】，反击 2" 内【${atkEnemy.template.shortName}】造成 ${scrapDmg} 伤！`,
        ].slice(-40),
      };
      return applyDamageToOperative(baseWithScrap, atkEnemy.uid, scrapDmg, defNob.uid).nextState;
    }
  } else if (
    (ploy.id === 'ploy_grandfather_gift' ||
      ploy.id === 'ploy_machine_heal' ||
      ploy.id === 'ploy_lotd_spectral_mend') &&
    state.selectedOperativeId
  ) {
    nextOps = nextOps.map((o) =>
      o.uid === state.selectedOperativeId
        ? { ...o, hp: Math.min(o.maxHp, o.hp + 4) }
        : o
    );
  } else if (ploy.id === 'ploy_univ_go_to_ground' && state.selectedOperativeId) {
    nextOps = nextOps.map((o) =>
      o.uid === state.selectedOperativeId
        ? { ...o, order: 'conceal', obscuredBuff: true }
        : o
    );
  } else if (ploy.id === 'ploy_sssshhhh') {
    const dir = actingEnemySide ? 1 : -1;
    const preMoveCoords: Record<string, { x: number; y: number }> = {};
    nextOps = nextOps.map((o) => {
      if (o.side !== team.side || o.hp <= 0 || o.inReserve || o.order !== 'conceal') {
        return o;
      }
      // Step up to 1.8" along Y without crossing solid walls or overlapping bases/enemy 1" CR
      for (const distTry of [1.8, 1.2, 0.7]) {
        const ny = Math.round(Math.max(1.2, Math.min(state.killzone.boardHeight - 1.2, o.y + dir * distTry)) * 10) / 10;
        const spot = isValidStandingSpot(o.x, ny, o, state.killzone, nextOps, false, o.elevation ?? 1);
        if (spot.ok) {
          preMoveCoords[o.uid] = { x: o.x, y: o.y };
          return { ...o, y: ny };
        }
      }
      return o;
    });
    nextTeam = {
      ...nextTeam,
      sssshhhhPreMoveCoords: preMoveCoords,
    };
  }

  const comboCount = nextTeam.activePloys.length;

  return {
    ...state,
    stateVersion: state.stateVersion + 1,
    player: actingEnemySide ? state.player : nextTeam,
    enemy: actingEnemySide ? nextTeam : state.enemy,
    operatives: nextOps,
    meleeModal: nextMeleeModal,
    shootingModal: nextShootingModal,
    battleLog: [
      ...state.battleLog,
      `🏳️ 发动${ploy.type === 'strategy' ? '战略' : '交火'}团策【${ploy.name}】(-${
        ploy.cpCost
      } CP，剩 ${nextTeam.cp} CP)！${extraPloyLog}${
        comboCount >= 2 ? `🔥 本轮已叠加 ${comboCount} 项团策生效中！` : ''
      }`,
    ].slice(-40),
  };
}

/**
 * Allows an operative currently inside a 2-story building footprint to spend 1 AP
 * to climb up to 2F Vantage or descend down to 1F Interior in place!
 */
export function switchOperativeBuildingFloor(
  state: GameState,
  opUid: string,
  targetFloor?: FloorLevel
): GameState {
  if (state.phase !== 'firefight') return state;
  const op = state.operatives.find((o) => o.uid === opUid);
  if (!op || op.hp <= 0 || op.inReserve || op.ap < 1) return state;
  if (!canPerformActionInCounteract(op, 'move')) return state;

  const bld = getVantageBuildingAt(op.x, op.y, state.killzone);
  if (!bld) return state;

  const curFloor = getOperativeFloor(op, state.killzone);
  const nextFloor: FloorLevel = targetFloor ?? (curFloor === 2 ? 1 : 2);
  if (nextFloor === curFloor) return state;

  return {
    ...state,
    stateVersion: state.stateVersion + 1,
    targetMoveFloor: nextFloor,
    lastMoveTrace: {
      side: op.side,
      opUid: op.uid,
      opName: op.template.shortName,
      fromX: op.x,
      fromY: op.y,
      toX: op.x,
      toY: op.y,
      fromFloor: curFloor,
      toFloor: nextFloor,
      actionLabel: nextFloor === 2 ? '攀登至2F▲' : '下撤至1F',
      movedAt: Date.now(),
    },
    operatives: state.operatives.map((o) =>
      o.uid === op.uid
        ? {
            ...o,
            elevation: nextFloor,
            ap: o.ap - 1,
            onGuard: false,
            orderDeclaredThisActivation: true,
            actionsPerformedThisTurn: recordOperativeTurnAction(o, 'move'),
          }
        : o
    ),
    effects: [
      ...state.effects,
      makeEffect({
        type: 'callout',
        x: op.x,
        y: op.y,
        text: nextFloor === 2 ? '🪜 登上 2F▲ 制高点!' : '🏠 进入 1F 室内层!',
        color: nextFloor === 2 ? '#ffd54f' : '#80d8ff',
      }),
    ].slice(-18),
    battleLog: [
      ...state.battleLog,
      `🏢【${op.template.shortName}】在【${bld.name}】内消耗 1AP 从 ${curFloor}F 切换至【${
        nextFloor === 2 ? '▲2F 二层制高露台（享俯射加成）' : '🏠1F 一层室内掩体层'
      }】！`,
    ].slice(-40),
  };
}

export function commitStrategyPhaseToFirefight(state: GameState): GameState {
  if (state.phase !== 'strategy' && state.phase !== 'deployment') return state;

  let workingState: GameState =
    state.phase === 'deployment'
      ? { ...state, phase: 'strategy', deployingSide: undefined }
      : state;
  if (!workingState.strategyInfo.rolled) {
    workingState = rollInitiativeDice(workingState, false);
  }
  if (!workingState.strategyInfo.decided) {
    workingState = confirmInitiativeChoice(
      workingState,
      workingState.strategyInfo.winnerSide || 'player'
    );
  }

  let enemy = { ...workingState.enemy };
  let zoneTokens = [...workingState.zoneTokens];
  const logs = [...workingState.battleLog];

  // Auto-advance Legion of the Damned Manifestation beacons (2" * TP from Drop Zone, max 6") in TP1-3
  if (workingState.turningPoint <= 3) {
    const advance = Math.min(6, workingState.turningPoint * 2);
    for (const side of ['player', 'enemy'] as const) {
      const team = side === 'player' ? workingState.player : workingState.enemy;
      if (team.roster.id !== 'lotd_spectral') continue;
      const targetY = side === 'player' ? Math.max(15.5, 26.0 - advance) : Math.min(14.5, 4.0 + advance);
      const hasBeacons = zoneTokens.some((z) => z.type === 'manifestation' && z.owner === side);
      if (hasBeacons) {
        zoneTokens = zoneTokens.map((z) =>
          z.type === 'manifestation' && z.owner === side ? { ...z, y: targetY } : z
        );
      } else {
        zoneTokens.push(
          {
            id: `manifest_${side}_1`,
            type: 'manifestation',
            owner: side,
            x: 6.5,
            y: targetY,
            radius: 1.8,
            label: `${side === 'player' ? '蓝' : '红'}方显现信标 I`,
          },
          {
            id: `manifest_${side}_2`,
            type: 'manifestation',
            owner: side,
            x: 15.5,
            y: targetY,
            radius: 1.8,
            label: `${side === 'player' ? '蓝' : '红'}方显现信标 II`,
          }
        );
      }
    }
  }

  // In PVE, AI executes Strategic Gambits (Storm placement + up to 2 Strategy Ploys on Veteran if CP >= 3!)
  if (workingState.mode === 'pve') {
    if (enemy.roster.id === 'sw_wolf_scouts') {
      const existingStorm = zoneTokens.find(
        (z) => z.type === 'storm' && z.owner === 'enemy'
      );
      if (existingStorm) {
        zoneTokens = zoneTokens.map((z) =>
          z.id === existingStorm.id ? { ...z, x: 11.0, y: 14.0 } : z
        );
        logs.push('❄️ 敌方狼群侦察兵发动战略弈策：将 6" 元素风暴推进至中场 B 点！');
      }
    }
    const stratPloys = enemy.roster.ploys.filter((p) => p.type === 'strategy');
    const maxAiStrats =
      workingState.aiDifficulty === 'veteran' && enemy.cp >= 3 ? 2 : 1;
    let castCount = 0;
    for (const strat of stratPloys) {
      if (castCount >= maxAiStrats) break;
      if (enemy.cp >= strat.cpCost && !enemy.activePloys.includes(strat.id)) {
        enemy = {
          ...enemy,
          cp: enemy.cp - strat.cpCost,
          activePloys: [...enemy.activePloys, strat.id],
        };
        castCount++;
        logs.push(`🏴 敌方发动战略团策：【${strat.name}】(-${strat.cpCost} CP)！`);
      }
    }
  }

  let readyState: GameState = {
    ...workingState,
    enemy,
    zoneTokens,
    battleLog: logs.slice(-40),
  };

  const firstSide = readyState.initiativeSide;
  const firstOnBoard = readyState.operatives.find(
    (o) => o.side === firstSide && o.hp > 0 && !o.inReserve && !o.activatedThisTurn
  );
  if (!firstOnBoard) {
    const firstTeam = firstSide === 'player' ? readyState.player : readyState.enemy;
    const firstReserve = readyState.operatives.find(
      (o) => o.side === firstSide && o.hp > 0 && o.inReserve
    );
    if (firstReserve && (firstTeam.materialisedThisTurn ?? 0) < 2) {
      readyState = materialiseReserveOperative(readyState, firstReserve.uid);
    }
  }

  const firstCandidate =
    readyState.operatives.find(
      (o) => o.side === firstSide && o.hp > 0 && !o.inReserve && !o.activatedThisTurn
    )?.uid ?? null;

  const finalLogs = [
    ...readyState.battleLog,
    `⚔️ 第 ${readyState.turningPoint} 轮【交火阶段】开始！由${
      firstSide === 'player' ? '我方' : '敌方'
    }率先激活一名特工。`,
  ];

  return {
    ...readyState,
    phase: 'firefight',
    activeTurnSide: firstSide,
    selectedOperativeId: firstCandidate,
    actionMode: 'idle',
    battleLog: finalLogs.slice(-40),
    stateVersion: readyState.stateVersion + 1,
  };
}

export function calculateKillOpVp(deadEnemies: number, startingEnemies: number): number {
  if (startingEnemies <= 0 || deadEnemies <= 0) return 0;
  const ratio = deadEnemies / startingEnemies;
  if (deadEnemies >= startingEnemies) return 6;
  if (ratio >= 0.8) return 5;
  if (ratio >= 0.64) return 4;
  if (ratio >= 0.48) return 3;
  if (ratio >= 0.32) return 2;
  return 1;
}

export function getTotalVp(team: TeamRuntimeState): number {
  return (
    team.score.critVp +
    team.score.tacVp +
    team.score.killVp +
    team.score.primaryBonusVp
  );
}

export function isGrotOperative(op: OperativeInstance): boolean {
  return (
    op.template.templateId === 'nob_bomb_grot' ||
    op.template.templateId === 'nob_gun_grot' ||
    op.template.templateId === 'nob_knife_grot'
  );
}

export function hasNearbyFriendlyGrot(
  op: OperativeInstance,
  operatives: OperativeInstance[],
  radius = 3.05
): boolean {
  if (isGrotOperative(op) || !op.template.sprite.startsWith('nob_')) return false;
  return operatives.some(
    (ally) =>
      ally.side === op.side &&
      ally.hp > 0 &&
      !ally.inReserve &&
      isGrotOperative(ally) &&
      edgeDistance(op, ally) <= radius
  );
}

export function getEffectiveMaxShoots(
  op: OperativeInstance,
  operatives: OperativeInstance[]
): number {
  if (op.template.doubleShootOrFight) return 2;
  if (op.template.sprite.startsWith('lotd_') && (op.pyromortisBoost ?? 1) >= 3) {
    return 2;
  }
  if (
    hasNearbyFriendlyGrot(op, operatives) &&
    op.template.weapons.some(
      (w) => w.type === 'ranged' && w.nameEn.toLowerCase().includes('shoota')
    )
  ) {
    return 2;
  }
  return 1;
}

export function getEffectiveMaxFights(op: OperativeInstance): number {
  if (op.template.doubleShootOrFight) return 2;
  if (op.template.sprite.startsWith('lotd_') && (op.pyromortisBoost ?? 1) >= 3) {
    return 2;
  }
  if (op.template.sprite.startsWith('nob_') && !isGrotOperative(op)) {
    return 2;
  }
  return 1;
}

/**
 * Materialises a reserve Legion of the Damned operative onto a Manifestation beacon (Engage)
 * or inside the team's Drop Zone (keeps chosen order). Max 2 per Turning Point!
 */
export function materialiseReserveOperative(
  state: GameState,
  opUid: string,
  targetX?: number,
  targetY?: number
): GameState {
  const op = state.operatives.find((o) => o.uid === opUid);
  if (!op || !op.inReserve || op.hp <= 0) return state;

  const team = op.side === 'player' ? state.player : state.enemy;
  const usedCount = team.materialisedThisTurn ?? 0;
  if (usedCount >= 2) return state;

  const beacons = state.zoneTokens.filter(
    (z) => z.type === 'manifestation' && z.owner === op.side
  );
  const chosenBeacon = beacons[usedCount % Math.max(1, beacons.length)];
  const defaultX = chosenBeacon ? chosenBeacon.x : op.side === 'player' ? 11.0 : 11.0;
  const defaultY = chosenBeacon ? chosenBeacon.y : op.side === 'player' ? 24.0 : 6.0;
  const seedX = Math.max(1.2, Math.min(state.killzone.boardWidth - 1.2, targetX ?? defaultX));
  const seedY = Math.max(1.2, Math.min(state.killzone.boardHeight - 1.2, targetY ?? defaultY));

  let finalX = seedX;
  let finalY = seedY;
  let foundValid = isValidStandingSpot(
    seedX,
    seedY,
    op,
    state.killzone,
    state.operatives,
    false,
    1
  ).ok;
  if (!foundValid) {
    for (const radius of [0.85, 1.4, 2.0, 2.7]) {
      for (let step = 0; step < 8; step++) {
        const ang = (Math.PI * 2 * step) / 8;
        const cx = Math.max(
          1.1,
          Math.min(state.killzone.boardWidth - 1.1, seedX + Math.cos(ang) * radius)
        );
        const cy = Math.max(
          1.1,
          Math.min(state.killzone.boardHeight - 1.1, seedY + Math.sin(ang) * radius)
        );
        if (
          isValidStandingSpot(cx, cy, op, state.killzone, state.operatives, false, 1).ok
        ) {
          finalX = cx;
          finalY = cy;
          foundValid = true;
          break;
        }
      }
      if (foundValid) break;
    }
  }

  const inDropZone = op.side === 'player' ? finalY >= 24.5 : finalY <= 5.5;
  const nextOrder: OrderState = inDropZone ? op.order : 'engage';
  const hasGrasp = op.template.passives.some((p) => p.id === 'lotd_grasp');
  const pyroLevel = Math.min(4, Math.max(1, state.turningPoint) + (hasGrasp ? 1 : 0));
  const effectiveApl = pyroLevel >= 2 ? 3 : op.template.apl;

  const nextOps = state.operatives.map((o) =>
    o.uid === opUid
      ? {
          ...o,
          inReserve: false,
          x: Math.round(finalX * 10) / 10,
          y: Math.round(finalY * 10) / 10,
          elevation: 1 as const,
          order: nextOrder,
          ap: effectiveApl,
          maxAp: effectiveApl,
          pyromortisBoost: pyroLevel,
          activatedThisTurn: false,
        }
      : o
  );

  const nextTeam: TeamRuntimeState = {
    ...team,
    materialisedThisTurn: usedCount + 1,
  };

  return {
    ...state,
    operatives: nextOps,
    player: op.side === 'player' ? nextTeam : state.player,
    enemy: op.side === 'enemy' ? nextTeam : state.enemy,
    selectedOperativeId: opUid,
    effects: [
      ...state.effects,
      makeEffect({
        type: 'callout',
        x: finalX,
        y: finalY,
        text: `🔥 显现降临!`,
        color: '#ff7b2e',
      }),
    ],
    battleLog: [
      ...state.battleLog,
      `🔥【应需降临】${
        op.side === 'player' ? '蓝方' : '红方'
      }咒缚预备队【${op.template.shortName}】凭空显现落场（亡火 ${pyroLevel} 级，本轮第 ${
        usedCount + 1
      }/2 名增援）！`,
    ].slice(-40),
    stateVersion: state.stateVersion + 1,
  };
}

export function recordOperativeTurnAction(
  op: OperativeInstance,
  action: TurnActionKey
): TurnActionKey[] {
  const existing = op.actionsPerformedThisTurn ?? [];
  return existing.includes(action) ? existing : [...existing, action];
}

export function canPerformActionInCounteract(
  op: OperativeInstance,
  action: TurnActionKey
): boolean {
  if (!op.isCounteracting) return true;
  return !(op.actionsPerformedThisTurn ?? []).includes(action);
}

export function canOperativeIgnoreHeavyMoveLimit(
  op: OperativeInstance,
  team: TeamRuntimeState
): boolean {
  return (
    team.activePloys.includes('ploy_montka') ||
    team.activePloys.includes('ploy_tau_montka') ||
    team.activePloys.includes('lotd_burning_vanguard') ||
    op.template.passives.some((p) => p.id === 'lotd_burning_vanguard')
  );
}

export function collectBlastOrTorrentSecondaryTargets(
  state: GameState,
  attacker: OperativeInstance,
  primaryTarget: OperativeInstance,
  weapon: WeaponProfile,
  options?: { ignoreHeavyMoveLimit?: boolean }
): Array<{
  target: OperativeInstance;
  preview: TargetingPreview;
  kind: 'blast_2' | 'torrent_2';
}> {
  const isBlast = weapon.rules.includes('blast_2');
  const isTorrent = !isBlast && weapon.rules.includes('torrent_2');
  if (!isBlast && !isTorrent) return [];

  const kind: 'blast_2' | 'torrent_2' = isBlast ? 'blast_2' : 'torrent_2';
  const atkTeam = attacker.side === 'player' ? state.player : state.enemy;
  const ignoreHeavy =
    options?.ignoreHeavyMoveLimit ?? canOperativeIgnoreHeavyMoveLimit(attacker, atkTeam);

  const candidates = state.operatives.filter(
    (o) =>
      o.hp > 0 &&
      !o.inReserve &&
      o.side === primaryTarget.side &&
      o.uid !== primaryTarget.uid &&
      areOperativesOnSameFloor(primaryTarget, o) &&
      edgeDistance(primaryTarget, o) <= 2.05
  );

  const resolved: Array<{
    target: OperativeInstance;
    preview: TargetingPreview;
    kind: 'blast_2' | 'torrent_2';
  }> = [];

  for (const candidate of candidates) {
    const preview = evaluateShootingTarget(
      attacker,
      candidate,
      weapon,
      state.killzone,
      state.operatives,
      state.zoneTokens,
      isBlast
        ? {
            ignoreConcealCoverRestriction: true,
            ignoreHeavyMoveLimit: true,
            ignoreCounteractRepeatLock: true,
            blastOrigin: { x: primaryTarget.x, y: primaryTarget.y },
          }
        : {
            ignoreHeavyMoveLimit: ignoreHeavy,
            ignoreCounteractRepeatLock: true,
          }
    );
    if (preview.valid) {
      resolved.push({ target: candidate, preview, kind });
    }
  }
  return resolved;
}

export function resolveBlastOrTorrentSecondariesImmediate(
  state: GameState,
  attackerUid: string,
  primaryTargetUid: string,
  weapon: WeaponProfile,
  options?: { ignoreHeavyMoveLimit?: boolean }
): GameState {
  if (state.screen === 'gameover' || state.phase === 'battle_end') return state;
  const attacker = state.operatives.find((o) => o.uid === attackerUid);
  const primaryTarget = state.operatives.find((o) => o.uid === primaryTargetUid);
  if (!attacker || !primaryTarget) return state;

  const secondaries = collectBlastOrTorrentSecondaryTargets(
    state,
    attacker,
    primaryTarget,
    weapon,
    options
  );
  if (secondaries.length === 0) return state;

  let curState = state;
  for (const sec of secondaries) {
    const liveAttacker = curState.operatives.find((o) => o.uid === attackerUid);
    const liveTarget = curState.operatives.find((o) => o.uid === sec.target.uid);
    if (!liveAttacker || !liveTarget || liveTarget.hp <= 0 || liveTarget.inReserve) continue;

    const atkTeam = liveAttacker.side === 'player' ? curState.player : curState.enemy;
    const defTeam = liveTarget.side === 'player' ? curState.player : curState.enemy;
    const seq = createShootingSequence(
      liveAttacker,
      liveTarget,
      weapon,
      sec.preview,
      atkTeam,
      defTeam,
      curState.operatives,
      curState.zoneTokens
    );
    const mit = applyPostDefenseMitigation(seq.totalDamage, liveTarget, defTeam);
    const stunHit = weapon.rules.includes('stun') && seq.finalCritHits > 0;
    if (seq.ironHaloSaved > 0) {
      curState = {
        ...curState,
        operatives: curState.operatives.map((o) =>
          o.uid === liveTarget.uid ? { ...o, ironHaloUsed: true } : o
        ),
      };
    }
    curState = applyDamageToOperative(
      curState,
      liveTarget.uid,
      mit.finalDmg,
      liveAttacker.uid,
      stunHit,
      {
        isCritOrDevastatingOnly: (seq.riledEligibleNormalDamage ?? 0) === 0,
        allowAutoRiledIgnore:
          (seq.riledEligibleNormalDamage ?? 0) > 0 && mit.finalDmg >= 4,
      }
    ).nextState;

    const label = sec.kind === 'blast_2' ? '💥「爆破 2"」' : '🔥「洪流 2"」';
    curState = {
      ...curState,
      battleLog: [
        ...curState.battleLog,
        `${label}独立投骰结算波及【${liveTarget.template.shortName}】(-${mit.finalDmg} HP)！`,
      ].slice(-40),
    };
  }

  const alivePlayer = curState.operatives.filter((o) => o.side === 'player' && o.hp > 0).length;
  const aliveEnemy = curState.operatives.filter((o) => o.side === 'enemy' && o.hp > 0).length;
  if (alivePlayer === 0 || aliveEnemy === 0) {
    return finalizeBattle(curState);
  }
  return curState;
}

export function enterGuardOverwatch(
  state: GameState,
  actorUid: string
): GameState {
  if (state.phase !== 'firefight') return state;
  const actor = state.operatives.find((o) => o.uid === actorUid);
  if (!actor || actor.hp <= 0 || actor.inReserve || actor.ap < 1 || actor.onGuard || actor.isCounteracting) {
    return state;
  }
  if (!canPerformActionInCounteract(actor, 'guard')) return state;
  if (getEnemiesInControlRange(actor, state.operatives).length > 0) return state;
  if (actor.order === 'conceal' && actor.ap < actor.maxAp) return state;

  const team = actor.side === 'player' ? state.player : state.enemy;
  const ignoreHeavy = canOperativeIgnoreHeavyMoveLimit(actor, team);
  const hasUsableRanged = actor.template.weapons.some(
    (w) => w.type === 'ranged' && !isHeavyWeaponBlockedByMove(actor, w, ignoreHeavy).blocked
  );
  if (!hasUsableRanged) return state;

  return {
    ...state,
    stateVersion: state.stateVersion + 1,
    operatives: state.operatives.map((o) =>
      o.uid === actor.uid
        ? {
            ...o,
            ap: o.ap - 1,
            order: 'engage',
            orderDeclaredThisActivation: true,
            onGuard: true,
            actionsPerformedThisTurn: recordOperativeTurnAction(o, 'guard'),
          }
        : o
    ),
    battleLog: [
      ...state.battleLog,
      `👁️【${actor.template.shortName}】进入【警戒架枪 Guard】状态，随时反应射击暴露移动的敌军！`,
    ].slice(-40),
  };
}

export function getEligibleCounteractOperatives(
  state: GameState,
  side: TeamSide
): OperativeInstance[] {
  const team = side === 'player' ? state.player : state.enemy;
  const isWolfScouts = team.roster.id === 'sw_wolf_scouts';
  const isLotd = team.roster.id === 'lotd_spectral';
  return state.operatives.filter((o) => {
    if (
      o.side !== side ||
      o.hp <= 0 ||
      o.inReserve ||
      !o.activatedThisTurn ||
      o.counteractedThisTurn
    ) {
      return false;
    }
    if (o.order === 'engage') return true;
    // Wolf Scouts exception: Concealed operative inside friendly 6" Elemental Storm may Counteract
    if (isWolfScouts && isPointInStorm(o.x, o.y, side, state.zoneTokens)) {
      return true;
    }
    // Legion of the Damned exception: Spectral Flame (Pyromortis) Lv.2+ may Counteract on Conceal
    if (isLotd && ((o.pyromortisBoost ?? state.turningPoint) >= 2 || state.turningPoint >= 2)) {
      return true;
    }
    return false;
  });
}

export function grantOrFlipNobzRiled(
  state: GameState,
  opUid: string,
  options?: {
    flipToEngage?: boolean;
    grantRiled?: boolean;
    sourceLabel?: string;
  }
): { nextState: GameState; flipped: boolean; gainedRiled: boolean } {
  const op = state.operatives.find((o) => o.uid === opUid);
  if (!op || op.hp <= 0 || !isNonGrotNob(op)) {
    return { nextState: state, flipped: false, gainedRiled: false };
  }
  const shouldFlip = Boolean(options?.flipToEngage) && op.order === 'conceal';
  const shouldGain = (options?.grantRiled ?? true) && (op.riledTokens ?? 0) < 1;
  if (!shouldFlip && !shouldGain) {
    return { nextState: state, flipped: false, gainedRiled: false };
  }
  const tagParts: string[] = [];
  if (shouldFlip) tagParts.push('翻转为⚔️交战');
  if (shouldGain) tagParts.push('获得😡激怒');
  return {
    flipped: shouldFlip,
    gainedRiled: shouldGain,
    nextState: {
      ...state,
      stateVersion: state.stateVersion + 1,
      operatives: state.operatives.map((o) =>
        o.uid === opUid
          ? {
              ...o,
              order: shouldFlip ? 'engage' : o.order,
              riledTokens: shouldGain ? 1 : o.riledTokens,
            }
          : o
      ),
      battleLog: [
        ...state.battleLog,
        `😡【${op.template.shortName}】(${options?.sourceLabel ?? '强者为王'})：${tagParts.join(' + ')}！`,
      ].slice(-40),
    },
  };
}

export function applyDamageToOperative(
  state: GameState,
  targetId: string,
  damage: number,
  attackerId?: string,
  stunApplied = false,
  opts?: {
    spentRiledInAction?: boolean;
    gainedRiledInAction?: boolean;
    allowAutoRiledIgnore?: boolean;
    isCritOrDevastatingOnly?: boolean;
    riledIgnoreRollOverride?: number;
  }
): {
  nextState: GameState;
  killed: boolean;
  savedByFang: boolean;
  riledIgnoredDamage: number;
} {
  if (damage <= 0 && !stunApplied) {
    if (opts?.spentRiledInAction) {
      return {
        nextState: {
          ...state,
          operatives: state.operatives.map((op) =>
            op.uid === targetId ? { ...op, riledTokens: 0 } : op
          ),
        },
        killed: false,
        savedByFang: false,
        riledIgnoredDamage: 0,
      };
    }
    return { nextState: state, killed: false, savedByFang: false, riledIgnoredDamage: 0 };
  }

  let savedByFang = false;
  let killed = false;
  let fangUidUsed: string | null = null;

  const targetBefore = state.operatives.find((o) => o.uid === targetId);
  if (!targetBefore || targetBefore.hp <= 0) {
    return { nextState: state, killed: false, savedByFang: false, riledIgnoredDamage: 0 };
  }

  let riledIgnoredDamage = 0;
  let riledIgnoreRollUsed = 0;
  let spentRiledHere = Boolean(opts?.spentRiledInAction);
  let effectiveDamage = damage;

  if (
    opts?.allowAutoRiledIgnore &&
    !opts?.spentRiledInAction &&
    !opts?.gainedRiledInAction &&
    !opts?.isCritOrDevastatingOnly &&
    effectiveDamage > 0 &&
    isNonGrotNob(targetBefore) &&
    targetBefore.order === 'engage' &&
    (targetBefore.riledTokens ?? 0) > 0
  ) {
    riledIgnoreRollUsed = opts.riledIgnoreRollOverride ?? rollD6();
    riledIgnoredDamage = Math.min(effectiveDamage, riledIgnoreRollUsed);
    effectiveDamage = Math.max(0, effectiveDamage - riledIgnoredDamage);
    spentRiledHere = true;
  }

  let newHp = Math.max(0, targetBefore.hp - effectiveDamage);

  if (newHp === 0 && targetBefore.template.sprite.startsWith('sw_')) {
    const fang = state.operatives.find(
      (ally) =>
        ally.hp > 0 &&
        ally.side === targetBefore.side &&
        !ally.fangSaveUsed &&
        ally.template.passives.some((p) => p.id === 'morkai_vigil') &&
        edgeDistance(ally, targetBefore) <= 3.05
    );
    if (fang) {
      newHp = 1;
      savedByFang = true;
      fangUidUsed = fang.uid;
    }
  }

  if (newHp === 0) {
    killed = true;
  }

  const actualDmg = Math.max(0, targetBefore.hp - newHp);
  const attacker = attackerId ? state.operatives.find((o) => o.uid === attackerId) : undefined;
  let implantScoredSide: TeamSide | null = null;

  const updatedOps = state.operatives.map((op) => {
    if (fangUidUsed && op.uid === fangUidUsed) {
      return { ...op, fangSaveUsed: true };
    }
    if (attackerId && op.uid === attackerId && op.uid !== targetId) {
      return {
        ...op,
        damageDealt: (op.damageDealt ?? 0) + actualDmg,
        killsCount: (op.killsCount ?? 0) + (killed ? 1 : 0),
      };
    }
    if (op.uid !== targetId) return op;

    const nextImplanted =
      op.implanted ||
      Boolean(
        attacker &&
          effectiveDamage > 0 &&
          (attacker.side === 'player' ? state.player.tacOp.id : state.enemy.tacOp.id) ===
            'implant'
      );

    if (!op.implanted && nextImplanted && attacker) {
      implantScoredSide = attacker.side;
    }

    const gainRiled =
      !killed &&
      actualDmg > 0 &&
      !spentRiledHere &&
      isNonGrotNob(op);

    const immuneToAplMod =
      op.template.passives.some((p) => p.id === 'gear_nobz_bosspole') &&
      !isGrotOperative(op);
    const applyStun = stunApplied && !killed && !immuneToAplMod;
    const nextAplMod = applyStun ? Math.max(-1, op.aplModifier - 1) : op.aplModifier;
    const apDelta = nextAplMod - op.aplModifier;

    return {
      ...op,
      hp: newHp,
      implanted: nextImplanted,
      riledTokens: killed ? 0 : spentRiledHere ? 0 : gainRiled ? 1 : op.riledTokens,
      aplModifier: killed ? 0 : nextAplMod,
      ap: killed ? 0 : applyStun ? Math.max(0, op.ap + apDelta) : op.ap,
      isCounteracting: killed ? false : op.isCounteracting,
      onGuard: killed ? false : applyStun ? false : op.onGuard,
      stunUntilNextActivation: killed ? false : applyStun ? true : op.stunUntilNextActivation,
      hitFlashUntil: Date.now() + 450,
    };
  });

  let nextPlayer = { ...state.player, score: { ...state.player.score } };
  let nextEnemy = { ...state.enemy, score: { ...state.enemy.score } };
  const logs = [...state.battleLog];
  const fx = [...state.effects];

  if (riledIgnoredDamage > 0) {
    logs.push(
      `😡【${targetBefore.template.shortName}】消耗【激怒】投出 ${riledIgnoreRollUsed} (1D6)，免疫 ${riledIgnoredDamage} 点伤害！`
    );
  }

  if (
    !killed &&
    actualDmg > 0 &&
    !spentRiledHere &&
    isNonGrotNob(targetBefore) &&
    (targetBefore.riledTokens ?? 0) < 1
  ) {
    logs.push(
      `😡【${targetBefore.template.shortName}】挨揍激发【激怒 Riled】标记！（【⚔️交战】态下可消耗投 1D6 免伤或肉搏追加 +1D3 伤）`
    );
  }

  if (effectiveDamage > 0 || riledIgnoredDamage > 0) {
    fx.push(
      makeEffect({
        type: 'damage',
        x: targetBefore.x,
        y: targetBefore.y,
        text: savedByFang
          ? `-${effectiveDamage} (狼医免死!)`
          : riledIgnoredDamage > 0
          ? `-${effectiveDamage} (激怒免${riledIgnoredDamage})`
          : `-${effectiveDamage}`,
        color: '#ff5252',
      })
    );
  }

  if (savedByFang) {
    logs.push(
      `🐺【持牙者·生死守望】触发！【${targetBefore.template.shortName}】保留 1 点生命死战不退！`
    );
  }

  if (implantScoredSide) {
    if (implantScoredSide === 'player' && nextPlayer.score.tacVp < 6) {
      nextPlayer.tacOpRevealed = true;
      nextPlayer.score.tacVp = Math.min(6, nextPlayer.score.tacVp + 1);
      logs.push(`🃏 战术卡【植入追踪信标】触发：我方获得 +1 VP！`);
    } else if (implantScoredSide === 'enemy' && nextEnemy.score.tacVp < 6) {
      nextEnemy.tacOpRevealed = true;
      nextEnemy.score.tacVp = Math.min(6, nextEnemy.score.tacVp + 1);
      logs.push(`🃏 敌方战术卡【植入追踪信标】得分 +1 VP`);
    }
  }

  if (killed) {
    const deadEnemyCount = updatedOps.filter((o) => o.side === 'enemy' && o.hp <= 0).length;
    const deadPlayerCount = updatedOps.filter((o) => o.side === 'player' && o.hp <= 0).length;
    nextPlayer.score.killVp = calculateKillOpVp(deadEnemyCount, nextEnemy.startingOperatives);
    nextEnemy.score.killVp = calculateKillOpVp(deadPlayerCount, nextPlayer.startingOperatives);

    if (targetBefore.side === 'enemy' && attacker?.side === 'player') {
      if (nextPlayer.tacOp.id === 'champion' && nextPlayer.score.tacVp < 6) {
        const bonus =
          attacker.isChampionTarget ||
          attacker.template.roleTag.includes('近战') ||
          attacker.template.roleTag.includes('处决')
            ? 2
            : 1;
        nextPlayer.tacOpRevealed = true;
        nextPlayer.score.tacVp = Math.min(6, nextPlayer.score.tacVp + bonus);
        logs.push(`🏆 战术卡【烈士之志·冠军猎杀】达成：+${bonus} VP！`);
      } else if (nextPlayer.tacOp.id === 'rout' && nextPlayer.score.tacVp < 6) {
        const nearMidOrNorth =
          targetBefore.y <= 16.5 ||
          state.killzone.objectives.some(
            (o) => distPoints(targetBefore.x, targetBefore.y, o.x, o.y) <= 3.2
          );
        if (nearMidOrNorth) {
          nextPlayer.tacOpRevealed = true;
          nextPlayer.score.tacVp = Math.min(6, nextPlayer.score.tacVp + 2);
          logs.push(`🏆 战术卡【摧枯拉朽清剿】达成：+2 VP！`);
        }
      } else if (nextPlayer.tacOp.id === 'blood_ritual' && nextPlayer.score.tacVp < 6) {
        nextPlayer.tacOpRevealed = true;
        nextPlayer.score.tacVp = Math.min(6, nextPlayer.score.tacVp + 2);
        logs.push(`🩸 战术卡【血祭仪式 (2026)】触发：击杀敌军 +2 VP！`);
      }
    } else if (targetBefore.side === 'player' && attacker?.side === 'enemy') {
      if (nextEnemy.tacOp.id === 'champion' && nextEnemy.score.tacVp < 6) {
        const bonus = attacker.isChampionTarget ? 2 : 1;
        nextEnemy.tacOpRevealed = true;
        nextEnemy.score.tacVp = Math.min(6, nextEnemy.score.tacVp + bonus);
      } else if (
        nextEnemy.tacOp.id === 'rout' &&
        nextEnemy.score.tacVp < 6 &&
        targetBefore.y >= 13.5
      ) {
        nextEnemy.tacOpRevealed = true;
        nextEnemy.score.tacVp = Math.min(6, nextEnemy.score.tacVp + 2);
      } else if (nextEnemy.tacOp.id === 'blood_ritual' && nextEnemy.score.tacVp < 6) {
        nextEnemy.tacOpRevealed = true;
        nextEnemy.score.tacVp = Math.min(6, nextEnemy.score.tacVp + 2);
      }
    }
  }

  return {
    nextState: {
      ...state,
      operatives: updatedOps,
      player: nextPlayer,
      enemy: nextEnemy,
      battleLog: logs.slice(-40),
      effects: fx.slice(-18),
      stateVersion: state.stateVersion + 1,
    },
    killed,
    savedByFang,
    riledIgnoredDamage,
  };
}

// Check Haywire Mine AND Enemy Guard Overwatch after an operative moves or opens a door!
export function checkTriggersAfterMoveOrDoor(
  state: GameState,
  movedOpId: string
): GameState {
  let curState = state;
  const mover = curState.operatives.find((o) => o.uid === movedOpId);
  if (!mover || mover.hp <= 0) return curState;

  // 1. Haywire Mine proximity check
  const triggeredMine = curState.zoneTokens.find(
    (z) =>
      z.type === 'haywire_mine' &&
      z.owner !== mover.side &&
      distPoints(mover.x, mover.y, z.x, z.y) <=
        z.radius + getBaseRadiusInches(mover.template.baseSize)
  );

  if (triggeredMine) {
    const dmg = 4 + Math.floor(Math.random() * 3);
    const remainingTokens = curState.zoneTokens.filter((z) => z.id !== triggeredMine.id);
    curState = {
      ...curState,
      zoneTokens: remainingTokens,
      battleLog: [
        ...curState.battleLog,
        `💥 轰！【${mover.template.shortName}】踩中电磁脉冲地雷，受 ${dmg} 点电击伤害且行动点 -1！`,
      ],
      effects: [
        ...curState.effects,
        makeEffect({
          type: 'explosion',
          x: mover.x,
          y: mover.y,
          text: `⚡电磁雷 -${dmg}`,
          color: '#ffb74d',
        }),
      ],
    };
    curState = applyDamageToOperative(curState, mover.uid, dmg, undefined, true).nextState;
  }

  // 2. Guard Overwatch Reaction Shot check!
  const afterMineMover = curState.operatives.find((o) => o.uid === movedOpId);
  if (afterMineMover && afterMineMover.hp > 0 && !afterMineMover.inReserve) {
    const guardWatcher = curState.operatives.find((watcher) => {
      if (watcher.hp <= 0 || watcher.inReserve || watcher.side === afterMineMover.side || !watcher.onGuard) {
        return false;
      }
      if (getEnemiesInControlRange(watcher, curState.operatives).length > 0) return false;
      const wTeam = watcher.side === 'player' ? curState.player : curState.enemy;
      const ignoreHeavy = canOperativeIgnoreHeavyMoveLimit(watcher, wTeam);
      const wep = watcher.template.weapons.find(
        (w) =>
          w.type === 'ranged' &&
          !isHeavyWeaponBlockedByMove(watcher, w, ignoreHeavy).blocked
      );
      if (!wep) return false;
      const tp = evaluateShootingTarget(
        watcher,
        afterMineMover,
        wep,
        curState.killzone,
        curState.operatives,
        curState.zoneTokens,
        { ignoreHeavyMoveLimit: ignoreHeavy, ignoreCounteractRepeatLock: true }
      );
      return tp.valid && tp.distanceInches <= 12.0;
    });

    if (guardWatcher) {
      const wTeam = guardWatcher.side === 'player' ? curState.player : curState.enemy;
      const ignoreHeavy = canOperativeIgnoreHeavyMoveLimit(guardWatcher, wTeam);
      const wep = guardWatcher.template.weapons.find(
        (w) =>
          w.type === 'ranged' &&
          !isHeavyWeaponBlockedByMove(guardWatcher, w, ignoreHeavy).blocked
      )!;
      // Guard Overwatch fires at worsened +1 hit threshold
      const overwatchWep = { ...wep, hit: Math.min(6, wep.hit + 1) };
      const tp = evaluateShootingTarget(
        guardWatcher,
        afterMineMover,
        overwatchWep,
        curState.killzone,
        curState.operatives,
        curState.zoneTokens,
        { ignoreHeavyMoveLimit: ignoreHeavy, ignoreCounteractRepeatLock: true }
      );
      const atkTeam = guardWatcher.side === 'player' ? curState.player : curState.enemy;
      const defTeam = afterMineMover.side === 'player' ? curState.player : curState.enemy;

      const seq = createShootingSequence(
        guardWatcher,
        afterMineMover,
        overwatchWep,
        tp,
        atkTeam,
        defTeam,
        curState.operatives,
        curState.zoneTokens
      );
      const mit = applyPostDefenseMitigation(seq.totalDamage, afterMineMover, defTeam);
      const finalDmg = mit.finalDmg;

      curState = {
        ...curState,
        operatives: curState.operatives.map((o) =>
          o.uid === guardWatcher.uid ? { ...o, onGuard: false } : o
        ),
        effects: [
          ...curState.effects,
          makeEffect({
            type: 'beam',
            x: guardWatcher.x,
            y: guardWatcher.y,
            targetX: afterMineMover.x,
            targetY: afterMineMover.y,
            text: `👁️警戒射击 -${finalDmg}`,
            color: '#ff9800',
          }),
        ],
        battleLog: [
          ...curState.battleLog,
          `👁️【${guardWatcher.template.shortName}】触发【警戒架枪 Guard】反应射击，命中移动中的【${afterMineMover.template.shortName}】造成 ${finalDmg} 点伤害！`,
        ],
      };
      curState = applyDamageToOperative(
        curState,
        afterMineMover.uid,
        finalDmg,
        guardWatcher.uid
      ).nextState;
    }
  }

  const hadBothSides =
    state.operatives.some((o) => o.side === 'player') &&
    state.operatives.some((o) => o.side === 'enemy');
  if (hadBothSides && curState.screen !== 'gameover') {
    const alivePlayer = curState.operatives.filter((o) => o.side === 'player' && o.hp > 0).length;
    const aliveEnemy = curState.operatives.filter((o) => o.side === 'enemy' && o.hp > 0).length;
    if (alivePlayer === 0 || aliveEnemy === 0) {
      return finalizeBattle(curState);
    }
  }

  return curState;
}

export function advanceTurnAfterActivation(
  state: GameState,
  finishedOpId: string,
  wasCounteract = false
): GameState {
  const finishedOpBefore = state.operatives.find((o) => o.uid === finishedOpId);
  const finishedWasCounteract = wasCounteract || Boolean(finishedOpBefore?.isCounteracting);
  const ops = state.operatives.map((o) =>
    o.uid === finishedOpId
      ? {
          ...o,
          activatedThisTurn: true,
          counteractedThisTurn: finishedWasCounteract ? true : o.counteractedThisTurn,
          isCounteracting: false,
          ap: 0,
          hasShotHeavyThisActivation: false,
          heavyShotRuleThisActivation: null,
          ...(finishedWasCounteract
            ? {}
            : { stunUntilNextActivation: false, aplModifier: 0 }),
        }
      : { ...o, isCounteracting: false }
  );

  const totalAlivePlayer = ops.filter((o) => o.side === 'player' && o.hp > 0).length;
  const totalAliveEnemy = ops.filter((o) => o.side === 'enemy' && o.hp > 0).length;

  if (totalAlivePlayer === 0 || totalAliveEnemy === 0) {
    return finalizeBattle({ ...state, operatives: ops });
  }

  let curState: GameState = { ...state, operatives: ops };

  // Helper: if a side has no unactivated ON-BOARD operatives left, auto-materialise 1 reserve Legionnaire (if <= 2 used this TP)
  const maybeAutoMaterialise = (s: GameState, side: TeamSide): GameState => {
    const team = side === 'player' ? s.player : s.enemy;
    const onBoardLeft = s.operatives.filter(
      (o) => o.side === side && o.hp > 0 && !o.inReserve && !o.activatedThisTurn
    );
    if (onBoardLeft.length > 0) return s;
    if ((team.materialisedThisTurn ?? 0) >= 2) return s;
    const nextReserve = s.operatives.find(
      (o) => o.side === side && o.hp > 0 && o.inReserve
    );
    if (!nextReserve) return s;
    return materialiseReserveOperative(s, nextReserve.uid);
  };

  const justActedSide = state.activeTurnSide;
  const nextSide: TeamSide = justActedSide === 'player' ? 'enemy' : 'player';
  curState = maybeAutoMaterialise(curState, nextSide);
  curState = maybeAutoMaterialise(curState, justActedSide);

  const alivePlayerLeft = curState.operatives.filter(
    (o) => o.side === 'player' && o.hp > 0 && !o.inReserve && !o.activatedThisTurn
  );
  const aliveEnemyLeft = curState.operatives.filter(
    (o) => o.side === 'enemy' && o.hp > 0 && !o.inReserve && !o.activatedThisTurn
  );

  if (alivePlayerLeft.length === 0 && aliveEnemyLeft.length === 0) {
    return scoreEndOfTurningPointAndAdvance(curState);
  }

  const nextUnactivated = nextSide === 'player' ? alivePlayerLeft : aliveEnemyLeft;

  const tempState: GameState = {
    ...curState,
    isCounteractWindow: false,
    stateVersion: curState.stateVersion + 1,
  };

  if (nextUnactivated.length > 0) {
    return {
      ...tempState,
      activeTurnSide: nextSide,
      selectedOperativeId: nextUnactivated[0].uid,
      actionMode: 'idle',
      selectedWeaponId: null,
      selectedUniqueActionId: null,
      aiBanner: nextSide === 'player' ? null : tempState.aiBanner,
    };
  }

  // Next side has 0 unactivated operatives, while justActedSide STILL has unactivated operatives -> Check KT3E Counteract!
  const counteractCandidates = getEligibleCounteractOperatives(tempState, nextSide);
  if (counteractCandidates.length > 0) {
    const firstCounter = counteractCandidates[0];
    const primedOps = tempState.operatives.map((o) =>
      o.uid === firstCounter.uid
        ? {
            ...o,
            ap: 1,
            maxAp: 1,
            isCounteracting: true,
            hasMovedThisActivation: false,
            hasDashedThisActivation: false,
            hasShotHeavyThisActivation: false,
            heavyShotRuleThisActivation: null,
            shootCountThisActivation: 0,
            fightCountThisActivation: 0,
          }
        : o
    );
    return {
      ...tempState,
      operatives: primedOps,
      activeTurnSide: nextSide,
      isCounteractWindow: true,
      selectedOperativeId: firstCounter.uid,
      actionMode: 'idle',
      selectedWeaponId: null,
      selectedUniqueActionId: null,
      aiBanner: nextSide === 'player' ? null : tempState.aiBanner,
      battleLog: [
        ...tempState.battleLog,
        nextSide === 'player'
          ? '⚡【反制行动 Counteract】触发！我方全部特工已行动完毕，可选择 1 名待命特工免费执行 1AP 反制行动（移动限 2" / 射击 / 近战）或跳过！'
          : '⚡【敌方反制 Counteract】触发！敌方全部在场特工已行动完毕，敌方可执行 1 次 1AP 反制行动。',
      ].slice(-40),
    };
  }

  // No counteract available -> stay on the side that still has unactivated operatives
  const fallbackList = justActedSide === 'player' ? alivePlayerLeft : aliveEnemyLeft;
  return {
    ...tempState,
    activeTurnSide: justActedSide,
    selectedOperativeId: fallbackList[0]?.uid ?? null,
    actionMode: 'idle',
    selectedWeaponId: null,
    selectedUniqueActionId: null,
    aiBanner: justActedSide === 'player' ? null : tempState.aiBanner,
  };
}

export function passCounteractWindow(state: GameState): GameState {
  if (!state.isCounteractWindow) return state;
  const otherSide: TeamSide = state.activeTurnSide === 'player' ? 'enemy' : 'player';
  const cleanedOps = state.operatives.map((o) =>
    o.side === state.activeTurnSide
      ? { ...o, isCounteracting: false, ap: 0 }
      : o
  );
  const remaining = cleanedOps.filter(
    (o) => o.side === otherSide && o.hp > 0 && !o.inReserve && !o.activatedThisTurn
  );
  if (remaining.length === 0) {
    return scoreEndOfTurningPointAndAdvance({ ...state, operatives: cleanedOps });
  }
  return {
    ...state,
    operatives: cleanedOps,
    isCounteractWindow: false,
    activeTurnSide: otherSide,
    selectedOperativeId: remaining[0].uid,
    actionMode: 'idle',
    stateVersion: state.stateVersion + 1,
  };
}

export function scoreEndOfTurningPointAndAdvance(state: GameState): GameState {
  const tp = state.turningPoint;
  let player = { ...state.player, score: { ...state.player.score } };
  let enemy = { ...state.enemy, score: { ...state.enemy.score } };
  const logs = [...state.battleLog];

  let pControlled = 0;
  let eControlled = 0;
  for (const obj of state.killzone.objectives) {
    const info = getObjectiveControlInfo(obj, state.operatives, state.critOp.id);
    if (info.controlledBy === 'player') pControlled++;
    else if (info.controlledBy === 'enemy') eControlled++;
  }

  if (tp >= 2 && state.critOp.id !== 'loot') {
    let pGain = 0;
    let eGain = 0;
    if (state.critOp.id === 'extraction') {
      pGain = Math.min(2, pControlled);
      eGain = Math.min(2, eControlled);
    } else {
      if (pControlled >= 1) pGain += 1;
      if (pControlled > eControlled) pGain += 1;
      if (eControlled >= 1) eGain += 1;
      if (eControlled > pControlled) eGain += 1;
    }
    if (pGain > 0 && player.score.critVp < 6) {
      const actual = Math.min(6 - player.score.critVp, pGain);
      player.score.critVp += actual;
      logs.push(
        `🚩 第 ${tp} 轮主任务【${state.critOp.name}】结算：我方占领 ${pControlled} 点，获 +${actual} VP！`
      );
    }
    if (eGain > 0 && enemy.score.critVp < 6) {
      const actual = Math.min(6 - enemy.score.critVp, eGain);
      enemy.score.critVp += actual;
      logs.push(`🚩 第 ${tp} 轮主任务结算：敌方占领 ${eControlled} 点，获 +${actual} VP。`);
    }
  }

  const evalEndTpTacOp = (team: TeamRuntimeState, side: TeamSide): number => {
    if (team.score.tacVp >= 6) return 0;
    const myOps = state.operatives.filter((o) => o.side === side && o.hp > 0 && !o.inReserve);
    const oppOps = state.operatives.filter((o) => o.side !== side && o.hp > 0 && !o.inReserve);

    switch (team.tacOp.id) {
      case 'stalk_target': {
        const stalkers = myOps.filter(
          (o) =>
            o.order === 'conceal' &&
            getEnemiesInControlRange(o, state.operatives).length === 0 &&
            ((side === 'player' ? o.y < 15.0 : o.y > 15.0) ||
              oppOps.some((e) => edgeDistance(o, e) <= 6.0))
        );
        return stalkers.length > 0 ? Math.min(2, stalkers.length * 2) : 0;
      }
      case 'implant':
        return state.operatives.some((e) => e.side !== side && e.hp > 0 && e.implanted) ? 1 : 0;
      case 'surge_forward': {
        if (tp < 2) return 0;
        const deep = myOps.filter((o) => (side === 'player' ? o.y < 13.5 : o.y > 16.5));
        return deep.length > 0 ? 2 : 0;
      }
      case 'flank': {
        const leftOk = myOps.some(
          (o) => o.x < 7.2 && getEnemiesInControlRange(o, state.operatives).length === 0
        );
        const rightOk = myOps.some(
          (o) => o.x > 14.8 && getEnemiesInControlRange(o, state.operatives).length === 0
        );
        return leftOk && rightOk ? 2 : 0;
      }
      case 'central_control': {
        const centerObj = state.killzone.objectives.find((o) => o.id === 'B');
        if (!centerObj) return 0;
        const ctrl = getObjectiveControlInfo(centerObj, state.operatives, state.critOp.id);
        return ctrl.controlledBy === side ? 2 : 0;
      }
      case 'contain': {
        if (tp < 2) return 0;
        const breached = oppOps.some((e) => (side === 'player' ? e.y > 20.5 : e.y < 9.5));
        return !breached ? 2 : 0;
      }
      case 'flare_signal': {
        const flared = myOps.some(
          (o) =>
            o.y >= 11.5 &&
            o.y <= 18.5 &&
            getEnemiesInControlRange(o, state.operatives).length === 0
        );
        const deep = myOps.some(
          (o) => (side === 'player' ? o.y < 11.5 : o.y > 18.5)
        );
        return flared || deep ? 2 : 0;
      }
      default:
        return 0;
    }
  };

  const pTacGain = evalEndTpTacOp(player, 'player');
  if (pTacGain > 0) {
    const add = Math.min(6 - player.score.tacVp, pTacGain);
    player.tacOpRevealed = true;
    player.score.tacVp += add;
    logs.push(`🃏 我方战术卡【${player.tacOp.name}】回合末达成：+${add} VP！`);
  }

  const eTacGain = evalEndTpTacOp(enemy, 'enemy');
  if (eTacGain > 0) {
    const add = Math.min(6 - enemy.score.tacVp, eTacGain);
    enemy.tacOpRevealed = true;
    enemy.score.tacVp += add;
    logs.push(`🃏 敌方战术卡【${enemy.tacOp.name}】达成：+${add} VP。`);
  }

  if (tp >= 4) {
    return finalizeBattle({
      ...state,
      player,
      enemy,
      battleLog: logs.slice(-40),
    });
  }

  // Advance to Next Turning Point Strategy Phase (awaiting player Initiative Roll-Off!)
  const nextTp = tp + 1;
  const prevInit = state.initiativeSide;

  const resetOps = state.operatives.map((o) => {
    if (o.hp <= 0) {
      return {
        ...o,
        ap: 0,
        aplModifier: 0,
        stunUntilNextActivation: false,
        hasShotHeavyThisActivation: false,
        heavyShotRuleThisActivation: null,
        actionsPerformedThisTurn: [],
        orderDeclaredThisActivation: false,
        activatedThisTurn: true,
        counteractedThisTurn: true,
        isCounteracting: false,
        onGuard: false,
        obscuredBuff: false,
        omnispexScanned: false,
        markerlights: 0,
        usedOnceTurnActions: [],
      };
    }
    const isLotd = o.template.sprite.startsWith('lotd_');
    const graspBonus =
      isLotd && o.template.passives.some((p) => p.id === 'lotd_grasp') ? 1 : 0;
    const nextPyro = isLotd ? Math.min(4, nextTp + graspBonus) : o.pyromortisBoost;
    const cleanApl = isLotd && (nextPyro ?? 1) >= 2 ? 3 : Math.max(1, o.template.apl);
    const keepAplMod = o.stunUntilNextActivation ? o.aplModifier : 0;
    const nextAp = Math.max(1, cleanApl + keepAplMod);
    return {
      ...o,
      ap: nextAp,
      maxAp: nextAp,
      aplModifier: keepAplMod,
      stunUntilNextActivation: o.stunUntilNextActivation,
      hasShotHeavyThisActivation: false,
      heavyShotRuleThisActivation: null,
      actionsPerformedThisTurn: [],
      pyromortisBoost: nextPyro,
      orderDeclaredThisActivation: false,
      activatedThisTurn: false,
      counteractedThisTurn: false,
      isCounteracting: false,
      hasMovedThisActivation: false,
      hasDashedThisActivation: false,
      hasChargedThisTurn: false,
      chargeRemainingInches: 0,
      shootCountThisActivation: 0,
      fightCountThisActivation: 0,
      onGuard: false,
      obscuredBuff: false,
      omnispexScanned: false,
      markerlights: Math.max(0, o.markerlights - 1),
      usedOnceTurnActions: [],
    };
  });

  const persistentZones = state.zoneTokens.filter((z) => z.type !== 'smoke');

  const resetObjs = state.killzone.objectives.map((obj) => ({
    ...obj,
    lootedThisTurnPlayer: false,
    lootedThisTurnEnemy: false,
    transmittedThisTurnPlayer: false,
    transmittedThisTurnEnemy: false,
  }));

  const pPackLeaderAlive = resetOps.some(
    (o) => o.side === 'player' && o.hp > 0 && o.template.templateId === 'ws_pack_leader'
  );
  const ePackLeaderAlive = resetOps.some(
    (o) => o.side === 'enemy' && o.hp > 0 && o.template.templateId === 'ws_pack_leader'
  );

  player = {
    ...player,
    activePloys: [],
    lastCpGain: 0,
    lastCpGainReason: undefined,
    materialisedThisTurn: 0,
    signalPulsedThisTurn: false,
    freeRerollAvailable:
      (player.roster.id === 'sw_wolf_scouts' && pPackLeaderAlive) ||
      player.equipment.includes('eq_purity_talisman'),
    usedWolfteethThisTurn: false,
  };

  enemy = {
    ...enemy,
    activePloys: [],
    lastCpGain: 0,
    lastCpGainReason: undefined,
    materialisedThisTurn: 0,
    signalPulsedThisTurn: false,
    freeRerollAvailable:
      (enemy.roster.id === 'sw_wolf_scouts' && ePackLeaderAlive) ||
      enemy.equipment.includes('eq_purity_talisman'),
    usedWolfteethThisTurn: false,
  };

  logs.push(
    `🔔 第 ${nextTp} / 4 转折点开启！请投掷先攻骰决定先后手并领取本轮 CP 补给（先手 +1 CP / 后手 +2 CP 追赶补偿）！`
  );

  return {
    ...state,
    turningPoint: nextTp,
    phase: 'strategy',
    strategyInfo: {
      rolled: false,
      decided: false,
      playerRoll: 0,
      enemyRoll: 0,
      winnerSide: null,
      rerollUsed: false,
      prevInitiativeSide: prevInit,
      cpAwardedForTp: false,
      stormRepositionedPlayer: false,
      stormRepositionedEnemy: false,
    },
    isCounteractWindow: false,
    selectedOperativeId:
      resetOps.find((o) => o.side === 'player' && o.hp > 0)?.uid ?? null,
    actionMode: 'idle',
    killzone: {
      ...state.killzone,
      objectives: resetObjs,
    },
    zoneTokens: persistentZones,
    player,
    enemy,
    operatives: resetOps,
    battleLog: logs.slice(-40),
    stateVersion: state.stateVersion + 1,
  };
}

export function finalizeBattle(
  state: GameState,
  explicitReason?: GameOverReason
): GameState {
  const deadEnemyCount = state.operatives.filter(
    (o) => o.side === 'enemy' && o.hp <= 0
  ).length;
  const deadPlayerCount = state.operatives.filter(
    (o) => o.side === 'player' && o.hp <= 0
  ).length;
  const aliveEnemyCount = state.operatives.filter(
    (o) => o.side === 'enemy' && o.hp > 0
  ).length;
  const alivePlayerCount = state.operatives.filter(
    (o) => o.side === 'player' && o.hp > 0
  ).length;

  const syncedPlayerKillVp = calculateKillOpVp(
    deadEnemyCount,
    state.enemy.startingOperatives
  );
  const syncedEnemyKillVp = calculateKillOpVp(
    deadPlayerCount,
    state.player.startingOperatives
  );

  const playerPreBonus: TeamRuntimeState = {
    ...state.player,
    score: {
      ...state.player.score,
      killVp: Math.max(state.player.score.killVp, syncedPlayerKillVp),
    },
  };
  const enemyPreBonus: TeamRuntimeState = {
    ...state.enemy,
    score: {
      ...state.enemy.score,
      killVp: Math.max(state.enemy.score.killVp, syncedEnemyKillVp),
    },
  };

  const calcPrimaryBonus = (team: TeamRuntimeState): number => {
    const base =
      team.primaryOp === 'crit'
        ? team.score.critVp
        : team.primaryOp === 'tac'
        ? team.score.tacVp
        : team.score.killVp;
    return Math.min(3, Math.ceil(base / 2));
  };

  const pBonus = calcPrimaryBonus(playerPreBonus);
  const eBonus = calcPrimaryBonus(enemyPreBonus);

  const finalPlayer: TeamRuntimeState = {
    ...playerPreBonus,
    tacOpRevealed: true,
    score: {
      ...playerPreBonus.score,
      primaryBonusVp: pBonus,
    },
  };

  const finalEnemy: TeamRuntimeState = {
    ...enemyPreBonus,
    tacOpRevealed: true,
    score: {
      ...enemyPreBonus.score,
      primaryBonusVp: eBonus,
    },
  };

  const reason: GameOverReason =
    explicitReason ??
    (state.puzzleMeta && aliveEnemyCount === 0
      ? 'puzzle_solved'
      : state.puzzleMeta && alivePlayerCount === 0
      ? 'puzzle_failed'
      : alivePlayerCount === 0 && aliveEnemyCount === 0
      ? 'mutual_wipeout'
      : aliveEnemyCount === 0
      ? 'wipeout_enemy'
      : alivePlayerCount === 0
      ? 'wipeout_player'
      : 'turns_completed');

  if (reason === 'puzzle_solved') {
    finalPlayer.score.critVp = Math.max(finalPlayer.score.critVp, 6);
    finalPlayer.score.primaryBonusVp = 3;
  } else if (reason === 'resign_player') {
    finalEnemy.score.critVp = Math.max(finalEnemy.score.critVp, 6);
    finalEnemy.score.primaryBonusVp = 3;
    finalPlayer.score.primaryBonusVp = 0;
  } else if (reason === 'resign_enemy') {
    finalPlayer.score.critVp = Math.max(finalPlayer.score.critVp, 6);
    finalPlayer.score.primaryBonusVp = 3;
    finalEnemy.score.primaryBonusVp = 0;
  }

  const pTotal = getTotalVp(finalPlayer);
  const eTotal = getTotalVp(finalEnemy);

  const reasonCauseText =
    reason === 'puzzle_solved'
      ? `🎉 完美破局！你成功达成了残局【${state.puzzleMeta?.title}】的全部战术目标！`
      : reason === 'puzzle_failed'
      ? `⚠️ 残局挑战未竟：核心特工阵亡或未能在本回合达成破局条件，可随时悔棋或重新挑战！`
      : reason === 'resign_player'
      ? `🏳️ 蓝方指挥官主动投子认负，本局提前收官！`
      : reason === 'resign_enemy'
      ? `🏳️ 红方指挥官投子认负，蓝方不战而屈人之兵！`
      : reason === 'agreed_draw'
      ? `🤝 双方指挥官握手言和，协议平局收官！`
      : reason === 'wipeout_enemy'
      ? `第 ${state.turningPoint} 轮战场清剿：红方杀戮小队全员阵亡（0 存活），战斗提前结束！`
      : reason === 'wipeout_player'
      ? `第 ${state.turningPoint} 轮部队覆灭：蓝方杀戮小队全员阵亡（0 存活），战斗提前结束！`
      : reason === 'mutual_wipeout'
      ? `第 ${state.turningPoint} 轮惨烈换命：双方最后一名特工同归于尽，战斗提前终止！`
      : `全部 4 个转折点（Turning Points 1–4）交火与占点任务圆满完成，进入终局计分！`;

  const scoreVerdictText =
    reason === 'puzzle_solved'
      ? '恭喜通关本道战锤实战残局（首次通关额外奖励 +15 棋力分）！'
      : reason === 'puzzle_failed'
      ? '请查看上方破局锦囊，再试一手即可轻松攻克！'
      : reason === 'agreed_draw'
      ? `双方以 ${pTotal} VP : ${eTotal} VP 协议和棋！`
      : reason === 'resign_player'
      ? `红方获判本局对弈胜利！`
      : reason === 'resign_enemy'
      ? `蓝方获判本局对弈胜利！`
      : pTotal > eTotal
      ? `按战锤 Kill Team 桌面规则揭晓暗牌结算总胜利点，蓝方以 ${pTotal} VP : ${eTotal} VP 赢得本场战役胜利！`
      : pTotal < eTotal
      ? `按战锤 Kill Team 桌面规则揭晓暗牌结算总胜利点，红方以 ${eTotal} VP : ${pTotal} VP 赢得本场战役胜利！`
      : `双方总胜利点战成 ${pTotal} VP : ${eTotal} VP —— 势均力敌，浴血平局！`;

  const gameOverSummary = `${reasonCauseText} ${scoreVerdictText}`;

  const winner: TeamSide | 'draw' =
    reason === 'puzzle_solved' ||
    reason === 'resign_enemy' ||
    (Boolean(state.bootcampStageId) && reason === 'wipeout_enemy')
      ? 'player'
      : reason === 'puzzle_failed' ||
        reason === 'resign_player' ||
        (Boolean(state.bootcampStageId) && reason === 'wipeout_player')
      ? 'enemy'
      : reason === 'agreed_draw'
      ? 'draw'
      : pTotal > eTotal
      ? 'player'
      : pTotal < eTotal
      ? 'enemy'
      : 'draw';

  const verdictShort =
    winner === 'player'
      ? '🏆 蓝方获胜！'
      : winner === 'enemy'
      ? '💀 红方获胜！'
      : reason === 'agreed_draw'
      ? '🤝 协议平局！'
      : '⚖️ 浴血平局！';

  return {
    ...state,
    screen: 'gameover',
    phase: 'battle_end',
    gameOverReason: reason,
    winner,
    gameOverSummary,
    isCounteractWindow: false,
    shootingModal: null,
    meleeModal: null,
    operatives: state.operatives.map((o) =>
      o.isCounteracting || o.onGuard ? { ...o, isCounteracting: false, onGuard: false } : o
    ),
    player: finalPlayer,
    enemy: finalEnemy,
    aiBanner: null,
    battleLog: [
      ...state.battleLog,
      `🏁【对局结束】${reasonCauseText}`,
      `📊 终局结算：最终比分 ${pTotal} : ${eTotal}（${verdictShort}）`,
    ].slice(-40),
    stateVersion: state.stateVersion + 1,
  };
}

export function resignOrDrawMatch(
  state: GameState,
  outcome: 'resign_player' | 'resign_enemy' | 'agreed_draw'
): GameState {
  if (state.screen === 'gameover') return state;
  return finalizeBattle(state, outcome);
}

/**
 * Go / Chess Mini-Program style live positional evaluation ("AI 形势判断"):
 * Combines current VP, objective control, surviving wounds ratio, and unspent AP into a 12%..88% win-rate bar!
 */
export function computeMatchAdvantage(state: GameState): {
  playerWinPct: number;
  statusLabel: string;
} {
  const pVp = getTotalVp(state.player);
  const eVp = getTotalVp(state.enemy);
  const vpDiff = (pVp - eVp) * 6.5;

  const pHp = state.operatives
    .filter((o) => o.side === 'player' && o.hp > 0)
    .reduce((acc, o) => acc + o.hp, 0);
  const pMax = Math.max(
    1,
    state.operatives
      .filter((o) => o.side === 'player')
      .reduce((acc, o) => acc + o.maxHp, 0)
  );
  const eHp = state.operatives
    .filter((o) => o.side === 'enemy' && o.hp > 0)
    .reduce((acc, o) => acc + o.hp, 0);
  const eMax = Math.max(
    1,
    state.operatives
      .filter((o) => o.side === 'enemy')
      .reduce((acc, o) => acc + o.maxHp, 0)
  );
  const hpDiff = ((pHp / pMax) - (eHp / eMax)) * 32;

  let objDiff = 0;
  for (const obj of state.killzone.objectives) {
    const info = getObjectiveControlInfo(obj, state.operatives, state.critOp.id);
    if (info.controlledBy === 'player') objDiff += 5.5;
    else if (info.controlledBy === 'enemy') objDiff -= 5.5;
  }

  const rawPct = Math.round(50 + vpDiff + hpDiff + objDiff);
  const playerWinPct = Math.max(10, Math.min(90, rawPct));

  const statusLabel =
    playerWinPct >= 68
      ? '蓝方胜势'
      : playerWinPct >= 55
      ? '蓝方小优'
      : playerWinPct <= 32
      ? '红方胜势'
      : playerWinPct <= 45
      ? '红方小优'
      : '两军均势';

  return { playerWinPct, statusLabel };
}

/**
 * Central post-action lifecycle guard:
 * 1. Immediately ends the battle if either side has 0 surviving operatives (or puzzle objective solved).
 * 2. Automatically ends the current operative's activation if they were slain mid-activation,
 *    preventing any dead-operative UI soft-lock!
 * 3. Resumes or completes PVE AI operative activation when an AI-initiated combat modal closes.
 */
export function resolvePostActionLifecycle(
  state: GameState,
  actorUid: string,
  resumeAiActorId?: string
): GameState {
  if (state.screen === 'gameover' || state.phase === 'battle_end') {
    return state;
  }

  // Endgame Puzzle instant-victory check!
  if (state.puzzleMeta) {
    const pm = state.puzzleMeta;
    if (pm.targetObjectiveId) {
      const targetObj = state.killzone.objectives.find(
        (o) => o.id === pm.targetObjectiveId
      );
      if (
        targetObj?.transmittedThisTurnPlayer ||
        state.player.score.critVp > state.enemy.score.critVp
      ) {
        return finalizeBattle(state, 'puzzle_solved');
      }
    }
    if (pm.targetEnemyTemplateId) {
      const targetEnemy = state.operatives.find(
        (o) => o.side === 'enemy' && o.template.templateId === pm.targetEnemyTemplateId
      );
      if (targetEnemy && targetEnemy.hp <= 0) {
        return finalizeBattle(state, 'puzzle_solved');
      }
    }
  }

  const alivePlayer = state.operatives.filter(
    (o) => o.side === 'player' && o.hp > 0
  ).length;
  const aliveEnemy = state.operatives.filter(
    (o) => o.side === 'enemy' && o.hp > 0
  ).length;

  if (alivePlayer === 0 || aliveEnemy === 0) {
    return finalizeBattle(state);
  }

  if (resumeAiActorId) {
    if (state.isCounteractWindow) {
      return advanceTurnAfterActivation(state, resumeAiActorId, true);
    }
    const aiOp = state.operatives.find((o) => o.uid === resumeAiActorId);
    if (!aiOp || aiOp.hp <= 0) {
      const deadLog = aiOp
        ? [
            ...state.battleLog,
            `💀 敌方【${aiOp.template.shortName}】在交战反击中阵亡，行动立即终止！`,
          ].slice(-40)
        : state.battleLog;
      return advanceTurnAfterActivation(
        { ...state, battleLog: deadLog },
        resumeAiActorId
      );
    }
    if (aiOp.ap <= 0) {
      return advanceTurnAfterActivation(state, resumeAiActorId);
    }
    return {
      ...state,
      activeTurnSide: 'enemy',
      selectedOperativeId: resumeAiActorId,
      stateVersion: state.stateVersion + 1,
    };
  }

  const actor = state.operatives.find((o) => o.uid === actorUid);
  if (!actor || actor.hp <= 0) {
    const withDeathLog: GameState = {
      ...state,
      battleLog: [
        ...state.battleLog,
        `💀【${actor?.template.shortName ?? '当前特工'}】在行动中被反杀阵亡，自动结束其行动并轮换下一名特工！`,
      ].slice(-40),
    };
    return advanceTurnAfterActivation(
      withDeathLog,
      actorUid,
      state.isCounteractWindow
    );
  }

  if (state.isCounteractWindow && actor.ap <= 0) {
    return advanceTurnAfterActivation(state, actorUid, true);
  }

  return state;
}

// ==================== SMART TACTICAL PVE AI ====================

export function executeSingleAiActivation(
  state: GameState,
  interactiveCombat = false
): GameState {
  // Handle AI Counteract window cleanly!
  if (state.isCounteractWindow && state.activeTurnSide === 'enemy') {
    const counterActor = state.operatives.find(
      (o) => o.side === 'enemy' && o.isCounteracting && o.hp > 0
    );
    if (!counterActor) {
      return passCounteractWindow(state);
    }
    let cur = state;
    const playerOps = cur.operatives.filter(
      (o) => o.side === 'player' && o.hp > 0 && !o.inReserve
    );
    const ignoreHeavyCounter = canOperativeIgnoreHeavyMoveLimit(counterActor, cur.enemy);
    const rangedWeps = counterActor.template.weapons.filter((w) => w.type === 'ranged');
    if (
      rangedWeps.length > 0 &&
      playerOps.length > 0 &&
      canPerformActionInCounteract(counterActor, 'shoot')
    ) {
      let validShot: { t: OperativeInstance; w: WeaponProfile; p: TargetingPreview } | undefined;
      for (const w of rangedWeps) {
        const canFireInCurrentOrder =
          counterActor.order === 'engage' || w.rules.includes('silent');
        if (!canFireInCurrentOrder) continue;
        for (const t of playerOps) {
          const p = evaluateShootingTarget(
            counterActor,
            t,
            w,
            cur.killzone,
            cur.operatives,
            cur.zoneTokens,
            { ignoreHeavyMoveLimit: ignoreHeavyCounter }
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
        if (interactiveCombat) {
          const prevSeq = createShootingPreview(
            counterActor,
            validShot.t,
            wep,
            validShot.p,
            1,
            cur.enemy,
            cur.player,
            cur.operatives,
            cur.zoneTokens,
            counterActor.uid
          );
          const rolledAtk = executeShootingAttackRoll(
            prevSeq,
            counterActor,
            validShot.t,
            cur.enemy,
            cur.player,
            cur.operatives,
            cur.zoneTokens
          );
          return {
            ...cur,
            stateVersion: cur.stateVersion + 1,
            operatives: cur.operatives.map((o) =>
              o.uid === counterActor.uid
                ? {
                    ...o,
                    ap: 0,
                    hasShotHeavyThisActivation: o.hasShotHeavyThisActivation || Boolean(heavyRule),
                    heavyShotRuleThisActivation: heavyRule ?? o.heavyShotRuleThisActivation ?? null,
                    actionsPerformedThisTurn: recordOperativeTurnAction(o, 'shoot'),
                  }
                : o
            ),
            shootingModal: rolledAtk,
            aiBanner: `⚡敌方【${counterActor.template.shortName}】反制射击【${validShot.t.template.shortName}】—— 请投掷我方护甲骰！`,
          };
        }
        const seq = createShootingSequence(
          counterActor,
          validShot.t,
          wep,
          validShot.p,
          cur.enemy,
          cur.player,
          cur.operatives,
          cur.zoneTokens
        );
        const mit = applyPostDefenseMitigation(seq.totalDamage, validShot.t, cur.player);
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
              : o
          ),
        };
        cur = applyDamageToOperative(cur, validShot.t.uid, mit.finalDmg, counterActor.uid).nextState;
        if (wep.rules.includes('blast_2') || wep.rules.includes('torrent_2')) {
          cur = resolveBlastOrTorrentSecondariesImmediate(
            cur,
            counterActor.uid,
            validShot.t.uid,
            wep,
            { ignoreHeavyMoveLimit: ignoreHeavyCounter }
          );
          if (cur.screen === 'gameover') {
            return cur;
          }
        }
        const done = advanceTurnAfterActivation(cur, counterActor.uid, true);
        return {
          ...done,
          aiBanner: `⚡敌方【${counterActor.template.shortName}】发动反制射击 (-${mit.finalDmg}血)`,
        };
      }
    }
    const done = advanceTurnAfterActivation(cur, counterActor.uid, true);
    return {
      ...done,
      aiBanner: `⚡敌方【${counterActor.template.shortName}】完成反制待命`,
    };
  }

  // Resume an already mid-activation AI operative first if present!
  const midActiveAi = state.operatives.find(
    (o) =>
      o.uid === state.selectedOperativeId &&
      o.side === 'enemy' &&
      o.hp > 0 &&
      !o.activatedThisTurn &&
      o.ap < o.maxAp
  );

  let aiState = state;
  let candidates = aiState.operatives.filter(
    (o) => o.side === 'enemy' && o.hp > 0 && !o.inReserve && !o.activatedThisTurn
  );
  if (candidates.length === 0) {
    const reserve = aiState.operatives.find(
      (o) => o.side === 'enemy' && o.hp > 0 && o.inReserve
    );
    if (reserve && (aiState.enemy.materialisedThisTurn ?? 0) < 2) {
      aiState = materialiseReserveOperative(aiState, reserve.uid);
      candidates = aiState.operatives.filter(
        (o) => o.side === 'enemy' && o.hp > 0 && !o.inReserve && !o.activatedThisTurn
      );
    }
  }
  if (candidates.length === 0) {
    if (aiState.isCounteractWindow) {
      return passCounteractWindow(aiState);
    }
    const alivePlayerTotal = aiState.operatives.filter(
      (o) => o.side === 'player' && o.hp > 0
    ).length;
    const aliveEnemyTotal = aiState.operatives.filter(
      (o) => o.side === 'enemy' && o.hp > 0
    ).length;
    if (alivePlayerTotal === 0 || aliveEnemyTotal === 0) {
      return finalizeBattle(aiState);
    }
    const playerRemaining = aiState.operatives.filter(
      (o) => o.side === 'player' && o.hp > 0 && !o.inReserve && !o.activatedThisTurn
    );
    if (playerRemaining.length > 0) {
      return {
        ...aiState,
        activeTurnSide: 'player',
        selectedOperativeId: playerRemaining[0].uid,
        actionMode: 'idle',
        aiBanner: null,
        stateVersion: aiState.stateVersion + 1,
      };
    }
    return scoreEndOfTurningPointAndAdvance(aiState);
  }

  const sorted = [...candidates].sort((a, b) => {
    const aEng = getEnemiesInControlRange(a, aiState.operatives).length > 0 ? 10 : 0;
    const bEng = getEnemiesInControlRange(b, aiState.operatives).length > 0 ? 10 : 0;
    if (aEng !== bEng) return bEng - aEng;
    // Let Grots/support units act early to stay safely concealed while positioning Ammo Runt aura!
    const aGrot = isGrotOperative(a) ? 3 : 0;
    const bGrot = isGrotOperative(b) ? 3 : 0;
    if (aGrot !== bGrot) return bGrot - aGrot;
    return b.ap - a.ap;
  });

  const actor = (midActiveAi && !midActiveAi.inReserve ? midActiveAi : null) || sorted[0];
  let curState: GameState = {
    ...aiState,
    selectedOperativeId: actor.uid,
  };

  const actionSummaries: string[] = [];

  // KT3E Symmetrical Rule: AI MUST declare its Order (▼隐蔽 or ▲交战) AT THE START of activation before spending AP!
  if (!actor.orderDeclaredThisActivation && actor.ap === actor.maxAp) {
    const livePlayerOps = curState.operatives.filter(
      (o) => o.side === 'player' && o.hp > 0 && !o.inReserve
    );
    const hasSilentRanged = actor.template.weapons.some(
      (w) => w.type === 'ranged' && w.rules.includes('silent')
    );
    const firstNonSilent = actor.template.weapons.find(
      (w) => w.type === 'ranged' && !w.rules.includes('silent')
    );
    const immediateShotExists = Boolean(
      firstNonSilent &&
        livePlayerOps.some(
          (p) =>
            evaluateShootingTarget(
              { ...actor, order: 'engage' },
              p,
              firstNonSilent,
              curState.killzone,
              curState.operatives,
              curState.zoneTokens
            ).valid
        )
    );
    const aiEffMove = getEffectiveMoveStat(
      actor,
      curState.enemy.activePloys.includes('ploy_and_they_shall_know')
    );
    const canReachChargeNow =
      !actor.template.concealChargeAlways &&
      !isGrotOperative(actor) &&
      livePlayerOps.some((p) => {
        const d = edgeDistance(actor, p);
        return d <= aiEffMove + 2.1;
      });
    // Strict Concealment awareness: only flip to Engage on TP2+ if an enemy is actually Engaged (shootable)!
    const hasExposedEngageEnemy =
      curState.turningPoint >= 2 &&
      Boolean(firstNonSilent) &&
      actor.ap >= 2 &&
      !isGrotOperative(actor) &&
      livePlayerOps.some((p) => p.order === 'engage');

    const declaredOrder: OrderState =
      getEnemiesInControlRange(actor, curState.operatives).length > 0
        ? 'engage'
        : isGrotOperative(actor)
        ? 'conceal'
        : hasSilentRanged && !canReachChargeNow
        ? 'conceal'
        : immediateShotExists || canReachChargeNow || hasExposedEngageEnemy
        ? 'engage'
        : 'conceal';

    curState = {
      ...curState,
      operatives: curState.operatives.map((o) =>
        o.uid === actor.uid
          ? { ...o, order: declaredOrder, orderDeclaredThisActivation: true }
          : o
      ),
    };
    actionSummaries.push(
      declaredOrder === 'engage' ? '声明▲交战' : '声明▼隐蔽'
    );
  }

  let safety = 0;
  while (safety < 5) {
    safety++;
    const liveActor = curState.operatives.find((o) => o.uid === actor.uid);
    if (!liveActor || liveActor.hp <= 0 || liveActor.ap <= 0) break;

    const playerOps = curState.operatives.filter(
      (o) => o.side === 'player' && o.hp > 0 && !o.inReserve
    );
    if (playerOps.length === 0) break;

    const ignoreHeavy = canOperativeIgnoreHeavyMoveLimit(liveActor, curState.enemy);
    const ignoreInjured = curState.enemy.activePloys.includes(
      'ploy_and_they_shall_know'
    );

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
        actionSummaries.push('引爆全身炸药');
        break;
      }

      const maxFights = getEffectiveMaxFights(liveActor);
      if (liveActor.fightCountThisActivation < maxFights) {
        const target = engagedTargets.sort((a, b) => a.hp - b.hp)[0];
        const weapon = getBestMeleeWeapon(liveActor);

        if (interactiveCombat) {
          const mPrev = createMeleePreview(
            liveActor,
            target,
            weapon,
            curState.enemy,
            curState.player,
            curState.operatives,
            curState.zoneTokens,
            liveActor.uid
          );
          const mRolled = executeMeleeAttackerRoll(
            mPrev,
            liveActor,
            target,
            curState.enemy,
            curState.player,
            curState.operatives,
            curState.zoneTokens
          );
          return {
            ...curState,
            stateVersion: curState.stateVersion + 1,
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
            meleeModal: mRolled,
            aiBanner: `⚔️ 敌方【${liveActor.template.shortName}】向【${target.template.shortName}】发起近战 —— 请投掷我方迎战骰！`,
          };
        }

        const duel = autoCompleteMeleeDuel(
          createMeleeDuel(
            liveActor,
            target,
            weapon,
            curState.enemy,
            curState.player,
            curState.operatives,
            curState.zoneTokens
          ),
          liveActor,
          target,
          curState.enemy,
          curState.player
        );
        const atkDmg = liveActor.hp - duel.attackerHp;
        const defDmg = target.hp - duel.defenderHp;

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
          effects: [
            ...curState.effects,
            makeEffect({
              type: 'slash',
              x: target.x,
              y: target.y,
              color: '#ffab40',
            }),
          ],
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
        actionSummaries.push(`近战劈砍【${target.template.shortName}】(-${defDmg}血)`);
        continue;
      }
      break;
    }

    const nearObj = curState.killzone.objectives.find((obj) => {
      const d =
        distPoints(liveActor.x, liveActor.y, obj.x, obj.y) -
        getBaseRadiusInches(liveActor.template.baseSize);
      if (d > 1.5) return false;
      const ctrl = getObjectiveControlInfo(obj, curState.operatives, curState.critOp.id);
      if (ctrl.controlledBy !== 'enemy') return false;
      if (curState.critOp.id === 'loot' && !obj.lootedThisTurnEnemy) {
        const lootUsed = curState.killzone.objectives.filter((o) => o.lootedThisTurnEnemy).length;
        return lootUsed < 2;
      }
      if (curState.turningPoint >= 2 && curState.critOp.id === 'secure' && obj.securedBy !== 'enemy') {
        return true;
      }
      if (
        curState.turningPoint >= 2 &&
        curState.critOp.id === 'transmission' &&
        !obj.transmittedThisTurnEnemy
      ) {
        const transUsed = curState.killzone.objectives.filter((o) => o.transmittedThisTurnEnemy).length;
        return transUsed < 1;
      }
      if (
        curState.turningPoint >= 2 &&
        curState.critOp.id === 'extraction' &&
        obj.id === 'B' &&
        !obj.transmittedThisTurnEnemy
      ) {
        return true;
      }
      if (
        curState.turningPoint >= 2 &&
        curState.critOp.id === 'signal_pulse' &&
        !curState.enemy.signalPulsedThisTurn &&
        curState.enemy.score.critVp < 6
      ) {
        return true;
      }
      if (
        curState.critOp.id === 'sequence_code' &&
        !(curState.enemy.sequenceCodedObjectives ?? []).includes(obj.id) &&
        curState.enemy.score.critVp < 6
      ) {
        return true;
      }
      return false;
    });

    if (nearObj && !liveActor.template.isBeastOrDrone) {
      curState = performObjectiveMissionAction(curState, liveActor.uid, nearObj.id);
      actionSummaries.push(`在目标 ${nearObj.id} 执行任务交互`);
      continue;
    }

    const unusedUnique = liveActor.template.uniqueActions.find(
      (ua) =>
        !liveActor.usedOnceTurnActions.includes(ua.id) &&
        !liveActor.usedOnceBattleActions.includes(ua.id)
    );
    if (unusedUnique) {
      if (unusedUnique.effectType === 'move_storm') {
        const targetSpot = playerOps[0];
        curState = performUniqueActionImmediate(
          curState,
          liveActor.uid,
          unusedUnique.id,
          (liveActor.x + targetSpot.x) / 2,
          Math.min(20, (liveActor.y + targetSpot.y) / 2)
        );
        actionSummaries.push('呼唤移动元素风暴');
        continue;
      }
      if (
        unusedUnique.effectType === 'place_contagion' &&
        curState.zoneTokens.filter((z) => z.owner === 'enemy').length === 0
      ) {
        curState = performUniqueActionImmediate(
          curState,
          liveActor.uid,
          unusedUnique.id,
          11.0,
          14.2
        );
        actionSummaries.push('播撒腐蝇毒云');
        continue;
      }
      if (unusedUnique.effectType === 'markerlight' || unusedUnique.effectType === 'scan_enemy') {
        const targetEnemy = playerOps.find(
          (p) => distPoints(liveActor.x, liveActor.y, p.x, p.y) <= (unusedUnique.range ?? 18)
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
          actionSummaries.push(`${unusedUnique.name}锁定【${targetEnemy.template.shortName}】`);
          continue;
        }
      }
      if (unusedUnique.effectType === 'heal_ally') {
        const woundedAlly = curState.operatives.find(
          (a) =>
            a.side === 'enemy' &&
            a.hp > 0 &&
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
          actionSummaries.push(`急救恢复【${woundedAlly.template.shortName}】`);
          continue;
        }
      }
    }

    const nearClosedDoor = getNearbyClosedOrOpenDoor(liveActor, curState.killzone);
    if (nearClosedDoor && !nearClosedDoor.isOpen) {
      curState = toggleHatchwayDoor(curState, liveActor.uid, nearClosedDoor.id);
      actionSummaries.push(`开启【${nearClosedDoor.name}】`);
      continue;
    }

    const maxShoots = getEffectiveMaxShoots(liveActor, curState.operatives);
    const rangedWeapons = liveActor.template.weapons.filter((w) => w.type === 'ranged');
    if (rangedWeapons.length > 0 && liveActor.shootCountThisActivation < maxShoots) {
      const candidateShots: {
        weapon: WeaponProfile;
        target: OperativeInstance;
        preview: TargetingPreview;
      }[] = [];

      for (const w of rangedWeapons) {
        for (const t of playerOps) {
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

        if (interactiveCombat) {
          const sPrev = createShootingPreview(
            liveActor,
            chosen.target,
            bestWeapon,
            chosen.preview,
            1,
            curState.enemy,
            curState.player,
            curState.operatives,
            curState.zoneTokens,
            liveActor.uid
          );
          const sRolled = executeShootingAttackRoll(
            sPrev,
            liveActor,
            chosen.target,
            curState.enemy,
            curState.player,
            curState.operatives,
            curState.zoneTokens
          );
          return {
            ...curState,
            stateVersion: curState.stateVersion + 1,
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
                : o
            ),
            shootingModal: sRolled,
            aiBanner: `🔫 敌方【${liveActor.template.shortName}】向【${chosen.target.template.shortName}】开火 —— 请投掷我方护甲骰！`,
          };
        }

        const seq = createShootingSequence(
          liveActor,
          chosen.target,
          bestWeapon,
          chosen.preview,
          curState.enemy,
          curState.player,
          curState.operatives,
          curState.zoneTokens
        );
        const mit = applyPostDefenseMitigation(seq.totalDamage, chosen.target, curState.player);
        const finalDmg = mit.finalDmg;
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
          effects: [
            ...curState.effects,
            makeEffect({
              type: 'beam',
              x: liveActor.x,
              y: liveActor.y,
              targetX: chosen.target.x,
              targetY: chosen.target.y,
              color: bestWeapon.isPlasma ? '#4be8ff' : '#ffcf4b',
            }),
          ],
          battleLog: [
            ...curState.battleLog,
            `🔫 敌方【${liveActor.template.shortName}】使用【${bestWeapon.name}】射击【${chosen.target.template.shortName}】，造成 ${finalDmg} 点伤害！`,
          ],
        };
        curState = applyDamageToOperative(
          curState,
          chosen.target.uid,
          finalDmg,
          liveActor.uid,
          stunHit,
          {
            isCritOrDevastatingOnly: (seq.riledEligibleNormalDamage ?? 0) === 0,
            allowAutoRiledIgnore:
              (seq.riledEligibleNormalDamage ?? 0) > 0 && finalDmg >= 4,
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
          if (curState.screen === 'gameover') {
            return curState;
          }
        }

        actionSummaries.push(`射击【${chosen.target.template.shortName}】(-${finalDmg}血)`);
        continue;
      }
    }

    if (liveActor.hasShotHeavyThisActivation && !ignoreHeavy) {
      break;
    }

    let aiExtraBase = 0;
    if (
      curState.enemy.activePloys.includes('ploy_accelerant') &&
      (liveActor.template.sprite === 'adm_ruststalker' ||
        liveActor.template.sprite === 'adm_infiltrator')
    ) {
      aiExtraBase += 1;
    }
    if (
      liveActor.template.passives.some((p) => p.id === 'gear_nobz_warboss_pole') &&
      liveActor.template.sprite.startsWith('nob_') &&
      !isGrotOperative(liveActor)
    ) {
      aiExtraBase += 0.5;
    }

    if (
      !liveActor.hasMovedThisActivation &&
      !liveActor.hasDashedThisActivation &&
      !liveActor.hasChargedThisTurn
    ) {
      const meleeWep = getBestMeleeWeapon(liveActor);
      const isMeleeSpecialist =
        liveActor.template.weapons.every((w) => w.type === 'melee') ||
        meleeWep.dmgCrit >= 5 ||
        curState.aiDifficulty === 'veteran';

      if (isMeleeSpecialist) {
        const chargeExtra =
          aiExtraBase +
          (curState.enemy.selectedSubOptionId === 'nobz_waaagh_bash' ? 0.5 : 0) +
          (curState.enemy.activePloys.includes('ploy_savage_fury') ? 1 : 0);
        let charged = false;
        for (const pTarget of playerOps.sort(
          (a, b) =>
            distPoints(liveActor.x, liveActor.y, a.x, a.y) -
            distPoints(liveActor.x, liveActor.y, b.x, b.y)
        )) {
          const angle = Math.atan2(liveActor.y - pTarget.y, liveActor.x - pTarget.x);
          const stopDist =
            getBaseRadiusInches(liveActor.template.baseSize) +
            getBaseRadiusInches(pTarget.template.baseSize) +
            0.55;
          const cx = pTarget.x + Math.cos(angle) * stopDist;
          const cy = pTarget.y + Math.sin(angle) * stopDist;

          const prev = computeFreeMovePreview(
            liveActor,
            cx,
            cy,
            'charge',
            curState.killzone,
            curState.operatives,
            curState.zoneTokens,
            chargeExtra,
            curState.enemy.equipment,
            getOperativeFloor(pTarget, curState.killzone),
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
                      chargeRemainingInches: Math.max(0, Math.round((chargeBudget - prev.totalInches) * 10) / 10),
                    }
                  : o
              ),
              battleLog: [
                ...curState.battleLog,
                `⚔️ 敌方【${liveActor.template.shortName}】咆哮冲锋至【${pTarget.template.shortName}】面前 (${prev.totalInches}")！`,
              ],
            };
            curState = checkTriggersAfterMoveOrDoor(curState, liveActor.uid);
            actionSummaries.push(`冲锋逼近【${pTarget.template.shortName}】`);
            charged = true;
            break;
          }
        }
        if (charged) continue;
      }
    }

    if (!liveActor.hasMovedThisActivation && !liveActor.hasChargedThisTurn) {
      let goalX = 11.0;
      let goalY = 15.0;

      const closedDoor = curState.killzone.terrains.find(
        (t) => t.trait === 'door' && !t.isOpen && t.y < 14
      );
      if (closedDoor && liveActor.y < 9.5 && !liveActor.template.canBreachWalls) {
        goalX = closedDoor.x + closedDoor.width / 2;
        goalY = closedDoor.y - 0.9;
      } else {
        const sortedObjs = [...curState.killzone.objectives].sort((a, b) => {
          const ctrlA =
            getObjectiveControlInfo(a, curState.operatives, curState.critOp.id)
              .controlledBy === 'enemy'
              ? 4
              : 0;
          const ctrlB =
            getObjectiveControlInfo(b, curState.operatives, curState.critOp.id)
              .controlledBy === 'enemy'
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
          goalY = sortedObjs[0].y - 0.8;
        }
      }

      const dx = goalX - liveActor.x;
      const dy = goalY - liveActor.y;
      const totalD = Math.hypot(dx, dy);
      if (totalD > 0.6) {
        let moved = false;
        const ratios = [1.0, 0.82, 0.65, 0.45];
        const angleOffsets = [0, 0.35, -0.35, 0.7, -0.7];
        const effMove = getEffectiveMoveStat(liveActor, ignoreInjured) + aiExtraBase;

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
              aiExtraBase,
              curState.enemy.equipment,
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
              actionSummaries.push(`推进 ${prev.totalInches}"`);
              moved = true;
              break;
            }
          }
        }
        if (moved) continue;
      }
    }

    if (!liveActor.hasDashedThisActivation && !liveActor.hasChargedThisTurn) {
      const targetObj = curState.killzone.objectives[1] || curState.killzone.objectives[0];
      const ang = Math.atan2(targetObj.y - liveActor.y, targetObj.x - liveActor.x);
      const tx = liveActor.x + Math.cos(ang) * 2.5;
      const ty = liveActor.y + Math.sin(ang) * 2.5;
      if (isValidStandingSpot(tx, ty, liveActor, curState.killzone, curState.operatives, false).ok) {
        const prev = computeFreeMovePreview(
          liveActor,
          tx,
          ty,
          'dash',
          curState.killzone,
          curState.operatives,
          curState.zoneTokens,
          aiExtraBase,
          curState.enemy.equipment,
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
          actionSummaries.push(`冲刺 ${prev.totalInches}"`);
          continue;
        }
      }
    }

    break;
  }

  const bannerText =
    actionSummaries.length > 0
      ? `敌方【${actor.template.shortName}】：${actionSummaries.join(' → ')}`
      : `敌方【${actor.template.shortName}】隐蔽待命`;

  const endActor = curState.operatives.find((o) => o.uid === actor.uid);
  const movedDist = endActor
    ? distPoints(actor.x, actor.y, endActor.x, endActor.y)
    : 0;
  const aiTrace =
    endActor && movedDist > 0.25
      ? {
          side: 'enemy' as const,
          opUid: actor.uid,
          opName: actor.template.shortName,
          fromX: actor.x,
          fromY: actor.y,
          toX: endActor.x,
          toY: endActor.y,
          fromFloor: getOperativeFloor(actor, curState.killzone),
          toFloor: getOperativeFloor(endActor, curState.killzone),
          actionLabel: actionSummaries[0] || '机动',
          movedAt: Date.now(),
        }
      : curState.lastMoveTrace;

  const advanced = advanceTurnAfterActivation(curState, actor.uid);
  return {
    ...advanced,
    aiBanner: bannerText,
    lastMoveTrace: aiTrace,
  };
}

export function toggleHatchwayDoor(
  state: GameState,
  actorUid: string,
  doorId: string
): GameState {
  const actor = state.operatives.find((o) => o.uid === actorUid);
  if (!actor || actor.hp <= 0 || actor.inReserve || actor.ap < 1) return state;
  if (!canPerformActionInCounteract(actor, 'door')) return state;
  if (getOperativeFloor(actor, state.killzone) !== 1) return state;
  if (getEnemiesInControlRange(actor, state.operatives).length > 0) return state;

  const door = state.killzone.terrains.find(
    (t) => t.id === doorId && t.trait === 'door'
  );
  if (!door) return state;
  const distToDoor =
    pointToRectDist(actor.x, actor.y, door.x, door.y, door.width, door.height) -
    getBaseRadiusInches(actor.template.baseSize);
  if (distToDoor > 1.25) return state;

  const doorName = door.name;
  const opened = !door.isOpen;
  const nextTerrains = state.killzone.terrains.map((t) =>
    t.id === doorId ? { ...t, isOpen: opened } : t
  );

  const nextState: GameState = {
    ...state,
    killzone: {
      ...state.killzone,
      terrains: nextTerrains,
    },
    operatives: state.operatives.map((o) =>
      o.uid === actorUid
        ? {
            ...o,
            ap: o.ap - 1,
            actionsPerformedThisTurn: recordOperativeTurnAction(o, 'door'),
          }
        : o
    ),
    battleLog: [
      ...state.battleLog,
      `🚪【${actor.template.shortName}】消耗 1AP ${opened ? '打开' : '关闭'}了【${doorName}】！`,
    ],
    stateVersion: state.stateVersion + 1,
  };

  return opened ? checkTriggersAfterMoveOrDoor(nextState, actorUid) : nextState;
}

export function performObjectiveMissionAction(
  state: GameState,
  actorUid: string,
  objId: 'A' | 'B' | 'C'
): GameState {
  const actor = state.operatives.find((o) => o.uid === actorUid);
  if (!actor || actor.hp <= 0 || actor.inReserve || actor.ap < 1 || actor.template.isBeastOrDrone) {
    return state;
  }
  if (!canPerformActionInCounteract(actor, 'mission')) return state;

  const isPlayer = actor.side === 'player';
  let nextPlayer = { ...state.player, score: { ...state.player.score } };
  let nextEnemy = { ...state.enemy, score: { ...state.enemy.score } };
  const logs = [...state.battleLog];
  let acted = false;

  const tp2PlusOnly =
    state.critOp.id === 'transmission' ||
    state.critOp.id === 'extraction' ||
    state.critOp.id === 'signal_pulse' ||
    state.critOp.id === 'secure';
  if (tp2PlusOnly && state.turningPoint < 2) {
    return state;
  }

  const lootedCountThisTurn = state.killzone.objectives.filter((o) =>
    isPlayer ? o.lootedThisTurnPlayer : o.lootedThisTurnEnemy
  ).length;
  const transmittedCountThisTurn = state.killzone.objectives.filter((o) =>
    isPlayer ? o.transmittedThisTurnPlayer : o.transmittedThisTurnEnemy
  ).length;

  const nextObjs = state.killzone.objectives.map((obj) => {
    if (obj.id !== objId) return obj;
    if (state.critOp.id === 'secure') {
      if (obj.securedBy !== actor.side) {
        acted = true;
        logs.push(`🚩【${actor.template.shortName}】稳固宣称了目标点 ${objId}！`);
        return { ...obj, securedBy: actor.side };
      }
      return obj;
    }
    if (state.critOp.id === 'loot') {
      if (lootedCountThisTurn >= 2) return obj;
      if (isPlayer && !obj.lootedThisTurnPlayer && nextPlayer.score.critVp < 6) {
        acted = true;
        nextPlayer.score.critVp += 1;
        logs.push(`📦【${actor.template.shortName}】搜刮目标点 ${objId} 军火箱，立即获得 +1 VP！`);
        return { ...obj, lootedThisTurnPlayer: true };
      }
      if (!isPlayer && !obj.lootedThisTurnEnemy && nextEnemy.score.critVp < 6) {
        acted = true;
        nextEnemy.score.critVp += 1;
        logs.push(`📦 敌方【${actor.template.shortName}】搜刮目标点 ${objId}，敌方 +1 VP。`);
        return { ...obj, lootedThisTurnEnemy: true };
      }
    }
    if (state.critOp.id === 'transmission' || state.critOp.id === 'extraction') {
      if (state.critOp.id === 'transmission' && transmittedCountThisTurn >= 1) {
        return obj;
      }
      if (state.critOp.id === 'extraction' && objId !== 'B') {
        return obj;
      }
      if (isPlayer && !obj.transmittedThisTurnPlayer && nextPlayer.score.critVp < 6) {
        acted = true;
        nextPlayer.score.critVp += 1;
        logs.push(`📡【${actor.template.shortName}】完成目标点 ${objId} 信号/数据上传，立即获得 +1 VP！`);
        return { ...obj, transmittedThisTurnPlayer: true };
      }
      if (!isPlayer && !obj.transmittedThisTurnEnemy && nextEnemy.score.critVp < 6) {
        acted = true;
        nextEnemy.score.critVp += 1;
        logs.push(`📡 敌方【${actor.template.shortName}】在目标点 ${objId} 上传数据，敌方 +1 VP。`);
        return { ...obj, transmittedThisTurnEnemy: true };
      }
    }
    if (state.critOp.id === 'signal_pulse') {
      const teamRef = isPlayer ? nextPlayer : nextEnemy;
      if (!teamRef.signalPulsedThisTurn && teamRef.score.critVp < 6) {
        acted = true;
        const controlledCount = state.killzone.objectives.filter(
          (o) => getObjectiveControlInfo(o, state.operatives, state.critOp.id).controlledBy === actor.side
        ).length;
        const pulseVp = controlledCount >= 2 ? 2 : 1;
        teamRef.score.critVp = Math.min(6, teamRef.score.critVp + pulseVp);
        teamRef.signalPulsedThisTurn = true;
        logs.push(
          `📶【${actor.template.shortName}】发射【信号脉冲】！当前控制 ${controlledCount} 点，立即获得 +${pulseVp} VP！`
        );
      }
      return obj;
    }
    if (state.critOp.id === 'sequence_code') {
      const teamRef = isPlayer ? nextPlayer : nextEnemy;
      const coded = new Set(teamRef.sequenceCodedObjectives ?? []);
      if (!coded.has(objId) && teamRef.score.critVp < 6) {
        acted = true;
        coded.add(objId);
        teamRef.sequenceCodedObjectives = Array.from(coded);
        let gain = 1;
        if (coded.size === 3) {
          gain += 2;
          logs.push(`🔑【${actor.template.shortName}】完成目标点 ${objId} 破译，集齐 A+B+C 三点顺子连锁！额外奖励 +2 VP（共 +3 VP）！`);
        } else {
          logs.push(`🔑【${actor.template.shortName}】破译了目标点 ${objId} 序列密钥（进度 ${coded.size}/3），获得 +1 VP！`);
        }
        teamRef.score.critVp = Math.min(6, teamRef.score.critVp + gain);
      }
      return obj;
    }
    return obj;
  });

  if (!acted) return state;

  return {
    ...state,
    player: nextPlayer,
    enemy: nextEnemy,
    killzone: {
      ...state.killzone,
      objectives: nextObjs,
    },
    operatives: state.operatives.map((o) =>
      o.uid === actorUid
        ? {
            ...o,
            ap: o.ap - 1,
            actionsPerformedThisTurn: recordOperativeTurnAction(o, 'mission'),
          }
        : o
    ),
    effects: [
      ...state.effects,
      makeEffect({
        type: 'callout',
        x: actor.x,
        y: actor.y,
        text: '📡 任务交互!',
        color: '#69f0ae',
      }),
    ],
    battleLog: logs.slice(-40),
    stateVersion: state.stateVersion + 1,
  };
}

export function performEquipmentAction(
  state: GameState,
  actorUid: string,
  eqId: EquipmentId,
  targetX: number,
  targetY: number
): GameState {
  const actor = state.operatives.find((o) => o.uid === actorUid);
  if (!actor || actor.hp <= 0 || actor.inReserve || actor.ap < 1) return state;
  if (!canPerformActionInCounteract(actor, 'equipment')) return state;

  const isPlayer = actor.side === 'player';
  const team = isPlayer ? state.player : state.enemy;
  if (!team.equipment.includes(eqId) || team.usedEquipmentIds.includes(eqId)) {
    return state;
  }

  if (eqId === 'eq_barricade') {
    const bx = Math.max(0.8, Math.min(20.0, targetX - 0.9));
    const by = Math.max(1.0, Math.min(28.5, targetY - 0.35));
    const overlapsHeavyOrObj =
      state.killzone.terrains.some(
        (t) =>
          (t.trait === 'heavy' || t.trait === 'wall' || t.trait === 'door') &&
          bx < t.x + t.width &&
          bx + 1.8 > t.x &&
          by < t.y + t.height &&
          by + 0.7 > t.y
      ) ||
      state.killzone.objectives.some(
        (obj) => distPoints(bx + 0.9, by + 0.35, obj.x, obj.y) < 1.0
      );
    if (overlapsHeavyOrObj) {
      return {
        ...state,
        actionMode: 'idle',
        battleLog: [
          ...state.battleLog,
          `⚠️ 便携防弹路障盾无法架设在重型墙体或目标点内部，请改选开阔地面架设！`,
        ].slice(-40),
      };
    }
  }

  const nextTeam: TeamRuntimeState = {
    ...team,
    usedEquipmentIds: [...team.usedEquipmentIds, eqId],
  };

  let curState: GameState = {
    ...state,
    actionMode: 'idle',
    player: isPlayer ? nextTeam : state.player,
    enemy: !isPlayer ? nextTeam : state.enemy,
    operatives: state.operatives.map((o) =>
      o.uid === actorUid
        ? {
            ...o,
            ap: o.ap - 1,
            actionsPerformedThisTurn: recordOperativeTurnAction(o, 'equipment'),
          }
        : o
    ),
    stateVersion: state.stateVersion + 1,
  };

  if (eqId === 'eq_smoke_grenade') {
    return {
      ...curState,
      zoneTokens: [
        ...curState.zoneTokens,
        {
          id: `smoke_${Date.now()}`,
          type: 'smoke',
          owner: actor.side,
          x: targetX,
          y: targetY,
          radius: 2.5,
          label: '💨 战术浓烟',
        },
      ],
      effects: [
        ...curState.effects,
        makeEffect({
          type: 'callout',
          x: targetX,
          y: targetY,
          text: '💨 烟雾遮蔽生效!',
          color: '#cfd8dc',
        }),
      ],
      battleLog: [
        ...curState.battleLog,
        `💨【${actor.template.shortName}】投掷战术烟雾手雷，生成半径 2.5" 浓烟遮蔽区！`,
      ],
    };
  }

  if (eqId === 'eq_med_stimms') {
    return {
      ...curState,
      operatives: curState.operatives.map((o) =>
        o.uid === actorUid ? { ...o, hp: Math.min(o.maxHp, o.hp + 4) } : o
      ),
      effects: [
        ...curState.effects,
        makeEffect({
          type: 'heal',
          x: actor.x,
          y: actor.y,
          text: '💉兴奋剂 +4HP',
          color: '#69f0ae',
        }),
      ],
      battleLog: [
        ...curState.battleLog,
        `💉【${actor.template.shortName}】注射战地复苏兴奋剂，恢复 4 点生命！`,
      ],
    };
  }

  if (eqId === 'eq_barricade') {
    return {
      ...curState,
      killzone: {
        ...curState.killzone,
        terrains: [
          ...curState.killzone.terrains,
          {
            id: `eq_bar_${Date.now()}`,
            name: '便携防弹路障盾',
            trait: 'light',
            x: Math.max(0.8, Math.min(20.0, targetX - 0.9)),
            y: Math.max(1.0, Math.min(28.5, targetY - 0.35)),
            width: 1.8,
            height: 0.7,
            visualStyle: 'barricade',
          },
        ],
      },
      effects: [
        ...curState.effects,
        makeEffect({
          type: 'callout',
          x: targetX,
          y: targetY,
          text: '🛡️ 轻掩体已架设!',
          color: '#ffe082',
        }),
      ],
      battleLog: [
        ...curState.battleLog,
        `🛡️【${actor.template.shortName}】原地架设【便携防弹路障盾】，提供永久轻掩体保护！`,
      ],
    };
  }

  if (eqId === 'eq_frag_pack') {
    const victims = curState.operatives.filter(
      (o) =>
        o.side !== actor.side &&
        o.hp > 0 &&
        distPoints(o.x, o.y, targetX, targetY) <= 2.3
    );
    curState = {
      ...curState,
      operatives: curState.operatives.map((o) =>
        o.uid === actorUid ? { ...o, order: 'engage' } : o
      ),
      effects: [
        ...curState.effects,
        makeEffect({
          type: 'explosion',
          x: targetX,
          y: targetY,
          text: '💣 破片手雷!',
          color: '#ff9800',
        }),
      ],
      battleLog: [
        ...curState.battleLog,
        `💣【${actor.template.shortName}】投掷装备破片手雷，波及 ${victims.length} 名敌军！`,
      ],
    };
    for (const v of victims) {
      const dmg = 3 + Math.floor(Math.random() * 3);
      curState = applyDamageToOperative(curState, v.uid, dmg, actor.uid).nextState;
    }
    return curState;
  }

  return curState;
}

export function performUniqueActionImmediate(
  state: GameState,
  actorUid: string,
  actionId: string,
  targetX: number,
  targetY: number,
  targetOpUid?: string
): GameState {
  const actor = state.operatives.find((o) => o.uid === actorUid);
  if (!actor || actor.hp <= 0 || actor.inReserve) return state;
  if (!canPerformActionInCounteract(actor, 'unique')) return state;
  const def = actor.template.uniqueActions.find((u) => u.id === actionId);
  if (!def || actor.ap < def.apCost) return state;

  let curState: GameState = {
    ...state,
    actionMode: 'idle',
    selectedUniqueActionId: null,
    stateVersion: state.stateVersion + 1,
    operatives: state.operatives.map((o) =>
      o.uid === actorUid
        ? {
            ...o,
            ap: o.ap - def.apCost,
            obscuredBuff: def.effectType === 'move_storm' ? true : o.obscuredBuff,
            actionsPerformedThisTurn: recordOperativeTurnAction(o, 'unique'),
            usedOnceTurnActions: def.oncePerTurn
              ? [...o.usedOnceTurnActions, def.id]
              : o.usedOnceTurnActions,
            usedOnceBattleActions: def.oncePerBattle
              ? [...o.usedOnceBattleActions, def.id]
              : o.usedOnceBattleActions,
          }
        : o
    ),
  };

  if (def.effectType === 'move_storm') {
    const existing = curState.zoneTokens.find(
      (z) => z.type === 'storm' && z.owner === actor.side
    );
    const nextTokens: BattlefieldZoneToken[] = existing
      ? curState.zoneTokens.map((z) =>
          z.id === existing.id ? { ...z, x: targetX, y: targetY } : z
        )
      : [
          ...curState.zoneTokens,
          {
            id: `storm_${actor.side}`,
            type: 'storm',
            owner: actor.side,
            x: targetX,
            y: targetY,
            radius: 6.0,
            label: `${actor.side === 'player' ? '我方' : '敌方'}元素风暴 (6")`,
          },
        ];

    return {
      ...curState,
      zoneTokens: nextTokens,
      effects: [
        ...curState.effects,
        makeEffect({
          type: 'callout',
          x: targetX,
          y: targetY,
          text: '❄️ 元素风暴降临!',
          color: '#7fd8ff',
        }),
      ],
      battleLog: [
        ...curState.battleLog,
        `❄️【${actor.template.shortName}】吟唱符文，将 6" 元素风暴召唤至 (${targetX.toFixed(
          1
        )}", ${targetY.toFixed(1)}")！`,
      ],
    };
  }

  if (def.effectType === 'place_mine') {
    return {
      ...curState,
      zoneTokens: [
        ...curState.zoneTokens,
        {
          id: `mine_${Date.now()}`,
          type: 'haywire_mine',
          owner: actor.side,
          x: targetX,
          y: targetY,
          radius: 1.8,
          label: '⚡电磁脉冲雷',
        },
      ],
      effects: [
        ...curState.effects,
        makeEffect({
          type: 'callout',
          x: targetX,
          y: targetY,
          text: '⚡ 已布设电磁雷',
          color: '#ffb74d',
        }),
      ],
      battleLog: [
        ...curState.battleLog,
        `💣【${actor.template.shortName}】在 (${targetX.toFixed(1)}", ${targetY.toFixed(
          1
        )}") 埋设了感应电磁雷！`,
      ],
    };
  }

  if (def.effectType === 'place_contagion') {
    const filtered = curState.zoneTokens.filter(
      (z) => !(z.type === 'contagion' && z.owner === actor.side)
    );
    const healedOps = curState.operatives.map((o) =>
      o.side === actor.side && o.hp > 0 && distPoints(o.x, o.y, targetX, targetY) <= 3.5
        ? { ...o, hp: Math.min(o.maxHp, o.hp + 3) }
        : o
    );
    return {
      ...curState,
      operatives: healedOps,
      zoneTokens: [
        ...filtered,
        {
          id: `contagion_${actor.side}`,
          type: 'contagion',
          owner: actor.side,
          x: targetX,
          y: targetY,
          radius: 3.5,
          label: '☣️ 腐蝇毒云',
        },
      ],
      effects: [
        ...curState.effects,
        makeEffect({
          type: 'heal',
          x: targetX,
          y: targetY,
          text: '☣️ 腐蝇毒雾 +3HP',
          color: '#a6db5c',
        }),
      ],
      battleLog: [
        ...curState.battleLog,
        `☣️【${actor.template.shortName}】唤起腐蝇毒云笼罩战场，雾内友军恢复生命并获遮蔽！`,
      ],
    };
  }

  if (def.effectType === 'heal_ally' || def.effectType === 'buff_ally') {
    if (def.id === 'ua_stop_mukkin_about') {
      const clickedAlly =
        curState.operatives.find(
          (o) =>
            o.uid === targetOpUid &&
            o.side === actor.side &&
            o.hp > 0 &&
            isNonGrotNob(o) &&
            edgeDistance(actor, o) <= (def.range ?? 6) + 0.05
        ) ||
        curState.operatives.find(
          (o) =>
            o.side === actor.side &&
            o.hp > 0 &&
            isNonGrotNob(o) &&
            distPoints(o.x, o.y, targetX, targetY) <= 1.5 &&
            edgeDistance(actor, o) <= (def.range ?? 6) + 0.05
        ) ||
        curState.operatives.find(
          (o) =>
            o.side === actor.side &&
            o.hp > 0 &&
            isNonGrotNob(o) &&
            (o.riledTokens ?? 0) < 1 &&
            edgeDistance(actor, o) <= (def.range ?? 6) + 0.05
        ) ||
        actor;
      return {
        ...curState,
        operatives: curState.operatives.map((o) =>
          o.uid === clickedAlly.uid && isNonGrotNob(o)
            ? { ...o, riledTokens: 1 }
            : o
        ),
        effects: [
          ...curState.effects,
          makeEffect({
            type: 'callout',
            x: clickedAlly.x,
            y: clickedAlly.y,
            text: '😡 激怒 Riled!',
            color: '#f59e0b',
          }),
        ],
        battleLog: [
          ...curState.battleLog,
          `📢【${actor.template.shortName}】咆哮「别磨蹭了！」：【${clickedAlly.template.shortName}】立即获得【😡 激怒 Riled】标记！`,
        ],
      };
    }

    const isVexilla = def.id === 'ua_lotd_vexilla';
    const nextPyroCap = Math.min(4, curState.turningPoint + 1);
    const ally =
      curState.operatives.find((o) => o.uid === targetOpUid) ||
      curState.operatives.find(
        (o) =>
          o.side === actor.side && o.hp > 0 && distPoints(o.x, o.y, targetX, targetY) <= 1.5
      ) ||
      actor;
    const healAmt = isVexilla ? 3 : def.effectType === 'heal_ally' ? 4 : 2;
    return {
      ...curState,
      operatives: curState.operatives.map((o) =>
        o.uid === ally.uid
          ? {
              ...o,
              hp: Math.min(o.maxHp, o.hp + healAmt),
              aplModifier: 0,
              obscuredBuff: def.effectType === 'buff_ally' ? true : o.obscuredBuff,
              pyromortisBoost:
                isVexilla && o.template.sprite.startsWith('lotd_')
                  ? Math.min(nextPyroCap, (o.pyromortisBoost ?? curState.turningPoint) + 1)
                  : o.pyromortisBoost,
              ap: isVexilla && nextPyroCap >= 2 && o.ap < 3 ? Math.max(o.ap, 2) : o.ap,
            }
          : o
      ),
      effects: [
        ...curState.effects,
        makeEffect({
          type: 'heal',
          x: ally.x,
          y: ally.y,
          text: isVexilla
            ? `+${healAmt} HP & 亡火 Lv.${nextPyroCap}`
            : `+${healAmt} HP${def.effectType === 'buff_ally' ? ' & 凛冬遮蔽' : ''}`,
          color: isVexilla ? '#ff922e' : '#69f0ae',
        }),
      ],
      battleLog: [
        ...curState.battleLog,
        `💚【${actor.template.shortName}】对【${ally.template.shortName}】施放【${def.name}】，恢复 ${healAmt} 点生命！`,
      ],
    };
  }

  if (def.effectType === 'scan_enemy' || def.effectType === 'markerlight') {
    const enemyTarget =
      curState.operatives.find((o) => o.uid === targetOpUid) ||
      curState.operatives.find(
        (o) =>
          o.side !== actor.side && o.hp > 0 && distPoints(o.x, o.y, targetX, targetY) <= 1.8
      );
    if (!enemyTarget) return state;

    return {
      ...curState,
      operatives: curState.operatives.map((o) =>
        o.uid === enemyTarget.uid
          ? {
              ...o,
              omnispexScanned: def.effectType === 'scan_enemy' ? true : o.omnispexScanned,
              markerlights:
                def.effectType === 'markerlight' ? o.markerlights + 2 : o.markerlights,
            }
          : o
      ),
      effects: [
        ...curState.effects,
        makeEffect({
          type: 'beam',
          x: actor.x,
          y: actor.y,
          targetX: enemyTarget.x,
          targetY: enemyTarget.y,
          color: '#4be8ff',
        }),
        makeEffect({
          type: 'callout',
          x: enemyTarget.x,
          y: enemyTarget.y,
          text: def.effectType === 'markerlight' ? '🎯 标记光束 +2!' : '👁️ 掩体破除!',
          color: '#4be8ff',
        }),
      ],
      battleLog: [
        ...curState.battleLog,
        `🎯【${actor.template.shortName}】使用【${def.name}】锁定【${enemyTarget.template.shortName}】！`,
      ],
    };
  }

  if (def.effectType === 'aoe_attack') {
    if (def.id === 'ua_nobz_skav_squig') {
      const targetEnemy =
        curState.operatives.find((o) => o.uid === targetOpUid && o.hp > 0 && !o.inReserve) ||
        curState.operatives
          .filter((o) => o.side !== actor.side && o.hp > 0 && !o.inReserve)
          .sort(
            (a, b) =>
              distPoints(a.x, a.y, targetX, targetY) - distPoints(b.x, b.y, targetX, targetY)
          )[0];
      if (!targetEnemy || distPoints(targetEnemy.x, targetEnemy.y, targetX, targetY) > 2.4) {
        return state;
      }
      const d6 = rollD6();
      const succeeded = d6 > targetEnemy.template.apl;
      curState = {
        ...curState,
        effects: [
          ...curState.effects,
          makeEffect({
            type: 'callout',
            x: targetEnemy.x,
            y: targetEnemy.y,
            text: succeeded ? `🦷 D6=${d6}>${targetEnemy.template.apl} -1APL` : `🦷 D6=${d6} 未生效`,
            color: succeeded ? '#ffd54f' : '#b0bec5',
          }),
        ],
        battleLog: [
          ...curState.battleLog,
          succeeded
            ? `🦷【${actor.template.shortName}】放出咬人史古格干扰【${targetEnemy.template.shortName}】，投出 ${d6} (> 目标 APL ${targetEnemy.template.apl})：造成 -1 APL 干扰（0 直接伤害）！`
            : `🦷【${actor.template.shortName}】放出咬人史古格干扰【${targetEnemy.template.shortName}】，投出 ${d6} (≤ 目标 APL ${targetEnemy.template.apl})：未能撼动敌军！`,
        ].slice(-40),
      };
      if (succeeded) {
        curState = applyDamageToOperative(
          curState,
          targetEnemy.uid,
          0,
          actor.uid,
          true
        ).nextState;
      }
      return curState;
    }

    const victims = curState.operatives.filter(
      (o) => o.side !== actor.side && o.hp > 0 && !o.inReserve && distPoints(o.x, o.y, targetX, targetY) <= 2.4
    );
    const isDynamite = def.id === 'ua_ork_dynamite';
    const isStunGrenade = def.id === 'ua_ork_stun_grenade';
    const isKrak = def.id.includes('krak');

    const calloutText = isDynamite
      ? '🧨 重型炸药包!'
      : isStunGrenade
      ? '💥 震荡闪光 -1APL!'
      : isKrak
      ? '💣 穿甲雷爆破!'
      : '💥 高爆破片!';

    curState = {
      ...curState,
      operatives: curState.operatives.map((o) =>
        o.uid === actorUid ? { ...o, order: 'engage' } : o
      ),
      effects: [
        ...curState.effects,
        makeEffect({
          type: 'explosion',
          x: targetX,
          y: targetY,
          text: calloutText,
          color: isDynamite ? '#ff5252' : isStunGrenade ? '#ffd54f' : '#ff9100',
        }),
      ],
      battleLog: [
        ...curState.battleLog,
        `💣【${actor.template.shortName}】使用【${def.name}】，命中 ${victims.length} 名敌军${
          isStunGrenade ? '并造成震慑 (-1 APL)' : ''
        }！`,
      ],
    };
    for (const v of victims) {
      const dmg = isDynamite
        ? 5 + Math.floor(Math.random() * 4)
        : isKrak
        ? 4 + Math.floor(Math.random() * 3)
        : isStunGrenade
        ? 2 + Math.floor(Math.random() * 3)
        : 3 + Math.floor(Math.random() * 3);
      curState = applyDamageToOperative(
        curState,
        v.uid,
        dmg,
        actor.uid,
        isStunGrenade
      ).nextState;
    }
    return curState;
  }

  if (def.effectType === 'squig_boom') {
    const victims = curState.operatives.filter(
      (o) => o.uid !== actor.uid && o.hp > 0 && distPoints(o.x, o.y, actor.x, actor.y) <= 2.8
    );
    curState = {
      ...curState,
      effects: [
        ...curState.effects,
        makeEffect({
          type: 'explosion',
          x: actor.x,
          y: actor.y,
          text: '💥 WAAAGH BOOM!!',
          color: '#ff3d00',
        }),
      ],
      battleLog: [
        ...curState.battleLog,
        `💥【炸弹史奎格】轰然自爆！炸飞周围 ${victims.length} 个目标！`,
      ],
    };
    for (const v of victims) {
      const dmg = 6 + Math.floor(Math.random() * 4);
      curState = applyDamageToOperative(curState, v.uid, dmg, actor.uid).nextState;
    }
    curState = applyDamageToOperative(curState, actor.uid, 99).nextState;
    return curState;
  }

  return curState;
}
