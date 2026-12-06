import React, { useEffect, useMemo, useState } from 'react';
import type { GameState, OperativeInstance } from '../types/game';
import {
  computeFreeMovePreview,
  evaluateShootingTarget,
  getEnemiesInControlRange,
} from '../engine/geometry';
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
  const [viewport, setViewport] = useState<{ w: number; h: number }>({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 800,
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

      // LESSON 1: Free Inch-Ruler Movement
      if (!done.includes(1)) {
        if (state.actionMode === 'move' && activeOp) {
          return {
            key: 'ff_move_canvas',
            stepBadge: '步骤 3 / 5 · 无网格自由走位',
            icon: '📏',
            title: '在绿色移动圈内点击落脚点',
            body: '在绿圈内移动鼠标，虚线标尺会实时测算英寸距离、🛡️掩体与▲制高点。点击前方掩体后任意合法位置完成移动！',
            canvasInchBox: {
              x1: Math.max(0.6, activeOp.x - 6.8),
              y1: Math.max(0.8, activeOp.y - 7.4),
              x2: Math.min(21.4, activeOp.x + 6.8),
              y2: Math.min(29.4, activeOp.y + 1.4),
            },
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
          pad: 6,
        };
      }

      // LESSON 2: Toggle Tactical Order (Conceal vs Engage) or Wargear Interact
      if (!done.includes(2)) {
        return {
          key: 'ff_order_btn',
          stepBadge: '步骤 4 / 5 · 命令切换与装备交互',
          icon: '🔄',
          title: '切换【隐蔽 / 交战】（或点⚙️交互用烟雾雷/诡雷）',
          body: '【▼隐蔽】贴掩体无法被射击，【▲交战】可开枪冲锋；此外点下方【⚙️交互】或顶部【🎒装备】还能查看并投掷烟雾手雷、布设陷阱大师电磁雷！',
          domId: 'toggle-order-btn',
          pad: 6,
        };
      }

      // LESSON 3: Combat (Shoot / Charge / Fight) OR End Turn to rotate to an operative in range
      if (!done.includes(3)) {
        if (state.actionMode === 'shoot' && activeOp) {
          const validEnemies = hasAnyValidShootTarget(activeOp, state);
          if (validEnemies.length > 0) {
            const xs = validEnemies.map((e) => e.x);
            const ys = validEnemies.map((e) => e.y);
            return {
              key: 'ff_shoot_target',
              stepBadge: '步骤 5 / 5 · 锁定敌军开火',
              icon: '🎯',
              title: '点击脚下带【绿圈】的敌军！',
              body: '绿圈代表视线畅通且在射程内！直接点击绿圈敌军，即可进入四步手动投骰射击结算！',
              canvasInchBox: {
                x1: Math.max(0.5, Math.min(...xs) - 2.2),
                y1: Math.max(0.5, Math.min(...ys) - 2.2),
                x2: Math.min(21.5, Math.max(...xs) + 2.2),
                y2: Math.min(29.5, Math.max(...ys) + 2.2),
              },
              pad: 6,
            };
          }
        }

        if (state.actionMode === 'charge' && activeOp) {
          const chargeTargets = hasAnyValidChargeTarget(activeOp, state);
          if (chargeTargets.length > 0) {
            const xs = chargeTargets.map((e) => e.x);
            const ys = chargeTargets.map((e) => e.y);
            return {
              key: 'ff_charge_target',
              stepBadge: '步骤 5 / 5 · 冲锋贴身',
              icon: '⚔️',
              title: '点击射程内的敌军发起冲锋！',
              body: '直接点击高亮区域内的敌军，你的特工会自动突进贴近其底盘 1" 控制区！',
              canvasInchBox: {
                x1: Math.max(0.5, Math.min(...xs) - 2.2),
                y1: Math.max(0.5, Math.min(...ys) - 2.2),
                x2: Math.min(21.5, Math.max(...xs) + 2.2),
                y2: Math.min(29.5, Math.max(...ys) + 2.2),
              },
              pad: 6,
            };
          }
        }

        if (activeOp && activeOp.ap >= 1) {
          const engaged = getEnemiesInControlRange(activeOp, state.operatives);
          if (engaged.length > 0) {
            return {
              key: 'ff_fight_btn',
              stepBadge: '步骤 5 / 5 · 近战拼刀',
              icon: '🗡️',
              title: '已贴身锁敌！点击【近战】拼刀',
              body: '你已突入敌军 1" 控制圈内，点击【近战】发起双方投骰劈砍/格挡对决！',
              domId: 'cmd-fight-btn',
              pad: 6,
            };
          }

          const shootTargets = hasAnyValidShootTarget(activeOp, state);
          if (shootTargets.length > 0) {
            return {
              key: 'ff_shoot_btn',
              stepBadge: '步骤 5 / 5 · 远程开火',
              icon: '🔫',
              title: '发现可射击敌军！点击【射击】',
              body: '当前特工拥有清晰枪线！点击【射击】再点选绿圈敌军，体验四步手动投骰结算！',
              domId: 'cmd-shoot-btn',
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
            return {
              key: 'ff_charge_btn',
              stepBadge: '步骤 5 / 5 · 近战冲锋',
              icon: '⚔️',
              title: '敌军进入冲锋圈！点击【冲锋】',
              body: '点击【冲锋】可直接突进贴住敌军（移动力+2"），随后紧接【近战】砍杀！',
              domId: 'cmd-charge-btn',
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
  ]);

  // Continuously measure target DOM rect or Canvas sub-rect so spotlight & popover stay pixel-accurate on resize/scroll/modal transitions!
  useEffect(() => {
    if (!cue) {
      setSpotRect(null);
      return;
    }

    let rafId = 0;
    const measure = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      setViewport((prev) => (prev.w === vw && prev.h === vh ? prev : { w: vw, h: vh }));

      const pad = cue.pad ?? 6;
      if (cue.canvasInchBox) {
        const canvas = document.getElementById('killzone-canvas');
        if (canvas) {
          const cr = canvas.getBoundingClientRect();
          if (cr.width > 0 && cr.height > 0) {
            const bw = state.killzone.boardWidth;
            const bh = state.killzone.boardHeight;
            const left = cr.left + (cue.canvasInchBox.x1 / bw) * cr.width - pad;
            const top = cr.top + (cue.canvasInchBox.y1 / bh) * cr.height - pad;
            const right = cr.left + (cue.canvasInchBox.x2 / bw) * cr.width + pad;
            const bottom = cr.top + (cue.canvasInchBox.y2 / bh) * cr.height + pad;
            setSpotRect({
              left: Math.max(4, Math.round(left)),
              top: Math.max(4, Math.round(top)),
              width: Math.max(28, Math.round(right - left)),
              height: Math.max(28, Math.round(bottom - top)),
            });
          }
        }
      } else {
        const el = cue.domId
          ? document.getElementById(cue.domId)
          : cue.domSelector
          ? (document.querySelector(cue.domSelector) as HTMLElement | null)
          : null;
        if (el) {
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.height > 0) {
            setSpotRect({
              left: Math.max(2, Math.round(r.left - pad)),
              top: Math.max(2, Math.round(r.top - pad)),
              width: Math.round(r.width + pad * 2),
              height: Math.round(r.height + pad * 2),
            });
          }
        } else {
          setSpotRect(null);
        }
      }

      rafId = requestAnimationFrame(measure);
    };

    rafId = requestAnimationFrame(measure);
    return () => cancelAnimationFrame(rafId);
  }, [cue, state.killzone.boardWidth, state.killzone.boardHeight]);

  if (!cue) return null;

  // Compute smart non-overlapping floating popover coordinates anchored right next to `spotRect`!
  const cardWidth = Math.min(344, viewport.w - 24);
  let cardStyle: React.CSSProperties = {
    width: cardWidth,
    left: Math.round((viewport.w - cardWidth) / 2),
    bottom: 18,
  };
  let arrowSide: 'top' | 'bottom' | 'left' | 'right' | 'none' = 'none';
  let arrowOffsetPx = Math.round(cardWidth / 2);

  if (spotRect) {
    const holeRight = spotRect.left + spotRect.width;
    const holeBottom = spotRect.top + spotRect.height;
    const holeCenterX = spotRect.left + spotRect.width / 2;
    const holeCenterY = spotRect.top + spotRect.height / 2;

    const spaceAbove = spotRect.top;
    const spaceBelow = viewport.h - holeBottom;
    const spaceRight = viewport.w - holeRight;
    const spaceLeft = spotRect.left;

    const clampedLeft = Math.max(
      12,
      Math.min(viewport.w - cardWidth - 12, Math.round(holeCenterX - cardWidth / 2))
    );
    arrowOffsetPx = Math.max(
      22,
      Math.min(cardWidth - 22, Math.round(holeCenterX - clampedLeft))
    );

    // For large map regions on desktop, dock right next to the spotlight horizontally!
    if (spotRect.height > viewport.h * 0.36 && spaceRight >= cardWidth + 24) {
      const topPos = Math.max(
        16,
        Math.min(viewport.h - 210, Math.round(holeCenterY - 95))
      );
      cardStyle = {
        width: cardWidth,
        left: holeRight + 16,
        top: topPos,
      };
      arrowSide = 'left';
    } else if (spotRect.height > viewport.h * 0.36 && spaceLeft >= cardWidth + 24) {
      const topPos = Math.max(
        16,
        Math.min(viewport.h - 210, Math.round(holeCenterY - 95))
      );
      cardStyle = {
        width: cardWidth,
        left: spotRect.left - cardWidth - 16,
        top: topPos,
      };
      arrowSide = 'right';
    } else if (spaceBelow >= 195 && (spaceBelow >= spaceAbove || spaceAbove < 185)) {
      cardStyle = {
        width: cardWidth,
        left: clampedLeft,
        top: holeBottom + 14,
      };
      arrowSide = 'top';
    } else if (spaceAbove >= 175) {
      cardStyle = {
        width: cardWidth,
        left: clampedLeft,
        bottom: Math.max(10, viewport.h - spotRect.top + 14),
      };
      arrowSide = 'bottom';
    } else {
      // Fallback: place at top-right or top-center away from bottom button
      cardStyle = {
        width: cardWidth,
        left: clampedLeft,
        top: 12,
      };
      arrowSide = 'none';
    }
  }

  const isInsideModal = Boolean(
    state.shootingModal ||
      state.meleeModal ||
      (state.phase === 'strategy' && !state.strategyInfo.decided)
  );

  return (
    <div
      className="kt-guided-overlay-root"
      aria-live="polite"
      data-cue-key={cue.key}
    >
      {/* Dimming Mask with Crisp Cutout Hole (pointer-events: none so target clicks go right through!) */}
      {spotRect && !isInsideModal && (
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
                x={spotRect.left}
                y={spotRect.top}
                width={spotRect.width}
                height={spotRect.height}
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
      {spotRect && (
        <div
          className="kt-spotlight-reticle"
          style={{
            left: spotRect.left,
            top: spotRect.top,
            width: spotRect.width,
            height: spotRect.height,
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
          <div className="kt-coach-avatar-badge" aria-hidden="true">
            {cue.icon}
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
