import React, { useState } from 'react';
import type {
  EquipmentId,
  GameState,
  ObjectiveMarker,
  OperativeInstance,
  OrderState,
  PloyCard,
  PrimaryOpChoice,
  TeamRuntimeState,
  TeamSide,
  TerrainFeature,
  UniqueActionDef,
  WeaponProfile,
} from '../types/game';
import {
  type KtGlossaryEntry,
  stripLeadingEmojiNoise,
} from '../data/ktGlossary';
import {
  getEquipmentRichMeta,
  getUniqueActionRichMeta,
} from '../data/equipment';
import { UNIVERSAL_PLOYS } from '../data/tactics';
import { getObjectiveControlInfo } from '../engine/geometry';
import { isNonGrotNob } from '../engine/combat';
import {
  KtOperativeCard,
  KtRuleFocusCard,
  KtTermText,
} from './KtDatacardSystem';

export type TacticalSplitRightTab = 'unit' | 'ploys' | 'intel';

function cleanTerminalText(text: string): string {
  return stripLeadingEmojiNoise(text)
    .replace(/[\p{Extended_Pictographic}\uFE0E\uFE0F]/gu, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function formatPrimaryBetLabel(choice: PrimaryOpChoice): string {
  if (choice === 'crit') return '主任务';
  if (choice === 'tac') return '战术卡';
  return '歼灭分';
}

function getOperativeStatusBadge(op: OperativeInstance): {
  label: string;
  tone: 'dead' | 'done' | 'counteract' | 'reserve' | 'ready';
} {
  if (op.hp <= 0) return { label: '阵亡', tone: 'dead' };
  if (op.inReserve) return { label: '预备', tone: 'reserve' };
  if (op.isCounteracting) return { label: '反制', tone: 'counteract' };
  if (op.activatedThisTurn) return { label: '已动', tone: 'done' };
  return { label: '待命', tone: 'ready' };
}

function getActiveAimBannerMeta(
  state: GameState,
  activeOp: OperativeInstance
): { title: string; tag: string; desc: string } | null {
  const mode = state.actionMode;
  if (mode === 'idle') return null;

  if (mode === 'throw_smoke') {
    const m = getEquipmentRichMeta('eq_smoke_grenade');
    return {
      title: cleanTerminalText(m.card.name),
      tag: '小队装备 · 1AP',
      desc: cleanTerminalText(m.aimPrompt || m.card.summary),
    };
  }
  if (mode === 'throw_eq_frag') {
    const m = getEquipmentRichMeta('eq_frag_pack');
    return {
      title: cleanTerminalText(m.card.name),
      tag: '小队装备 · 1AP',
      desc: cleanTerminalText(m.aimPrompt || m.card.summary),
    };
  }
  if (mode === 'place_eq_barricade') {
    const m = getEquipmentRichMeta('eq_barricade');
    return {
      title: cleanTerminalText(m.card.name),
      tag: '小队装备 · 1AP',
      desc: cleanTerminalText(m.aimPrompt || m.card.summary),
    };
  }
  if (mode === 'unique_action' && state.selectedUniqueActionId) {
    const ua = activeOp.template.uniqueActions.find(
      (u) => u.id === state.selectedUniqueActionId
    );
    if (ua) {
      const um = getUniqueActionRichMeta(ua);
      return {
        title: cleanTerminalText(ua.name),
        tag: `专属行动 · ${ua.apCost}AP`,
        desc: cleanTerminalText(um.aimPrompt),
      };
    }
  }
  if (mode === 'dash') {
    return {
      title: '冲刺微调',
      tag: state.isCounteractWindow ? '反制 2" · 1AP' : '3" 微调 · 1AP',
      desc: '点击地图绿圈内合法位置完成微调（不可进入敌军 1" 控制范围）。',
    };
  }
  if (mode === 'fall_back') {
    return {
      title: '战术撤退',
      tag: '脱离近战 · 2AP',
      desc: '点击地图环内脱离全部敌军 1" 控制范围的安全位置撤出肉搏。',
    };
  }
  if (mode === 'move') {
    return {
      title: '常规移动',
      tag: `${activeOp.template.move}" · 1AP`,
      desc: '点击或拖拽至地图蓝绿色移动圈内任意合法落点。',
    };
  }
  if (mode === 'charge') {
    return {
      title: '发起冲锋',
      tag: `${activeOp.template.move + 2}" · 1AP`,
      desc: '点击射程内敌军或贴靠落点切入 1" 近战控制范围。',
    };
  }
  if (mode === 'shoot') {
    return {
      title: '远程射击瞄准',
      tag: '1AP',
      desc: '点击地图高亮敌军锁定目标，结算台将在右侧栏展开。',
    };
  }
  if (mode === 'fight') {
    return {
      title: '近战拼刀选择',
      tag: '1AP',
      desc: '点击 1" 控制范围内的敌军展开近战对抗。',
    };
  }
  return null;
}

/* ==================== SHARED MISSION & SQUAD BLOCKS ==================== */

interface MissionAndSquadSharedProps {
  state: GameState;
  currentTeam: TeamRuntimeState;
  selectedOperativeId: string | null;
  inspectedOperativeId: string | null;
  onSelectOperativeRow: (uid: string) => void;
  onRevealTacOp: (side: TeamSide) => void;
  onOpenMissionIntel: () => void;
}

const MissionAndTacOpSection: React.FC<{
  state: GameState;
  currentTeam: TeamRuntimeState;
  onRevealTacOp: (side: TeamSide) => void;
  onOpenMissionIntel: () => void;
}> = ({ state, currentTeam, onRevealTacOp, onOpenMissionIntel }) => {
  const canSeeFriendlyTac =
    currentTeam.tacOpRevealed ||
    state.screen === 'gameover' ||
    state.mode !== 'pvp';
  const canRevealFriendlyTac =
    !currentTeam.tacOpRevealed &&
    state.screen === 'battle' &&
    (state.mode === 'pvp' || currentTeam.side === 'player');
  const critShortTitle = cleanTerminalText(state.critOp.name).split(' · ')[0];

  return (
    <section className="tsp-card" aria-label="任务与机密暗牌态势">
      <div className="tsp-section-head">
        <span className="tsp-section-title">任务与机密暗牌态势</span>
        <button
          type="button"
          className="tsp-link-btn"
          onClick={onOpenMissionIntel}
        >
          完整详情 ▸
        </button>
      </div>

      <div className="tsp-mission-box">
        <div className="tsp-mission-row">
          <strong className="tsp-mission-name">{critShortTitle}</strong>
          <span className="tsp-vp-chip">
            占点 {currentTeam.score.critVp}/6 VP
          </span>
        </div>
        <p className="tsp-mission-rule">
          {cleanTerminalText(state.critOp.shortRule)}
        </p>

        <div className="tsp-obj-pills" role="list" aria-label="目标点控制状态">
          {state.killzone.objectives.map((obj) => {
            const ctrl = getObjectiveControlInfo(
              obj,
              state.operatives,
              state.critOp.id
            );
            const ctrlCls =
              ctrl.controlledBy === 'player'
                ? 'is-blue'
                : ctrl.controlledBy === 'enemy'
                ? 'is-red'
                : 'is-neutral';
            return (
              <div
                key={obj.id}
                role="listitem"
                className={`tsp-obj-pill ${ctrlCls}`}
                title={`目标点 ${obj.id}：蓝方 APL ${ctrl.playerApl} / 红方 APL ${ctrl.enemyApl}`}
              >
                <span className="tsp-obj-letter">{obj.id}</span>
                <span className="tsp-obj-apl">
                  {ctrl.playerApl}:{ctrl.enemyApl}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="tsp-tacop-row">
        <div className="tsp-tacop-meta">
          <div className="tsp-tacop-line">
            <span className="tsp-tag-muted">机密暗牌</span>
            <strong className="tsp-tacop-title">
              {canSeeFriendlyTac
                ? cleanTerminalText(currentTeam.tacOp.name)
                : '封存中（点亮牌公开）'}
            </strong>
          </div>
          <div className="tsp-tacop-sub">
            <span>进度 {currentTeam.score.tacVp}/6 VP</span>
            <span className="tsp-primary-bet-tag">
              主攻押注：
              {canSeeFriendlyTac
                ? formatPrimaryBetLabel(currentTeam.primaryOp)
                : '机密'}
            </span>
          </div>
        </div>
        {canRevealFriendlyTac ? (
          <button
            type="button"
            className="tsp-reveal-btn"
            onClick={() => onRevealTacOp(currentTeam.side)}
          >
            亮牌
          </button>
        ) : (
          <span className="tsp-revealed-chip">
            {currentTeam.tacOpRevealed ? '已亮牌' : '暗牌'}
          </span>
        )}
      </div>
    </section>
  );
};

const DualSquadStatusSection: React.FC<{
  state: GameState;
  selectedOperativeId: string | null;
  inspectedOperativeId: string | null;
  onSelectOperativeRow: (uid: string) => void;
}> = ({
  state,
  selectedOperativeId,
  inspectedOperativeId,
  onSelectOperativeRow,
}) => {
  const playerOps = state.operatives.filter((o) => o.side === 'player');
  const enemyOps = state.operatives.filter((o) => o.side === 'enemy');
  const playerAlive = playerOps.filter((o) => o.hp > 0).length;
  const enemyAlive = enemyOps.filter((o) => o.hp > 0).length;

  const renderGroup = (
    title: string,
    sideCls: 'blue' | 'red',
    ops: OperativeInstance[],
    aliveCount: number
  ) => (
    <div className="tsp-squad-group">
      <div className={`tsp-squad-group-head ${sideCls}`}>
        <span className="tsp-squad-group-title">{title}</span>
        <span className="tsp-squad-count">
          {aliveCount}/{ops.length}
        </span>
      </div>
      <div className="tsp-op-rows">
        {ops.map((op) => {
          const dead = op.hp <= 0;
          const isSelected = op.uid === selectedOperativeId;
          const isInspected = op.uid === inspectedOperativeId;
          const status = getOperativeStatusBadge(op);
          return (
            <button
              key={op.uid}
              type="button"
              className={`tsp-op-row ${sideCls}${isSelected ? ' is-selected' : ''}${
                isInspected ? ' is-inspected' : ''
              }${dead ? ' is-dead' : ''}`}
              onClick={() => onSelectOperativeRow(op.uid)}
              title={`点击查看或切换【${cleanTerminalText(op.template.name)}】`}
            >
              <span
                className={`tsp-op-dot ${sideCls} ${status.tone}`}
                aria-hidden="true"
              />
              <span className="tsp-op-name">
                {cleanTerminalText(op.template.shortName)}
              </span>
              <span className="tsp-op-hp">
                {op.hp}/{op.maxHp}
              </span>
              <span className="tsp-op-ap">{op.ap}AP</span>
              <span
                className={`tsp-op-order ${
                  op.order === 'engage' ? 'is-engage' : 'is-conceal'
                }`}
              >
                {op.order === 'engage' ? '▲ 交战' : '隐蔽'}
              </span>
              <span className={`tsp-op-state ${status.tone}`}>
                {status.label}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <section className="tsp-card" aria-label="双方全员实时状态表">
      <div className="tsp-section-head">
        <span className="tsp-section-title">双方全员实时状态表</span>
        <span className="tsp-section-hint">点击切选/检视</span>
      </div>
      {renderGroup('我方小队', 'blue', playerOps, playerAlive)}
      {renderGroup('敌方小队', 'red', enemyOps, enemyAlive)}
    </section>
  );
};

/* ==================== LEFT PANE (DESKTOP >= 1080px) ==================== */

export type TacticalSplitLeftPaneProps = MissionAndSquadSharedProps;

export const TacticalSplitLeftPane: React.FC<TacticalSplitLeftPaneProps> = ({
  state,
  currentTeam,
  selectedOperativeId,
  inspectedOperativeId,
  onSelectOperativeRow,
  onRevealTacOp,
  onOpenMissionIntel,
}) => {
  const recentLogs = state.battleLog.slice(-8).reverse();

  return (
    <aside
      className="tactical-split-pane tactical-split-left"
      aria-label="左侧战场态势终端"
    >
      <div className="tsp-pane-scroll">
        <MissionAndTacOpSection
          state={state}
          currentTeam={currentTeam}
          onRevealTacOp={onRevealTacOp}
          onOpenMissionIntel={onOpenMissionIntel}
        />

        <DualSquadStatusSection
          state={state}
          selectedOperativeId={selectedOperativeId}
          inspectedOperativeId={inspectedOperativeId}
          onSelectOperativeRow={onSelectOperativeRow}
        />

        <section className="tsp-card tsp-log-card" aria-label="战术战报流">
          <div className="tsp-section-head">
            <span className="tsp-section-title">战术战报流</span>
            <span className="tsp-section-hint">近 {recentLogs.length} 条</span>
          </div>
          <div className="tsp-log-list">
            {recentLogs.length === 0 ? (
              <div className="tsp-log-empty">等待战场指令输入…</div>
            ) : (
              recentLogs.map((line, idx) => (
                <div
                  key={`${state.battleLog.length - idx}-${idx}`}
                  className={`tsp-log-line${idx === 0 ? ' is-latest' : ''}`}
                >
                  {cleanTerminalText(line)}
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </aside>
  );
};

/* ==================== RIGHT PANE (FOLDABLE >= 640px & DESKTOP >= 1080px) ==================== */

export interface TacticalSplitRightPaneProps {
  state: GameState;
  currentTeam: TeamRuntimeState;
  activeOp: OperativeInstance | null;
  inspectedOp: OperativeInstance | null;
  hoveredOpUid: string | null;
  pinnedInspectedOpUid: string | null;
  isDesktopWorkbench: boolean;
  canControlActiveSide: boolean;
  canActWithSelected: boolean;
  canChangeOrderNow: boolean;
  canConcealChargeNow: boolean;
  canFallBack: boolean;
  canUndo: boolean;
  undosRemaining: number;
  engagedEnemies: OperativeInstance[];
  usableRangedWeapons: WeaponProfile[];
  selectableRangedWeapons: WeaponProfile[];
  nearbyControllableObj: ObjectiveMarker | undefined;
  nearbyDoor: TerrainFeature | null;
  duelConsoleNode: React.ReactNode;
  activeTab: TacticalSplitRightTab;
  onChangeTab: (tab: TacticalSplitRightTab) => void;
  onClearPinnedInspect: () => void;
  onSelectOperativeRow: (uid: string) => void;
  onRevealTacOp: (side: TeamSide) => void;
  onOpenMissionIntel: () => void;
  onOpenWargearGuide: () => void;
  onDeclareOrder: (uid: string, order: OrderState) => void;
  onToggleOrder: () => void;
  onSelectWeaponId: (weaponId: string) => void;
  onCancelAimMode: () => void;
  onTriggerUniqueAction: (ua: UniqueActionDef) => void;
  onTriggerEquipment: (eqId: EquipmentId) => void;
  onTriggerObjectiveMission: (objId: 'A' | 'B' | 'C') => void;
  onTriggerDoorToggle: (doorId: string) => void;
  onTriggerGuard: () => void;
  onTriggerFallBack: () => void;
  onTriggerEreWeGo: () => void;
  onPassCounteract: () => void;
  onDeployAllOrder: (order: OrderState) => void;
  onCycleFormation: () => void;
  onConfirmDeployment: () => void;
  onActivatePloy: (ploy: PloyCard) => void;
  onSelectSubOption: (subOptionId: string) => void;
  onToggleStrategyStorm: () => void;
  onCommitStrategyToFirefight: () => void;
  onUndoMove: () => void;
  onEndActivation: () => void;
}

export const TacticalSplitRightPane: React.FC<TacticalSplitRightPaneProps> = ({
  state,
  currentTeam,
  activeOp,
  inspectedOp,
  hoveredOpUid,
  pinnedInspectedOpUid,
  isDesktopWorkbench,
  canControlActiveSide,
  canActWithSelected,
  canChangeOrderNow,
  canConcealChargeNow,
  canFallBack,
  canUndo,
  undosRemaining,
  engagedEnemies,
  usableRangedWeapons,
  selectableRangedWeapons,
  nearbyControllableObj,
  nearbyDoor,
  duelConsoleNode,
  activeTab,
  onChangeTab,
  onClearPinnedInspect,
  onSelectOperativeRow,
  onRevealTacOp,
  onOpenMissionIntel,
  onOpenWargearGuide,
  onDeclareOrder,
  onToggleOrder,
  onSelectWeaponId,
  onCancelAimMode,
  onTriggerUniqueAction,
  onTriggerEquipment,
  onTriggerObjectiveMission,
  onTriggerDoorToggle,
  onTriggerGuard,
  onTriggerFallBack,
  onTriggerEreWeGo,
  onPassCounteract,
  onDeployAllOrder,
  onCycleFormation,
  onConfirmDeployment,
  onActivatePloy,
  onSelectSubOption,
  onToggleStrategyStorm,
  onCommitStrategyToFirefight,
  onUndoMove,
  onEndActivation,
}) => {
  const [ployRuleStack, setPloyRuleStack] = useState<KtGlossaryEntry[]>([]);

  const activePloyRule =
    ployRuleStack.length > 0 ? ployRuleStack[ployRuleStack.length - 1] : null;

  const handleSelectPloyTerm = (entry: KtGlossaryEntry) => {
    setPloyRuleStack((prev) => {
      const top = prev.length > 0 ? prev[prev.length - 1] : null;
      if (top && top.id === entry.id) return [];
      return [...prev, entry];
    });
  };

  const effectiveTab: TacticalSplitRightTab =
    isDesktopWorkbench && activeTab === 'intel' ? 'unit' : activeTab;

  const hasDuelConsole = Boolean(duelConsoleNode);

  const inspectedSkinId = inspectedOp
    ? inspectedOp.side === 'player'
      ? state.cosmetics?.playerSkinId
      : state.cosmetics?.enemySkinId
    : undefined;

  const inspectedFactionLabel = inspectedOp
    ? inspectedOp.side === 'player'
      ? `蓝方 · ${cleanTerminalText(state.player.roster.name).split(' · ')[0]}`
      : `红方 · ${cleanTerminalText(state.enemy.roster.name).split(' · ')[0]}`
    : '';

  const isViewingHovered = Boolean(
    hoveredOpUid && inspectedOp && inspectedOp.uid === hoveredOpUid
  );
  const isViewingPinnedOther = Boolean(
    !isViewingHovered &&
      pinnedInspectedOpUid &&
      inspectedOp &&
      inspectedOp.uid === pinnedInspectedOpUid &&
      inspectedOp.uid !== activeOp?.uid
  );

  const isInspectingControllableActiveOp = Boolean(
    state.phase === 'firefight' &&
      canActWithSelected &&
      activeOp &&
      inspectedOp &&
      inspectedOp.uid === activeOp.uid
  );

  const activeAimMeta =
    isInspectingControllableActiveOp && activeOp
      ? getActiveAimBannerMeta(state, activeOp)
      : null;

  const canTriggerEreWeGo = Boolean(
    isInspectingControllableActiveOp &&
      activeOp &&
      isNonGrotNob(activeOp) &&
      activeOp.order === 'engage' &&
      activeOp.hasChargedThisTurn &&
      (activeOp.chargeRemainingInches ?? 0) >= 0.8 &&
      engagedEnemies.length === 0 &&
      !(
        activeOp.side === 'player' ? state.player : state.enemy
      ).activePloys.includes('ploy_nobz_ere_we_go') &&
      (activeOp.side === 'player' ? state.player : state.enemy).cp >= 1
  );

  const activeTeamEquipment =
    activeOp && !activeOp.template.isBeastOrDrone
      ? currentTeam.equipment.filter(
          (eqId) => getEquipmentRichMeta(eqId).isActive
        )
      : [];

  const canShowGuardBtn = Boolean(
    isInspectingControllableActiveOp &&
      activeOp &&
      !state.isCounteractWindow &&
      usableRangedWeapons.length > 0 &&
      engagedEnemies.length === 0
  );

  const guardDisabled = Boolean(
    !activeOp ||
      activeOp.ap < 1 ||
      activeOp.onGuard ||
      (activeOp.order === 'conceal' && !canChangeOrderNow)
  );

  const strategyPloys = currentTeam.roster.ploys.filter(
    (p) => p.type === 'strategy'
  );
  const firefightPloys = currentTeam.roster.ploys.filter(
    (p) => p.type === 'firefight'
  );

  const renderInlinePloyCard = (ploy: PloyCard) => {
    const alreadyActive = currentTeam.activePloys.includes(ploy.id);
    const isStrat = ploy.type === 'strategy';
    const canToggleRefund =
      isStrat && alreadyActive && state.phase === 'strategy';
    const wrongPhase =
      (isStrat && state.phase !== 'strategy') ||
      (!isStrat && state.phase !== 'firefight');
    const canCastNew =
      !alreadyActive && !wrongPhase && currentTeam.cp >= ploy.cpCost;
    const btnEnabled = canToggleRefund || canCastNew;

    let btnLabel = `发动 ${ploy.cpCost}CP`;
    if (canToggleRefund) {
      btnLabel = `撤回 +${ploy.cpCost}CP`;
    } else if (alreadyActive) {
      btnLabel = '生效中';
    } else if (wrongPhase) {
      btnLabel = isStrat ? '仅战略' : '仅交火';
    } else if (currentTeam.cp < ploy.cpCost) {
      btnLabel = 'CP不足';
    }

    return (
      <div
        key={ploy.id}
        className={`tsp-ploy-item${alreadyActive ? ' is-active' : ''}`}
      >
        <div className="tsp-ploy-top">
          <div className="tsp-ploy-title-wrap">
            <span
              className={`tsp-ploy-phase-tag ${isStrat ? 'strat' : 'fire'}`}
            >
              {isStrat ? '战略' : '交火'}
            </span>
            <strong className="tsp-ploy-name">
              {cleanTerminalText(ploy.name)}
            </strong>
            <span className="tsp-ploy-cost">{ploy.cpCost}CP</span>
          </div>
          <button
            type="button"
            className={`tsp-ploy-cast-btn${alreadyActive ? ' is-active' : ''}`}
            disabled={!btnEnabled}
            onClick={() => onActivatePloy(ploy)}
          >
            {btnLabel}
          </button>
        </div>
        <p className="tsp-ploy-desc">
          <KtTermText
            text={cleanTerminalText(ploy.description)}
            onSelectTerm={handleSelectPloyTerm}
            activeEntryId={activePloyRule?.id ?? null}
          />
        </p>
      </div>
    );
  };

  const canFlipOrderInFooter =
    state.phase === 'deployment'
      ? Boolean(
          activeOp &&
            activeOp.side === (state.deployingSide ?? 'player') &&
            canControlActiveSide
        )
      : canChangeOrderNow;

  const isFooterStanceDeclare = Boolean(
    state.phase === 'firefight' &&
      activeOp &&
      canChangeOrderNow &&
      !activeOp.orderDeclaredThisActivation
  );

  const primaryCtaLabel =
    state.phase === 'deployment'
      ? state.mode === 'pvp' && (state.deployingSide ?? 'player') === 'player'
        ? '蓝方完毕 → 红方'
        : '确认部署 ▸'
      : state.phase === 'strategy'
      ? '进入交火 ▸'
      : state.isCounteractWindow
      ? '完成反制'
      : '结束行动';

  const primaryCtaDisabled =
    state.screen !== 'battle' ||
    (state.phase === 'deployment' && !canControlActiveSide) ||
    (state.phase === 'strategy' && !state.strategyInfo.decided) ||
    (state.phase === 'firefight' && !canActWithSelected);

  const handlePrimaryFooterCta = () => {
    if (state.phase === 'deployment') {
      onConfirmDeployment();
    } else if (state.phase === 'strategy') {
      onCommitStrategyToFirefight();
    } else {
      onEndActivation();
    }
  };

  return (
    <aside
      className={`tactical-split-pane tactical-split-right${
        hasDuelConsole ? ' has-duel-console' : ''
      }`}
      aria-label="右侧战术指挥与数据终端"
    >
      {/* TOP MODE SWITCHER / DUEL HEADER */}
      {hasDuelConsole ? (
        <div className="tsp-duel-header" role="status">
          <span className="tsp-duel-pulse" aria-hidden="true" />
          <strong className="tsp-duel-title">交锋结算中</strong>
          <span className="tsp-duel-sub">
            {state.shootingModal ? '远程射击对抗' : '近战肉搏对抗'}
          </span>
        </div>
      ) : (
        <div className="tsp-tab-bar" role="tablist" aria-label="战术侧栏视图">
          <button
            id="tsp-tab-unit"
            type="button"
            role="tab"
            aria-selected={effectiveTab === 'unit'}
            className={`tsp-tab-btn${effectiveTab === 'unit' ? ' is-active' : ''}`}
            onClick={() => onChangeTab('unit')}
          >
            角色能力
          </button>
          <button
            id="tsp-tab-ploys"
            type="button"
            role="tab"
            aria-selected={effectiveTab === 'ploys'}
            className={`tsp-tab-btn${effectiveTab === 'ploys' ? ' is-active' : ''}`}
            onClick={() => onChangeTab('ploys')}
          >
            <span>计谋手牌</span>
            <span className="tsp-tab-badge">{currentTeam.cp}CP</span>
          </button>
          {!isDesktopWorkbench && (
            <button
              id="tsp-tab-intel"
              type="button"
              role="tab"
              aria-selected={effectiveTab === 'intel'}
              className={`tsp-tab-btn${effectiveTab === 'intel' ? ' is-active' : ''}`}
              onClick={() => onChangeTab('intel')}
            >
              全员与暗牌
            </button>
          )}
        </div>
      )}

      {/* SCROLLABLE BODY */}
      <div className="tsp-pane-scroll">
        {hasDuelConsole ? (
          <div className="tsp-duel-body">{duelConsoleNode}</div>
        ) : effectiveTab === 'unit' ? (
          <div className="tsp-unit-stack">
            {/* DEPLOYMENT PHASE INLINE COMMANDS */}
            {state.phase === 'deployment' && state.screen === 'battle' && (
              <section className="tsp-card tsp-phase-card" aria-label="开局部署控制台">
                <div className="tsp-section-head">
                  <span className="tsp-section-title">
                    开局部署 ·{' '}
                    {(state.deployingSide ?? 'player') === 'player'
                      ? '蓝方 4" 区'
                      : '红方 4" 区'}
                  </span>
                </div>
                <p className="tsp-phase-hint">
                  点选棋子并在部署区点击调整落位，可批量设定初始隐蔽或▲ 交战姿态。
                </p>
                <div className="tsp-action-grid">
                  <button
                    type="button"
                    className="tsp-action-btn"
                    onClick={() => onDeployAllOrder('conceal')}
                  >
                    全员隐蔽
                  </button>
                  <button
                    type="button"
                    className="tsp-action-btn is-engage"
                    onClick={() => onDeployAllOrder('engage')}
                  >
                    全员▲ 交战
                  </button>
                  <button
                    type="button"
                    className="tsp-action-btn"
                    onClick={onCycleFormation}
                  >
                    切换阵型
                  </button>
                  <button
                    type="button"
                    className="tsp-action-btn is-primary"
                    onClick={onConfirmDeployment}
                  >
                    确认部署 ▸
                  </button>
                </div>
              </section>
            )}

            {/* STRATEGY PHASE INLINE COMMANDS */}
            {state.phase === 'strategy' && state.screen === 'battle' && (
              <section className="tsp-card tsp-phase-card" aria-label="战略阶段控制台">
                <div className="tsp-section-head">
                  <span className="tsp-section-title">
                    第 {state.turningPoint} 轮战略 · {currentTeam.cp}CP
                  </span>
                  <span className="tsp-section-hint">
                    {state.strategyInfo.decided
                      ? state.initiativeSide === 'player'
                        ? '蓝方先手'
                        : '红方先手'
                      : '等待先攻骰'}
                  </span>
                </div>

                {state.strategyInfo.decided && (
                  <>
                    <div className="tsp-strat-chips">
                      {strategyPloys.map((sp) => {
                        const isOn = currentTeam.activePloys.includes(sp.id);
                        const canClick = isOn || currentTeam.cp >= sp.cpCost;
                        return (
                          <button
                            key={sp.id}
                            type="button"
                            className={`tsp-action-btn${isOn ? ' is-active' : ''}`}
                            disabled={!canClick}
                            title={cleanTerminalText(sp.description)}
                            onClick={() => onActivatePloy(sp)}
                          >
                            <span>{cleanTerminalText(sp.name)}</span>
                            <span className="tsp-btn-cost">
                              {isOn ? '已启' : `${sp.cpCost}CP`}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {currentTeam.roster.subOptions &&
                      currentTeam.roster.subOptions.length > 0 && (
                        <div className="tsp-subopt-block">
                          <div className="tsp-subopt-label">
                            {cleanTerminalText(
                              currentTeam.roster.subOptionsTitle ?? '阵营教条'
                            )}
                          </div>
                          <div className="tsp-action-grid">
                            {currentTeam.roster.subOptions.map((opt) => {
                              const active =
                                currentTeam.selectedSubOptionId === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  className={`tsp-action-btn${
                                    active ? ' is-active' : ''
                                  }`}
                                  title={cleanTerminalText(opt.description)}
                                  onClick={() => onSelectSubOption(opt.id)}
                                >
                                  {cleanTerminalText(opt.name)}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                    {currentTeam.roster.id === 'sw_wolf_scouts' && (
                      <button
                        type="button"
                        className={`tsp-action-btn full-width${
                          state.actionMode === 'strategy_place_storm'
                            ? ' is-active'
                            : ''
                        }`}
                        onClick={onToggleStrategyStorm}
                      >
                        {state.actionMode === 'strategy_place_storm'
                          ? '点击地图部署 6" 元素风暴（取消）'
                          : '部署 / 移动 6" 元素风暴'}
                      </button>
                    )}

                    <button
                      type="button"
                      className="tsp-action-btn is-primary full-width"
                      onClick={onCommitStrategyToFirefight}
                    >
                      确认战略 · 进入交火 ▸
                    </button>
                  </>
                )}
              </section>
            )}

            {/* INSPECTING BANNER (WHEN HOVERED OR PINNED OTHER UNIT) */}
            {(isViewingHovered || isViewingPinnedOther) && inspectedOp && (
              <div className="tsp-inspect-strip">
                <span className="tsp-inspect-label">
                  {isViewingHovered ? '悬停预览' : '检视单位'}：
                  <strong>{cleanTerminalText(inspectedOp.template.shortName)}</strong>
                </span>
                {isViewingPinnedOther && activeOp && (
                  <button
                    type="button"
                    className="tsp-link-btn"
                    onClick={onClearPinnedInspect}
                  >
                    返回当前特工
                  </button>
                )}
              </div>
            )}

            {/* COMPACT KILLTEAM.CN DATACARD */}
            {inspectedOp ? (
              <KtOperativeCard
                key={inspectedOp.uid}
                template={inspectedOp.template}
                liveInstance={inspectedOp}
                factionLabel={inspectedFactionLabel}
                skinId={inspectedSkinId}
              />
            ) : (
              <div className="tsp-card tsp-empty-unit">
                点击棋盘上任意特工查看实时数据卡与能力规则。
              </div>
            )}

            {/* INLINE DIRECT TACTICAL ACTION PANEL FOR ACTIVE FRIENDLY OPERATIVE */}
            {isInspectingControllableActiveOp && activeOp && (
              <section
                className="tsp-card tsp-actions-card"
                aria-label="当前特工快捷战术动作"
              >
                <div className="tsp-section-head">
                  <div className="tsp-section-title tsp-actions-title">
                    <span>战术动作</span>
                    <span
                      className={`tsp-ap-badge${
                        activeOp.ap <= 0 ? ' is-empty' : ''
                      }`}
                      aria-label={`剩余行动点 ${activeOp.ap}/${activeOp.maxAp}`}
                    >
                      <span className="tsp-ap-pips" aria-hidden="true">
                        {Array.from(
                          {
                            length: Math.min(
                              5,
                              Math.max(activeOp.maxAp, activeOp.ap, 1)
                            ),
                          },
                          (_, idx) => (
                            <span
                              key={idx}
                              className={`tsp-ap-pip${
                                idx < activeOp.ap ? ' is-on' : ''
                              }`}
                            />
                          )
                        )}
                      </span>
                      <strong>
                        {activeOp.ap}/{activeOp.maxAp} AP
                      </strong>
                    </span>
                  </div>
                  <button
                    type="button"
                    className="tsp-link-btn"
                    onClick={onOpenWargearGuide}
                  >
                    全队图鉴 ▸
                  </button>
                </div>

                {/* Active Aim Cancellation Bar */}
                {activeAimMeta && (
                  <div className="tsp-aim-bar">
                    <div className="tsp-aim-text">
                      <div className="tsp-aim-title">
                        正在瞄准：{activeAimMeta.title}
                        <span className="tsp-aim-tag">{activeAimMeta.tag}</span>
                      </div>
                      <div className="tsp-aim-desc">{activeAimMeta.desc}</div>
                    </div>
                    <button
                      type="button"
                      className="tsp-cancel-aim-btn"
                      onClick={onCancelAimMode}
                    >
                      取消
                    </button>
                  </div>
                )}

                {/* Quick Ranged Weapon Picker when in Shoot Mode */}
                {state.actionMode === 'shoot' &&
                  selectableRangedWeapons.length > 1 && (
                    <div className="tsp-subopt-block">
                      <div className="tsp-subopt-label">切换远程武器</div>
                      <div className="tsp-action-grid">
                        {selectableRangedWeapons.map((w) => {
                          const chosen =
                            (state.selectedWeaponId ||
                              selectableRangedWeapons[0].id) === w.id;
                          return (
                            <button
                              key={w.id}
                              type="button"
                              className={`tsp-action-btn${
                                chosen ? ' is-active' : ''
                              }`}
                              onClick={() => onSelectWeaponId(w.id)}
                            >
                              <span>{cleanTerminalText(w.name)}</span>
                              <span className="tsp-btn-cost">
                                {w.attacks}A {w.hit}+
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                {/* 'Ere We Go! Follow-up Charge */}
                {canTriggerEreWeGo && (
                  <button
                    type="button"
                    className="tsp-action-btn is-engage full-width"
                    onClick={onTriggerEreWeGo}
                  >
                    <span>发动「咱走着!」二次冲锋 ({activeOp.chargeRemainingInches}&quot;)</span>
                    <span className="tsp-btn-cost">1CP</span>
                  </button>
                )}

                {/* Counteract Window Quick Pass */}
                {state.isCounteractWindow && (
                  <button
                    type="button"
                    className="tsp-action-btn full-width"
                    onClick={onPassCounteract}
                  >
                    跳过本次反制窗口
                  </button>
                )}

                {/* Direct Tactical Actions Grid */}
                <div className="tsp-action-list">
                  {/* 1. Specialist Unique Actions */}
                  {activeOp.template.uniqueActions.map((ua) => {
                    const usedTurn = activeOp.usedOnceTurnActions.includes(ua.id);
                    const usedBattle = activeOp.usedOnceBattleActions.includes(
                      ua.id
                    );
                    const isUsed = usedTurn || usedBattle;
                    const disabled = activeOp.ap < ua.apCost || isUsed;
                    const isAimingThis =
                      state.actionMode === 'unique_action' &&
                      state.selectedUniqueActionId === ua.id;
                    return (
                      <button
                        key={ua.id}
                        type="button"
                        className={`tsp-action-btn is-specialist${
                          isAimingThis ? ' is-active' : ''
                        }`}
                        disabled={disabled}
                        title={cleanTerminalText(ua.description)}
                        onClick={() => onTriggerUniqueAction(ua)}
                      >
                        <span className="tsp-btn-label">
                          {cleanTerminalText(ua.name)}
                        </span>
                        <span className="tsp-btn-cost">
                          {isUsed ? '已用' : `${ua.apCost}AP`}
                        </span>
                      </button>
                    );
                  })}

                  {/* 2. Team Shared Active Equipment */}
                  {activeTeamEquipment.map((eqId) => {
                    const em = getEquipmentRichMeta(eqId);
                    const isUsed = currentTeam.usedEquipmentIds.includes(eqId);
                    const disabled = activeOp.ap < 1 || isUsed;
                    const isAimingThis =
                      (eqId === 'eq_smoke_grenade' &&
                        state.actionMode === 'throw_smoke') ||
                      (eqId === 'eq_frag_pack' &&
                        state.actionMode === 'throw_eq_frag') ||
                      (eqId === 'eq_barricade' &&
                        state.actionMode === 'place_eq_barricade');
                    return (
                      <button
                        key={eqId}
                        type="button"
                        className={`tsp-action-btn is-equip${
                          isAimingThis ? ' is-active' : ''
                        }`}
                        disabled={disabled}
                        title={cleanTerminalText(em.card.summary)}
                        onClick={() => onTriggerEquipment(eqId)}
                      >
                        <span className="tsp-btn-label">
                          {cleanTerminalText(em.card.name)}
                        </span>
                        <span className="tsp-btn-cost">
                          {isUsed ? '已用' : '1AP'}
                        </span>
                      </button>
                    );
                  })}

                  {/* 3. Nearby Objective Mission Action */}
                  {nearbyControllableObj && !activeOp.template.isBeastOrDrone && (
                    <button
                      type="button"
                      className="tsp-action-btn is-mission"
                      disabled={activeOp.ap < 1}
                      title={cleanTerminalText(state.critOp.shortRule)}
                      onClick={() =>
                        onTriggerObjectiveMission(nearbyControllableObj.id)
                      }
                    >
                      <span className="tsp-btn-label">
                        点 {nearbyControllableObj.id}：
                        {cleanTerminalText(
                          state.critOp.missionActionName ?? '任务交互'
                        )}
                      </span>
                      <span className="tsp-btn-cost">1AP</span>
                    </button>
                  )}

                  {/* 4. Nearby Hatchway Door Toggle */}
                  {nearbyDoor && (
                    <button
                      type="button"
                      className="tsp-action-btn is-mission"
                      disabled={activeOp.ap < 1}
                      onClick={() => onTriggerDoorToggle(nearbyDoor.id)}
                    >
                      <span className="tsp-btn-label">
                        {nearbyDoor.isOpen ? '关闭舱门' : '打开舱门'}（
                        {cleanTerminalText(nearbyDoor.name)}）
                      </span>
                      <span className="tsp-btn-cost">1AP</span>
                    </button>
                  )}

                  {/* 5. Guard Overwatch */}
                  {canShowGuardBtn && (
                    <button
                      type="button"
                      className={`tsp-action-btn${
                        activeOp.onGuard ? ' is-active' : ''
                      }`}
                      disabled={guardDisabled}
                      onClick={onTriggerGuard}
                    >
                      <span className="tsp-btn-label">警戒架枪</span>
                      <span className="tsp-btn-cost">
                        {activeOp.onGuard ? '戒备中' : '1AP'}
                      </span>
                    </button>
                  )}

                  {/* 6. Fall Back (when engaged in melee) */}
                  {engagedEnemies.length > 0 && (
                    <button
                      type="button"
                      className={`tsp-action-btn is-engage${
                        state.actionMode === 'fall_back' ? ' is-active' : ''
                      }`}
                      disabled={!canFallBack}
                      onClick={onTriggerFallBack}
                    >
                      <span className="tsp-btn-label">战术撤退</span>
                      <span className="tsp-btn-cost">2AP</span>
                    </button>
                  )}
                </div>

                {activeOp.template.uniqueActions.length === 0 &&
                  activeTeamEquipment.length === 0 &&
                  !nearbyControllableObj &&
                  !nearbyDoor &&
                  !canShowGuardBtn &&
                  engagedEnemies.length === 0 && (
                    <div className="tsp-empty-hint">
                      直接拖拽或点击地图即可移动、射击或冲锋。
                    </div>
                  )}
              </section>
            )}
          </div>
        ) : effectiveTab === 'ploys' ? (
          <div className="tsp-ploys-stack">
            <div className="tsp-card tsp-cp-banner">
              <div className="tsp-cp-line">
                <span>当前指挥点</span>
                <strong className="tsp-cp-val">{currentTeam.cp} CP</strong>
              </div>
              <div className="tsp-cp-sub">
                本轮生效计谋：{currentTeam.activePloys.length} 张 ·{' '}
                {cleanTerminalText(
                  currentTeam.lastCpGainReason ||
                    `+${currentTeam.lastCpGain ?? 1} CP`
                )}
              </div>
            </div>

            {activePloyRule && (
              <KtRuleFocusCard
                entry={activePloyRule}
                canGoBack={ployRuleStack.length > 1}
                onBack={() =>
                  setPloyRuleStack((prev) =>
                    prev.length > 1 ? prev.slice(0, -1) : []
                  )
                }
                onClose={() => setPloyRuleStack([])}
                onSelectTerm={handleSelectPloyTerm}
              />
            )}

            <section className="tsp-card" aria-label="阵营核心规则">
              <div className="tsp-section-head">
                <span className="tsp-section-title">
                  {cleanTerminalText(currentTeam.roster.factionRuleTitle)}
                </span>
              </div>
              <p className="tsp-faction-rule-desc">
                <KtTermText
                  text={cleanTerminalText(currentTeam.roster.factionRuleDesc)}
                  onSelectTerm={handleSelectPloyTerm}
                  activeEntryId={activePloyRule?.id ?? null}
                />
              </p>

              {currentTeam.roster.subOptions &&
                currentTeam.roster.subOptions.length > 0 && (
                  <div className="tsp-subopt-block">
                    <div className="tsp-subopt-label">
                      {cleanTerminalText(
                        currentTeam.roster.subOptionsTitle ?? '阵营教条'
                      )}
                    </div>
                    <div className="tsp-subopt-list">
                      {currentTeam.roster.subOptions.map((opt) => {
                        const active =
                          currentTeam.selectedSubOptionId === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            className={`tsp-subopt-card${
                              active ? ' is-active' : ''
                            }`}
                            disabled={state.phase !== 'strategy'}
                            onClick={() => onSelectSubOption(opt.id)}
                          >
                            <div className="tsp-subopt-head">
                              <strong>{cleanTerminalText(opt.name)}</strong>
                              {active && (
                                <span className="tsp-revealed-chip">生效中</span>
                              )}
                            </div>
                            <div className="tsp-subopt-desc">
                              <KtTermText
                                text={cleanTerminalText(opt.description)}
                                onSelectTerm={handleSelectPloyTerm}
                                activeEntryId={activePloyRule?.id ?? null}
                              />
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
            </section>

            <section className="tsp-card" aria-label="战略计谋">
              <div className="tsp-section-head">
                <span className="tsp-section-title">战略计谋</span>
                <span className="tsp-section-hint">
                  {state.phase === 'strategy' ? '可多选/撤回' : '战略阶段可用'}
                </span>
              </div>
              <div className="tsp-ploy-list">
                {strategyPloys.map(renderInlinePloyCard)}
              </div>
            </section>

            <section className="tsp-card" aria-label="交火计谋">
              <div className="tsp-section-head">
                <span className="tsp-section-title">交火计谋</span>
                <span className="tsp-section-hint">
                  {state.phase === 'firefight' ? '即时叠加' : '交火阶段可用'}
                </span>
              </div>
              <div className="tsp-ploy-list">
                {firefightPloys.map(renderInlinePloyCard)}
              </div>
            </section>

            <section className="tsp-card" aria-label="通用核心计谋">
              <div className="tsp-section-head">
                <span className="tsp-section-title">通用核心计谋</span>
                <span className="tsp-section-hint">全阵营共享</span>
              </div>
              <div className="tsp-ploy-list">
                {UNIVERSAL_PLOYS.map(renderInlinePloyCard)}
              </div>
            </section>
          </div>
        ) : (
          /* FOLDABLE 'intel' TAB: MISSION + DUAL SQUAD + COMPACT LOG */
          <div className="tsp-intel-stack">
            <MissionAndTacOpSection
              state={state}
              currentTeam={currentTeam}
              onRevealTacOp={onRevealTacOp}
              onOpenMissionIntel={onOpenMissionIntel}
            />
            <DualSquadStatusSection
              state={state}
              selectedOperativeId={state.selectedOperativeId}
              inspectedOperativeId={inspectedOp?.uid ?? null}
              onSelectOperativeRow={(uid) => {
                onSelectOperativeRow(uid);
                onChangeTab('unit');
              }}
            />
          </div>
        )}
      </div>

      {/* PINNED BOTTOM COMMAND FOOTER */}
      <footer className="tsp-footer" aria-label="右侧底部指令栏">
        {activeOp ? (
          isFooterStanceDeclare ? (
            <div
              className="tsp-stance-segmented"
              role="group"
              aria-label="切换激活姿态"
            >
              <button
                type="button"
                className={`tsp-stance-opt conceal${
                  activeOp.order === 'conceal' ? ' is-active' : ''
                }`}
                onClick={() => onDeclareOrder(activeOp.uid, 'conceal')}
                title={`贴掩体免疫平地远程射击${
                  canConcealChargeNow ? ' · 可隐蔽冲锋' : ''
                }`}
              >
                ▼ 隐蔽
              </button>
              <button
                type="button"
                className={`tsp-stance-opt engage${
                  activeOp.order === 'engage' ? ' is-active' : ''
                }`}
                onClick={() => onDeclareOrder(activeOp.uid, 'engage')}
                title="解锁全部远程开火与常规冲锋"
              >
                ▲ 交战
              </button>
            </div>
          ) : (
            <button
              type="button"
              className={`tsp-footer-btn stance ${
                activeOp.order === 'engage' ? 'engage' : 'conceal'
              }`}
              disabled={!canFlipOrderInFooter}
              onClick={onToggleOrder}
              title={
                canFlipOrderInFooter
                  ? '点击切换【▼ 隐蔽 / ▲ 交战】姿态'
                  : '本轮已消耗行动点，姿态已锁定'
              }
            >
              {activeOp.order === 'engage' ? '▲ 交战' : '▼ 隐蔽'}
            </button>
          )
        ) : (
          <span className="tsp-footer-empty">未选单位</span>
        )}

        <button
          type="button"
          className="tsp-footer-btn undo"
          disabled={!canUndo}
          onClick={onUndoMove}
          title={
            state.mode === 'online_pvp'
              ? '联机房间不可悔棋'
              : state.isRankedMatch
              ? `悔棋（剩余 ${undosRemaining} 次）`
              : '撤回上一手操作'
          }
        >
          悔棋
        </button>

        <button
          id="tsp-primary-cta-btn"
          type="button"
          className="tsp-footer-cta"
          disabled={primaryCtaDisabled}
          onClick={handlePrimaryFooterCta}
        >
          {primaryCtaLabel}
        </button>
      </footer>
    </aside>
  );
};
