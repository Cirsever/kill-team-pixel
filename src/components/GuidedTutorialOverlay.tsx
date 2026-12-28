import React, { useEffect, useMemo, useState } from 'react';
import type { GameState, OperativeInstance } from '../types/game';
import {
  computeFreeMovePreview,
  distPoints,
  evaluateShootingTarget,
  getEnemiesInControlRange,
} from '../engine/geometry';
import { evaluateBootcampProgress } from '../data/bootcamp';
import { platformViewport } from '../platform';
import { sfx } from '../engine/sfx';

interface SpotlightRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface InchBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface TutorialCue {
  key: string;
  stepBadge: string;
  icon: string;
  title: string;
  body: string;
  domId?: string;
  domSelector?: string;
  canvasInchBox?: InchBox;
  fallbackCanvasInchBox?: InchBox;
  pad?: number;
  primaryActionLabel?: string;
  onPrimaryAction?: () => void;
}

interface GuidedTutorialOverlayProps {
  state: GameState;
  onDismissTutorial: () => void;
  onCompleteTutorial: () => void;
}

function hasAnyValidShootTarget(
  op: OperativeInstance,
  state: GameState
): OperativeInstance[] {
  const ranged =
    op.template.weapons.find((w) => w.id === state.selectedWeaponId) ||
    op.template.weapons.find((w) => w.type === 'ranged');
  if (!ranged) return [];
  const testShooter: OperativeInstance = ranged.rules.includes('silent')
    ? op
    : { ...op, order: 'engage' };

  return state.operatives.filter((en) => {
    if (en.hp <= 0 || en.side === op.side) return false;
    return evaluateShootingTarget(
      testShooter,
      en,
      ranged,
      state.killzone,
      state.operatives,
      state.zoneTokens
    ).valid;
  });
}

function hasAnyValidChargeTarget(
  op: OperativeInstance,
  state: GameState
): OperativeInstance[] {
  const testCharger: OperativeInstance = { ...op, order: 'engage' };
  return state.operatives.filter((en) => {
    if (en.hp <= 0 || en.side === op.side) return false;
    const ang = Math.atan2(op.y - en.y, op.x - en.x);
    const tx = en.x + Math.cos(ang) * 0.95;
    const ty = en.y + Math.sin(ang) * 0.95;
    return computeFreeMovePreview(
      testCharger,
      tx,
      ty,
      'charge',
      state.killzone,
      state.operatives,
      state.zoneTokens,
      0,
      state.player.equipment
    ).valid;
  });
}

export const GuidedTutorialOverlay: React.FC<GuidedTutorialOverlayProps> = ({
  state,
  onDismissTutorial,
  onCompleteTutorial,
}) => {
  const [ackDeploymentMove, setAckDeploymentMove] = useState(false);
  const [ackStormSkip, setAckStormSkip] = useState(false);
  const [spotRect, setSpotRect] = useState<SpotlightRect | null>(null);
  const [viewport, setViewport] = useState<{ w: number; h: number }>(() => {
    const size = platformViewport.getSize();
    return { w: size.width, h: size.height };
  });
  const [hudBounds, setHudBounds] = useState<{
    safeTop: number;
    capsuleBarH: number;
    topProtectedBottom: number;
    bottomProtectedTop: number;
    cardHeight: number;
    combatModalRect: SpotlightRect | null;
    diceTrayRect: SpotlightRect | null;
  }>(() => {
    const size = platformViewport.getSize();
    const safe = platformViewport.getSafeAreaMetrics();
    const capsuleBarH =
      safe.capsuleBottomPx > safe.safeTopPx
        ? Math.max(38, safe.capsuleBottomPx - safe.safeTopPx)
        : safe.capsulePadRightPx > 0
          ? 40
          : 0;
    return {
      safeTop: safe.safeTopPx,
      capsuleBarH,
      topProtectedBottom: Math.max(12, safe.safeTopPx + capsuleBarH + 8),
      bottomProtectedTop: size.height,
      cardHeight: 168,
      combatModalRect: null,
      diceTrayRect: null,
    };
  });

  // Track initial player coordinates so moving ANY unit in deployment automatically advances spotlight to Confirm button!
  const [initialDeploySig] = useState<string>(() =>
    state.operatives
      .filter((o) => o.side === 'player')
      .map((o) => `${o.x.toFixed(1)},${o.y.toFixed(1)}`)
      .join('|')
  );

  const currentDeploySig = state.operatives
    .filter((o) => o.side === 'player')
    .map((o) => `${o.x.toFixed(1)},${o.y.toFixed(1)}`)
    .join('|');

  const movedDuringDeployment =
    ackDeploymentMove ||
    currentDeploySig !== initialDeploySig ||
    (state.deploymentPresetIndex ?? 0) > 0;

  const activeOp =
    state.operatives.find((o) => o.uid === state.selectedOperativeId) ?? null;

  const cue = useMemo<TutorialCue | null>(() => {
    if (!state.tutorial?.active || state.screen !== 'battle') return null;

    // Pause spotlight if player opened a reference modal (Datacard, Codex, Mission Intel)
    if (state.inspectOperativeId) return null;

    // 1. INSIDE SHOOTING MODAL — follow all 4 dice-rolling stages!
    if (state.shootingModal) {
      const seq = state.shootingModal;
      if (seq.stage === 'confirm_target') {
        return {
          key: 'shoot_step_1',
          stepBadge: '交火投骰 ① / 4',
          icon: '🎯',
          title: '确认目标与预计骰池',
          body: '这里预估了你的攻击骰数、命中门槛与敌方掩体修正（此时点取消不会扣行动点）。确认后点击开火！',
          domId: 'confirm-lock-shoot-btn',
          pad: 6,
        };
      }
      if (seq.stage === 'roll_attack') {
        return {
          key: 'shoot_step_2',
          stepBadge: '交火投骰 ② / 4',
          icon: '🎲',
          title: '亲手投掷攻击骰',
          body: '点击掷出武器攻击骰！达到命中线即为成功，6 点（或致命5+）触发高额暴击伤害！',
          domId: 'roll-attack-dice-btn',
          pad: 6,
        };
      }
      if (seq.stage === 'roll_defense') {
        return {
          key: 'shoot_step_3',
          stepBadge: '交火投骰 ③ / 4',
          icon: '🛡️',
          title: '投掷护甲防御骰',
          body: '战锤采用攻防对抗投骰：防御方投 3 颗护甲骰（有掩体直接保底成功 1 颗）来抵消命中！',
          domId: 'roll-defense-dice-btn',
          pad: 6,
        };
      }
      return {
        key: 'shoot_step_4',
        stepBadge: '交火投骰 ④ / 4',
        icon: '⚡',
        title: '结算最终穿透伤害',
        body: '未被护甲抵消的命中将扣除目标生命值！点击完成本次伤害结算。',
        domId: 'confirm-shooting-btn',
        pad: 6,
      };
    }

    // 2. INSIDE MELEE MODAL — follow all 4 melee stages!
    if (state.meleeModal) {
      const duel = state.meleeModal;
      if (duel.stage === 'confirm_target') {
        return {
          key: 'melee_step_1',
          stepBadge: '近战拼刀 ① / 4',
          icon: '⚔️',
          title: '确认发起近战搏杀',
          body: '近战无视掩体护甲，双方各自投近战武器骰池交替出招！点击确认消耗 1AP 开战。',
          domId: 'confirm-lock-melee-btn',
          pad: 6,
        };
      }
      if (duel.stage === 'roll_attacker') {
        return {
          key: 'melee_step_2',
          stepBadge: '近战拼刀 ② / 4',
          icon: '🎲',
          title: '投掷主攻方近战骰',
          body: '点击掷出主攻特工的近战攻击骰池！',
          domId: 'roll-melee-attacker-btn',
          pad: 6,
        };
      }
      if (duel.stage === 'roll_defender') {
        return {
          key: 'melee_step_3',
          stepBadge: '近战拼刀 ③ / 4',
          icon: '🛡️',
          title: '投掷迎战方反击骰',
          body: '注意：近战中迎战方也会掷出武器骰反击！点击投出迎战骰池。',
          domId: 'roll-melee-defender-btn',
          pad: 6,
        };
      }
      if (!duel.finished) {
        return {
          key: 'melee_step_4_duel',
          stepBadge: '近战拼刀 ④ / 4',
          icon: '🗡️',
          title: '交替选择【劈砍】或【格挡】',
          body: '轮到你出招时，每颗命中骰可选【⚔️劈砍】直接扣对手血，或选【🛡️格挡】震飞对手 1 颗命中骰！',
          domSelector: '.dice-tray-box.active-duel-turn',
          pad: 6,
        };
      }
      return {
        key: 'melee_step_4_done',
        stepBadge: '近战结算完毕',
        icon: '🏆',
        title: '确认近战搏杀结果',
        body: '本轮拼刀已分胜负，点击应用双方伤害返回战场！',
        domId: 'finish-melee-btn',
        pad: 6,
      };
    }

    // 2.5. 3-STAGE BOOTCAMP GUIDED SPOTLIGHTS (Stage 1: Move/Dash Conceal, Stage 2: Engage/2F Vantage/Shoot, Stage 3: Charge/Melee/Objective)
    if (state.bootcampStageId) {
      const progress = evaluateBootcampProgress(state);
      if (!progress || progress.isVictory || progress.isFailed) return null;
      if (state.activeTurnSide !== 'player') return null;

      const stepNo = Math.min(progress.totalSteps, progress.completedCount + 1);
      const stepBadge = `训练营 · 步骤 ${stepNo} / ${progress.totalSteps}`;
      const targetPt = progress.targetInchCoords;
      const bw = state.killzone.boardWidth;
      const bh = state.killzone.boardHeight;
      const makeTargetBox = (radius = 2.3): InchBox | undefined =>
        targetPt
          ? {
              x1: Math.max(0.5, targetPt.x - radius),
              y1: Math.max(0.5, targetPt.y - radius),
              x2: Math.min(bw - 0.5, targetPt.x + radius),
              y2: Math.min(bh - 0.5, targetPt.y + radius),
            }
          : undefined;

      switch (progress.spotlightAction) {
        case 'move':
          if (targetPt) {
            return {
              key: `bootcamp_${progress.stageId}_move_canvas`,
              stepBadge,
              icon: '📏',
              title: '直接点击高亮掩体位完成隐蔽移动',
              body: progress.activeHint,
              canvasInchBox: makeTargetBox(2.4),
              pad: 4,
            };
          }
          return {
            key: `bootcamp_${progress.stageId}_move_btn`,
            stepBadge,
            icon: '🥾',
            title: '直接点击掩体后空位完成隐蔽移动',
            body: progress.activeHint,
            domId: 'cmd-move-btn',
            pad: 6,
          };

        case 'dash':
          if (targetPt) {
            return {
              key: `bootcamp_${progress.stageId}_dash_canvas`,
              stepBadge,
              icon: '💨',
              title: '直接点击目标点 A 掩体旁完成冲刺',
              body: progress.activeHint,
              canvasInchBox: makeTargetBox(2.3),
              pad: 4,
            };
          }
          return {
            key: `bootcamp_${progress.stageId}_dash_btn`,
            stepBadge,
            icon: '💨',
            title: '点击目标点 A 掩体旁冲刺占点并保持 ▼ 隐蔽',
            body: progress.activeHint,
            domId: 'cmd-dash-btn',
            pad: 6,
          };

        case 'engage':
          return {
            key: `bootcamp_${progress.stageId}_engage_btn`,
            stepBadge,
            icon: '▲',
            title: '将特工姿态切换为【▲ 交战】',
            body: progress.activeHint,
            domSelector: '#declare-engage-btn, #toggle-order-btn',
            pad: 6,
          };

        case 'climb_2f':
          if (targetPt) {
            return {
              key: `bootcamp_${progress.stageId}_climb_canvas`,
              stepBadge,
              icon: '▲',
              title: '直接点击南侧废墟【▲ 2F 制高露台】登顶',
              body: progress.activeHint.replace(/点击【🥾\s*移动】并?/g, ''),
              canvasInchBox: makeTargetBox(2.5),
              pad: 4,
            };
          }
          return {
            key: `bootcamp_${progress.stageId}_climb_btn`,
            stepBadge,
            icon: '▲',
            title: '攀爬登上南侧废墟【▲ 2F 制高露台】',
            body: progress.activeHint.replace(/点击【🥾\s*移动】并?/g, ''),
            domId: 'cmd-move-btn',
            pad: 6,
          };

        case 'shoot':
          if (targetPt) {
            return {
              key: `bootcamp_${progress.stageId}_shoot_target`,
              stepBadge,
              icon: '🎯',
              title: '直接点击轻掩体后的敌方枪手开火！',
              body: progress.activeHint,
              canvasInchBox: makeTargetBox(2.2),
              pad: 5,
            };
          }
          return {
            key: `bootcamp_${progress.stageId}_shoot_btn`,
            stepBadge,
            icon: '🔫',
            title: '锁定轻掩体后的敌方枪手俯射开火',
            body: progress.activeHint,
            domId: 'cmd-shoot-btn',
            pad: 6,
          };

        case 'charge':
          if (targetPt) {
            return {
              key: `bootcamp_${progress.stageId}_charge_target`,
              stepBadge,
              icon: '⚔️',
              title: '直接点击目标点 B 守军发起冲锋贴身！',
              body: progress.activeHint,
              canvasInchBox: makeTargetBox(2.2),
              pad: 5,
            };
          }
          return {
            key: `bootcamp_${progress.stageId}_charge_btn`,
            stepBadge,
            icon: '⚔️',
            title: '发起冲锋切入目标点 B 守军 1" 控制区',
            body: progress.activeHint,
            domId: 'cmd-charge-btn',
            pad: 6,
          };

        case 'fight':
          if (targetPt) {
            return {
              key: `bootcamp_${progress.stageId}_fight_target`,
              stepBadge,
              icon: '🗡️',
              title: '直接点击贴身守军进入近战拼刀！',
              body: progress.activeHint,
              canvasInchBox: makeTargetBox(2.2),
              pad: 5,
            };
          }
          return {
            key: `bootcamp_${progress.stageId}_fight_btn`,
            stepBadge,
            icon: '🗡️',
            title: '与贴身守军进入近战拼刀格挡',
            body: progress.activeHint,
            domId: 'cmd-fight-btn',
            pad: 6,
          };

        case 'objective': {
          const onObjB = Boolean(
            activeOp &&
              activeOp.hp > 0 &&
              targetPt &&
              distPoints(activeOp.x, activeOp.y, targetPt.x, targetPt.y) <= 2.35
          );
          if (!activeOp || activeOp.hp <= 0 || activeOp.ap < 1) {
            return {
              key: `bootcamp_${progress.stageId}_obj_end_turn`,
              stepBadge,
              icon: '✔',
              title: '点【结束行动】切友军占领目标点 B',
              body: '当前特工 AP 已耗尽，点击结束行动切换友军小子上点执行【📡 信号上传】夺胜！',
              domId: 'cmd-end-turn-btn',
              pad: 6,
            };
          }
          if (!onObjB) {
            if (targetPt) {
              return {
                key: `bootcamp_${progress.stageId}_obj_move_canvas`,
                stepBadge,
                icon: '📍',
                title: '直接点击中场目标点 B 圈内站位占点',
                body: '移动至目标点 B 控制圈内，随后打开【⚙️ 技能 / 道具】执行【📡 信号上传】即可夺胜！',
                canvasInchBox: makeTargetBox(2.2),
                pad: 4,
              };
            }
            return {
              key: `bootcamp_${progress.stageId}_obj_move_btn`,
              stepBadge,
              icon: '🥾',
              title: '移动进入中场目标点 B 控制圈',
              body: progress.activeHint,
              domId: 'cmd-move-btn',
              pad: 6,
            };
          }
          return {
            key: `bootcamp_${progress.stageId}_obj_interact`,
            stepBadge,
            icon: '📡',
            title: '点击【⚙️ 技能 / 道具】执行信号上传夺胜！',
            body: progress.activeHint,
            domId: 'cmd-interact-btn',
            pad: 6,
          };
        }

        default:
          return null;
      }
    }

    // 3. INSIDE INITIATIVE ROLL-OFF MODAL
    if (state.phase === 'strategy' && !state.strategyInfo.decided) {
      if (!state.strategyInfo.rolled) {
        return {
          key: 'init_roll',
          stepBadge: '步骤 2 / 5 · 先攻拼点',
          icon: '🎲',
          title: '投掷本轮先攻骰',
          body: '每个转折点开始时双方各投 1 颗 D6 拼点，点数高的一方决定谁先行动！点击掷骰。',
          domId: 'roll-initiative-btn',
          pad: 6,
        };
      }
      if (state.strategyInfo.winnerSide === 'player') {
        return {
          key: 'init_choose_first',
          stepBadge: '步骤 2 / 5 · 先手决策',
          icon: '⚡',
          title: '你赢得了先攻决定权！',
          body: '新手推荐点击【蓝方先手激活】抢先占领掩体与任务点！（熟悉后也可让对手先动暴露枪线）',
          domId: 'choose-go-first-btn',
          pad: 6,
        };
      }
      return {
        key: 'init_accept_ai',
        stepBadge: '步骤 2 / 5 · 先攻结果',
        icon: '⚔️',
        title: '对手赢得本轮先手',
        body: '敌方本轮点数更高抢得先手激活，点击进入战略阶段部署团策与风暴！',
        domId: 'accept-enemy-initiative-btn',
        pad: 6,
      };
    }

    // 4. OPENING DEPLOYMENT PHASE (Board Drop Zone -> Confirm Button)
    if (state.phase === 'deployment') {
      if (!movedDuringDeployment) {
        return {
          key: 'deploy_zone',
          stepBadge: '步骤 1 / 5 · 战前自由布阵',
          icon: '📍',
          title: '点击蓝色 4" 部署区自由摆位',
          body: '开局站位由你做主！直接点击高亮蓝框内任意空地，即可把当前选中的特工摆到掩体后或侧翼（右下还可改初始隐蔽/交战）。',
          canvasInchBox: { x1: 0.4, y1: 25.5, x2: 21.6, y2: 29.8 },
          pad: 4,
          primaryActionLabel: '保持当前阵型，下一步 ▸',
          onPrimaryAction: () => {
            sfx.playClick();
            setAckDeploymentMove(true);
          },
        };
      }
      return {
        key: 'deploy_confirm',
        stepBadge: '步骤 1 / 5 · 锁定阵型',
        icon: '✅',
        title: '确认部署 · 开启第 1 轮',
        body: '站位调整完毕！点击这里锁定小队开局部署，进入先攻骰争夺！',
        domId: 'confirm-deployment-btn',
        pad: 6,
      };
    }

    // 5. STRATEGY PHASE (Storm Gambit -> Start Firefight)
    if (state.phase === 'strategy' && state.strategyInfo.decided) {
      const playerStorm = state.zoneTokens.find(
        (z) => z.type === 'storm' && z.owner === 'player'
      );
      const stormStillDefault =
        playerStorm &&
        Math.abs(playerStorm.x - 11.0) < 0.2 &&
        Math.abs(playerStorm.y - 18.5) < 0.2;

      if (state.actionMode === 'strategy_place_storm') {
        return {
          key: 'strat_storm_map',
          stepBadge: '步骤 2 / 5 · 放置元素风暴',
          icon: '❄️',
          title: '点击中场 B 点附近降下风暴',
          body: '点击高亮中场区域放置 6" 元素风暴！风暴圈内的太空野狼自带远程遮蔽，且能在【隐蔽】状态下直接冲锋！',
          canvasInchBox: { x1: 4.8, y1: 11.2, x2: 17.2, y2: 20.2 },
          pad: 4,
        };
      }

      if (
        state.player.roster.id === 'sw_wolf_scouts' &&
        stormStillDefault &&
        !ackStormSkip
      ) {
        return {
          key: 'strat_storm_btn',
          stepBadge: '步骤 2 / 5 · 阵营战略弈策',
          icon: '❄️',
          title: '免费部署 6" 元素风暴',
          body: '狼群侦察兵每轮战略阶段可免费移动元素风暴！点此在地图上选点部署，或跳过直接开战。',
          domId: 'strat-place-storm-btn',
          pad: 6,
          primaryActionLabel: '跳过，去点开始交火 ▸',
          onPrimaryAction: () => {
            sfx.playClick();
            setAckStormSkip(true);
          },
        };
      }

      return {
        key: 'strat_commit',
        stepBadge: '步骤 2 / 5 · 开启交火',
        icon: '⚔️',
        title: '点击开始本轮交火阶段',
        body: '战略阶段准备就绪！点击这里进入敌我双方轮流激活一名特工的【交火阶段】。',
        domId: 'commit-strategy-btn',
        pad: 6,
      };
    }

    // 6. FIREFIGHT PHASE — Hide dim mask while Enemy AI is moving so player sees AI action clearly!
    if (state.phase === 'firefight') {
      if (state.activeTurnSide !== 'player') {
        return null;
      }

      // Context-following spotlight whenever aiming Wargear / Grenades / Traps!
      if (
        activeOp &&
        (state.actionMode === 'throw_smoke' ||
          state.actionMode === 'throw_eq_frag' ||
          state.actionMode === 'place_eq_barricade' ||
          state.actionMode === 'unique_action')
      ) {
        const rangeR =
          state.actionMode === 'place_eq_barricade'
            ? 2.2
            : state.actionMode === 'throw_smoke' ||
              state.actionMode === 'throw_eq_frag'
            ? 6.0
            : activeOp.template.uniqueActions.find(
                (u) => u.id === state.selectedUniqueActionId
              )?.range ?? 6.0;
        const capR = Math.min(7.0, rangeR);
        return {
          key: `ff_wargear_aim_${state.actionMode}`,
          stepBadge: '装备与专长释放 · 选定落点',
          icon: state.actionMode === 'throw_smoke' ? '💨' : '⚡',
          title:
            state.actionMode === 'throw_smoke'
              ? '点击 6" 青圈内投掷战术烟雾雷'
              : state.actionMode === 'place_eq_barricade'
              ? '点击身前 2" 内架设永久轻掩体盾'
              : '点击青色射程圈内释放专属装备/诡雷',
          body:
            state.actionMode === 'throw_smoke'
              ? '浓烟半径 2.5"（持续本轮）：任何穿过浓烟的射击都会承受【遮蔽】（无法暴击且少 1 颗命中）！'
              : '移动鼠标可实时查看作用半径与效果说明，点击青圈内任意位置立即生效！',
          canvasInchBox: {
            x1: Math.max(0.6, activeOp.x - capR),
            y1: Math.max(0.8, activeOp.y - capR),
            x2: Math.min(21.4, activeOp.x + capR),
            y2: Math.min(29.4, activeOp.y + Math.min(3.5, capR)),
          },
          pad: 4,
        };
      }

      const done = state.tutorial.completedSteps;
      const isCompactMobileSpatial = viewport.w > 0 && viewport.w < 640;
      const makeEnemiesBox = (enemies: OperativeInstance[]): InchBox => {
        const xs = enemies.map((e) => e.x);
        const ys = enemies.map((e) => e.y);
        return {
          x1: Math.max(0.5, Math.min(...xs) - 2.2),
          y1: Math.max(0.5, Math.min(...ys) - 2.2),
          x2: Math.min(21.5, Math.max(...xs) + 2.2),
          y2: Math.min(29.5, Math.max(...ys) + 2.2),
        };
      };

      // LESSON 1: Free Inch-Ruler Movement
      if (!done.includes(1)) {
        const moveCanvasBox = activeOp
          ? {
              x1: Math.max(0.6, activeOp.x - 6.8),
              y1: Math.max(0.8, activeOp.y - 7.4),
              x2: Math.min(21.4, activeOp.x + 6.8),
              y2: Math.min(29.4, activeOp.y + 1.4),
            }
          : undefined;
        if ((state.actionMode === 'move' || isCompactMobileSpatial) && moveCanvasBox) {
          return {
            key: 'ff_move_canvas',
            stepBadge: '步骤 3 / 5 · 无网格自由走位',
            icon: '📏',
            title: isCompactMobileSpatial
              ? '直接点击战场绿色移动圈内落脚点'
              : '在绿色移动圈内点击落脚点',
            body: isCompactMobileSpatial
              ? '无需切换模式：直接点击前方掩体旁的发光锚点或绿圈内任意合法空位，即可一步完成自由移动！'
              : '在绿圈内移动鼠标，虚线标尺会实时测算英寸距离、🛡️掩体与▲制高点。点击前方掩体后任意合法位置完成移动！',
            canvasInchBox: moveCanvasBox,
            pad: 4,
          };
        }
        return {
          key: 'ff_move_btn',
          stepBadge: '步骤 3 / 5 · 机动推进',
          icon: '🥾',
          title: '点击黄色【移动】按钮',
          body: '轮到你的特工行动（共 3 点 AP）！先点击下方【移动】展开桌面英寸卷尺向前推进。',
          domId: 'cmd-move-btn',
          fallbackCanvasInchBox: moveCanvasBox,
          pad: 6,
        };
      }

      // LESSON 2: Toggle Tactical Order (Conceal vs Engage) or Wargear Interact
      if (!done.includes(2)) {
        return {
          key: 'ff_order_btn',
          stepBadge: '步骤 4 / 5 · 命令切换与装备交互',
          icon: '🔄',
          title: '切换【隐蔽 / 交战】（或点⚙️技能用烟雾雷/诡雷）',
          body: '【▼隐蔽】贴掩体无法被射击，【▲交战】可开枪冲锋；此外点下方【⚙️技能】还能查看并投掷烟雾手雷、布设陷阱大师电磁雷！',
          domId: 'toggle-order-btn',
          pad: 6,
        };
      }

      // LESSON 3: Combat (Shoot / Charge / Fight) OR End Turn to rotate to an operative in range
      if (!done.includes(3)) {
        if (state.actionMode === 'shoot' && activeOp) {
          const validEnemies = hasAnyValidShootTarget(activeOp, state);
          if (validEnemies.length > 0) {
            return {
              key: 'ff_shoot_target',
              stepBadge: '步骤 5 / 5 · 锁定敌军开火',
              icon: '🎯',
              title: '点击脚下带【绿圈】的敌军！',
              body: '绿圈代表视线畅通且在射程内！直接点击绿圈敌军，即可进入四步手动投骰射击结算！',
              canvasInchBox: makeEnemiesBox(validEnemies),
              pad: 6,
            };
          }
        }

        if (state.actionMode === 'charge' && activeOp) {
          const chargeTargets = hasAnyValidChargeTarget(activeOp, state);
          if (chargeTargets.length > 0) {
            return {
              key: 'ff_charge_target',
              stepBadge: '步骤 5 / 5 · 冲锋贴身',
              icon: '⚔️',
              title: '点击射程内的敌军发起冲锋！',
              body: '直接点击高亮区域内的敌军，你的特工会自动突进贴近其底盘 1" 控制区！',
              canvasInchBox: makeEnemiesBox(chargeTargets),
              pad: 6,
            };
          }
        }

        if (activeOp && activeOp.ap >= 1) {
          const engaged = getEnemiesInControlRange(activeOp, state.operatives);
          if (engaged.length > 0) {
            const engagedBox = makeEnemiesBox(engaged);
            if (isCompactMobileSpatial) {
              return {
                key: 'ff_fight_target_spatial',
                stepBadge: '步骤 5 / 5 · 近战拼刀',
                icon: '🗡️',
                title: '已贴身锁敌！直接点击贴身敌军拼刀',
                body: '你已突入敌军 1" 控制圈内，直接点击贴身敌军发起双方投骰劈砍/格挡对决！',
                canvasInchBox: engagedBox,
                pad: 6,
              };
            }
            return {
              key: 'ff_fight_btn',
              stepBadge: '步骤 5 / 5 · 近战拼刀',
              icon: '🗡️',
              title: '已贴身锁敌！点击【近战】拼刀',
              body: '你已突入敌军 1" 控制圈内，点击【近战】发起双方投骰劈砍/格挡对决！',
              domId: 'cmd-fight-btn',
              fallbackCanvasInchBox: engagedBox,
              pad: 6,
            };
          }

          const shootTargets = hasAnyValidShootTarget(activeOp, state);
          if (shootTargets.length > 0) {
            const shootBox = makeEnemiesBox(shootTargets);
            if (isCompactMobileSpatial) {
              return {
                key: 'ff_shoot_target_spatial',
                stepBadge: '步骤 5 / 5 · 远程开火',
                icon: '🔫',
                title: '发现可射击敌军！直接点击绿圈敌军开火',
                body: '当前特工拥有清晰枪线！直接点击战场上带射界标识的敌军，即可进入四步手动投骰结算！',
                canvasInchBox: shootBox,
                pad: 6,
              };
            }
            return {
              key: 'ff_shoot_btn',
              stepBadge: '步骤 5 / 5 · 远程开火',
              icon: '🔫',
              title: '发现可射击敌军！点击【射击】',
              body: '当前特工拥有清晰枪线！点击【射击】再点选绿圈敌军，体验四步手动投骰结算！',
              domId: 'cmd-shoot-btn',
              fallbackCanvasInchBox: shootBox,
              pad: 6,
            };
          }

          const chargeTargets = hasAnyValidChargeTarget(activeOp, state);
          if (
            chargeTargets.length > 0 &&
            !activeOp.hasMovedThisActivation &&
            !activeOp.hasDashedThisActivation &&
            !activeOp.hasChargedThisTurn
          ) {
            const chargeBox = makeEnemiesBox(chargeTargets);
            if (isCompactMobileSpatial) {
              return {
                key: 'ff_charge_target_spatial',
                stepBadge: '步骤 5 / 5 · 近战冲锋',
                icon: '⚔️',
                title: '敌军进入冲锋圈！直接点击敌军冲锋贴身',
                body: '直接点击冲锋圈内的敌军即可突进贴住底盘（移动力+2"），随后紧接贴身拼刀！',
                canvasInchBox: chargeBox,
                pad: 6,
              };
            }
            return {
              key: 'ff_charge_btn',
              stepBadge: '步骤 5 / 5 · 近战冲锋',
              icon: '⚔️',
              title: '敌军进入冲锋圈！点击【冲锋】',
              body: '点击【冲锋】可直接突进贴住敌军（移动力+2"），随后紧接【近战】砍杀！',
              domId: 'cmd-charge-btn',
              fallbackCanvasInchBox: chargeBox,
              pad: 6,
            };
          }
        }

        return {
          key: 'ff_end_turn_btn',
          stepBadge: '步骤 5 / 5 · 交替激活轮换',
          icon: '✔',
          title: '点击【结束行动】轮换下一特工',
          body: '当前特工暂无暴露在射界内的敌军（或 AP 已耗尽）。点此轮换对手行动；一旦切到有枪线的队友（如狙击手），引导会自动带你开火投骰！',
          domId: 'cmd-end-turn-btn',
          pad: 6,
          primaryActionLabel: '✓ 已熟悉操作，结束教学',
          onPrimaryAction: () => {
            sfx.playStormOrBuff();
            onCompleteTutorial();
          },
        };
      }
    }

    return null;
  }, [
    state,
    activeOp,
    movedDuringDeployment,
    ackStormSkip,
    onCompleteTutorial,
    viewport.w,
  ]);

  // Continuously measure target DOM rect or Canvas sub-rect so spotlight & popover stay pixel-accurate on resize/scroll/modal transitions!
  useEffect(() => {
    if (!cue) return;

    let rafId = 0;
    const measure = () => {
      const { width: vw, height: vh } = platformViewport.getSize();
      setViewport((prev) => (prev.w === vw && prev.h === vh ? prev : { w: vw, h: vh }));

      const safe = platformViewport.getSafeAreaMetrics();
      const safeTop = safe.safeTopPx;
      const capsuleBarH =
        safe.capsuleBottomPx > safe.safeTopPx
          ? Math.max(38, safe.capsuleBottomPx - safe.safeTopPx)
          : safe.capsulePadRightPx > 0
            ? 40
            : 0;
      const orderBarEl =
        document.getElementById('activation-order-declare-bar') ??
        (document.querySelector('.order-declare-bar') as HTMLElement | null);
      const bottomDeckEl = document.querySelector(
        '.battle-bottom-deck'
      ) as HTMLElement | null;
      const selectedUnitEl = document.querySelector(
        '.selected-unit-bar'
      ) as HTMLElement | null;
      const underfootBarEl = document.querySelector(
        '.underfoot-inspector-bar'
      ) as HTMLElement | null;
      const deploymentBarEl = document.querySelector(
        '.deployment-phase-bar'
      ) as HTMLElement | null;
      const popoverEl = document.getElementById('kt-guided-popover');
      const isCombatModalOpen = Boolean(state.shootingModal || state.meleeModal);
      const combatModalEl = isCombatModalOpen
        ? ((document.querySelector('.kt-parchment-modal.combat-modal') ??
            document.querySelector('.kt-parchment-modal') ??
            document.querySelector('.combat-modal.onboard-duel-dock')) as HTMLElement | null)
        : null;
      const diceTrayEl = isCombatModalOpen
        ? (document.querySelector('.dice-tray-row') as HTMLElement | null)
        : null;

      let topProtectedBottom = Math.max(12, safeTop + capsuleBarH + 8);
      if (deploymentBarEl) {
        const dr = deploymentBarEl.getBoundingClientRect();
        if (dr.height > 0 && dr.bottom > 0 && dr.bottom <= vh * 0.58) {
          topProtectedBottom = Math.max(topProtectedBottom, Math.round(dr.bottom) + 8);
        }
      }

      let bottomProtectedTop = vh;
      for (const hudEl of [
        orderBarEl,
        bottomDeckEl,
        selectedUnitEl,
        underfootBarEl,
        deploymentBarEl,
      ]) {
        if (!hudEl) continue;
        const hr = hudEl.getBoundingClientRect();
        if (hr.height > 0 && hr.top > vh * 0.42 && hr.top < bottomProtectedTop) {
          bottomProtectedTop = Math.round(hr.top);
        }
      }
      const measuredCardH = popoverEl
        ? Math.ceil(popoverEl.getBoundingClientRect().height)
        : 0;
      const nextCardHeight = measuredCardH >= 60 ? measuredCardH : 168;

      const toRect = (el: HTMLElement | null): SpotlightRect | null => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return null;
        return {
          left: Math.round(r.left),
          top: Math.round(r.top),
          width: Math.round(r.width),
          height: Math.round(r.height),
        };
      };
      const sameRect = (a: SpotlightRect | null, b: SpotlightRect | null): boolean =>
        (!a && !b) ||
        Boolean(
          a &&
            b &&
            a.left === b.left &&
            a.top === b.top &&
            a.width === b.width &&
            a.height === b.height
        );

      const nextCombatModalRect = toRect(combatModalEl);
      const nextDiceTrayRect = toRect(diceTrayEl);

      setHudBounds((prev) =>
        prev.safeTop === safeTop &&
        prev.capsuleBarH === capsuleBarH &&
        prev.topProtectedBottom === topProtectedBottom &&
        prev.bottomProtectedTop === bottomProtectedTop &&
        prev.cardHeight === nextCardHeight &&
        sameRect(prev.combatModalRect, nextCombatModalRect) &&
        sameRect(prev.diceTrayRect, nextDiceTrayRect)
          ? prev
          : {
              safeTop,
              capsuleBarH,
              topProtectedBottom,
              bottomProtectedTop,
              cardHeight: nextCardHeight,
              combatModalRect: nextCombatModalRect,
              diceTrayRect: nextDiceTrayRect,
            }
      );

      const updateSpot = (next: SpotlightRect | null) => {
        setSpotRect((prev) => {
          if (!prev && !next) return prev;
          if (
            prev &&
            next &&
            prev.left === next.left &&
            prev.top === next.top &&
            prev.width === next.width &&
            prev.height === next.height
          ) {
            return prev;
          }
          return next;
        });
      };

      const pad = cue.pad ?? 6;
      const resolveCanvasInchBox = (box: InchBox): SpotlightRect | null => {
        const canvas = document.getElementById('killzone-canvas');
        if (!canvas) return null;
        const cr = canvas.getBoundingClientRect();
        if (cr.width <= 0 || cr.height <= 0) return null;
        const bw = state.killzone.boardWidth;
        const bh = state.killzone.boardHeight;
        const left = cr.left + (box.x1 / bw) * cr.width - pad;
        const top = cr.top + (box.y1 / bh) * cr.height - pad;
        const right = cr.left + (box.x2 / bw) * cr.width + pad;
        const bottom = cr.top + (box.y2 / bh) * cr.height + pad;
        return {
          left: Math.max(4, Math.round(left)),
          top: Math.max(4, Math.round(top)),
          width: Math.max(28, Math.round(right - left)),
          height: Math.max(28, Math.round(bottom - top)),
        };
      };

      if (cue.canvasInchBox) {
        const boxRect = resolveCanvasInchBox(cue.canvasInchBox);
        if (boxRect) updateSpot(boxRect);
      } else {
        const el = cue.domId
          ? document.getElementById(cue.domId)
          : cue.domSelector
          ? (document.querySelector(cue.domSelector) as HTMLElement | null)
          : null;
        const isVisibleEl = Boolean(el && el.offsetWidth > 0 && el.offsetHeight > 0);
        if (el && isVisibleEl) {
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.height > 0) {
            updateSpot({
              left: Math.max(2, Math.round(r.left - pad)),
              top: Math.max(2, Math.round(r.top - pad)),
              width: Math.round(r.width + pad * 2),
              height: Math.round(r.height + pad * 2),
            });
          }
        } else if (cue.fallbackCanvasInchBox) {
          updateSpot(resolveCanvasInchBox(cue.fallbackCanvasInchBox));
        } else if (
          cue.domId &&
          /^cmd-(?:move|dash|shoot|charge|fight)-btn$/.test(cue.domId)
        ) {
          const canvas = document.getElementById('killzone-canvas');
          updateSpot(toRect(canvas));
        } else {
          updateSpot(null);
        }
      }

      rafId = requestAnimationFrame(measure);
    };

    rafId = requestAnimationFrame(measure);
    return () => cancelAnimationFrame(rafId);
  }, [
    cue,
    state.killzone.boardWidth,
    state.killzone.boardHeight,
    state.shootingModal,
    state.meleeModal,
  ]);

  const activeSpotRect = cue ? spotRect : null;
  if (!cue) return null;

  const isInitiativeModal = Boolean(
    state.phase === 'strategy' && !state.strategyInfo.decided
  );
  const isCombatModal = Boolean(state.shootingModal || state.meleeModal);
  const isInsideModal = Boolean(isCombatModal || isInitiativeModal);

  // Compute smart non-overlapping floating popover coordinates anchored right next to `activeSpotRect`
  // while strictly staying ABOVE #activation-order-declare-bar, .selected-unit-bar, .underfoot-inspector-bar,
  // .battle-bottom-deck, clear of .deployment-phase-bar, and OUTSIDE .kt-parchment-modal during combat!
  const cardWidth = Math.min(344, viewport.w - 24);
  const safeTopMin = Math.max(12, hudBounds.safeTop + hudBounds.capsuleBarH + 8);
  const deploySafeTopMin = Math.max(safeTopMin, hudBounds.topProtectedBottom);
  const cardHeight = hudBounds.cardHeight;
  const bottomProtectedTop = Math.min(viewport.h - 12, hudBounds.bottomProtectedTop);
  const maxCardTopAboveBottomHud = Math.max(
    safeTopMin,
    bottomProtectedTop - cardHeight - 12
  );

  let cardStyle: React.CSSProperties = {
    width: cardWidth,
    left: Math.round((viewport.w - cardWidth) / 2),
    top: maxCardTopAboveBottomHud,
  };
  let arrowSide: 'top' | 'bottom' | 'left' | 'right' | 'none' = 'none';
  let arrowOffsetPx = Math.round(cardWidth / 2);

  if (isInitiativeModal) {
    // Dock near the top during InitiativeModal so it never covers the D6 dice or winner banner
    cardStyle = {
      width: cardWidth,
      left: Math.round((viewport.w - cardWidth) / 2),
      top: safeTopMin,
    };
    arrowSide = 'none';
  } else if (isCombatModal) {
    // Dock strictly outside .kt-parchment-modal (right/left/above/below) or clear of .dice-tray-row
    // so 🛡️ 防御护甲骰池 / 🛡️ 迎战方骰池 and combat controls are never occluded!
    const modalRect = hudBounds.combatModalRect;
    const diceTrayRect = hudBounds.diceTrayRect;
    const maxModalTop = Math.max(safeTopMin, viewport.h - cardHeight - 12);
    const anchorCenterY = activeSpotRect
      ? activeSpotRect.top + activeSpotRect.height / 2
      : modalRect
      ? modalRect.top + modalRect.height / 2
      : Math.round(viewport.h / 2);

    if (modalRect) {
      const modalRight = modalRect.left + modalRect.width;
      const modalBottom = modalRect.top + modalRect.height;
      const spaceRightOfModal = viewport.w - modalRight;
      const spaceLeftOfModal = modalRect.left;
      const spaceAboveModal = modalRect.top - safeTopMin;
      const spaceBelowModal = viewport.h - modalBottom;

      if (spaceRightOfModal >= 236) {
        const sideW = Math.min(cardWidth, Math.max(220, spaceRightOfModal - 22));
        cardStyle = {
          width: sideW,
          left: modalRight + 12,
          top: Math.max(safeTopMin, Math.min(maxModalTop, Math.round(anchorCenterY - cardHeight / 2))),
        };
        arrowSide = 'left';
      } else if (spaceLeftOfModal >= 236) {
        const sideW = Math.min(cardWidth, Math.max(220, spaceLeftOfModal - 22));
        cardStyle = {
          width: sideW,
          left: Math.max(10, modalRect.left - sideW - 12),
          top: Math.max(safeTopMin, Math.min(maxModalTop, Math.round(anchorCenterY - cardHeight / 2))),
        };
        arrowSide = 'right';
      } else if (spaceAboveModal >= cardHeight + 10) {
        cardStyle = {
          width: cardWidth,
          left: Math.round((viewport.w - cardWidth) / 2),
          top: Math.max(safeTopMin, modalRect.top - cardHeight - 10),
        };
        arrowSide = 'bottom';
      } else if (spaceBelowModal >= cardHeight + 10) {
        cardStyle = {
          width: cardWidth,
          left: Math.round((viewport.w - cardWidth) / 2),
          top: Math.min(maxModalTop, modalBottom + 10),
        };
        arrowSide = 'top';
      } else if (diceTrayRect && diceTrayRect.top - safeTopMin >= cardHeight + 6) {
        cardStyle = {
          width: cardWidth,
          left: Math.round((viewport.w - cardWidth) / 2),
          top: safeTopMin,
        };
        arrowSide = 'none';
      } else if (
        diceTrayRect &&
        viewport.h - (diceTrayRect.top + diceTrayRect.height) >= cardHeight + 6
      ) {
        cardStyle = {
          width: cardWidth,
          left: Math.round((viewport.w - cardWidth) / 2),
          top: Math.min(maxModalTop, diceTrayRect.top + diceTrayRect.height + 6),
        };
        arrowSide = 'none';
      } else {
        cardStyle = {
          width: cardWidth,
          left: Math.round((viewport.w - cardWidth) / 2),
          top: safeTopMin,
        };
        arrowSide = 'none';
      }
    } else {
      cardStyle = {
        width: cardWidth,
        left: Math.round((viewport.w - cardWidth) / 2),
        top: safeTopMin,
      };
      arrowSide = 'none';
    }
  } else if (activeSpotRect) {
    const holeRight = activeSpotRect.left + activeSpotRect.width;
    const holeBottom = activeSpotRect.top + activeSpotRect.height;
    const holeCenterX = activeSpotRect.left + activeSpotRect.width / 2;
    const holeCenterY = activeSpotRect.top + activeSpotRect.height / 2;

    const spaceAbove = activeSpotRect.top - safeTopMin;
    const spaceBelowProtected = bottomProtectedTop - holeBottom;
    const spaceRight = viewport.w - holeRight;
    const spaceLeft = activeSpotRect.left;

    const clampedLeft = Math.max(
      12,
      Math.min(viewport.w - cardWidth - 12, Math.round(holeCenterX - cardWidth / 2))
    );
    arrowOffsetPx = Math.max(
      22,
      Math.min(cardWidth - 22, Math.round(holeCenterX - clampedLeft))
    );

    const isBottomDeckSpotlight =
      !isInsideModal && activeSpotRect.top >= bottomProtectedTop - 16;

    if (state.phase === 'deployment' && cue.key === 'deploy_zone') {
      // Sit strictly below .deployment-phase-bar (✅ 确认部署) and strictly above the blue 4" deployment zone
      const deployMaxTop = Math.max(
        deploySafeTopMin,
        Math.min(activeSpotRect.top - cardHeight - 14, maxCardTopAboveBottomHud)
      );
      const deployTop = Math.max(
        deploySafeTopMin,
        Math.min(Math.round(viewport.h * 0.24), deployMaxTop)
      );
      cardStyle = {
        width: cardWidth,
        left: clampedLeft,
        top: deployTop,
      };
      arrowSide = 'bottom';
    } else if (isBottomDeckSpotlight) {
      // Strictly sit in the lower-middle canvas area ABOVE #activation-order-declare-bar & .selected-unit-bar
      const dockedTop = Math.max(
        safeTopMin,
        Math.min(maxCardTopAboveBottomHud, activeSpotRect.top - cardHeight - 14)
      );
      cardStyle = {
        width: cardWidth,
        left: clampedLeft,
        top: dockedTop,
      };
      arrowSide = 'bottom';
    } else if (activeSpotRect.height > viewport.h * 0.36 && spaceRight >= cardWidth + 24) {
      const topPos = Math.max(
        safeTopMin,
        Math.min(maxCardTopAboveBottomHud, Math.round(holeCenterY - cardHeight / 2))
      );
      cardStyle = {
        width: cardWidth,
        left: holeRight + 16,
        top: topPos,
      };
      arrowSide = 'left';
    } else if (activeSpotRect.height > viewport.h * 0.36 && spaceLeft >= cardWidth + 24) {
      const topPos = Math.max(
        safeTopMin,
        Math.min(maxCardTopAboveBottomHud, Math.round(holeCenterY - cardHeight / 2))
      );
      cardStyle = {
        width: cardWidth,
        left: activeSpotRect.left - cardWidth - 16,
        top: topPos,
      };
      arrowSide = 'right';
    } else if (
      spaceBelowProtected >= cardHeight + 16 &&
      (spaceBelowProtected >= spaceAbove || spaceAbove < cardHeight + 16)
    ) {
      const belowTop = Math.min(maxCardTopAboveBottomHud, holeBottom + 14);
      cardStyle = {
        width: cardWidth,
        left: clampedLeft,
        top: Math.max(safeTopMin, belowTop),
      };
      arrowSide = 'top';
    } else if (spaceAbove >= cardHeight + 14) {
      const aboveTop = Math.max(
        safeTopMin,
        Math.min(maxCardTopAboveBottomHud, activeSpotRect.top - cardHeight - 14)
      );
      cardStyle = {
        width: cardWidth,
        left: clampedLeft,
        top: aboveTop,
      };
      arrowSide = 'bottom';
    } else {
      cardStyle = {
        width: cardWidth,
        left: clampedLeft,
        top: safeTopMin,
      };
      arrowSide = 'none';
    }
  }

  return (
    <div
      className="kt-guided-overlay-root"
      aria-live="polite"
      data-cue-key={cue.key}
    >
      {/* Dimming Mask with Crisp Cutout Hole (pointer-events: none so target clicks go right through!) */}
      {activeSpotRect && !isInsideModal && (
        <svg
          className="kt-spotlight-svg"
          width={viewport.w}
          height={viewport.h}
          viewBox={`0 0 ${viewport.w} ${viewport.h}`}
        >
          <defs>
            <mask id="kt-tutorial-cutout-mask">
              <rect x="0" y="0" width={viewport.w} height={viewport.h} fill="white" />
              <rect
                x={activeSpotRect.left}
                y={activeSpotRect.top}
                width={activeSpotRect.width}
                height={activeSpotRect.height}
                rx="10"
                ry="10"
                fill="black"
              />
            </mask>
          </defs>
          <rect
            x="0"
            y="0"
            width={viewport.w}
            height={viewport.h}
            fill="rgba(7, 10, 15, 0.58)"
            mask="url(#kt-tutorial-cutout-mask)"
          />
        </svg>
      )}

      {/* Animated Golden Spotlight Reticle Ring around Target */}
      {activeSpotRect && (
        <div
          className="kt-spotlight-reticle"
          style={{
            left: activeSpotRect.left,
            top: activeSpotRect.top,
            width: activeSpotRect.width,
            height: activeSpotRect.height,
          }}
        >
          <span className="reticle-corner tl" />
          <span className="reticle-corner tr" />
          <span className="reticle-corner bl" />
          <span className="reticle-corner br" />
        </div>
      )}

      {/* Context-Following Parchment Coach Dialogue Card */}
      <div
        id="kt-guided-popover"
        className={`kt-coach-popover arrow-${arrowSide}`}
        style={cardStyle}
      >
        {arrowSide === 'top' && (
          <span className="kt-popover-arrow top" style={{ left: arrowOffsetPx }} />
        )}
        {arrowSide === 'bottom' && (
          <span className="kt-popover-arrow bottom" style={{ left: arrowOffsetPx }} />
        )}
        {arrowSide === 'left' && <span className="kt-popover-arrow left" />}
        {arrowSide === 'right' && <span className="kt-popover-arrow right" />}

        <div className="kt-coach-popover-head">
          <span className="kt-coach-step-pill">
            🎓 {cue.stepBadge}
          </span>
          <button
            id="dismiss-guided-tutorial-btn"
            type="button"
            className="kt-coach-close-btn"
            onClick={() => {
              sfx.playClick();
              onDismissTutorial();
            }}
            title="关闭蒙版引导（随时可在顶部重开）"
          >
            跳过指引 ✕
          </button>
        </div>

        <div className="kt-coach-popover-body">
          <div
            className="kt-coach-avatar-badge"
            aria-hidden="true"
            data-icon={cue.icon}
          >
            {cue.icon === '🎲' ? (
              <svg
                width="24"
                height="24"
                viewBox="0 0 24 24"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <rect
                  x="2.5"
                  y="2.5"
                  width="19"
                  height="19"
                  rx="4"
                  fill="#fff7dc"
                  stroke="#f5c542"
                  strokeWidth="2"
                />
                <circle cx="7.5" cy="7.5" r="1.7" fill="#1b2028" />
                <circle cx="16.5" cy="7.5" r="1.7" fill="#1b2028" />
                <circle cx="12" cy="12" r="1.9" fill="#b83238" />
                <circle cx="7.5" cy="16.5" r="1.7" fill="#1b2028" />
                <circle cx="16.5" cy="16.5" r="1.7" fill="#1b2028" />
              </svg>
            ) : (
              cue.icon
            )}
          </div>
          <div className="kt-coach-text-col">
            <div className="kt-coach-title">{cue.title}</div>
            <p className="kt-coach-desc">{cue.body}</p>
          </div>
        </div>

        {cue.primaryActionLabel && cue.onPrimaryAction && (
          <div className="kt-coach-popover-foot">
            <button
              type="button"
              className="kt-coach-next-btn"
              onClick={cue.onPrimaryAction}
            >
              {cue.primaryActionLabel}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
