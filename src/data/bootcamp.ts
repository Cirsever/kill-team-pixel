import type {
  GameState,
  MatchCosmeticsLoadout,
  OperativeInstance,
} from '../types/game';
import {
  ROSTER_ANGELS_OF_DEATH,
  ROSTER_KOMMANDOS,
  ROSTER_PATHFINDERS,
  ROSTER_WOLF_SCOUTS,
} from './factions';
import { CRIT_OPS, KILLZONES, TAC_OPS } from './missions';
import {
  BOOTCAMP_STAGE_REWARDS,
  STANDARD_COMPETITIVE_CLOCK,
} from './commanderProgression';
import {
  distPoints,
  evaluateShootingTarget,
  getEnemiesInControlRange,
  getObjectiveControlInfo,
  isOperativeOnVantage,
} from '../engine/geometry';
import { createInitialGameState, finalizeBattle } from '../engine/gameLogic';

export type BootcampStageId =
  | 'bootcamp_1_stealth_move'
  | 'bootcamp_2_vantage_dice'
  | 'bootcamp_3_melee_objective';

export type BootcampSpotlightAction =
  | 'move'
  | 'dash'
  | 'engage'
  | 'climb_2f'
  | 'shoot'
  | 'charge'
  | 'fight'
  | 'objective';

export interface BootcampStageDef {
  id: BootcampStageId;
  orderIndex: 1 | 2 | 3;
  badgeIcon: string;
  title: string;
  subtitleEn: string;
  estimatedTimeLabel: string;
  playerFactionLabel: string;
  enemyFactionLabel: string;
  summary: string;
  objectivesSummary: string[];
  firstClearGold: number;
  firstClearXp: number;
  replayXp: number;
  bonusCosmeticId?: string;
  bonusCosmeticLabel?: string;
  buildState: (cosmetics?: MatchCosmeticsLoadout) => GameState;
}

export interface BootcampStepStatus {
  id: string;
  label: string;
  completed: boolean;
  hint: string;
  spotlightAction: BootcampSpotlightAction;
  targetInchCoords?: { x: number; y: number };
}

export interface BootcampProgressEvaluation {
  stageId: BootcampStageId;
  stageTitle: string;
  steps: BootcampStepStatus[];
  currentStepIndex: number;
  completedCount: number;
  totalSteps: number;
  isVictory: boolean;
  isFailed: boolean;
  activeHint: string;
  spotlightAction?: BootcampSpotlightAction;
  targetInchCoords?: { x: number; y: number };
}

// ==================== STAGE 1: MOVE, DASH & CONCEAL COVER ====================

const STAGE_1_START_X = 3.8;
const STAGE_1_START_Y = 21.6;

function buildStage1State(cosmetics?: MatchCosmeticsLoadout): GameState {
  const base = createInitialGameState({
    mode: 'pve',
    aiDifficulty: 'recruit',
    coachMode: true,
    isTutorial: true,
    playerRoster: ROSTER_WOLF_SCOUTS,
    enemyRoster: ROSTER_PATHFINDERS,
    killzone: KILLZONES[0], // Volkus
    critOp: CRIT_OPS[0], // Transmission
    playerTacOp: TAC_OPS[0],
    enemyTacOp: TAC_OPS[4],
    playerPrimaryOp: 'crit',
    enemyPrimaryOp: 'crit',
    playerEquipment: ['eq_climbing_rope'],
    enemyEquipment: [],
    clockConfig: { ...STANDARD_COMPETITIVE_CLOCK, enabled: false },
  });

  const scout = base.operatives.find(
    (o) => o.template.templateId === 'ws_pack_leader'
  )!;
  const enemySentry = base.operatives.find(
    (o) => o.side === 'enemy' && o.template.templateId === 'tau_leader'
  )!;

  const ops: OperativeInstance[] = [
    {
      ...scout,
      x: STAGE_1_START_X,
      y: STAGE_1_START_Y,
      elevation: 1,
      ap: 3,
      maxAp: 3,
      order: 'conceal',
      activatedThisTurn: false,
      hasMovedThisActivation: false,
      hasDashedThisActivation: false,
    },
    {
      ...enemySentry,
      x: 4.4,
      y: 9.8,
      elevation: 1,
      ap: 0,
      maxAp: 2,
      order: 'engage',
      onGuard: false,
      activatedThisTurn: true,
    },
  ];

  return {
    ...base,
    turningPoint: 2,
    phase: 'firefight',
    deployingSide: undefined,
    activeTurnSide: 'player',
    initiativeSide: 'player',
    selectedOperativeId: scout.uid,
    bootcampStageId: 'bootcamp_1_stealth_move',
    cosmetics,
    strategyInfo: {
      ...base.strategyInfo,
      rolled: true,
      decided: true,
      playerRoll: 6,
      enemyRoll: 2,
      winnerSide: 'player',
      cpAwardedForTp: true,
    },
    operatives: ops,
    zoneTokens: [],
    battleLog: [
      '🎓【新兵训练营 · 第一课】：移动、冲刺与掩体潜行！',
      '💡 任务目标：① 先点【🥾 移动】贴靠西路军火掩体箱 (4.3", 17.8")；② 再点【💨 冲刺】进入目标点 A 控制区并贴近西北掩体路障 (4.5", 15.0")，保持【▼ 隐蔽】免疫敌方平地射击！',
    ],
  };
}

// ==================== STAGE 2: ENGAGE, 2F VANTAGE & 4-STEP DICE ====================

function buildStage2State(cosmetics?: MatchCosmeticsLoadout): GameState {
  const base = createInitialGameState({
    mode: 'pve',
    aiDifficulty: 'recruit',
    coachMode: true,
    isTutorial: true,
    playerRoster: ROSTER_ANGELS_OF_DEATH,
    enemyRoster: ROSTER_PATHFINDERS,
    killzone: KILLZONES[0], // Volkus (South 2-Story Ruin Stronghold)
    critOp: CRIT_OPS[0],
    playerTacOp: TAC_OPS[2],
    enemyTacOp: TAC_OPS[4],
    playerPrimaryOp: 'kill',
    enemyPrimaryOp: 'crit',
    playerEquipment: ['eq_purity_talisman'],
    enemyEquipment: [],
    clockConfig: { ...STANDARD_COMPETITIVE_CLOCK, enabled: false },
  });

  const warrior = base.operatives.find(
    (o) => o.side === 'player' && o.template.templateId === 'sm_warrior'
  )!;
  const sniper = base.operatives.find(
    (o) => o.side === 'player' && o.template.templateId === 'sm_sniper'
  )!;
  const enemyGunner = base.operatives.find(
    (o) => o.side === 'enemy' && o.template.templateId === 'tau_medic'
  )!;

  const ops: OperativeInstance[] = [
    {
      ...warrior,
      x: 7.2,
      y: 24.4,
      elevation: 1,
      ap: 3,
      maxAp: 3,
      order: 'conceal',
      activatedThisTurn: false,
    },
    {
      ...sniper,
      x: 5.4,
      y: 24.4,
      elevation: 1,
      ap: 3,
      maxAp: 3,
      order: 'conceal',
      activatedThisTurn: false,
    },
    {
      ...enemyGunner,
      x: 11.0,
      y: 16.5,
      elevation: 1,
      hp: 4,
      maxHp: 8,
      ap: 0,
      maxAp: 2,
      order: 'conceal',
      onGuard: false,
      activatedThisTurn: true,
    },
  ];

  return {
    ...base,
    turningPoint: 2,
    phase: 'firefight',
    deployingSide: undefined,
    activeTurnSide: 'player',
    initiativeSide: 'player',
    selectedOperativeId: warrior.uid,
    targetMoveFloor: 2,
    bootcampStageId: 'bootcamp_2_vantage_dice',
    cosmetics,
    strategyInfo: {
      ...base.strategyInfo,
      rolled: true,
      decided: true,
      playerRoll: 6,
      enemyRoll: 3,
      winnerSide: 'player',
      cpAwardedForTp: true,
    },
    operatives: ops,
    zoneTokens: [],
    battleLog: [
      '🎓【新兵训练营 · 第二课】：▲ 交战开火、▲ 2F 二层高台破隐与四步投骰！',
      '💡 敌方枪手（4 HP）躲在轻掩体后保持【▼ 隐蔽】，平地无法锁定！① 先切换【▲ 交战】；② 攀爬登上南侧废墟【▲ 2F 制高露台】(8.2", 21.2") 俯射破隐；③ 开火投骰将其击倒！',
    ],
  };
}

// ==================== STAGE 3: CHARGE, MELEE STRIKE/PARRY & OBJECTIVE B ====================

function buildStage3State(cosmetics?: MatchCosmeticsLoadout): GameState {
  const base = createInitialGameState({
    mode: 'pve',
    aiDifficulty: 'recruit',
    coachMode: true,
    isTutorial: true,
    playerRoster: ROSTER_KOMMANDOS,
    enemyRoster: ROSTER_PATHFINDERS,
    killzone: KILLZONES[2], // Fenrisian Extraction Rig (Central Platform B)
    critOp: CRIT_OPS[0], // Transmission (1AP upload on controlled objective)
    playerTacOp: TAC_OPS[2],
    enemyTacOp: TAC_OPS[6],
    playerPrimaryOp: 'crit',
    enemyPrimaryOp: 'crit',
    playerEquipment: ['eq_climbing_rope'],
    enemyEquipment: [],
    clockConfig: { ...STANDARD_COMPETITIVE_CLOCK, enabled: false },
  });

  const nob = base.operatives.find(
    (o) => o.side === 'player' && o.template.templateId === 'ork_nob'
  )!;
  const boy = base.operatives.find(
    (o) => o.side === 'player' && o.template.templateId === 'ork_boy_1'
  )!;
  const guard = base.operatives.find(
    (o) => o.side === 'enemy' && o.template.templateId === 'tau_leader'
  )!;
  const rearSentry = base.operatives.find(
    (o) => o.side === 'enemy' && o.template.templateId === 'tau_medic'
  )!;

  const ops: OperativeInstance[] = [
    {
      ...nob,
      x: 9.4,
      y: 18.6,
      elevation: 1,
      ap: 3,
      maxAp: 3,
      order: 'engage',
      activatedThisTurn: false,
    },
    {
      ...boy,
      x: 12.7,
      y: 17.6,
      elevation: 1,
      ap: 2,
      maxAp: 2,
      order: 'engage',
      activatedThisTurn: false,
    },
    {
      ...guard,
      x: 11.0,
      y: 15.0,
      elevation: 1,
      hp: 5,
      maxHp: 9,
      ap: 0,
      maxAp: 2,
      order: 'engage',
      onGuard: false,
      activatedThisTurn: true,
    },
    {
      ...rearSentry,
      x: 11.0,
      y: 3.6,
      elevation: 1,
      hp: 8,
      maxHp: 8,
      ap: 0,
      maxAp: 2,
      order: 'conceal',
      onGuard: false,
      activatedThisTurn: true,
    },
  ];

  return {
    ...base,
    turningPoint: 3,
    phase: 'firefight',
    deployingSide: undefined,
    activeTurnSide: 'player',
    initiativeSide: 'player',
    selectedOperativeId: nob.uid,
    bootcampStageId: 'bootcamp_3_melee_objective',
    cosmetics,
    player: {
      ...base.player,
      score: { critVp: 4, tacVp: 0, killVp: 0, primaryBonusVp: 0 },
    },
    enemy: {
      ...base.enemy,
      score: { critVp: 4, tacVp: 0, killVp: 0, primaryBonusVp: 0 },
    },
    strategyInfo: {
      ...base.strategyInfo,
      rolled: true,
      decided: true,
      playerRoll: 6,
      enemyRoll: 2,
      winnerSide: 'player',
      cpAwardedForTp: true,
    },
    operatives: ops,
    zoneTokens: [],
    battleLog: [
      '🎓【新兵训练营 · 第三课】：冲锋拼刀、格挡与主任务夺点！',
      '💡 当前主任务 4:4 战平！① 指挥特战老大点【⚔️ 冲锋】贴近中场目标 B 守军；② 发起【🗡️ 近战】体验劈砍与格挡击倒守军；③ 占领目标点 B 并执行【📡 信号上传】夺取胜分通关！',
    ],
  };
}

// ==================== BOOTCAMP CATALOG ====================

export const BOOTCAMP_STAGES: readonly BootcampStageDef[] = [
  {
    id: 'bootcamp_1_stealth_move',
    orderIndex: 1,
    badgeIcon: '🐺',
    title: '第一课：移动、冲刺与掩体潜行',
    subtitleEn: 'Move, Dash & Conceal Cover',
    estimatedTimeLabel: '约 90 秒',
    playerFactionLabel: '太空野狼 · 狼群侦察尖兵',
    enemyFactionLabel: '钛帝国 · 走廊哨兵',
    summary:
      '掌握自由英寸移动与 3" 冲刺推进节奏，体验【▼ 隐蔽】贴靠掩体免疫平地射击的 KT3E 生存法则。',
    objectivesSummary: [
      '完成自由英寸【移动 (Move)】贴靠西侧掩体',
      '使用【💨 冲刺 (Dash)】抢入目标中继点 A 控制区',
      '保持【▼ 隐蔽】+ 掩体保护，免疫敌方平地射击',
    ],
    firstClearGold: BOOTCAMP_STAGE_REWARDS.bootcamp_1_stealth_move.firstClearGold,
    firstClearXp: BOOTCAMP_STAGE_REWARDS.bootcamp_1_stealth_move.firstClearXp,
    replayXp: BOOTCAMP_STAGE_REWARDS.bootcamp_1_stealth_move.replayXp,
    buildState: buildStage1State,
  },
  {
    id: 'bootcamp_2_vantage_dice',
    orderIndex: 2,
    badgeIcon: '🎯',
    title: '第二课：交战开火、二层高台破隐与四步投骰',
    subtitleEn: 'Engage, 2F Vantage & 4-Step Dice',
    estimatedTimeLabel: '约 90 秒',
    playerFactionLabel: '死亡天使 · 介入战士 + 狙击手',
    enemyFactionLabel: '钛帝国 · 轻掩体潜伏枪手 (4 HP)',
    summary:
      '学习切换【▲ 交战】姿态并攀爬登上【▲ 2F 制高点】俯射破除轻掩体隐蔽，完整体验 KT3E 攻防对抗投骰。',
    objectivesSummary: [
      '将特工命令切换为【▲ 交战 (Engage)】',
      '攀爬登上南侧双层废墟【▲ 2F 制高露台】',
      '利用俯射破隐锁定轻掩体后的敌方枪手并完成击杀',
    ],
    firstClearGold: BOOTCAMP_STAGE_REWARDS.bootcamp_2_vantage_dice.firstClearGold,
    firstClearXp: BOOTCAMP_STAGE_REWARDS.bootcamp_2_vantage_dice.firstClearXp,
    replayXp: BOOTCAMP_STAGE_REWARDS.bootcamp_2_vantage_dice.replayXp,
    buildState: buildStage2State,
  },
  {
    id: 'bootcamp_3_melee_objective',
    orderIndex: 3,
    badgeIcon: '⚔️',
    title: '第三课：冲锋拼刀、格挡与主任务夺点',
    subtitleEn: 'Charge, Strike/Parry Duel & VP Win',
    estimatedTimeLabel: '约 90 秒',
    playerFactionLabel: '兽人特战兵 · 特战老大 + 小子',
    enemyFactionLabel: '钛帝国 · 中场守点卫兵 (5 HP)',
    summary:
      '发起冲锋切入敌方 1" 控制区，在近战弹窗体验劈砍/格挡交替对决，随后占领目标点 B 完成信号上传绝杀！',
    objectivesSummary: [
      '发起【⚔️ 冲锋 (Charge)】切入守军 1" 控制区',
      '在近战拼刀中运用劈砍/格挡击倒目标点 B 守军',
      '控制目标点 B 并执行【📡 信号上传】拿下胜分',
    ],
    firstClearGold:
      BOOTCAMP_STAGE_REWARDS.bootcamp_3_melee_objective.firstClearGold,
    firstClearXp: BOOTCAMP_STAGE_REWARDS.bootcamp_3_melee_objective.firstClearXp,
    replayXp: BOOTCAMP_STAGE_REWARDS.bootcamp_3_melee_objective.replayXp,
    bonusCosmeticId:
      BOOTCAMP_STAGE_REWARDS.bootcamp_3_melee_objective.bonusCosmeticId,
    bonusCosmeticLabel: '神圣双头鹰金环底座',
    buildState: buildStage3State,
  },
];

export function getBootcampStageById(
  stageId: string | undefined
): BootcampStageDef | undefined {
  if (!stageId) return undefined;
  return BOOTCAMP_STAGES.find((s) => s.id === stageId);
}

export function buildBootcampStageState(
  stageId: BootcampStageId,
  cosmetics?: MatchCosmeticsLoadout
): GameState {
  const def = getBootcampStageById(stageId) ?? BOOTCAMP_STAGES[0];
  return def.buildState(cosmetics);
}

// ==================== STEP-EVALUATION & VICTORY CHECKS ====================

export function evaluateBootcampProgress(
  state: GameState
): BootcampProgressEvaluation | null {
  const stageDef = getBootcampStageById(state.bootcampStageId);
  if (!stageDef) return null;

  const playerOps = state.operatives.filter((o) => o.side === 'player');
  const alivePlayers = playerOps.filter((o) => o.hp > 0);
  const isFailed = alivePlayers.length === 0;

  let steps: BootcampStepStatus[] = [];

  if (stageDef.id === 'bootcamp_1_stealth_move') {
    const scout = playerOps[0];
    const enemySentry = state.operatives.find((o) => o.side === 'enemy');
    const objA = state.killzone.objectives.find((o) => o.id === 'A');

    const movedEnough = Boolean(
      scout &&
        scout.hp > 0 &&
        (scout.hasMovedThisActivation ||
          distPoints(scout.x, scout.y, STAGE_1_START_X, STAGE_1_START_Y) >= 1.5)
    );

    const objAControlled = Boolean(
      objA &&
        getObjectiveControlInfo(objA, state.operatives, state.critOp.id)
          .controlledBy === 'player'
    );

    let immuneToEnemyFire = false;
    if (scout && scout.hp > 0 && scout.order === 'conceal') {
      if (!enemySentry || enemySentry.hp <= 0) {
        immuneToEnemyFire = true;
      } else {
        const enemyWeapon = enemySentry.template.weapons.find(
          (w) => w.type === 'ranged'
        );
        if (enemyWeapon) {
          const preview = evaluateShootingTarget(
            enemySentry,
            scout,
            enemyWeapon,
            state.killzone,
            state.operatives,
            state.zoneTokens
          );
          immuneToEnemyFire = !preview.valid;
        } else {
          immuneToEnemyFire = true;
        }
      }
    }

    const dashedSafeOnA = Boolean(
      scout &&
        scout.hp > 0 &&
        scout.hasDashedThisActivation &&
        objAControlled &&
        scout.order === 'conceal' &&
        immuneToEnemyFire
    );

    steps = [
      {
        id: 'move_to_cover',
        label: '自由英寸移动 (Move) 贴靠掩体',
        completed: movedEnough,
        hint: '点击【🥾 移动】并选择西侧军火掩体箱后方 (4.3", 17.8") 隐蔽推进！',
        spotlightAction: 'move',
        targetInchCoords: { x: 4.3, y: 17.8 },
      },
      {
        id: 'dash_to_objective_a_concealed',
        label: '冲刺 (Dash) 占领目标点 A 并保持 ▼ 隐蔽防射击',
        completed: dashedSafeOnA,
        hint: '点击【💨 冲刺】推进至目标点 A 西北掩体旁 (4.5", 15.0")，保持【▼ 隐蔽】让敌方哨兵无法锁定！',
        spotlightAction: 'dash',
        targetInchCoords: { x: 4.5, y: 15.0 },
      },
    ];
  } else if (stageDef.id === 'bootcamp_2_vantage_dice') {
    const targetEnemy = state.operatives.find((o) => o.side === 'enemy');
    const targetSlain = !targetEnemy || targetEnemy.hp <= 0;

    const anyEngage =
      targetSlain || alivePlayers.some((op) => op.order === 'engage');
    const anyOnVantage =
      targetSlain ||
      alivePlayers.some((op) => isOperativeOnVantage(op, state.killzone));

    steps = [
      {
        id: 'declare_engage',
        label: '切换特工命令为【▲ 交战 (Engage)】',
        completed: anyEngage,
        hint: '处于【▼ 隐蔽】态无法用常规步枪开火！请先将介入战士切换为【▲ 交战】姿态。',
        spotlightAction: 'engage',
      },
      {
        id: 'climb_vantage_2f',
        label: '攀爬登上南侧废墟【▲ 2F 制高露台】',
        completed: anyOnVantage,
        hint: '点击【🥾 移动】并保持目标楼层为【▲ 2F】，登上南侧双层废墟露台 (8.2", 21.2") 获得俯射破隐优势！',
        spotlightAction: 'climb_2f',
        targetInchCoords: { x: 8.2, y: 21.2 },
      },
      {
        id: 'vantage_shoot_kill',
        label: '俯射破隐并投骰击倒轻掩体后的敌军',
        completed: targetSlain,
        hint: '点击【🔫 射击】锁定中路轻掩体后的敌方枪手 (11.0", 16.5")，完成四步投骰（或点⚡快投）将其击倒！',
        spotlightAction: 'shoot',
        targetInchCoords: { x: 11.0, y: 16.5 },
      },
    ];
  } else {
    // bootcamp_3_melee_objective
    const guard = state.operatives.find(
      (o) => o.side === 'enemy' && o.template.templateId === 'tau_leader'
    );
    const guardSlain = !guard || guard.hp <= 0;
    const chargedOrEngaged =
      guardSlain ||
      alivePlayers.some(
        (op) =>
          op.hasChargedThisTurn ||
          getEnemiesInControlRange(op, state.operatives).some(
            (e) => e.uid === guard?.uid
          )
      );

    const objB = state.killzone.objectives.find((o) => o.id === 'B');
    const objBControlled = Boolean(
      objB &&
        getObjectiveControlInfo(objB, state.operatives, state.critOp.id)
          .controlledBy === 'player'
    );
    const objBScored = Boolean(
      objB?.transmittedThisTurnPlayer ||
        objB?.securedBy === 'player' ||
        state.player.score.critVp > 4
    );
    const capturedAndScoredB = guardSlain && objBControlled && objBScored;

    steps = [
      {
        id: 'charge_guard',
        label: '发起【⚔️ 冲锋 (Charge)】切入守军 1" 控制区',
        completed: chargedOrEngaged,
        hint: '选中特战老大点击【⚔️ 冲锋】，直接冲向中场目标 B 的敌方守军 (11.0", 15.0")！',
        spotlightAction: 'charge',
        targetInchCoords: { x: 11.0, y: 15.0 },
      },
      {
        id: 'melee_slay_guard',
        label: '在近战拼刀中通过劈砍/格挡击倒守军',
        completed: guardSlain,
        hint: '点击【🗡️ 近战】与守军拼刀，体验劈砍（扣血）与格挡（消骰）交替结算将其击倒！',
        spotlightAction: 'fight',
        targetInchCoords: { x: 11.0, y: 15.0 },
      },
      {
        id: 'capture_objective_b',
        label: '控制目标点 B 并执行【📡 信号上传】夺取胜分',
        completed: capturedAndScoredB,
        hint: '让处于目标点 B 内的特工（或激活友军小子移动上点）点【⚙️ 交互 → 📡 信号上传】拿下胜分通关！',
        spotlightAction: 'objective',
        targetInchCoords: { x: 11.0, y: 15.0 },
      },
    ];
  }

  const completedCount = steps.filter((s) => s.completed).length;
  const totalSteps = steps.length;
  const isVictory = !isFailed && completedCount === totalSteps;
  const firstIncompleteIdx = steps.findIndex((s) => !s.completed);
  const currentStepIndex =
    firstIncompleteIdx >= 0 ? firstIncompleteIdx : totalSteps - 1;
  const activeStep = steps[currentStepIndex];

  return {
    stageId: stageDef.id,
    stageTitle: stageDef.title,
    steps,
    currentStepIndex,
    completedCount,
    totalSteps,
    isVictory,
    isFailed,
    activeHint: isVictory
      ? `🎉【${stageDef.title}】全部实战科目达成！`
      : isFailed
      ? '⚠️ 我方特工已阵亡，点击重新开始本课训练！'
      : activeStep?.hint ?? '',
    spotlightAction: isVictory ? undefined : activeStep?.spotlightAction,
    targetInchCoords: isVictory ? undefined : activeStep?.targetInchCoords,
  };
}

export function applyBootcampVictoryIfComplete(state: GameState): GameState {
  if (state.screen === 'gameover' || !state.bootcampStageId) {
    return state;
  }
  const progress = evaluateBootcampProgress(state);
  if (!progress) return state;

  if (progress.isVictory) {
    const finalized = finalizeBattle(state, 'puzzle_solved');
    const stageDef = getBootcampStageById(state.bootcampStageId);
    const rewardNote = stageDef
      ? `首通奖励：+${stageDef.firstClearGold} 🪙、+${stageDef.firstClearXp} XP${
          stageDef.bonusCosmeticLabel
            ? ` + 专属底座【${stageDef.bonusCosmeticLabel}】`
            : ''
        }！`
      : '';
    return {
      ...finalized,
      gameOverSummary: `🎓 训练营通关！【${progress.stageTitle}】全部实战科目已完成！${rewardNote}`,
      battleLog: [
        ...state.battleLog,
        `🎓【新兵训练营通关】${progress.stageTitle} 圆满完成！${rewardNote}`,
      ].slice(-40),
    };
  }

  if (progress.isFailed) {
    const finalized = finalizeBattle(state, 'puzzle_failed');
    return {
      ...finalized,
      gameOverSummary: `⚠️【${progress.stageTitle}】训练中断：我方特工阵亡，点击重玩即可再次挑战！`,
    };
  }

  return state;
}
